/**
 * ApprovalService — le niveau 3 de la frontière : « aucun outil d'écriture
 * ne s'exécute sans approbation humaine explicite, horodatée, audité ».
 *
 * Transitions (immuables, une seule fois chacune) :
 *   pending ──approve──▶ approved ──markExecuted──▶ executed
 *      │                                        ▲
 *      ├── reject ──▶ rejected          (exécution refusée)
 *      └── expiration paresseuse ──▶ expired
 *
 * L'expiration est constatée à la LECTURE (get/list/approve), pas par un timer :
 * un run ne reste jamais bloqué, et le process ne porte rien de volatile.
 * L'implémentation Postgres (P3) suivra ce même contrat avec la table agent_actions.
 */

export interface AuditEvent {
  runId: string;
  actor: string;
  event: string;
  detail?: string;
  at: string;
}

export interface AuditLog {
  append(event: Omit<AuditEvent, 'at'>): void;
  list(runId?: string): AuditEvent[];
}

/** Journal mémoire — la table audit_events (docs/db/schema.sql) prendra ce contrat en P3. */
export class InMemoryAuditLog implements AuditLog {
  private readonly events: AuditEvent[] = [];

  append(event: Omit<AuditEvent, 'at'>): void {
    this.events.push({ ...event, at: new Date().toISOString() });
  }

  list(runId?: string): AuditEvent[] {
    return this.events.filter((e) => (runId ? e.runId === runId : true));
  }
}

export type ApprovalStatus = 'pending' | 'approved' | 'rejected' | 'expired' | 'executed';

export interface ExecutionResult {
  ok: boolean;
  data?: unknown;
  error?: string;
  errorKind?: string;
}

export interface ApprovalRecord {
  id: string; // ACT-0001
  runId: string;
  tool: string;
  input: unknown;
  /** Motif + preuves citées — affiché À CÔTÉ du bouton (règle v1.1 : l'approbation protège l'exécution, pas la justesse). */
  rationale: string;
  status: ApprovalStatus;
  requestedAt: string;
  expiresAt: string;
  approvedBy?: string;
  approvedAt?: string;
  result?: ExecutionResult;
  executedAt?: string;
}

export type DecideReason = 'unknown' | 'already_decided' | 'expired' | 'not_approved';

export interface DecideResult {
  ok: boolean;
  reason?: DecideReason;
  record?: ApprovalRecord;
}

export interface ApprovalRequestInit {
  runId: string;
  tool: string;
  input: unknown;
  rationale: string;
  expiresInMs?: number;
}

export class ApprovalService {
  private readonly records = new Map<string, ApprovalRecord>();
  private counter = 0;

  constructor(private readonly deps: { audit: AuditLog; defaultTtlMs?: number }) {}

  request(init: ApprovalRequestInit): ApprovalRecord {
    this.counter += 1;
    const id = `ACT-${String(this.counter).padStart(4, '0')}`;
    const ttl = init.expiresInMs ?? this.deps.defaultTtlMs ?? 10 * 60_000;

    const record: ApprovalRecord = {
      id,
      runId: init.runId,
      tool: init.tool,
      input: init.input,
      rationale: init.rationale,
      status: 'pending',
      requestedAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + ttl).toISOString(),
    };
    this.records.set(id, record);
    this.deps.audit.append({
      runId: init.runId,
      actor: 'agent',
      event: 'approval.requested',
      detail: `${init.tool} — ${init.rationale}`,
    });
    return { ...record };
  }

  get(id: string): ApprovalRecord | undefined {
    const record = this.records.get(id);
    if (!record) return undefined;
    this.expireIfDue(record);
    return { ...record };
  }

  approve(id: string, approvedBy: string): DecideResult {
    const record = this.records.get(id);
    if (!record) return { ok: false, reason: 'unknown' };
    if (this.expireIfDue(record)) {
      return { ok: false, reason: 'expired', record: { ...record } };
    }
    if (record.status !== 'pending') {
      return { ok: false, reason: 'already_decided', record: { ...record } };
    }
    record.status = 'approved';
    record.approvedBy = approvedBy;
    record.approvedAt = new Date().toISOString();
    this.deps.audit.append({
      runId: record.runId,
      actor: approvedBy,
      event: 'approval.approved',
      detail: record.tool,
    });
    return { ok: true, record: { ...record } };
  }

  reject(id: string, decidedBy: string): DecideResult {
    const record = this.records.get(id);
    if (!record) return { ok: false, reason: 'unknown' };
    if (this.expireIfDue(record)) {
      return { ok: false, reason: 'expired', record: { ...record } };
    }
    if (record.status !== 'pending') {
      return { ok: false, reason: 'already_decided', record: { ...record } };
    }
    record.status = 'rejected';
    record.approvedBy = decidedBy;
    record.approvedAt = new Date().toISOString();
    this.deps.audit.append({
      runId: record.runId,
      actor: decidedBy,
      event: 'approval.rejected',
      detail: record.tool,
    });
    return { ok: true, record: { ...record } };
  }

  /** La seule porte vers l'exécution : statut approved requis. */
  markExecuted(id: string, result: ExecutionResult): DecideResult {
    const record = this.records.get(id);
    if (!record) return { ok: false, reason: 'unknown' };
    if (record.status === 'executed') {
      return { ok: false, reason: 'already_decided', record: { ...record } };
    }
    if (record.status !== 'approved') {
      // pending, rejected ou expired : l'invariant tient — pas d'exécution.
      return { ok: false, reason: 'not_approved', record: { ...record } };
    }
    record.status = 'executed';
    record.result = result;
    record.executedAt = new Date().toISOString();
    this.deps.audit.append({
      runId: record.runId,
      actor: record.approvedBy ?? 'unknown',
      event: 'action.executed',
      detail: record.tool,
    });
    return { ok: true, record: { ...record } };
  }

  list(filter?: { status?: ApprovalStatus }): ApprovalRecord[] {
    for (const record of this.records.values()) this.expireIfDue(record);
    const all = [...this.records.values()].map((r) => ({ ...r }));
    return filter?.status ? all.filter((r) => r.status === filter.status) : all;
  }

  pendingForRun(runId: string): ApprovalRecord[] {
    return this.list().filter((r) => r.runId === runId && r.status === 'pending');
  }

  /** Expiration paresseuse : constatée à la lecture, jamais programmée. */
  private expireIfDue(record: ApprovalRecord): boolean {
    if (record.status === 'pending' && Date.now() >= new Date(record.expiresAt).getTime()) {
      record.status = 'expired';
      this.deps.audit.append({
        runId: record.runId,
        actor: 'system',
        event: 'approval.expired',
        detail: record.tool,
      });
      return true;
    }
    return false;
  }
}
