import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { simpleGit } from 'simple-git';

/**
 * Le fixture repo du Code Agent : billing-http-client, un module dont le
 * timeout est figé à 2000 ms (l'issue démo : « trop court pour /reports »).
 * Le test qui l'attend échoue AVANT le patch, passe APRÈS — c'est le rouge
 * et le vert du cycle COD.
 */
export async function createFixtureRepo(): Promise<string> {
  const repoPath = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'opsagent-code-repo-'));
  const git = simpleGit(repoPath);
  await git.init();
  await git.addConfig('user.name', 'OpsAgent Test');
  await git.addConfig('user.email', 'test@opsagent.local');

  await fs.promises.mkdir(path.join(repoPath, 'src'), { recursive: true });
  await fs.promises.mkdir(path.join(repoPath, 'test'), { recursive: true });

  await fs.promises.writeFile(
    path.join(repoPath, 'src', 'http-client.js'),
    [
      '// billing-http-client — timeout figé, à corriger (issue démo)',
      'export function createClient(options = {}) {',
      '  const timeoutMs = 2000;',
      '  return { timeoutMs, baseUrl: options.baseUrl ?? "https://api.internal" };',
      '}',
      '',
    ].join('\n'),
  );

  await fs.promises.writeFile(
    path.join(repoPath, 'test', 'http-client.test.js'),
    [
      "import test from 'node:test';",
      "import assert from 'node:assert/strict';",
      "import { createClient } from '../src/http-client.js';",
      '',
      "test('le timeout par défaut vaut au moins 5000 ms (issue démo)', () => {",
      '  const client = createClient();',
      '  assert.ok(',
      '    client.timeoutMs >= 5000,',
      '    `timeoutMs=${client.timeoutMs} — trop court pour /reports en production`,',
      '  );',
      '});',
      '',
    ].join('\n'),
  );

  await fs.promises.writeFile(
    path.join(repoPath, 'package.json'),
    JSON.stringify(
      {
        name: 'billing-http-client',
        version: '1.0.0',
        type: 'module',
        scripts: { test: 'node --test test/*.test.js' },
      },
      null,
      2,
    ),
  );

  await git.add('.');
  await git.commit('initial: http client figé à 2000 ms — issue démo ouverte');
  return repoPath;
}
