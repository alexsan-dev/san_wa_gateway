import crypto from 'node:crypto';
import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import { sql } from 'drizzle-orm';
import Fastify, { type FastifyInstance, type FastifyServerOptions } from 'fastify';
import type { Redis } from 'ioredis';
import type { WhatsAppProviderPort } from '../../domain/ports/whatsapp-provider.port.js';
import type { AppEnv } from '../../infrastructure/config/env.js';
import type { DbClient } from '../../infrastructure/db/client.js';
import type { QueueManager } from '../../infrastructure/queue/queues.js';
import { buildAllowedOrigins } from './plugins/cors-sse.js';
import { registerErrorHandlers } from './plugins/error-handler.js';
import { buildCsrfPreHandler, parseTrustProxy } from './plugins/security.js';
import { registerAppsRoutes } from './routes/apps.routes.js';
import { registerAuthRoutes } from './routes/auth.routes.js';
import { registerFlowsRoutes } from './routes/flows.routes.js';
import { registerInternalWahaRoutes } from './routes/internal-waha.routes.js';
import { registerMessagesRoutes } from './routes/messages.routes.js';
import { registerObservabilityRoutes } from './routes/observability.routes.js';
import { registerPairingRoutes } from './routes/pairing.routes.js';
import { registerSessionsRoutes } from './routes/sessions.routes.js';
import { registerSystemRoutes } from './routes/system.routes.js';
import { registerWebhooksDlqRoutes } from './routes/webhooks-dlq.routes.js';

export interface BuildAppDependencies {
  readonly env: AppEnv;
  readonly db: DbClient;
  readonly redis: Redis;
  readonly waProvider: WhatsAppProviderPort;
  readonly queueManager: QueueManager;
  readonly logLevel?: string;
  readonly globalRateLimitMax?: number;
}

export async function buildApp(deps: BuildAppDependencies): Promise<FastifyInstance> {
  const fastifyOpts: FastifyServerOptions = {
    trustProxy: parseTrustProxy(deps.env.TRUST_PROXY_HOPS),
    logger: {
      level: deps.logLevel ?? (deps.env.NODE_ENV === 'test' ? 'silent' : 'info'),
      redact: {
        paths: [
          'req.headers.authorization',
          'req.headers["x-api-key"]',
          'req.headers["x-webhook-hmac"]',
          'req.headers.cookie',
          'res.headers["set-cookie"]',
          'body.password',
          'req.body.password',
          'body.currentPassword',
          'req.body.currentPassword',
          'body.newPassword',
          'req.body.newPassword',
          'body.totpCode',
          'req.body.totpCode',
          'body.recoveryCode',
          'req.body.recoveryCode',
          'body.code',
          'req.body.code',
          'body.webhookSecret',
          'req.body.webhookSecret',
          'body.token',
          'req.body.token',
          'body.proxyUrl',
          'req.body.proxyUrl',
          'body.to',
          'req.body.to',
          'body.payload.text',
          'req.body.payload.text',
          'body.email',
          'req.body.email',
          'res.body',
        ],
        censor: '[REDACTED]',
      },
    },
  };
  const app: FastifyInstance = Fastify(fastifyOpts);

  app.addContentTypeParser('application/json', { parseAs: 'string' }, (req, body, done) => {
    const raw = typeof body === 'string' ? body : body.toString('utf8');
    req.rawBody = raw;
    if (!raw.trim()) {
      done(null, undefined);
      return;
    }
    try {
      done(null, JSON.parse(raw));
    } catch (err) {
      done(err as Error, undefined);
    }
  });

  app.addHook('onRequest', async (req, reply) => {
    const hdr = req.headers['x-request-id'];
    const id = (Array.isArray(hdr) ? hdr[0] : hdr) || crypto.randomUUID();
    req.sanRequestId = id;
    reply.header('X-Request-Id', id);
  });

  await app.register(helmet, {
    contentSecurityPolicy: false,
    crossOriginResourcePolicy: { policy: 'cross-origin' },
  });

  await app.register(cors, {
    origin: buildAllowedOrigins(deps.env.DASHBOARD_URL, deps.env.NODE_ENV),
    credentials: true,
  });

  await app.register(cookie);
  app.addHook('preHandler', buildCsrfPreHandler(deps.env.DASHBOARD_URL, deps.env.NODE_ENV));

  await app.register(rateLimit, {
    global: true,
    max: deps.globalRateLimitMax ?? 600,
    timeWindow: '1 minute',
    redis: deps.redis,
    addHeadersOnExceeding: {
      'x-ratelimit-limit': true,
      'x-ratelimit-remaining': true,
      'x-ratelimit-reset': true,
    },
    addHeaders: {
      'x-ratelimit-limit': true,
      'x-ratelimit-remaining': true,
      'x-ratelimit-reset': true,
      'retry-after': true,
    },
  });

  registerErrorHandlers(app);

  app.get('/health', async (_req, reply) => {
    await deps.db.execute(sql`SELECT 1`);
    await deps.redis.ping();
    return reply.code(200).send({
      status: 'ok' as const,
      driver: deps.waProvider.driverName,
      db: 'up' as const,
      redis: 'up' as const,
    });
  });

  registerAuthRoutes(app, { db: deps.db, redis: deps.redis, env: deps.env });
  registerSystemRoutes(app, { db: deps.db, env: deps.env });
  registerAppsRoutes(app, { db: deps.db, env: deps.env, redis: deps.redis });
  registerSessionsRoutes(app, {
    db: deps.db,
    env: deps.env,
    waProvider: deps.waProvider,
    queueManager: deps.queueManager,
  });
  registerPairingRoutes(app, {
    db: deps.db,
    redis: deps.redis,
    env: deps.env,
    waProvider: deps.waProvider,
  });
  registerMessagesRoutes(app, {
    db: deps.db,
    redis: deps.redis,
    env: deps.env,
    queueManager: deps.queueManager,
  });
  registerFlowsRoutes(app, { db: deps.db, env: deps.env });
  registerInternalWahaRoutes(app, {
    db: deps.db,
    redis: deps.redis,
    env: deps.env,
    waProvider: deps.waProvider,
    queueManager: deps.queueManager,
  });
  registerWebhooksDlqRoutes(app, { db: deps.db, queueManager: deps.queueManager });
  registerObservabilityRoutes(app, { db: deps.db, redis: deps.redis, env: deps.env });

  return app;
}
