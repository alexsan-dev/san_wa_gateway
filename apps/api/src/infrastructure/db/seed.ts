import argon2 from 'argon2';
import { loadRootEnv } from '../config/env.js';
import { createDb, createDbPool, schema } from './client.js';
import { failWithDiagnostic } from '../config/diagnostic.js';

loadRootEnv();

async function seedAdmin(): Promise<void> {
  const email = (process.env.ADMIN_SEED_EMAIL ?? 'admin@san-gateway.local').trim().toLowerCase();
  const password = process.env.ADMIN_SEED_PASSWORD ?? 'ChangeMe123!Strong';

  const pool = createDbPool();
  const db = createDb(pool);

  try {
    const passwordHash = await argon2.hash(password, { type: argon2.argon2id });
    const inserted = await db
      .insert(schema.adminUsers)
      .values({
        email,
        passwordHash,
        role: 'superadmin',
        totpEnabled: false,
      })
      .onConflictDoNothing({ target: schema.adminUsers.email })
      .returning({ id: schema.adminUsers.id, email: schema.adminUsers.email });

    if (inserted.length > 0) {
      console.info(`[db:seed] Initial admin created: ${email}`);
    } else {
      console.info(`[db:seed] Admin already present: ${email}`);
    }
  } finally {
    await pool.end();
  }
}

seedAdmin().catch((err: unknown) => {
  console.error('[db:seed] Failed:', err);
  failWithDiagnostic({
    code: 'ERR_DB_SEED',
    message: 'Initial admin seeding failed.',
    fix: 'Apply migrations first and set ADMIN_SEED_EMAIL / ADMIN_SEED_PASSWORD in .env',
    anchor: 'err-db-seed',
  });
});
