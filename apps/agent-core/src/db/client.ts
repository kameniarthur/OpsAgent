import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from './schema.js';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';

export type Db = PostgresJsDatabase<typeof schema>;

/**
 * Une seule porte vers Postgres. Le pool est borné (S01/S08) : pas de
 * connexion à la dérive, un runtime qui reste prévisible.
 */
export function createDb(databaseUrl: string): { db: Db; client: postgres.Sql } {
  const client = postgres(databaseUrl, { max: 10 });
  const db = drizzle(client, { schema });
  return { db, client };
}
