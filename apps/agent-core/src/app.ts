import Fastify from 'fastify';
import cors from '@fastify/cors';
import { simpleGit } from 'simple-git';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { ToolOutput, ToolRegistry, TraceEntry } from '@opsagent/tools';
import { applyPlan, validatePlan } from './agent/code-plan.js';
import type { CodeIssue, CodePlanner } from './agent/code-plan.js';
import type { ApprovalRecord, ApprovalService, ApprovalStatus, AuditLog } from './approvals.js';
import { validateProposal } from './agent/diagnosis.js';
import type { Diagnostician, IncidentSummary, ProposedAction } from './agent/diagnosis.js';
import type { PullRequestPort } from './pull-requests.js';
import type { RunbookHit } from './runbooks.js';
import type { SandboxResult } from './sandbox.js';
import type { RunStore } from './store.js';
import type { WorktreeService } from './worktree.js';

export interface AppDeps {
  registry: ToolRegistry;
  store: RunStore;
  approvals: ApprovalService;
  audit: AuditLog;
  /** Absent → dégradation honnête : signaux collectés, note explicite, aucune invention. */
  diagnostician?: Diagnostician;
  /** Absent → POST /runs/code répond que le module Code n'est pas configuré. */
  code?: { planner: CodePlanner; worktrees: WorktreeService; defaultRepoPath?: string };
  pullRequests: PullRequestPort;
}

/**
 * L'API P2/P3.5 — le cycle complet du module Incident :
 *   POST /runs/incident        signaux → diagnostic structuré → propositions (rien exécuté)
 *   GET  /approvals            la file visible du centre d'approbation
 *   POST /approvals/:id/approve   le « oui » humain → exécution tracée + audit
 *   POST /approvals/:id/reject    le refus → rien ne bouge
 *
 * Le webhook générique reste LE chemin principal (correction v1.1 n°2) ;
 * Slack arrive en surcouche et appellera ces mêmes routes.
 */
export function buildApp(deps: AppDeps, opts: { logger?: boolean } = {}): FastifyInstance {
  const { registry, store, approvals, audit, diagnostician, code, pullRequests } = deps;
  const app = Fastify({ logger: opts.logger ?? false });

  // CORS limité aux origines locales de développement (dashboard sur :3000).
  // Jamais origin: true — la frontière vaut aussi côté HTTP.
  const isLocalDevOrigin = (origin: string): boolean =>
    /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);

  app.register(cors, {
    origin: (origin, callback) => {
      if (origin === undefined || isLocalDevOrigin(origin)) {
        callback(null, true);
      } else {
        callback(new Error('origine non autorisée'), false);
      }
    },
    methods: ['GET', 'POST'],
  });

  app.get('/up', async () => ({ ok: true, service: 'agent-core' }));

  app.get('/tools', async () => ({ tools: registry.list() }));

  const incidentBody = z.object({ service: z.string().min(1) });

  app.post('/runs/incident', async (request, reply) => {
    const parsed = incidentBody.safeParse(request.body);
    if (!parsed.success) {
      reply.code(400);
      return { ok: false, error: 'corps requis : { "service": string }' };
    }
    const { service } = parsed.data;

    const runId = await store.createRun({ type: 'incident', trigger: 'webhook' });
    const trace = async (entry: TraceEntry): Promise<void> => {
      await store.addToolCall(entry);
    };
    const call = (tool: string, input: unknown) => registry.call(tool, input, { runId, trace });

    // 1. Collecte parallèle des signaux (registry.call ne lève jamais).
    const [logs, health, queue] = await Promise.all([
      call('read_logs', { service, windowMinutes: 5, limit: 200 }),
      call('check_health', { service }),
      call('inspect_queue', { service }),
    ]);

    // 2. Runbooks pertinents (INC-05), injectés dans le contexte du diagnostic.
    const runbooksResult = await call('search_runbooks', {
      symptoms: buildSymptoms(service, { logs, health, queue }),
    });
    const runbookHits = extractRunbookHits(runbooksResult);

    // 3. Diagnostic structuré → propositions validées par le registre.
    let summary: IncidentSummary | undefined;
    let note: string | undefined;
    const suggestions: ProposedAction[] = [];
    const invalid: Array<{ action: ProposedAction; reason: string }> = [];
    const approvalRecords: ApprovalRecord[] = [];

    if (diagnostician) {
      try {
        summary = await diagnostician.diagnose({ service, signals: { logs, health, queue }, runbooks: runbookHits });
        for (const action of summary.actions) {
          const verdict = validateProposal(registry, action);
          if (verdict.kind === 'invalid') {
            invalid.push({ action: verdict.action, reason: verdict.reason });
          } else if (verdict.kind === 'write') {
            approvalRecords.push(
              await approvals.request({ runId, tool: action.tool, input: action.input, rationale: action.rationale }),
            );
          } else {
            suggestions.push(verdict.action);
          }
        }
      } catch (err) {
        summary = undefined;
        note = `échec du diagnostic : ${err instanceof Error ? err.message : String(err)} — signaux conservés, aucune action proposée`;
      }
    } else {
      note = "modèle non configuré (MODEL_PROVIDER) — signaux collectés, diagnostic absent : dégradation honnête, pas d'invention";
    }

    await store.endRun(runId, 'completed', { summary, note, actions: { suggestions, approvals: approvalRecords, invalid } });
    reply.code(201);
    return {
      runId,
      status: 'completed',
      summary,
      note,
      actions: { suggestions, approvals: approvalRecords, invalid },
      signals: { logs, health, queue },
      trace: await store.getTrace(runId),
    };
  });

  app.get('/runs', async () => ({ runs: await store.listRuns() }));

  app.get('/pull-requests', async () => ({ pullRequests: pullRequests.list() }));

  const codeBody = z.object({
    repoPath: z.string().min(1).optional(),
    issue: z.object({
      number: z.number().int().positive().optional(),
      title: z.string().min(1),
      description: z.string().min(1),
    }),
  });

  /**
   * POST /runs/code — le cycle COD (P4) : issue → plan publié → patch dans un
   * worktree JETABLE → tests en sandbox → si vert : create_pull_request en
   * ATTENTE D'APPROBATION. La frontière vaut pour le code comme pour l'ops :
   * l'agent prépare tout, l'humain ouvre la PR (COD-09), et sandbox rouge =
   * aucune PR, jamais (COD-10).
   */
  app.post('/runs/code', async (request, reply) => {
    if (!code) {
      reply.code(503);
      return { ok: false, error: 'module Code non configuré (codePlanner requis au runtime)' };
    }
    const parsed = codeBody.safeParse(request.body);
    if (!parsed.success) {
      reply.code(400);
      return { ok: false, error: 'corps requis : { repoPath?, issue: { number?, title, description } }' };
    }
    const repoPath = parsed.data.repoPath ?? code.defaultRepoPath;
    if (!repoPath) {
      reply.code(400);
      return { ok: false, error: 'repoPath requis (ou defaultRepoPath au runtime)' };
    }
    const issue: CodeIssue = parsed.data.issue;

    const runId = await store.createRun({ type: 'code', trigger: 'webhook' });
    const trace = async (entry: TraceEntry): Promise<void> => {
      await store.addToolCall(entry);
    };
    const call = (tool: string, input: unknown) => registry.call(tool, input, { runId, trace });

    // 1. Inspection réelle du dépôt (lecture, tracée) — COD-03.
    const inspected = await call('inspect_repository', { repoPath });

    // 2. Le plan, publié AVANT toute écriture (COD-04).
    const plan = await code.planner.plan({ issue, repoPath });

    // 3. Le garde-fou : le planner propose, validatePlan décide.
    const verdict = validatePlan(repoPath, plan);
    if (!verdict.ok) {
      const invalidResult = { plan, invalid: verdict.errors, inspected: inspected.ok };
      await store.endRun(runId, 'completed', invalidResult);
      reply.code(201);
      return {
        runId,
        status: 'completed',
        result: invalidResult,
        note: 'plan écarté par le garde-fou — aucune écriture effectuée',
        trace: await store.getTrace(runId),
      };
    }

    // 4. Worktree jetable (COD-05) — la branche courante n'existe pas pour nous.
    const branch = `agent/issue-${issue.number ?? runId.toLowerCase()}`;
    const handle = await code.worktrees.create(repoPath, branch);

    try {
      // 5. Le patch vit dans la copie, jamais dans le dépôt.
      await applyPlan(handle.worktreePath, plan);
      const git = simpleGit(handle.worktreePath);
      await git.add('.');
      // Identité de commit limitée à CETTE commande (-c) — aucune écriture de config.
      await git.raw([
        '-c', 'user.name=OpsAgent Agent',
        '-c', 'user.email=agent@opsagent.local',
        'commit', '-m', plan.title, '--no-verify',
      ]);

      // 6. Validation en sandbox (COD-08) — outil VALIDATION, libre et tracé.
      const tests = await call('run_tests', {
        command: plan.testCommand,
        workdir: handle.worktreePath,
      });
      const sandbox = (tests.data ?? undefined) as SandboxResult | undefined;

      if (tests.ok && sandbox) {
        // 7. La PR brouillon est PRÊTE — ouverte seulement après le clic humain.
        const prBody = [
          `## Objet`,
          issue.description,
          '',
          `## Plan exécuté`,
          ...plan.steps.map((step, i) => `${i + 1}. ${step}`),
          '',
          `## Modifs`,
          ...plan.files.map((f) => `- ${f.path} : ${f.replaces.map((r) => `« ${r.from} » → « ${r.to} »`).join(' ; ')}`),
          '',
          `## Vérifications (sandbox : réseau coupé)`,
          `- tests : exit ${sandbox.exitCode}, ${sandbox.durationMs} ms`,
          '',
          `Décision humaine requise : merge non effectué par l'agent (COD-12).`,
        ].join('\n');

        const approval = await approvals.request({
          runId,
          tool: 'create_pull_request',
          input: { title: plan.title, branch, body: prBody, runId },
          rationale: `tests verts en sandbox (exit ${sandbox.exitCode}) — plan : ${plan.steps.join(' ; ')}`,
        });

        const greenResult = {
          plan,
          tests: sandbox,
          approval: {
            id: approval.id,
            tool: approval.tool,
            status: approval.status,
            rationale: approval.rationale,
          },
          branch,
          worktree: handle.worktreePath,
        };
        await store.endRun(runId, 'completed', greenResult);
        reply.code(201);
        return { runId, status: 'completed', result: greenResult, trace: await store.getTrace(runId) };
      }

      // COD-10 : rouge → aucune PR, le rapport joint au run.
      const refusedResult = {
        plan,
        tests: sandbox,
        refused: `sandbox rouge (exit ${sandbox?.exitCode ?? '?'}${sandbox?.timedOut ? ', timeout' : ''}) — aucune PR ouverte (COD-10)`,
        branch,
      };
      await store.endRun(runId, 'completed', refusedResult);
      reply.code(201);
      return { runId, status: 'completed', result: refusedResult, trace: await store.getTrace(runId) };
    } finally {
      // Le checkout est jetable — la branche survit (elle porte le patch).
      await code.worktrees.remove(repoPath, handle.worktreePath).catch(() => undefined);
    }
  });

  app.get('/runs/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const run = await store.getRun(id);
    if (!run) {
      reply.code(404);
      return { ok: false, error: 'run inconnu' };
    }
    return { run, trace: await store.getTrace(run.id), audit: await audit.list(run.id) };
  });

  const statuses: ApprovalStatus[] = ['pending', 'approved', 'rejected', 'expired', 'executed'];

  app.get('/approvals', async (request) => {
    const { status } = (request.query ?? {}) as { status?: string };
    const filter =
      status && statuses.includes(status as ApprovalStatus) ? { status: status as ApprovalStatus } : undefined;
    return { approvals: await approvals.list(filter) };
  });

  const decisionBody = z.object({ approvedBy: z.string().min(1) });

  app.post('/approvals/:id/approve', async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = decisionBody.safeParse(request.body);
    if (!parsed.success) {
      reply.code(400);
      return { ok: false, error: 'corps requis : { "approvedBy": string }' };
    }
    const { approvedBy } = parsed.data;

    const decision = await approvals.approve(id, approvedBy);
    if (!decision.ok || !decision.record) {
      reply.code(409);
      return { ok: false, reason: decision.reason, approval: decision.record };
    }
    const record = decision.record;

    // La seule porte vers l'exécution : jeton d'approbation + trace + audit.
    const trace = async (entry: TraceEntry): Promise<void> => {
      await store.addToolCall(entry);
    };
    const execution = await registry.call(record.tool, record.input, {
      runId: record.runId,
      approval: {
        runId: record.runId,
        tool: record.tool,
        approvedBy,
        at: record.approvedAt ?? new Date().toISOString(),
      },
      trace,
    });
    const marked = await approvals.markExecuted(record.id, {
      ok: execution.ok,
      data: execution.data,
      error: execution.error,
      errorKind: execution.errorKind,
    });

    return { ok: marked.ok, approval: marked.record, execution };
  });

  app.post('/approvals/:id/reject', async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = decisionBody.safeParse(request.body);
    if (!parsed.success) {
      reply.code(400);
      return { ok: false, error: 'corps requis : { "approvedBy": string }' };
    }
    const decision = await approvals.reject(id, parsed.data.approvedBy);
    if (!decision.ok || !decision.record) {
      reply.code(409);
      return { ok: false, reason: decision.reason, approval: decision.record };
    }
    return { ok: true, approval: decision.record };
  });

  return app;
}

/** Construit les symptônes pour la recherche de runbooks depuis les signaux redactés. */
function buildSymptoms(
  service: string,
  signals: { logs: ToolOutput; health: ToolOutput; queue: ToolOutput },
): string {
  const parts: string[] = [service];

  if (signals.health.ok && isRecord(signals.health.data)) {
    parts.push(`worker=${String(signals.health.data['worker'] ?? 'inconnu')}`);
  }
  if (signals.queue.ok && isRecord(signals.queue.data)) {
    const queue = signals.queue.data['queue'];
    if (isRecord(queue)) parts.push(`failed=${String(queue['failed'] ?? 0)}`);
  }
  if (signals.logs.ok && isRecord(signals.logs.data) && Array.isArray(signals.logs.data['lines'])) {
    const lines = signals.logs.data['lines'] as Array<{ level?: unknown; message?: unknown }>;
    for (const line of lines.slice(0, 3)) {
      if (line.level === 'error' && typeof line.message === 'string') parts.push(line.message);
    }
  } else {
    parts.push('logs indisponibles');
  }
  return parts.join(' ');
}

function extractRunbookHits(result: ToolOutput): RunbookHit[] {
  if (!result.ok || !isRecord(result.data)) return [];
  const hits = result.data['hits'];
  return Array.isArray(hits) ? (hits as RunbookHit[]) : [];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
