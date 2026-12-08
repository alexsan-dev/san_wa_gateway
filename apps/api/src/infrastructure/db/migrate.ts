import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { loadRootEnv } from '../config/env.js';
import { createDb, createDbPool } from './client.js';

loadRootEnv();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const migrationsFolder = path.resolve(__dirname, '../../../drizzle');

async function runMigrations(): Promise<void> {
  const pool = createDbPool();
  const db = createDb(pool);
  try {
    await migrate(db, { migrationsFolder });
    console.info(`[db:migrate] Migrations applied from ${migrationsFolder}`);
  } finally {
    await pool.end();
  }
}

runMigrations().catch((err: unknown) => {
  console.error('[db:migrate] Failed:', err);
  process.exit(1);
});
