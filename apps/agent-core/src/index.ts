import { buildApp } from './app.js';
import { createDiagnostician } from './agent/provider.js';
import { config } from './config.js';
import { buildRuntime } from './runtime.js';

async function main(): Promise<void> {
  // Le choix du modèle est validé ici, au démarrage : fail fast, jamais de
  // fallback silencieux pendant un run.
  const diagnostician = createDiagnostician({
    provider: config.modelProvider,
    model: config.triageModel,
    openaiApiKey: config.openaiApiKey,
    anthropicApiKey: config.anthropicApiKey,
  });

  const runtime = buildRuntime(config.demoAppUrl, { diagnostician });
  const app = buildApp(runtime, { logger: true });
  await app.listen({ port: config.port, host: '127.0.0.1' });

  const names = runtime.registry.list().map((t) => t.name).join(', ');
  app.log.info(
    `agent-core prêt sur http://127.0.0.1:${config.port} — outils : ${names} — modèle : ${config.modelProvider}`,
  );
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
