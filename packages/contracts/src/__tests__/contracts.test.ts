import { describe, expect, it } from 'vitest';
import {
  ChangePasswordRequestSchema,
  CreateAppRequestSchema,
  ERROR_HTTP_STATUS,
  ErrorCodeSchema,
  FlowDefinitionSchema,
  LoginRequestSchema,
  SendMessageRequestSchema,
  SystemInfoDtoSchema,
  TotpDisableRequestSchema,
  buildOpenApiDocument,
} from '../index.js';

describe('@san/contracts integrity', () => {
  it('generates OpenAPI 3.1 document with all required API v1 and internal paths', () => {
    const doc = buildOpenApiDocument();
    expect(doc.openapi).toBe('3.1.0');
    const paths = Object.keys(doc.paths ?? {});
    const required = [
      '/health',
      '/api/v1/auth/login',
      '/api/v1/auth/logout',
      '/api/v1/auth/me',
      '/api/v1/auth/password',
      '/api/v1/auth/2fa/setup',
      '/api/v1/auth/2fa/enable',
      '/api/v1/auth/2fa/disable',
      '/api/v1/auth/sessions',
      '/api/v1/auth/sessions/{id}',
      '/api/v1/system/info',
      '/api/v1/apps',
      '/api/v1/apps/{id}',
      '/api/v1/apps/{id}/keys',
      '/api/v1/apps/{id}/keys/{keyId}',
      '/api/v1/apps/{id}/quotas/{sessionId}',
      '/api/v1/quotas',
      '/api/v1/sessions',
      '/api/v1/sessions/{id}',
      '/api/v1/sessions/{id}/pairing-links',
      '/api/v1/pairing/claim',
      '/api/v1/pairing/stream',
      '/api/v1/messages',
      '/api/v1/messages/{id}',
      '/api/v1/flows',
      '/api/v1/flows/{id}',
      '/api/v1/flows/{id}/versions',
      '/api/v1/flows/{id}/toggle',
      '/internal/webhooks/waha',
      '/api/v1/webhooks/dlq',
      '/api/v1/webhooks/dlq/{id}/replay',
      '/api/v1/logs/messages',
      '/api/v1/logs/audit',
      '/api/v1/metrics/summary',
      '/api/v1/events/stream',
    ];
    for (const p of required) {
      expect(paths).toContain(p);
    }
  });

  it('maps every canonical error code to a concrete HTTP status', () => {
    for (const code of ErrorCodeSchema.options) {
      expect(ERROR_HTTP_STATUS[code]).toBeGreaterThanOrEqual(400);
    }
    expect(ERROR_HTTP_STATUS.QUOTA_EXCEEDED).toBe(429);
    expect(ERROR_HTTP_STATUS.SESSION_TIMELOCK_463).toBe(503);
    expect(ERROR_HTTP_STATUS.PAIRING_ALREADY_CLAIMED).toBe(409);
    expect(ERROR_HTTP_STATUS.TOTP_REQUIRED).toBe(401);
    expect(ERROR_HTTP_STATUS.TOTP_INVALID).toBe(401);
    expect(ERROR_HTTP_STATUS.SSRF_BLOCKED).toBe(422);
    expect(ERROR_HTTP_STATUS.DRIVER_NOT_IMPLEMENTED).toBe(501);
    expect(ERROR_HTTP_STATUS.ACCOUNT_LOCKED).toBe(429);
    expect(ERROR_HTTP_STATUS.CSRF_REJECTED).toBe(403);
  });

  it('validates admin security and system info schemas', () => {
    expect(
      LoginRequestSchema.safeParse({
        email: 'admin@example.com',
        password: 'ChangeMe123!Strong',
        totpCode: '123456',
        recoveryCode: 'ABCD-EFGH',
      }).success
    ).toBe(false);

    expect(
      ChangePasswordRequestSchema.safeParse({
        currentPassword: 'ChangeMe123!Strong',
        newPassword: 'weak',
      }).success
    ).toBe(false);

    expect(
      TotpDisableRequestSchema.safeParse({
        currentPassword: 'ChangeMe123!Strong',
      }).success
    ).toBe(false);

    expect(
      SystemInfoDtoSchema.safeParse({
        version: '0.2.0',
        waDriver: 'waha_gows',
        nodeVersion: 'v22.0.0',
        uptimeSeconds: 12,
        setupChecklist: {
          passwordChanged: false,
          totpEnabled: false,
          hasActiveSession: false,
          hasApp: false,
          hasApiKey: false,
          completedSteps: 0,
          totalSteps: 5,
        },
        releaseNotes: [
          {
            version: '0.2.0',
            date: '2026-12-11',
            highlights: ['Production-first server installer'],
          },
        ],
      }).success
    ).toBe(true);
  });

  it('validates outbound message payloads and rejects malformed recipients', () => {
    const valid = SendMessageRequestSchema.safeParse({
      sessionId: '550e8400-e29b-41d4-a716-446655440000',
      to: '33612345678@s.whatsapp.net'.replace('@s.whatsapp.net', '@c.us'),
      payload: { type: 'text', text: 'Hello pack' },
    });
    expect(valid.success).toBe(true);

    const validPoll = SendMessageRequestSchema.safeParse({
      sessionId: '550e8400-e29b-41d4-a716-446655440000',
      to: '+2250701020304',
      payload: {
        type: 'poll',
        question: 'Which starter bundle do you need?',
        options: ['Starter', 'Business'],
        selectableCount: 1,
      },
    });
    expect(validPoll.success).toBe(true);

    const invalid = SendMessageRequestSchema.safeParse({
      sessionId: '550e8400-e29b-41d4-a716-446655440000',
      to: 'invalid-phone',
      payload: { type: 'text', text: 'Test' },
    });
    expect(invalid.success).toBe(false);
    if (!invalid.success) {
      expect(invalid.error.issues[0]?.message).toBe('Invalid E.164 recipient or WhatsApp JID');
    }

    for (const badUrl of ['gopher://example.com/1', 'ftp://example.com/a.png', 'javascript:alert(1)']) {
      expect(
        SendMessageRequestSchema.safeParse({
          sessionId: '550e8400-e29b-41d4-a716-446655440000',
          to: '+2250701020304',
          payload: { type: 'media', mediaUrl: badUrl },
        }).success
      ).toBe(false);
      expect(
        CreateAppRequestSchema.safeParse({
          name: 'Bad Url App',
          webhookUrl: badUrl,
        }).success
      ).toBe(false);
    }
  });

  it('validates FlowDefinition and CreateAppRequest schemas', () => {
    const flow = FlowDefinitionSchema.safeParse({
      ttlSeconds: 900,
      triggers: [{ type: 'keyword', pattern: 'pack', initialState: 'menu' }],
      states: {
        menu: {
          onEnter: [
            {
              type: 'reply_menu',
              body: 'Choose your bundle',
              items: [{ number: 1, label: 'Pack Pro' }],
            },
          ],
          transitions: [{ on: 'menu_choice', match: '1', nextState: 'done' }],
        },
        done: { transitions: [{ on: 'text', nextState: 'done', actions: [{ type: 'end' }] }] },
      },
    });
    expect(flow.success).toBe(true);

    const app = CreateAppRequestSchema.safeParse({
      name: 'Demo Shop App',
      webhookUrl: 'https://example.com/hook',
      webhookSecret: 'secret_at_least_16_chars',
    });
    expect(app.success).toBe(true);
  });
});
