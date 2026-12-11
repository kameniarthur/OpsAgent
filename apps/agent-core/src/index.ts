import { buildApp } from './app.js';
import { FakeCodePlanner } from './agent/fake-code-planner.js';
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

  // Module Code : CODE_REPO_PATH présent → cycle COD avec le planner figé.
  // L'adaptateur LLM réel (et Octokit pour les vraies PR) se brancheront ici.
  const codePlanner = config.codeRepoPath ? new FakeCodePlanner() : undefined;

  const runtime = buildRuntime(config.demoAppUrl, {
    diagnostician,
    db,
    codePlanner,
    codeRepoPath: config.codeRepoPath,
  });
  const app = buildApp(runtime, { logger: true });
  await app.listen({ port: config.port, host: '127.0.0.1' });

  const names = runtime.registry.list().map((t) => t.name).join(', ');
  const persistence = db ? 'Postgres (runs rejouables)' : 'mémoire (mode démo)';
  const codeModule = runtime.code ? `module Code actif (${config.codeRepoPath})` : 'module Code inactif';
  app.log.info(
    `agent-core prêt sur http://127.0.0.1:${config.port} — outils : ${names} — modèle : ${config.modelProvider} — persistance : ${persistence} — ${codeModule}`,
  );
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
