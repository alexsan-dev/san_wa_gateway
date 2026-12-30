import {
  CreateApiKeyRequestSchema,
  CreateAppRequestSchema,
  PaginationQuerySchema,
  UpdateAppRequestSchema,
  UpsertQuotaRequestSchema,
} from '@san/contracts';
import type { FastifyInstance } from 'fastify';
import type { Redis } from 'ioredis';
import { z } from 'zod';
import { AppsService } from '../../../application/apps/apps.service.js';
import { QuotasService } from '../../../application/apps/quotas.service.js';
import type { AppEnv } from '../../../infrastructure/config/env.js';
import type { DbClient } from '../../../infrastructure/db/client.js';
import { buildRequireAdmin } from '../plugins/auth.js';
import { buildPaginationMeta, parseWithSchema, sendPaginated, sendSuccess } from '../plugins/envelope.js';

const appIdParam = z.object({ id: z.string().uuid() });
const keyParams = z.object({ id: z.string().uuid(), keyId: z.string().uuid() });
const quotaParams = z.object({ id: z.string().uuid(), sessionId: z.string().uuid() });
const quotasQuery = z.object({
  appId: z.string().uuid().optional(),
  sessionId: z.string().uuid().optional(),
});

export function registerAppsRoutes(
  app: FastifyInstance,
  deps: { db: DbClient; env: AppEnv; redis?: Redis }
): void {
  const service = new AppsService(
    deps.db,
    deps.env.ENCRYPTION_KEY,
    deps.redis,
    deps.env.SSRF_ALLOW_PRIVATE_HTTP
  );
  const quotasService = new QuotasService(deps.db);
  const requireAdmin = buildRequireAdmin(deps.db);

  app.get('/api/v1/apps', { preHandler: requireAdmin }, async (req, reply) => {
    const query = parseWithSchema(PaginationQuerySchema, req.query);
    const { items, total } = await service.listApps(query.page, query.perPage);
    return sendPaginated(
      reply,
      req.sanRequestId,
      items,
      buildPaginationMeta(query.page, query.perPage, total),
      200
    );
  });

  app.post('/api/v1/apps', { preHandler: requireAdmin }, async (req, reply) => {
    const body = parseWithSchema(CreateAppRequestSchema, req.body);
    const created = await service.createApp(body, req.adminUser!.adminUserId, req.sanRequestId);
    return sendSuccess(reply, req.sanRequestId, created, 201);
  });

  app.get('/api/v1/apps/:id', { preHandler: requireAdmin }, async (req, reply) => {
    const { id } = parseWithSchema(appIdParam, req.params);
    const found = await service.getAppById(id);
    return sendSuccess(reply, req.sanRequestId, found, 200);
  });

  app.patch('/api/v1/apps/:id', { preHandler: requireAdmin }, async (req, reply) => {
    const { id } = parseWithSchema(appIdParam, req.params);
    const body = parseWithSchema(UpdateAppRequestSchema, req.body);
    const updated = await service.updateApp(id, body, req.adminUser!.adminUserId, req.sanRequestId);
    return sendSuccess(reply, req.sanRequestId, updated, 200);
  });

  app.get('/api/v1/apps/:id/keys', { preHandler: requireAdmin }, async (req, reply) => {
    const { id } = parseWithSchema(appIdParam, req.params);
    const keys = await service.listApiKeys(id);
    return sendSuccess(reply, req.sanRequestId, keys, 200);
  });

  app.post('/api/v1/apps/:id/keys', { preHandler: requireAdmin }, async (req, reply) => {
    const { id } = parseWithSchema(appIdParam, req.params);
    const body = parseWithSchema(CreateApiKeyRequestSchema, req.body ?? {});
    const created = await service.createApiKey(
      id,
      body,
      req.adminUser!.adminUserId,
      req.sanRequestId
    );
    return sendSuccess(reply, req.sanRequestId, created, 201);
  });

  app.delete('/api/v1/apps/:id/keys/:keyId', { preHandler: requireAdmin }, async (req, reply) => {
    const { id, keyId } = parseWithSchema(keyParams, req.params);
    const revoked = await service.revokeApiKey(
      id,
      keyId,
      req.adminUser!.adminUserId,
      req.sanRequestId
    );
    return sendSuccess(reply, req.sanRequestId, revoked, 200);
  });

  app.get('/api/v1/quotas', { preHandler: requireAdmin }, async (req, reply) => {
    const query = parseWithSchema(quotasQuery, req.query);
    const quotas = await quotasService.listQuotas(query);
    return sendSuccess(reply, req.sanRequestId, quotas, 200);
  });

  app.put('/api/v1/apps/:id/quotas/:sessionId', { preHandler: requireAdmin }, async (req, reply) => {
    const { id, sessionId } = parseWithSchema(quotaParams, req.params);
    const body = parseWithSchema(UpsertQuotaRequestSchema, req.body);
    const quota = await quotasService.upsertQuota(
      id,
      sessionId,
      body,
      req.adminUser!.adminUserId,
      req.sanRequestId
    );
    return sendSuccess(reply, req.sanRequestId, quota, 200);
  });
}
