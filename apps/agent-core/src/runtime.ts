import { ToolRegistry } from '@opsagent/tools';
import type { ToolDefinition } from '@opsagent/tools';
import { ApprovalService, InMemoryApprovalStore, InMemoryAuditLog } from './approvals.js';
import type { ApprovalStore, AuditLog } from './approvals.js';
import type { Db } from './db/client.js';
import type { Diagnostician } from './agent/diagnosis.js';
import { InMemoryRunStore } from './store.js';
import type { RunStore } from './store.js';
import { PgApprovalStore } from './approvals-postgres.js';
import { PgAuditLog } from './audit-postgres.js';
import { PgRunStore } from './store-postgres.js';
import { createDemoTools } from './tools/demo-tools.js';
import { createRunbookTool } from './tools/runbook-tools.js';
import { createWriteTools } from './tools/write-tools.js';

export interface Runtime {
  registry: ToolRegistry;
  store: RunStore;
  approvals: ApprovalService;
  audit: AuditLog;
  tools: Array<ToolDefinition<any>>;
  diagnostician?: Diagnostician;
}

/**
 * Assemble le socle. Avec `db` : tout vit en Postgres (runs rejouables,
 * approbations durables, audit persistant). Sans : mémoire — démo, tests,
 * développement sans Docker. Le même contrat, jamais de comportement caché.
 */
export function buildRuntime(
  demoAppUrl: string,
  opts: { diagnostician?: Diagnostician; db?: Db } = {},
): Runtime {
  const tools = [...createDemoTools(demoAppUrl), ...createWriteTools(demoAppUrl), createRunbookTool()];
  const registry = new ToolRegistry();
  for (const tool of tools) registry.register(tool);

  let store: RunStore;
  let approvalStore: ApprovalStore;
  let audit: AuditLog;

  if (opts.db) {
    store = new PgRunStore(opts.db);
    approvalStore = new PgApprovalStore(opts.db);
    audit = new PgAuditLog(opts.db);
  } else {
    store = new InMemoryRunStore();
    approvalStore = new InMemoryApprovalStore();
    audit = new InMemoryAuditLog();
  }

  return {
    registry,
    store,
    approvals: new ApprovalService({ store: approvalStore, audit, defaultTtlMs: 10 * 60_000 }),
    audit,
    tools,
    diagnostician: opts.diagnostician,
  };
}
