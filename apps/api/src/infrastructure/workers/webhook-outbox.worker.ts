import { Worker, type Job } from 'bullmq';
import { and, eq, inArray, lte, or } from 'drizzle-orm';
import type { Redis } from 'ioredis';
import { computeHmacSha256, decryptSecret } from '../crypto/secrets.js';
import { schema, type DbClient } from '../db/client.js';
import { parseBullConnection, WEBHOOK_OUTBOX_QUEUE, type QueueManager, type WebhookDeliveryJobData } from '../queue/queues.js';
import { publishLiveEvent } from '../redis/client.js';
import { SsrfBlockedError, safeFetch } from '../security/ssrf-guard.js';

export interface WebhookOutboxOptions {
  readonly encryptionKey: string;
  readonly maxAttempts?: number;
  readonly baseBackoffMs?: number;
  readonly requestTimeoutMs?: number;
  readonly allowPrivateHttp?: boolean;
}

export class WebhookOutboxWorker {
  private worker: Worker<WebhookDeliveryJobData> | null = null;
  private pollTimer: NodeJS.Timeout | null = null;
  private readonly maxAttempts: number;
  private readonly baseBackoffMs: number;
  private readonly requestTimeoutMs: number;
  private readonly allowPrivateHttp: boolean;

  constructor(
    private readonly db: DbClient,
    private readonly redis: Redis,
    private readonly redisUrl: string,
    private readonly queueManager: QueueManager,
    private readonly options: WebhookOutboxOptions
  ) {
    this.maxAttempts = options.maxAttempts ?? 5;
    this.baseBackoffMs = options.baseBackoffMs ?? 1000;
    this.requestTimeoutMs = options.requestTimeoutMs ?? 3000;
    this.allowPrivateHttp = options.allowPrivateHttp ?? false;
  }

  start(pollIntervalMs = 2500): void {
    if (!this.worker) {
      this.worker = new Worker<WebhookDeliveryJobData>(
        WEBHOOK_OUTBOX_QUEUE,
        async (job) => this.deliverOutboxEvent(job),
        {
          connection: parseBullConnection(this.redisUrl),
          concurrency: 5,
        }
      );
    }
    if (!this.pollTimer) {
      this.pollTimer = setInterval(() => {
        void this.sweepDueEvents().catch(() => {});
      }, pollIntervalMs);
    }
  }

  async sweepDueEvents(): Promise<number> {
    const due = await this.db
      .select({ id: schema.outboxEvents.id, attempts: schema.outboxEvents.attempts })
      .from(schema.outboxEvents)
      .where(
        and(
          eq(schema.outboxEvents.kind, 'webhook'),
          inArray(schema.outboxEvents.status, ['pending', 'dispatched']),
          lte(schema.outboxEvents.nextRetryAt, new Date())
        )
      )
      .limit(50);

    for (const row of due) {
      await this.queueManager.enqueueWebhookDelivery(row.id, 0, row.attempts);
    }
    return due.length;
  }

  private async deliverOutboxEvent(job: Job<WebhookDeliveryJobData>): Promise<void> {
    const outboxId = job.data.outboxId;
    const now = new Date();
    const leaseUntil = new Date(now.getTime() + 30_000);
    const claimed = await this.db
      .update(schema.outboxEvents)
      .set({ status: 'dispatched', nextRetryAt: leaseUntil })
      .where(
        and(
          eq(schema.outboxEvents.id, outboxId),
          eq(schema.outboxEvents.kind, 'webhook'),
          or(
            eq(schema.outboxEvents.status, 'pending'),
            and(eq(schema.outboxEvents.status, 'dispatched'), lte(schema.outboxEvents.nextRetryAt, now))
          )
        )
      )
      .returning();
    const ev = claimed[0];
    if (!ev) return;

    if (!ev.appId) {
      await this.markDlq(ev.id, null, ev.attempts + 1, 'Missing target appId');
      return;
    }

    const appRows = await this.db
      .select()
      .from(schema.apps)
      .where(eq(schema.apps.id, ev.appId))
      .limit(1);
    const app = appRows[0];
    if (!app || app.status !== 'active' || !app.webhookUrl) {
      await this.markDlq(ev.id, ev.appId, ev.attempts + 1, !app || !app.webhookUrl ? 'Webhook URL is not configured' : 'Application is suspended');
      return;
    }

    const secret = app.webhookSecretEnc
      ? decryptSecret(app.webhookSecretEnc, this.options.encryptionKey)
      : '';
    const rawBody = JSON.stringify({
      id: ev.id,
      event: ev.eventType,
      data: ev.payload,
      createdAt: ev.createdAt.toISOString(),
    });
    const sig = secret ? computeHmacSha256(secret, rawBody) : '';

    try {
      const res = await safeFetch(app.webhookUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(sig ? { 'X-WA-Signature-256': sig } : {}),
        },
        body: rawBody,
        timeoutMs: this.requestTimeoutMs,
        allowPrivateHttp: this.allowPrivateHttp,
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }

      await this.db
        .update(schema.outboxEvents)
        .set({
          status: 'delivered',
          attempts: ev.attempts + 1,
          lastError: null,
        })
        .where(eq(schema.outboxEvents.id, ev.id));
    } catch (err) {
      const nextAttempts = ev.attempts + 1;
      const errMsg = err instanceof Error ? err.message : String(err);

      if (err instanceof SsrfBlockedError || nextAttempts >= this.maxAttempts) {
        await this.markDlq(ev.id, ev.appId, nextAttempts, errMsg);
        return;
      }

      const jitter = Math.floor(Math.random() * Math.max(5, Math.floor(this.baseBackoffMs * 0.25)));
      const delayMs = Math.min(60_000, this.baseBackoffMs * 2 ** (nextAttempts - 1)) + jitter;
      const nextRetryAt = new Date(Date.now() + delayMs);

      await this.db
        .update(schema.outboxEvents)
        .set({
          status: 'pending',
          attempts: nextAttempts,
          nextRetryAt,
          lastError: errMsg,
        })
        .where(eq(schema.outboxEvents.id, ev.id));

      await this.queueManager.enqueueWebhookDelivery(ev.id, delayMs, nextAttempts);
    }
  }

  private async markDlq(
    outboxId: string,
    appId: string | null,
    attempts: number,
    lastError: string
  ): Promise<void> {
    await this.db.transaction(async (trx) => {
      await trx
        .update(schema.outboxEvents)
        .set({ status: 'dlq', attempts, lastError })
        .where(eq(schema.outboxEvents.id, outboxId));
      await trx.insert(schema.auditLogs).values({
        actorType: 'system',
        actorId: 'webhook_outbox_worker',
        action: 'WEBHOOK_MOVED_TO_DLQ',
        targetType: 'outbox_event',
        targetId: outboxId,
        requestId: outboxId,
        meta: { appId, attempts, lastError },
      });
    });

    await publishLiveEvent(this.redis, {
      type: 'webhook.dlq',
      appId: appId ?? undefined,
      payload: { outboxId, attempts, lastError },
      timestamp: new Date().toISOString(),
    });
  }

  async close(): Promise<void> {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    if (this.worker) {
      await this.worker.close();
      this.worker = null;
    }
  }
}
