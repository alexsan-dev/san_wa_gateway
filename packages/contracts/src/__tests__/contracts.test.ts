import { describe, expect, it } from 'vitest';
import {
  CreateAppRequestSchema,
  ERROR_HTTP_STATUS,
  ErrorCodeSchema,
  FlowDefinitionSchema,
  SendMessageRequestSchema,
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
  });

  it('validates outbound message payloads and rejects malformed recipients', () => {
    const valid = SendMessageRequestSchema.safeParse({
      sessionId: '550e8400-e29b-41d4-a716-446655440000',
      to: '33612345678@s.whatsapp.net'.replace('@s.whatsapp.net', '@c.us'),
      payload: { type: 'text', text: 'Bonjour pack' },
    });
    expect(valid.success).toBe(true);

    const validPoll = SendMessageRequestSchema.safeParse({
      sessionId: '550e8400-e29b-41d4-a716-446655440000',
      to: '+2250701020304',
      payload: {
        type: 'poll',
        question: 'Quel pack souhaitez-vous ?',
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
              body: 'Choisissez votre pack',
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
      name: 'Boutique Express',
      webhookUrl: 'https://example.com/hook',
      webhookSecret: 'secret_at_least_16_chars',
    });
    expect(app.success).toBe(true);
  });
});
