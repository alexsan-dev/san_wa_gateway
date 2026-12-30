import {
  PaginationQuerySchema,
  type OutboxDlqItemDto,
  type OutboxEventStatus,
} from '@san/contracts';
import { and, count, desc, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { schema, type DbClient } from '../../../infrastructure/db/client.js';
import type { QueueManager } from '../../../infrastructure/queue/queues.js';
import { AppError } from '../errors/app-error.js';
import { buildRequireAdmin } from '../plugins/auth.js';
import { buildPaginationMeta, parseWithSchema, sendPaginated, sendSuccess } from '../plugins/envelope.js';

const dlqIdParam = z.object({ id: z.string().uuid() });

function toDlqDto(row: typeof schema.outboxEvents.$inferSelect): OutboxDlqItemDto {
  return {
    id: row.id,
    appId: row.appId ?? null,
    kind: row.kind,
    eventType: row.eventType,
    payload: row.payload,
    status: row.status as OutboxEventStatus,
    attempts: row.attempts,
    nextRetryAt: row.nextRetryAt.toISOString(),
    lastError: row.lastError ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

export function registerWebhooksDlqRoutes(
  app: FastifyInstance,
  deps: { db: DbClient; queueManager: QueueManager }
): void {
  const requireAdmin = buildRequireAdmin(deps.db);

  app.get('/api/v1/webhooks/dlq', { preHandler: requireAdmin }, async (req, reply) => {
    const query = parseWithSchema(PaginationQuerySchema, req.query);
    const offset = (query.page - 1) * query.perPage;
    const whereClause = and(eq(schema.outboxEvents.kind, 'webhook'), eq(schema.outboxEvents.status, 'dlq'));

    const [rows, countRows] = await Promise.all([
      deps.db
        .select()
        .from(schema.outboxEvents)
        .where(whereClause)
        .orderBy(desc(schema.outboxEvents.createdAt))
        .limit(query.perPage)
        .offset(offset),
      deps.db.select({ total: count() }).from(schema.outboxEvents).where(whereClause),
    ]);

    return sendPaginated(
      reply,
      req.sanRequestId,
      rows.map(toDlqDto),
      buildPaginationMeta(query.page, query.perPage, Number(countRows[0]?.total ?? 0)),
      200
    );
  });

  app.post('/api/v1/webhooks/dlq/:id/replay', { preHandler: requireAdmin }, async (req, reply) => {
    const { id } = parseWithSchema(dlqIdParam, req.params);
    const now = new Date();

    const replayed = await deps.db.transaction(async (trx) => {
      const [row] = await trx
        .update(schema.outboxEvents)
        .set({
          status: 'pending',
          attempts: 0,
          nextRetryAt: now,
          lastError: null,
        })
        .where(
          and(
            eq(schema.outboxEvents.id, id),
            eq(schema.outboxEvents.kind, 'webhook'),
            eq(schema.outboxEvents.status, 'dlq')
          )
        )
        .returning();

      if (!row) {
        throw new AppError('RESOURCE_NOT_FOUND', 'DLQ event not found.');
      }

      await trx.insert(schema.auditLogs).values({
        actorType: 'admin',
        actorId: req.adminUser!.adminUserId,
        action: 'WEBHOOK_DLQ_REPLAYED',
        targetType: 'outbox_event',
        targetId: id,
        requestId: req.sanRequestId,
        meta: { eventType: row.eventType },
      });

      return row;
    });

    const staleJob = await deps.queueManager.getWebhookQueue().getJob(`wh-${replayed.id}-a0`);
    if (staleJob) {
      await staleJob.remove().catch(() => {});
    }
    await deps.queueManager.enqueueWebhookDelivery(replayed.id, 0, 0);
    return sendSuccess(
      reply,
      req.sanRequestId,
      { id: replayed.id, status: 'pending' as const, requeuedAt: now.toISOString() },
      200
    );
  });
}
