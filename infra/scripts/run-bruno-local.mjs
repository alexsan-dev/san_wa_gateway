import { spawn } from 'node:child_process';
import http from 'node:http';
import path from 'node:path';
import { createIntegrationTestContext } from '../../apps/api/src/__tests__/helpers/test-context.js';

function runBruAsync(bruBin, cwd) {
  return new Promise((resolve) => {
    const child = spawn(bruBin, ['run', '-r', '--env', 'local'], {
      cwd,
      stdio: 'inherit',
      shell: false,
    });
    const timer = setTimeout(() => {
      console.error('[run-bruno-local] Bruno CLI timed out after 45s');
      child.kill('SIGKILL');
      resolve(1);
    }, 45_000);
    child.on('exit', (code) => {
      clearTimeout(timer);
      resolve(code ?? 1);
    });
    child.on('error', (err) => {
      clearTimeout(timer);
      console.error('[run-bruno-local] Failed to spawn bru:', err);
      resolve(1);
    });
  });
}

async function main() {
  const webhookSink = http.createServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true }));
  });
  await new Promise((resolve) => webhookSink.listen(4999, '127.0.0.1', () => resolve()));

  const ctx = await createIntegrationTestContext();
  await ctx.pool.query(
    `INSERT INTO outbox_events (app_id, kind, event_type, payload, status, attempts, last_error)
     VALUES (NULL, 'webhook', 'message.inbound', '{"seededForBruno":true}'::jsonb, 'dlq', 5, 'Simulated 500 timeout before Bruno DLQ replay test')`
  );

  await ctx.app.listen({ port: 3333, host: '0.0.0.0' });

  let exitCode = 1;
  try {
    const bruBin = path.resolve(process.cwd(), 'node_modules/.bin/bru');
    exitCode = await runBruAsync(bruBin, path.resolve(process.cwd(), 'bruno'));
  } finally {
    await ctx.close();
    await new Promise((resolve) => webhookSink.close(() => resolve()));
  }

  process.exit(exitCode);
}

main().catch((err) => {
  console.error('[run-bruno-local] Fatal:', err);
  process.exit(1);
});
