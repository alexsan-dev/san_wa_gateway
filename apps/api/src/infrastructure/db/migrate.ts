import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { loadRootEnv } from '../config/env.js';
import { createDb, createDbPool } from './client.js';
import { failWithDiagnostic } from '../config/diagnostic.js';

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
  failWithDiagnostic({
    code: 'ERR_DB_MIGRATE',
    message: 'Database migrations failed.',
    fix: 'Verify DATABASE_URL and that PostgreSQL is reachable, then run: sudo san-wa doctor',
    anchor: 'err-db-migrate',
  });
});
