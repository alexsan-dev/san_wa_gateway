import argon2 from 'argon2';
import { and, eq, isNull } from 'drizzle-orm';
import { loadRootEnv } from '../config/env.js';
import { createDb, createDbPool, schema } from './client.js';
import { failWithDiagnostic } from '../config/diagnostic.js';

loadRootEnv();

function readFlag(name: string): string | undefined {
  const idx = process.argv.indexOf(name);
  return idx !== -1 && idx + 1 < process.argv.length ? process.argv[idx + 1] : undefined;
}

function readPasswordFromStdin(): Promise<string> {
  return new Promise((resolve, reject) => {
    let data = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (chunk: string) => {
      data += chunk;
    });
    process.stdin.on('end', () => resolve(data.replace(/\r?\n$/, '')));
    process.stdin.on('error', reject);
  });
}

async function resetAdmin(): Promise<void> {
  const email = (
    readFlag('--email')?.trim() ||
    process.env.RESET_ADMIN_EMAIL?.trim() ||
    process.env.ADMIN_SEED_EMAIL?.trim() ||
    ''
  ).toLowerCase();
  const useStdin =
    process.argv.includes('--password-stdin') || process.env.RESET_ADMIN_PASSWORD_STDIN === '1';
  const newPassword = useStdin
    ? await readPasswordFromStdin()
    : (readFlag('--password') ?? process.env.RESET_ADMIN_PASSWORD ?? '');
  const disable2fa =
    process.argv.includes('--disable-2fa') || process.env.RESET_DISABLE_2FA === 'true';

  if (!email) {
    throw new Error('Administrator email required (--email or ADMIN_SEED_EMAIL).');
  }
  if (!newPassword || newPassword.length < 12) {
    throw new Error('New password must be at least 12 characters (--password or RESET_ADMIN_PASSWORD).');
  }

  const pool = createDbPool();
  const db = createDb(pool);

  try {
    const users = await db
      .select()
      .from(schema.adminUsers)
      .where(eq(schema.adminUsers.email, email))
      .limit(1);
    const user = users[0];
    if (!user) {
      throw new Error(`Administrator account not found: ${email}`);
    }

    const now = new Date();
    const passwordHash = await argon2.hash(newPassword, { type: argon2.argon2id });

    await db.transaction(async (trx) => {
      await trx
        .update(schema.adminUsers)
        .set({
          passwordHash,
          passwordChangedAt: now,
          ...(disable2fa
            ? {
                totpEnabled: false,
                totpSecretEnc: null,
                totpPendingSecretEnc: null,
                totpPendingExpiresAt: null,
                totpRecoveryCodesHash: [],
              }
            : {}),
        })
        .where(eq(schema.adminUsers.id, user.id));

      await trx
        .update(schema.adminSessions)
        .set({ revokedAt: now })
        .where(and(eq(schema.adminSessions.adminUserId, user.id), isNull(schema.adminSessions.revokedAt)));

      await trx.insert(schema.auditLogs).values({
        actorType: 'system',
        actorId: 'cli_reset_password',
        action: 'ADMIN_PASSWORD_RESET_CLI',
        targetType: 'admin_user',
        targetId: user.id,
        requestId: `cli-${Date.now()}`,
        meta: { email, disable2fa },
      });
    });

    console.info(`[db:reset-admin] Password updated for ${email} (disable2fa=${disable2fa}).`);
  } finally {
    await pool.end();
  }
}

resetAdmin().catch((err: unknown) => {
  console.error('[db:reset-admin] Failed:', err instanceof Error ? err.message : String(err));
  failWithDiagnostic({
    code: 'ERR_ADMIN_RESET',
    message: 'Admin password reset failed.',
    fix: 'Check that the admin email exists and a strong new password is provided, then retry: sudo san-wa reset-password',
    anchor: 'err-admin-reset',
  });
});
