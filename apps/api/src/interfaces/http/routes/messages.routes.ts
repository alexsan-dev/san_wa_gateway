import { SendMessageRequestSchema } from '@san/contracts';
import type { FastifyInstance } from 'fastify';
import type { Redis } from 'ioredis';
import { z } from 'zod';
import { SendMessageService } from '../../../application/messaging/send-message.service.js';
import type { AppEnv } from '../../../infrastructure/config/env.js';
import type { DbClient } from '../../../infrastructure/db/client.js';
import type { QueueManager } from '../../../infrastructure/queue/queues.js';
import { buildRequireApiKey } from '../plugins/auth.js';
import { parseWithSchema, sendSuccess } from '../plugins/envelope.js';
import { createIdempotencyHooks } from '../plugins/idempotency.js';

const idParam = z.object({ id: z.string().uuid() });

export function registerMessagesRoutes(
  app: FastifyInstance,
  deps: { db: DbClient; redis: Redis; env?: Pick<AppEnv, 'SSRF_ALLOW_PRIVATE_HTTP'>; queueManager: QueueManager }
): void {
  const service = new SendMessageService(
    deps.db,
    deps.redis,
    deps.queueManager,
    deps.env?.SSRF_ALLOW_PRIVATE_HTTP ?? false
  );
  const requireWriteKey = buildRequireApiKey(deps.db, 'messages:write', deps.redis);
  const requireReadKey = buildRequireApiKey(deps.db, 'messages:read', deps.redis);
  const idem = createIdempotencyHooks(deps.redis);

  app.post(
    '/api/v1/messages',
    {
      preHandler: [requireWriteKey, idem.preHandler],
      onSend: idem.onSend,
    },
    async (req, reply) => {
      if (req.idempotencyHit) return;
      const body = parseWithSchema(SendMessageRequestSchema, req.body);
      const rawIdem = req.headers['idempotency-key'];
      const idempotencyKey = Array.isArray(rawIdem) ? (rawIdem[0] ?? '') : (rawIdem ?? '');
      const result = await service.enqueueMessage({
        appId: req.apiApp!.appId,
        request: body,
        idempotencyKey,
        requestId: req.sanRequestId,
      });
      return sendSuccess(reply, req.sanRequestId, result, 202);
    }
  );

  app.get('/api/v1/messages/:id', { preHandler: requireReadKey }, async (req, reply) => {
    const { id } = parseWithSchema(idParam, req.params);
    const dto = await service.getMessageForApp(id, req.apiApp!.appId);
    return sendSuccess(reply, req.sanRequestId, dto, 200);
  });
}
