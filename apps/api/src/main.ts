import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { createWhatsAppProvider } from './infrastructure/adapters/whatsapp/driver.factory.js';
import { diagnoseStartupError, failWithDiagnostic } from './infrastructure/config/diagnostic.js';
import { loadEnv } from './infrastructure/config/env.js';
import { createDb, createDbPool } from './infrastructure/db/client.js';
import { waitForBackingServices } from './infrastructure/db/startup-retry.js';
import { QueueManager } from './infrastructure/queue/queues.js';
import { createRedisClient } from './infrastructure/redis/client.js';
import { buildApp } from './interfaces/http/app.js';

export async function startApiServer(): Promise<void> {
  const env = loadEnv();
  const pool = createDbPool(env.DATABASE_URL);
  const db = createDb(pool);
  const redis = createRedisClient(env.REDIS_URL);

  await waitForBackingServices(pool, redis, { label: 'api' });

  const queueManager = new QueueManager(env.REDIS_URL);
  const waProvider = createWhatsAppProvider(env.WA_DRIVER, env);

  const app = await buildApp({ env, db, redis, waProvider, queueManager });

  const shutdown = async () => {
    await app.close();
    await queueManager.closeAll();
    await redis.quit();
    await pool.end();
    process.exit(0);
  };

  process.once('SIGINT', () => void shutdown());
  process.once('SIGTERM', () => void shutdown());

  await app.listen({ port: env.API_PORT, host: env.API_HOST });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  startApiServer().catch((err: unknown) => {
    console.error('[api] Fatal startup error:', err);
    failWithDiagnostic(
      diagnoseStartupError(err, {
        code: 'ERR_API_STARTUP',
        message: 'The API failed to start.',
        fix: 'Verify DATABASE_URL, REDIS_URL, and required keys in .env, then run: sudo san-wa logs api 200',
        anchor: 'err-api-startup',
      }),
    );
  });
}
