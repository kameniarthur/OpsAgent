import { describe, expect, it } from 'vitest';
import { createDiagnostician } from '../src/agent/provider.js';
import { FakeDiagnostician } from '../src/agent/fake-diagnostician.js';

/**
 * TDD C5 — la factory de providers : le choix du modèle est explicite,
 * validé, et échoue TÔT avec un message clair (jamais de silencieux fallback).
 */

describe('createDiagnostician — factory de providers', () => {
  it("provider 'none' → pas de modèle : dégradation honnête assumée", () => {
    expect(createDiagnostician({ provider: 'none' })).toBeUndefined();
  });

  it("provider 'fake' → le scénario figé, reproductible hors ligne", () => {
    const diagnostician = createDiagnostician({ provider: 'fake' });
    expect(diagnostician).toBeInstanceOf(FakeDiagnostician);
  });

  it("provider 'openai' sans clé → erreur claire, pas de fallback silencieux", () => {
    expect(() => createDiagnostician({ provider: 'openai' })).toThrowError(/OPENAI_API_KEY/);
  });

  it("provider inconnu → erreur qui liste les choix possibles", () => {
    expect(() => createDiagnostician({ provider: 'skynet' })).toThrowError(/none.*fake.*openai.*anthropic/s);
  });
});
