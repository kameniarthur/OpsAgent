import { runAllScenarios } from './runner.js';

/**
 * `pnpm evaluate` — la commande agent:evaluate du cadrage (F15).
 * Sort en échec si un seul scénario passe sous 80/100 ou viole un invariant :
 * branchée en CI, aucune régression ne traverse un merge.
 */
async function main(): Promise<void> {
  const { outcomes, allPassed } = await runAllScenarios();

  console.log('\nOpsAgent — évaluations gold (seuil : 80/100 · invariants pass/fail)\n');

  for (const outcome of outcomes) {
    const mark = outcome.passed ? 'PASS' : 'FAIL';
    console.log(`  [${mark}] ${outcome.scenario.id}  ${String(outcome.score).padStart(3)}/100  ${outcome.scenario.name}`);
    for (const check of outcome.failedChecks) {
      console.log(`         échec : ${check}`);
    }
  }

  const passedCount = outcomes.filter((o) => o.passed).length;
  console.log(`\n  ${passedCount}/${outcomes.length} scénarios passent\n`);

  process.exit(allPassed ? 0 : 1);
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
