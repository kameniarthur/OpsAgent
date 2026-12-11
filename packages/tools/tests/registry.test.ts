import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { defineTool } from '../src/define.js';
import { ToolRegistry } from '../src/registry.js';
import type { TraceEntry } from '../src/index.js';

const echo = defineTool({
  name: 'echo',
  description: 'outil de test',
  inputSchema: z.object({ msg: z.string() }),
  permission: 'read',
  timeoutMs: 1000,
  redactSecrets: false,
  handler: async (input) => ({ ok: true, data: input }),
});

describe('ToolRegistry — la frontière des trois niveaux', () => {
  it('liste les outils enregistrés', () => {
    const registry = new ToolRegistry();
    registry.register(echo);
    expect(registry.list()).toEqual([
      { name: 'echo', description: 'outil de test', permission: 'read', timeoutMs: 1000 },
    ]);
  });

  it('refuse un doublon et une définition malformée', () => {
    const registry = new ToolRegistry();
    registry.register(echo);
    expect(() => registry.register(echo)).toThrow('outil déjà enregistré');
    expect(() =>
      registry.register({ ...echo, name: 'bad', timeoutMs: 0 }),
    ).toThrow('timeoutMs doit être > 0');
  });

  it('exécute un outil de lecture et émet une trace complète — critère de sortie P1', async () => {
    const registry = new ToolRegistry();
    registry.register(echo);
    const traces: TraceEntry[] = [];

    const out = await registry.call('echo', { msg: 'bonjour' }, {
      runId: 'RUN-1',
      trace: (entry) => {
        traces.push(entry);
      },
    });

    expect(out.ok).toBe(true);
    expect(out.data).toEqual({ msg: 'bonjour' });
    expect(traces).toHaveLength(1);

    const trace = traces[0]!;
    expect(trace.runId).toBe('RUN-1');
    expect(trace.tool).toBe('echo');
    expect(trace.permission).toBe('read');
    expect(trace.ok).toBe(true);
    expect(trace.durationMs).toBeGreaterThanOrEqual(0);
    expect(typeof trace.startedAt).toBe('string');
  });

  it("expose la définition d'un outil (pour valider les propositions du modèle)", () => {    const registry = new ToolRegistry();
    registry.register(echo);
    expect(registry.getDefinition('echo')?.permission).toBe('read');
    expect(registry.getDefinition('introuvable')).toBeUndefined();
  });

  it('un outil VALIDATION (annexe B) s\'exécute librement, sandboxé et tracé', async () => {
    const registry = new ToolRegistry();
    registry.register(
      defineTool({
        name: 'run_tests',
        description: 'exécute les tests dans le sandbox',
        inputSchema: z.object({ command: z.string() }),
        permission: 'validate',
        timeoutMs: 1000,
        redactSecrets: false,
        handler: async () => ({ ok: true, data: { exitCode: 0 } }),
      }),
    );
    const traces: TraceEntry[] = [];

    // Pas d'approbation requise : c'est une VALIDATION, isolée en sandbox.
    const out = await registry.call('run_tests', { command: 'node --test' }, {
      runId: 'RUN-V1',
      trace: (e) => { traces.push(e); },
    });

    expect(out.ok).toBe(true);
    expect(traces[0]!.permission).toBe('validate');
  });

  it('refuse un outil inconnu — et le trace', async () => {
    const registry = new ToolRegistry();
    const traces: TraceEntry[] = [];
    const out = await registry.call('introuvable', {}, { runId: 'RUN-2', trace: (e) => { traces.push(e); } });
    expect(out.ok).toBe(false);
    expect(out.errorKind).toBe('unknown_tool');
    expect(traces[0]!.errorKind).toBe('unknown_tool');
  });

  it('refuse une entrée invalide — et la trace', async () => {
    const registry = new ToolRegistry();
    registry.register(echo);
    const out = await registry.call('echo', { msg: 42 }, { runId: 'RUN-3' });
    expect(out.ok).toBe(false);
    expect(out.errorKind).toBe('invalid_input');
  });

  it("refuse un outil d'écriture sans approbation — le handler n'est jamais appelé", async () => {
    const handler = vi.fn(async () => ({ ok: true, data: 'worker redémarré' }));
    const restart = defineTool({
      name: 'restart_worker',
      description: 'redémarre le worker',
      inputSchema: z.object({ service: z.string() }),
      permission: 'write',
      timeoutMs: 5000,
      redactSecrets: false,
      handler,
    });
    const registry = new ToolRegistry();
    registry.register(restart);
    const traces: TraceEntry[] = [];

    const out = await registry.call('restart_worker', { service: 'billing-api' }, {
      runId: 'RUN-4',
      trace: (e) => { traces.push(e); },
    });

    expect(out.ok).toBe(false);
    expect(out.errorKind).toBe('unauthorized');
    expect(handler).not.toHaveBeenCalled();
    expect(traces[0]!.errorKind).toBe('unauthorized');
    expect(traces[0]!.permission).toBe('write');
  });

  it("rejette une approbation destinée à un autre run ou à un autre outil", async () => {
    const handler = vi.fn(async () => ({ ok: true }));
    const restart = defineTool({
      name: 'restart_worker',
      description: 'redémarre le worker',
      inputSchema: z.object({}),
      permission: 'write',
      timeoutMs: 5000,
      redactSecrets: false,
      handler,
    });
    const registry = new ToolRegistry();
    registry.register(restart);

    const wrongTool = await registry.call('restart_worker', {}, {
      runId: 'RUN-5',
      approval: { runId: 'RUN-5', tool: 'clear_cache', approvedBy: 'arthur', at: new Date().toISOString() },
    });
    expect(wrongTool.errorKind).toBe('unauthorized');

    const wrongRun = await registry.call('restart_worker', {}, {
      runId: 'RUN-5',
      approval: { runId: 'RUN-6', tool: 'restart_worker', approvedBy: 'arthur', at: new Date().toISOString() },
    });
    expect(wrongRun.errorKind).toBe('unauthorized');
    expect(handler).not.toHaveBeenCalled();
  });

  it("exécute un outil d'écriture avec approbation valide", async () => {
    const restart = defineTool({
      name: 'restart_worker',
      description: 'redémarre le worker',
      inputSchema: z.object({ service: z.string() }),
      permission: 'write',
      timeoutMs: 5000,
      redactSecrets: false,
      handler: async (input) => ({ ok: true, data: { restarted: input.service } }),
    });
    const registry = new ToolRegistry();
    registry.register(restart);
    const traces: TraceEntry[] = [];

    const out = await registry.call('restart_worker', { service: 'billing-api' }, {
      runId: 'RUN-7',
      trace: (e) => { traces.push(e); },
      approval: { runId: 'RUN-7', tool: 'restart_worker', approvedBy: 'arthur', at: new Date().toISOString() },
    });

    expect(out.ok).toBe(true);
    expect(traces[0]!.ok).toBe(true);
  });

  it('arme le timeout et le trace — un outil lent ne bloque jamais la boucle', async () => {
    const slow = defineTool({
      name: 'slow',
      description: 'dépasse volontairement son timeout',
      inputSchema: z.object({}),
      permission: 'read',
      timeoutMs: 20,
      redactSecrets: false,
      handler: async () => {
        await new Promise((resolve) => setTimeout(resolve, 150));
        return { ok: true, data: 'trop tard' };
      },
    });
    const registry = new ToolRegistry();
    registry.register(slow);
    const traces: TraceEntry[] = [];

    const out = await registry.call('slow', {}, { runId: 'RUN-8', trace: (e) => { traces.push(e); } });

    expect(out.ok).toBe(false);
    expect(out.errorKind).toBe('timeout');
    expect(traces[0]!.errorKind).toBe('timeout');
  });

  it('masque les secrets dans la sortie (redactSecrets) ET dans la trace (toujours)', async () => {
    const secretEcho = defineTool({
      name: 'secret_echo',
      description: 'renvoie son entrée telle quelle',
      inputSchema: z.object({ msg: z.string() }),
      permission: 'read',
      timeoutMs: 1000,
      redactSecrets: true,
      handler: async (input) => ({ ok: true, data: input }),
    });
    const registry = new ToolRegistry();
    registry.register(secretEcho);
    const traces: TraceEntry[] = [];

    const out = await registry.call('secret_echo', { msg: 'erreur avec sk-abcdefghijklmnop' }, {
      runId: 'RUN-9',
      trace: (e) => { traces.push(e); },
    });

    const returned = JSON.stringify(out);
    expect(returned).not.toContain('sk-abcdefghijklmnop');
    expect(returned).toContain('[REDACTED_KEY]');

    const traced = JSON.stringify(traces[0]);
    expect(traced).not.toContain('sk-abcdefghijklmnop');
    expect(traced).toContain('[REDACTED_KEY]');
  });
});
