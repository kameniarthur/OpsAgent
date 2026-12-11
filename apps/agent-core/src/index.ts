import { buildApp } from './app.js';
import { config } from './config.js';
import { buildRuntime } from './runtime.js';

async function main(): Promise<void> {
  const runtime = buildRuntime(config.demoAppUrl);
  const app = buildApp(runtime, { logger: true });
  await app.listen({ port: config.port, host: '127.0.0.1' });
  const names = runtime.registry.list().map((t) => t.name).join(', ');
  app.log.info(`agent-core prêt sur http://127.0.0.1:${config.port} — outils : ${names}`);
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
