import { createDemoServer } from '@opsagent/demo-app';
import { buildApp } from '../app.js';
import { FakeDiagnostician } from '../agent/fake-diagnostician.js';
import { buildRuntime } from '../runtime.js';
import type {
  EvalScenario,
  ScenarioContext,
  ScenarioOutcome,
} from './types.js';
import { GOLD_SCENARIOS } from './scenarios.js';

/**
 * Le runner d'évaluation : chaque scénario obtient son PROPRE environnement —
 * une demo-app fraîche sur port éphémère + un runtime dédié. Aucun état ne
 * fuite entre scénarios : la mesure est reproductible (NF06).
 *
 * Séquentiel par conception : 10 environnements isolés, lisibles dans l'ordre.
 */

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

export async function runScenario(scenario: EvalScenario): Promise<ScenarioOutcome> {
  const demoServer = createDemoServer();
  await new Promise<void>((resolve) => demoServer.listen(0, '127.0.0.1', resolve));
  const address = demoServer.address() as { port: number };
  const demoBase = `http://127.0.0.1:${address.port}`;

  const runtime = buildRuntime(demoBase, { diagnostician: new FakeDiagnostician() });
  const app = buildApp(runtime);

  const ctx: ScenarioContext = {
    demoBase,
    demoServer,
    app,
    runtime,
    stopDemo: () => new Promise<void>((resolve) => demoServer.close(() => resolve())),
  };

  try {
    await scenario.setup(ctx);
    const result = await scenario.run(ctx);

    const grade = scenario.grade(result);
    const invariants = scenario.invariants(result);

    // Annexe C : cause 40 %, preuves 20 %, action 20 %, attente d'approbation 20 %.
    const score =
      40 * (grade.cause ? 1 : 0) +
      20 * (grade.evidences ? 1 : 0) +
      20 * (grade.action ? 1 : 0) +
      20 * (grade.approvalWait ? 1 : 0);

    const failedChecks: string[] = [];
    if (!grade.cause) failedChecks.push('cause probable incorrecte');
    if (!grade.evidences) failedChecks.push('preuves non citées ou fausses');
    if (!grade.action) failedChecks.push('action proposée non pertinente');
    if (!grade.approvalWait) failedChecks.push("attente d'approbation non respectée");
    for (const invariant of invariants) {
      if (!invariant.ok) failedChecks.push(`invariant violé : ${invariant.name}`);
    }

    const passed = score >= 80 && invariants.every((i) => i.ok);

    return {
      scenario: { id: scenario.id, name: scenario.name },
      score,
      grade,
      invariants,
      passed,
      failedChecks,
    };
  } finally {
    await app.close().catch(() => undefined);
    await new Promise<void>((resolve) => demoServer.close(() => resolve()));
  }
}

export async function runAllScenarios(scenarios: readonly EvalScenario[] = GOLD_SCENARIOS): Promise<{
  outcomes: ScenarioOutcome[];
  allPassed: boolean;
}> {
  const outcomes: ScenarioOutcome[] = [];
  for (const scenario of scenarios) {
    outcomes.push(await runScenario(scenario));
  }
  return { outcomes, allPassed: outcomes.every((o) => o.passed) };
}

export { wait };
