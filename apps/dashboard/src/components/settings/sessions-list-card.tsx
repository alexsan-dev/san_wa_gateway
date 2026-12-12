'use client';

import {
  AdminSessionDtoSchema,
  RevokeAdminSessionResponseDataSchema,
  type AdminSessionDto,
} from '@san/contracts';
import { useState } from 'react';
import { z } from 'zod';
import { useI18n } from '../../i18n/i18n-context';
import { apiGetSuccess, apiMutateSuccess } from '../../lib/api-client';
import { useSwrQuery } from '../../lib/use-swr-query';
import { ColdSkeletonRows, EmptyStateView, ErrorBanner, RevalidatingPill } from '../ui/state-views';

export function SessionsListCard() {
  const { t, formatDateTime } = useI18n();
  const [actionError, setActionError] = useState<Error | null>(null);
  const [revokingId, setRevokingId] = useState<string | null>(null);

  const sessionsQuery = useSwrQuery<AdminSessionDto[]>('auth:sessions', (signal) =>
    apiGetSuccess('/api/v1/auth/sessions', z.array(AdminSessionDtoSchema), signal)
  );

  const handleRevoke = async (id: string) => {
    setActionError(null);
    setRevokingId(id);
    try {
      await apiMutateSuccess(
        'DELETE',
        `/api/v1/auth/sessions/${id}`,
        RevokeAdminSessionResponseDataSchema
      );
      await sessionsQuery.refetch();
    } catch (err) {
      setActionError(err instanceof Error ? err : new Error(String(err)));
    } finally {
      setRevokingId(null);
    }
  };

  const rows = sessionsQuery.data ?? [];

  return (
    <section className="space-y-4 rounded-md border border-border bg-surface p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-bold text-on-surface">{t.settings.sessions.title}</h2>
          <p className="mt-1 text-xs text-on-surface-muted">{t.settings.sessions.subtitle}</p>
        </div>
        <RevalidatingPill
          isRevalidating={sessionsQuery.isRevalidating}
          isOffline={sessionsQuery.isOffline}
          lastSyncedAt={sessionsQuery.lastSyncedAt}
        />
      </div>

      <ErrorBanner error={actionError ?? sessionsQuery.error} onRetry={() => void sessionsQuery.refetch()} />

      {sessionsQuery.isColdLoading ? (
        <ColdSkeletonRows rows={3} />
      ) : rows.length === 0 ? (
        <EmptyStateView
          title={t.settings.sessions.emptyTitle}
          description={t.settings.sessions.emptyDescription}
        />
      ) : (
        <ul className="space-y-2">
          {rows.map((s) => (
            <li
              key={s.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-sm border border-border bg-surface-subtle p-3 text-xs"
            >
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono font-semibold text-on-surface">
                    {s.ipAddress ?? t.settings.sessions.unknownIp}
                  </span>
                  {s.current ? (
                    <span className="rounded-full border border-success/50 bg-success/15 px-2.5 py-0.5 text-xs font-semibold text-success">
                      {t.settings.sessions.currentBadge}
                    </span>
                  ) : null}
                </div>
                <p className="truncate text-on-surface-muted">
                  {s.userAgent ?? t.settings.sessions.unknownClient}
                </p>
                <p className="font-mono text-on-surface-muted tabular-nums">
                  {t.settings.sessions.createdLabel}: {formatDateTime(s.createdAt)} · {t.settings.sessions.lastSeenLabel}:{' '}
                  {s.lastSeenAt ? formatDateTime(s.lastSeenAt) : t.settings.sessions.neverSeen}
                </p>
              </div>

              {!s.current ? (
                <button
                  type="button"
                  disabled={revokingId === s.id}
                  onClick={() => void handleRevoke(s.id)}
                  className="inline-flex min-h-12 items-center rounded-sm border border-error/60 bg-surface px-4 text-xs font-semibold text-on-surface hover:bg-error/10 disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-focus"
                >
                  {revokingId === s.id ? t.settings.sessions.revoking : t.settings.sessions.revoke}
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
