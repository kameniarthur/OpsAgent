import { buildApp } from './app.js';
import { createDiagnostician } from './agent/provider.js';
import { config } from './config.js';
import { createDb } from './db/client.js';
import { migrateDb } from './db/migrate.js';
import { buildRuntime } from './runtime.js';
import type { Db } from './db/client.js';

async function main(): Promise<void> {
  // Le choix du modèle est validé ici, au démarrage : fail fast, jamais de
  // fallback silencieux pendant un run.
  const diagnostician = createDiagnostician({
    provider: config.modelProvider,
    model: config.triageModel,
    openaiApiKey: config.openaiApiKey,
    anthropicApiKey: config.anthropicApiKey,
  });

  // Persistance : DATABASE_URL présent → Postgres (runs rejouables) ;
  // absent → mémoire, assumé et tracé dans le log.
  let db: Db | undefined;
  if (config.databaseUrl) {
    const created = createDb(config.databaseUrl);
    db = created.db;
    await migrateDb(db);
  }

  const runtime = buildRuntime(config.demoAppUrl, { diagnostician, db });
  const app = buildApp(runtime, { logger: true });
  await app.listen({ port: config.port, host: '127.0.0.1' });

  const names = runtime.registry.list().map((t) => t.name).join(', ');
  const persistence = db ? 'Postgres (runs rejouables)' : 'mémoire (mode démo)';
  app.log.info(
    `agent-core prêt sur http://127.0.0.1:${config.port} — outils : ${names} — modèle : ${config.modelProvider} — persistance : ${persistence}`,
  );
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
