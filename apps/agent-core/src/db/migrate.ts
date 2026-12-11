import { fileURLToPath } from 'node:url';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import type { Db } from './client.js';

/**
 * Migrations au démarrage, idempotentes — le runtime se branche sur une
 * base à jour, jamais sur une base supposée. Les fichiers vivent dans
 * ./drizzle (générés par `drizzle-kit generate`, committés : supply chain
 * lisible, S05).
 */
export async function migrateDb(db: Db): Promise<void> {
  const migrationsFolder = fileURLToPath(new URL('./drizzle', import.meta.url));
  await migrate(db, { migrationsFolder });
}
