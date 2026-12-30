import type { MessageDto, MessageType, SendMessageAcceptedData, SendMessageRequest } from '@san/contracts';
import { and, eq, sql } from 'drizzle-orm';
import type { Redis } from 'ioredis';
import { schema, type DbClient } from '../../infrastructure/db/client.js';
import type { QueueManager } from '../../infrastructure/queue/queues.js';
import { assertSafeEgressUrl } from '../../infrastructure/security/ssrf-guard.js';
import { AppError } from '../../interfaces/http/errors/app-error.js';
import { utcDayBucket, utcMonthBucket } from '../apps/quotas.service.js';

export function toGatewayJid(to: string): string {
  if (to.includes('@')) return to;
  return `${to.replace(/^\+/, '')}@c.us`;
}

export function toMessageDto(row: typeof schema.messages.$inferSelect): MessageDto {
  return {
    id: row.id,
    sessionId: row.sessionId,
    appId: row.appId ?? null,
    direction: row.direction,
    providerMsgId: row.providerMsgId ?? null,
    remoteJid: row.remoteJid,
    msgType: row.msgType as MessageType,
    payload: row.payload,
    status: row.status,
    idempotencyKey: row.idempotencyKey ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

interface EnqueueCteRow {
  session_status: string | null;
  session_timelock_until: string | Date | null;
  per_minute_limit: number | null;
  message_id: string | null;
  message_created_at: string | Date | null;
  outbox_id: string | null;
}

export class SendMessageService {
  constructor(
    private readonly db: DbClient,
    private readonly redis: Redis,
    private readonly queueManager: QueueManager,
    private readonly allowPrivateHttp = false
  ) {}

  async enqueueMessage(input: {
    readonly appId: string;
    readonly request: SendMessageRequest;
    readonly idempotencyKey: string;
    readonly requestId: string;
  }): Promise<SendMessageAcceptedData> {
    const { appId, request, idempotencyKey, requestId } = input;
    if (request.payload.type === 'media') {
      await assertSafeEgressUrl(request.payload.mediaUrl, { allowPrivateHttp: this.allowPrivateHttp });
    }
    const remoteJid = toGatewayJid(request.to);
    const now = new Date();
    const day = utcDayBucket(now);
    const month = utcMonthBucket(now);
    const payloadJson = JSON.stringify(request.payload);

    let res;
    try {
      res = await this.db.execute(sql`
      WITH sess AS (
        SELECT id, status, timelock_until
        FROM wa_sessions
        WHERE id = ${request.sessionId}::uuid
      ),
      quota AS (
        UPDATE app_session_quotas
        SET
          daily_used = (CASE WHEN day_bucket = ${day} THEN daily_used ELSE 0 END) + 1,
          monthly_used = (CASE WHEN month_bucket = ${month} THEN monthly_used ELSE 0 END) + 1,
          day_bucket = ${day},
          month_bucket = ${month}
        WHERE app_id = ${appId}::uuid
          AND session_id = ${request.sessionId}::uuid
          AND EXISTS (
            SELECT 1 FROM sess
            WHERE status = 'active' AND (timelock_until IS NULL OR timelock_until <= NOW())
          )
          AND (CASE WHEN day_bucket = ${day} THEN daily_used ELSE 0 END) < daily_limit
          AND (CASE WHEN month_bucket = ${month} THEN monthly_used ELSE 0 END) < monthly_limit
        RETURNING id, per_minute_limit
      ),
      ins_msg AS (
        INSERT INTO messages (session_id, app_id, direction, remote_jid, msg_type, payload, status, idempotency_key)
        SELECT
          ${request.sessionId}::uuid,
          ${appId}::uuid,
          'outbound'::message_direction,
          ${remoteJid},
          ${request.payload.type}::message_type,
          ${payloadJson}::jsonb,
          'queued',
          ${idempotencyKey}
        FROM quota
        RETURNING id, created_at
      ),
      ins_outbox AS (
        INSERT INTO outbox_events (app_id, kind, event_type, payload, status)
        SELECT
          ${appId}::uuid,
          'outbound_job'::outbox_kind,
          'message.outbound',
          jsonb_build_object(
            'messageId', id::text,
            'sessionId', ${request.sessionId}::text,
            'remoteJid', ${remoteJid}::text,
            'msgType', ${request.payload.type}::text
          ),
          'pending'::outbox_status
        FROM ins_msg
        RETURNING id
      ),
      ins_audit AS (
        INSERT INTO audit_logs (actor_type, actor_id, action, target_type, target_id, request_id, meta)
        SELECT
          'app',
          ${appId}::text,
          'MESSAGE_QUEUED',
          'message',
          id::text,
          ${requestId}::text,
          jsonb_build_object(
            'sessionId', ${request.sessionId}::text,
            'msgType', ${request.payload.type}::text,
            'idempotencyKey', ${idempotencyKey}::text
          )
        FROM ins_msg
        RETURNING id
      )
      SELECT
        (SELECT status::text FROM sess) AS session_status,
        (SELECT timelock_until FROM sess) AS session_timelock_until,
        (SELECT per_minute_limit FROM quota) AS per_minute_limit,
        (SELECT id::text FROM ins_msg) AS message_id,
        (SELECT created_at FROM ins_msg) AS message_created_at,
        (SELECT id::text FROM ins_outbox) AS outbox_id,
        (SELECT count(*)::int FROM ins_audit) AS audit_count
    `);
    } catch (err: unknown) {
      const pgCode =
        (err as { code?: string; cause?: { code?: string } } | null)?.code ??
        (err as { cause?: { code?: string } } | null)?.cause?.code;
      if (pgCode === '23505') {
        const existing = await this.db
          .select()
          .from(schema.messages)
          .where(and(eq(schema.messages.appId, appId), eq(schema.messages.idempotencyKey, idempotencyKey)))
          .limit(1);
        const found = existing[0];
        if (found) {
          return {
            id: found.id,
            status: 'queued',
            sessionId: found.sessionId,
            appId,
            idempotencyKey,
            acceptedAt: found.createdAt.toISOString(),
          };
        }
        throw new AppError('CONFLICT', 'Duplicate idempotency key detected for this application.');
      }
      throw err;
    }

    const row = res.rows[0] as unknown as EnqueueCteRow | undefined;
    if (!row?.message_id) {
      await this.throwRejectionReason(row, appId, request.sessionId, now);
    }

    const messageId = row!.message_id!;
    const outboxId = row!.outbox_id ?? messageId;
    const perMinuteLimit = Number(row!.per_minute_limit ?? 1);
    const createdAtIso = row!.message_created_at
      ? new Date(String(row!.message_created_at)).toISOString()
      : now.toISOString();

    const minBucket = Math.floor(now.getTime() / 60_000);
    const minKey = `rl:app_sess:${appId}:${request.sessionId}:${minBucket}`;
    const minCount = await this.redis.incr(minKey);
    if (minCount === 1) await this.redis.expire(minKey, 70);

    const delayMs = minCount > perMinuteLimit ? 5000 : 0;
    const queue = this.queueManager.getOutboundQueue(request.sessionId);
    await queue.add(
      'send',
      {
        messageId,
        outboxId,
        sessionId: request.sessionId,
        appId,
        toJid: remoteJid,
        msgType: request.payload.type,
        payload: request.payload as unknown as Record<string, unknown>,
        enqueuedAt: now.toISOString(),
      },
      { jobId: `msg-${messageId}`, delay: delayMs }
    );

    return {
      id: messageId,
      status: 'queued',
      sessionId: request.sessionId,
      appId,
      idempotencyKey,
      acceptedAt: createdAtIso,
    };
  }

  private async throwRejectionReason(
    row: EnqueueCteRow | undefined,
    appId: string,
    sessionId: string,
    now: Date
  ): Promise<never> {
    if (!row?.session_status) {
      throw new AppError('RESOURCE_NOT_FOUND', 'WhatsApp session not found.');
    }
    if (
      row.session_status === 'timelock_463' ||
      (row.session_timelock_until && new Date(String(row.session_timelock_until)).getTime() > now.getTime())
    ) {
      throw new AppError('SESSION_TIMELOCK_463', 'Sending suspended: session is under WhatsApp 463 timelock.');
    }
    if (row.session_status !== 'active') {
      throw new AppError('SESSION_DISCONNECTED', `Session is not active (status: ${row.session_status}).`);
    }

    const existingQuota = await this.db
      .select({ id: schema.appSessionQuotas.id })
      .from(schema.appSessionQuotas)
      .where(and(eq(schema.appSessionQuotas.appId, appId), eq(schema.appSessionQuotas.sessionId, sessionId)))
      .limit(1);
    if (!existingQuota[0]) {
      throw new AppError('FORBIDDEN', 'Session is not authorized for this application.');
    }
    throw new AppError('QUOTA_EXCEEDED', 'Daily or monthly quota reached for this session.');
  }

  async getMessageForApp(messageId: string, appId: string): Promise<MessageDto> {
    const rows = await this.db
      .select()
      .from(schema.messages)
      .where(and(eq(schema.messages.id, messageId), eq(schema.messages.appId, appId)))
      .limit(1);
    const found = rows[0];
    if (!found) {
      throw new AppError('RESOURCE_NOT_FOUND', 'Message not found for this application.');
    }
    return toMessageDto(found);
  }
}
