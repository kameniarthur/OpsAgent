import http from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { buildRuntime } from '../src/runtime.js';

/**
 * Les tests parlent à la VRAIE frontière : un serveur stub joue la demo-app
 * (l'équivalent de billing-api). Aucun mock de la couche MCP/registry —
 * ce qui est testé, c'est le chemin complet HTTP → run → outils → traces.
 */

let stub: http.Server;
let app: FastifyInstance;

beforeAll(async () => {
  stub = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://stub');
    const send = (code: number, body: unknown): void => {
      res.writeHead(code, { 'content-type': 'application/json' });
      res.end(JSON.stringify(body));
    };
    if (req.method === 'GET' && url.pathname === '/up') {
      return send(200, { ok: true, app: 'billing-api', worker: 'dead' });
    }
    if (req.method === 'GET' && url.pathname === '/status') {
      return send(200, { app: 'billing-api', worker: 'dead', queue: { pending: 3, failed: 7 } });
    }
    if (req.method === 'GET' && url.pathname === '/logs') {
      return send(200, {
        app: 'billing-api',
        count: 1,
        lines: [{ level: 'error', message: 'connect ECONNREFUSED — worker indisponible' }],
      });
    }
    return send(404, { ok: false });
  });

  await new Promise<void>((resolve) => stub.listen(0, '127.0.0.1', resolve));
  const address = stub.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${address.port}`;

  const { registry, store } = buildRuntime(baseUrl);
  app = buildApp({ registry, store });
  await app.ready();
});

afterAll(async () => {
  await app.close();
  await new Promise<void>((resolve) => stub.close(() => resolve()));
});

describe('agent-core — API', () => {
  it('GET /up répond', async () => {
    const res = await app.inject({ method: 'GET', url: '/up' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true, service: 'agent-core' });
  });

  it('GET /tools expose le catalogue avec permissions', async () => {
    const res = await app.inject({ method: 'GET', url: '/tools' });
    expect(res.statusCode).toBe(200);
    const tools = res.json().tools as Array<{ name: string; permission: string }>;
    const names = tools.map((t) => t.name).sort();
    expect(names).toEqual(['check_health', 'inspect_queue', 'read_logs']);
    expect(tools.every((t) => t.permission === 'read')).toBe(true);
  });

  it('POST /runs/incident collecte trois signaux en parallèle et les trace — critère P1', async () => {
    const res = await app.inject({ method: 'POST', url: '/runs/incident', payload: { service: 'billing-api' } });
    expect(res.statusCode).toBe(201);

    const body = res.json();
    expect(body.runId).toMatch(/^INC-\d{4}$/);
    expect(body.status).toBe('completed');
    expect(body.signals.logs.ok).toBe(true);
    expect(body.signals.health.ok).toBe(true);
    expect(body.signals.queue.ok).toBe(true);

    const trace = body.trace as Array<{ tool: string; ok: boolean; durationMs: number; startedAt: string }>;
    expect(trace).toHaveLength(3);
    const tools = trace.map((t) => t.tool).sort();
    expect(tools).toEqual(['check_health', 'inspect_queue', 'read_logs']);
    expect(trace.every((t) => t.ok)).toBe(true);
    expect(trace.every((t) => t.durationMs >= 0)).toBe(true);
    expect(trace.every((t) => typeof t.startedAt === 'string')).toBe(true);
  });

  it('GET /runs/:id relit le run et sa trace complète', async () => {
    const created = await app.inject({ method: 'POST', url: '/runs/incident', payload: { service: 'billing-api' } });
    const { runId } = created.json();

    const res = await app.inject({ method: 'GET', url: `/runs/${runId}` });
    expect(res.statusCode).toBe(200);

    const body = res.json();
    expect(body.run.id).toBe(runId);
    expect(body.run.status).toBe('completed');
    expect(body.trace).toHaveLength(3);
  });

  it('GET /runs/:id inconnu → 404', async () => {
    const res = await app.inject({ method: 'GET', url: '/runs/INC-9999' });
    expect(res.statusCode).toBe(404);
  });

  it('POST /runs/incident sans corps valide → 400', async () => {
    const res = await app.inject({ method: 'POST', url: '/runs/incident', payload: {} });
    expect(res.statusCode).toBe(400);
  });

  it('se dégrade honnêtement quand la demo-app est injoignable (INC-12)', async () => {
    const offline = buildRuntime('http://127.0.0.1:1');
    const appOffline = buildApp({ registry: offline.registry, store: offline.store });
    const res = await appOffline.inject({ method: 'POST', url: '/runs/incident', payload: { service: 'billing-api' } });
    expect(res.statusCode).toBe(201);

    const body = res.json();
    expect(body.status).toBe('completed');
    // Le run se termine, mais les signaux disent la vérité : outils en échec, tracés comme tels.
    expect(body.signals.logs.ok).toBe(false);
    expect((body.trace as Array<{ ok: boolean }>).every((t) => t.ok === false)).toBe(true);
    await appOffline.close();
  });
});
