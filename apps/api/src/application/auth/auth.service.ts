import type {
  AdminSessionDto,
  AdminUserDto,
  ChangePasswordRequest,
  ChangePasswordResponseData,
  LoginRequest,
  LoginResponseData,
  RevokeAdminSessionResponseData,
} from '@san/contracts';
import { and, desc, eq, gt, isNull, ne } from 'drizzle-orm';
import type { Redis } from 'ioredis';
import type { AppEnv } from '../../infrastructure/config/env.js';
import { hashPassword, verifyPassword } from '../../infrastructure/crypto/password.js';
import { generateTokenHex, sha256Hex } from '../../infrastructure/crypto/secrets.js';
import { schema, type DbClient } from '../../infrastructure/db/client.js';
import { AppError } from '../../interfaces/http/errors/app-error.js';
import { AuthLockoutGuard } from './auth-lockout.js';
import { TotpService } from './totp.service.js';

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const DUMMY_PASSWORD_HASH_PROMISE = hashPassword('san_wa_timing_guard_dummy_value');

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
  private readonly lockout: AuthLockoutGuard;

  constructor(
    private readonly db: DbClient,
    redis: Redis,
    env: Pick<AppEnv, 'ENCRYPTION_KEY'> &
      Partial<Pick<AppEnv, 'AUTH_LOCKOUT_MAX_ATTEMPTS' | 'AUTH_LOCKOUT_WINDOW_SECONDS'>>
  ) {
    this.lockout = new AuthLockoutGuard(redis, {
      maxAttempts: env.AUTH_LOCKOUT_MAX_ATTEMPTS ?? 5,
      windowSeconds: env.AUTH_LOCKOUT_WINDOW_SECONDS ?? 900,
    });
    this.totp = new TotpService(db, redis, env.ENCRYPTION_KEY, this.lockout);
  }

  async login(
    input: LoginRequest,
    meta: { readonly requestId: string; readonly ipAddress?: string | null; readonly userAgent?: string | null }
  ): Promise<{ readonly data: LoginResponseData; readonly rawSessionToken: string; readonly expiresAt: Date }> {
    const email = input.email.trim().toLowerCase();
    await this.lockout.assertNotLocked('login', email);
    const users = await this.db
      .select()
      .from(schema.adminUsers)
      .where(eq(schema.adminUsers.email, email))
      .limit(1);

    const user = users[0];
    if (!user) {
      await verifyPassword(await DUMMY_PASSWORD_HASH_PROMISE, input.password);
      await this.lockout.recordFailure('login', email, this.db, { actorId: email, requestId: meta.requestId, ipAddress: meta.ipAddress });
      throw new AppError('UNAUTHORIZED', 'Invalid administrator credentials.');
    }

    const valid = await verifyPassword(user.passwordHash, input.password);
    if (!valid) {
      await this.lockout.recordFailure('login', email, this.db, { actorId: user.id, requestId: meta.requestId, ipAddress: meta.ipAddress });
      throw new AppError('UNAUTHORIZED', 'Invalid administrator credentials.');
    }

    if (user.totpEnabled) {
      if (!input.totpCode && !input.recoveryCode) {
        throw new AppError('TOTP_REQUIRED', 'Two-factor authentication code required.');
      }
      await this.totp.verifyForUser(user, input, meta.requestId);
    }
    await this.lockout.clearFailures('login', email);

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
  ): Promise<{ readonly data: ChangePasswordResponseData; readonly rawSessionToken: string; readonly expiresAt: Date }> {
    await this.lockout.assertNotLocked('password', adminUserId);
    const users = await this.db.select().from(schema.adminUsers).where(eq(schema.adminUsers.id, adminUserId)).limit(1);
    const user = users[0];
    if (!user) throw new AppError('UNAUTHORIZED', 'Administrator account not found.');

    if (!(await verifyPassword(user.passwordHash, input.currentPassword))) {
      await this.lockout.recordFailure('password', adminUserId, this.db, { actorId: user.id, requestId });
      throw new AppError('UNAUTHORIZED', 'Current password is incorrect.');
    }
    await this.lockout.clearFailures('password', adminUserId);

    const now = new Date();
    const newHash = await hashPassword(input.newPassword);
    const newRawSessionToken = generateTokenHex(32);
    const expiresAt = new Date(now.getTime() + SESSION_TTL_MS);

    const revokedSessionsCount = await this.db.transaction(async (trx) => {
      await trx.update(schema.adminUsers).set({ passwordHash: newHash, passwordChangedAt: now }).where(eq(schema.adminUsers.id, user.id));
      await trx.update(schema.adminSessions).set({ tokenHash: sha256Hex(newRawSessionToken), expiresAt, lastSeenAt: now }).where(eq(schema.adminSessions.id, currentSessionId));

      let revoked = 0;
      if (input.revokeOtherSessions) {
        const rows = await trx
          .update(schema.adminSessions)
          .set({ revokedAt: now })
          .where(and(eq(schema.adminSessions.adminUserId, user.id), ne(schema.adminSessions.id, currentSessionId), isNull(schema.adminSessions.revokedAt)))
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
        meta: { revokedOtherSessions: input.revokeOtherSessions, revokedSessionsCount: revoked, sessionRotated: true },
      });
      return revoked;
    });

    return {
      data: { passwordChanged: true, passwordChangedAt: now.toISOString(), revokedSessionsCount },
      rawSessionToken: newRawSessionToken,
      expiresAt,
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
