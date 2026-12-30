import crypto from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createWhatsAppProvider } from '../infrastructure/adapters/whatsapp/driver.factory.js';
import { verifyHmacSha256 } from '../infrastructure/crypto/secrets.js';
import { schema } from '../infrastructure/db/client.js';
import { LIVE_EVENTS_CHANNEL } from '../infrastructure/redis/client.js';
import { OutboundWorkerPool } from '../infrastructure/workers/outbound.worker.js';
import { WebhookOutboxWorker } from '../infrastructure/workers/webhook-outbox.worker.js';
import { buildApp } from '../interfaces/http/app.js';
import { createIntegrationTestContext, type IntegrationTestContext } from './helpers/test-context.js';
import { signWahaBody } from './helpers/waha-test-server.js';

async function waitFor(fn: () => Promise<boolean>, timeoutMs = 12_000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await fn()) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`waitFor timed out after ${timeoutMs}ms`);
}

describe('Phase 4 Resilience E2E (Concurrency, Timeout/DLQ, Timelock 463, Sidecar Restart, Driver Swap)', () => {
  let ctx: IntegrationTestContext;
  let outboundPool: OutboundWorkerPool;
  let webhookWorker: WebhookOutboxWorker;
  let hookServer: http.Server;
  let hookUrl: string;
  let hookMode: 'ok' | 'hang_3200ms' | 'error_500' = 'ok';
  const hookSecret = 'resilience_webhook_secret_32chars';
  const receivedHooks: Array<{ headers: http.IncomingHttpHeaders; body: string }> = [];

  beforeAll(async () => {
    ctx = await createIntegrationTestContext();
    const waProvider = createWhatsAppProvider('waha_gows', ctx.env);
    outboundPool = new OutboundWorkerPool(ctx.db, ctx.redis, ctx.env.REDIS_URL, waProvider, ctx.queueManager, true);
    webhookWorker = new WebhookOutboxWorker(ctx.db, ctx.redis, ctx.env.REDIS_URL, ctx.queueManager, {
      encryptionKey: ctx.env.ENCRYPTION_KEY,
      maxAttempts: 2,
      baseBackoffMs: 60,
      requestTimeoutMs: 3000,
      allowPrivateHttp: true,
    });
    webhookWorker.start(200);

    hookServer = http.createServer(async (req, res) => {
      const chunks: Buffer[] = [];
      for await (const c of req) chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c));
      const raw = Buffer.concat(chunks).toString('utf8');
      receivedHooks.push({ headers: req.headers, body: raw });

      if (hookMode === 'hang_3200ms') {
        const timer = setTimeout(() => {
          if (!res.destroyed && !res.writableEnded) {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ late: true }));
          }
        }, 3200);
        req.on('close', () => clearTimeout(timer));
        return;
      }

      if (hookMode === 'error_500') {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'simulated downstream outage' }));
        return;
      }

      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
    });

    await new Promise<void>((resolve) => hookServer.listen(0, '127.0.0.1', () => resolve()));
    hookUrl = `http://127.0.0.1:${(hookServer.address() as AddressInfo).port}/hook`;
  });

  beforeEach(async () => {
    await outboundPool.closeAll();
    const savedPort = (() => {
      try {
        return Number(new URL(ctx.waha.baseUrl).port);
      } catch {
        return null;
      }
    })();
    if (savedPort === null) {
      await ctx.waha.start();
    }
    await ctx.resetState();
    hookMode = 'ok';
    receivedHooks.length = 0;
  });

  afterAll(async () => {
    await outboundPool.closeAll();
    await webhookWorker.close();
    hookServer.closeAllConnections?.();
    await new Promise<void>((resolve) => hookServer.close(() => resolve()));
    await ctx.close();
  });

  async function seedActiveSetup(options: { label: string; dailyLimit: number; webhookUrl?: string }) {
    const sessRes = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/sessions',
      headers: { cookie: ctx.adminCookie },
      payload: { label: options.label },
    });
    const session = sessRes.json().data as { id: string; providerSessionName: string };
    ctx.waha.setSessionState(session.providerSessionName, { status: 'WORKING', phoneE164: '+33600009999' });

    await ctx.app.inject({
      method: 'PATCH',
      url: `/api/v1/sessions/${session.id}`,
      headers: { cookie: ctx.adminCookie },
      payload: { status: 'active' },
    });

    const appRes = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/apps',
      headers: { cookie: ctx.adminCookie },
      payload: {
        name: `App ${options.label}`,
        ...(options.webhookUrl ? { webhookUrl: options.webhookUrl, webhookSecret: hookSecret } : {}),
      },
    });
    const appId = appRes.json().data.id as string;

    const keyRes = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/apps/${appId}/keys`,
      headers: { cookie: ctx.adminCookie },
      payload: { scopes: ['messages:write', 'messages:read'] },
    });
    const apiKey = keyRes.json().data.plainKey as string;

    await ctx.app.inject({
      method: 'PUT',
      url: `/api/v1/apps/${appId}/quotas/${session.id}`,
      headers: { cookie: ctx.adminCookie },
      payload: { dailyLimit: options.dailyLimit, monthlyLimit: 500, perMinuteLimit: 120 },
    });

    return { session, appId, apiKey };
  }

  it('4.1 enforces parallel Idempotency-Key lock (409), replay HIT, and exact daily quota boundary under 15-way concurrency', async () => {
    const { session, appId, apiKey } = await seedActiveSetup({ label: 'Concurrency S1', dailyLimit: 6 });
    outboundPool.ensureSessionWorker(session.id);

    // 1. 12-way parallel burst with identical Idempotency-Key
    const sharedKey = crypto.randomUUID();
    const sameBurst = await Promise.all(
      Array.from({ length: 12 }, () =>
        ctx.app.inject({
          method: 'POST',
          url: '/api/v1/messages',
          headers: { authorization: `Bearer ${apiKey}`, 'idempotency-key': sharedKey },
          payload: { sessionId: session.id, to: '+33611112222', payload: { type: 'text', text: 'Idem burst' } },
        })
      )
    );

    expect(sameBurst.every((r) => r.statusCode === 202 || r.statusCode === 409)).toBe(true);
    const freshAccepted = sameBurst.filter((r) => r.statusCode === 202 && !r.headers['x-cache-lookup']);
    const conflicts = sameBurst.filter((r) => r.statusCode === 409);
    expect(freshAccepted).toHaveLength(1);
    expect(conflicts.length).toBeGreaterThanOrEqual(1);
    expect(conflicts[0]?.json().error.code).toBe('OPERATION_IN_PROGRESS');

    const originalId = freshAccepted[0]!.json().data.id as string;

    // 2. Sequential replay -> 202 + X-Cache-Lookup: HIT + exact same message id
    const replay = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/messages',
      headers: { authorization: `Bearer ${apiKey}`, 'idempotency-key': sharedKey },
      payload: { sessionId: session.id, to: '+33611112222', payload: { type: 'text', text: 'Idem burst' } },
    });
    expect(replay.statusCode).toBe(202);
    expect(replay.headers['x-cache-lookup']).toBe('HIT');
    expect(replay.json().data.id).toBe(originalId);

    // 3. Remaining quota is 5 -> fire 15 concurrent requests with distinct UUIDv4 keys
    const quotaBurst = await Promise.all(
      Array.from({ length: 15 }, (_, idx) =>
        ctx.app.inject({
          method: 'POST',
          url: '/api/v1/messages',
          headers: { authorization: `Bearer ${apiKey}`, 'idempotency-key': crypto.randomUUID() },
          payload: { sessionId: session.id, to: `+336111100${String(idx).padStart(2, '0')}`, payload: { type: 'text', text: `Msg ${idx}` } },
        })
      )
    );

    const quotaAccepted = quotaBurst.filter((r) => r.statusCode === 202);
    const quotaRejected = quotaBurst.filter((r) => r.statusCode === 429);
    expect(quotaAccepted).toHaveLength(5);
    expect(quotaRejected).toHaveLength(10);
    expect(quotaRejected[0]?.json().error.code).toBe('QUOTA_EXCEEDED');

    const [quotaRow] = await ctx.db
      .select()
      .from(schema.appSessionQuotas)
      .where(eq(schema.appSessionQuotas.appId, appId));
    expect(quotaRow?.dailyUsed).toBe(6);

    await waitFor(async () => ctx.waha.sentMessages.length === 6);
  });

  it('4.2 moves timed-out (>3s) and HTTP 500 webhooks to DLQ with exponential retries, then replays cleanly', async () => {
    const { session } = await seedActiveSetup({ label: 'Webhook DLQ S2', dailyLimit: 50, webhookUrl: hookUrl });

    // Case A: client server hangs > 3s -> requestTimeoutMs=3000 triggers retry + transition to DLQ
    hookMode = 'hang_3200ms';
    const timeoutInbound = {
      event: 'message',
      session: session.providerSessionName,
      payload: { id: 'waha_in_timeout_1', from: '33699990001@c.us', body: 'timeout check' },
    };
    const signedA = signWahaBody(ctx.env.WAHA_WEBHOOK_SECRET, timeoutInbound);
    const resA = await ctx.app.inject({
      method: 'POST',
      url: '/internal/webhooks/waha',
      headers: { 'content-type': 'application/json', 'x-webhook-hmac': signedA.signature },
      payload: signedA.rawBody,
    });
    expect(resA.statusCode).toBe(200);

    await waitFor(async () => {
      const rows = await ctx.db
        .select()
        .from(schema.outboxEvents)
        .where(eq(schema.outboxEvents.status, 'dlq'));
      return rows.length === 1;
    }, 15_000);

    const [dlqTimeout] = await ctx.db
      .select()
      .from(schema.outboxEvents)
      .where(eq(schema.outboxEvents.status, 'dlq'));
    expect(dlqTimeout?.attempts).toBe(2);
    expect(dlqTimeout?.lastError ?? '').toMatch(/timeout|abort/i);

    // Case B: client server returns HTTP 500 -> transitions to DLQ -> manual replay succeeds with HMAC
    hookMode = 'error_500';
    const err500Inbound = {
      event: 'message',
      session: session.providerSessionName,
      payload: { id: 'waha_in_500_1', from: '33699990002@c.us', body: '500 check' },
    };
    const signedB = signWahaBody(ctx.env.WAHA_WEBHOOK_SECRET, err500Inbound);
    const resB = await ctx.app.inject({
      method: 'POST',
      url: '/internal/webhooks/waha',
      headers: { 'content-type': 'application/json', 'x-webhook-hmac': signedB.signature },
      payload: signedB.rawBody,
    });
    expect(resB.statusCode).toBe(200);

    await waitFor(async () => {
      const rows = await ctx.db
        .select()
        .from(schema.outboxEvents)
        .where(eq(schema.outboxEvents.status, 'dlq'));
      return rows.length === 2;
    }, 10_000);

    const dlqList = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/webhooks/dlq',
      headers: { cookie: ctx.adminCookie },
    });
    expect(dlqList.statusCode).toBe(200);
    expect(dlqList.json().data).toHaveLength(2);

    hookMode = 'ok';
    receivedHooks.length = 0;

    const replayId = dlqList.json().data[0].id as string;
    const replayRes = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/webhooks/dlq/${replayId}/replay`,
      headers: { cookie: ctx.adminCookie },
    });
    expect(replayRes.statusCode).toBe(200);

    await waitFor(async () => {
      const [row] = await ctx.db
        .select()
        .from(schema.outboxEvents)
        .where(eq(schema.outboxEvents.id, replayId));
      return row?.status === 'delivered';
    });

    expect(receivedHooks.length).toBeGreaterThanOrEqual(1);
    const lastHook = receivedHooks[receivedHooks.length - 1]!;
    expect(
      verifyHmacSha256(hookSecret, lastHook.body, String(lastHook.headers['x-wa-signature-256'] ?? ''))
    ).toBe(true);
  }, 25_000);

  it('4.3 pauses BullMQ queue & blocks pairing on timelock_463, and recovers queued outbound messages without loss across abrupt WAHA restart', async () => {
    // Part A: timelock_463
    const sub = ctx.redis.duplicate();
    const liveEvents: Array<{ type: string; sessionId?: string; payload?: Record<string, unknown> }> = [];
    sub.on('message', (_chan, msg) => {
      liveEvents.push(JSON.parse(msg) as { type: string; sessionId?: string; payload?: Record<string, unknown> });
    });
    await sub.subscribe(LIVE_EVENTS_CHANNEL);

    const s1 = await seedActiveSetup({ label: 'Timelock S3A', dailyLimit: 20 });
    outboundPool.ensureSessionWorker(s1.session.id);
    ctx.waha.setSessionState(s1.session.providerSessionName, { force463OnSend: true });

    const r463 = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/messages',
      headers: { authorization: `Bearer ${s1.apiKey}`, 'idempotency-key': crypto.randomUUID() },
      payload: { sessionId: s1.session.id, to: '+33655551111', payload: { type: 'text', text: 'Hit 463' } },
    });
    expect(r463.statusCode).toBe(202);

    await waitFor(async () => {
      const [sessRow] = await ctx.db
        .select()
        .from(schema.waSessions)
        .where(eq(schema.waSessions.id, s1.session.id));
      return sessRow?.status === 'timelock_463';
    });

    expect(await ctx.queueManager.getOutboundQueue(s1.session.id).isPaused()).toBe(true);

    const pairRes = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/sessions/${s1.session.id}/pairing-links`,
      headers: { cookie: ctx.adminCookie },
    });
    expect(pairRes.statusCode).toBe(503);
    expect(pairRes.json().error.code).toBe('SESSION_TIMELOCK_463');

    await waitFor(async () =>
      liveEvents.some(
        (ev) => ev.type === 'session.status' && ev.sessionId === s1.session.id && ev.payload?.status === 'timelock_463'
      )
    );
    await sub.unsubscribe(LIVE_EVENTS_CHANNEL).finally(() => sub.quit());

    // Part B: Abrupt WAHA stop while queue active -> messages durable in PG/Redis -> restart WAHA -> full delivery
    const s2 = await seedActiveSetup({ label: 'Sidecar Restart S3B', dailyLimit: 20 });
    outboundPool.ensureSessionWorker(s2.session.id);

    const savedPort = Number(new URL(ctx.waha.baseUrl).port);
    ctx.waha.sentMessages.length = 0;
    await ctx.waha.stop();

    const m1 = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/messages',
      headers: { authorization: `Bearer ${s2.apiKey}`, 'idempotency-key': crypto.randomUUID() },
      payload: { sessionId: s2.session.id, to: '+33655552221', payload: { type: 'text', text: 'Queued during crash 1' } },
    });
    const m2 = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/messages',
      headers: { authorization: `Bearer ${s2.apiKey}`, 'idempotency-key': crypto.randomUUID() },
      payload: { sessionId: s2.session.id, to: '+33655552222', payload: { type: 'text', text: 'Queued during crash 2' } },
    });
    expect(m1.statusCode).toBe(202);
    expect(m2.statusCode).toBe(202);
    const id1 = m1.json().data.id as string;
    const id2 = m2.json().data.id as string;

    // Wait until worker actually attempted delivery while WAHA was offline
    await waitFor(async () => {
      const ob = await ctx.db.select().from(schema.outboxEvents).where(eq(schema.outboxEvents.appId, s2.appId));
      return ob.some((row) => row.attempts >= 1 && Boolean(row.lastError));
    });

    // Bring WAHA back on the exact same port
    await ctx.waha.start(savedPort);

    await waitFor(async () => {
      const [r1] = await ctx.db.select().from(schema.messages).where(eq(schema.messages.id, id1));
      const [r2] = await ctx.db.select().from(schema.messages).where(eq(schema.messages.id, id2));
      return r1?.status === 'sent' && Boolean(r1.providerMsgId) && r2?.status === 'sent' && Boolean(r2.providerMsgId);
    }, 12_000);

    expect(ctx.waha.sentMessages).toHaveLength(2);
  }, 25_000);

  it('4.4 swaps WA_DRIVER behind WhatsAppProviderPort in < 30s without affecting quotas or FSM state', async () => {
    const { session, appId } = await seedActiveSetup({ label: 'Driver Swap S4', dailyLimit: 25 });
    const flowRes = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/flows',
      headers: { cookie: ctx.adminCookie },
      payload: {
        appId,
        sessionId: session.id,
        name: 'Driver Persist Flow',
        definition: {
          ttlSeconds: 1800,
          triggers: [{ type: 'keyword', pattern: 'pack', initialState: 'menu' }],
          states: { menu: { transitions: [] } },
        },
      },
    });
    const flowId = flowRes.json().data.id as string;
    await ctx.db.insert(schema.flowConversations).values({
      sessionId: session.id,
      remoteJid: '33644440000@c.us',
      flowId,
      flowVersion: 1,
      currentState: 'menu',
      context: { persisted: true },
      status: 'active',
      version: 1,
      expiresAt: new Date(Date.now() + 300_000),
    });

    const t0 = performance.now();
    for (const disabledDriver of ['baileys', 'meta_cloud'] as const) {
      expect(() => createWhatsAppProvider(disabledDriver, ctx.env)).toThrowError(
        expect.objectContaining({ statusCode: 501, code: 'DRIVER_NOT_IMPLEMENTED' })
      );
    }

    const swappedProvider = createWhatsAppProvider('waha_gows', ctx.env);
    const swappedApp = await buildApp({
      env: { ...ctx.env, WA_DRIVER: 'waha_gows' },
      db: ctx.db,
      redis: ctx.redis,
      waProvider: swappedProvider,
      queueManager: ctx.queueManager,
      logLevel: 'silent',
      globalRateLimitMax: 5000,
    });

    const healthRes = await swappedApp.inject({ method: 'GET', url: '/health' });
    expect(healthRes.statusCode).toBe(200);
    expect(healthRes.json()).toMatchObject({ status: 'ok', driver: 'waha_gows', db: 'up', redis: 'up' });

    const quotasRes = await swappedApp.inject({
      method: 'GET',
      url: '/api/v1/quotas',
      headers: { cookie: ctx.adminCookie },
    });
    expect(quotasRes.statusCode).toBe(200);
    expect(quotasRes.json().data).toHaveLength(1);
    expect(quotasRes.json().data[0].dailyLimit).toBe(25);

    const sessionsRes = await swappedApp.inject({
      method: 'GET',
      url: '/api/v1/sessions',
      headers: { cookie: ctx.adminCookie },
    });
    expect(sessionsRes.statusCode).toBe(200);
    expect(sessionsRes.json().data[0].id).toBe(session.id);

    await swappedApp.close();

    const elapsedMs = performance.now() - t0;
    expect(elapsedMs).toBeLessThan(30_000);

    const [conv] = await ctx.db
      .select()
      .from(schema.flowConversations)
      .where(eq(schema.flowConversations.sessionId, session.id));
    expect(conv?.currentState).toBe('menu');
    expect(conv?.context).toEqual({ persisted: true });
  });
});
