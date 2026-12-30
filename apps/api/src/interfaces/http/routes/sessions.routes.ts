import { CreateSessionRequestSchema, PaginationQuerySchema, UpdateSessionRequestSchema } from '@san/contracts';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { SessionsService } from '../../../application/sessions/sessions.service.js';
import type { WhatsAppProviderPort } from '../../../domain/ports/whatsapp-provider.port.js';
import type { AppEnv } from '../../../infrastructure/config/env.js';
import type { DbClient } from '../../../infrastructure/db/client.js';
import type { QueueManager } from '../../../infrastructure/queue/queues.js';
import { buildRequireAdmin } from '../plugins/auth.js';
import { buildPaginationMeta, parseWithSchema, sendPaginated, sendSuccess } from '../plugins/envelope.js';

const sessionIdParam = z.object({ id: z.string().uuid() });

export function registerSessionsRoutes(
  app: FastifyInstance,
  deps: { db: DbClient; env: AppEnv; waProvider: WhatsAppProviderPort; queueManager: QueueManager }
): void {
  const service = new SessionsService(
    deps.db,
    deps.env.ENCRYPTION_KEY,
    deps.waProvider,
    deps.queueManager,
    {
      allowPrivateHttp: deps.env.SSRF_ALLOW_PRIVATE_HTTP,
      defaultProviderSessionName: deps.env.WA_DEFAULT_PROVIDER_SESSION,
    }
  );
  const requireAdmin = buildRequireAdmin(deps.db);

  app.get('/api/v1/sessions', { preHandler: requireAdmin }, async (req, reply) => {
    const query = parseWithSchema(PaginationQuerySchema, req.query);
    const { items, total } = await service.listSessions(query.page, query.perPage);
    return sendPaginated(
      reply,
      req.sanRequestId,
      items,
      buildPaginationMeta(query.page, query.perPage, total),
      200
    );
  });

  app.post('/api/v1/sessions', { preHandler: requireAdmin }, async (req, reply) => {
    const body = parseWithSchema(CreateSessionRequestSchema, req.body);
    const created = await service.createSession(body, req.adminUser!.adminUserId, req.sanRequestId);
    return sendSuccess(reply, req.sanRequestId, created, 201);
  });

  app.get('/api/v1/sessions/:id', { preHandler: requireAdmin }, async (req, reply) => {
    const { id } = parseWithSchema(sessionIdParam, req.params);
    const found = await service.getSessionById(id);
    return sendSuccess(reply, req.sanRequestId, found, 200);
  });

  app.patch('/api/v1/sessions/:id', { preHandler: requireAdmin }, async (req, reply) => {
    const { id } = parseWithSchema(sessionIdParam, req.params);
    const body = parseWithSchema(UpdateSessionRequestSchema, req.body);
    const updated = await service.updateSession(id, body, req.adminUser!.adminUserId, req.sanRequestId);
    return sendSuccess(reply, req.sanRequestId, updated, 200);
  });
}
