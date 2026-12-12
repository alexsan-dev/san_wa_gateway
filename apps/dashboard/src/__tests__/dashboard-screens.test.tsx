import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import LoginPage from '../app/login/page';
import { AppsClient } from '../components/apps/apps-client';
import { FlowDryRunTester } from '../components/flows/flow-dry-run';
import { LogsClient } from '../components/logs/logs-client';

const pushMock = vi.fn();
const replaceMock = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: pushMock, replace: replaceMock }),
  usePathname: () => '/apps',
}));

function jsonResponse(data: unknown, pagination?: Record<string, unknown>) {
  return {
    ok: true,
    status: 200,
    text: async () =>
      JSON.stringify({
        success: true,
        data,
        meta: {
          timestamp: new Date().toISOString(),
          version: 'v1',
          request_id: 'req-ui',
          ...(pagination ? { pagination } : {}),
        },
      }),
  };
}

describe('Dashboard Screens: Login, Apps/Keys/Quotas, Flows Dry-Run & Logs/DLQ', () => {
  beforeEach(() => {
    pushMock.mockReset();
    replaceMock.mockReset();
    vi.restoreAllMocks();
  });

  it('validates login input with Zod contract and submits admin credentials cleanly', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({
        user: {
          id: '550e8400-e29b-41d4-a716-446655440001',
          email: 'admin@san-gateway.local',
          role: 'superadmin',
          totpEnabled: false,
          passwordChangedAt: null,
          createdAt: new Date().toISOString(),
        },
        expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    render(<LoginPage />);
    fireEvent.change(screen.getByLabelText('Administrator email'), {
      target: { value: 'admin@san-gateway.local' },
    });
    fireEvent.change(screen.getByLabelText('Password'), {
      target: { value: 'ChangeMe123!Strong' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    await waitFor(() => expect(replaceMock).toHaveBeenCalledWith('/'));
  });

  it('renders Apps, generates one-time API key banner, and runs Flows dry-run trigger tester', async () => {
    const appId = '550e8400-e29b-41d4-a716-446655440010';
    const sessionId = '550e8400-e29b-41d4-a716-446655440020';
    const pageMeta = { current_page: 1, per_page: 50, total: 1, last_page: 1, has_more: false };

    const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.endsWith('/api/v1/auth/me')) {
        return Promise.resolve(
          jsonResponse({
            id: '550e8400-e29b-41d4-a716-446655440001',
            email: 'admin@san-gateway.local',
            role: 'superadmin',
            totpEnabled: false,
            passwordChangedAt: null,
            createdAt: new Date().toISOString(),
          })
        );
      }
      if (url.endsWith('/api/v1/system/info')) {
        return Promise.resolve(
          jsonResponse({
            version: '0.2.0',
            waDriver: 'waha_gows',
            nodeVersion: 'v22.0.0',
            uptimeSeconds: 10,
            setupChecklist: {
              passwordChanged: false,
              totpEnabled: false,
              hasActiveSession: true,
              hasApp: true,
              hasApiKey: false,
              completedSteps: 2,
              totalSteps: 5,
            },
            releaseNotes: [{ version: '0.2.0', date: '2026-12-11', highlights: ['New release'] }],
          })
        );
      }
      if (url.includes('/api/v1/apps?')) {
        return Promise.resolve(
          jsonResponse(
            [
              {
                id: appId,
                name: 'Demo Shop App',
                status: 'active',
                webhookUrl: 'https://shop.example.com/hook',
                hasWebhookSecret: true,
                createdAt: new Date().toISOString(),
              },
            ],
            pageMeta
          )
        );
      }
      if (url.includes('/api/v1/sessions?')) {
        return Promise.resolve(
          jsonResponse(
            [
              {
                id: sessionId,
                label: 'Main WA',
                providerSessionName: 'wa_main',
                phoneE164: '+33600000001',
                driver: 'waha_gows',
                status: 'active',
                warmupStartedAt: new Date().toISOString(),
                timelockUntil: null,
                hasProxy: false,
                createdAt: new Date().toISOString(),
              },
            ],
            pageMeta
          )
        );
      }
      if (url.endsWith('/api/v1/quotas')) {
        return Promise.resolve(jsonResponse([]));
      }
      if (url.endsWith(`/api/v1/apps/${appId}/keys`) && init?.method === 'POST') {
        return Promise.resolve(
          jsonResponse({
            apiKey: {
              id: '550e8400-e29b-41d4-a716-446655440030',
              appId,
              keyPrefix: 'san_live_1234',
              scopes: ['messages:write', 'messages:read'],
              revokedAt: null,
              lastUsedAt: null,
              createdAt: new Date().toISOString(),
            },
            plainKey: 'san_live_1234567890abcdef1234567890',
          })
        );
      }
      if (url.endsWith(`/api/v1/apps/${appId}/keys`)) {
        return Promise.resolve(jsonResponse([]));
      }
      return Promise.resolve(jsonResponse([]));
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<AppsClient />);
    await waitFor(() =>
      expect(screen.getAllByText('Demo Shop App').length).toBeGreaterThanOrEqual(1)
    );

    fireEvent.click(screen.getByRole('button', { name: '+ Generate Key' }));
    await waitFor(() =>
      expect(screen.getByText('san_live_1234567890abcdef1234567890')).toBeInTheDocument()
    );

    const defJson = JSON.stringify({
      ttlSeconds: 1800,
      triggers: [{ type: 'keyword', pattern: 'pack', initialState: 'menu_pack' }],
      states: { menu_pack: { onEnter: [{ type: 'reply_text', text: 'Menu' }], transitions: [] } },
    });
    render(<FlowDryRunTester definitionJson={defJson} />);
    fireEvent.click(screen.getByRole('button', { name: 'Simulate Trigger' }));
    expect(screen.getByText(/menu_pack/)).toBeInTheDocument();
  });

  it('supports keyboard tab switching to DLQ and triggers 1-click DLQ replay', async () => {
    const dlqId = '550e8400-e29b-41d4-a716-446655440099';
    const pageMeta = { current_page: 1, per_page: 20, total: 1, last_page: 1, has_more: false };

    const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.endsWith('/api/v1/auth/me')) {
        return Promise.resolve(
          jsonResponse({
            id: '550e8400-e29b-41d4-a716-446655440001',
            email: 'admin@san-gateway.local',
            role: 'superadmin',
            totpEnabled: false,
            passwordChangedAt: null,
            createdAt: new Date().toISOString(),
          })
        );
      }
      if (url.endsWith('/api/v1/system/info')) {
        return Promise.resolve(
          jsonResponse({
            version: '0.2.0',
            waDriver: 'waha_gows',
            nodeVersion: 'v22.0.0',
            uptimeSeconds: 10,
            setupChecklist: {
              passwordChanged: false,
              totpEnabled: false,
              hasActiveSession: false,
              hasApp: false,
              hasApiKey: false,
              completedSteps: 0,
              totalSteps: 5,
            },
            releaseNotes: [],
          })
        );
      }
      if (url.includes('/api/v1/logs/messages')) {
        return Promise.resolve(jsonResponse([], pageMeta));
      }
      if (url.includes('/api/v1/webhooks/dlq?')) {
        return Promise.resolve(
          jsonResponse(
            [
              {
                id: dlqId,
                appId: null,
                kind: 'webhook',
                eventType: 'message.inbound',
                payload: {},
                status: 'dlq',
                attempts: 5,
                nextRetryAt: new Date().toISOString(),
                lastError: 'HTTP 500 timeout',
                createdAt: new Date().toISOString(),
              },
            ],
            pageMeta
          )
        );
      }
      if (url.endsWith(`/api/v1/webhooks/dlq/${dlqId}/replay`) && init?.method === 'POST') {
        return Promise.resolve(
          jsonResponse({ id: dlqId, status: 'pending', requeuedAt: new Date().toISOString() })
        );
      }
      return Promise.resolve(jsonResponse([], pageMeta));
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<LogsClient />);
    const dlqTab = await screen.findByRole('tab', { name: 'Webhooks DLQ' });
    fireEvent.click(dlqTab);

    const replayBtn = await screen.findByRole('button', { name: 'Replay' });
    fireEvent.click(replayBtn);

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining(`/api/v1/webhooks/dlq/${dlqId}/replay`),
        expect.objectContaining({ method: 'POST' })
      )
    );
  });
});
