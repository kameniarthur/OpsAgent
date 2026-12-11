import { z } from 'zod';
import { defineTool } from '@opsagent/tools';
import type { ToolDefinition } from '@opsagent/tools';
import { searchRunbooks } from '../runbooks.js';

/** INC-05 — recherche de runbooks : un outil de LECTURE, libre et tracé. */
export function createRunbookTool(): ToolDefinition<any> {
  return defineTool({
    name: 'search_runbooks',
    description: 'Recherche les runbooks pertinents pour des symptômes donnés (lecture).',
    permission: 'read',
    timeoutMs: 3000,
    redactSecrets: false,
    inputSchema: z.object({
      symptoms: z.string().min(1),
      limit: z.number().int().min(1).max(5).default(3),
    }),
    handler: async (input) => {
      const hits = searchRunbooks(input.symptoms, input.limit);
      return {
        ok: true,
        data: {
          count: hits.length,
          hits: hits.map(({ score, ...rb }) => ({ ...rb, score })),
        },
      };
    },
  });
}
