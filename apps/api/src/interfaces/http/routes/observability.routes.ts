import {
  PaginationQuerySchema,
  type AuditLogDto,
  type MetricsSummaryDto,
} from '@san/contracts';
import { and, count, desc, eq, gte } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import type { Redis } from 'ioredis';
import { toMessageDto } from '../../../application/messaging/send-message.service.js';
import type { AppEnv } from '../../../infrastructure/config/env.js';
import { schema, type DbClient } from '../../../infrastructure/db/client.js';
import { LIVE_EVENTS_CHANNEL } from '../../../infrastructure/redis/client.js';
import { buildRequireAdmin } from '../plugins/auth.js';
import { buildSseCorsHeaders } from '../plugins/cors-sse.js';
import { buildPaginationMeta, parseWithSchema, sendPaginated, sendSuccess } from '../plugins/envelope.js';

function toAuditLogDto(row: typeof schema.auditLogs.$inferSelect): AuditLogDto {
  return {
    id: row.id,
    actorType: row.actorType,
    actorId: row.actorId,
    action: row.action,
    targetType: row.targetType,
    targetId: row.targetId,
    requestId: row.requestId,
    meta: row.meta,
    createdAt: row.createdAt.toISOString(),
  };
}

export function registerObservabilityRoutes(
  app: FastifyInstance,
  deps: { db: DbClient; redis: Redis; env: Pick<AppEnv, 'DASHBOARD_URL' | 'NODE_ENV'> }
): void {
  const requireAdmin = buildRequireAdmin(deps.db);

  app.get('/api/v1/logs/messages', { preHandler: requireAdmin }, async (req, reply) => {
    const query = parseWithSchema(PaginationQuerySchema, req.query);
    const offset = (query.page - 1) * query.perPage;
    const filters = [];
    if (query.sessionId) filters.push(eq(schema.messages.sessionId, query.sessionId));
    if (query.appId) filters.push(eq(schema.messages.appId, query.appId));
    if (query.direction) filters.push(eq(schema.messages.direction, query.direction));
    if (query.status) filters.push(eq(schema.messages.status, query.status));
    const whereClause = filters.length > 0 ? and(...filters) : undefined;

    const [rows, countRows] = await Promise.all([
      whereClause
        ? deps.db
            .select()
            .from(schema.messages)
            .where(whereClause)
            .orderBy(desc(schema.messages.createdAt))
            .limit(query.perPage)
            .offset(offset)
        : deps.db
            .select()
            .from(schema.messages)
            .orderBy(desc(schema.messages.createdAt))
            .limit(query.perPage)
            .offset(offset),
      whereClause
        ? deps.db.select({ total: count() }).from(schema.messages).where(whereClause)
        : deps.db.select({ total: count() }).from(schema.messages),
    ]);

    return sendPaginated(
      reply,
      req.sanRequestId,
      rows.map(toMessageDto),
      buildPaginationMeta(query.page, query.perPage, Number(countRows[0]?.total ?? 0)),
      200
    );
  });

  app.get('/api/v1/logs/audit', { preHandler: requireAdmin }, async (req, reply) => {
    const query = parseWithSchema(PaginationQuerySchema, req.query);
    const offset = (query.page - 1) * query.perPage;
    const [rows, countRows] = await Promise.all([
      deps.db
        .select()
        .from(schema.auditLogs)
        .orderBy(desc(schema.auditLogs.createdAt))
        .limit(query.perPage)
        .offset(offset),
      deps.db.select({ total: count() }).from(schema.auditLogs),
    ]);

    return sendPaginated(
      reply,
      req.sanRequestId,
      rows.map(toAuditLogDto),
      buildPaginationMeta(query.page, query.perPage, Number(countRows[0]?.total ?? 0)),
      200
    );
  });

  app.get('/api/v1/metrics/summary', { preHandler: requireAdmin }, async (req, reply) => {
    const since = new Date(Date.now() - 86_400_000);
    const [sessions, groupedMessages, dlqRows] = await Promise.all([
      deps.db.select().from(schema.waSessions),
      deps.db
        .select({
          sessionId: schema.messages.sessionId,
          direction: schema.messages.direction,
          status: schema.messages.status,
          total: count(),
        })
        .from(schema.messages)
        .where(gte(schema.messages.createdAt, since))
        .groupBy(schema.messages.sessionId, schema.messages.direction, schema.messages.status),
      deps.db
        .select({ total: count() })
        .from(schema.outboxEvents)
        .where(and(eq(schema.outboxEvents.kind, 'webhook'), eq(schema.outboxEvents.status, 'dlq'))),
    ]);

    const statsMap = new Map<string, { out: number; in: number; fail: number }>();
    let messagesOutbound24h = 0;
    let messagesInbound24h = 0;
    let messagesFailed24h = 0;

    for (const row of groupedMessages) {
      const n = Number(row.total ?? 0);
      const entry = statsMap.get(row.sessionId) ?? { out: 0, in: 0, fail: 0 };
      if (row.direction === 'outbound') {
        messagesOutbound24h += n;
        entry.out += n;
        if (row.status === 'failed') {
          messagesFailed24h += n;
          entry.fail += n;
        }
      } else {
        messagesInbound24h += n;
        entry.in += n;
      }
      statsMap.set(row.sessionId, entry);
    }

    const summary: MetricsSummaryDto = {
      window: '24h',
      messagesOutbound24h,
      messagesInbound24h,
      messagesFailed24h,
      dlqCount: Number(dlqRows[0]?.total ?? 0),
      activeSessionsCount: sessions.filter((s) => s.status === 'active').length,
      timelockedSessionsCount: sessions.filter((s) => s.status === 'timelock_463').length,
      perSession: sessions.map((s) => {
        const st = statsMap.get(s.id) ?? { out: 0, in: 0, fail: 0 };
        return {
          sessionId: s.id,
          label: s.label,
          status: s.status,
          outbound24h: st.out,
          inbound24h: st.in,
          failed24h: st.fail,
        };
      }),
    };

    return sendSuccess(reply, req.sanRequestId, summary, 200);
  });

  app.get('/api/v1/events/stream', { preHandler: requireAdmin }, async (req, reply) => {
    const once = (req.query as { once?: string } | undefined)?.once === '1';

    reply.hijack();
    reply.raw.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store, no-cache, must-revalidate',
      'Referrer-Policy': 'no-referrer',
      'X-Accel-Buffering': 'no',
      Connection: 'keep-alive',
      ...buildSseCorsHeaders(req.headers.origin, deps.env.DASHBOARD_URL, deps.env.NODE_ENV),
    });

    reply.raw.write(
      `event: ready\ndata: ${JSON.stringify({ connected: true, timestamp: new Date().toISOString() })}\n\n`
    );

    if (once) {
      reply.raw.end();
      return;
    }

    const sub = deps.redis.duplicate();
    const keepalive = setInterval(() => {
      reply.raw.write(': keepalive\n\n');
    }, 15_000);

    sub.on('message', (_chan, message) => {
      reply.raw.write(`event: live\ndata: ${message}\n\n`);
    });

    await sub.subscribe(LIVE_EVENTS_CHANNEL);

    req.raw.on('close', () => {
      clearInterval(keepalive);
      void sub.unsubscribe(LIVE_EVENTS_CHANNEL).finally(() => sub.quit()).catch(() => {});
      reply.raw.end();
    });
  });
}
