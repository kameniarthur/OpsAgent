import { asc, eq, sql } from 'drizzle-orm';
import { agentActions } from './db/schema.js';
import type { Db } from './db/client.js';
import type { ApprovalRecord, ApprovalStore, ExecutionResult } from './approvals.js';

/**
 * Backend Postgres du port ApprovalStore — la file d'approbation durable.
 * Les identifiants ACT-nnnn continuent au-delà du max existant : la file
 * survit aux redémarrages sans collision.
 */
export class PgApprovalStore implements ApprovalStore {
  constructor(private readonly db: Db) {}

  async nextId(): Promise<string> {
    const result = await this.db.execute(
      sql`SELECT COALESCE(MAX(CAST(SUBSTRING(id FROM 5) AS INTEGER)), 0) + 1 AS n FROM ${agentActions}`,
    );
    const rows = extractRows(result);
    const next = Number(rows[0]?.n ?? 1);
    return `ACT-${String(next).padStart(4, '0')}`;
  }

  async save(record: ApprovalRecord): Promise<void> {
    const values = {
      id: record.id,
      runId: record.runId,
      tool: record.tool,
      payload: JSON.stringify(record.input ?? {}),
      rationale: record.rationale,
      status: record.status,
      requestedAt: record.requestedAt,
      approvedBy: record.approvedBy ?? null,
      approvedAt: record.approvedAt ?? null,
      expiresAt: record.expiresAt,
      result: record.result !== undefined ? JSON.stringify(record.result) : null,
      executedAt: record.executedAt ?? null,
    };
    await this.db
      .insert(agentActions)
      .values(values)
      .onConflictDoUpdate({ target: agentActions.id, set: values });
  }

  async find(id: string): Promise<ApprovalRecord | undefined> {
    const rows = await this.db.select().from(agentActions).where(eq(agentActions.id, id)).limit(1);
    const row = rows[0];
    return row ? toRecord(row) : undefined;
  }

  async list(): Promise<ApprovalRecord[]> {
    const rows = await this.db.select().from(agentActions).orderBy(asc(agentActions.id));
    return rows.map(toRecord);
  }
}

type ActionRow = typeof agentActions.$inferSelect;

function toRecord(row: ActionRow): ApprovalRecord {
  return {
    id: row.id,
    runId: row.runId,
    tool: row.tool,
    input: parseJson(row.payload),
    rationale: row.rationale,
    status: row.status as ApprovalRecord['status'],
    requestedAt: row.requestedAt,
    expiresAt: row.expiresAt,
    approvedBy: row.approvedBy ?? undefined,
    approvedAt: row.approvedAt ?? undefined,
    result: row.result !== null ? (parseJson(row.result) as ExecutionResult) : undefined,
    executedAt: row.executedAt ?? undefined,
  };
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return { irreparable: text };
  }
}

/** drizzle/postgres-js : db.execute retourne directement les lignes ; on accepte aussi { rows }. */
function extractRows(result: unknown): Array<Record<string, unknown>> {
  if (Array.isArray(result)) return result as Array<Record<string, unknown>>;
  const wrapped = result as { rows?: Array<Record<string, unknown>> };
  return wrapped.rows ?? [];
}
