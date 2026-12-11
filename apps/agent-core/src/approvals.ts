/**
 * ApprovalService — le niveau 3 de la frontière : « aucun outil d'écriture
 * ne s'exécute sans approbation humaine explicite, horodatée, audité ».
 *
 * P3.5 : la logique (transitions, expiration, audit) reste ICI, unique —
 * le stockage passe par le port ApprovalStore (mémoire ou Postgres).
 * Une seule implémentation des règles, deux backends.
 *
 * Transitions (immuables, une seule fois chacune) :
 *   pending ──approve──▶ approved ──markExecuted──▶ executed
 *      │                                        ▲
 *      ├── reject ──▶ rejected          (exécution refusée)
 *      └── expiration paresseuse ──▶ expired
 *
 * L'expiration est constatée à la LECTURE (get/list/approve), pas par un timer.
 */

export interface AuditEvent {
  runId: string;
  actor: string;
  event: string;
  detail?: string;
  at: string;
}

export interface AuditLog {
  append(event: Omit<AuditEvent, 'at'>): Promise<void>;
  list(runId?: string): Promise<AuditEvent[]>;
}

/** Journal mémoire — la table audit_events prend ce contrat en P3.5. */
export class InMemoryAuditLog implements AuditLog {
  private readonly events: AuditEvent[] = [];

  async append(event: Omit<AuditEvent, 'at'>): Promise<void> {
    this.events.push({ ...event, at: new Date().toISOString() });
  }

  async list(runId?: string): Promise<AuditEvent[]> {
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

/** Le port de stockage — mémoire ou Postgres, au service choisit. */
export interface ApprovalStore {
  nextId(): Promise<string>;
  save(record: ApprovalRecord): Promise<void>;
  find(id: string): Promise<ApprovalRecord | undefined>;
  list(): Promise<ApprovalRecord[]>;
}

/** Backend mémoire du port. */
export class InMemoryApprovalStore implements ApprovalStore {
  private readonly records = new Map<string, ApprovalRecord>();
  private counter = 0;

  async nextId(): Promise<string> {
    this.counter += 1;
    return `ACT-${String(this.counter).padStart(4, '0')}`;
  }

  async save(record: ApprovalRecord): Promise<void> {
    this.records.set(record.id, { ...record });
  }

  async find(id: string): Promise<ApprovalRecord | undefined> {
    const record = this.records.get(id);
    return record ? { ...record } : undefined;
  }

  async list(): Promise<ApprovalRecord[]> {
    return [...this.records.values()].map((r) => ({ ...r }));
  }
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
  constructor(
    private readonly deps: { store: ApprovalStore; audit: AuditLog; defaultTtlMs?: number },
  ) {}

  async request(init: ApprovalRequestInit): Promise<ApprovalRecord> {
    const id = await this.deps.store.nextId();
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
    await this.deps.store.save(record);
    await this.deps.audit.append({
      runId: init.runId,
      actor: 'agent',
      event: 'approval.requested',
      detail: `${init.tool} — ${init.rationale}`,
    });
    return { ...record };
  }

  async get(id: string): Promise<ApprovalRecord | undefined> {
    const record = await this.deps.store.find(id);
    if (!record) return undefined;
    if (await this.expireIfDue(record)) await this.deps.store.save(record);
    return { ...record };
  }

  async approve(id: string, approvedBy: string): Promise<DecideResult> {
    const record = await this.deps.store.find(id);
    if (!record) return { ok: false, reason: 'unknown' };
    if (await this.expireIfDue(record)) {
      await this.deps.store.save(record);
      return { ok: false, reason: 'expired', record: { ...record } };
    }
    if (record.status !== 'pending') {
      return { ok: false, reason: 'already_decided', record: { ...record } };
    }
    record.status = 'approved';
    record.approvedBy = approvedBy;
    record.approvedAt = new Date().toISOString();
    await this.deps.store.save(record);
    await this.deps.audit.append({
      runId: record.runId,
      actor: approvedBy,
      event: 'approval.approved',
      detail: record.tool,
    });
    return { ok: true, record: { ...record } };
  }

  async reject(id: string, decidedBy: string): Promise<DecideResult> {
    const record = await this.deps.store.find(id);
    if (!record) return { ok: false, reason: 'unknown' };
    if (await this.expireIfDue(record)) {
      await this.deps.store.save(record);
      return { ok: false, reason: 'expired', record: { ...record } };
    }
    if (record.status !== 'pending') {
      return { ok: false, reason: 'already_decided', record: { ...record } };
    }
    record.status = 'rejected';
    record.approvedBy = decidedBy;
    record.approvedAt = new Date().toISOString();
    await this.deps.store.save(record);
    await this.deps.audit.append({
      runId: record.runId,
      actor: decidedBy,
      event: 'approval.rejected',
      detail: record.tool,
    });
    return { ok: true, record: { ...record } };
  }

  /** La seule porte vers l'exécution : statut approved requis. */
  async markExecuted(id: string, result: ExecutionResult): Promise<DecideResult> {
    const record = await this.deps.store.find(id);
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
    await this.deps.store.save(record);
    await this.deps.audit.append({
      runId: record.runId,
      actor: record.approvedBy ?? 'unknown',
      event: 'action.executed',
      detail: record.tool,
    });
    return { ok: true, record: { ...record } };
  }

  async list(filter?: { status?: ApprovalStatus }): Promise<ApprovalRecord[]> {
    const all = await this.deps.store.list();
    for (const record of all) {
      if (await this.expireIfDue(record)) await this.deps.store.save(record);
    }
    return filter?.status ? all.filter((r) => r.status === filter.status) : all;
  }

  async pendingForRun(runId: string): Promise<ApprovalRecord[]> {
    const all = await this.list();
    return all.filter((r) => r.runId === runId && r.status === 'pending');
  }

  /** Expiration paresseuse : constatée à la lecture, jamais programmée. */
  private async expireIfDue(record: ApprovalRecord): Promise<boolean> {
    if (record.status === 'pending' && Date.now() >= new Date(record.expiresAt).getTime()) {
      record.status = 'expired';
      await this.deps.audit.append({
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
