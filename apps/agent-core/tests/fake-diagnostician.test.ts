import { describe, expect, it } from 'vitest';
import { FakeDiagnostician } from '../src/agent/fake-diagnostician.js';
import type { DiagnosticInput } from '../src/agent/diagnosis.js';

/**
 * TDD C5 — le FakeDiagnostician (MODEL_PROVIDER=fake) : scénario figé de démo,
 * reproductible hors ligne (mitigation P06 du cadrage).
 * Règle absolue : il ne concocte RIEN — chaque preuve vient des signaux réels.
 */

const deadWorkerInput: DiagnosticInput = {
  service: 'billing-api',
  signals: {
    logs: {
      ok: true,
      data: {
        count: 2,
        lines: [
          { level: 'error', message: 'connect ECONNREFUSED — worker indisponible' },
          { level: 'error', message: 'connect ECONNREFUSED — worker indisponible' },
        ],
      },
    },
    health: { ok: true, data: { ok: true, worker: 'dead' } },
    queue: { ok: true, data: { worker: 'dead', queue: { pending: 15, failed: 9 } } },
  },
  runbooks: [],
};

const healthyInput: DiagnosticInput = {
  service: 'billing-api',
  signals: {
    logs: { ok: true, data: { count: 1, lines: [{ level: 'info', message: 'tout va bien' }] } },
    health: { ok: true, data: { ok: true, worker: 'alive' } },
    queue: { ok: true, data: { worker: 'alive', queue: { pending: 2, failed: 0 } } },
  },
  runbooks: [],
};

describe('FakeDiagnostician — MODE_FIGÉ de démo, jamais d\'invention', () => {
  it('worker mort : cause, confiance, preuves tirées des signaux, 3 actions', async () => {
    const summary = await new FakeDiagnostician().diagnose(deadWorkerInput);

    expect(summary.causeProbable.toLowerCase()).toContain('worker');
    expect(summary.confidenceLevel).toBe('high');
    // Les preuves citent les VRAIS signaux : le message d'erreur et le compteur failed.
    const evidences = summary.evidences.join(' ');
    expect(evidences).toContain('ECONNREFUSED');
    expect(evidences).toContain('failed=9');

    const tools = summary.actions.map((a) => a.tool).sort();
    expect(tools).toEqual(['clear_cache', 'inspect_queue', 'restart_worker']);
    const restart = summary.actions.find((a) => a.tool === 'restart_worker')!;
    expect(restart.risk).toBe('medium');
    expect(restart.rationale.length).toBeGreaterThan(0);
  });

  it('système sain : aucune écriture proposée, juste une vérification', async () => {
    const summary = await new FakeDiagnostician().diagnose(healthyInput);

    expect(summary.confidenceLevel).toBe('high');
    const writeActions = summary.actions.filter((a) => ['restart_worker', 'clear_cache'].includes(a.tool));
    expect(writeActions).toHaveLength(0);
    expect(summary.actions[0]!.tool).toBe('check_health');
  });

  it('signaux dégradés : confiance basse, aucune action d\'écriture', async () => {
    const blindInput: DiagnosticInput = {
      service: 'billing-api',
      signals: {
        logs: { ok: false, error: 'timeout' },
        health: { ok: false, error: 'timeout' },
        queue: { ok: false, error: 'timeout' },
      },
      runbooks: [],
    };
    const summary = await new FakeDiagnostician().diagnose(blindInput);

    expect(summary.confidenceLevel).toBe('low');
    expect(summary.actions.some((a) => a.tool === 'restart_worker' || a.tool === 'clear_cache')).toBe(false);
  });
});
