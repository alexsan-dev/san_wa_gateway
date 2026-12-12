import type {
  AdminSessionDto,
  AdminUserDto,
  ChangePasswordRequest,
  ChangePasswordResponseData,
  LoginRequest,
  LoginResponseData,
  RevokeAdminSessionResponseData,
} from '@san/contracts';
import argon2 from 'argon2';
import { and, desc, eq, gt, isNull, ne } from 'drizzle-orm';
import type { Redis } from 'ioredis';
import type { AppEnv } from '../../infrastructure/config/env.js';
import { generateTokenHex, sha256Hex } from '../../infrastructure/crypto/secrets.js';
import { schema, type DbClient } from '../../infrastructure/db/client.js';
import { AppError } from '../../interfaces/http/errors/app-error.js';
import { TotpService } from './totp.service.js';

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const DUMMY_PASSWORD_HASH_PROMISE = argon2.hash('san_wa_timing_guard_dummy_value', {
  type: argon2.argon2id,
});

export function toAdminUserDto(row: {
  id: string;
  email: string;
  role: string;
  totpEnabled: boolean;
  passwordChangedAt: Date | null;
  createdAt: Date;
}): AdminUserDto {
  return {
    id: row.id,
    email: row.email,
    role: row.role,
    totpEnabled: row.totpEnabled,
    passwordChangedAt: row.passwordChangedAt ? row.passwordChangedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

export class AuthService {
  readonly totp: TotpService;

  constructor(
    private readonly db: DbClient,
    redis: Redis,
    env: Pick<AppEnv, 'ENCRYPTION_KEY'>
  ) {
    this.totp = new TotpService(db, redis, env.ENCRYPTION_KEY);
  }

  async login(
    input: LoginRequest,
    meta: { readonly requestId: string; readonly ipAddress?: string | null; readonly userAgent?: string | null }
  ): Promise<{ readonly data: LoginResponseData; readonly rawSessionToken: string; readonly expiresAt: Date }> {
    const email = input.email.trim().toLowerCase();
    const users = await this.db
      .select()
      .from(schema.adminUsers)
      .where(eq(schema.adminUsers.email, email))
      .limit(1);

    const user = users[0];
    if (!user) {
      const dummyHash = await DUMMY_PASSWORD_HASH_PROMISE;
      await argon2.verify(dummyHash, input.password).catch(() => false);
      throw new AppError('UNAUTHORIZED', 'Invalid administrator credentials.');
    }

    const valid = await argon2.verify(user.passwordHash, input.password);
    if (!valid) {
      throw new AppError('UNAUTHORIZED', 'Invalid administrator credentials.');
    }

    // Only request 2FA after primary credentials succeed to prevent account/2FA enumeration.
    if (user.totpEnabled) {
      if (!input.totpCode && !input.recoveryCode) {
        throw new AppError('TOTP_REQUIRED', 'Two-factor authentication code required.');
      }
      await this.totp.verifyForUser(user, input, meta.requestId);
    }

    const now = new Date();
    const rawSessionToken = generateTokenHex(32);
    const tokenHash = sha256Hex(rawSessionToken);
    const expiresAt = new Date(now.getTime() + SESSION_TTL_MS);
    const userAgent = meta.userAgent ? meta.userAgent.slice(0, 512) : null;
    const ipAddress = meta.ipAddress ? meta.ipAddress.slice(0, 128) : null;

    await this.db.transaction(async (trx) => {
      await trx.insert(schema.adminSessions).values({
        adminUserId: user.id,
        tokenHash,
        ipAddress,
        userAgent,
        lastSeenAt: now,
        expiresAt,
      });

      await trx.insert(schema.auditLogs).values({
        actorType: 'admin',
        actorId: user.id,
        action: 'ADMIN_LOGIN',
        targetType: 'admin_user',
        targetId: user.id,
        requestId: meta.requestId,
        meta: { email: user.email, ipAddress },
      });
    });

    return {
      data: {
        user: toAdminUserDto(user),
        expiresAt: expiresAt.toISOString(),
      },
      rawSessionToken,
      expiresAt,
    };
  }

  async logout(sessionId: string, adminUserId: string, requestId: string): Promise<void> {
    await this.db.transaction(async (trx) => {
      await trx
        .update(schema.adminSessions)
        .set({ revokedAt: new Date() })
        .where(eq(schema.adminSessions.id, sessionId));

      await trx.insert(schema.auditLogs).values({
        actorType: 'admin',
        actorId: adminUserId,
        action: 'ADMIN_LOGOUT',
        targetType: 'admin_session',
        targetId: sessionId,
        requestId,
        meta: {},
      });
    });
  }

  async changePassword(
    adminUserId: string,
    currentSessionId: string,
    input: ChangePasswordRequest,
    requestId: string
  ): Promise<ChangePasswordResponseData> {
    const users = await this.db
      .select()
      .from(schema.adminUsers)
      .where(eq(schema.adminUsers.id, adminUserId))
      .limit(1);
    const user = users[0];
    if (!user) {
      throw new AppError('UNAUTHORIZED', 'Administrator account not found.');
    }

    const valid = await argon2.verify(user.passwordHash, input.currentPassword);
    if (!valid) {
      throw new AppError('UNAUTHORIZED', 'Current password is incorrect.');
    }

    const now = new Date();
    const newHash = await argon2.hash(input.newPassword, { type: argon2.argon2id });

    const revokedSessionsCount = await this.db.transaction(async (trx) => {
      await trx
        .update(schema.adminUsers)
        .set({ passwordHash: newHash, passwordChangedAt: now })
        .where(eq(schema.adminUsers.id, user.id));

      let revoked = 0;
      if (input.revokeOtherSessions) {
        const rows = await trx
          .update(schema.adminSessions)
          .set({ revokedAt: now })
          .where(
            and(
              eq(schema.adminSessions.adminUserId, user.id),
              ne(schema.adminSessions.id, currentSessionId),
              isNull(schema.adminSessions.revokedAt)
            )
          )
          .returning({ id: schema.adminSessions.id });
        revoked = rows.length;
      }

      await trx.insert(schema.auditLogs).values({
        actorType: 'admin',
        actorId: user.id,
        action: 'ADMIN_PASSWORD_CHANGED',
        targetType: 'admin_user',
        targetId: user.id,
        requestId,
        meta: { revokedOtherSessions: input.revokeOtherSessions, revokedSessionsCount: revoked },
      });

      return revoked;
    });

    return {
      passwordChanged: true,
      passwordChangedAt: now.toISOString(),
      revokedSessionsCount,
    };
  }

  async listSessions(adminUserId: string, currentSessionId: string): Promise<AdminSessionDto[]> {
    const now = new Date();
    const rows = await this.db
      .select()
      .from(schema.adminSessions)
      .where(
        and(
          eq(schema.adminSessions.adminUserId, adminUserId),
          isNull(schema.adminSessions.revokedAt),
          gt(schema.adminSessions.expiresAt, now)
        )
      )
      .orderBy(desc(schema.adminSessions.createdAt));

    return rows.map((row) => ({
      id: row.id,
      current: row.id === currentSessionId,
      ipAddress: row.ipAddress ?? null,
      userAgent: row.userAgent ?? null,
      createdAt: row.createdAt.toISOString(),
      lastSeenAt: row.lastSeenAt ? row.lastSeenAt.toISOString() : null,
      expiresAt: row.expiresAt.toISOString(),
    }));
  }

  async revokeSession(
    adminUserId: string,
    currentSessionId: string,
    targetSessionId: string,
    requestId: string
  ): Promise<RevokeAdminSessionResponseData> {
    if (targetSessionId === currentSessionId) {
      throw new AppError('CONFLICT', 'Cannot revoke the active session. Use logout instead.');
    }

    const now = new Date();
    const revoked = await this.db.transaction(async (trx) => {
      const [row] = await trx
        .update(schema.adminSessions)
        .set({ revokedAt: now })
        .where(
          and(
            eq(schema.adminSessions.id, targetSessionId),
            eq(schema.adminSessions.adminUserId, adminUserId),
            isNull(schema.adminSessions.revokedAt)
          )
        )
        .returning({ id: schema.adminSessions.id });

      if (!row) {
        throw new AppError('RESOURCE_NOT_FOUND', 'Administrator session not found or already revoked.');
      }

      await trx.insert(schema.auditLogs).values({
        actorType: 'admin',
        actorId: adminUserId,
        action: 'ADMIN_SESSION_REVOKED',
        targetType: 'admin_session',
        targetId: row.id,
        requestId,
        meta: {},
      });
      return row;
    });

    return { id: revoked.id, revoked: true };
  }
}
