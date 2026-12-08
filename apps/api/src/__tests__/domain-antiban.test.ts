import { describe, expect, it } from 'vitest';
import { evaluateProviderError } from '../domain/antiban/circuit-breaker.js';
import { computeHumanDelays } from '../domain/antiban/pacing.js';
import { computeWarmupDailyCap, getWarmupDayNumber } from '../domain/antiban/warmup.js';
import { parseWahaInboundWebhook } from '../infrastructure/adapters/whatsapp/waha-webhook.parser.js';
import { computeHmac, verifyHmac } from '../infrastructure/crypto/secrets.js';

describe('Domain Anti-Ban (Pure)', () => {
  it('calculates progressive J1-J30 warm-up daily caps deterministically', () => {
    const start = new Date('2026-11-01T00:00:00Z');
    expect(getWarmupDayNumber(null)).toBe(1);
    expect(computeWarmupDailyCap(null)).toBe(20);
    expect(computeWarmupDailyCap(start, new Date('2026-11-03T12:00:00Z'))).toBe(20);
    expect(computeWarmupDailyCap(start, new Date('2026-11-05T12:00:00Z'))).toBe(50);
    expect(computeWarmupDailyCap(start, new Date('2026-11-10T12:00:00Z'))).toBe(150);
    expect(computeWarmupDailyCap(start, new Date('2026-11-18T12:00:00Z'))).toBe(400);
    expect(computeWarmupDailyCap(start, new Date('2026-11-26T12:00:00Z'))).toBe(800);
    expect(computeWarmupDailyCap(start, new Date('2026-12-05T12:00:00Z'))).toBe(Number.POSITIVE_INFINITY);
  });

  it('computes bounded human jitter and composing delays without negative timings', () => {
    const minPlan = computeHumanDelays({ msgType: 'text', textLength: 100, randomFn: () => 0 });
    const maxPlan = computeHumanDelays({ msgType: 'text', textLength: 100, randomFn: () => 0.99 });
    expect(minPlan.prePresenceJitterMs).toBeGreaterThanOrEqual(400);
    expect(maxPlan.prePresenceJitterMs).toBeLessThanOrEqual(1800);
    expect(maxPlan.composingDurationMs).toBeGreaterThan(minPlan.composingDurationMs);
    expect(maxPlan.totalDelayMs).toBe(maxPlan.prePresenceJitterMs + maxPlan.composingDurationMs);
  });

  it('detects WhatsApp 463 timelock vs transient provider failures', () => {
    const now = new Date('2026-12-06T12:00:00Z');
    const lockRes = evaluateProviderError({ statusCode: 463, message: 'WAHA 463 timelock' }, now);
    expect(lockRes.isTimelock463).toBe(true);
    expect(lockRes.retryable).toBe(false);
    expect(lockRes.timelockUntil?.toISOString()).toBe('2026-12-07T12:00:00.000Z');

    const netRes = evaluateProviderError(new Error('connect ECONNREFUSED 127.0.0.1:3001'), now);
    expect(netRes.isTimelock463).toBe(false);
    expect(netRes.retryable).toBe(true);
  });

  it('verifies both WAHA sha512 and sha256 webhook HMAC signatures safely', () => {
    const raw = '{"event":"message","session":"default"}';
    const secret = 'my-secret-webhook-key-32-bytes-ok';
    const sig512 = computeHmac('sha512', secret, raw);
    const sig256 = computeHmac('sha256', secret, raw);

    expect(verifyHmac(secret, raw, sig512, 'sha512')).toBe(true);
    expect(verifyHmac(secret, raw, sig512)).toBe(true);
    expect(verifyHmac(secret, raw, sig256, 'sha256')).toBe(true);
    expect(verifyHmac(secret, raw, '0'.repeat(128), 'sha512')).toBe(false);
    expect(verifyHmac(secret, raw, sig512, 'sha256')).toBe(false);
  });

  it('parses real WAHA session.status webhook with null me and sha512 signature', () => {
    const secret = 'my-secret-webhook-key-32-bytes-ok';
    const rawBody = JSON.stringify({
      event: 'session.status',
      session: 'default',
      engine: 'GOWS',
      payload: { status: 'SCAN_QR_CODE' },
      me: null,
    });
    const sig512 = computeHmac('sha512', secret, rawBody);
    const parsed = parseWahaInboundWebhook(
      secret,
      { 'x-webhook-hmac': sig512, 'x-webhook-hmac-algorithm': 'sha512' },
      rawBody
    );
    expect(parsed.kind).toBe('session.status');
    if (parsed.kind === 'session.status') {
      expect(parsed.status).toBe('pairing');
      expect(parsed.phoneE164).toBeNull();
    }
  });
});
