import Fastify from 'fastify';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { ToolRegistry, TraceEntry } from '@opsagent/tools';
import type { RunStore } from './store.js';

export interface AppDeps {
  registry: ToolRegistry;
  store: RunStore;
}

/**
 * L'API de P1 — la couche d'entrée du schéma d'architecture (cadrage §9.2).
 * Le webhook générique est LE chemin principal (correction v1.1 n°2) ;
 * Slack arrive en P2 comme surcouche de démo.
 */
export function buildApp({ registry, store }: AppDeps, opts: { logger?: boolean } = {}): FastifyInstance {
  const app = Fastify({ logger: opts.logger ?? false, disableRequestLogging: true });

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

    const runId = store.createRun({ type: 'incident', trigger: 'webhook' });
    const trace = (entry: TraceEntry): void => {
      store.addToolCall(entry);
    };
    const call = (tool: string, input: unknown) => registry.call(tool, input, { runId, trace });

    // Collecte parallèle des signaux. registry.call ne lève jamais :
    // un outil indisponible devient un signal dégradé, pas un crash du run (dégradation honnête, INC-12).
    const [logs, health, queue] = await Promise.all([
      call('read_logs', { service, windowMinutes: 5, limit: 200 }),
      call('check_health', { service }),
      call('inspect_queue', { service }),
    ]);

    store.endRun(runId, 'completed');
    reply.code(201);
    return {
      runId,
      status: 'completed',
      signals: { logs, health, queue },
      trace: store.getTrace(runId),
    };
  });

  app.get('/runs', async () => ({ runs: store.listRuns() }));

  app.get('/runs/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const run = store.getRun(id);
    if (!run) {
      reply.code(404);
      return { ok: false, error: 'run inconnu' };
    }
    return { run, trace: store.getTrace(run.id) };
  });

  return app;
}
