import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import LoginPage from '../app/login/page';
import { LandingPage } from '../components/landing/landing-page';
import { I18nProvider } from '../i18n/i18n-context';
import { isLandingPageEnabled } from '../lib/landing-config';
import { RuntimeConfigProvider } from '../lib/runtime-config-context';

const pushMock = vi.fn();
const replaceMock = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: pushMock, replace: replaceMock }),
  usePathname: () => '/',
}));

describe('Optional Landing Page & Runtime Toggle', () => {
  const originalEnv = process.env.ENABLE_LANDING_PAGE;

  beforeEach(() => {
    pushMock.mockReset();
    replaceMock.mockReset();
    vi.restoreAllMocks();
    window.localStorage.clear();
    if (originalEnv === undefined) {
      delete process.env.ENABLE_LANDING_PAGE;
    } else {
      process.env.ENABLE_LANDING_PAGE = originalEnv;
    }
  });

  it('parses ENABLE_LANDING_PAGE flag strictly (default false)', () => {
    delete process.env.ENABLE_LANDING_PAGE;
    expect(isLandingPageEnabled()).toBe(false);

    process.env.ENABLE_LANDING_PAGE = 'false';
    expect(isLandingPageEnabled()).toBe(false);

    process.env.ENABLE_LANDING_PAGE = 'true';
    expect(isLandingPageEnabled()).toBe(true);

    process.env.ENABLE_LANDING_PAGE = '1';
    expect(isLandingPageEnabled()).toBe(true);

    process.env.ENABLE_LANDING_PAGE = 'yes';
    expect(isLandingPageEnabled()).toBe(true);
  });

  it('renders narrative, comparison table, stub selector, copy button, and EN/FR switch', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });

    render(
      <RuntimeConfigProvider landingEnabled={true}>
        <I18nProvider>
          <LandingPage />
        </I18nProvider>
      </RuntimeConfigProvider>
    );

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('ONE WHATSAPP LINE.');
    expect(screen.getByText('Green-API')).toBeInTheDocument();
    expect(screen.getByText('Evolution API')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Sign In' })).toHaveAttribute('href', '/login');

    fireEvent.click(screen.getByRole('button', { name: /SHOP ORDERS/i }));
    expect(screen.getByText(/SELECTED LANE 02/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Copy install command' }));
    await waitFor(() =>
      expect(writeText).toHaveBeenCalledWith('sudo npx @alexsan-dev/san-wa-gateway')
    );

    fireEvent.click(screen.getByRole('button', { name: 'Switch language to French' }));
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('UN NUM');
  });

  it('redirects login to /dashboard and renders back-to-landing link when enabled', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            success: true,
            data: {
              user: {
                id: '550e8400-e29b-41d4-a716-446655440001',
                email: 'admin@san-gateway.local',
                role: 'superadmin',
                totpEnabled: false,
                passwordChangedAt: null,
                createdAt: new Date().toISOString(),
              },
              expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
            },
            meta: { timestamp: new Date().toISOString(), version: 'v1', request_id: 'req-1' },
          }),
      })
    );

    render(
      <RuntimeConfigProvider landingEnabled={true}>
        <I18nProvider>
          <LoginPage />
        </I18nProvider>
      </RuntimeConfigProvider>
    );

    expect(screen.getByRole('link', { name: 'Back to overview page' })).toHaveAttribute('href', '/');
    fireEvent.change(screen.getByLabelText('Administrator email'), {
      target: { value: 'admin@san-gateway.local' },
    });
    fireEvent.change(screen.getByLabelText('Password'), {
      target: { value: 'ChangeMe123!Strong' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    await waitFor(() => expect(replaceMock).toHaveBeenCalledWith('/dashboard'));
  });
});
