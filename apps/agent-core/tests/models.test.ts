import { describe, expect, it } from 'vitest';
import { ALLOWED_MODELS, resolveTriageModel } from '../src/config/models.js';

/**
 * TDD C5 — la liste des modèles autorisés est VERSIONNÉE et validée
 * (gouvernance §12.3 du cadrage : « La liste des modèles autorisés est
 * versionnée dans config/models.ts »). Personne ne lance un modèle inconnu.
 */

describe('config/models — modèles autorisés', () => {
  it('accepte un modèle de la liste', () => {
    const resolved = resolveTriageModel('openai', 'gpt-4o-mini');
    expect(resolved).toEqual({ provider: 'openai', modelId: 'gpt-4o-mini' });
  });

  it('applique le modèle par défaut du provider quand aucun n\'est fourni', () => {
    const resolved = resolveTriageModel('anthropic');
    expect(resolved.provider).toBe('anthropic');
    expect(ALLOWED_MODELS.anthropic).toContain(resolved.modelId);
  });

  it('refuse un modèle hors liste — et dit lequel est autorisé', () => {
    expect(() => resolveTriageModel('openai', 'gpt-hallucine-9000')).toThrowError(/autoris/);
    expect(() => resolveTriageModel('openai', 'gpt-hallucine-9000')).toThrowError(/gpt-4o-mini/);
  });
});
