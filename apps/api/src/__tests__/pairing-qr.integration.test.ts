import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { schema } from '../infrastructure/db/client.js';
import { createIntegrationTestContext, type IntegrationTestContext } from './helpers/test-context.js';

describe('Ephemeral QR Pairing Flow (Real PG18 + Redis 8 + SSE Loopback)', () => {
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

  it('enforces #t= token, Redis single-viewer lock (409), SSE QR->open ACID revocation, and 410 replay rejection', async () => {
    const sessRes = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/sessions',
      headers: { cookie: ctx.adminCookie },
      payload: { label: 'Session Pairing QA' },
    });
    const session = sessRes.json().data as { id: string; providerSessionName: string };
    ctx.waha.setSessionState(session.providerSessionName, {
      status: 'SCAN_QR_CODE',
      qrRaw: '2@WA_QR_FRAME_1',
      phoneE164: '+33655443322',
    });

    const linkRes = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/sessions/${session.id}/pairing-links`,
      headers: { cookie: ctx.adminCookie },
    });
    expect(linkRes.statusCode).toBe(201);
    const pairUrl = linkRes.json().data.pairUrl as string;
    const hashIdx = pairUrl.indexOf('#t=');
    expect(hashIdx).toBeGreaterThan(-1);
    const rawToken = pairUrl.slice(hashIdx + 3);

    // Viewer 1 claims token -> 200 + HttpOnly SameSite=Strict cookie
    const claim1 = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/pairing/claim',
      payload: { token: rawToken },
    });
    expect(claim1.statusCode).toBe(200);
    expect(claim1.headers['referrer-policy']).toBe('no-referrer');
    expect(String(claim1.headers['set-cookie'])).toContain('SameSite=Strict');
    const pairCookie = String(
      Array.isArray(claim1.headers['set-cookie'])
        ? claim1.headers['set-cookie'][0]
        : claim1.headers['set-cookie']
    ).split(';')[0]!;

    // Viewer 2 trying to open same link must be blocked by Redis single-viewer lock -> 409
    const claim2 = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/pairing/claim',
      payload: { token: rawToken },
    });
    expect(claim2.statusCode).toBe(409);
    expect(claim2.json().error.code).toBe('PAIRING_ALREADY_CLAIMED');

    // Open real TCP server briefly to test real HTTP SSE /api/v1/pairing/stream
    const baseUrl = await ctx.app.listen({ port: 0, host: '127.0.0.1' });

    const streamPromise = fetch(`${baseUrl}/api/v1/pairing/stream`, {
      headers: { cookie: pairCookie },
    }).then(async (res) => {
      expect(res.status).toBe(200);
      expect(res.headers.get('cache-control')).toContain('no-store');
      expect(res.headers.get('referrer-policy')).toBe('no-referrer');
      return res.text();
    });

    // Simulate WhatsApp phone scanning QR 250ms later -> WORKING
    await new Promise((r) => setTimeout(r, 250));
    ctx.waha.setSessionState(session.providerSessionName, {
      status: 'WORKING',
      phoneE164: '+33655443322',
    });

    const sseText = await streamPromise;
    expect(sseText).toContain('event: qr');
    expect(sseText).toContain('2@WA_QR_FRAME_1');
    expect(sseText).toContain('event: open');
    expect(sseText).toContain('+33655443322');

    // Verify ACID DB state: session active + token usedAt set
    const [dbSession] = await ctx.db
      .select()
      .from(schema.waSessions)
      .where(eq(schema.waSessions.id, session.id));
    expect(dbSession?.status).toBe('active');
    expect(dbSession?.phoneE164).toBe('+33655443322');

    const dbTokens = await ctx.db
      .select()
      .from(schema.pairingTokens)
      .where(eq(schema.pairingTokens.sessionId, session.id));
    expect(dbTokens[0]?.usedAt).not.toBeNull();

    // Replay of already-used pairing token must return 410 Gone
    const replayClaim = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/pairing/claim',
      payload: { token: rawToken },
    });
    expect(replayClaim.statusCode).toBe(410);
    expect(replayClaim.json().error.code).toBe('PAIRING_TOKEN_EXPIRED');
  });

  it('blocks pairing-links generation with 503 SESSION_TIMELOCK_463 when session is timelocked', async () => {
    const sessRes = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/sessions',
      headers: { cookie: ctx.adminCookie },
      payload: { label: 'Session Locked' },
    });
    const sessionId = sessRes.json().data.id as string;

    await ctx.db
      .update(schema.waSessions)
      .set({
        status: 'timelock_463',
        timelockUntil: new Date(Date.now() + 3600_000),
      })
      .where(eq(schema.waSessions.id, sessionId));

    const blockedRes = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/sessions/${sessionId}/pairing-links`,
      headers: { cookie: ctx.adminCookie },
    });
    expect(blockedRes.statusCode).toBe(503);
    expect(blockedRes.json().error.code).toBe('SESSION_TIMELOCK_463');
  });
});
