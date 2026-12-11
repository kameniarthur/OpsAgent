import { z } from 'zod';
import { defineTool } from '@opsagent/tools';
import type { ToolContext, ToolDefinition, ToolOutput } from '@opsagent/tools';

const ok = (data: unknown): ToolOutput => ({ ok: true, data });

async function getJson(url: string, ctx: ToolContext): Promise<Record<string, unknown>> {
  const res = await fetch(url, { signal: ctx.signal, headers: { accept: 'application/json' } });
  if (!res.ok) throw new Error(`HTTP ${res.status} sur ${url}`);
  return (await res.json()) as Record<string, unknown>;
}

/**
 * Les outils de lecture de P1, branchés sur la demo-app observée.
 * Les contrats suivent l'annexe B du cadrage
 * (read_logs : service requis, windowMinutes 1..60, limit ≤ 200, timeout 8 s, secrets masqués).
 */
export function createDemoTools(demoAppUrl: string): Array<ToolDefinition<any>> {
  const base = demoAppUrl.replace(/\/+$/, '');
  return [
    defineTool({
      name: 'read_logs',
      description: "Retourne les dernières lignes de log d'un service observé.",
      permission: 'read',
      timeoutMs: 8000,
      redactSecrets: true,
      inputSchema: z.object({
        service: z.string().min(1),
        windowMinutes: z.number().int().min(1).max(60).default(5),
        limit: z.number().int().min(1).max(200).default(200),
      }),
      handler: async (input, ctx) =>
        ok(await getJson(`${base}/logs?limit=${input.limit}&windowMinutes=${input.windowMinutes}`, ctx)),
    }),
    defineTool({
      name: 'check_health',
      description: 'Interroge le point de santé /up du service observé.',
      permission: 'read',
      timeoutMs: 5000,
      redactSecrets: true,
      inputSchema: z.object({ service: z.string().min(1) }),
      handler: async (_input, ctx) => ok(await getJson(`${base}/up`, ctx)),
    }),
    defineTool({
      name: 'inspect_queue',
      description: "Compte les jobs en attente, en échec et l'état du worker.",
      permission: 'read',
      timeoutMs: 5000,
      redactSecrets: true,
      inputSchema: z.object({ service: z.string().min(1) }),
      handler: async (_input, ctx) => ok(await getJson(`${base}/status`, ctx)),
    }),
  ];
}
