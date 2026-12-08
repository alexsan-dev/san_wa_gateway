import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createIntegrationTestContext, type IntegrationTestContext } from './helpers/test-context.js';

describe('Auth Admin, Apps, API Keys & BOLA Isolation (Real PG18 + Redis 8)', () => {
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

  it('authenticates admin via Argon2id cookie, enforces /me and revokes session on /logout', async () => {
    const badLogin = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: ctx.env.ADMIN_SEED_EMAIL, password: 'WrongPassword123!' },
    });
    expect(badLogin.statusCode).toBe(401);
    expect(badLogin.json().error.code).toBe('UNAUTHORIZED');

    const meRes = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: { cookie: ctx.adminCookie },
    });
    expect(meRes.statusCode).toBe(200);
    expect(meRes.json().data.email).toBe(ctx.env.ADMIN_SEED_EMAIL);

    const logoutRes = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/logout',
      headers: { cookie: ctx.adminCookie },
    });
    expect(logoutRes.statusCode).toBe(200);

    const afterLogout = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: { cookie: ctx.adminCookie },
    });
    expect(afterLogout.statusCode).toBe(401);
  });

  it('enforces BOLA/IDOR isolation across apps, API keys, quotas and scopes', async () => {
    const sess1Res = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/sessions',
      headers: { cookie: ctx.adminCookie },
      payload: { label: 'Session Alpha' },
    });
    const sess2Res = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/sessions',
      headers: { cookie: ctx.adminCookie },
      payload: { label: 'Session Beta' },
    });
    const session1Id = sess1Res.json().data.id as string;
    const session2Id = sess2Res.json().data.id as string;

    await ctx.app.inject({
      method: 'PATCH',
      url: `/api/v1/sessions/${session1Id}`,
      headers: { cookie: ctx.adminCookie },
      payload: { status: 'active' },
    });
    await ctx.app.inject({
      method: 'PATCH',
      url: `/api/v1/sessions/${session2Id}`,
      headers: { cookie: ctx.adminCookie },
      payload: { status: 'active' },
    });

    const appARes = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/apps',
      headers: { cookie: ctx.adminCookie },
      payload: { name: 'App A', webhookSecret: 'secret_app_a_at_least_16_chars' },
    });
    const appBRes = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/apps',
      headers: { cookie: ctx.adminCookie },
      payload: { name: 'App B', webhookSecret: 'secret_app_b_at_least_16_chars' },
    });
    const appAId = appARes.json().data.id as string;
    const appBId = appBRes.json().data.id as string;

    const keyARes = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/apps/${appAId}/keys`,
      headers: { cookie: ctx.adminCookie },
      payload: { scopes: ['messages:write', 'messages:read'] },
    });
    const keyBRes = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/apps/${appBId}/keys`,
      headers: { cookie: ctx.adminCookie },
      payload: { scopes: ['messages:write', 'messages:read'] },
    });
    const plainKeyA = keyARes.json().data.plainKey as string;
    const keyAId = keyARes.json().data.apiKey.id as string;
    const plainKeyB = keyBRes.json().data.plainKey as string;

    // Cross-app delete key must be 404 (cannot touch App A key via App B)
    const crossRevoke = await ctx.app.inject({
      method: 'DELETE',
      url: `/api/v1/apps/${appBId}/keys/${keyAId}`,
      headers: { cookie: ctx.adminCookie },
    });
    expect(crossRevoke.statusCode).toBe(404);

    // Grant App A quota ONLY on Session 1
    await ctx.app.inject({
      method: 'PUT',
      url: `/api/v1/apps/${appAId}/quotas/${session1Id}`,
      headers: { cookie: ctx.adminCookie },
      payload: { dailyLimit: 5, monthlyLimit: 50, perMinuteLimit: 5 },
    });

    // App A sending on Session 2 must be FORBIDDEN (403)
    const forbiddenSend = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/messages',
      headers: {
        authorization: `Bearer ${plainKeyA}`,
        'idempotency-key': '11111111-1111-4111-8111-111111111111',
      },
      payload: {
        sessionId: session2Id,
        to: '+33611111111',
        payload: { type: 'text', text: 'Unauthorized session' },
      },
    });
    expect(forbiddenSend.statusCode).toBe(403);
    expect(forbiddenSend.json().error.code).toBe('FORBIDDEN');

    // App A sends on authorized Session 1 -> 202 Accepted
    const okSend = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/messages',
      headers: {
        authorization: `Bearer ${plainKeyA}`,
        'idempotency-key': '22222222-2222-4222-8222-222222222222',
      },
      payload: {
        sessionId: session1Id,
        to: '+33611111111',
        payload: { type: 'text', text: 'Authorized message' },
      },
    });
    expect(okSend.statusCode).toBe(202);
    const msgId = okSend.json().data.id as string;

    // App B must NOT read App A's message (BOLA -> 404)
    const crossRead = await ctx.app.inject({
      method: 'GET',
      url: `/api/v1/messages/${msgId}`,
      headers: { authorization: `Bearer ${plainKeyB}` },
    });
    expect(crossRead.statusCode).toBe(404);

    // Revoking Key A immediately invalidates it (401)
    const revokeRes = await ctx.app.inject({
      method: 'DELETE',
      url: `/api/v1/apps/${appAId}/keys/${keyAId}`,
      headers: { cookie: ctx.adminCookie },
    });
    expect(revokeRes.statusCode).toBe(200);

    const revokedRead = await ctx.app.inject({
      method: 'GET',
      url: `/api/v1/messages/${msgId}`,
      headers: { authorization: `Bearer ${plainKeyA}` },
    });
    expect(revokedRead.statusCode).toBe(401);
  });
});
