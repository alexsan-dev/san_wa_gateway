import argon2 from 'argon2';
import { sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import type { Redis } from 'ioredis';
import type pg from 'pg';
import { createWhatsAppProvider } from '../../infrastructure/adapters/whatsapp/driver.factory.js';
import { loadEnv, type AppEnv } from '../../infrastructure/config/env.js';
import { createDb, createDbPool, schema, type DbClient } from '../../infrastructure/db/client.js';
import { QueueManager } from '../../infrastructure/queue/queues.js';
import { createRedisClient } from '../../infrastructure/redis/client.js';
import { buildApp } from '../../interfaces/http/app.js';
import { WahaLoopbackServer } from './waha-test-server.js';

export interface IntegrationTestContext {
  readonly env: AppEnv;
  readonly pool: pg.Pool;
  readonly db: DbClient;
  readonly redis: Redis;
  readonly queueManager: QueueManager;
  readonly waha: WahaLoopbackServer;
  readonly app: FastifyInstance;
  adminCookie: string;
  resetState: () => Promise<void>;
  close: () => Promise<void>;
}

export async function createIntegrationTestContext(): Promise<IntegrationTestContext> {
  const baseEnv = loadEnv();
  const waha = new WahaLoopbackServer(baseEnv.WAHA_API_KEY);
  await waha.start();

  const dbUrl = baseEnv.TEST_DATABASE_URL ?? baseEnv.DATABASE_URL;
  const redisUrl = baseEnv.TEST_REDIS_URL ?? baseEnv.REDIS_URL;

  const env = loadEnv({
    NODE_ENV: 'test',
    DATABASE_URL: dbUrl,
    REDIS_URL: redisUrl,
    WAHA_BASE_URL: waha.baseUrl,
    ANTIBAN_FAST_MODE: 'true',
    SSRF_ALLOW_PRIVATE_HTTP: 'true',
    WEBHOOK_MAX_ATTEMPTS: '3',
  });

  const pool = createDbPool(env.DATABASE_URL);
  const db = createDb(pool);
  const redis = createRedisClient(env.REDIS_URL);
  const queueManager = new QueueManager(env.REDIS_URL);
  const waProvider = createWhatsAppProvider(env.WA_DRIVER, env, { qrPollIntervalMs: 50 });

  const app = await buildApp({
    env,
    db,
    redis,
    waProvider,
    queueManager,
    logLevel: 'silent',
    globalRateLimitMax: 5000,
  });

  const ctx: IntegrationTestContext = {
    env,
    pool,
    db,
    redis,
    queueManager,
    waha,
    app,
    adminCookie: '',
    async resetState() {
      await redis.flushdb();
      await db.execute(sql`
        TRUNCATE TABLE
          audit_logs,
          outbox_events,
          flow_conversations,
          flow_versions,
          flows,
          messages,
          pairing_tokens,
          app_session_quotas,
          wa_sessions,
          api_keys,
          apps,
          admin_sessions,
          admin_users
        RESTART IDENTITY CASCADE
      `);

      const pwHash = await argon2.hash(env.ADMIN_SEED_PASSWORD, { type: argon2.argon2id });
      await db.insert(schema.adminUsers).values({
        email: env.ADMIN_SEED_EMAIL.toLowerCase(),
        passwordHash: pwHash,
        role: 'superadmin',
        totpEnabled: false,
      });

      const loginRes = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: {
          email: env.ADMIN_SEED_EMAIL,
          password: env.ADMIN_SEED_PASSWORD,
        },
      });
      const setCookie = loginRes.headers['set-cookie'];
      const first = Array.isArray(setCookie) ? setCookie[0] : setCookie;
      ctx.adminCookie = first ? first.split(';')[0] ?? '' : '';
      waha.calls.length = 0;
      waha.sentMessages.length = 0;
      waha.typingEvents.length = 0;
    },
    async close() {
      await app.close();
      await queueManager.closeAll();
      await redis.quit();
      await pool.end();
      await waha.stop();
    },
  };

  await ctx.resetState();
  return ctx;
}
