import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import LoginPage from '../app/login/page';
import { SetupHelperCard } from '../components/overview/setup-helper-card';
import { SettingsClient } from '../components/settings/settings-client';
import { I18nProvider } from '../i18n/i18n-context';

const pushMock = vi.fn();
const replaceMock = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: pushMock, replace: replaceMock }),
  usePathname: () => '/settings',
}));

function okJson(data: unknown) {
  return {
    ok: true,
    status: 200,
    text: async () =>
      JSON.stringify({
        success: true,
        data,
        meta: { timestamp: new Date().toISOString(), version: 'v1', request_id: 'req-sec' },
      }),
  };
}

function errJson(status: number, code: string, message: string) {
  return {
    ok: false,
    status,
    text: async () =>
      JSON.stringify({
        success: false,
        data: null,
        error: { code, message },
        meta: { timestamp: new Date().toISOString(), version: 'v1', request_id: 'req-err' },
      }),
  };
}

describe('Dashboard i18n EN/FR, Login 2FA, /settings Security, Setup Helper & What\'s New', () => {
  beforeEach(() => {
    window.localStorage.clear();
    pushMock.mockReset();
    replaceMock.mockReset();
    vi.restoreAllMocks();
  });

  it('switches UI language EN <-> FR live and persists choice in localStorage', () => {
    vi.stubGlobal('fetch', vi.fn());
    render(
      <I18nProvider>
        <LoginPage />
      </I18nProvider>
    );

    expect(screen.getByRole('heading', { name: 'Administrator Console' })).toBeInTheDocument();
    const switchBtn = screen.getByRole('button', { name: 'Switch language to French' });
    fireEvent.click(switchBtn);

    expect(screen.getByRole('heading', { name: 'Console Administrateur' })).toBeInTheDocument();
    expect(window.localStorage.getItem('san_wa_locale')).toBe('fr');
  });

  it('handles TOTP_REQUIRED on login and submits 6-digit authenticator code', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(errJson(401, 'TOTP_REQUIRED', 'Two-factor authentication code required.'))
      .mockResolvedValueOnce(
        okJson({
          user: {
            id: '550e8400-e29b-41d4-a716-446655440001',
            email: 'admin@example.com',
            role: 'superadmin',
            totpEnabled: true,
            passwordChangedAt: new Date().toISOString(),
            createdAt: new Date().toISOString(),
          },
          expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
        })
      );
    vi.stubGlobal('fetch', fetchMock);

    render(
      <I18nProvider>
        <LoginPage />
      </I18nProvider>
    );

    fireEvent.change(screen.getByLabelText('Administrator email'), { target: { value: 'admin@example.com' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'ChangeMe123!Strong' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    const totpInput = await screen.findByLabelText('6-digit authenticator code');
    fireEvent.change(totpInput, { target: { value: '123456' } });
    fireEvent.click(screen.getByRole('button', { name: 'Verify & sign in' }));

    await waitFor(() => expect(replaceMock).toHaveBeenCalledWith('/'));
  });

  it('drives /settings password change, 2FA setup/enable, active sessions revoke, What\'s New & Setup Helper', async () => {
    let totpEnabled = false;
    const sessCurrent = '550e8400-e29b-41d4-a716-446655440101';
    const sessOther = '550e8400-e29b-41d4-a716-446655440102';

    const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.endsWith('/api/v1/auth/me')) {
        return Promise.resolve(
          okJson({
            id: '550e8400-e29b-41d4-a716-446655440001',
            email: 'admin@example.com',
            role: 'superadmin',
            totpEnabled,
            passwordChangedAt: null,
            createdAt: new Date().toISOString(),
          })
        );
      }
      if (url.endsWith('/api/v1/system/info')) {
        return Promise.resolve(
          okJson({
            version: '0.2.0',
            waDriver: 'waha_gows',
            nodeVersion: 'v22.0.0',
            uptimeSeconds: 42,
            setupChecklist: {
              passwordChanged: false,
              totpEnabled,
              hasActiveSession: true,
              hasApp: false,
              hasApiKey: false,
              completedSteps: 1,
              totalSteps: 5,
            },
            releaseNotes: [
              {
                version: '0.2.0',
                date: '2026-12-11',
                highlights: ['Production-first server installer and RFC 6238 TOTP 2FA.'],
              },
            ],
          })
        );
      }
      if (url.endsWith('/api/v1/auth/sessions') && (!init?.method || init.method === 'GET')) {
        return Promise.resolve(
          okJson([
            {
              id: sessCurrent,
              current: true,
              ipAddress: '127.0.0.1',
              userAgent: 'PrimaryBrowser',
              createdAt: new Date().toISOString(),
              lastSeenAt: new Date().toISOString(),
              expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
            },
            {
              id: sessOther,
              current: false,
              ipAddress: '203.0.113.10',
              userAgent: 'OtherBrowser',
              createdAt: new Date().toISOString(),
              lastSeenAt: null,
              expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
            },
          ])
        );
      }
      if (url.endsWith(`/api/v1/auth/sessions/${sessOther}`) && init?.method === 'DELETE') {
        return Promise.resolve(okJson({ id: sessOther, revoked: true }));
      }
      if (url.endsWith('/api/v1/auth/password')) {
        return Promise.resolve(
          okJson({
            passwordChanged: true,
            passwordChangedAt: new Date().toISOString(),
            revokedSessionsCount: 1,
          })
        );
      }
      if (url.endsWith('/api/v1/auth/2fa/setup')) {
        return Promise.resolve(
          okJson({
            otpauthUrl: 'otpauth://totp/SAN%20WhatsApp%20Gateway:admin@example.com?secret=JBSWY3DPEHPK3PXP',
            manualEntryKey: 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP',
            issuer: 'SAN WhatsApp Gateway',
            accountName: 'admin@example.com',
            expiresAt: new Date(Date.now() + 900_000).toISOString(),
            recoveryCodes: ['ABCD-2345', 'EFGH-6789', 'JKLM-2345', 'NPQR-6789', 'STUV-2345', 'WXYZ-6789', 'ABCD-9999', 'EFGH-8888'],
          })
        );
      }
      if (url.endsWith('/api/v1/auth/2fa/enable')) {
        totpEnabled = true;
        return Promise.resolve(okJson({ totpEnabled: true }));
      }
      return Promise.resolve(okJson({}));
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <I18nProvider>
        <SettingsClient />
        <SetupHelperCard />
      </I18nProvider>
    );

    await waitFor(() => expect(screen.getByText('Production Setup Checklist')).toBeInTheDocument());
    expect(await screen.findByText('OtherBrowser')).toBeInTheDocument();

    // Rotate password on /settings
    fireEvent.change(screen.getByLabelText('Current password'), { target: { value: 'ChangeMe123!Strong' } });
    fireEvent.change(screen.getByLabelText('New password'), { target: { value: 'UpdatedStrong#2026' } });
    fireEvent.change(screen.getByLabelText('Confirm new password'), { target: { value: 'UpdatedStrong#2026' } });
    fireEvent.click(screen.getByRole('button', { name: 'Update password' }));
    expect(await screen.findByText(/Password updated cleanly/)).toBeInTheDocument();

    // Open What's New modal from shell header
    fireEvent.click(screen.getByRole('button', { name: /What's New/ }));
    expect(await screen.findByText("What's New in SAN WhatsApp Gateway")).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));

    // Revoke secondary session
    fireEvent.click(screen.getByRole('button', { name: 'Revoke' }));
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining(`/api/v1/auth/sessions/${sessOther}`),
        expect.objectContaining({ method: 'DELETE' })
      )
    );

    // Start 2FA setup and confirm QR + 8 recovery codes + enable
    fireEvent.click(screen.getByRole('button', { name: 'Enable 2FA TOTP' }));
    await waitFor(() => expect(screen.getByAltText('Two-factor TOTP QR code')).toBeInTheDocument());
    expect(screen.getByText('ABCD-2345')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Authenticator 6-digit code'), { target: { value: '654321' } });
    fireEvent.click(screen.getByRole('button', { name: 'Verify & enable 2FA' }));
    await waitFor(() => expect(screen.getByText('Two-factor TOTP is protecting your administrator account.')).toBeInTheDocument());
  });
});
