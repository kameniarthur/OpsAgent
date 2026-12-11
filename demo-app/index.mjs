/**
 * demo-app — l'application « observée », volontairement cassable (livrable P2).
 *
 * Zéro dépendance : `node index.mjs`. Elle simule billing-api :
 *   - un endpoint /up (santé de l'app — reste OK même quand le worker est mort),
 *   - un worker qui consomme une file (tué par un « déploiement » raté),
 *   - un cache applicatif (vidé par clear_cache),
 *   - des logs en ring buffer, lus par l'outil read_logs d'OpsAgent.
 *
 * Chaos (le scénario INC-1042 du guide) :
 *   POST /chaos/deploy       → déploie une v2… qui tue le worker 400 ms plus tard
 *   POST /chaos/kill-worker  → SIGKILL direct du worker
 *   POST /chaos/reset        → worker ressuscité, file vidée, logs purgés
 *
 * Écriture (appelés par OpsAgent, après approbation) :
 *   POST /internal/restart-worker → redémarre le worker (runbook R1)
 *   POST /internal/clear-cache     → purge le cache applicatif
 *
 * `createDemoServer()` exporte un serveur à état frais — utilisé par les tests
 * (node --test) comme par le CLI.
 */
import http from 'node:http';

export function createDemoServer() {
  const state = {
    workerAlive: true,
    queue: { pending: 0, failed: 0, processed: 0 },
    cache: new Map(Array.from({ length: 12 }, (_, i) => [`key-${i + 1}`, { hits: i }])),
    startedAt: Date.now(),
  };

  const logs = [];
  const LOG_CAP = 500;

  function log(level, message) {
    const line = { ts: new Date().toISOString(), level, message };
    logs.push(line);
    if (logs.length > LOG_CAP) logs.splice(0, logs.length - LOG_CAP);
    return line;
  }

  // Du trafic arrive en continu : des jobs s'empilent dans la file.
  setInterval(() => {
    state.queue.pending += 1;
  }, 220).unref();

  // Le worker consomme la file — sauf s'il est mort (les jobs échouent alors en masse).
  setInterval(() => {
    if (!state.workerAlive) {
      state.queue.failed += 1;
      log('error', 'connect ECONNREFUSED 127.0.0.1:6379 — worker indisponible');
      return;
    }
    if (state.queue.pending > 0) {
      state.queue.pending -= 1;
      state.queue.processed += 1;
    }
  }, 300).unref();

  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://demo-app.local');
    const send = (code, body) => {
      res.writeHead(code, { 'content-type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(body));
    };

    if (req.method === 'GET' && url.pathname === '/up') {
      return send(200, {
        ok: true,
        app: 'billing-api',
        worker: state.workerAlive ? 'alive' : 'dead',
        uptimeS: Math.round((Date.now() - state.startedAt) / 1000),
      });
    }

    if (req.method === 'GET' && url.pathname === '/status') {
      return send(200, {
        app: 'billing-api',
        worker: state.workerAlive ? 'alive' : 'dead',
        queue: { ...state.queue },
        cache: { entries: state.cache.size },
      });
    }

    if (req.method === 'GET' && url.pathname === '/logs') {
      const limit = clampInt(url.searchParams.get('limit'), 200, 1, 500);
      const windowMinutes = clampInt(url.searchParams.get('windowMinutes'), 5, 1, 60);
      const cutoff = Date.now() - windowMinutes * 60_000;
      const lines = logs.filter((line) => Date.parse(line.ts) >= cutoff).slice(-limit);
      return send(200, { app: 'billing-api', windowMinutes, count: lines.length, lines });
    }

    // --- écriture : ces endpoints ne sont appelés par OpsAgent qu'après approbation ---

    if (req.method === 'POST' && url.pathname === '/internal/restart-worker') {
      state.workerAlive = true;
      log('info', 'worker redémarré (restart_worker)');
      return send(200, { ok: true, worker: 'alive', queue: { ...state.queue } });
    }

    if (req.method === 'POST' && url.pathname === '/internal/clear-cache') {
      state.cache.clear();
      log('info', 'cache applicatif purgé (clear_cache)');
      return send(200, { ok: true, cacheEntries: state.cache.size });
    }

    // --- chaos ---

    if (req.method === 'POST' && url.pathname === '/chaos/deploy') {
      log('info', 'déploiement v2.42 en cours…');
      setTimeout(() => {
        state.workerAlive = false;
        log('warn', 'worker introuvable après le déploiement v2.42');
      }, 400);
      return send(200, { ok: true, chaos: 'deploy lancé — le worker va mourir' });
    }

    if (req.method === 'POST' && url.pathname === '/chaos/kill-worker') {
      state.workerAlive = false;
      log('warn', 'SIGKILL reçu par le worker (chaos:kill-worker)');
      return send(200, { ok: true, chaos: 'worker tué' });
    }

    if (req.method === 'POST' && url.pathname === '/chaos/leak-secret') {
      // La demo-app est négligente exprès — la redaction est le job d'OpsAgent (NF05).
      log(
        'error',
        'connexion refusée pour sk-abcdefghijklmnop123456 — Bearer eyJhbGciOiJIUzI1NiJ9 non renouvelé',
      );
      return send(200, { ok: true, chaos: 'secret simulé injecté dans les logs' });
    }

    if (req.method === 'POST' && url.pathname === '/chaos/reset') {
      state.workerAlive = true;
      state.queue = { pending: 0, failed: 0, processed: 0 };
      state.cache = new Map(Array.from({ length: 12 }, (_, i) => [`key-${i + 1}`, { hits: i }]));
      logs.length = 0;
      log('info', 'reset chaos — worker ressuscité, file vidée');
      return send(200, { ok: true, chaos: 'reset' });
    }

    return send(404, { ok: false, error: `route inconnue : ${req.method} ${url.pathname}` });
  });

  return server;
}

function clampInt(raw, fallback, min, max) {
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(Math.max(Math.trunc(n), min), max);
}

// --- CLI : `node index.mjs` ---
const isMain = process.argv[1] && process.argv[1].endsWith('index.mjs');
if (isMain) {
  const PORT = Number(process.env.DEMO_APP_PORT ?? 3002);
  const server = createDemoServer();
  server.listen(PORT, '127.0.0.1', () => {
    console.log(`demo-app (billing-api) prête : http://127.0.0.1:${PORT}/up`);
  });
  const shutdown = () => {
    server.close(() => process.exit(0));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
