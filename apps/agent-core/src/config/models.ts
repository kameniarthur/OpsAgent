/**
 * Gouvernance §12.3 du cadrage : « La liste des modèles autorisés est
 * versionnée dans config/models.ts. » Ce fichier EST cette liste.
 * Un modèle hors liste est refusé au démarrage — pas de surprise en prod,
 * pas de facturation sauvage.
 */

export type ModelProvider = 'openai' | 'anthropic';

export interface ResolvedModel {
  provider: ModelProvider;
  modelId: string;
}

export const ALLOWED_MODELS: Record<ModelProvider, string[]> = {
  openai: ['gpt-4o-mini', 'gpt-4o'],
  anthropic: ['claude-sonnet-4-20250514', 'claude-3-5-haiku-20241022'],
};

/** P05 : petit modèle pour le triage, grand modèle pour le patch. */
export const DEFAULT_TRIAGE_MODEL: Record<ModelProvider, string> = {
  openai: 'gpt-4o-mini',
  anthropic: 'claude-3-5-haiku-20241022',
};

export function resolveTriageModel(provider: ModelProvider, requested?: string): ResolvedModel {
  const allowed = ALLOWED_MODELS[provider];
  const modelId = requested ?? DEFAULT_TRIAGE_MODEL[provider];
  if (!allowed.includes(modelId)) {
    throw new Error(
      `modèle non autorisé : ${modelId} (provider ${provider}) — modèles autorisés : ${allowed.join(', ')}`,
    );
  }
  return { provider, modelId };
}
