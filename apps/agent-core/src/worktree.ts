import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { simpleGit } from 'simple-git';

/**
 * WorktreeService — COD-05 : une copie de travail JETABLE, hors du repo.
 * `git worktree add` donne un checkout complet sur une nouvelle branche,
 * sans jamais toucher à la branche courante. Le worktree vit sous le temp
 * de l'OS (jamais DANS le repo) : ni les watchers, ni les builds, ni la
 * branche courante ne le voient.
 */

export interface WorktreeHandle {
  worktreePath: string;
  branch: string;
}

export class WorktreeService {
  /**
   * Crée un worktree du repo sur une nouvelle branche.
   * Le repo doit être un dépôt git propre (pas de modifications en cours).
   */
  async create(repoPath: string, branch: string): Promise<WorktreeHandle> {
    const git = simpleGit(repoPath);
    const worktreePath = path.join(os.tmpdir(), `opsagent-worktree-${randomUUID().slice(0, 8)}`);

    await git.raw(['worktree', 'add', '-b', branch, worktreePath]);
    return { worktreePath, branch };
  }

  /** Nettoie le worktree et sa branche — jetable veut dire jeté. */
  async remove(repoPath: string, worktreePath: string, branch?: string): Promise<void> {
    const git = simpleGit(repoPath);
    try {
      await git.raw(['worktree', 'remove', '--force', worktreePath]);
    } catch {
      // déjà parti ou jamais créé — on continue pour la branche
    }
    if (branch) {
      try {
        await git.raw(['branch', '-D', branch]);
      } catch {
        // branche déjà supprimée ou fusionnée ailleurs
      }
    }
    await fs.promises.rm(worktreePath, { recursive: true, force: true }).catch(() => undefined);
  }
}
