import crypto from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { FsmOrchestratorService } from '../application/flows/fsm-orchestrator.service.js';
import { reconcileSessionsWithProvider } from '../application/inbound/session-status-sync.js';
import { PairingService } from '../application/pairing/pairing.service.js';
import { createWhatsAppProvider } from '../infrastructure/adapters/whatsapp/driver.factory.js';
import { computeHmac, verifyHmacSha256 } from '../infrastructure/crypto/secrets.js';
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
      allowPrivateHttp: true,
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
    const fsm = new FsmOrchestratorService(ctx.db, ctx.redis, ctx.queueManager, ctx.env.ENCRYPTION_KEY, true);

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

  it('resolves nested WAHA GOWS poll.vote across @lid/@c.us, resolves SenderAlt on message, and ignores noise events', async () => {
    const { session, apiKey } = await setupSessionAppAndPackFlow();

    const pollMsgRes = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/messages',
      headers: {
        authorization: `Bearer ${apiKey}`,
        'idempotency-key': crypto.randomUUID(),
      },
      payload: {
        sessionId: session.id,
        to: '+15550001234',
        payload: {
          type: 'poll',
          question: 'Confirm opt-in?',
          options: ['Yes', 'No'],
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

    await ctx.db
      .update(schema.messages)
      .set({ providerMsgId: 'true_15550001234@c.us_3EB0SYNTHPOLL99' })
      .where(eq(schema.messages.id, pollMsgId));

    const nestedVoteBody = JSON.stringify({
      event: 'poll.vote',
      session: session.providerSessionName,
      engine: 'GOWS',
      payload: {
        poll: {
          id: 'true_1999888777666@lid_3EB0SYNTHPOLL99',
          poll: { name: 'Confirm opt-in?' },
        },
        vote: {
          id: 'false_1999888777666@lid_VOTE99',
          from: '1999888777666@lid',
          fromMe: false,
          selectedOptions: ['Yes'],
        },
      },
    });
    const voteSig512 = computeHmac('sha512', ctx.env.WAHA_WEBHOOK_SECRET, nestedVoteBody);
    const voteRes = await ctx.app.inject({
      method: 'POST',
      url: '/internal/webhooks/waha',
      headers: {
        'content-type': 'application/json',
        'x-webhook-hmac': voteSig512,
        'x-webhook-hmac-algorithm': 'sha512',
      },
      payload: nestedVoteBody,
    });
    expect(voteRes.statusCode).toBe(200);
    expect(voteRes.json().data).toEqual({ received: true, deduplicated: false });

    const voteDupRes = await ctx.app.inject({
      method: 'POST',
      url: '/internal/webhooks/waha',
      headers: {
        'content-type': 'application/json',
        'x-webhook-hmac': voteSig512,
        'x-webhook-hmac-algorithm': 'sha512',
      },
      payload: nestedVoteBody,
    });
    expect(voteDupRes.statusCode).toBe(200);
    expect(voteDupRes.json().data).toEqual({ received: true, deduplicated: true });

    await waitFor(async () =>
      receivedClientWebhooks.some((w) => w.body.includes('"event":"poll.vote"'))
    );
    const pollWebhook = receivedClientWebhooks.find((w) => w.body.includes('"event":"poll.vote"'))!;
    expect(
      verifyHmacSha256(
        webhookSecret,
        pollWebhook.body,
        String(pollWebhook.headers['x-wa-signature-256'] ?? '')
      )
    ).toBe(true);
    const pollEnvelope = JSON.parse(pollWebhook.body) as {
      event: string;
      data: {
        fromJid: string;
        pollMessageId: string | null;
        pollQuestion: string | null;
        selectedOptions: string[];
      };
    };
    expect(pollEnvelope.data.pollMessageId).toBe(pollMsgId);
    expect(pollEnvelope.data.pollQuestion).toBe('Confirm opt-in?');
    expect(pollEnvelope.data.fromJid).toBe('15550001234@c.us');
    expect(pollEnvelope.data.selectedOptions).toEqual(['Yes']);

    const lidMsgBody = JSON.stringify({
      event: 'message',
      session: session.providerSessionName,
      payload: {
        id: 'false_1999888777666@lid_MSG_LID_01',
        from: '1999888777666@lid',
        fromMe: false,
        body: 'YES',
        _data: {
          Info: {
            ID: 'MSG_LID_01',
            Chat: '1999888777666@lid',
            SenderAlt: '15550001234@s.whatsapp.net',
            IsGroup: false,
            IsFromMe: false,
          },
        },
      },
    });
    const lidSig = computeHmac('sha512', ctx.env.WAHA_WEBHOOK_SECRET, lidMsgBody);
    const lidRes = await ctx.app.inject({
      method: 'POST',
      url: '/internal/webhooks/waha',
      headers: {
        'content-type': 'application/json',
        'x-webhook-hmac': lidSig,
        'x-webhook-hmac-algorithm': 'sha512',
      },
      payload: lidMsgBody,
    });
    expect(lidRes.statusCode).toBe(200);

    await waitFor(async () =>
      receivedClientWebhooks.some((w) => w.body.includes('"text":"YES"'))
    );
    const msgWebhook = receivedClientWebhooks.find((w) => w.body.includes('"text":"YES"'))!;
    const msgEnvelope = JSON.parse(msgWebhook.body) as {
      event: string;
      data: { fromJid: string; text: string };
    };
    expect(msgEnvelope.event).toBe('message.inbound');
    expect(msgEnvelope.data.fromJid).toBe('15550001234@c.us');
    expect(msgEnvelope.data.text).toBe('YES');

    const msgsBeforeNoise = await ctx.db.select({ id: schema.messages.id }).from(schema.messages);
    const outboxBeforeNoise = await ctx.db
      .select({ id: schema.outboxEvents.id })
      .from(schema.outboxEvents);

    const noisePayloads = [
      { event: 'message.reaction', session: session.providerSessionName, payload: { id: 'REACT_01' } },
      {
        event: 'message',
        session: session.providerSessionName,
        payload: { id: 'STATUS_01', from: 'status@broadcast', fromMe: false, body: 'story' },
      },
      {
        event: 'message',
        session: session.providerSessionName,
        payload: { id: 'NEWS_01', from: '120363000000000002@newsletter', fromMe: false, body: 'news' },
      },
      {
        event: 'message',
        session: session.providerSessionName,
        payload: { id: 'SELF_01', from: '15550001234@c.us', fromMe: true, body: 'echo' },
      },
      {
        event: 'poll.vote',
        session: session.providerSessionName,
        payload: {
          poll: { id: 'true_15550001234@c.us_3EB0SYNTHPOLL99' },
          vote: { id: 'SELF_VOTE_01', from: '15550001234@c.us', fromMe: true, selectedOptions: ['Yes'] },
        },
      },
      { event: 'poll.vote.failed', session: session.providerSessionName, payload: { id: 'VOTE_FAIL_01' } },
    ];

    for (const noise of noisePayloads) {
      const signedNoise = signWahaBody(ctx.env.WAHA_WEBHOOK_SECRET, noise);
      const res = await ctx.app.inject({
        method: 'POST',
        url: '/internal/webhooks/waha',
        headers: { 'content-type': 'application/json', 'x-webhook-hmac': signedNoise.signature },
        payload: signedNoise.rawBody,
      });
      expect(res.statusCode).toBe(200);
      expect(res.json().data).toEqual({ received: true, deduplicated: false });
    }

    const msgsAfterNoise = await ctx.db.select({ id: schema.messages.id }).from(schema.messages);
    const outboxAfterNoise = await ctx.db
      .select({ id: schema.outboxEvents.id })
      .from(schema.outboxEvents);
    expect(msgsAfterNoise.length).toBe(msgsBeforeNoise.length);
    expect(outboxAfterNoise.length).toBe(outboxBeforeNoise.length);
  });

  it('guards session.status against out-of-order downgrades and reconciles sessions with WAHA', async () => {
    const sessRes = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/sessions',
      headers: { cookie: ctx.adminCookie },
      payload: { label: 'Status Ordering Session' },
    });
    const session = sessRes.json().data as { id: string; providerSessionName: string };
    const nowMs = Date.now();

    // 1. WORKING (timestamp T2) moves session to active
    ctx.waha.setSessionState(session.providerSessionName, {
      status: 'WORKING',
      phoneE164: '+15550009999',
    });
    const workingBody = signWahaBody(ctx.env.WAHA_WEBHOOK_SECRET, {
      event: 'session.status',
      session: session.providerSessionName,
      timestamp: nowMs,
      payload: { status: 'WORKING', me: { id: '15550009999@c.us' } },
    });
    const wRes = await ctx.app.inject({
      method: 'POST',
      url: '/internal/webhooks/waha',
      headers: { 'content-type': 'application/json', 'x-webhook-hmac': workingBody.signature },
      payload: workingBody.rawBody,
    });
    expect(wRes.statusCode).toBe(200);
    expect(wRes.json().data).toEqual({ received: true, deduplicated: false });

    // 2. Out-of-order STARTING (timestamp T1 < T2) is ignored; DB stays active
    const staleStartingBody = signWahaBody(ctx.env.WAHA_WEBHOOK_SECRET, {
      event: 'session.status',
      session: session.providerSessionName,
      timestamp: nowMs - 5000,
      payload: { status: 'STARTING' },
    });
    const sRes = await ctx.app.inject({
      method: 'POST',
      url: '/internal/webhooks/waha',
      headers: { 'content-type': 'application/json', 'x-webhook-hmac': staleStartingBody.signature },
      payload: staleStartingBody.rawBody,
    });
    expect(sRes.statusCode).toBe(200);
    expect(sRes.json().data).toEqual({ received: true, deduplicated: true });

    let [dbSess] = await ctx.db
      .select()
      .from(schema.waSessions)
      .where(eq(schema.waSessions.id, session.id));
    expect(dbSess?.status).toBe('active');

    // 3. Untimestamped STARTING while WAHA live status is WORKING is ignored; DB stays active
    const untimestampedStarting = signWahaBody(ctx.env.WAHA_WEBHOOK_SECRET, {
      event: 'session.status',
      session: session.providerSessionName,
      payload: { status: 'STARTING' },
    });
    const uRes = await ctx.app.inject({
      method: 'POST',
      url: '/internal/webhooks/waha',
      headers: {
        'content-type': 'application/json',
        'x-webhook-hmac': untimestampedStarting.signature,
      },
      payload: untimestampedStarting.rawBody,
    });
    expect(uRes.statusCode).toBe(200);
    expect(uRes.json().data).toEqual({ received: true, deduplicated: true });

    [dbSess] = await ctx.db
      .select()
      .from(schema.waSessions)
      .where(eq(schema.waSessions.id, session.id));
    expect(dbSess?.status).toBe('active');

    // 4. Genuine SCAN_QR_CODE when WAHA live status agrees updates DB to pairing
    ctx.waha.setSessionState(session.providerSessionName, { status: 'SCAN_QR_CODE' });
    const genuinePairing = signWahaBody(ctx.env.WAHA_WEBHOOK_SECRET, {
      event: 'session.status',
      session: session.providerSessionName,
      timestamp: nowMs + 5000,
      payload: { status: 'SCAN_QR_CODE' },
    });
    const gRes = await ctx.app.inject({
      method: 'POST',
      url: '/internal/webhooks/waha',
      headers: { 'content-type': 'application/json', 'x-webhook-hmac': genuinePairing.signature },
      payload: genuinePairing.rawBody,
    });
    expect(gRes.statusCode).toBe(200);
    expect(gRes.json().data).toEqual({ received: true, deduplicated: false });

    [dbSess] = await ctx.db
      .select()
      .from(schema.waSessions)
      .where(eq(schema.waSessions.id, session.id));
    expect(dbSess?.status).toBe('pairing');

    // 5. Reconcile restores pairing -> active when WAHA reports WORKING, leaving paused untouched
    const pausedSessRes = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/sessions',
      headers: { cookie: ctx.adminCookie },
      payload: { label: 'Paused Session' },
    });
    const pausedSess = pausedSessRes.json().data as { id: string; providerSessionName: string };
    await ctx.app.inject({
      method: 'PATCH',
      url: `/api/v1/sessions/${pausedSess.id}`,
      headers: { cookie: ctx.adminCookie },
      payload: { status: 'paused' },
    });
    ctx.waha.setSessionState(session.providerSessionName, {
      status: 'WORKING',
      phoneE164: '+15550009999',
    });
    ctx.waha.setSessionState(pausedSess.providerSessionName, {
      status: 'WORKING',
      phoneE164: '+15550008888',
    });

    const waProvider = createWhatsAppProvider('waha_gows', ctx.env);
    const pairingService = new PairingService(ctx.db, ctx.redis, ctx.env, waProvider);
    const result = await reconcileSessionsWithProvider({
      db: ctx.db,
      redis: ctx.redis,
      waProvider,
      queueManager: ctx.queueManager,
      pairingService,
    });
    expect(result.reconciled).toBeGreaterThanOrEqual(1);

    [dbSess] = await ctx.db
      .select()
      .from(schema.waSessions)
      .where(eq(schema.waSessions.id, session.id));
    const [dbPaused] = await ctx.db
      .select()
      .from(schema.waSessions)
      .where(eq(schema.waSessions.id, pausedSess.id));
    expect(dbSess?.status).toBe('active');
    expect(dbPaused?.status).toBe('paused');
  });
});
