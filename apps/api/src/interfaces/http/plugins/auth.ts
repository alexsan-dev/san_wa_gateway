import type { ApiKeyScope } from '@san/contracts';
import { and, eq, gt, isNull } from 'drizzle-orm';
import type { FastifyRequest } from 'fastify';
import type { Redis } from 'ioredis';
import { apiKeyCacheKey, sha256Hex } from '../../../infrastructure/crypto/secrets.js';
import { schema, type DbClient } from '../../../infrastructure/db/client.js';
import { AppError } from '../errors/app-error.js';

export const ADMIN_SESSION_COOKIE = 'san_admin_session';
export const PAIRING_SESSION_COOKIE = 'san_pair_session';
const LAST_USED_TOUCH_INTERVAL_MS = 60_000;
const API_KEY_CACHE_TTL_SECONDS = 30;
const MAX_API_KEY_TOUCH_ENTRIES = 5000;
const ALLOWED_ADMIN_ROLES = new Set(['admin', 'superadmin']);
const apiKeyTouchAt = new Map<string, number>();

interface CachedApiKeyRecord {
  readonly keyId: string;
  readonly appId: string;
  readonly appName: string;
  readonly appStatus: string;
  readonly scopes: string[];
}

export function buildRequireAdmin(db: DbClient) {
  return async function requireAdmin(req: FastifyRequest): Promise<void> {
    const rawCookie = req.cookies?.[ADMIN_SESSION_COOKIE];
    if (!rawCookie || rawCookie.length < 32) {
      throw new AppError('UNAUTHORIZED', 'Administrator session required.');
    }

    const tokenHash = sha256Hex(rawCookie);
    const now = new Date();

    const rows = await db
      .select({
        sessionId: schema.adminSessions.id,
        lastSeenAt: schema.adminSessions.lastSeenAt,
        adminUserId: schema.adminUsers.id,
        email: schema.adminUsers.email,
        role: schema.adminUsers.role,
        totpEnabled: schema.adminUsers.totpEnabled,
        passwordChangedAt: schema.adminUsers.passwordChangedAt,
        createdAt: schema.adminUsers.createdAt,
      })
      .from(schema.adminSessions)
      .innerJoin(schema.adminUsers, eq(schema.adminSessions.adminUserId, schema.adminUsers.id))
      .where(
        and(
          eq(schema.adminSessions.tokenHash, tokenHash),
          isNull(schema.adminSessions.revokedAt),
          gt(schema.adminSessions.expiresAt, now)
        )
      )
      .limit(1);

    const found = rows[0];
    if (!found) {
      throw new AppError('UNAUTHORIZED', 'Administrator session expired or revoked.');
    }
    if (!ALLOWED_ADMIN_ROLES.has(found.role)) {
      throw new AppError('FORBIDDEN', 'Insufficient administrator role.');
    }

    if (!found.lastSeenAt || now.getTime() - found.lastSeenAt.getTime() >= LAST_USED_TOUCH_INTERVAL_MS) {
      void db
        .update(schema.adminSessions)
        .set({ lastSeenAt: now })
        .where(eq(schema.adminSessions.id, found.sessionId))
        .catch(() => {});
    }

    req.adminUser = {
      sessionId: found.sessionId,
      adminUserId: found.adminUserId,
      email: found.email,
      role: found.role,
      totpEnabled: found.totpEnabled,
      passwordChangedAt: found.passwordChangedAt ?? null,
      createdAt: found.createdAt,
    };
  };
}

export function buildRequireApiKey(db: DbClient, requiredScope?: ApiKeyScope, redis?: Redis) {
  return async function requireApiKey(req: FastifyRequest): Promise<void> {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new AppError('UNAUTHORIZED', 'Authorization Bearer header required.');
    }

    const rawKey = authHeader.slice('Bearer '.length).trim();
    if (rawKey.length < 24) {
      throw new AppError('UNAUTHORIZED', 'Invalid API key format.');
    }

    const keyHash = sha256Hex(rawKey);
    const cacheKey = apiKeyCacheKey(keyHash);
    let match: CachedApiKeyRecord | undefined;

    if (redis) {
      const cachedRaw = await redis.get(cacheKey);
      if (cachedRaw) {
        match = JSON.parse(cachedRaw) as CachedApiKeyRecord;
      }
    }

    if (!match) {
      const rows = await db
        .select({
          keyId: schema.apiKeys.id,
          appId: schema.apps.id,
          appName: schema.apps.name,
          appStatus: schema.apps.status,
          scopes: schema.apiKeys.scopes,
        })
        .from(schema.apiKeys)
        .innerJoin(schema.apps, eq(schema.apiKeys.appId, schema.apps.id))
        .where(and(eq(schema.apiKeys.keyHash, keyHash), isNull(schema.apiKeys.revokedAt)))
        .limit(1);

      match = rows[0];
      if (!match) {
        throw new AppError('UNAUTHORIZED', 'API key not found or revoked.');
      }
      if (redis && match.appStatus === 'active') {
        await redis.set(cacheKey, JSON.stringify(match), 'EX', API_KEY_CACHE_TTL_SECONDS);
      }
    }

    if (match.appStatus !== 'active') {
      throw new AppError('FORBIDDEN', 'Application is suspended.');
    }

    const scopes = match.scopes as ApiKeyScope[];
    if (requiredScope && !scopes.includes(requiredScope)) {
      throw new AppError('FORBIDDEN', `Missing required scope: ${requiredScope}`);
    }

    const nowMs = Date.now();
    const prevTouch = apiKeyTouchAt.get(match.keyId) ?? 0;
    if (nowMs - prevTouch >= LAST_USED_TOUCH_INTERVAL_MS) {
      if (apiKeyTouchAt.size >= MAX_API_KEY_TOUCH_ENTRIES) {
        const cutoff = nowMs - LAST_USED_TOUCH_INTERVAL_MS;
        for (const [k, ts] of apiKeyTouchAt) {
          if (ts < cutoff) apiKeyTouchAt.delete(k);
        }
        if (apiKeyTouchAt.size >= MAX_API_KEY_TOUCH_ENTRIES) {
          apiKeyTouchAt.clear();
        }
      }
      apiKeyTouchAt.set(match.keyId, nowMs);
      void db
        .update(schema.apiKeys)
        .set({ lastUsedAt: new Date(nowMs) })
        .where(eq(schema.apiKeys.id, match.keyId))
        .catch(() => {});
    }

    req.apiApp = {
      appId: match.appId,
      keyId: match.keyId,
      appName: match.appName,
      scopes,
    };
  };
}

export function buildRequirePairingSession(redis: Redis) {
  return async function requirePairingSession(req: FastifyRequest): Promise<void> {
    const rawCookie = req.cookies?.[PAIRING_SESSION_COOKIE];
    if (!rawCookie || rawCookie.length < 32) {
      throw new AppError('UNAUTHORIZED', 'QR pairing session missing.');
    }

    const sessionHash = sha256Hex(rawCookie);
    const serialized = await redis.get(`pair:sess:${sessionHash}`);
    if (!serialized) {
      throw new AppError('PAIRING_TOKEN_EXPIRED', 'QR pairing session expired or closed.');
    }

    const parsed = JSON.parse(serialized) as {
      tokenId: string;
      sessionId: string;
      viewerId: string;
      expiresAt: string;
    };

    const lockOwner = await redis.get(`pair:lock:${parsed.tokenId}`);
    if (!lockOwner || lockOwner !== parsed.viewerId) {
      throw new AppError('PAIRING_ALREADY_CLAIMED', 'Single-viewer lock lost or claimed elsewhere.');
    }

    req.pairingSession = parsed;
  };
}
