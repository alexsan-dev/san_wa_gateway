import crypto from 'node:crypto';
import type { TotpSetupResponseData } from '@san/contracts';
import { eq, sql } from 'drizzle-orm';
import type { Redis } from 'ioredis';
import {
  buildOtpAuthUri,
  generateRecoveryCodes,
  generateTotpSecret,
  hashRecoveryCode,
  verifyTotpCode,
} from '../../domain/auth/totp.js';
import { verifyPassword } from '../../infrastructure/crypto/password.js';
import { decryptSecret, encryptSecret } from '../../infrastructure/crypto/secrets.js';
import { schema, type DbClient } from '../../infrastructure/db/client.js';
import { AppError } from '../../interfaces/http/errors/app-error.js';
import type { AuthLockoutGuard } from './auth-lockout.js';

const PENDING_SETUP_TTL_MS = 15 * 60 * 1000;
const TOTP_REPLAY_TTL_SECONDS = 90;
const TOTP_ISSUER = 'SAN WhatsApp Gateway';

function constantTimeHexMatch(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));
}

export class TotpService {
  constructor(
    private readonly db: DbClient,
    private readonly redis: Redis,
    private readonly encryptionKey: string,
    private readonly lockout?: AuthLockoutGuard
  ) {}

  private decryptStoredSecret(secretEnc: string): string {
    try {
      return decryptSecret(secretEnc, this.encryptionKey);
    } catch {
      throw new AppError(
        'INTERNAL_SERVER_ERROR',
        'Unable to decrypt stored TOTP secret. Verify ENCRYPTION_KEY configuration.'
      );
    }
  }

  private async claimStepOrThrow(adminUserId: string, step: number): Promise<void> {
    const claimed = await this.redis.set(
      `totp:used:${adminUserId}:${step}`,
      '1',
      'EX',
      TOTP_REPLAY_TTL_SECONDS,
      'NX'
    );
    if (claimed !== 'OK') {
      throw new AppError(
        'TOTP_INVALID',
        'This authenticator code was already used. Wait for the next 30-second code.'
      );
    }
  }

  async setupTotp(adminUserId: string, requestId: string): Promise<TotpSetupResponseData> {
    const users = await this.db
      .select({
        id: schema.adminUsers.id,
        email: schema.adminUsers.email,
        totpEnabled: schema.adminUsers.totpEnabled,
      })
      .from(schema.adminUsers)
      .where(eq(schema.adminUsers.id, adminUserId))
      .limit(1);
    const user = users[0];
    if (!user) throw new AppError('UNAUTHORIZED', 'Administrator account not found.');
    if (user.totpEnabled) {
      throw new AppError('CONFLICT', 'Two-factor authentication is already enabled on this account.');
    }

    const secretBase32 = generateTotpSecret(20);
    const secretEnc = encryptSecret(secretBase32, this.encryptionKey);
    const expiresAt = new Date(Date.now() + PENDING_SETUP_TTL_MS);
    const recoveryCodes = generateRecoveryCodes(8);
    const recoveryHashes = recoveryCodes.map((c) => hashRecoveryCode(c, this.encryptionKey));

    await this.db.transaction(async (trx) => {
      await trx
        .update(schema.adminUsers)
        .set({
          totpPendingSecretEnc: secretEnc,
          totpPendingExpiresAt: expiresAt,
          totpRecoveryCodesHash: recoveryHashes,
        })
        .where(eq(schema.adminUsers.id, user.id));

      await trx.insert(schema.auditLogs).values({
        actorType: 'admin',
        actorId: user.id,
        action: 'ADMIN_2FA_SETUP_STARTED',
        targetType: 'admin_user',
        targetId: user.id,
        requestId,
        meta: { expiresAt: expiresAt.toISOString() },
      });
    });

    return {
      otpauthUrl: buildOtpAuthUri({
        issuer: TOTP_ISSUER,
        accountName: user.email,
        secretBase32,
      }),
      manualEntryKey: secretBase32,
      issuer: TOTP_ISSUER,
      accountName: user.email,
      expiresAt: expiresAt.toISOString(),
      recoveryCodes,
    };
  }

  async enableTotp(adminUserId: string, code: string, requestId: string): Promise<{ readonly totpEnabled: true }> {
    await this.lockout?.assertNotLocked('totp', adminUserId);
    const users = await this.db.select().from(schema.adminUsers).where(eq(schema.adminUsers.id, adminUserId)).limit(1);
    const user = users[0];
    if (!user) throw new AppError('UNAUTHORIZED', 'Administrator account not found.');
    if (user.totpEnabled) throw new AppError('CONFLICT', 'Two-factor authentication is already enabled.');
    if (!user.totpPendingSecretEnc || !user.totpPendingExpiresAt || user.totpPendingExpiresAt.getTime() <= Date.now()) {
      throw new AppError('TOTP_INVALID', 'Pending 2FA enrollment expired or was not initiated.');
    }

    const secretBase32 = this.decryptStoredSecret(user.totpPendingSecretEnc);
    const check = verifyTotpCode(secretBase32, code, { window: 1 });
    if (!check.valid || check.matchedStep === null) {
      await this.lockout?.recordFailure('totp', adminUserId, this.db, { actorId: user.id, requestId });
      throw new AppError('TOTP_INVALID', 'Invalid 6-digit authenticator code.');
    }
    await this.claimStepOrThrow(user.id, check.matchedStep);
    await this.lockout?.clearFailures('totp', adminUserId);

    await this.db.transaction(async (trx) => {
      await trx
        .update(schema.adminUsers)
        .set({
          totpEnabled: true,
          totpSecretEnc: user.totpPendingSecretEnc,
          totpPendingSecretEnc: null,
          totpPendingExpiresAt: null,
        })
        .where(eq(schema.adminUsers.id, user.id));

      await trx.insert(schema.auditLogs).values({
        actorType: 'admin',
        actorId: user.id,
        action: 'ADMIN_2FA_ENABLED',
        targetType: 'admin_user',
        targetId: user.id,
        requestId,
        meta: {},
      });
    });

    return { totpEnabled: true };
  }

  async verifyForUser(
    user: { readonly id: string; readonly totpSecretEnc: string | null },
    input: { readonly totpCode?: string; readonly recoveryCode?: string },
    requestId: string
  ): Promise<void> {
    await this.lockout?.assertNotLocked('totp', user.id);
    if (input.totpCode) {
      if (!user.totpSecretEnc) throw new AppError('INTERNAL_SERVER_ERROR', 'Missing TOTP secret for enabled 2FA account.');
      const secretBase32 = this.decryptStoredSecret(user.totpSecretEnc);
      const check = verifyTotpCode(secretBase32, input.totpCode, { window: 1 });
      if (!check.valid || check.matchedStep === null) {
        await this.lockout?.recordFailure('totp', user.id, this.db, { actorId: user.id, requestId });
        throw new AppError('TOTP_INVALID', 'Invalid two-factor authentication code.');
      }
      await this.claimStepOrThrow(user.id, check.matchedStep);
      await this.lockout?.clearFailures('totp', user.id);
      return;
    }

    if (input.recoveryCode) {
      const candidateHash = hashRecoveryCode(input.recoveryCode, this.encryptionKey);
      const legacyHash = hashRecoveryCode(input.recoveryCode);
      const matched = await this.db.transaction(async (trx) => {
        const res = await trx.execute(sql`SELECT totp_recovery_codes_hash FROM admin_users WHERE id = ${user.id}::uuid FOR UPDATE`);
        const row = res.rows[0] as { totp_recovery_codes_hash?: unknown } | undefined;
        const storedHashes = Array.isArray(row?.totp_recovery_codes_hash) ? row.totp_recovery_codes_hash.map(String) : [];
        const matchedIndex = storedHashes.findIndex((h) => constantTimeHexMatch(h, candidateHash) || constantTimeHexMatch(h, legacyHash));
        if (matchedIndex === -1) return false;
        const remaining = storedHashes.filter((_, idx) => idx !== matchedIndex);
        await trx.update(schema.adminUsers).set({ totpRecoveryCodesHash: remaining }).where(eq(schema.adminUsers.id, user.id));
        await trx.insert(schema.auditLogs).values({
          actorType: 'admin',
          actorId: user.id,
          action: 'ADMIN_RECOVERY_CODE_USED',
          targetType: 'admin_user',
          targetId: user.id,
          requestId,
          meta: { remainingRecoveryCodes: remaining.length },
        });
        return true;
      });
      if (!matched) {
        await this.lockout?.recordFailure('totp', user.id, this.db, { actorId: user.id, requestId });
        throw new AppError('TOTP_INVALID', 'Invalid or already used recovery code.');
      }
      await this.lockout?.clearFailures('totp', user.id);
      return;
    }

    throw new AppError('TOTP_REQUIRED', 'Two-factor authentication code required.');
  }

  async disableTotp(
    adminUserId: string,
    input: { readonly currentPassword: string; readonly totpCode?: string; readonly recoveryCode?: string },
    requestId: string
  ): Promise<{ readonly totpEnabled: false }> {
    await this.lockout?.assertNotLocked('password', adminUserId);
    const users = await this.db.select().from(schema.adminUsers).where(eq(schema.adminUsers.id, adminUserId)).limit(1);
    const user = users[0];
    if (!user) throw new AppError('UNAUTHORIZED', 'Administrator account not found.');

    if (!(await verifyPassword(user.passwordHash, input.currentPassword))) {
      await this.lockout?.recordFailure('password', adminUserId, this.db, { actorId: user.id, requestId });
      throw new AppError('UNAUTHORIZED', 'Current password is incorrect.');
    }
    if (!user.totpEnabled) throw new AppError('CONFLICT', 'Two-factor authentication is not currently enabled.');

    await this.verifyForUser(user, input, requestId);

    await this.db.transaction(async (trx) => {
      await trx
        .update(schema.adminUsers)
        .set({
          totpEnabled: false,
          totpSecretEnc: null,
          totpPendingSecretEnc: null,
          totpPendingExpiresAt: null,
          totpRecoveryCodesHash: [],
        })
        .where(eq(schema.adminUsers.id, user.id));

      await trx.insert(schema.auditLogs).values({
        actorType: 'admin',
        actorId: user.id,
        action: 'ADMIN_2FA_DISABLED',
        targetType: 'admin_user',
        targetId: user.id,
        requestId,
        meta: {},
      });
    });

    return { totpEnabled: false };
  }
}
