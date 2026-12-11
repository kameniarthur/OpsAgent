import { z } from 'zod';
import { defineTool } from '@opsagent/tools';
import type { ToolDefinition } from '@opsagent/tools';
import { postJson } from './http.js';

/**
 * Les outils d'ÉCRITURE du module Incident — la cible du niveau 3 de la frontière.
 * permission: 'write' → le registre refuse tout appel sans jeton d'approbation valide,
 * même outil, même run. Les tests le prouvent : sans approbation, la demo-app
 * n'est jamais touchée.
 */
export function createWriteTools(demoAppUrl: string): Array<ToolDefinition<any>> {
  const base = demoAppUrl.replace(/\/+$/, '');
  return [
    defineTool({
      name: 'restart_worker',
      description:
        'Redémarre le worker du service observé — runbook R1. ÉCRITURE : approbation humaine requise.',
      permission: 'write',
      timeoutMs: 10_000,
      redactSecrets: true,
      inputSchema: z.object({ service: z.string().min(1) }),
      handler: async (input, ctx) =>
        postJson(`${base}/internal/restart-worker`, { service: input.service }, ctx),
    }),
    defineTool({
      name: 'clear_cache',
      description: 'Purge le cache applicatif du service observé. ÉCRITURE : approbation humaine requise.',
      permission: 'write',
      timeoutMs: 10_000,
      redactSecrets: true,
      inputSchema: z.object({ service: z.string().min(1) }),
      handler: async (input, ctx) =>
        postJson(`${base}/internal/clear-cache`, { service: input.service }, ctx),
    }),
  ];
}
