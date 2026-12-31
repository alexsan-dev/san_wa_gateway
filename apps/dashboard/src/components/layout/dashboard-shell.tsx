'use client';

import {
  AdminUserDtoSchema,
  SystemInfoDtoSchema,
  type AdminUserDto,
  type SystemInfoDto,
} from '@san/contracts';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { z } from 'zod';
import { useI18n } from '../../i18n/i18n-context';
import { apiGetSuccess, apiMutateSuccess, ApiClientError } from '../../lib/api-client';
import { useRuntimeConfig } from '../../lib/runtime-config-context';
import { useSwrQuery } from '../../lib/use-swr-query';
import { LanguageSwitcher } from '../ui/language-switcher';
import { ColdSkeletonRows, RevalidatingPill } from '../ui/state-views';
import { ThemeToggle } from '../ui/theme-toggle';
import { WhatsNewModal } from './whats-new-modal';

const WHATS_NEW_SEEN_KEY = 'san_wa_whats_new_seen_version';

export function DashboardShell({
  title,
  subtitle,
  isRevalidating = false,
  isOffline = false,
  lastSyncedAt = null,
  headerAction,
  children,
}: {
  readonly title: string;
  readonly subtitle?: string;
  readonly isRevalidating?: boolean;
  readonly isOffline?: boolean;
  readonly lastSyncedAt?: Date | null;
  readonly headerAction?: ReactNode;
  readonly children: ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const { t } = useI18n();
  const { landingEnabled } = useRuntimeConfig();
  const [whatsNewOpen, setWhatsNewOpen] = useState(false);
  const [seenVersion, setSeenVersion] = useState<string | null>(null);

  const authQuery = useSwrQuery<AdminUserDto>('auth:me', (signal) =>
    apiGetSuccess('/api/v1/auth/me', AdminUserDtoSchema, signal)
  );
  const infoQuery = useSwrQuery<SystemInfoDto>(
    'system:info:shell',
    (signal) => apiGetSuccess('/api/v1/system/info', SystemInfoDtoSchema, signal),
    Boolean(authQuery.data)
  );

  useEffect(() => {
    if (typeof window !== 'undefined') {
      setSeenVersion(window.localStorage.getItem(WHATS_NEW_SEEN_KEY));
    }
  }, []);

  useEffect(() => {
    if (authQuery.error instanceof ApiClientError && authQuery.error.status === 401) {
      router.replace('/login');
    }
  }, [authQuery.error, router]);

  const handleLogout = async () => {
    await apiMutateSuccess('POST', '/api/v1/auth/logout', z.object({ revoked: z.literal(true) }));
    router.replace('/login');
  };

  const openWhatsNew = () => {
    setWhatsNewOpen(true);
    const ver = infoQuery.data?.version;
    if (ver && typeof window !== 'undefined') {
      window.localStorage.setItem(WHATS_NEW_SEEN_KEY, ver);
      setSeenVersion(ver);
    }
  };

  if (authQuery.isColdLoading) {
    return (
      <div className="min-h-screen bg-background text-on-surface">
        <div className="mx-auto max-w-7xl space-y-6 p-6">
          <div className="h-14 animate-pulse rounded-md border border-border bg-surface" />
          <ColdSkeletonRows rows={5} />
        </div>
      </div>
    );
  }

  if (authQuery.error instanceof ApiClientError && authQuery.error.status === 401) {
    return null;
  }

  const homeHref = landingEnabled ? '/dashboard' : '/';
  const navItems = [
    { href: homeHref, label: t.common.nav.overview },
    { href: '/sessions', label: t.common.nav.sessions },
    { href: '/apps', label: t.common.nav.apps },
    { href: '/flows', label: t.common.nav.flows },
    { href: '/logs', label: t.common.nav.logs },
    { href: '/settings', label: t.common.nav.settings },
  ] as const;

  const hasUnreadWhatsNew = Boolean(infoQuery.data?.version && infoQuery.data.version !== seenVersion);

  return (
    <div className="min-h-screen bg-background text-on-surface">
      <header className="sticky top-0 z-30 border-b border-border bg-surface">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-2">
          <div className="flex flex-wrap items-center gap-3">
            <Link
              href={homeHref}
              className="inline-flex min-h-12 items-center gap-2.5 rounded-sm px-2 text-sm font-bold tracking-tight text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-focus"
            >
              <img
                src="/assets/branding/favicon-32x32.png"
                alt={t.common.brandFull}
                width={28}
                height={28}
                className="rounded-sm"
              />
              <span>{t.common.brandShort}</span>
              <span className="hidden rounded-sm border border-border bg-surface-subtle px-2 py-0.5 font-mono text-xs font-medium text-accent sm:inline">
                {infoQuery.data?.waDriver ?? t.common.driverBadgeFallback}
              </span>
            </Link>

            <nav aria-label={t.common.navAriaLabel} className="flex flex-wrap items-center gap-1">
              {navItems.map((item) => {
                const active = pathname === item.href || (item.href === '/dashboard' && pathname === '/');
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={active ? 'page' : undefined}
                    className={`inline-flex min-h-12 items-center rounded-sm border px-3 text-xs font-semibold transition-colors duration-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-focus ${
                      active
                        ? 'border-primary/50 bg-primary text-on-primary'
                        : 'border-transparent text-on-surface-muted hover:border-border hover:bg-surface-subtle hover:text-on-surface'
                    }`}
                  >
                    {item.label}
                  </Link>
                );
              })}
            </nav>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <RevalidatingPill
              isRevalidating={isRevalidating}
              isOffline={isOffline}
              lastSyncedAt={lastSyncedAt}
            />
            {authQuery.data ? (
              <span className="hidden font-mono text-xs text-on-surface-muted xl:inline">
                {authQuery.data.email}
              </span>
            ) : null}
            <button
              type="button"
              onClick={openWhatsNew}
              aria-label={hasUnreadWhatsNew ? t.common.whatsNewUnreadAria : t.common.whatsNewButton}
              className="relative inline-flex min-h-12 items-center gap-1.5 rounded-sm border border-border bg-surface-subtle px-3 text-xs font-semibold text-on-surface hover:border-border-focus focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-focus"
            >
              <span>{t.common.whatsNewButton}</span>
              {hasUnreadWhatsNew ? (
                <span className="h-2 w-2 rounded-full bg-primary" aria-hidden="true" />
              ) : null}
            </button>
            <LanguageSwitcher />
            <ThemeToggle />
            <button
              type="button"
              onClick={() => void handleLogout()}
              className="inline-flex min-h-12 min-w-12 items-center justify-center rounded-sm border border-border bg-surface-subtle px-3 text-xs font-semibold text-on-surface hover:border-error/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-focus"
            >
              {t.common.logout}
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-6 px-4 py-6">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-4">
          <div>
            <h1 className="text-xl font-bold tracking-tight text-on-surface">{title}</h1>
            {subtitle ? <p className="mt-1 text-xs text-on-surface-muted">{subtitle}</p> : null}
          </div>
          {headerAction ? <div className="flex items-center gap-2">{headerAction}</div> : null}
        </div>
        {children}
      </main>

      <WhatsNewModal
        open={whatsNewOpen}
        systemInfo={infoQuery.data ?? null}
        onClose={() => setWhatsNewOpen(false)}
      />
    </div>
  );
}
