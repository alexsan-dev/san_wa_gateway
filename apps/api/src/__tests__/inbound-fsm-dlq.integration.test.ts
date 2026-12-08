import crypto from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { FsmOrchestratorService } from '../application/flows/fsm-orchestrator.service.js';
import { createWhatsAppProvider } from '../infrastructure/adapters/whatsapp/driver.factory.js';
import { verifyHmacSha256 } from '../infrastructure/crypto/secrets.js';
import { schema } from '../infrastructure/db/client.js';
import { OutboundWorkerPool } from '../infrastructure/workers/outbound.worker.js';
import { WebhookOutboxWorker } from '../infrastructure/workers/webhook-outbox.worker.js';
import { createIntegrationTestContext, type IntegrationTestContext } from './helpers/test-context.js';
import { signWahaBody } from './helpers/waha-test-server.js';

async function waitFor(fn: () => Promise<boolean>, timeoutMs = 8000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await fn()) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`waitFor timed out after ${timeoutMs}ms`);
}

describe('Inbound Webhook, Dedup, Poll getMessage Store, FSM Optimistic Lock & DLQ (Real PG18 + Redis 8)', () => {
  let ctx: IntegrationTestContext;
  let outboundPool: OutboundWorkerPool;
  let webhookWorker: WebhookOutboxWorker;
  let clientServer: http.Server;
  let clientUrl: string;
  let failWebhook = false;
  const webhookSecret = 'client_app_webhook_secret_32chars';
  const receivedClientWebhooks: Array<{ headers: http.IncomingHttpHeaders; body: string }> = [];

  beforeAll(async () => {
    ctx = await createIntegrationTestContext();
    const waProvider = createWhatsAppProvider('waha_gows', ctx.env);
    outboundPool = new OutboundWorkerPool(ctx.db, ctx.redis, ctx.env.REDIS_URL, waProvider, ctx.queueManager, true);
    webhookWorker = new WebhookOutboxWorker(ctx.db, ctx.redis, ctx.env.REDIS_URL, ctx.queueManager, {
      encryptionKey: ctx.env.ENCRYPTION_KEY,
      maxAttempts: 3,
      baseBackoffMs: 60,
      requestTimeoutMs: 1000,
    });
    webhookWorker.start(200);

    clientServer = http.createServer(async (req, res) => {
      const chunks: Buffer[] = [];
      for await (const c of req) chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c));
      const raw = Buffer.concat(chunks).toString('utf8');
      receivedClientWebhooks.push({ headers: req.headers, body: raw });
      if (failWebhook) {
        res.writeHead(500);
        res.end('fail');
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
    });
    await new Promise<void>((resolve) => clientServer.listen(0, '127.0.0.1', () => resolve()));
    clientUrl = `http://127.0.0.1:${(clientServer.address() as AddressInfo).port}/hook`;
  });

  beforeEach(async () => {
    await outboundPool.closeAll();
    await ctx.resetState();
    receivedClientWebhooks.length = 0;
    failWebhook = false;
  });

  afterAll(async () => {
    await outboundPool.closeAll();
    await webhookWorker.close();
    await new Promise<void>((resolve) => clientServer.close(() => resolve()));
    await ctx.close();
  });

  async function setupSessionAppAndPackFlow() {
    const sessRes = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/sessions',
      headers: { cookie: ctx.adminCookie },
      payload: { label: 'FSM Session' },
    });
    const session = sessRes.json().data as { id: string; providerSessionName: string };
    await ctx.app.inject({
      method: 'PATCH',
      url: `/api/v1/sessions/${session.id}`,
      headers: { cookie: ctx.adminCookie },
      payload: { status: 'active' },
    });
    outboundPool.ensureSessionWorker(session.id);

    const appRes = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/apps',
      headers: { cookie: ctx.adminCookie },
      payload: {
        name: 'CRM Client App',
        webhookUrl: clientUrl,
        webhookSecret,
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
      payload: { dailyLimit: 50, monthlyLimit: 500, perMinuteLimit: 50 },
    });

    const flowRes = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/flows',
      headers: { cookie: ctx.adminCookie },
      payload: {
        appId,
        sessionId: session.id,
        name: 'Pack Order Flow',
        definition: {
          ttlSeconds: 1800,
          triggers: [{ type: 'keyword', pattern: 'pack', initialState: 'menu' }],
          states: {
            menu: {
              onEnter: [
                {
                  type: 'reply_menu',
                  header: 'Offres',
                  body: 'Choisissez :',
                  items: [
                    { number: 1, label: 'Starter' },
                    { number: 2, label: 'Pro' },
                  ],
                },
              ],
              transitions: [
                {
                  on: 'menu_choice',
                  match: '1',
                  nextState: 'create_order',
                  actions: [
                    { type: 'webhook_call', event: 'order.init', timeoutMs: 1500 },
                  ],
                },
              ],
            },
            create_order: {
              transitions: [
                {
                  on: 'webhook_ok',
                  nextState: 'completed',
                  actions: [
                    { type: 'reply_text', text: 'Commande confirmee via CRM!' },
                    { type: 'end' },
                  ],
                },
                {
                  on: 'webhook_error',
                  nextState: 'menu',
                  actions: [{ type: 'reply_text', text: 'Service indisponible.' }],
                },
              ],
            },
            completed: { transitions: [] },
          },
        },
      },
    });
    expect(flowRes.statusCode).toBe(201);
    return { session, appId, apiKey };
  }

  it('rejects invalid HMAC, deduplicates inbound, drives "pack" FSM + webhook_call HMAC + poll.vote getMessage', async () => {
    const { session, apiKey } = await setupSessionAppAndPackFlow();

    // 1. Invalid HMAC -> 401 INVALID_WEBHOOK_SIGNATURE
    const badRes = await ctx.app.inject({
      method: 'POST',
      url: '/internal/webhooks/waha',
      headers: { 'x-webhook-hmac': '0'.repeat(64) },
      payload: {
        event: 'message',
        session: session.providerSessionName,
        payload: { id: 'msg_1', from: '33688889999@c.us', body: 'pack' },
      },
    });
    expect(badRes.statusCode).toBe(401);
    expect(badRes.json().error.code).toBe('INVALID_WEBHOOK_SIGNATURE');

    // 2. Valid inbound "pack" -> inserts once, deduplicates retry
    const inboundBody = {
      event: 'message',
      session: session.providerSessionName,
      payload: { id: 'wa_in_pack_1', from: '33688889999@c.us', body: 'Je veux votre pack' },
    };
    const signed1 = signWahaBody(ctx.env.WAHA_WEBHOOK_SECRET, inboundBody);

    const okIn1 = await ctx.app.inject({
      method: 'POST',
      url: '/internal/webhooks/waha',
      headers: { 'content-type': 'application/json', 'x-webhook-hmac': signed1.signature },
      payload: signed1.rawBody,
    });
    expect(okIn1.statusCode).toBe(200);
    expect(okIn1.json().data.deduplicated).toBe(false);

    const dupIn = await ctx.app.inject({
      method: 'POST',
      url: '/internal/webhooks/waha',
      headers: { 'content-type': 'application/json', 'x-webhook-hmac': signed1.signature },
      payload: signed1.rawBody,
    });
    expect(dupIn.statusCode).toBe(200);
    expect(dupIn.json().data.deduplicated).toBe(true);

    // Menu reply queued & sent via Anti-Ban worker + client webhook received with valid X-WA-Signature-256
    await waitFor(async () => ctx.waha.sentMessages.length >= 1 && receivedClientWebhooks.length >= 1);
    expect(String(ctx.waha.sentMessages[0]?.body.text)).toContain('1. *Starter*');
    expect(
      verifyHmacSha256(
        webhookSecret,
        receivedClientWebhooks[0]!.body,
        String(receivedClientWebhooks[0]!.headers['x-wa-signature-256'] ?? '')
      )
    ).toBe(true);

    // 3. User replies "1" -> FSM transitions menu -> create_order -> webhook_call(order.init) -> completed + reply_text
    const choiceBody = {
      event: 'message',
      session: session.providerSessionName,
      payload: { id: 'wa_in_choice_1', from: '33688889999@c.us', body: '1' },
    };
    const signed2 = signWahaBody(ctx.env.WAHA_WEBHOOK_SECRET, choiceBody);
    const choiceRes = await ctx.app.inject({
      method: 'POST',
      url: '/internal/webhooks/waha',
      headers: { 'content-type': 'application/json', 'x-webhook-hmac': signed2.signature },
      payload: signed2.rawBody,
    });
    expect(choiceRes.statusCode).toBe(200);

    await waitFor(
      async () =>
        ctx.waha.sentMessages.some((m) => String(m.body.text).includes('Commande confirmee via CRM!'))
    );

    const convs = await ctx.db
      .select()
      .from(schema.flowConversations)
      .where(eq(schema.flowConversations.sessionId, session.id));
    expect(convs[0]?.status).toBe('completed');
    expect(convs[0]?.version).toBeGreaterThanOrEqual(3);

    // 4. Send a native poll + verify poll.vote resolves original question from PostgreSQL getMessage store
    const pollMsgRes = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/messages',
      headers: {
        authorization: `Bearer ${apiKey}`,
        'idempotency-key': crypto.randomUUID(),
      },
      payload: {
        sessionId: session.id,
        to: '+33677776666',
        payload: {
          type: 'poll',
          question: 'Votre formule preferee ?',
          options: ['Starter', 'Business'],
          selectableCount: 1,
        },
      },
    });
    expect(pollMsgRes.statusCode).toBe(202);
    const pollMsgId = pollMsgRes.json().data.id as string;

    await waitFor(async () => {
      const [row] = await ctx.db.select().from(schema.messages).where(eq(schema.messages.id, pollMsgId));
      return Boolean(row?.providerMsgId);
    });
    const [pollRow] = await ctx.db.select().from(schema.messages).where(eq(schema.messages.id, pollMsgId));

    const voteBody = {
      event: 'poll.vote',
      session: session.providerSessionName,
      payload: {
        id: 'vote_1',
        from: '33677776666@c.us',
        pollProviderMsgId: pollRow!.providerMsgId,
        vote: { selectedOptions: ['Business'] },
      },
    };
    const signedVote = signWahaBody(ctx.env.WAHA_WEBHOOK_SECRET, voteBody);
    const voteRes = await ctx.app.inject({
      method: 'POST',
      url: '/internal/webhooks/waha',
      headers: { 'content-type': 'application/json', 'x-webhook-hmac': signedVote.signature },
      payload: signedVote.rawBody,
    });
    expect(voteRes.statusCode).toBe(200);

    await waitFor(async () =>
      receivedClientWebhooks.some((w) => w.body.includes('Votre formule preferee ?'))
    );
  });

  it('prevents lost updates via FSM optimistic locking and handles Outbox -> DLQ -> manual replay', async () => {
    const { session, appId } = await setupSessionAppAndPackFlow();
    const fsm = new FsmOrchestratorService(ctx.db, ctx.redis, ctx.queueManager, ctx.env.ENCRYPTION_KEY);

    // Seed an active conversation at version 1 and verify stale version fails optimistic lock
    const [flow] = await ctx.db.select().from(schema.flows).where(eq(schema.flows.appId, appId));
    const [conv] = await ctx.db
      .insert(schema.flowConversations)
      .values({
        sessionId: session.id,
        remoteJid: '33644445555@c.us',
        flowId: flow!.id,
        flowVersion: 1,
        currentState: 'menu',
        context: {},
        status: 'active',
        version: 1,
        expiresAt: new Date(Date.now() + 600_000),
      })
      .returning();

    const [win1, win2] = await Promise.all([
      fsm.tryOptimisticTransition(conv!.id, 1, 'create_order', 'active', { a: 1 }, new Date(Date.now() + 60_000)),
      fsm.tryOptimisticTransition(conv!.id, 1, 'completed', 'completed', { b: 2 }, new Date(Date.now() + 60_000)),
    ]);
    expect([win1, win2].sort()).toEqual([false, true]);

    // Simulate client webhook 500 -> automatic retries -> DLQ -> manual replay success
    failWebhook = true;
    const inboundBody = {
      event: 'message',
      session: session.providerSessionName,
      payload: { id: 'wa_in_dlq_1', from: '33610101010@c.us', body: 'hello world' },
    };
    const signed = signWahaBody(ctx.env.WAHA_WEBHOOK_SECRET, inboundBody);
    await ctx.app.inject({
      method: 'POST',
      url: '/internal/webhooks/waha',
      headers: { 'content-type': 'application/json', 'x-webhook-hmac': signed.signature },
      payload: signed.rawBody,
    });

    await waitFor(async () => {
      const dlqRes = await ctx.app.inject({
        method: 'GET',
        url: '/api/v1/webhooks/dlq',
        headers: { cookie: ctx.adminCookie },
      });
      return dlqRes.json().data.length > 0;
    });

    const dlqList = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/webhooks/dlq',
      headers: { cookie: ctx.adminCookie },
    });
    const dlqId = dlqList.json().data[0].id as string;

    // Fix client server and trigger manual replay
    failWebhook = false;
    const replayRes = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/webhooks/dlq/${dlqId}/replay`,
      headers: { cookie: ctx.adminCookie },
    });
    expect(replayRes.statusCode).toBe(200);
    expect(replayRes.json().data.status).toBe('pending');

    await waitFor(async () => {
      const [row] = await ctx.db
        .select()
        .from(schema.outboxEvents)
        .where(eq(schema.outboxEvents.id, dlqId));
      return row?.status === 'delivered';
    });
  });
});
