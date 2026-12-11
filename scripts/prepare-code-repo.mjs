#!/usr/bin/env node
/**
 * PrÃ©pare `fixtures/code-repo` â€” le dÃ©pÃ´t observÃ© par le Code Agent.
 * L'issue dÃ©mo : le timeout du client HTTP est figÃ© Ã  2000 ms, trop court
 * pour /reports. Le test rouge l'attend ; le plan du Code Agent le corrige.
 *
 * Usage : node scripts/prepare-code-repo.mjs   (idempotent : rÃ©Ã©crit tout)
 * ZÃ©ro dÃ©pendance : parle au CLI git directement.
 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const root = process.cwd();
const repoPath = path.join(root, 'fixtures', 'code-repo');

await fsp.mkdir(path.join(repoPath, 'src'), { recursive: true });
await fsp.mkdir(path.join(repoPath, 'test'), { recursive: true });

await fsp.writeFile(
  path.join(repoPath, 'src', 'http-client.js'),
  [
    '// billing-http-client â€” timeout figÃ©, Ã  corriger (issue dÃ©mo)',
    'export function createClient(options = {}) {',
    '  const timeoutMs = 2000;',
    '  return { timeoutMs, baseUrl: options.baseUrl ?? "https://api.internal" };',
    '}',
    '',
  ].join('\n'),
);

await fsp.writeFile(
  path.join(repoPath, 'test', 'http-client.test.js'),
  [
    "import test from 'node:test';",
    "import assert from 'node:assert/strict';",
    "import { createClient } from '../src/http-client.js';",
    '',
    "test('le timeout par dÃ©faut vaut au moins 5000 ms (issue dÃ©mo)', () => {",
    '  const client = createClient();',
    '  assert.ok(',
    '    client.timeoutMs >= 5000,',
    '    `timeoutMs=${client.timeoutMs} â€” trop court pour /reports en production`,',
    '  );',
    '});',
    '',
  ].join('\n'),
);

await fsp.writeFile(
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

function git(args) {
  const res = spawnSync('git', args, { cwd: repoPath, encoding: 'utf8' });
  if (res.status !== 0) throw new Error(`git ${args.join(' ')} a Ã©chouÃ© : ${res.stderr}`);
}

if (!fs.existsSync(path.join(repoPath, '.git'))) {
  git(['init']);
}
git(['add', '.']);
git(['-c', 'user.name=OpsAgent Fixture', '-c', 'user.email=fixture@opsagent.local', 'commit', '-m', 'initial: http client figÃ© Ã  2000 ms â€” issue dÃ©mo ouverte', '--no-verify']);

console.log(`fixtures/code-repo prÃªt (git initialisÃ©) : ${repoPath}`);
