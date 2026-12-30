import { and, eq, isNotNull } from 'drizzle-orm';
import type { Redis } from 'ioredis';
import { ProviderRequestError, type WhatsAppProviderPort } from '../../domain/ports/whatsapp-provider.port.js';
import { sha256Hex } from '../../infrastructure/crypto/secrets.js';
import { schema, type DbClient } from '../../infrastructure/db/client.js';
import type { QueueManager } from '../../infrastructure/queue/queues.js';
import { publishLiveEvent } from '../../infrastructure/redis/client.js';
import { AppError } from '../../interfaces/http/errors/app-error.js';
import type { PairingService } from '../pairing/pairing.service.js';
import type { FsmOrchestratorService } from '../flows/fsm-orchestrator.service.js';
import { findOriginalPoll } from './poll-lookup.js';

export function isPrivateOrLoopbackIp(ip: string): boolean {
  const cleaned = ip.replace(/^::ffff:/, '').trim();
  if (cleaned === '127.0.0.1' || cleaned === '::1' || cleaned === 'localhost') return true;
  if (cleaned.startsWith('10.') || cleaned.startsWith('192.168.')) return true;
  const m172 = cleaned.match(/^172\.(\d+)\./);
  if (m172 && Number(m172[1]) >= 16 && Number(m172[1]) <= 31) return true;
  if (/^(fc|fd)[0-9a-f]{2}:/i.test(cleaned)) return true;
  return false;
}

export class InboundService {
  constructor(
    private readonly db: DbClient,
    private readonly redis: Redis,
    private readonly waProvider: WhatsAppProviderPort,
    private readonly queueManager: QueueManager,
    private readonly pairingService: PairingService,
    private readonly fsmOrchestrator: FsmOrchestratorService
  ) {}

  async handleWahaWebhook(params: {
    readonly headers: Record<string, string | string[] | undefined>;
    readonly rawBody: string;
    readonly sourceIp: string;
    readonly requestId: string;
  }): Promise<{ readonly received: true; readonly deduplicated: boolean }> {
    if (!isPrivateOrLoopbackIp(params.sourceIp)) {
      throw new AppError('FORBIDDEN', 'Internal webhook access is restricted to private networks.');
    }

    let event;
    try {
      event = this.waProvider.parseInboundWebhook(params.headers, params.rawBody);
    } catch (err) {
      if (err instanceof ProviderRequestError && err.code === 'INVALID_WEBHOOK_SIGNATURE') {
        throw new AppError('INVALID_WEBHOOK_SIGNATURE', err.message);
      }
      throw new AppError('VALIDATION_FAILED', 'Invalid WAHA webhook payload.');
    }

    const sessRows = await this.db
      .select()
      .from(schema.waSessions)
      .where(eq(schema.waSessions.providerSessionName, event.sessionName))
      .limit(1);
    const session = sessRows[0];
    if (!session) {
      throw new AppError('RESOURCE_NOT_FOUND', `Unknown provider session: ${event.sessionName}`);
    }

    if (event.kind === 'ignored') {
      return { received: true, deduplicated: false };
    }

    if (event.kind === 'session.status') {
      const rawTs = params.headers['x-webhook-timestamp'];
      const tsStr = Array.isArray(rawTs) ? rawTs[0] : rawTs;
      if (tsStr) {
        const tsNum = Number(tsStr);
        const tsMs = tsNum < 10_000_000_000 ? tsNum * 1000 : tsNum;
        if (!Number.isFinite(tsMs) || Math.abs(Date.now() - tsMs) > 300_000) {
          throw new AppError('INVALID_WEBHOOK_SIGNATURE', 'Invalid or stale webhook timestamp rejected.');
        }
      }
      const dedupeKey = `waha:status:${sha256Hex(params.rawBody)}`;
      const claimed = await this.redis.set(dedupeKey, '1', 'EX', 300, 'NX');
      if (claimed !== 'OK') {
        return { received: true, deduplicated: true };
      }

      if (event.status === 'active') {
        await this.pairingService.completePairingOnOpen(session.id, event.phoneE164, params.requestId);
        await this.queueManager.resumeSessionQueue(session.id).catch(() => {});
      } else if (event.status === 'timelock_463') {
        await this.db.transaction(async (trx) => {
          await trx
            .update(schema.waSessions)
            .set({
              status: 'timelock_463',
              timelockUntil: event.timelockUntil ?? new Date(Date.now() + 86_400_000),
            })
            .where(eq(schema.waSessions.id, session.id));
          await trx.insert(schema.auditLogs).values({
            actorType: 'system',
            actorId: 'waha_webhook',
            action: 'CIRCUIT_BREAKER_TIMELOCK_463',
            targetType: 'wa_session',
            targetId: session.id,
            requestId: params.requestId,
            meta: { source: 'session.status', errorCode: event.errorCode ?? '463' },
          });
        });
        await this.queueManager.pauseSessionQueue(session.id).catch(() => {});
        await publishLiveEvent(this.redis, {
          type: 'session.status',
          sessionId: session.id,
          payload: {
            status: 'timelock_463',
            timelockUntil: (event.timelockUntil ?? new Date()).toISOString(),
          },
          timestamp: new Date().toISOString(),
        });
      } else {
        await this.db
          .update(schema.waSessions)
          .set({ status: event.status, ...(event.phoneE164 ? { phoneE164: event.phoneE164 } : {}) })
          .where(eq(schema.waSessions.id, session.id));
        await publishLiveEvent(this.redis, {
          type: 'session.status',
          sessionId: session.id,
          payload: { status: event.status, phoneE164: event.phoneE164 },
          timestamp: new Date().toISOString(),
        });
      }
      return { received: true, deduplicated: false };
    }

    if (event.kind === 'poll.vote') {
      const originalPoll = await findOriginalPoll(
        this.db,
        session.id,
        event.pollProviderMsgId,
        event.pollStanzaId
      );
      const resolvedFromJid =
        (!event.fromJid || (event.fromJid.endsWith('@lid') && originalPoll?.remoteJid.endsWith('@c.us'))) &&
        originalPoll
          ? originalPoll.remoteJid
          : event.fromJid;
      const resolvedPollProviderMsgId = event.pollProviderMsgId || originalPoll?.providerMsgId || '';
      const resolvedPollQuestion =
        (typeof originalPoll?.payload.question === 'string'
          ? originalPoll.payload.question
          : null) ??
        event.pollQuestion ??
        null;

      const outboxIdsToQueue = await this.db.transaction(async (trx) => {
        const inserted = await trx
          .insert(schema.messages)
          .values({
            sessionId: session.id,
            appId: originalPoll?.appId ?? null,
            direction: 'inbound',
            providerMsgId: event.providerMsgId,
            remoteJid: resolvedFromJid,
            msgType: 'interactive',
            payload: {
              kind: 'poll.vote',
              pollProviderMsgId: resolvedPollProviderMsgId,
              pollQuestion: resolvedPollQuestion,
              selectedOptions: event.selectedOptions,
            },
            status: 'received',
          })
          .onConflictDoNothing()
          .returning({ id: schema.messages.id });

        if (inserted.length === 0) return null;
        return this.enqueueSubscribedAppWebhooks(trx, session.id, 'poll.vote', {
          sessionId: session.id,
          fromJid: resolvedFromJid,
          pollProviderMsgId: resolvedPollProviderMsgId,
          pollMessageId: originalPoll?.id ?? null,
          pollQuestion: resolvedPollQuestion,
          selectedOptions: event.selectedOptions,
        });
      });

      if (outboxIdsToQueue === null) return { received: true, deduplicated: true };

      for (const outboxId of outboxIdsToQueue) {
        await this.queueManager.enqueueWebhookDelivery(outboxId);
      }

      await this.fsmOrchestrator.handlePollVote({
        sessionId: session.id,
        fromJid: resolvedFromJid,
        selectedOptions: event.selectedOptions,
        requestId: params.requestId,
      });

      return { received: true, deduplicated: false };
    }

    const txRes = await this.db.transaction(async (trx) => {
      const inserted = await trx
        .insert(schema.messages)
        .values({
          sessionId: session.id,
          appId: null,
          direction: 'inbound',
          providerMsgId: event.providerMsgId,
          remoteJid: event.fromJid,
          msgType: 'text',
          payload: event.rawPayload,
          status: 'received',
        })
        .onConflictDoNothing()
        .returning({ id: schema.messages.id });

      if (inserted.length === 0) return null;

      const outboxIds = await this.enqueueSubscribedAppWebhooks(trx, session.id, 'message.inbound', {
        messageId: inserted[0]!.id,
        sessionId: session.id,
        providerMsgId: event.providerMsgId,
        fromJid: event.fromJid,
        text: event.text,
      });

      return { messageId: inserted[0]!.id, outboxIds };
    });

    if (!txRes) {
      return { received: true, deduplicated: true };
    }

    await publishLiveEvent(this.redis, {
      type: 'message.inbound',
      sessionId: session.id,
      payload: {
        messageId: txRes.messageId,
        fromJid: event.fromJid,
        text: event.text,
      },
      timestamp: new Date().toISOString(),
    });

    for (const outboxId of txRes.outboxIds) {
      await this.queueManager.enqueueWebhookDelivery(outboxId);
    }

    await this.fsmOrchestrator.handleInboundMessage({
      sessionId: session.id,
      fromJid: event.fromJid,
      text: event.text,
      requestId: params.requestId,
    });

    return { received: true, deduplicated: false };
  }

  private async enqueueSubscribedAppWebhooks(
    trx: Parameters<Parameters<DbClient['transaction']>[0]>[0],
    sessionId: string,
    eventType: string,
    payload: Record<string, unknown>
  ): Promise<string[]> {
    const subscribed = await trx
      .select({
        appId: schema.apps.id,
      })
      .from(schema.appSessionQuotas)
      .innerJoin(schema.apps, eq(schema.appSessionQuotas.appId, schema.apps.id))
      .where(
        and(
          eq(schema.appSessionQuotas.sessionId, sessionId),
          eq(schema.apps.status, 'active'),
          isNotNull(schema.apps.webhookUrl)
        )
      );

    const outboxIds: string[] = [];
    for (const row of subscribed) {
      const [ob] = await trx
        .insert(schema.outboxEvents)
        .values({
          appId: row.appId,
          kind: 'webhook',
          eventType,
          payload,
          status: 'pending',
        })
        .returning({ id: schema.outboxEvents.id });
      if (ob) outboxIds.push(ob.id);
    }
    return outboxIds;
  }
}
