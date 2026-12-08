import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createIntegrationTestContext } from '../../apps/api/src/__tests__/helpers/test-context.js';

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return Number(sorted[idx].toFixed(2));
}

function readProcRssMb(pid) {
  try {
    const status = fs.readFileSync(`/proc/${pid}/status`, 'utf8');
    const match = status.match(/^VmRSS:\s+(\d+)\s+kB$/m);
    if (!match?.[1]) return 0;
    return Number((Number(match[1]) / 1024).toFixed(2));
  } catch {
    return 0;
  }
}

async function spawnWorkerChild(env) {
  const child = spawn('pnpm', ['exec', 'tsx', 'apps/api/src/worker.ts'], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      DATABASE_URL: env.DATABASE_URL,
      REDIS_URL: env.REDIS_URL,
      WAHA_BASE_URL: env.WAHA_BASE_URL,
      WAHA_API_KEY: env.WAHA_API_KEY,
      WAHA_WEBHOOK_SECRET: env.WAHA_WEBHOOK_SECRET,
      ENCRYPTION_KEY: env.ENCRYPTION_KEY,
      ANTIBAN_FAST_MODE: 'false',
      WA_DRIVER: env.WA_DRIVER,
    },
    stdio: ['ignore', 'pipe', 'inherit'],
    shell: false,
  });

  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Worker child did not become ready within 15s')), 15_000);
    child.stdout?.on('data', (chunk) => {
      const text = chunk.toString('utf8');
      if (text.includes('workers ready')) {
        clearTimeout(timer);
        resolve();
      }
    });
    child.once('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Worker child exited prematurely with code ${code ?? 1}`));
    });
  });

  return child;
}

async function main() {
  const ctx = await createIntegrationTestContext();
  let workerChild = null;

  try {
    const appRes = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/apps',
      headers: { cookie: ctx.adminCookie },
      payload: { name: 'Bench 20-Session App' },
    });
    const appId = appRes.json().data.id;

    const keyRes = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/apps/${appId}/keys`,
      headers: { cookie: ctx.adminCookie },
      payload: { scopes: ['messages:write', 'messages:read'] },
    });
    const apiKey = keyRes.json().data.plainKey;

    const sessionIds = [];
    for (let i = 0; i < 20; i += 1) {
      const sRes = await ctx.app.inject({
        method: 'POST',
        url: '/api/v1/sessions',
        headers: { cookie: ctx.adminCookie },
        payload: { label: `Bench Session ${i + 1}` },
      });
      const sess = sRes.json().data;
      ctx.waha.setSessionState(sess.providerSessionName, {
        status: 'WORKING',
        phoneE164: `+336100000${String(i).padStart(2, '0')}`,
      });
      await ctx.app.inject({
        method: 'PATCH',
        url: `/api/v1/sessions/${sess.id}`,
        headers: { cookie: ctx.adminCookie },
        payload: { status: 'active' },
      });
      await ctx.app.inject({
        method: 'PUT',
        url: `/api/v1/apps/${appId}/quotas/${sess.id}`,
        headers: { cookie: ctx.adminCookie },
        payload: { dailyLimit: 5000, monthlyLimit: 50_000, perMinuteLimit: 120 },
      });
      sessionIds.push(sess.id);
    }

    workerChild = await spawnWorkerChild(ctx.env);

    await ctx.app.listen({ port: 0, host: '127.0.0.1' });
    const addr = ctx.app.server.address();
    const port = typeof addr === 'object' && addr ? addr.port : 3333;
    const targetUrl = `http://127.0.0.1:${port}/api/v1/messages`;

    const sendOne = async (idx) => {
      const t0 = performance.now();
      const res = await fetch(targetUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
          'Idempotency-Key': crypto.randomUUID(),
        },
        body: JSON.stringify({
          sessionId: sessionIds[idx % sessionIds.length],
          to: `+3362222${String(idx).padStart(4, '0')}`,
          payload: { type: 'text', text: `Bench message ${idx}` },
        }),
      });
      const durationMs = performance.now() - t0;
      return { status: res.status, durationMs };
    };

    // Warmup 40 requests across 20 sessions
    await Promise.all(Array.from({ length: 20 }, (_, i) => sendOne(i)));
    await Promise.all(Array.from({ length: 20 }, (_, i) => sendOne(i + 20)));

    // 200 real HTTP requests @ concurrency 10
    const totalRequests = 200;
    const concurrency = 10;
    let nextIdx = 0;
    const durations = [];
    let errors = 0;

    async function workerLoop() {
      while (nextIdx < totalRequests) {
        const myIdx = nextIdx;
        nextIdx += 1;
        const result = await sendOne(myIdx + 40);
        if (result.status !== 202) errors += 1;
        durations.push(result.durationMs);
      }
    }

    await Promise.all(Array.from({ length: concurrency }, () => workerLoop()));

    const workerWaitDeadline = Date.now() + 3000;
    while (
      ctx.waha.typingEvents.length === 0 &&
      ctx.waha.sentMessages.length === 0 &&
      Date.now() < workerWaitDeadline
    ) {
      await new Promise((r) => setTimeout(r, 50));
    }

    const sorted = [...durations].sort((a, b) => a - b);
    const apiProcessRssMb = Number((process.memoryUsage().rss / (1024 * 1024)).toFixed(2));
    const workerProcessRssMb = workerChild.pid ? readProcRssMb(workerChild.pid) : 0;
    const workerActiveEvents = ctx.waha.typingEvents.length + ctx.waha.sentMessages.length;
    const report = {
      timestamp: new Date().toISOString(),
      activeSessions: sessionIds.length,
      workerMode: 'realistic_antiban',
      totalRequests,
      concurrency,
      errors,
      minMs: Number((sorted[0] ?? 0).toFixed(2)),
      p50Ms: percentile(sorted, 50),
      p95Ms: percentile(sorted, 95),
      p99Ms: percentile(sorted, 99),
      maxMs: Number((sorted[sorted.length - 1] ?? 0).toFixed(2)),
      workerActiveEvents,
      apiProcessRssMb,
      workerProcessRssMb,
      thresholdP99Ms: 50,
      passed: errors === 0 && workerActiveEvents >= 1 && percentile(sorted, 99) < 50,
    };

    const reportPath = path.resolve(process.cwd(), 'design/bench-p99.json');
    fs.mkdirSync(path.dirname(reportPath), { recursive: true });
    fs.writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
    console.info('[bench-outbound-p99]', JSON.stringify(report));

    if (!report.passed) {
      process.exitCode = 1;
    }
  } finally {
    if (workerChild && !workerChild.killed) {
      workerChild.kill('SIGTERM');
      await new Promise((resolve) => {
        const force = setTimeout(() => {
          workerChild.kill('SIGKILL');
          resolve();
        }, 3000);
        workerChild.once('exit', () => {
          clearTimeout(force);
          resolve();
        });
      });
    }
    await ctx.close();
  }
}

main().catch((err) => {
  console.error('[bench-outbound-p99] Fatal:', err);
  process.exit(1);
});
