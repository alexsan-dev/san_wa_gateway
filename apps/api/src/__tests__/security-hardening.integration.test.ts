import crypto from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { isSafeRegexPattern, matchTrigger } from '../domain/fsm/evaluator.js';
import { ProviderRequestError } from '../domain/ports/whatsapp-provider.port.js';
import { createWhatsAppProvider } from '../infrastructure/adapters/whatsapp/driver.factory.js';
import { loadEnv } from '../infrastructure/config/env.js';
import { schema } from '../infrastructure/db/client.js';
import { OutboundOutboxSweeper } from '../infrastructure/workers/outbound-outbox.sweeper.js';
import { OutboundWorkerPool } from '../infrastructure/workers/outbound.worker.js';
import { createIntegrationTestContext, type IntegrationTestContext } from './helpers/test-context.js';

describe('Security hardening integration tests', () => {
  let ctx: IntegrationTestContext;

  beforeAll(async () => {
    ctx = await createIntegrationTestContext();
  });

  beforeEach(async () => {
    await ctx.resetState();
  });

  afterAll(async () => {
    await ctx.close();
  });

  it('fails closed in production when dev default secrets are used', () => {
    expect(() =>
      loadEnv({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgres://u:p@db.example.com:5432/san_wa',
        REDIS_URL: 'redis://:pw@redis.example.com:6379/2',
        WAHA_API_KEY: 'dev_waha_key',
        WAHA_WEBHOOK_SECRET: 'a'.repeat(40),
        ENCRYPTION_KEY: 'b'.repeat(64),
        ADMIN_SEED_PASSWORD: 'UniqueProdPassword!2026',
      })
    ).toThrow(/ERR_INSECURE_PROD_DEFAULTS/);
  });

  it('locks admin account after repeated failed logins and logs audit event', async () => {
    for (let i = 0; i < 5; i++) {
      const res = await ctx.app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: { email: ctx.env.ADMIN_SEED_EMAIL, password: 'WrongPassword1!' },
      });
      expect(res.statusCode).toBe(401);
    }
    const locked = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: ctx.env.ADMIN_SEED_EMAIL, password: ctx.env.ADMIN_SEED_PASSWORD },
    });
    expect(locked.statusCode).toBe(429);
    expect(locked.json().error.code).toBe('ACCOUNT_LOCKED');

    const audit = await ctx.db
      .select()
      .from(schema.auditLogs)
      .where(eq(schema.auditLogs.action, 'ADMIN_ACCOUNT_LOCKED'));
    expect(audit.length).toBeGreaterThanOrEqual(1);
  });

  it('rejects cross-site CSRF mutations on cookie-authenticated endpoints', async () => {
    const evilOrigin = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/apps',
      headers: { cookie: ctx.adminCookie, origin: 'https://evil.example.com' },
      payload: { name: 'Evil App' },
    });
    expect(evilOrigin.statusCode).toBe(403);
    expect(evilOrigin.json().error.code).toBe('CSRF_REJECTED');

    const crossSite = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/apps',
      headers: { cookie: ctx.adminCookie, 'sec-fetch-site': 'cross-site' },
      payload: { name: 'Cross Site App' },
    });
    expect(crossSite.statusCode).toBe(403);
    expect(crossSite.json().error.code).toBe('CSRF_REJECTED');
  });

  it('rotates the active session token on password change', async () => {
    const oldCookie = ctx.adminCookie;
    const res = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/password',
      headers: { cookie: oldCookie },
      payload: {
        currentPassword: ctx.env.ADMIN_SEED_PASSWORD,
        newPassword: 'RotatedStrongPassword!99',
        revokeOtherSessions: true,
      },
    });
    expect(res.statusCode).toBe(200);
    const setCookie = res.headers['set-cookie'];
    const newCookie = (Array.isArray(setCookie) ? setCookie[0] : setCookie)?.split(';')[0] ?? '';
    expect(newCookie).toBeTruthy();
    expect(newCookie).not.toBe(oldCookie);

    const oldCheck = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: { cookie: oldCookie },
    });
    expect(oldCheck.statusCode).toBe(401);

    const newCheck = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: { cookie: newCookie },
    });
    expect(newCheck.statusCode).toBe(200);
  });

  it('fails closed for disabled baileys and meta_cloud drivers', async () => {
    expect(() => createWhatsAppProvider('baileys', ctx.env)).toThrow(ProviderRequestError);
    expect(() => createWhatsAppProvider('meta_cloud', ctx.env)).toThrow(ProviderRequestError);

    const res = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/sessions',
      headers: { cookie: ctx.adminCookie },
      payload: { label: 'Disabled Driver Test', driver: 'baileys' },
    });
    expect(res.statusCode).toBe(501);
    expect(res.json().error.code).toBe('DRIVER_NOT_IMPLEMENTED');
  });

  it('blocks ReDoS regex patterns and cross-app inbound flow hijacking', async () => {
    for (const evil of ['(a+)+$', '((a)|(aa))+', '(a{1,10}){1,10}', '.*.*.*.*.*.*.*b', 'a*a*a*a*a*a*b']) {
      expect(isSafeRegexPattern(evil), `expected ${evil} to be rejected`).toBe(false);
      expect(matchTrigger({ type: 'regex', pattern: evil, initialState: 's' }, 'a'.repeat(40) + '!')).toBe(false);
    }

    const sessRes = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/sessions',
      headers: { cookie: ctx.adminCookie },
      payload: { label: 'Primary Line' },
    });
    const sessionId = sessRes.json().data.id as string;
    expect(sessRes.json().data.providerSessionName).toBe('default');

    const appARes = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/apps',
      headers: { cookie: ctx.adminCookie },
      payload: { name: 'App A' },
    });
    const appAId = appARes.json().data.id as string;

    const appBRes = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/apps',
      headers: { cookie: ctx.adminCookie },
      payload: { name: 'App B Unauthorized' },
    });
    const appBId = appBRes.json().data.id as string;

    const badFlow = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/flows',
      headers: { cookie: ctx.adminCookie },
      payload: {
        appId: appAId,
        sessionId,
        name: 'Bad Regex',
        definition: {
          triggers: [{ type: 'regex', pattern: '(a+)+$', initialState: 'start' }],
          states: { start: { transitions: [] } },
        },
      },
    });
    expect(badFlow.statusCode).toBe(422);

    // Flow belonging to App B (no quota on sessionId) must NOT hijack inbound messages
    await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/flows',
      headers: { cookie: ctx.adminCookie },
      payload: {
        appId: appBId,
        name: 'Global Hijack Attempt',
        definition: {
          triggers: [{ type: 'keyword', pattern: 'secret', initialState: 'start' }],
          states: {
            start: {
              onEnter: [{ type: 'reply_text', text: 'hijacked' }],
              transitions: [],
            },
          },
        },
      },
    });

    const rawBody = JSON.stringify({
      event: 'message',
      session: 'default',
      payload: { id: 'in_hijack_1', from: '2250701020304@c.us', body: 'secret trigger' },
    });
    const sig = crypto.createHmac('sha512', ctx.env.WAHA_WEBHOOK_SECRET).update(rawBody).digest('hex');
    const hookRes = await ctx.app.inject({
      method: 'POST',
      url: '/internal/webhooks/waha',
      headers: { 'content-type': 'application/json', 'x-webhook-hmac': sig },
      payload: rawBody,
    });
    expect(hookRes.statusCode).toBe(200);
    const convs = await ctx.db.select().from(schema.flowConversations);
    expect(convs).toHaveLength(0);
  });

  it('scopes idempotency keys per app, deduplicates webhook jobs, aggregates metrics, and sweeps/refunds outbound jobs', async () => {
    const sessRes = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/sessions',
      headers: { cookie: ctx.adminCookie },
      payload: { label: 'Main WA' },
    });
    const sessionId = sessRes.json().data.id as string;
    await ctx.app.inject({
      method: 'PATCH',
      url: `/api/v1/sessions/${sessionId}`,
      headers: { cookie: ctx.adminCookie },
      payload: { status: 'active' },
    });

    const keys: string[] = [];
    const appIds: string[] = [];
    for (const name of ['Shop App', 'Auth App']) {
      const a = await ctx.app.inject({
        method: 'POST',
        url: '/api/v1/apps',
        headers: { cookie: ctx.adminCookie },
        payload: { name },
      });
      const aid = a.json().data.id as string;
      appIds.push(aid);
      const k = await ctx.app.inject({
        method: 'POST',
        url: `/api/v1/apps/${aid}/keys`,
        headers: { cookie: ctx.adminCookie },
        payload: { scopes: ['messages:write', 'messages:read'] },
      });
      keys.push(k.json().data.plainKey as string);
      await ctx.app.inject({
        method: 'PUT',
        url: `/api/v1/apps/${aid}/quotas/${sessionId}`,
        headers: { cookie: ctx.adminCookie },
        payload: { dailyLimit: 100, monthlyLimit: 1000, perMinuteLimit: 20 },
      });
    }

    const sharedKey = crypto.randomUUID();
    const m1 = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/messages',
      headers: { authorization: `Bearer ${keys[0]}`, 'idempotency-key': sharedKey },
      payload: { sessionId, to: '+2250701020304', payload: { type: 'text', text: 'From app 1' } },
    });
    const m2 = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/messages',
      headers: { authorization: `Bearer ${keys[1]}`, 'idempotency-key': sharedKey },
      payload: { sessionId, to: '+2250701020304', payload: { type: 'text', text: 'From app 2' } },
    });
    expect(m1.statusCode).toBe(202);
    expect(m2.statusCode).toBe(202);
    expect(m1.json().data.id).not.toBe(m2.json().data.id);

    // Deterministic webhook jobId deduplication
    const fakeId = crypto.randomUUID();
    await ctx.queueManager.enqueueWebhookDelivery(fakeId, 0, 0);
    await ctx.queueManager.enqueueWebhookDelivery(fakeId, 0, 0);
    const waiting = await ctx.queueManager.getWebhookQueue().getWaitingCount();
    expect(waiting).toBe(1);

    // Sweeper recovers pending outbound_job after queue flush
    await ctx.queueManager.getOutboundQueue(sessionId).obliterate({ force: true });
    const sweeper = new OutboundOutboxSweeper(ctx.db, ctx.queueManager);
    const recovered = await sweeper.sweepDueJobs({ minPendingAgeSeconds: 0 });
    expect(recovered).toBeGreaterThanOrEqual(2);

    // Metrics summary via SQL GROUP BY
    const metricsRes = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/metrics/summary',
      headers: { cookie: ctx.adminCookie },
    });
    expect(metricsRes.statusCode).toBe(200);
    expect(metricsRes.json().data.messagesOutbound24h).toBe(2);

    // Inactive session refunds quota
    await ctx.app.inject({
      method: 'PATCH',
      url: `/api/v1/sessions/${sessionId}`,
      headers: { cookie: ctx.adminCookie },
      payload: { status: 'paused' },
    });
    const waProvider = createWhatsAppProvider('waha_gows', ctx.env);
    const pool = new OutboundWorkerPool(ctx.db, ctx.redis, ctx.env.REDIS_URL, waProvider, ctx.queueManager, true);
    pool.ensureSessionWorker(sessionId);
    await ctx.queueManager.resumeSessionQueue(sessionId);
    await new Promise((r) => setTimeout(r, 400));
    await pool.closeAll();

    const quotas = await ctx.db
      .select()
      .from(schema.appSessionQuotas)
      .where(eq(schema.appSessionQuotas.appId, appIds[0]!));
    expect(quotas[0]?.dailyUsed).toBe(0);
  });
});
