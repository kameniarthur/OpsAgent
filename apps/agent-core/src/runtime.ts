import { ToolRegistry } from '@opsagent/tools';
import type { ToolDefinition } from '@opsagent/tools';
import { ApprovalService, InMemoryApprovalStore, InMemoryAuditLog } from './approvals.js';
import type { ApprovalStore, AuditLog } from './approvals.js';
import type { CodePlanner } from './agent/code-plan.js';
import type { Diagnostician } from './agent/diagnosis.js';
import type { Db } from './db/client.js';
import { InMemoryPullRequestStore } from './pull-requests.js';
import type { PullRequestPort } from './pull-requests.js';
import { InMemoryRunStore } from './store.js';
import type { RunStore } from './store.js';
import { PgApprovalStore } from './approvals-postgres.js';
import { PgAuditLog } from './audit-postgres.js';
import { PgRunStore } from './store-postgres.js';
import { SandboxRunner } from './sandbox.js';
import { WorktreeService } from './worktree.js';
import { createCodeTools } from './tools/code-tools.js';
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
  /** Module Code (P4) — absent si pas de planner fourni. */
  code?: { planner: CodePlanner; worktrees: WorktreeService; defaultRepoPath?: string };
  /** Les PR brouillons enregistrées (port — Octokit à brancher avec GITHUB_TOKEN). */
  pullRequests: PullRequestPort;
}

/**
 * Assemble le socle. Avec `db` : tout vit en Postgres (runs rejouables,
 * approbations durables, audit persistant). Sans : mémoire — démo, tests,
 * développement sans Docker. Le même contrat, jamais de comportement caché.
 *
 * Avec `codePlanner` : les outils du module Code (inspect_repository,
 * run_tests en sandbox, create_pull_request) rejoignent le registre —
 * la frontière s'applique au module Code comme à l'Incident.
 */
export function buildRuntime(
  demoAppUrl: string,
  opts: { diagnostician?: Diagnostician; db?: Db; codePlanner?: CodePlanner; codeRepoPath?: string } = {},
): Runtime {
  const registry = new ToolRegistry();
  const pullRequests = new InMemoryPullRequestStore();
  const worktrees = new WorktreeService();

  const tools: Array<ToolDefinition<any>> = [
    ...createDemoTools(demoAppUrl),
    ...createWriteTools(demoAppUrl),
    createRunbookTool(),
  ];

  if (opts.codePlanner) {
    tools.push(...createCodeTools({ sandbox: new SandboxRunner(), pullRequests }));
  }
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
    pullRequests,
    code: opts.codePlanner
      ? { planner: opts.codePlanner, worktrees, defaultRepoPath: opts.codeRepoPath }
      : undefined,
  };
}
