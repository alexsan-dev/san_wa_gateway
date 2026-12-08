import crypto from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createWhatsAppProvider } from '../infrastructure/adapters/whatsapp/driver.factory.js';
import { schema } from '../infrastructure/db/client.js';
import { OutboundWorkerPool } from '../infrastructure/workers/outbound.worker.js';
import { createIntegrationTestContext, type IntegrationTestContext } from './helpers/test-context.js';

async function waitFor(fn: () => Promise<boolean>, timeoutMs = 6000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await fn()) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`waitFor timed out after ${timeoutMs}ms`);
}

describe('Outbound Messaging, Anti-Ban Worker, Quotas & Idempotency (Real PG18 + Redis 8 + BullMQ)', () => {
  let ctx: IntegrationTestContext;
  let workerPool: OutboundWorkerPool;

  beforeAll(async () => {
    ctx = await createIntegrationTestContext();
    const waProvider = createWhatsAppProvider('waha_gows', ctx.env);
    workerPool = new OutboundWorkerPool(
      ctx.db,
      ctx.redis,
      ctx.env.REDIS_URL,
      waProvider,
      ctx.queueManager,
      true
    );
  });

  beforeEach(async () => {
    await workerPool.closeAll();
    await ctx.resetState();
  });

  afterAll(async () => {
    await workerPool.closeAll();
    await ctx.close();
  });

  async function seedActiveAppAndSession(dailyLimit = 10) {
    const sessRes = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/sessions',
      headers: { cookie: ctx.adminCookie },
      payload: { label: 'Outbound Session' },
    });
    const session = sessRes.json().data as { id: string; providerSessionName: string };
    ctx.waha.setSessionState(session.providerSessionName, { status: 'WORKING', phoneE164: '+33600001111' });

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
      payload: { name: 'Messaging App' },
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
      payload: { dailyLimit, monthlyLimit: 500, perMinuteLimit: 50 },
    });

    workerPool.ensureSessionWorker(session.id);
    return { session, appId, apiKey };
  }

  it('prevents concurrent quota overrun under parallel burst and handles Idempotency-Key HIT / 409', async () => {
    const { session, appId, apiKey } = await seedActiveAppAndSession(3);

    // 1. Concurrent Idempotency-Key collision + cached replay
    const idemKey = crypto.randomUUID();
    const sendSameKey = () =>
      ctx.app.inject({
        method: 'POST',
        url: '/api/v1/messages',
        headers: {
          authorization: `Bearer ${apiKey}`,
          'idempotency-key': idemKey,
        },
        payload: {
          sessionId: session.id,
          to: '+33612345678',
          payload: { type: 'text', text: 'Idempotent check' },
        },
      });

    const [r1, r2] = await Promise.all([sendSameKey(), sendSameKey()]);
    const statuses = [r1.statusCode, r2.statusCode].sort();
    expect(statuses).toEqual([202, 409]);

    const replay = await sendSameKey();
    expect(replay.statusCode).toBe(202);
    expect(replay.headers['x-cache-lookup']).toBe('HIT');

    // Only 1 quota slot consumed by idempotency replay + 1 message queued
    // Now fire 5 parallel requests with distinct keys while dailyLimit = 3 (remaining = 2)
    const burst = await Promise.all(
      Array.from({ length: 5 }, (_, idx) =>
        ctx.app.inject({
          method: 'POST',
          url: '/api/v1/messages',
          headers: {
            authorization: `Bearer ${apiKey}`,
            'idempotency-key': crypto.randomUUID(),
          },
          payload: {
            sessionId: session.id,
            to: `+3361234500${idx}`,
            payload: { type: 'text', text: `Burst ${idx}` },
          },
        })
      )
    );

    const accepted = burst.filter((r) => r.statusCode === 202);
    const rejectedQuota = burst.filter((r) => r.statusCode === 429);
    expect(accepted).toHaveLength(2);
    expect(rejectedQuota).toHaveLength(3);
    expect(rejectedQuota[0]?.json().error.code).toBe('QUOTA_EXCEEDED');

    const [quotaRow] = await ctx.db
      .select()
      .from(schema.appSessionQuotas)
      .where(eq(schema.appSessionQuotas.appId, appId));
    expect(quotaRow?.dailyUsed).toBe(3);

    // Wait for BullMQ Anti-Ban worker to deliver all 3 queued messages with composing presence
    await waitFor(async () => ctx.waha.sentMessages.length === 3);
    expect(ctx.waha.typingEvents.length).toBeGreaterThanOrEqual(3);
  });

  it('activates circuit breaker & auto-pauses session queue on WAHA timelock 463 error', async () => {
    const { session, apiKey } = await seedActiveAppAndSession(20);
    ctx.waha.setSessionState(session.providerSessionName, { force463OnSend: true });

    const res = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/messages',
      headers: {
        authorization: `Bearer ${apiKey}`,
        'idempotency-key': crypto.randomUUID(),
      },
      payload: {
        sessionId: session.id,
        to: '+33622223333',
        payload: { type: 'text', text: 'Trigger 463' },
      },
    });
    expect(res.statusCode).toBe(202);
    const messageId = res.json().data.id as string;

    await waitFor(async () => {
      const [row] = await ctx.db
        .select()
        .from(schema.waSessions)
        .where(eq(schema.waSessions.id, session.id));
      return row?.status === 'timelock_463';
    });

    const [msgRow] = await ctx.db
      .select()
      .from(schema.messages)
      .where(eq(schema.messages.id, messageId));
    expect(msgRow?.status).toBe('failed');

    // Subsequent API call rejects with 503 SESSION_TIMELOCK_463
    const nextRes = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/messages',
      headers: {
        authorization: `Bearer ${apiKey}`,
        'idempotency-key': crypto.randomUUID(),
      },
      payload: {
        sessionId: session.id,
        to: '+33622223333',
        payload: { type: 'text', text: 'Blocked by circuit breaker' },
      },
    });
    expect(nextRes.statusCode).toBe(503);
    expect(nextRes.json().error.code).toBe('SESSION_TIMELOCK_463');
  });
});
