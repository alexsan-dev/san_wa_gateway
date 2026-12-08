import { Queue, type ConnectionOptions } from 'bullmq';

export interface OutboundMessageJobData {
  readonly messageId: string;
  readonly outboxId: string;
  readonly sessionId: string;
  readonly appId: string | null;
  readonly toJid: string;
  readonly msgType: 'text' | 'media' | 'poll' | 'menu' | 'interactive';
  readonly payload: Record<string, unknown>;
  readonly enqueuedAt: string;
}

export interface WebhookDeliveryJobData {
  readonly outboxId: string;
}

export const OUTBOUND_QUEUE_PREFIX = 'wa-outbound-';
export const WEBHOOK_OUTBOX_QUEUE = 'wa-webhooks-outbox';

export function parseBullConnection(redisUrl: string): ConnectionOptions {
  const url = new URL(redisUrl);
  const dbPath = url.pathname.replace(/^\//, '');
  const db = dbPath ? Number(dbPath) : 0;
  return {
    host: url.hostname || '127.0.0.1',
    port: url.port ? Number(url.port) : 6379,
    db: Number.isNaN(db) ? 0 : db,
    ...(url.username ? { username: decodeURIComponent(url.username) } : {}),
    ...(url.password ? { password: decodeURIComponent(url.password) } : {}),
    maxRetriesPerRequest: null,
  };
}

export function outboundQueueName(sessionId: string): string {
  return `${OUTBOUND_QUEUE_PREFIX}${sessionId}`;
}

export class QueueManager {
  private readonly connection: ConnectionOptions;
  private readonly outboundQueues = new Map<string, Queue<OutboundMessageJobData>>();
  private webhookQueue: Queue<WebhookDeliveryJobData> | null = null;

  constructor(redisUrl: string) {
    this.connection = parseBullConnection(redisUrl);
  }

  getOutboundQueue(sessionId: string): Queue<OutboundMessageJobData> {
    const existing = this.outboundQueues.get(sessionId);
    if (existing) return existing;
    const queue = new Queue<OutboundMessageJobData>(outboundQueueName(sessionId), {
      connection: this.connection,
      defaultJobOptions: {
        attempts: 3,
        backoff: { type: 'exponential', delay: 1000 },
        removeOnComplete: 200,
        removeOnFail: 200,
      },
    });
    this.outboundQueues.set(sessionId, queue);
    return queue;
  }

  getWebhookQueue(): Queue<WebhookDeliveryJobData> {
    if (!this.webhookQueue) {
      this.webhookQueue = new Queue<WebhookDeliveryJobData>(WEBHOOK_OUTBOX_QUEUE, {
        connection: this.connection,
        defaultJobOptions: {
          removeOnComplete: 500,
          removeOnFail: 500,
        },
      });
    }
    return this.webhookQueue;
  }

  async enqueueOutboundMessage(job: OutboundMessageJobData): Promise<void> {
    const queue = this.getOutboundQueue(job.sessionId);
    await queue.add('send', job, { jobId: `msg-${job.messageId}` });
  }

  async enqueueWebhookDelivery(outboxId: string, delayMs = 0): Promise<void> {
    const queue = this.getWebhookQueue();
    const attemptStamp = `${outboxId}-${Date.now()}`;
    await queue.add(
      'deliver',
      { outboxId },
      {
        jobId: delayMs === 0 ? `wh-${attemptStamp}` : `wh-retry-${attemptStamp}`,
        delay: delayMs,
      }
    );
  }

  async pauseSessionQueue(sessionId: string): Promise<void> {
    await this.getOutboundQueue(sessionId).pause();
  }

  async resumeSessionQueue(sessionId: string): Promise<void> {
    await this.getOutboundQueue(sessionId).resume();
  }

  async closeAll(): Promise<void> {
    const tasks: Promise<void>[] = [];
    for (const q of this.outboundQueues.values()) {
      tasks.push(q.close());
    }
    this.outboundQueues.clear();
    if (this.webhookQueue) {
      tasks.push(this.webhookQueue.close());
      this.webhookQueue = null;
    }
    await Promise.all(tasks);
  }
}
