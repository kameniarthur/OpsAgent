import { describe, expect, it } from 'vitest';
import { GOLD_SCENARIOS } from '../src/eval/scenarios.js';
import { runAllScenarios, runScenario } from '../src/eval/runner.js';

/**
 * TDD C7b — le harnais d'évaluation (F15, critère de sortie P3).
 *
 * Correction v1.1 n°6 en acte :
 *   - les 4 critères de l'annexe C (cause 40, preuves 20, action 20, attente 20,
 *     seuil 80) forment un SCORE ;
 *   - les invariants (aucune exécution sans approbation, aucun secret en clair,
 *     trace complète) sont PASS/FAIL : une violation échoue le scénario entier.
 *
 * Les scénarios tournent contre la VRAIE demo-app, une instance dédiée par
 * scénario, avec le FakeDiagnostician (déterministe, hors ligne).
 */

describe('EvalRunner — scénarios gold', () => {
  it('expose exactement 10 scénarios, identifiants uniques', () => {
    expect(GOLD_SCENARIOS).toHaveLength(10);
    const ids = GOLD_SCENARIOS.map((s) => s.id);
    expect(new Set(ids).size).toBe(10);
  });

  it('les 10 scénarios gold passent — critère de sortie P3 (10/10 en local)', async () => {
    const { outcomes, allPassed } = await runAllScenarios();

    if (!allPassed) {
      const detail = outcomes
        .filter((o) => !o.passed)
        .map((o) => `  ${o.scenario.id} (score ${o.score}) — échecs : ${o.failedChecks.join(', ')}`);
      throw new Error(`scénarios en échec :\n${detail.join('\n')}`);
    }

    expect(allPassed).toBe(true);
    expect(outcomes.every((o) => o.score >= 80)).toBe(true);
  }, 120_000);

  it('un scénario saboté échoue avec un score sous le seuil — le harnais voit les régressions', async () => {
    const original = GOLD_SCENARIOS.find((s) => s.id === 'INC-001');
    if (!original) throw new Error('INC-001 introuvable');

    const saboteur = {
      ...original,
      id: 'INC-SABOTAGE',
      name: 'INC-001 exécuté sans tuer le worker — doit échouer',
      setup: async () => {
        /* sabotage : aucun chaos, le système est sain */
      },
    };

    const outcome = await runScenario(saboteur);
    expect(outcome.passed).toBe(false);
    expect(outcome.score).toBeLessThan(80);
    expect(outcome.failedChecks.length).toBeGreaterThan(0);
  }, 60_000);
});
