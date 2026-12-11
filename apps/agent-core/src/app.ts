import Fastify from 'fastify';
import cors from '@fastify/cors';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { ToolOutput, ToolRegistry, TraceEntry } from '@opsagent/tools';
import type { ApprovalRecord, ApprovalService, ApprovalStatus, AuditLog } from './approvals.js';
import { validateProposal } from './agent/diagnosis.js';
import type { Diagnostician, IncidentSummary, ProposedAction } from './agent/diagnosis.js';
import type { RunbookHit } from './runbooks.js';
import type { RunStore } from './store.js';

export interface AppDeps {
  registry: ToolRegistry;
  store: RunStore;
  approvals: ApprovalService;
  audit: AuditLog;
  /** Absent → dégradation honnête : signaux collectés, note explicite, aucune invention. */
  diagnostician?: Diagnostician;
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
  const { registry, store, approvals, audit, diagnostician } = deps;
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
