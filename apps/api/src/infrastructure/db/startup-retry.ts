import type { Redis } from 'ioredis';
import type pg from 'pg';

export async function waitForBackingServices(
  pool: pg.Pool,
  redis: Redis,
  options: { readonly timeoutMs?: number; readonly intervalMs?: number; readonly label?: string } = {}
): Promise<void> {
  const timeoutMs = options.timeoutMs ?? 30_000;
  const intervalMs = options.intervalMs ?? 1_500;
  const label = options.label ?? 'api';
  const deadline = Date.now() + timeoutMs;
  let lastError: unknown;

  while (Date.now() <= deadline) {
    try {
      await pool.query('SELECT 1');
      await redis.ping();
      return;
    } catch (err) {
      lastError = err;
      if (Date.now() + intervalMs > deadline) break;
      console.warn(
        `[${label}] Waiting for PostgreSQL/Redis readiness: ${err instanceof Error ? err.message : String(err)}`
      );
      await new Promise((resolve) => setTimeout(resolve, intervalMs));
    }
  }

  throw lastError instanceof Error ? lastError : new Error('Backing PostgreSQL/Redis services unavailable');
}
