import { describe, expect, it } from 'vitest';
import { ToolRegistry } from '@opsagent/tools';
import { searchRunbooks } from '../src/runbooks.js';
import { createRunbookTool } from '../src/tools/runbook-tools.js';

/**
 * TDD C3 (suite) — la recherche de runbooks (INC-05).
 * Interim P2 : score par mots-clés. P3 : pgvector, même contrat d'outil.
 * Invariant : zéro invention — une requête hors-sujet retourne une liste vide.
 */

describe('searchRunbooks', () => {
  it('R1 en tête pour « worker indisponible ECONNREFUSED »', () => {
    const hits = searchRunbooks('worker indisponible ECONNREFUSED après deploy');
    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0]!.id).toBe('R1');
    expect(hits[0]!.title).toContain('Redémarrage worker');
  });

  it('trouve le runbook cache pour des symptômes cache', () => {
    const hits = searchRunbooks('réponses lentes et stale cache');
    expect(hits.length).toBeGreaterThan(0);
    expect(hits.some((h) => h.id === 'R2')).toBe(true);
  });

  it('ne cherche pas à inventer : requête hors-sujet → zéro résultat', () => {
    const hits = searchRunbooks('le café est froid dans la cuisine');
    expect(hits).toHaveLength(0);
  });
});

describe('outil search_runbooks', () => {
  it('est un outil de lecture, libre et tracé', () => {
    const registry = new ToolRegistry();
    registry.register(createRunbookTool());
    const tools = registry.list();
    expect(tools).toHaveLength(1);
    expect(tools[0]!.name).toBe('search_runbooks');
    expect(tools[0]!.permission).toBe('read');
  });

  it('renvoie les hits à travers le registre, sans approbation', async () => {
    const registry = new ToolRegistry();
    registry.register(createRunbookTool());

    const out = await registry.call('search_runbooks', { symptoms: 'worker indisponible' }, { runId: 'RUN-R1' });

    expect(out.ok).toBe(true);
    const data = out.data as { hits: Array<{ id: string; title: string }> };
    expect(data.hits[0]!.id).toBe('R1');
  });

  it('refuse une requête vide (schéma Zod)', async () => {
    const registry = new ToolRegistry();
    registry.register(createRunbookTool());

    const out = await registry.call('search_runbooks', { symptoms: '' }, { runId: 'RUN-R2' });
    expect(out.ok).toBe(false);
    expect(out.errorKind).toBe('invalid_input');
  });
});
