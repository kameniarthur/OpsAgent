import { asc, eq } from 'drizzle-orm';
import { auditEvents } from './db/schema.js';
import type { Db } from './db/client.js';
import type { AuditEvent, AuditLog } from './approvals.js';

type AuditRow = typeof auditEvents.$inferSelect;

/** Backend Postgres du journal d'audit — immuable, filtrable par run. */
export class PgAuditLog implements AuditLog {
  constructor(private readonly db: Db) {}

  async append(event: Omit<AuditEvent, 'at'>): Promise<void> {
    await this.db.insert(auditEvents).values({
      runId: event.runId,
      actor: event.actor,
      event: event.event,
      detail: event.detail ?? null,
      createdAt: new Date().toISOString(),
    });
  }

  async list(runId?: string): Promise<AuditEvent[]> {
    const rows: AuditRow[] = runId
      ? await this.db.select().from(auditEvents).where(eq(auditEvents.runId, runId))
      : await this.db.select().from(auditEvents);
    return [...rows]
      .sort((a, b) => a.id - b.id)
      .map((row) => ({
        runId: row.runId,
        actor: row.actor,
        event: row.event,
        detail: row.detail ?? undefined,
        at: row.createdAt,
      }));
  }
}
