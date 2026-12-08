import { Worker, type Job } from 'bullmq';
import { and, count, eq, gte } from 'drizzle-orm';
import type { Redis } from 'ioredis';
import { evaluateProviderError } from '../../domain/antiban/circuit-breaker.js';
import { computeHumanDelays } from '../../domain/antiban/pacing.js';
import { computeWarmupDailyCap } from '../../domain/antiban/warmup.js';
import type { WaSendResult, WhatsAppProviderPort } from '../../domain/ports/whatsapp-provider.port.js';
import { schema, type DbClient } from '../db/client.js';
import { outboundQueueName, parseBullConnection, type OutboundMessageJobData, type QueueManager } from '../queue/queues.js';
import { publishLiveEvent } from '../redis/client.js';

function sleep(ms: number): Promise<void> {
  return ms > 0 ? new Promise((resolve) => setTimeout(resolve, ms)) : Promise.resolve();
}

export class OutboundWorkerPool {
  private readonly workers = new Map<string, Worker<OutboundMessageJobData>>();
  private readonly connection;

  constructor(
    private readonly db: DbClient,
    private readonly redis: Redis,
    redisUrl: string,
    private readonly waProvider: WhatsAppProviderPort,
    private readonly queueManager: QueueManager,
    private readonly fastMode = false
  ) {
    this.connection = parseBullConnection(redisUrl);
  }

  ensureSessionWorker(sessionId: string): Worker<OutboundMessageJobData> {
    const existing = this.workers.get(sessionId);
    if (existing) return existing;

    const worker = new Worker<OutboundMessageJobData>(
      outboundQueueName(sessionId),
      async (job) => this.processJob(job),
      {
        connection: this.connection,
        concurrency: 1,
        limiter: { max: 30, duration: 60_000 },
      }
    );
    this.workers.set(sessionId, worker);
    return worker;
  }

  async syncActiveSessions(): Promise<void> {
    const sessions = await this.db.select({ id: schema.waSessions.id }).from(schema.waSessions);
    for (const row of sessions) {
      this.ensureSessionWorker(row.id);
    }
  }

  private async dispatchByType(
    providerSessionName: string,
    job: OutboundMessageJobData
  ): Promise<WaSendResult> {
    const p = job.payload;
    if (job.msgType === 'media') {
      return this.waProvider.sendMedia({
        sessionName: providerSessionName,
        toJid: job.toJid,
        mediaUrl: String(p.mediaUrl ?? ''),
        mimeType: typeof p.mimeType === 'string' ? p.mimeType : undefined,
        caption: typeof p.caption === 'string' ? p.caption : undefined,
        filename: typeof p.filename === 'string' ? p.filename : undefined,
      });
    }
    if (job.msgType === 'poll') {
      return this.waProvider.sendPoll({
        sessionName: providerSessionName,
        toJid: job.toJid,
        question: String(p.question ?? ''),
        options: Array.isArray(p.options) ? p.options.map(String) : [],
        selectableCount: Number(p.selectableCount ?? 1),
      });
    }
    if (job.msgType === 'menu') {
      return this.waProvider.sendMenu({
        sessionName: providerSessionName,
        toJid: job.toJid,
        header: typeof p.header === 'string' ? p.header : undefined,
        body: String(p.body ?? ''),
        footer: typeof p.footer === 'string' ? p.footer : undefined,
        items: Array.isArray(p.items)
          ? (p.items as Array<{ number: number; label: string; description?: string }>)
          : [],
      });
    }
    return this.waProvider.sendText({
      sessionName: providerSessionName,
      toJid: job.toJid,
      text: String(p.text ?? ''),
      linkPreview: Boolean(p.linkPreview),
    });
  }

  private async processJob(job: Job<OutboundMessageJobData>): Promise<void> {
    const data = job.data;
    const rows = await this.db
      .select()
      .from(schema.waSessions)
      .where(eq(schema.waSessions.id, data.sessionId))
      .limit(1);
    const session = rows[0];
    if (!session || session.status !== 'active') {
      await this.db
        .update(schema.messages)
        .set({ status: 'failed' })
        .where(eq(schema.messages.id, data.messageId));
      return;
    }

    const utcMidnight = new Date();
    utcMidnight.setUTCHours(0, 0, 0, 0);
    const sentRows = await this.db
      .select({ total: count() })
      .from(schema.messages)
      .where(
        and(
          eq(schema.messages.sessionId, data.sessionId),
          eq(schema.messages.direction, 'outbound'),
          eq(schema.messages.status, 'sent'),
          gte(schema.messages.createdAt, utcMidnight)
        )
      );
    const sentToday = Number(sentRows[0]?.total ?? 0);
    const warmupCap = computeWarmupDailyCap(session.warmupStartedAt);
    if (!this.fastMode && sentToday >= warmupCap) {
      throw new Error(`Warm-up daily cap reached (${warmupCap})`);
    }

    const textLen = String(data.payload.text ?? data.payload.body ?? '').length;
    const delays = computeHumanDelays({
      msgType: data.msgType,
      textLength: textLen,
      fastMode: this.fastMode,
    });

    await sleep(delays.prePresenceJitterMs);
    await this.waProvider.sendPresenceComposing(session.providerSessionName, data.toJid).catch(() => {});
    await sleep(delays.composingDurationMs);

    try {
      const sent = await this.dispatchByType(session.providerSessionName, data);
      await this.db.transaction(async (trx) => {
        await trx
          .update(schema.messages)
          .set({ status: 'sent', providerMsgId: sent.providerMsgId })
          .where(eq(schema.messages.id, data.messageId));

        await trx
          .update(schema.outboxEvents)
          .set({ status: 'delivered', attempts: job.attemptsMade + 1 })
          .where(eq(schema.outboxEvents.id, data.outboxId));
      });

      await publishLiveEvent(this.redis, {
        type: 'message.status',
        sessionId: data.sessionId,
        appId: data.appId ?? undefined,
        payload: { messageId: data.messageId, status: 'sent', providerMsgId: sent.providerMsgId },
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      const evalRes = evaluateProviderError(err);
      if (evalRes.isTimelock463) {
        await this.db.transaction(async (trx) => {
          await trx
            .update(schema.waSessions)
            .set({ status: 'timelock_463', timelockUntil: evalRes.timelockUntil })
            .where(eq(schema.waSessions.id, data.sessionId));
          await trx
            .update(schema.messages)
            .set({ status: 'failed' })
            .where(eq(schema.messages.id, data.messageId));
          await trx.insert(schema.auditLogs).values({
            actorType: 'system',
            actorId: 'outbound_worker',
            action: 'CIRCUIT_BREAKER_TIMELOCK_463',
            targetType: 'wa_session',
            targetId: data.sessionId,
            requestId: data.messageId,
            meta: { reason: evalRes.reason },
          });
        });

        await this.queueManager.pauseSessionQueue(data.sessionId);
        await publishLiveEvent(this.redis, {
          type: 'session.status',
          sessionId: data.sessionId,
          payload: {
            status: 'timelock_463',
            timelockUntil: evalRes.timelockUntil?.toISOString() ?? null,
          },
          timestamp: new Date().toISOString(),
        });
        return;
      }

      await this.db
        .update(schema.outboxEvents)
        .set({ attempts: job.attemptsMade + 1, lastError: evalRes.reason })
        .where(eq(schema.outboxEvents.id, data.outboxId));
      throw err;
    }
  }

  async closeAll(): Promise<void> {
    await Promise.all(Array.from(this.workers.values()).map((w) => w.close()));
    this.workers.clear();
  }
}
