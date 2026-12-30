import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { computeTotpStep, generateTotpCode } from '../domain/auth/totp.js';
import { schema } from '../infrastructure/db/client.js';
import { createIntegrationTestContext, type IntegrationTestContext } from './helpers/test-context.js';

function extractSessionCookie(headers: Record<string, unknown>): string {
  const sc = headers['set-cookie'];
  const list = Array.isArray(sc) ? sc : sc ? [sc] : [];
  for (const item of list) {
    const match = String(item).match(/(san_admin_session=[^;]+)/);
    if (match?.[1]) return match[1];
  }
  return '';
}

describe('Admin Security (Password, 2FA TOTP, Recovery Codes, Sessions) & System Info', () => {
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

  it('rotates password, updates passwordChangedAt, and revokes other active sessions', async () => {
    // Login from a second browser session
    const secondLogin = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      headers: { 'user-agent': 'SecondaryBrowser/1.0' },
      payload: { email: ctx.env.ADMIN_SEED_EMAIL, password: ctx.env.ADMIN_SEED_PASSWORD },
    });
    expect(secondLogin.statusCode).toBe(200);
    const secondCookie = extractSessionCookie(secondLogin.headers);
    expect(secondCookie).toContain('san_admin_session=');

    const sessRes = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/auth/sessions',
      headers: { cookie: ctx.adminCookie },
    });
    expect(sessRes.statusCode).toBe(200);
    const sessions = sessRes.json().data as Array<{ id: string; current: boolean; userAgent: string | null }>;
    expect(sessions.length).toBe(2);
    const currentSess = sessions.find((s) => s.current)!;
    const otherSess = sessions.find((s) => !s.current)!;

    // Self-revocation blocked (409)
    const selfRevoke = await ctx.app.inject({
      method: 'DELETE',
      url: `/api/v1/auth/sessions/${currentSess.id}`,
      headers: { cookie: ctx.adminCookie },
    });
    expect(selfRevoke.statusCode).toBe(409);

    // Wrong current password rejected (401)
    const badPwRes = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/password',
      headers: { cookie: ctx.adminCookie },
      payload: {
        currentPassword: 'WrongPassword99!',
        newPassword: 'UpdatedStrongPassword#2026',
        revokeOtherSessions: true,
      },
    });
    expect(badPwRes.statusCode).toBe(401);

    // Valid password change revokes other session
    const pwRes = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/password',
      headers: { cookie: ctx.adminCookie },
      payload: {
        currentPassword: ctx.env.ADMIN_SEED_PASSWORD,
        newPassword: 'UpdatedStrongPassword#2026',
        revokeOtherSessions: true,
      },
    });
    expect(pwRes.statusCode).toBe(200);
    expect(pwRes.json().data.passwordChanged).toBe(true);
    expect(pwRes.json().data.revokedSessionsCount).toBe(1);

    // Revoked session no longer authorized
    const deadMe = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: { cookie: secondCookie },
    });
    expect(deadMe.statusCode).toBe(401);

    // Old session token is rotated/invalidated; new rotated cookie remains active
    const oldMe = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: { cookie: ctx.adminCookie },
    });
    expect(oldMe.statusCode).toBe(401);

    const rotatedCookie = extractSessionCookie(pwRes.headers);
    expect(rotatedCookie).toContain('san_admin_session=');
    expect(rotatedCookie).not.toBe(ctx.adminCookie);

    const activeMe = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: { cookie: rotatedCookie },
    });
    expect(activeMe.statusCode).toBe(200);
    expect(activeMe.json().data.passwordChangedAt).toBeTruthy();

    // New login requires new password, not revoked session's manual delete test
    const newLogin = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: ctx.env.ADMIN_SEED_EMAIL, password: 'UpdatedStrongPassword#2026' },
    });
    expect(newLogin.statusCode).toBe(200);
    expect(otherSess.id).toBeTruthy();
  });

  it('enforces full 2FA TOTP lifecycle, anti-enumeration, replay protection, and atomic recovery codes', async () => {
    const setupRes = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/2fa/setup',
      headers: { cookie: ctx.adminCookie },
    });
    expect(setupRes.statusCode).toBe(200);
    const { manualEntryKey, otpauthUrl, recoveryCodes } = setupRes.json().data as {
      manualEntryKey: string;
      otpauthUrl: string;
      recoveryCodes: string[];
    };
    expect(otpauthUrl).toContain('otpauth://totp/');
    expect(recoveryCodes).toHaveLength(8);

    // Reject bogus code on enable
    const badEnable = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/2fa/enable',
      headers: { cookie: ctx.adminCookie },
      payload: { code: '000000' },
    });
    expect(badEnable.statusCode).toBe(401);
    expect(badEnable.json().error.code).toBe('TOTP_INVALID');

    // Enable with real RFC 6238 code computed for step now - 1 so next step stays unused for login test
    const baseStep = computeTotpStep(Date.now(), 30);
    const enableCode = generateTotpCode(manualEntryKey, baseStep - 1, 6);
    const okEnable = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/2fa/enable',
      headers: { cookie: ctx.adminCookie },
      payload: { code: enableCode },
    });
    expect(okEnable.statusCode).toBe(200);
    expect(okEnable.json().data.totpEnabled).toBe(true);

    // Re-running setup when already enabled -> 409
    const dupSetup = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/2fa/setup',
      headers: { cookie: ctx.adminCookie },
    });
    expect(dupSetup.statusCode).toBe(409);

    // Anti-enumeration: wrong password with 2FA enabled MUST return UNAUTHORIZED, never TOTP_REQUIRED
    const wrongPw = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: ctx.env.ADMIN_SEED_EMAIL, password: 'WrongPassword123!' },
    });
    expect(wrongPw.statusCode).toBe(401);
    expect(wrongPw.json().error.code).toBe('UNAUTHORIZED');

    // Right password without TOTP -> TOTP_REQUIRED
    const missingTotp = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: ctx.env.ADMIN_SEED_EMAIL, password: ctx.env.ADMIN_SEED_PASSWORD },
    });
    expect(missingTotp.statusCode).toBe(401);
    expect(missingTotp.json().error.code).toBe('TOTP_REQUIRED');

    // Login with valid TOTP succeeds once; immediate replay is rejected
    const loginTotp = generateTotpCode(manualEntryKey, baseStep, 6);
    const okLogin = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: {
        email: ctx.env.ADMIN_SEED_EMAIL,
        password: ctx.env.ADMIN_SEED_PASSWORD,
        totpCode: loginTotp,
      },
    });
    expect(okLogin.statusCode).toBe(200);

    const replayLogin = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: {
        email: ctx.env.ADMIN_SEED_EMAIL,
        password: ctx.env.ADMIN_SEED_PASSWORD,
        totpCode: loginTotp,
      },
    });
    expect(replayLogin.statusCode).toBe(401);
    expect(replayLogin.json().error.code).toBe('TOTP_INVALID');

    // Recovery code single-use & concurrency safety
    const code1 = recoveryCodes[0]!;
    const recLogin1 = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: {
        email: ctx.env.ADMIN_SEED_EMAIL,
        password: ctx.env.ADMIN_SEED_PASSWORD,
        recoveryCode: code1,
      },
    });
    expect(recLogin1.statusCode).toBe(200);

    const recReplay = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: {
        email: ctx.env.ADMIN_SEED_EMAIL,
        password: ctx.env.ADMIN_SEED_PASSWORD,
        recoveryCode: code1,
      },
    });
    expect(recReplay.statusCode).toBe(401);

    const code2 = recoveryCodes[1]!;
    const [rA, rB] = await Promise.all([
      ctx.app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: {
          email: ctx.env.ADMIN_SEED_EMAIL,
          password: ctx.env.ADMIN_SEED_PASSWORD,
          recoveryCode: code2,
        },
      }),
      ctx.app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: {
          email: ctx.env.ADMIN_SEED_EMAIL,
          password: ctx.env.ADMIN_SEED_PASSWORD,
          recoveryCode: code2,
        },
      }),
    ]);
    const statuses = [rA.statusCode, rB.statusCode].sort();
    expect(statuses).toEqual([200, 401]);

    // Clean error handling on corrupted encrypted secret (no unhandled crash)
    await ctx.db
      .update(schema.adminUsers)
      .set({ totpSecretEnc: 'corrupted-ciphertext' })
      .where(eq(schema.adminUsers.email, ctx.env.ADMIN_SEED_EMAIL.toLowerCase()));
    const corruptedAttempt = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: {
        email: ctx.env.ADMIN_SEED_EMAIL,
        password: ctx.env.ADMIN_SEED_PASSWORD,
        totpCode: generateTotpCode(manualEntryKey, baseStep + 1, 6),
      },
    });
    expect(corruptedAttempt.statusCode).toBe(500);
    expect(corruptedAttempt.json().error.code).toBe('INTERNAL_SERVER_ERROR');

    // Disable 2FA using another recovery code
    const code3 = recoveryCodes[2]!;
    const disableRes = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/2fa/disable',
      headers: { cookie: ctx.adminCookie },
      payload: {
        currentPassword: ctx.env.ADMIN_SEED_PASSWORD,
        recoveryCode: code3,
      },
    });
    expect(disableRes.statusCode).toBe(200);
    expect(disableRes.json().data.totpEnabled).toBe(false);

    // Password-only login works again
    const plainLogin = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: ctx.env.ADMIN_SEED_EMAIL, password: ctx.env.ADMIN_SEED_PASSWORD },
    });
    expect(plainLogin.statusCode).toBe(200);
  });

  it('reports live setup checklist progression and release notes via /api/v1/system/info', async () => {
    const initial = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/system/info',
      headers: { cookie: ctx.adminCookie },
    });
    expect(initial.statusCode).toBe(200);
    expect(initial.json().data.setupChecklist).toEqual({
      passwordChanged: false,
      totpEnabled: false,
      hasActiveSession: false,
      hasApp: false,
      hasApiKey: false,
      completedSteps: 0,
      totalSteps: 5,
    });
    expect(initial.json().data.releaseNotes.length).toBeGreaterThanOrEqual(1);

    // Create active session, app, and API key
    const sess = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/sessions',
      headers: { cookie: ctx.adminCookie },
      payload: { label: 'Checklist Phone' },
    });
    await ctx.app.inject({
      method: 'PATCH',
      url: `/api/v1/sessions/${sess.json().data.id}`,
      headers: { cookie: ctx.adminCookie },
      payload: { status: 'active' },
    });

    const appRes = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/apps',
      headers: { cookie: ctx.adminCookie },
      payload: { name: 'Checklist App' },
    });
    await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/apps/${appRes.json().data.id}/keys`,
      headers: { cookie: ctx.adminCookie },
      payload: { scopes: ['messages:write', 'messages:read'] },
    });

    const after = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/system/info',
      headers: { cookie: ctx.adminCookie },
    });
    expect(after.statusCode).toBe(200);
    expect(after.json().data.setupChecklist).toMatchObject({
      passwordChanged: false,
      totpEnabled: false,
      hasActiveSession: true,
      hasApp: true,
      hasApiKey: true,
      completedSteps: 3,
      totalSteps: 5,
    });
  });
});
