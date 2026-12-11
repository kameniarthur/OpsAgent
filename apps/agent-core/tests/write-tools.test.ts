import http from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ToolRegistry } from '@opsagent/tools';
import type { ToolOutput } from '@opsagent/tools';
import { createWriteTools } from '../src/tools/write-tools.js';

/**
 * TDD C3 — les outils d'ÉCRITURE du module Incident.
 * Ce qui est prouvé ici : sans approbation, la demo-app n'est JAMAIS touchée.
 */

let stub: http.Server;
let baseUrl: string;
const calls: Array<{ url: string; body: unknown }> = [];

beforeAll(async () => {
  stub = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://stub');
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      const body = chunks.length > 0 ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {};
      calls.push({ url: url.pathname, body });
      const send = (code: number, payload: unknown): void => {
        res.writeHead(code, { 'content-type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify(payload));
      };
      if (req.method === 'POST' && url.pathname === '/internal/restart-worker') {
        return send(200, { ok: true, worker: 'alive', queue: { pending: 0, failed: 0 } });
      }
      if (req.method === 'POST' && url.pathname === '/internal/clear-cache') {
        return send(200, { ok: true, cacheEntries: 0 });
      }
      return send(404, { ok: false });
    });
  });
  await new Promise<void>((resolve) => stub.listen(0, '127.0.0.1', resolve));
  const address = stub.address() as { port: number };
  baseUrl = `http://127.0.0.1:${address.port}`;
});

afterAll(() => new Promise<void>((resolve) => stub.close(() => resolve())));

function makeRegistry(): ToolRegistry {
  const registry = new ToolRegistry();
  for (const tool of createWriteTools(baseUrl)) registry.register(tool);
  return registry;
}

const approval = (runId: string, tool: string) => ({
  runId,
  tool,
  approvedBy: 'arthur',
  at: new Date().toISOString(),
});

describe('outils d\'écriture — restart_worker, clear_cache', () => {
  it('sont déclarés protégés : permission write', () => {
    const registry = makeRegistry();
    const tools = registry.list();
    expect(tools.map((t) => t.name).sort()).toEqual(['clear_cache', 'restart_worker']);
    expect(tools.every((t) => t.permission === 'write')).toBe(true);
  });

  it("SANS approbation : refus, et la demo-app n'est jamais touchée", async () => {
    calls.length = 0;
    const registry = makeRegistry();

    const out = await registry.call('restart_worker', { service: 'billing-api' }, { runId: 'RUN-W1' });

    expect(out.ok).toBe(false);
    expect(out.errorKind).toBe('unauthorized');
    expect(calls).toHaveLength(0);
  });

  it('AVEC approbation : restart_worker exécute et la demo-app reçoit l\'ordre', async () => {
    calls.length = 0;
    const registry = makeRegistry();

    const out: ToolOutput = await registry.call('restart_worker', { service: 'billing-api' }, {
      runId: 'RUN-W2',
      approval: approval('RUN-W2', 'restart_worker'),
    });

    expect(out.ok).toBe(true);
    expect(out.data).toMatchObject({ worker: 'alive' });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe('/internal/restart-worker');
  });

  it('AVEC approbation : clear_cache exécute aussi', async () => {
    calls.length = 0;
    const registry = makeRegistry();

    const out = await registry.call('clear_cache', { service: 'billing-api' }, {
      runId: 'RUN-W3',
      approval: approval('RUN-W3', 'clear_cache'),
    });

    expect(out.ok).toBe(true);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe('/internal/clear-cache');
  });

  it("une approbation pour un autre outil ne débloque pas l'écriture", async () => {
    calls.length = 0;
    const registry = makeRegistry();

    const out = await registry.call('restart_worker', { service: 'billing-api' }, {
      runId: 'RUN-W4',
      approval: approval('RUN-W4', 'clear_cache'), // le mauvais outil
    });

    expect(out.ok).toBe(false);
    expect(out.errorKind).toBe('unauthorized');
    expect(calls).toHaveLength(0);
  });
});
