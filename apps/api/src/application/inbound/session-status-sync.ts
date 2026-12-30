import { eq } from 'drizzle-orm';
import type { Redis } from 'ioredis';
import type { WaInboundEvent, WhatsAppProviderPort } from '../../domain/ports/whatsapp-provider.port.js';
import { sha256Hex } from '../../infrastructure/crypto/secrets.js';
import { schema, type DbClient } from '../../infrastructure/db/client.js';
import type { QueueManager } from '../../infrastructure/queue/queues.js';
import { publishLiveEvent } from '../../infrastructure/redis/client.js';
import { AppError } from '../../interfaces/http/errors/app-error.js';
import type { PairingService } from '../pairing/pairing.service.js';

type SessionStatusEvent = Extract<WaInboundEvent, { readonly kind: 'session.status' }>;
type WaSessionRow = typeof schema.waSessions.$inferSelect;

export interface SessionStatusSyncDeps {
  readonly db: DbClient;
  readonly redis: Redis;
  readonly waProvider: WhatsAppProviderPort;
  readonly queueManager: QueueManager;
  readonly pairingService: PairingService;
}

const STATUS_TS_TTL_SECONDS = 3600;
const STATUS_DEDUPE_TTL_SECONDS = 300;
const MAX_TIMESTAMP_SKEW_MS = 300_000;

function statusTimestampKey(sessionId: string): string {
  return `waha:status:ts:${sessionId}`;
}

async function recordTimelock463(
  deps: SessionStatusSyncDeps,
  sessionId: string,
  timelockUntil: Date | null | undefined,
  requestId: string,
  source: string,
  errorCode?: string
): Promise<void> {
  const effectiveUntil = timelockUntil ?? new Date(Date.now() + 86_400_000);
  await deps.db.transaction(async (trx) => {
    await trx
      .update(schema.waSessions)
      .set({
        status: 'timelock_463',
        timelockUntil: effectiveUntil,
      })
      .where(eq(schema.waSessions.id, sessionId));
    await trx.insert(schema.auditLogs).values({
      actorType: 'system',
      actorId: 'waha_webhook',
      action: 'CIRCUIT_BREAKER_TIMELOCK_463',
      targetType: 'wa_session',
      targetId: sessionId,
      requestId,
      meta: { source, errorCode: errorCode ?? '463' },
    });
  });
  await deps.queueManager.pauseSessionQueue(sessionId).catch(() => {});
  await publishLiveEvent(deps.redis, {
    type: 'session.status',
    sessionId,
    payload: {
      status: 'timelock_463',
      timelockUntil: (timelockUntil ?? new Date()).toISOString(),
    },
    timestamp: new Date().toISOString(),
  });
}

export async function applySessionStatusEvent(
  deps: SessionStatusSyncDeps,
  session: WaSessionRow,
  event: SessionStatusEvent,
  params: {
    readonly headers: Record<string, string | string[] | undefined>;
    readonly rawBody: string;
    readonly requestId: string;
  }
): Promise<{ readonly received: true; readonly deduplicated: boolean }> {
  const rawTs = params.headers['x-webhook-timestamp'];
  const tsStr = Array.isArray(rawTs) ? rawTs[0] : rawTs;
  if (tsStr) {
    const tsNum = Number(tsStr);
    const tsMs = tsNum < 10_000_000_000 ? tsNum * 1000 : tsNum;
    if (!Number.isFinite(tsMs) || Math.abs(Date.now() - tsMs) > MAX_TIMESTAMP_SKEW_MS) {
      throw new AppError('INVALID_WEBHOOK_SIGNATURE', 'Invalid or stale webhook timestamp rejected.');
    }
  }

  const dedupeKey = `waha:status:${sha256Hex(params.rawBody)}`;
  const claimed = await deps.redis.set(dedupeKey, '1', 'EX', STATUS_DEDUPE_TTL_SECONDS, 'NX');
  if (claimed !== 'OK') {
    return { received: true, deduplicated: true };
  }

  const tsKey = statusTimestampKey(session.id);
  const prevTsRaw = await deps.redis.get(tsKey);
  const prevTs = prevTsRaw ? Number(prevTsRaw) : null;
  if (
    event.status !== 'timelock_463' &&
    event.eventTimestampMs &&
    prevTs !== null &&
    Number.isFinite(prevTs) &&
    event.eventTimestampMs < prevTs
  ) {
    return { received: true, deduplicated: true };
  }

  if (
    session.status === 'active' &&
    (event.status === 'pairing' || event.status === 'disconnected')
  ) {
    const live = await deps.waProvider.getSessionStatus(session.providerSessionName).catch(() => null);
    if (live?.status === 'active') {
      return { received: true, deduplicated: true };
    }
  }

  if (event.status === 'active') {
    await deps.pairingService.completePairingOnOpen(session.id, event.phoneE164, params.requestId);
    await deps.queueManager.resumeSessionQueue(session.id).catch(() => {});
  } else if (event.status === 'timelock_463') {
    await recordTimelock463(
      deps,
      session.id,
      event.timelockUntil,
      params.requestId,
      'session.status',
      event.errorCode
    );
  } else {
    await deps.db
      .update(schema.waSessions)
      .set({ status: event.status, ...(event.phoneE164 ? { phoneE164: event.phoneE164 } : {}) })
      .where(eq(schema.waSessions.id, session.id));
    await publishLiveEvent(deps.redis, {
      type: 'session.status',
      sessionId: session.id,
      payload: { status: event.status, phoneE164: event.phoneE164 },
      timestamp: new Date().toISOString(),
    });
  }

  if (event.eventTimestampMs) {
    const nextTs = Math.max(prevTs !== null && Number.isFinite(prevTs) ? prevTs : 0, event.eventTimestampMs);
    await deps.redis.set(tsKey, String(nextTs), 'EX', STATUS_TS_TTL_SECONDS);
  }

  return { received: true, deduplicated: false };
}

export async function reconcileSessionsWithProvider(
  deps: SessionStatusSyncDeps
): Promise<{ readonly checked: number; readonly reconciled: number }> {
  const rows = await deps.db
    .select()
    .from(schema.waSessions)
    .where(
      eq(schema.waSessions.driver, deps.waProvider.driverName)
    );
  const candidates = rows.filter(
    (s) => s.status === 'pairing' || s.status === 'disconnected' || s.status === 'active'
  );
  // Keep explicit admin-paused and 463-timelocked sessions untouched.

  let reconciled = 0;
  for (const session of candidates) {
    const live = await deps.waProvider.getSessionStatus(session.providerSessionName).catch(() => null);
    if (!live) continue;

    if (live.status === 'active' && session.status !== 'active') {
      await deps.pairingService.completePairingOnOpen(session.id, live.phoneE164, 'startup-reconcile');
      await deps.queueManager.resumeSessionQueue(session.id).catch(() => {});
      reconciled += 1;
    } else if (live.status === 'timelock_463' && session.status !== 'timelock_463') {
      await recordTimelock463(
        deps,
        session.id,
        live.timelockUntil,
        'startup-reconcile',
        'startup.reconcile',
        '463'
      );
      reconciled += 1;
    }
  }

  return { checked: candidates.length, reconciled };
}
