import type { AdminUserDto, LoginRequest, LoginResponseData } from '@san/contracts';
import argon2 from 'argon2';
import { eq } from 'drizzle-orm';
import { generateTokenHex, sha256Hex } from '../../infrastructure/crypto/secrets.js';
import { schema, type DbClient } from '../../infrastructure/db/client.js';
import { AppError } from '../../interfaces/http/errors/app-error.js';

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export function toAdminUserDto(row: {
  id: string;
  email: string;
  role: string;
  totpEnabled: boolean;
  createdAt: Date;
}): AdminUserDto {
  return {
    id: row.id,
    email: row.email,
    role: row.role,
    totpEnabled: row.totpEnabled,
    createdAt: row.createdAt.toISOString(),
  };
}

export class AuthService {
  constructor(private readonly db: DbClient) {}

  async login(
    input: LoginRequest,
    requestId: string
  ): Promise<{ readonly data: LoginResponseData; readonly rawSessionToken: string; readonly expiresAt: Date }> {
    const email = input.email.trim().toLowerCase();
    const users = await this.db
      .select()
      .from(schema.adminUsers)
      .where(eq(schema.adminUsers.email, email))
      .limit(1);

    const user = users[0];
    if (!user) {
      throw new AppError('UNAUTHORIZED', 'Identifiants administrateur invalides.');
    }

    const valid = await argon2.verify(user.passwordHash, input.password);
    if (!valid) {
      throw new AppError('UNAUTHORIZED', 'Identifiants administrateur invalides.');
    }

    if (user.totpEnabled && !input.totpCode) {
      throw new AppError('UNAUTHORIZED', 'Code TOTP requis.');
    }

    const rawSessionToken = generateTokenHex(32);
    const tokenHash = sha256Hex(rawSessionToken);
    const expiresAt = new Date(Date.now() + SESSION_TTL_MS);

    await this.db.transaction(async (trx) => {
      await trx.insert(schema.adminSessions).values({
        adminUserId: user.id,
        tokenHash,
        expiresAt,
      });

      await trx.insert(schema.auditLogs).values({
        actorType: 'admin',
        actorId: user.id,
        action: 'ADMIN_LOGIN',
        targetType: 'admin_user',
        targetId: user.id,
        requestId,
        meta: { email: user.email },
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
}
