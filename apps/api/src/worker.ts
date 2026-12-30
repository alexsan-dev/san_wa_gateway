import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createWhatsAppProvider } from './infrastructure/adapters/whatsapp/driver.factory.js';
import { diagnoseStartupError, failWithDiagnostic } from './infrastructure/config/diagnostic.js';
import { loadEnv } from './infrastructure/config/env.js';
import { createDb, createDbPool } from './infrastructure/db/client.js';
import { waitForBackingServices } from './infrastructure/db/startup-retry.js';
import { QueueManager } from './infrastructure/queue/queues.js';
import { createRedisClient } from './infrastructure/redis/client.js';
import { OutboundOutboxSweeper } from './infrastructure/workers/outbound-outbox.sweeper.js';
import { OutboundWorkerPool } from './infrastructure/workers/outbound.worker.js';
import { WebhookOutboxWorker } from './infrastructure/workers/webhook-outbox.worker.js';

export async function startWorkerProcess(): Promise<() => Promise<void>> {
  const env = loadEnv();
  const pool = createDbPool(env.DATABASE_URL);
  const db = createDb(pool);
  const redis = createRedisClient(env.REDIS_URL);

  await waitForBackingServices(pool, redis, { label: 'worker' });

  const queueManager = new QueueManager(env.REDIS_URL);
  const waProvider = createWhatsAppProvider(env.WA_DRIVER, env);

  const outboundPool = new OutboundWorkerPool(
    db,
    redis,
    env.REDIS_URL,
    waProvider,
    queueManager,
    env.ANTIBAN_FAST_MODE ?? false
  );
  await outboundPool.syncActiveSessions();

  const syncTimer = setInterval(() => {
    void outboundPool.syncActiveSessions().catch(() => {});
  }, 1500);

  const webhookWorker = new WebhookOutboxWorker(db, redis, env.REDIS_URL, queueManager, {
    encryptionKey: env.ENCRYPTION_KEY,
    maxAttempts: env.WEBHOOK_MAX_ATTEMPTS,
    allowPrivateHttp: env.SSRF_ALLOW_PRIVATE_HTTP,
  });
  webhookWorker.start();

  const outboundSweeper = new OutboundOutboxSweeper(db, queueManager);
  outboundSweeper.start();

  const stop = async (): Promise<void> => {
    clearInterval(syncTimer);
    outboundSweeper.stop();
    await outboundPool.closeAll();
    await webhookWorker.close();
    await queueManager.closeAll();
    await redis.quit();
    await pool.end();
  };

  process.once('SIGINT', () => {
    void stop().finally(() => process.exit(0));
  });
  process.once('SIGTERM', () => {
    void stop().finally(() => process.exit(0));
  });

  return stop;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  startWorkerProcess()
    .then(() => {
      console.info('[worker] Outbound Anti-Ban & Webhook Outbox workers ready.');
    })
    .catch((err: unknown) => {
      console.error('[worker] Fatal startup error:', err);
      failWithDiagnostic(
        diagnoseStartupError(err, {
          code: 'ERR_WORKER_STARTUP',
          message: 'The background worker failed to start.',
          fix: 'Verify DATABASE_URL and REDIS_URL (Redis must use maxmemory-policy noeviction), then run: sudo san-wa logs',
          anchor: 'err-worker-startup',
        }),
      );
    });
}
