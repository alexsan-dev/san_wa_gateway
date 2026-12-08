'use client';

import { AdminUserDtoSchema, type AdminUserDto } from '@san/contracts';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, type ReactNode } from 'react';
import { z } from 'zod';
import { apiGetSuccess, apiMutateSuccess, ApiClientError } from '../../lib/api-client';
import { useSwrQuery } from '../../lib/use-swr-query';
import { ColdSkeletonRows, RevalidatingPill } from '../ui/state-views';
import { ThemeToggle } from '../ui/theme-toggle';

const NAV_ITEMS = [
  { href: '/', label: 'Supervision' },
  { href: '/sessions', label: 'Sessions WA' },
  { href: '/apps', label: 'Apps & Quotas' },
  { href: '/flows', label: 'Triggers & Flows' },
  { href: '/logs', label: 'Logs & DLQ' },
] as const;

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

  const authQuery = useSwrQuery<AdminUserDto>(
    'auth:me',
    (signal) => apiGetSuccess('/api/v1/auth/me', AdminUserDtoSchema, signal)
  );

  useEffect(() => {
    if (authQuery.error instanceof ApiClientError && authQuery.error.status === 401) {
      router.replace('/login');
    }
  }, [authQuery.error, router]);

  const handleLogout = async () => {
    await apiMutateSuccess('POST', '/api/v1/auth/logout', z.object({ revoked: z.literal(true) }));
    router.replace('/login');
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

  return (
    <div className="min-h-screen bg-background text-on-surface">
      <header className="sticky top-0 z-30 border-b border-border bg-surface">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-2">
          <div className="flex flex-wrap items-center gap-3">
            <Link
              href="/"
              className="inline-flex min-h-12 items-center gap-2.5 rounded-sm px-2 text-sm font-bold tracking-tight text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-focus"
            >
              <img
                src="/assets/branding/favicon-32x32.png"
                alt="SAN WhatsApp Gateway"
                width={28}
                height={28}
                className="rounded-sm"
              />
              <span>SAN WA</span>
              <span className="hidden rounded-sm border border-border bg-surface-subtle px-2 py-0.5 font-mono text-xs font-medium text-accent sm:inline">
                GOWS
              </span>
            </Link>

            <nav aria-label="Navigation principale" className="flex flex-wrap items-center gap-1">
              {NAV_ITEMS.map((item) => {
                const active = pathname === item.href;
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
              <span className="hidden font-mono text-xs text-on-surface-muted lg:inline">
                {authQuery.data.email}
              </span>
            ) : null}
            <ThemeToggle />
            <button
              type="button"
              onClick={() => void handleLogout()}
              className="inline-flex min-h-12 min-w-12 items-center justify-center rounded-sm border border-border bg-surface-subtle px-3 text-xs font-semibold text-on-surface hover:border-error/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-focus"
            >
              Déconnexion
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
    </div>
  );
}
