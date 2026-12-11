import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { simpleGit } from 'simple-git';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WorktreeService } from '../src/worktree.js';

/**
 * TDD C11 â€” le worktree jetable (COD-05) : une copie de travail isolÃ©e,
 * la branche courante JAMAIS touchÃ©e. Ce qui est prouvÃ© ici : la modification
 * vit dans le worktree, et uniquement dans le worktree.
 */

describe('WorktreeService â€” copie isolÃ©e, repo d\'origine intouchable', () => {
  let repoPath: string;
  let service: WorktreeService;

  beforeAll(async () => {
    repoPath = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'opsagent-repo-'));
    const git = simpleGit(repoPath);
    await git.init();
    // Identité LOCALE au fixture — jamais de dépendance à la config globale.
    await git.addConfig('user.name', 'OpsAgent Test');
    await git.addConfig('user.email', 'test@opsagent.local');
    await fs.promises.mkdir(path.join(repoPath, 'src'), { recursive: true });
    await fs.promises.writeFile(
      path.join(repoPath, 'src', 'http-client.js'),
      'export const timeoutMs = 2000;\n',
    );
    await git.add('.');
    await git.commit('initial: http client figÃ© Ã  2000 ms');
    service = new WorktreeService();
  });

  afterAll(async () => {
    await fs.promises.rm(repoPath, { recursive: true, force: true }).catch(() => undefined);
  });

  it('crÃ©e un worktree isolÃ© avec le contenu du repo', async () => {
    const { worktreePath, branch } = await service.create(repoPath, 'agent/issue-218');

    expect(branch).toBe('agent/issue-218');
    expect(fs.existsSync(path.join(worktreePath, 'src', 'http-client.js'))).toBe(true);

    await service.remove(repoPath, worktreePath);
  });

  it('une Ã©criture dans le worktree ne touche JAMAIS le repo d\'origine', async () => {
    const { worktreePath } = await service.create(repoPath, 'agent/issue-219');

    await fs.promises.writeFile(
      path.join(worktreePath, 'src', 'http-client.js'),
      'export const timeoutMs = 5000;\n',
    );

    const original = await fs.promises.readFile(path.join(repoPath, 'src', 'http-client.js'), 'utf8');
    expect(original).toContain('2000'); // intact

    const modified = await fs.promises.readFile(path.join(worktreePath, 'src', 'http-client.js'), 'utf8');
    expect(modified).toContain('5000');

    await service.remove(repoPath, worktreePath);
  });

  it('remove nettoie : le worktree disparaÃ®t, le repo reste', async () => {
    const { worktreePath } = await service.create(repoPath, 'agent/issue-220');
    await service.remove(repoPath, worktreePath);

    expect(fs.existsSync(worktreePath)).toBe(false);
    expect(fs.existsSync(path.join(repoPath, 'src', 'http-client.js'))).toBe(true);
  });
});
