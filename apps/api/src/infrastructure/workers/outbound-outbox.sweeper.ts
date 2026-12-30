import { and, eq, lte, or, sql } from 'drizzle-orm';
import { schema, type DbClient } from '../db/client.js';
import type { QueueManager } from '../queue/queues.js';

const LEASE_SECONDS = 60;
const STALE_PENDING_SECONDS = 10;

export class OutboundOutboxSweeper {
  private timer: NodeJS.Timeout | null = null;
  private sweeping = false;

  constructor(
    private readonly db: DbClient,
    private readonly queueManager: QueueManager
  ) {}

  start(pollIntervalMs = 5000): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      void this.sweepDueJobs().catch(() => {});
    }, pollIntervalMs);
  }

  async sweepDueJobs(options: { readonly minPendingAgeSeconds?: number } = {}): Promise<number> {
    if (this.sweeping) return 0;
    this.sweeping = true;
    try {
      const ageSeconds = options.minPendingAgeSeconds ?? STALE_PENDING_SECONDS;
      const now = new Date();
      const staleBefore = new Date(now.getTime() - ageSeconds * 1000);
      const leaseUntil = new Date(now.getTime() + LEASE_SECONDS * 1000);

      const candidates = await this.db
        .select({ id: schema.outboxEvents.id })
        .from(schema.outboxEvents)
        .where(
          and(
            eq(schema.outboxEvents.kind, 'outbound_job'),
            or(
              and(eq(schema.outboxEvents.status, 'pending'), lte(schema.outboxEvents.createdAt, staleBefore)),
              and(eq(schema.outboxEvents.status, 'dispatched'), lte(schema.outboxEvents.nextRetryAt, now))
            )
          )
        )
        .limit(50);

      let reenqueued = 0;
      for (const candidate of candidates) {
        const claimed = await this.db
          .update(schema.outboxEvents)
          .set({
            status: 'dispatched',
            nextRetryAt: leaseUntil,
            attempts: sql`${schema.outboxEvents.attempts} + 1`,
          })
          .where(
            and(
              eq(schema.outboxEvents.id, candidate.id),
              eq(schema.outboxEvents.kind, 'outbound_job'),
              or(
                and(eq(schema.outboxEvents.status, 'pending'), lte(schema.outboxEvents.createdAt, staleBefore)),
                and(eq(schema.outboxEvents.status, 'dispatched'), lte(schema.outboxEvents.nextRetryAt, now))
              )
            )
          )
          .returning();

        const ev = claimed[0];
        if (!ev) continue;

        const messageId = typeof ev.payload.messageId === 'string' ? ev.payload.messageId : null;
        if (!messageId) {
          await this.db
            .update(schema.outboxEvents)
            .set({ status: 'delivered', lastError: 'Missing messageId payload' })
            .where(eq(schema.outboxEvents.id, ev.id));
          continue;
        }

        const msgRows = await this.db
          .select()
          .from(schema.messages)
          .where(eq(schema.messages.id, messageId))
          .limit(1);
        const msg = msgRows[0];
        if (!msg || msg.status === 'sent' || msg.status === 'failed' || msg.status === 'dispatching') {
          if (msg?.status !== 'dispatching') {
            await this.db
              .update(schema.outboxEvents)
              .set({ status: 'delivered' })
              .where(eq(schema.outboxEvents.id, ev.id));
          }
          continue;
        }

        await this.queueManager.enqueueOutboundMessage({
          messageId: msg.id,
          outboxId: ev.id,
          sessionId: msg.sessionId,
          appId: msg.appId ?? null,
          toJid: msg.remoteJid,
          msgType: msg.msgType,
          payload: msg.payload,
          enqueuedAt: msg.createdAt.toISOString(),
        });
        reenqueued++;
      }
      return reenqueued;
    } finally {
      this.sweeping = false;
    }
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }
}
