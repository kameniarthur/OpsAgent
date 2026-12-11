import { createOpenAI } from '@ai-sdk/openai';
import { createAnthropic } from '@ai-sdk/anthropic';
import type { Diagnostician } from './diagnosis.js';
import { FakeDiagnostician } from './fake-diagnostician.js';
import { LlmDiagnostician } from '../integrations/llm.js';
import { resolveTriageModel } from '../config/models.js';

/**
 * La factory de providers : le choix du modèle est EXPLICITE, validé, et
 * échoue tôt avec un message clair. Jamais de fallback silencieux : un run
 * qui « réussit » par accident est plus dangereux qu'un crash au démarrage.
 */
export interface ProviderOptions {
  provider: string;
  model?: string;
  openaiApiKey?: string;
  anthropicApiKey?: string;
}

export function createDiagnostician(opts: ProviderOptions): Diagnostician | undefined {
  switch (opts.provider) {
    case 'none':
      return undefined;
    case 'fake':
      return new FakeDiagnostician();
    case 'openai': {
      if (!opts.openaiApiKey) {
        throw new Error('MODEL_PROVIDER=openai : OPENAI_API_KEY manquante — ou passe à MODEL_PROVIDER=fake pour la démo');
      }
      const { modelId } = resolveTriageModel('openai', opts.model);
      const openai = createOpenAI({ apiKey: opts.openaiApiKey });
      return new LlmDiagnostician(openai(modelId));
    }
    case 'anthropic': {
      if (!opts.anthropicApiKey) {
        throw new Error('MODEL_PROVIDER=anthropic : ANTHROPIC_API_KEY manquante — ou passe à MODEL_PROVIDER=fake pour la démo');
      }
      const { modelId } = resolveTriageModel('anthropic', opts.model);
      const anthropic = createAnthropic({ apiKey: opts.anthropicApiKey });
      return new LlmDiagnostician(anthropic(modelId));
    }
    default:
      throw new Error(
        `MODEL_PROVIDER inconnu : « ${opts.provider} » — choix possibles : none | fake | openai | anthropic`,
      );
  }
}
