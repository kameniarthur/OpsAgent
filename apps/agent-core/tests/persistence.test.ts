import { execSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PostgreSqlContainer } from '@testcontainers/postgresql';
import type { StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { createDb } from '../src/db/client.js';
import { migrateDb } from '../src/db/migrate.js';
import { PgRunStore } from '../src/store-postgres.js';
import { ApprovalService } from '../src/approvals.js';
import { PgApprovalStore } from '../src/approvals-postgres.js';
import { PgAuditLog } from '../src/audit-postgres.js';
import { buildApp } from '../src/app.js';
import { FakeDiagnostician } from '../src/agent/fake-diagnostician.js';
import { buildRuntime } from '../src/runtime.js';
import type { FastifyInstance } from 'fastify';
import type postgres from 'postgres';

/**
 * TDD C9a — la persistance (P3.5), contre un VRAI Postgres via Testcontainers.
 *
 * La promesse testée ici n'est pas « ça écrit en base » mais la correction
 * v1.1 n°3 : le run est réellement REJOUABLE — il survit au redémarrage du
 * process, trace, audit et approbations comprises.
 */

function dockerAvailable(): boolean {
  // La vraie condition de Testcontainers : le daemon est joignable.
  // Windows : named pipe de Docker Desktop. Linux/CI : socket unix.
  if (process.platform === 'win32') {
    try {
      fs.statSync('\\\\.\\pipe\\docker_engine');
      return true;
    } catch {
      // pas de pipe — on tente le CLI
    }
  } else {
    try {
      fs.statSync('/var/run/docker.sock');
      return true;
    } catch {
      // pas de socket
    }
  }
  // Repli : la CLI, avec un délai honnête (démarrage à froid de Docker Desktop).
  const candidates = [
    'docker',
    'C:\\Program Files\\Docker\\Docker\\resources\\bin\\docker.exe',
    `${process.env.LOCALAPPDATA ?? ''}\\Programs\\DockerDesktop\\resources\\bin\\docker.exe`,
  ];
  for (const candidate of candidates) {
    try {
      execSync(`"${candidate}" info`, { stdio: 'ignore', timeout: 20_000 });
      return true;
    } catch {
      // candidat suivant
    }
  }
  return false;
}

// Docker Desktop installe ses binaires (docker.exe, docker-credential-desktop)
// dans un dossier absent du PATH des processus lancés avant l'installation.
// Testcontainers en a besoin (credential helper pour authentifier les pulls).
const DOCKER_BINS = [
  `${process.env.LOCALAPPDATA ?? ''}\\Programs\\DockerDesktop\\resources\\bin`,
  'C:\\Program Files\\Docker\\Docker\\resources\\bin',
];
for (const bin of DOCKER_BINS) {
  if (fs.existsSync(`${bin}\\docker.exe`) && process.env.PATH && !process.env.PATH.includes(bin)) {
    process.env.PATH = `${bin};${process.env.PATH}`;
  }
}

describe.skipIf(!dockerAvailable())('Persistance Postgres (P3.5)', () => {
  let container: StartedPostgreSqlContainer;
  let db: ReturnType<typeof createDb>['db'];
  let client: postgres.Sql;

  beforeAll(async () => {
    container = await new PostgreSqlContainer('pgvector/pgvector:pg16')
      .withDatabase('opsagent')
      .withUsername('opsagent')
      .withPassword('opsagent')
      .start();
    const created = createDb(container.getConnectionUri());
    db = created.db;
    client = created.client;
    await migrateDb(db);
  }, 180_000);

  afterAll(async () => {
    if (client) await client.end();
    if (container) await container.stop();
  }, 60_000);

  it('PgRunStore : le cycle complet d\'un run survit en base', async () => {
    const store = new PgRunStore(db);

    const runId = await store.createRun({ type: 'incident', trigger: 'webhook' });
    expect(runId).toMatch(/^INC-\d{4}$/);

    const second = await store.createRun({ type: 'incident', trigger: 'webhook' });
    expect(second).not.toBe(runId);

    await store.addToolCall({
      runId,
      tool: 'read_logs',
      permission: 'read',
      input: { service: 'billing-api' },
      output: { ok: true, count: 3 },
      ok: true,
      durationMs: 42,
      startedAt: new Date().toISOString(),
    });
    await store.endRun(runId, 'completed', { summary: { causeProbable: 'worker indisponible' } });

    const run = await store.getRun(runId);
    expect(run?.status).toBe('completed');
    expect((run?.result as { summary: { causeProbable: string } }).summary.causeProbable).toContain('worker');

    const trace = await store.getTrace(runId);
    expect(trace).toHaveLength(1);
    expect(trace[0]!.tool).toBe('read_logs');
    expect(trace[0]!.durationMs).toBe(42);

    const runs = await store.listRuns();
    expect(runs.length).toBeGreaterThanOrEqual(2);
  });

  it('ApprovalService sur PgApprovalStore : la frontière tient en base, audit compris', async () => {
    // Le run existe d'abord (clé étrangère — le journal relie tout à un run réel).
    const runs = new PgRunStore(db);
    const runId = await runs.createRun({ type: 'incident', trigger: 'webhook' });

    const audit = new PgAuditLog(db);
    const approvals = new ApprovalService({ store: new PgApprovalStore(db), audit });

    const record = await approvals.request({
      runId,
      tool: 'restart_worker',
      input: { service: 'billing-api' },
      rationale: '41 ECONNREFUSED sur 5 min — runbook R1',
    });
    expect(record.status).toBe('pending');

    // Le niveau 3 verrouille même en base : pas d'exécution sans approbation.
    const attempt = await approvals.markExecuted(record.id, { ok: true });
    expect(attempt.ok).toBe(false);
    expect(attempt.reason).toBe('not_approved');

    const decision = await approvals.approve(record.id, 'arthur');
    expect(decision.ok).toBe(true);

    const executed = await approvals.markExecuted(record.id, { ok: true, data: { worker: 'alive' } });
    expect(executed.ok).toBe(true);

    const reloaded = await approvals.get(record.id);
    expect(reloaded?.status).toBe('executed');
    expect(reloaded?.approvedBy).toBe('arthur');

    const events = await audit.list(runId);
    expect(events.some((e) => e.event === 'approval.approved' && e.actor === 'arthur')).toBe(true);
    expect(events.some((e) => e.event === 'action.executed')).toBe(true);
  });

  describe('le cycle complet via l\'API — et le redémarrage simulé', () => {
    let stub: http.Server;
    let baseUrl: string;
    let app: FastifyInstance;
    let runId: string;

    beforeAll(async () => {
      stub = http.createServer((req, res) => {
        const url = new URL(req.url ?? '/', 'http://stub');
        const send = (code: number, body: unknown): void => {
          res.writeHead(code, { 'content-type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify(body));
        };
        if (req.method === 'GET' && url.pathname === '/up') return send(200, { ok: true, worker: 'dead' });
        if (req.method === 'GET' && url.pathname === '/status')
          return send(200, { worker: 'dead', queue: { pending: 5, failed: 3 }, cache: { entries: 12 } });
        if (req.method === 'GET' && url.pathname === '/logs')
          return send(200, { count: 1, lines: [{ level: 'error', message: 'connect ECONNREFUSED — worker indisponible' }] });
        if (req.method === 'POST' && url.pathname === '/internal/restart-worker')
          return send(200, { ok: true, worker: 'alive' });
        return send(404, { ok: false });
      });
      await new Promise<void>((resolve) => stub.listen(0, '127.0.0.1', resolve));
      const address = stub.address() as { port: number };
      baseUrl = `http://127.0.0.1:${address.port}`;

      const runtime = buildRuntime(baseUrl, { diagnostician: new FakeDiagnostician(), db });
      app = buildApp(runtime);
      await app.ready();
    }, 30_000);

    afterAll(async () => {
      if (app) await app.close();
      if (stub) await new Promise<void>((resolve) => stub.close(() => resolve()));
    }, 30_000);

    it('incident → approbation → exécution, tout persisté', async () => {
      const res = await app.inject({ method: 'POST', url: '/runs/incident', payload: { service: 'billing-api' } });
      expect(res.statusCode).toBe(201);
      const body = res.json();
      runId = body.runId;
      expect(body.actions.approvals).toHaveLength(2);

      const target = body.actions.approvals.find((a: { tool: string }) => a.tool === 'restart_worker');
      const approved = await app.inject({
        method: 'POST',
        url: `/approvals/${target.id}/approve`,
        payload: { approvedBy: 'arthur' },
      });
      expect(approved.statusCode).toBe(200);
      expect(approved.json().approval.status).toBe('executed');
    });

    it('REDÉMARRAGE : un process neuf relit le run, sa trace, son audit — et l\'approbation restée en attente', async () => {
      // Process neuf, même base : rien en mémoire, tout en Postgres.
      const app2 = buildApp(buildRuntime(baseUrl, { diagnostician: new FakeDiagnostician(), db }));
      await app2.ready();

      const detail = await app2.inject({ method: 'GET', url: `/runs/${runId}` });
      expect(detail.statusCode).toBe(200);
      const body = detail.json();

      expect(body.run.status).toBe('completed');
      expect((body.run.result as { summary?: { causeProbable?: string } }).summary?.causeProbable).toContain('worker');

      // Trace complète : 4 lectures + l'écriture approuvée.
      const trace = body.trace as Array<{ tool: string; permission: string; ok: boolean }>;
      expect(trace).toHaveLength(5);
      expect(trace.filter((t) => t.permission === 'write')).toHaveLength(1);
      expect(trace.find((t) => t.tool === 'restart_worker')?.ok).toBe(true);

      // L'audit a survécu.
      const audit = body.audit as Array<{ event: string; actor: string }>;
      expect(audit.some((e) => e.event === 'approval.approved' && e.actor === 'arthur')).toBe(true);
      expect(audit.some((e) => e.event === 'action.executed')).toBe(true);

      // Et l'action clear_cache est toujours en attente, toujours protégée.
      const pending = await app2.inject({ method: 'GET', url: '/approvals?status=pending' });
      const pendingList = pending.json().approvals as Array<{ runId: string; tool: string }>;
      expect(pendingList.some((a) => a.runId === runId && a.tool === 'clear_cache')).toBe(true);

      await app2.close();
    }, 30_000);
  });
});
