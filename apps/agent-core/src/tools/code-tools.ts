import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { defineTool } from '@opsagent/tools';
import type { ToolDefinition } from '@opsagent/tools';
import type { SandboxResult, SandboxRunner } from '../sandbox.js';
import type { PullRequestPort } from '../pull-requests.js';

/**
 * Les outils du module Code (annexe B) :
 *   inspect_repository      — LECTURE (libre, tracé)
 *   run_tests               — VALIDATION (sandbox isolé, libre, tracé)
 *   create_pull_request     — ÉCRITURE (approbation humaine obligatoire)
 */

const IGNORE_DIRS = new Set(['.git', 'node_modules', '.next', 'dist', 'coverage']);
const MAX_FILES = 500;

export function createCodeTools(deps: { sandbox: SandboxRunner; pullRequests: PullRequestPort }): Array<ToolDefinition<any>> {
  const { sandbox, pullRequests } = deps;

  return [
    defineTool({
      name: 'inspect_repository',
      description: "Liste les fichiers d'un dépôt (chemins relatifs, borné) — lecture.",
      permission: 'read',
      timeoutMs: 10_000,
      redactSecrets: true,
      inputSchema: z.object({ repoPath: z.string().min(1) }),
      handler: async (input) => {
        const root = path.resolve(input.repoPath);
        const files: string[] = [];

        async function walk(dir: string, prefix: string): Promise<void> {
          if (files.length >= MAX_FILES) return;
          const entries = await fs.promises.readdir(dir, { withFileTypes: true });
          for (const entry of entries) {
            if (files.length >= MAX_FILES) return;
            if (IGNORE_DIRS.has(entry.name)) continue;
            const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
            if (entry.isDirectory()) {
              await walk(path.join(dir, entry.name), rel);
            } else {
              files.push(rel);
            }
          }
        }

        await walk(root, '');
        return { ok: true, data: { root, count: files.length, files: files.sort() } };
      },
    }),

    defineTool({
      name: 'run_tests',
      description:
        'Exécute une commande de vérification dans le sandbox Docker jetable (réseau coupé, ressources bornées). VALIDATION : libre et tracé.',
      permission: 'validate',
      timeoutMs: 5 * 60_000,
      redactSecrets: false,
      inputSchema: z.object({ command: z.string().min(1), workdir: z.string().min(1) }),
      handler: async (input) => {
        // Budget sandbox légèrement inférieur au timeout de l'outil :
        // le sandbox rend son verdict AVANT que le registre n'arme le sien.
        const result: SandboxResult = await sandbox.run({
          command: input.command,
          workdir: input.workdir,
          timeoutMs: 4 * 60_000,
        });
        return {
          ok: result.ok,
          data: result,
          error: result.ok ? undefined : `sandbox rouge — exit ${result.exitCode ?? '?'}${result.timedOut ? ' (timeout)' : ''}`,
        };
      },
    }),

    defineTool({
      name: 'create_pull_request',
      description:
        'Enregistre une Pull Request brouillon avec plan et résultats de tests. ÉCRITURE : approbation humaine requise.',
      permission: 'write',
      timeoutMs: 30_000,
      redactSecrets: true,
      inputSchema: z.object({
        title: z.string().min(1),
        branch: z.string().min(1),
        body: z.string().min(1),
        runId: z.string().min(1),
      }),
      handler: async (input) => {
        const draft = await pullRequests.createDraft({
          title: input.title,
          branch: input.branch,
          body: input.body,
          runId: input.runId,
        });
        return { ok: true, data: draft };
      },
    }),
  ];
}
