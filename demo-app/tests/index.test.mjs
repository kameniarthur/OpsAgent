import test from 'node:test';
import assert from 'node:assert/strict';
import { createDemoServer } from '../index.mjs';

/**
 * demo-app — tests de ses endpoints, y compris ceux qu'OpsAgent appelle en ÉCRITURE.
 * TDD C1 : ce fichier précède l'implémentation de restart-worker / clear-cache.
 */

async function withDemo(fn) {
  const server = createDemoServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;
  try {
    await fn(base);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test('GET /up : app saine, worker vivant au démarrage, charset UTF-8 annoncé', async () => {
  await withDemo(async (base) => {
    const res = await fetch(`${base}/up`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type'), /charset=utf-8/);
    const body = await res.json();
    assert.equal(body.ok, true);
    assert.equal(body.worker, 'alive');
  });
});

test('POST /chaos/kill-worker puis POST /internal/restart-worker : le worker revit', async () => {
  await withDemo(async (base) => {
    await fetch(`${base}/chaos/kill-worker`, { method: 'POST' });
    const dead = await (await fetch(`${base}/status`)).json();
    assert.equal(dead.worker, 'dead');

    const res = await fetch(`${base}/internal/restart-worker`, { method: 'POST' });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.ok, true);
    assert.equal(body.worker, 'alive');

    const after = await (await fetch(`${base}/status`)).json();
    assert.equal(after.worker, 'alive');
  });
});

test('POST /internal/clear-cache vide le cache applicatif', async () => {
  await withDemo(async (base) => {
    const before = await (await fetch(`${base}/status`)).json();
    assert.ok(before.cache.entries > 0, 'le cache doit être rempli au démarrage');

    const res = await fetch(`${base}/internal/clear-cache`, { method: 'POST' });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.ok, true);
    assert.equal(body.cacheEntries, 0);

    const after = await (await fetch(`${base}/status`)).json();
    assert.equal(after.cache.entries, 0);
  });
});

test("POST /chaos/reset remet tout d'aplomb", async () => {
  await withDemo(async (base) => {
    await fetch(`${base}/chaos/kill-worker`, { method: 'POST' });
    await fetch(`${base}/internal/clear-cache`, { method: 'POST' });
    await fetch(`${base}/chaos/reset`, { method: 'POST' });

    const status = await (await fetch(`${base}/status`)).json();
    assert.equal(status.worker, 'alive');
    assert.ok(status.cache.entries > 0, 'le cache est re-semmé après reset');
  });
});

test('POST /chaos/leak-secret : la demo-app laisse fuir un secret dans ses logs (comme une vraie app négligente)', async () => {
  await withDemo(async (base) => {
    const res = await fetch(`${base}/chaos/leak-secret`, { method: 'POST' });
    assert.equal(res.status, 200);

    const logs = await (await fetch(`${base}/logs`)).json();
    const raw = logs.lines.map((l) => l.message).join(' ');
    assert.ok(
      raw.includes('sk-abcdefghijklmnop123456'),
      'le secret DOIT exister dans les logs bruts — la redaction est le job de OpsAgent, pas de la demo-app',
    );
  });
});
