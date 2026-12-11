import type { CodeIssue, CodePlan, CodePlanner } from './code-plan.js';

/**
 * Le MODE_FIGÉ du Code Agent (mitigation P06) : le plan de l'issue démo
 * « timeout figé à 2000 ms ». Comme le FakeDiagnostician incident, il n'invente
 * rien : les remplacements visent des chaînes qui existent dans le fixture
 * (validatePlan le vérifie de toute façon).
 */
export class FakeCodePlanner implements CodePlanner {
  async plan(input: { issue: CodeIssue; repoPath: string }): Promise<CodePlan> {
    return this.scriptedPlan(input.issue.number);
  }

  scriptedPlan(issueNumber = 218): CodePlan {
    return {
      title: `fix(http): configurable timeout — issue #${issueNumber}`,
      steps: [
        'Rendre timeoutMs configurable via options',
        'Porter la valeur par défaut à 5000 ms',
        'Le test de non-régression validera en sandbox',
      ],
      files: [
        {
          path: 'src/http-client.js',
          replaces: [
            {
              from: 'const timeoutMs = 2000;',
              to: 'const timeoutMs = options.timeoutMs ?? 5000;',
            },
          ],
        },
      ],
      testCommand: 'node --test test/*.test.js',
    };
  }
}

/** Le planner qui déraille : un « fix » qui ne corrige rien. Le sandbox dira rouge. */
export class SabotageCodePlanner implements CodePlanner {
  async plan(input: { issue: CodeIssue; repoPath: string }): Promise<CodePlan> {
    const plan = new FakeCodePlanner().scriptedPlan(input.issue.number);
    plan.files = [
      {
        path: 'src/http-client.js',
        replaces: [
          {
            from: 'const timeoutMs = 2000;',
            to: 'const timeoutMs = 2001; // sabotage : le test exigera toujours >= 5000',
          },
        ],
      },
    ];
    return plan;
  }
}
