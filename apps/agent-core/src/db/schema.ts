import { bigserial, boolean, integer, pgTable, text, timestamp } from 'drizzle-orm/pg-core';

/**
 * Le schéma câblé de P3.5 — les quatre tables du flux incident.
 * `memories` (pgvector) et `eval_results` arrivent avec leurs fonctionnalités.
 * La référence de contrat reste docs/db/schema.sql.
 *
 * Correction v1.1 n°3 : tool_calls stocke les sorties redactées — le run est
 * réellement rejouable, pas seulement expliqué.
 */

export const agentRuns = pgTable('agent_runs', {
  id: text('id').primaryKey(), // INC-0001 — généré côté applicatif
  type: text('type').notNull(),
  trigger: text('trigger').notNull(),
  status: text('status').notNull(),
  costTokens: integer('cost_tokens').notNull().default(0),
  budgetTokens: integer('budget_tokens').notNull().default(0),
  startedAt: timestamp('started_at', { withTimezone: true, mode: 'string' }).notNull(),
  endedAt: timestamp('ended_at', { withTimezone: true, mode: 'string' }),
  /** Correction v1.1 n°3 : le diagnostic est stocké — le run est rejouable, diagnostic compris. */
  result: text('result'),
});

export const toolCalls = pgTable('tool_calls', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  runId: text('run_id')
    .notNull()
    .references(() => agentRuns.id),
  tool: text('tool').notNull(),
  permission: text('permission').notNull(),
  redactedInput: text('redacted_input').notNull(),
  redactedOutput: text('redacted_output'),
  ok: boolean('ok').notNull(),
  errorKind: text('error_kind'),
  durationMs: integer('duration_ms').notNull(),
  startedAt: timestamp('started_at', { withTimezone: true, mode: 'string' }).notNull(),
});

export const agentActions = pgTable('agent_actions', {
  id: text('id').primaryKey(), // ACT-0001
  runId: text('run_id')
    .notNull()
    .references(() => agentRuns.id),
  tool: text('tool').notNull(),
  payload: text('payload').notNull(), // JSON redacté
  rationale: text('rationale').notNull(),
  status: text('status').notNull(),
  requestedAt: timestamp('requested_at', { withTimezone: true, mode: 'string' }).notNull(),
  approvedBy: text('approved_by'),
  approvedAt: timestamp('approved_at', { withTimezone: true, mode: 'string' }),
  expiresAt: timestamp('expires_at', { withTimezone: true, mode: 'string' }).notNull(),
  result: text('result'), // JSON — le résultat de l'exécution
  executedAt: timestamp('executed_at', { withTimezone: true, mode: 'string' }),
});

export const auditEvents = pgTable('audit_events', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  runId: text('run_id')
    .notNull()
    .references(() => agentRuns.id),
  actor: text('actor').notNull(),
  event: text('event').notNull(),
  detail: text('detail'),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' }).notNull(),
});
