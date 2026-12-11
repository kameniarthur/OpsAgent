import { describe, expect, it } from 'vitest';
import { ApprovalService, InMemoryApprovalStore, InMemoryAuditLog } from '../src/approvals.js';
import type { ApprovalRecord } from '../src/approvals.js';

/**
 * TDD C2 → P3.5 — la file d'approbation, cœur du niveau 3 de la frontière.
 * La transition pending → approved → executed doit être immuable, horodatée et audité.
 * Backend mémoire ici ; le backend Postgres suit le MÊME contrat (tests/persistence.test.ts).
 */

function makeService() {
  const audit = new InMemoryAuditLog();
  const approvals = new ApprovalService({ store: new InMemoryApprovalStore(), audit });
  return { approvals, audit };
}

const request = {
  runId: 'INC-0001',
  tool: 'restart_worker',
  input: { service: 'billing-api' },
  rationale: '41 ECONNREFUSED sur 5 min, workers=0 — runbook R1 : redémarrage post-déploiement',
};

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

describe('ApprovalService — le niveau 3 de la frontière', () => {
  it('crée une action pending avec motif, preuves et expiration', async () => {
    const { approvals } = makeService();
    const record = await approvals.request(request);

    expect(record.id).toMatch(/^ACT-\d{4}$/);
    expect(record.status).toBe('pending');
    expect(record.runId).toBe(request.runId);
    expect(record.tool).toBe(request.tool);
    expect(record.input).toEqual(request.input);
    expect(record.rationale).toBe(request.rationale);
    expect(new Date(record.expiresAt).getTime()).toBeGreaterThan(Date.now());
  });

  it("approuve : statut approved, approbateur enregistré, événement d'audit", async () => {
    const { approvals, audit } = makeService();
    const record = await approvals.request(request);

    const decision = await approvals.approve(record.id, 'arthur');

    expect(decision.ok).toBe(true);
    expect(decision.record?.status).toBe('approved');
    expect(decision.record?.approvedBy).toBe('arthur');
    expect(decision.record?.approvedAt).toBeDefined();

    const events = await audit.list(record.runId);
    expect(events.some((e) => e.event === 'approval.approved' && e.actor === 'arthur')).toBe(true);
  });

  it("refuse une double approbation — la décision est immuable", async () => {
    const { approvals } = makeService();
    const record = await approvals.request(request);
    await approvals.approve(record.id, 'arthur');

    const second = await approvals.approve(record.id, 'bob');

    expect(second.ok).toBe(false);
    expect(second.reason).toBe('already_decided');
    expect(second.record?.status).toBe('approved');
    expect(second.record?.approvedBy).toBe('arthur'); // bob n'a rien écrasé
  });

  it("refuse d'exécuter une action non approuvée — l'invariant du cadrage", async () => {
    const { approvals } = makeService();
    const record = await approvals.request(request);

    const attempt = await approvals.markExecuted(record.id, { ok: true });

    expect(attempt.ok).toBe(false);
    expect(attempt.reason).toBe('not_approved');
    expect((await approvals.get(record.id))?.status).toBe('pending');
  });

  it('expire une action que personne n\'a approuvée à temps', async () => {
    const { approvals, audit } = makeService();
    const record = await approvals.request({ ...request, expiresInMs: 40 });

    await wait(70);

    // La lecture elle-même constate l'expiration — un run ne reste jamais bloqué.
    const decision = await approvals.approve(record.id, 'arthur');
    expect(decision.ok).toBe(false);
    expect(decision.reason).toBe('expired');
    expect((await approvals.get(record.id))?.status).toBe('expired');
    expect((await audit.list(record.runId)).some((e) => e.event === 'approval.expired')).toBe(true);
  });

  it('rejette proprement et le trace', async () => {
    const { approvals, audit } = makeService();
    const record = await approvals.request(request);

    const decision = await approvals.reject(record.id, 'arthur');

    expect(decision.ok).toBe(true);
    expect(decision.record?.status).toBe('rejected');
    const events = await audit.list(record.runId);
    expect(events.some((e) => e.event === 'approval.rejected' && e.actor === 'arthur')).toBe(true);

    // Un rejet n'est pas une approbation : l'exécution reste impossible.
    const attempt = await approvals.markExecuted(record.id, { ok: true });
    expect(attempt.ok).toBe(false);
    expect(attempt.reason).toBe('not_approved');
  });

  it("exécute après approbation : résultat stocké, transition audité", async () => {
    const { approvals, audit } = makeService();
    const record = await approvals.request(request);
    await approvals.approve(record.id, 'arthur');

    const execution = await approvals.markExecuted(record.id, { ok: true, data: { worker: 'alive' } });

    expect(execution.ok).toBe(true);
    expect(execution.record?.status).toBe('executed');
    expect(execution.record?.result).toEqual({ ok: true, data: { worker: 'alive' } });
    expect(execution.record?.executedAt).toBeDefined();

    const events = await audit.list(record.runId);
    expect(events.some((e) => e.event === 'action.executed')).toBe(true);

    // Exécutée deux fois ? Refusé — l'action est close.
    const twice = await approvals.markExecuted(record.id, { ok: true });
    expect(twice.ok).toBe(false);
    expect(twice.reason).toBe('already_decided');
  });

  it('liste et filtre — la file visible du centre d\'approbation', async () => {
    const { approvals } = makeService();
    await approvals.request(request);
    const second = await approvals.request({ ...request, tool: 'clear_cache' });
    await approvals.approve(second.id, 'arthur');

    const all = await approvals.list();
    expect(all).toHaveLength(2);

    const pending = await approvals.list({ status: 'pending' });
    expect(pending).toHaveLength(1);
    expect(pending[0]!.tool).toBe('restart_worker');

    const forRun = await approvals.pendingForRun(request.runId);
    expect(forRun).toHaveLength(1);
  });

  it('approuver une action inconnue → refus explicite', async () => {
    const { approvals } = makeService();
    const decision = await approvals.approve('ACT-9999', 'arthur');
    expect(decision.ok).toBe(false);
    expect(decision.reason).toBe('unknown');
  });
});

describe('InMemoryAuditLog', () => {
  it('journalise immuablement, filtrable par run', async () => {
    const audit = new InMemoryAuditLog();
    await audit.append({ runId: 'INC-0001', actor: 'agent', event: 'approval.requested', detail: 'restart_worker' });
    await audit.append({ runId: 'INC-0002', actor: 'arthur', event: 'approval.approved' });

    expect(await audit.list('INC-0001')).toHaveLength(1);
    expect(await audit.list()).toHaveLength(2);
    const events: ReadonlyArray<ApprovalRecord> = [];
    expect(events).toBeDefined();
  });
});
