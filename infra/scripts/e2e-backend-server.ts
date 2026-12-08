import http from 'node:http';
import { createWhatsAppProvider } from '../../apps/api/src/infrastructure/adapters/whatsapp/driver.factory.js';
import { OutboundWorkerPool } from '../../apps/api/src/infrastructure/workers/outbound.worker.js';
import { WebhookOutboxWorker } from '../../apps/api/src/infrastructure/workers/webhook-outbox.worker.js';
import { createIntegrationTestContext } from '../../apps/api/src/__tests__/helpers/test-context.js';
import type { MockWahaSessionState } from '../../apps/api/src/__tests__/helpers/waha-test-server.js';

async function main() {
  const ctx = await createIntegrationTestContext();
  const waProvider = createWhatsAppProvider('waha_gows', ctx.env);

  const outboundPool = new OutboundWorkerPool(
    ctx.db,
    ctx.redis,
    ctx.env.REDIS_URL,
    waProvider,
    ctx.queueManager,
    true
  );
  await outboundPool.syncActiveSessions();

  const syncTimer = setInterval(() => {
    void outboundPool.syncActiveSessions().catch(() => {});
  }, 250);

  const webhookWorker = new WebhookOutboxWorker(ctx.db, ctx.redis, ctx.env.REDIS_URL, ctx.queueManager, {
    encryptionKey: ctx.env.ENCRYPTION_KEY,
    maxAttempts: 3,
    baseBackoffMs: 100,
    requestTimeoutMs: 3000,
  });
  webhookWorker.start(250);

  const receivedWebhooks: Array<{ headers: http.IncomingHttpHeaders; body: string }> = [];

  const controlServer = http.createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c));
    const raw = Buffer.concat(chunks).toString('utf8');
    const urlPath = (req.url ?? '/').split('?')[0] ?? '/';

    if (req.method === 'POST' && urlPath === '/__e2e/set-session') {
      const parsed = JSON.parse(raw || '{}') as { name: string } & Partial<MockWahaSessionState>;
      ctx.waha.setSessionState(parsed.name, {
        ...(parsed.status ? { status: parsed.status } : {}),
        ...(parsed.phoneE164 ? { phoneE164: parsed.phoneE164 } : {}),
        ...(parsed.qrRaw ? { qrRaw: parsed.qrRaw } : {}),
        ...(parsed.force463OnSend !== undefined ? { force463OnSend: parsed.force463OnSend } : {}),
      });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
      return;
    }

    if (req.method === 'GET' && urlPath === '/__e2e/sent') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ items: ctx.waha.sentMessages }));
      return;
    }

    if (req.method === 'GET' && urlPath === '/__e2e/webhooks') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ items: receivedWebhooks }));
      return;
    }

    if (req.method === 'POST' && urlPath === '/hook') {
      receivedWebhooks.push({ headers: req.headers, body: raw });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
      return;
    }

    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Not found' }));
  });

  await new Promise<void>((resolve) => controlServer.listen(3012, '127.0.0.1', () => resolve()));
  await ctx.app.listen({ port: 3333, host: '0.0.0.0' });

  console.info('[e2e-backend] API http://localhost:3333 + Control http://127.0.0.1:3012 ready');

  let stopping = false;
  const shutdown = async () => {
    if (stopping) return;
    stopping = true;
    clearInterval(syncTimer);
    controlServer.closeAllConnections?.();
    await new Promise<void>((resolve) => controlServer.close(() => resolve()));
    await outboundPool.closeAll();
    await webhookWorker.close();
    await ctx.close();
    process.exit(0);
  };

  process.once('SIGINT', () => void shutdown());
  process.once('SIGTERM', () => void shutdown());
}

main().catch((err) => {
  console.error('[e2e-backend] Fatal:', err);
  process.exit(1);
});
