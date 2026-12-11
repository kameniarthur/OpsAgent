import { generateObject } from 'ai';
import type { LanguageModel } from 'ai';
import type { Diagnostician, DiagnosticInput, IncidentSummary } from '../agent/diagnosis.js';
import { incidentSummarySchema } from '../agent/diagnosis.js';

/**
 * L'adaptateur LLM réel (règle S06 : les SDK de providers vivent ici et nulle
 * part ailleurs). La boucle d'agent ne connaît que l'interface Diagnostician.
 *
 * Ce fichier n'est pas couvert par les tests unitaires — sans clé, il ne peut
 * pas tourner. Ce qui EST couvert : le schéma du résumé (IncidentSummary),
 * l'allowlist des propositions (validateProposal), la factory (provider.ts).
 * La première exécution réelle se fera en P2-démo avec une clé.
 */

const SYSTEM_PROMPT = [
  "Tu es l'Incident Agent d'OpsAgent. Tu diagnostiques un incident de production.",
  'RÈGLES ABSOLUES :',
  '- Tu PROPOSES, tu n\'exécutes jamais : tes actions seront soumises à un humain.',
  "- Réponds en français, strictement selon le schéma demandé.",
  '- Chaque preuve citée doit VENIR des signaux fournis — n\'invente rien.',
  '- Propose 1 à 3 actions, dont au moins une non destructive.',
  "- N'utilise que les outils présents dans le registre fourni.",
  '- Si les signaux sont insuffisants : confidenceLevel "low" et une simple vérification.',
].join('\n');

export class LlmDiagnostician implements Diagnostician {
  constructor(
    private readonly model: LanguageModel,
    private readonly opts: { timeoutMs?: number } = {},
  ) {}

  async diagnose(input: DiagnosticInput): Promise<IncidentSummary> {
    const { object } = await generateObject({
      model: this.model,
      schema: incidentSummarySchema,
      system: SYSTEM_PROMPT,
      prompt: buildPrompt(input),
      abortSignal: AbortSignal.timeout(this.opts.timeoutMs ?? 60_000),
    });
    return object as IncidentSummary;
  }
}

function buildPrompt(input: DiagnosticInput): string {
  // Les signaux sont DÉJÀ redactés par le registre (NF05) — ils partent tels quels.
  return JSON.stringify({
    service: input.service,
    signaux: {
      logs: input.signals.logs.ok ? input.signals.logs.data : { erreur: input.signals.logs.error },
      health: input.signals.health.ok ? input.signals.health.data : { erreur: input.signals.health.error },
      queue: input.signals.queue.ok ? input.signals.queue.data : { erreur: input.signals.queue.error },
    },
    runbooks: input.runbooks.map((rb) => ({ id: rb.id, titre: rb.title, procedure: rb.procedure })),
  });
}
