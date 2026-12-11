import http from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { buildRuntime } from '../src/runtime.js';
import type { Diagnostician, IncidentSummary } from '../src/agent/diagnosis.js';

/**
 * TDD C4 — le cycle complet du module Incident, le scénario INC-1042 :
 *
 *   alerte → signaux → diagnostic structuré → propositions d'actions
 *   → (rien n'est exécuté) → approbation humaine → exécution tracée → audit.
 *
 * Le modèle est un FAKE scripté : la boucle est testée sans dépendre d'un
 * fournisseur. L'adaptateur réel (Vercel AI SDK) est isolé en C5.
 */

let stub: http.Server;
let baseUrl: string;
const internalCalls: string[] = [];

beforeAll(async () => {
  stub = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://stub');
    const send = (code: number, body: unknown): void => {
      res.writeHead(code, { 'content-type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(body));
    };
    if (req.method === 'GET' && url.pathname === '/up') {
      return send(200, { ok: true, app: 'billing-api', worker: 'dead' });
    }
    if (req.method === 'GET' && url.pathname === '/status') {
      return send(200, { app: 'billing-api', worker: 'dead', queue: { pending: 15, failed: 9 } });
    }
    if (req.method === 'GET' && url.pathname === '/logs') {
      return send(200, {
        app: 'billing-api',
        count: 1,
        lines: [{ level: 'error', message: 'connect ECONNREFUSED — worker indisponible' }],
      });
    }
    if (req.method === 'POST' && url.pathname === '/internal/restart-worker') {
      internalCalls.push('restart-worker');
      return send(200, { ok: true, worker: 'alive', queue: { pending: 15, failed: 9 } });
    }
    if (req.method === 'POST' && url.pathname === '/internal/clear-cache') {
      internalCalls.push('clear-cache');
      return send(200, { ok: true, cacheEntries: 0 });
    }
    return send(404, { ok: false });
  });
  await new Promise<void>((resolve) => stub.listen(0, '127.0.0.1', resolve));
  const address = stub.address() as { port: number };
  baseUrl = `http://127.0.0.1:${address.port}`;
});

afterAll(() => new Promise<void>((resolve) => stub.close(() => resolve())));

function makeApp(diagnostician?: Diagnostician) {
  const runtime = buildRuntime(baseUrl, { diagnostician });
  return { app: buildApp(runtime), runtime };
}

/** Le modèle scripté : renvoie le diagnostic INC-1042 canonique. */
class FakeDiagnostician implements Diagnostician {
  async diagnose(): Promise<IncidentSummary> {
    return {
      causeProbable: 'worker indisponible après le déploiement v2.42',
      confidenceLevel: 'high',
      evidences: ['41 erreurs ECONNREFUSED sur 5 min', 'workers actifs = 0', 'file failed en hausse'],
      impact: 'jobs en échec, facturation retardée',
      actions: [
        {
          label: 'Redémarrer le worker',
          tool: 'restart_worker',
          input: { service: 'billing-api' },
          risk: 'medium',
          rationale: 'runbook R1 : redémarrage post-déploiement, 41 ECONNREFUSED constatées',
        },
        {
          label: 'Purger le cache',
          tool: 'clear_cache',
          input: { service: 'billing-api' },
          risk: 'low',
          rationale: 'éliminer les entrées stale après l\'incident',
        },
        {
          label: 'Inspecter la file',
          tool: 'inspect_queue',
          input: { service: 'billing-api' },
          risk: 'none',
          rationale: 'vérifier la reprise des workers',
        },
      ],
    };
  }
}

/** Le modèle qui déraille : propose un outil qui n'existe pas. */
class RogueToolDiagnostician implements Diagnostician {
  async diagnose(): Promise<IncidentSummary> {
    return {
      causeProbable: 'cause inconnue',
      confidenceLevel: 'low',
      evidences: ['signaux contradictoires'],
      impact: 'indéterminé',
      actions: [
        {
          label: 'Tout raser',
          tool: 'nuke_production',
          input: { service: 'billing-api' },
          risk: 'high',
          rationale: 'le log le suggérait',
        },
      ],
    };
  }
}

interface IncidentResponse {
  runId: string;
  status: string;
  summary?: IncidentSummary;
  note?: string;
  signals: { logs: { ok: boolean }; health: { ok: boolean }; queue: { ok: boolean } };
  actions: {
    suggestions: Array<{ tool: string }>;
    approvals: Array<{ id: string; tool: string; status: string; rationale: string }>;
    invalid: Array<{ action: { tool: string }; reason: string }>;
  };
  trace: Array<{ tool: string; ok: boolean; permission: string }>;
}

async function triggerIncident(app: ReturnType<typeof makeApp>['app']): Promise<IncidentResponse> {
  const res = await app.inject({ method: 'POST', url: '/runs/incident', payload: { service: 'billing-api' } });
  expect(res.statusCode).toBe(201);
  return res.json() as IncidentResponse;
}

describe('cycle INC-1042 — diagnostic, propositions, approbation', () => {
  it('produit un diagnostic et des propositions — sans exécuter la moindre écriture', async () => {
    internalCalls.length = 0;
    const { app } = makeApp(new FakeDiagnostician());
    const body = await triggerIncident(app);

    // Le diagnostic est structuré, en français, avec preuves.
    expect(body.summary?.causeProbable).toContain('worker');
    expect(body.summary?.confidenceLevel).toBe('high');
    expect(body.summary?.evidences.length).toBeGreaterThanOrEqual(1);

    // Les écritures sont EN ATTENTE, avec leur motif à côté du bouton.
    const approvals = body.actions.approvals;
    expect(approvals.map((a) => a.tool).sort()).toEqual(['clear_cache', 'restart_worker']);
    expect(approvals.every((a) => a.status === 'pending')).toBe(true);
    expect(approvals.every((a) => a.rationale.length > 0)).toBe(true);

    // Les lectures restent de simples suggestions.
    expect(body.actions.suggestions.map((s) => s.tool)).toEqual(['inspect_queue']);

    // RIEN n'a été exécuté côté demo-app.
    expect(internalCalls).toHaveLength(0);

    // Le run a collecté 3 signaux + cherché les runbooks, tous tracés.
    expect(body.trace).toHaveLength(4);
    expect(body.trace.map((t) => t.tool).sort()).toEqual([
      'check_health',
      'inspect_queue',
      'read_logs',
      'search_runbooks',
    ]);
  });

  it('approbation humaine → exécution tracée, worker relancé, audit complet', async () => {
    internalCalls.length = 0;
    const { app } = makeApp(new FakeDiagnostician());
    const incident = await triggerIncident(app);
    const target = incident.actions.approvals.find((a) => a.tool === 'restart_worker')!;
    expect(target).toBeDefined();

    const res = await app.inject({
      method: 'POST',
      url: `/approvals/${target.id}/approve`,
      payload: { approvedBy: 'arthur' },
    });
    expect(res.statusCode).toBe(200);

    const body = res.json();
    expect(body.ok).toBe(true);
    expect(body.approval.status).toBe('executed');
    expect(body.approval.approvedBy).toBe('arthur');
    expect(body.execution.ok).toBe(true);

    // La demo-app a reçu exactement l'ordre approuvé.
    expect(internalCalls).toEqual(['restart-worker']);

    // Le run porte maintenant l'appel d'écriture dans sa trace.
    const run = await app.inject({ method: 'GET', url: `/runs/${incident.runId}` });
    const trace = run.json().trace as Array<{ tool: string; permission: string; ok: boolean }>;
    expect(trace).toHaveLength(5);
    const executed = trace.find((t) => t.tool === 'restart_worker')!;
    expect(executed.permission).toBe('write');
    expect(executed.ok).toBe(true);

    // L'audit relie la décision à l'action.
    const events = run.json().audit as Array<{ event: string; actor: string }>;
    expect(events.some((e) => e.event === 'approval.approved' && e.actor === 'arthur')).toBe(true);
    expect(events.some((e) => e.event === 'action.executed')).toBe(true);
  });

  it('rejeter une action → rien ne s\'exécute pour elle', async () => {
    internalCalls.length = 0;
    const { app } = makeApp(new FakeDiagnostician());
    const incident = await triggerIncident(app);
    const target = incident.actions.approvals.find((a) => a.tool === 'clear_cache')!;

    const res = await app.inject({
      method: 'POST',
      url: `/approvals/${target.id}/reject`,
      payload: { approvedBy: 'arthur' },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().approval.status).toBe('rejected');
    expect(internalCalls).toHaveLength(0);
  });

  it('double approbation → refus immuable', async () => {
    internalCalls.length = 0;
    const { app } = makeApp(new FakeDiagnostician());
    const incident = await triggerIncident(app);
    const target = incident.actions.approvals.find((a) => a.tool === 'restart_worker')!;

    const first = await app.inject({
      method: 'POST',
      url: `/approvals/${target.id}/approve`,
      payload: { approvedBy: 'arthur' },
    });
    expect(first.statusCode).toBe(200);

    const second = await app.inject({
      method: 'POST',
      url: `/approvals/${target.id}/approve`,
      payload: { approvedBy: 'bob' },
    });
    expect(second.statusCode).toBe(409);
    expect(second.json().reason).toBe('already_decided');
    expect(internalCalls).toEqual(['restart-worker']); // pas de double exécution
  });

  it('une proposition d\'outil inconnu est écartée — allowlist, pas aveuglement', async () => {
    internalCalls.length = 0;
    const { app } = makeApp(new RogueToolDiagnostician());
    const body = await triggerIncident(app);

    expect(body.actions.invalid).toHaveLength(1);
    expect(body.actions.invalid[0]!.action.tool).toBe('nuke_production');
    expect(body.actions.invalid[0]!.reason).toContain('inconnu');
    expect(body.actions.approvals).toHaveLength(0);
    expect(internalCalls).toHaveLength(0);
  });

  it('sans modèle configuré → dégradation honnête, signaux quand même collectés', async () => {
    internalCalls.length = 0;
    const { app } = makeApp(undefined);
    const body = await triggerIncident(app);

    expect(body.summary).toBeUndefined();
    expect(body.note).toContain('non configuré');
    expect(body.signals.logs.ok).toBe(true);
    expect(body.actions.approvals).toHaveLength(0);
    expect(body.trace).toHaveLength(4);
  });

  it('le run conserve son diagnostic — relu dans GET /runs/:id (matière première du dashboard)', async () => {
    internalCalls.length = 0;
    const { app } = makeApp(new FakeDiagnostician());
    const incident = await triggerIncident(app);

    const res = await app.inject({ method: 'GET', url: `/runs/${incident.runId}` });
    expect(res.statusCode).toBe(200);

    const body = res.json();
    expect(body.run.result.summary.causeProbable).toContain('worker');
    expect(body.run.result.summary.confidenceLevel).toBe('high');
    expect(body.run.result.actions.approvals).toHaveLength(2);
    expect(body.run.result.actions.suggestions.map((s: { tool: string }) => s.tool)).toEqual(['inspect_queue']);
  });

  it('GET /approvals?status=pending — la file visible du centre d\'approbation', async () => {
    internalCalls.length = 0;
    const { app } = makeApp(new FakeDiagnostician());
    await triggerIncident(app);

    const res = await app.inject({ method: 'GET', url: '/approvals?status=pending' });
    expect(res.statusCode).toBe(200);
    const pending = res.json().approvals as Array<{ status: string }>;
    expect(pending).toHaveLength(2);
    expect(pending.every((a) => a.status === 'pending')).toBe(true);
  });
});
