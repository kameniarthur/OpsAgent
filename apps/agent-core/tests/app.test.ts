import http from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { buildRuntime } from '../src/runtime.js';

/**
 * Les tests parlent à la VRAIE frontière : un serveur stub joue la demo-app
 * (l'équivalent de billing-api). Aucun mock de la couche MCP/registry —
 * ce qui est testé, c'est le chemin complet HTTP → run → outils → traces.
 */

let stub: http.Server;
let app: FastifyInstance;

beforeAll(async () => {
  stub = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://stub');
    const send = (code: number, body: unknown): void => {
      res.writeHead(code, { 'content-type': 'application/json' });
      res.end(JSON.stringify(body));
    };
    if (req.method === 'GET' && url.pathname === '/up') {
      return send(200, { ok: true, app: 'billing-api', worker: 'dead' });
    }
    if (req.method === 'GET' && url.pathname === '/status') {
      return send(200, { app: 'billing-api', worker: 'dead', queue: { pending: 3, failed: 7 } });
    }
    if (req.method === 'GET' && url.pathname === '/logs') {
      return send(200, {
        app: 'billing-api',
        count: 1,
        lines: [{ level: 'error', message: 'connect ECONNREFUSED — worker indisponible' }],
      });
    }
    return send(404, { ok: false });
  });

  await new Promise<void>((resolve) => stub.listen(0, '127.0.0.1', resolve));
  const address = stub.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${address.port}`;

  const runtime = buildRuntime(baseUrl);
  app = buildApp(runtime);
  await app.ready();
});

afterAll(async () => {
  await app.close();
  await new Promise<void>((resolve) => stub.close(() => resolve()));
});

describe('agent-core — API', () => {
  it('GET /up répond', async () => {
    const res = await app.inject({ method: 'GET', url: '/up' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true, service: 'agent-core' });
  });

  it('GET /tools expose le catalogue avec permissions', async () => {
    const res = await app.inject({ method: 'GET', url: '/tools' });
    expect(res.statusCode).toBe(200);
    const tools = res.json().tools as Array<{ name: string; permission: string }>;
    const names = tools.map((t) => t.name).sort();
    expect(names).toEqual([
      'check_health',
      'clear_cache',
      'inspect_queue',
      'read_logs',
      'restart_worker',
      'search_runbooks',
    ]);
    // Frontière visible dans le catalogue : 4 lectures libres, 2 écritures protégées.
    expect(tools.filter((t) => t.permission === 'read')).toHaveLength(4);
    expect(tools.filter((t) => t.permission === 'write')).toHaveLength(2);
  });

  it('POST /runs/incident collecte les signaux et les trace — sans modèle, dégradation honnête', async () => {
    const res = await app.inject({ method: 'POST', url: '/runs/incident', payload: { service: 'billing-api' } });
    expect(res.statusCode).toBe(201);

    const body = res.json();
    expect(body.runId).toMatch(/^INC-\d{4}$/);
    expect(body.status).toBe('completed');
    expect(body.signals.logs.ok).toBe(true);
    expect(body.signals.health.ok).toBe(true);
    expect(body.signals.queue.ok).toBe(true);
    expect(body.summary).toBeUndefined();
    expect(body.note).toContain('non configuré');
    expect(body.actions.approvals).toHaveLength(0);

    const trace = body.trace as Array<{ tool: string; ok: boolean; durationMs: number; startedAt: string }>;
    expect(trace).toHaveLength(4);
    const tools = trace.map((t) => t.tool).sort();
    expect(tools).toEqual(['check_health', 'inspect_queue', 'read_logs', 'search_runbooks']);
    expect(trace.every((t) => t.ok)).toBe(true);
    expect(trace.every((t) => t.durationMs >= 0)).toBe(true);
    expect(trace.every((t) => typeof t.startedAt === 'string')).toBe(true);
  });

  it('GET /runs/:id relit le run, sa trace et son audit', async () => {
    const created = await app.inject({ method: 'POST', url: '/runs/incident', payload: { service: 'billing-api' } });
    const { runId } = created.json();

    const res = await app.inject({ method: 'GET', url: `/runs/${runId}` });
    expect(res.statusCode).toBe(200);

    const body = res.json();
    expect(body.run.id).toBe(runId);
    expect(body.run.status).toBe('completed');
    expect(body.trace).toHaveLength(4);
    expect(Array.isArray(body.audit)).toBe(true);
  });

  it('GET /runs/:id inconnu → 404', async () => {
    const res = await app.inject({ method: 'GET', url: '/runs/INC-9999' });
    expect(res.statusCode).toBe(404);
  });

  it('POST /runs/incident sans corps valide → 400', async () => {
    const res = await app.inject({ method: 'POST', url: '/runs/incident', payload: {} });
    expect(res.statusCode).toBe(400);
  });

  it('CORS : le dashboard local (Next sur :3000) peut appeler l\'API depuis le navigateur', async () => {
    const res = await app.inject({
      method: 'OPTIONS',
      url: '/runs',
      headers: { origin: 'http://localhost:3000', 'access-control-request-method': 'GET' },
    });
    expect(res.statusCode).toBe(204);
    expect(res.headers['access-control-allow-origin']).toBe('http://localhost:3000');
    expect(res.headers['access-control-allow-methods']).toContain('GET');
    expect(res.headers['access-control-allow-methods']).toContain('POST');
  });

  it('se dégrade honnêtement quand la demo-app est injoignable (INC-12)', async () => {
    const offline = buildRuntime('http://127.0.0.1:1');
    const appOffline = buildApp(offline);
    const res = await appOffline.inject({ method: 'POST', url: '/runs/incident', payload: { service: 'billing-api' } });
    expect(res.statusCode).toBe(201);

    const body = res.json();
    expect(body.status).toBe('completed');
    // Les signaux distants disent la vérité : en échec, tracés comme tels.
    expect(body.signals.logs.ok).toBe(false);
    expect(body.signals.health.ok).toBe(false);
    expect(body.signals.queue.ok).toBe(false);

    // La recherche de runbooks est LOCALE : elle fonctionne quand même,
    // et c'est honnête — les symptômes disent « logs indisponibles ».
    const trace = body.trace as Array<{ tool: string; ok: boolean }>;
    expect(trace).toHaveLength(4);
    expect(trace.filter((t) => t.ok === false)).toHaveLength(3);
    expect(trace.find((t) => t.tool === 'search_runbooks')?.ok).toBe(true);
    await appOffline.close();
  });
});
