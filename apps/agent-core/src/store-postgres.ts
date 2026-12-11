import { asc, desc, eq, sql } from 'drizzle-orm';
import { agentRuns, toolCalls } from './db/schema.js';
import type { Db } from './db/client.js';
import type { RunRecord, RunStore } from './store.js';
import type { TraceEntry } from '@opsagent/tools';

/**
 * Backend Postgres du port RunStore — le run est réellement REJOUABLE :
 * trace, diagnostic et statut vivent en base (correction v1.1 n°3).
 *
 * Identifiants INC-nnnn : le compteur reprend au-delà du max existant —
 * le format de démo survit aux redémarrages (limite documentée : la
 * génération d'id suppose un seul process d'écriture, ce qui est le cas
 * en P3 ; une séquence dédiée viendra avec le multi-process).
 */
export class PgRunStore implements RunStore {
  constructor(private readonly db: Db) {}

  async createRun(init: { type: string; trigger: string }): Promise<string> {
    const prefix = init.type === 'incident' ? 'INC' : init.type === 'code' ? 'CODE' : 'RUN';
    const result = await this.db.execute(
      sql`SELECT COALESCE(MAX(CAST(SUBSTRING(id FROM 5) AS INTEGER)), 0) + 1 AS n FROM ${agentRuns} WHERE id LIKE ${prefix + '-%'}`,
    );
    const rows = extractRows(result);
    const next = Number(rows[0]?.n ?? 1);
    const id = `${prefix}-${String(next).padStart(4, '0')}`;

    await this.db.insert(agentRuns).values({
      id,
      type: init.type,
      trigger: init.trigger,
      status: 'running',
      startedAt: new Date().toISOString(),
    });
    return id;
  }

  async endRun(id: string, status: string, result?: unknown): Promise<void> {
    await this.db
      .update(agentRuns)
      .set({
        status,
        endedAt: new Date().toISOString(),
        ...(result !== undefined ? { result: JSON.stringify(result) } : {}),
      })
      .where(eq(agentRuns.id, id));
  }

  async getRun(id: string): Promise<RunRecord | undefined> {
    const rows = await this.db.select().from(agentRuns).where(eq(agentRuns.id, id)).limit(1);
    const row = rows[0];
    if (!row) return undefined;
    return {
      id: row.id,
      type: row.type,
      trigger: row.trigger,
      status: row.status,
      startedAt: row.startedAt,
      endedAt: row.endedAt ?? undefined,
      result: row.result !== null ? parseJson(row.result) : undefined,
    };
  }

  async listRuns(): Promise<RunRecord[]> {
    const rows = await this.db
      .select()
      .from(agentRuns)
      .orderBy(desc(agentRuns.startedAt), desc(agentRuns.id));
    return rows.map((row) => ({
      id: row.id,
      type: row.type,
      trigger: row.trigger,
      status: row.status,
      startedAt: row.startedAt,
      endedAt: row.endedAt ?? undefined,
      result: row.result !== null ? parseJson(row.result) : undefined,
    }));
  }

  async addToolCall(entry: TraceEntry): Promise<void> {
    await this.db.insert(toolCalls).values({
      runId: entry.runId,
      tool: entry.tool,
      permission: entry.permission,
      redactedInput: JSON.stringify(entry.input ?? {}),
      redactedOutput: entry.output !== undefined ? JSON.stringify(entry.output) : null,
      ok: entry.ok,
      errorKind: entry.errorKind ?? null,
      durationMs: entry.durationMs,
      startedAt: entry.startedAt,
    });
  }

  async getTrace(runId: string): Promise<TraceEntry[]> {
    const rows = await this.db
      .select()
      .from(toolCalls)
      .where(eq(toolCalls.runId, runId))
      .orderBy(asc(toolCalls.id));
    return rows.map((row) => ({
      runId: row.runId,
      tool: row.tool,
      permission: row.permission as TraceEntry['permission'],
      input: parseJson(row.redactedInput),
      output: row.redactedOutput !== null ? parseJson(row.redactedOutput) : undefined,
      ok: row.ok,
      errorKind: (row.errorKind ?? undefined) as TraceEntry['errorKind'],
      durationMs: row.durationMs,
      startedAt: row.startedAt,
    }));
  }
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return { irreparable: text };
  }
}

/**
 * drizzle/postgres-js : db.execute retourne directement la liste des lignes ;
 * d'autres drivers l'enveloppent dans { rows }. On accepte les deux.
 */
function extractRows(result: unknown): Array<Record<string, unknown>> {
  if (Array.isArray(result)) return result as Array<Record<string, unknown>>;
  const wrapped = result as { rows?: Array<Record<string, unknown>> };
  return wrapped.rows ?? [];
}
