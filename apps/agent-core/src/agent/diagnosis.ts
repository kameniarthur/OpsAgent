import { z } from 'zod';
import type { ToolOutput, ToolRegistry } from '@opsagent/tools';
import type { RunbookHit } from '../runbooks.js';

/**
 * Le contrat du diagnostic d'incident (INC-06).
 *
 * Deux règles v1.1 gravées ici :
 *   n°5 — la confiance est un NIVEAU (élevé/moyen/faible), pas un pourcentage décoratif ;
 *   n°7 — le modèle PROPOSE, le registre DÉCIDE (allowlist, validateProposal).
 */

export const confidenceLevelSchema = z.enum(['high', 'medium', 'low']);

export const proposedActionSchema = z.object({
  label: z.string().min(1),
  tool: z.string().min(1),
  input: z.record(z.string(), z.unknown()).default({}),
  risk: z.enum(['none', 'low', 'medium', 'high']),
  rationale: z.string().min(1),
});

export const incidentSummarySchema = z.object({
  causeProbable: z.string().min(1),
  confidenceLevel: confidenceLevelSchema,
  evidences: z.array(z.string()).min(1),
  impact: z.string().min(1),
  actions: z.array(proposedActionSchema).min(1).max(3),
});

export type ProposedAction = z.infer<typeof proposedActionSchema>;
export type IncidentSummary = z.infer<typeof incidentSummarySchema>;

/** Affichage : le niveau remplace le « 87 % » d'origine. */
export const CONFIDENCE_FR: Record<'high' | 'medium' | 'low', string> = {
  high: 'élevé',
  medium: 'moyen',
  low: 'faible',
};

export interface DiagnosticInput {
  service: string;
  signals: { logs: ToolOutput; health: ToolOutput; queue: ToolOutput };
  runbooks: RunbookHit[];
}

/**
 * Le « modèle » vu par la boucle d'agent : un FAKE scripté dans les tests,
 * l'adaptateur Vercel AI SDK en production (src/integrations/llm.ts).
 * Aucune dépendance fournisseur ne franchit cette interface (règle S06).
 */
export interface Diagnostician {
  diagnose(input: DiagnosticInput): Promise<IncidentSummary>;
}

export type ValidatedProposal =
  | { kind: 'read'; action: ProposedAction }
  | { kind: 'write'; action: ProposedAction }
  | { kind: 'invalid'; action: ProposedAction; reason: string };

/**
 * L'allowlist avant toute action. Le modèle propose, le registre décide :
 * un outil inconnu ou une entrée invalide est ÉCARTÉ et signalé — jamais
 * exécuté « quand même ». Les écritures partent en approbation, les
 * lectures restent des suggestions.
 */
export function validateProposal(registry: ToolRegistry, action: ProposedAction): ValidatedProposal {
  const definition = registry.getDefinition(action.tool);
  if (!definition) {
    return { kind: 'invalid', action, reason: `outil inconnu : ${action.tool}` };
  }
  const parsed = definition.inputSchema.safeParse(action.input);
  if (!parsed.success) {
    return { kind: 'invalid', action, reason: `entrée invalide pour ${action.tool}` };
  }
  return { kind: definition.permission === 'write' ? 'write' : 'read', action };
}
