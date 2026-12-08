import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import * as schema from './schema/index.js';

export function createDbPool(connectionString?: string): pg.Pool {
  const url = connectionString ?? process.env.DATABASE_URL;
  if (!url) {
    throw new Error('DATABASE_URL is required to create PostgreSQL pool');
  }
  return new pg.Pool({
    connectionString: url,
    max: Math.max(10, Number(process.env.DB_POOL_MAX ?? 25)),
    idleTimeoutMillis: 30_000,
  });
}

export function createDb(pool: pg.Pool) {
  return drizzle(pool, { schema });
}

export type DbClient = ReturnType<typeof createDb>;
export { schema };
