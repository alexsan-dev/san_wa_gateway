import type {
  ApiKeyDto,
  ApiKeyScope,
  AppDto,
  AppStatus,
  CreateApiKeyRequest,
  CreateApiKeyResponseData,
  CreateAppRequest,
  RevokeApiKeyResponseData,
  UpdateAppRequest,
} from '@san/contracts';
import { and, count, desc, eq } from 'drizzle-orm';
import type { Redis } from 'ioredis';
import { apiKeyCacheKey, encryptSecret, generateTokenHex, sha256Hex } from '../../infrastructure/crypto/secrets.js';
import { schema, type DbClient } from '../../infrastructure/db/client.js';
import { assertSafeEgressUrl } from '../../infrastructure/security/ssrf-guard.js';
import { AppError } from '../../interfaces/http/errors/app-error.js';

function toAppDto(row: typeof schema.apps.$inferSelect): AppDto {
  return {
    id: row.id,
    name: row.name,
    status: row.status as AppStatus,
    webhookUrl: row.webhookUrl ?? null,
    hasWebhookSecret: Boolean(row.webhookSecretEnc),
    createdAt: row.createdAt.toISOString(),
  };
}

function toApiKeyDto(row: typeof schema.apiKeys.$inferSelect): ApiKeyDto {
  return {
    id: row.id,
    appId: row.appId,
    keyPrefix: row.keyPrefix,
    scopes: row.scopes as ApiKeyScope[],
    revokedAt: row.revokedAt ? row.revokedAt.toISOString() : null,
    lastUsedAt: row.lastUsedAt ? row.lastUsedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

export class AppsService {
  constructor(
    private readonly db: DbClient,
    private readonly encryptionKey: string,
    private readonly redis?: Redis,
    private readonly allowPrivateHttp = false
  ) {}

  async listApps(page: number, perPage: number): Promise<{ items: AppDto[]; total: number }> {
    const offset = (page - 1) * perPage;
    const [rows, countRows] = await Promise.all([
      this.db
        .select()
        .from(schema.apps)
        .orderBy(desc(schema.apps.createdAt))
        .limit(perPage)
        .offset(offset),
      this.db.select({ total: count() }).from(schema.apps),
    ]);
    return { items: rows.map(toAppDto), total: Number(countRows[0]?.total ?? 0) };
  }

  async createApp(input: CreateAppRequest, actorId: string, requestId: string): Promise<AppDto> {
    if (input.webhookUrl) {
      await assertSafeEgressUrl(input.webhookUrl, { allowPrivateHttp: this.allowPrivateHttp });
    }
    const webhookSecretEnc = input.webhookSecret
      ? encryptSecret(input.webhookSecret, this.encryptionKey)
      : null;

    const created = await this.db.transaction(async (trx) => {
      const [row] = await trx
        .insert(schema.apps)
        .values({
          name: input.name,
          status: 'active',
          webhookUrl: input.webhookUrl ?? null,
          webhookSecretEnc,
        })
        .returning();

      if (!row) {
        throw new AppError('INTERNAL_SERVER_ERROR', 'Failed to create application.');
      }

      await trx.insert(schema.auditLogs).values({
        actorType: 'admin',
        actorId,
        action: 'APP_CREATED',
        targetType: 'app',
        targetId: row.id,
        requestId,
        meta: { name: row.name },
      });
      return row;
    });

    return toAppDto(created);
  }

  async getAppById(appId: string): Promise<AppDto> {
    const rows = await this.db.select().from(schema.apps).where(eq(schema.apps.id, appId)).limit(1);
    const found = rows[0];
    if (!found) throw new AppError('RESOURCE_NOT_FOUND', 'Application not found.');
    return toAppDto(found);
  }

  async updateApp(
    appId: string,
    input: UpdateAppRequest,
    actorId: string,
    requestId: string
  ): Promise<AppDto> {
    const patch: Partial<typeof schema.apps.$inferInsert> = {};
    if (input.name !== undefined) patch.name = input.name;
    if (input.status !== undefined) patch.status = input.status;
    if (input.webhookUrl !== undefined) {
      if (input.webhookUrl) {
        await assertSafeEgressUrl(input.webhookUrl, { allowPrivateHttp: this.allowPrivateHttp });
      }
      patch.webhookUrl = input.webhookUrl;
    }
    if (input.webhookSecret !== undefined) {
      patch.webhookSecretEnc = encryptSecret(input.webhookSecret, this.encryptionKey);
    }

    const updated = await this.db.transaction(async (trx) => {
      const [row] = await trx
        .update(schema.apps)
        .set(patch)
        .where(eq(schema.apps.id, appId))
        .returning();
      if (!row) throw new AppError('RESOURCE_NOT_FOUND', 'Application not found.');

      await trx.insert(schema.auditLogs).values({
        actorType: 'admin',
        actorId,
        action: 'APP_UPDATED',
        targetType: 'app',
        targetId: row.id,
        requestId,
        meta: { fields: Object.keys(patch) },
      });
      return row;
    });

    if (input.status !== undefined && this.redis) {
      const appKeys = await this.db
        .select({ keyHash: schema.apiKeys.keyHash })
        .from(schema.apiKeys)
        .where(eq(schema.apiKeys.appId, appId));
      if (appKeys.length > 0) {
        await this.redis.del(...appKeys.map((k) => apiKeyCacheKey(k.keyHash)));
      }
    }

    return toAppDto(updated);
  }

  async listApiKeys(appId: string): Promise<ApiKeyDto[]> {
    await this.getAppById(appId);
    const rows = await this.db
      .select()
      .from(schema.apiKeys)
      .where(eq(schema.apiKeys.appId, appId))
      .orderBy(desc(schema.apiKeys.createdAt));
    return rows.map(toApiKeyDto);
  }

  async createApiKey(
    appId: string,
    input: CreateApiKeyRequest,
    actorId: string,
    requestId: string
  ): Promise<CreateApiKeyResponseData> {
    await this.getAppById(appId);
    const plainKey = `san_live_${generateTokenHex(24)}`;
    const keyPrefix = plainKey.slice(0, 16);
    const keyHash = sha256Hex(plainKey);

    const inserted = await this.db.transaction(async (trx) => {
      const [row] = await trx
        .insert(schema.apiKeys)
        .values({
          appId,
          keyPrefix,
          keyHash,
          scopes: input.scopes,
        })
        .returning();
      if (!row) throw new AppError('INTERNAL_SERVER_ERROR', 'Failed to create API key.');

      await trx.insert(schema.auditLogs).values({
        actorType: 'admin',
        actorId,
        action: 'API_KEY_CREATED',
        targetType: 'api_key',
        targetId: row.id,
        requestId,
        meta: { appId, keyPrefix, scopes: input.scopes },
      });
      return row;
    });

    return { apiKey: toApiKeyDto(inserted), plainKey };
  }

  async revokeApiKey(
    appId: string,
    keyId: string,
    actorId: string,
    requestId: string
  ): Promise<RevokeApiKeyResponseData> {
    const now = new Date();
    const revoked = await this.db.transaction(async (trx) => {
      const [row] = await trx
        .update(schema.apiKeys)
        .set({ revokedAt: now })
        .where(and(eq(schema.apiKeys.id, keyId), eq(schema.apiKeys.appId, appId)))
        .returning();
      if (!row) throw new AppError('RESOURCE_NOT_FOUND', 'API key not found for this application.');

      await trx.insert(schema.auditLogs).values({
        actorType: 'admin',
        actorId,
        action: 'API_KEY_REVOKED',
        targetType: 'api_key',
        targetId: keyId,
        requestId,
        meta: { appId },
      });
      return row;
    });

    if (this.redis) {
      await this.redis.del(apiKeyCacheKey(revoked.keyHash));
    }

    return {
      id: revoked.id,
      revokedAt: (revoked.revokedAt ?? now).toISOString(),
    };
  }
}
