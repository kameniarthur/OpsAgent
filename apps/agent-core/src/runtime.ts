import { ToolRegistry } from '@opsagent/tools';
import type { ToolDefinition } from '@opsagent/tools';
import { ApprovalService, InMemoryAuditLog } from './approvals.js';
import type { AuditLog } from './approvals.js';
import type { Diagnostician } from './agent/diagnosis.js';
import { InMemoryRunStore } from './store.js';
import { createDemoTools } from './tools/demo-tools.js';
import { createRunbookTool } from './tools/runbook-tools.js';
import { createWriteTools } from './tools/write-tools.js';

export interface Runtime {
  registry: ToolRegistry;
  store: InMemoryRunStore;
  approvals: ApprovalService;
  audit: AuditLog;
  tools: Array<ToolDefinition<any>>;
  diagnostician?: Diagnostician;
}

/** Assemble le socle P2 : registre (lectures + écritures + runbooks), approbations, audit. */
export function buildRuntime(demoAppUrl: string, opts: { diagnostician?: Diagnostician } = {}): Runtime {
  const tools = [...createDemoTools(demoAppUrl), ...createWriteTools(demoAppUrl), createRunbookTool()];
  const registry = new ToolRegistry();
  for (const tool of tools) registry.register(tool);

  const audit = new InMemoryAuditLog();
  return {
    registry,
    store: new InMemoryRunStore(),
    approvals: new ApprovalService({ audit, defaultTtlMs: 10 * 60_000 }),
    audit,
    tools,
    diagnostician: opts.diagnostician,
  };
}
