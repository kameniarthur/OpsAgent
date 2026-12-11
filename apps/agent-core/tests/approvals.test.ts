import { describe, expect, it } from 'vitest';
import { ApprovalService, InMemoryAuditLog } from '../src/approvals.js';
import type { ApprovalRecord } from '../src/approvals.js';

/**
 * TDD C2 — la file d'approbation, cœur du niveau 3 de la frontière.
 * La transition pending → approved → executed doit être immuable, horodatée et audité.
 */

function makeService() {
  const audit = new InMemoryAuditLog();
  const approvals = new ApprovalService({ audit });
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
  it('crée une action pending avec motif, preuves et expiration', () => {
    const { approvals } = makeService();
    const record = approvals.request(request);

    expect(record.id).toMatch(/^ACT-\d{4}$/);
    expect(record.status).toBe('pending');
    expect(record.runId).toBe(request.runId);
    expect(record.tool).toBe(request.tool);
    expect(record.input).toEqual(request.input);
    expect(record.rationale).toBe(request.rationale);
    expect(new Date(record.expiresAt).getTime()).toBeGreaterThan(Date.now());
  });

  it("approuve : statut approved, approbateur enregistré, événement d'audit", () => {
    const { approvals, audit } = makeService();
    const record = approvals.request(request);

    const decision = approvals.approve(record.id, 'arthur');

    expect(decision.ok).toBe(true);
    expect(decision.record?.status).toBe('approved');
    expect(decision.record?.approvedBy).toBe('arthur');
    expect(decision.record?.approvedAt).toBeDefined();

    const events = audit.list(record.runId);
    expect(events.some((e) => e.event === 'approval.approved' && e.actor === 'arthur')).toBe(true);
  });

  it("refuse une double approbation — la décision est immuable", () => {
    const { approvals } = makeService();
    const record = approvals.request(request);
    approvals.approve(record.id, 'arthur');

    const second = approvals.approve(record.id, 'bob');

    expect(second.ok).toBe(false);
    expect(second.reason).toBe('already_decided');
    expect(second.record?.status).toBe('approved');
    expect(second.record?.approvedBy).toBe('arthur'); // bob n'a rien écrasé
  });

  it("refuse d'exécuter une action non approuvée — l'invariant du cadrage", () => {
    const { approvals } = makeService();
    const record = approvals.request(request);

    const attempt = approvals.markExecuted(record.id, { ok: true });

    expect(attempt.ok).toBe(false);
    expect(attempt.reason).toBe('not_approved');
    expect(approvals.get(record.id)?.status).toBe('pending');
  });

  it('expire une action que personne n\'a approuvée à temps', async () => {
    const { approvals, audit } = makeService();
    const record = approvals.request({ ...request, expiresInMs: 40 });

    await wait(70);

    // La lecture elle-même constate l'expiration — un run ne reste jamais bloqué.
    const decision = approvals.approve(record.id, 'arthur');
    expect(decision.ok).toBe(false);
    expect(decision.reason).toBe('expired');
    expect(approvals.get(record.id)?.status).toBe('expired');
    expect(audit.list(record.runId).some((e) => e.event === 'approval.expired')).toBe(true);
  });

  it('rejette proprement et le trace', () => {
    const { approvals, audit } = makeService();
    const record = approvals.request(request);

    const decision = approvals.reject(record.id, 'arthur');

    expect(decision.ok).toBe(true);
    expect(decision.record?.status).toBe('rejected');
    const events = audit.list(record.runId);
    expect(events.some((e) => e.event === 'approval.rejected' && e.actor === 'arthur')).toBe(true);

    // Un rejet n'est pas une approbation : l'exécution reste impossible.
    const attempt = approvals.markExecuted(record.id, { ok: true });
    expect(attempt.ok).toBe(false);
    expect(attempt.reason).toBe('not_approved');
  });

  it("exécute après approbation : résultat stocké, transition audité", () => {
    const { approvals, audit } = makeService();
    const record = approvals.request(request);
    approvals.approve(record.id, 'arthur');

    const execution = approvals.markExecuted(record.id, { ok: true, data: { worker: 'alive' } });

    expect(execution.ok).toBe(true);
    expect(execution.record?.status).toBe('executed');
    expect(execution.record?.result).toEqual({ ok: true, data: { worker: 'alive' } });
    expect(execution.record?.executedAt).toBeDefined();

    const events = audit.list(record.runId);
    expect(events.some((e) => e.event === 'action.executed')).toBe(true);

    // Exécutée deux fois ? Refusé — l'action est close.
    const twice = approvals.markExecuted(record.id, { ok: true });
    expect(twice.ok).toBe(false);
    expect(twice.reason).toBe('already_decided');
  });

  it('liste et filtre — la file visible du centre d\'approbation', () => {
    const { approvals } = makeService();
    approvals.request(request);
    const second = approvals.request({ ...request, tool: 'clear_cache' });
    approvals.approve(second.id, 'arthur');

    const all = approvals.list();
    expect(all).toHaveLength(2);

    const pending = approvals.list({ status: 'pending' });
    expect(pending).toHaveLength(1);
    expect(pending[0]!.tool).toBe('restart_worker');

    const forRun = approvals.pendingForRun(request.runId);
    expect(forRun).toHaveLength(1);
  });

  it('approuver une action inconnue → refus explicite', () => {
    const { approvals } = makeService();
    const decision = approvals.approve('ACT-9999', 'arthur');
    expect(decision.ok).toBe(false);
    expect(decision.reason).toBe('unknown');
  });
});

describe('InMemoryAuditLog', () => {
  it('journalise immuablement, filtrable par run', () => {
    const audit = new InMemoryAuditLog();
    audit.append({ runId: 'INC-0001', actor: 'agent', event: 'approval.requested', detail: 'restart_worker' });
    audit.append({ runId: 'INC-0002', actor: 'arthur', event: 'approval.approved' });

    expect(audit.list('INC-0001')).toHaveLength(1);
    expect(audit.list()).toHaveLength(2);
    const events: ReadonlyArray<ApprovalRecord> = [];
    expect(events).toBeDefined(); // type importé utilisable
  });
});
