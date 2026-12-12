'use client';

import {
  LiveEventDtoSchema,
  MetricsSummaryDtoSchema,
  SystemInfoDtoSchema,
  type LiveEventDto,
  type MetricsSummaryDto,
  type SystemInfoDto,
} from '@san/contracts';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useI18n } from '../../i18n/i18n-context';
import { apiGetSuccess, getApiBaseUrl } from '../../lib/api-client';
import { useSwrQuery } from '../../lib/use-swr-query';
import { DashboardShell } from '../layout/dashboard-shell';
import { ColdSkeletonRows, EmptyStateView, ErrorBanner, StatusBadge } from '../ui/state-views';
import { OverviewKpis } from './overview-kpis';
import { SetupHelperCard } from './setup-helper-card';

export function OverviewClient() {
  const { t, formatTime } = useI18n();
  const [liveEvents, setLiveEvents] = useState<LiveEventDto[]>([]);
  const [sseConnected, setSseConnected] = useState<boolean>(false);
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [search, setSearch] = useState<string>('');

  const metricsQuery = useSwrQuery<MetricsSummaryDto>('metrics:summary', (signal) =>
    apiGetSuccess('/api/v1/metrics/summary', MetricsSummaryDtoSchema, signal)
  );
  const infoQuery = useSwrQuery<SystemInfoDto>('system:info:helper', (signal) =>
    apiGetSuccess('/api/v1/system/info', SystemInfoDtoSchema, signal)
  );

  useEffect(() => {
    const es = new EventSource(`${getApiBaseUrl()}/api/v1/events/stream`, { withCredentials: true });
    const onReady = () => setSseConnected(true);
    const onLive = (e: Event) => {
      const parsed = LiveEventDtoSchema.safeParse(JSON.parse((e as MessageEvent).data) as unknown);
      if (!parsed.success) return;
      setLiveEvents((prev) => [parsed.data, ...prev].slice(0, 15));
      void metricsQuery.refetch();
    };
    es.addEventListener('ready', onReady);
    es.addEventListener('live', onLive);
    es.onerror = () => setSseConnected(false);
    return () => {
      es.removeEventListener('ready', onReady);
      es.removeEventListener('live', onLive);
      es.close();
    };
  }, [metricsQuery.refetch]);

  const m = metricsQuery.data;
  const filteredSessions = (m?.perSession ?? []).filter((s) => {
    if (statusFilter !== 'all' && s.status !== statusFilter) return false;
    if (search.trim() && !s.label.toLowerCase().includes(search.trim().toLowerCase())) return false;
    return true;
  });

  return (
    <DashboardShell
      title={t.overview.title}
      subtitle={t.overview.subtitle}
      isRevalidating={metricsQuery.isRevalidating}
      isOffline={metricsQuery.isOffline}
      lastSyncedAt={metricsQuery.lastSyncedAt}
      headerAction={
        <div className="flex items-center gap-2">
          <StatusBadge
            status={sseConnected ? 'active' : 'paused'}
            label={sseConnected ? t.overview.sseLive : t.overview.sseReconnecting}
          />
          <Link
            href="/sessions"
            className="inline-flex min-h-12 items-center rounded-sm bg-primary px-4 text-xs font-bold text-on-primary hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-focus"
          >
            {t.overview.newQrLink}
          </Link>
        </div>
      }
    >
      <ErrorBanner
        error={metricsQuery.error}
        onRetry={() => {
          void metricsQuery.refetch();
          void infoQuery.refetch();
        }}
      />

      {m && m.timelockedSessionsCount > 0 ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-error/60 bg-error/10 p-4">
          <p className="text-xs font-semibold text-on-surface tabular-nums">
            {t.overview.timelockBannerPrefix} {m.timelockedSessionsCount} {t.overview.timelockBannerSuffix}
          </p>
          <Link
            href="/sessions"
            className="inline-flex min-h-12 items-center rounded-sm border border-error/60 bg-surface px-3 text-xs font-semibold text-on-surface"
          >
            {t.overview.inspectSessions}
          </Link>
        </div>
      ) : null}

      {metricsQuery.isColdLoading || infoQuery.isColdLoading ? (
        <ColdSkeletonRows rows={4} />
      ) : m ? (
        <>
          <SetupHelperCard info={infoQuery.data ?? null} />
          <OverviewKpis metrics={m} />

          <section className="grid gap-6 lg:grid-cols-5">
            <div className="space-y-3 rounded-md border border-border bg-surface p-4 lg:col-span-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-on-surface">{t.overview.sessionsHealthTitle}</h2>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="search"
                    aria-label={t.overview.filterNameAria}
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder={t.overview.filterPlaceholder}
                    className="min-h-12 rounded-sm border border-border bg-surface-subtle px-3 text-xs text-on-surface"
                  />
                  <select
                    aria-label={t.overview.filterStatusAria}
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value)}
                    className="min-h-12 rounded-sm border border-border bg-surface-subtle px-3 text-xs text-on-surface"
                  >
                    <option value="all">{t.overview.allStatuses}</option>
                    <option value="active">{t.overview.statusActive}</option>
                    <option value="pairing">{t.overview.statusPairing}</option>
                    <option value="timelock_463">{t.overview.statusTimelock}</option>
                  </select>
                </div>
              </div>

              {filteredSessions.length === 0 ? (
                <EmptyStateView
                  title={t.overview.emptyTitle}
                  description={t.overview.emptyDescription}
                  action={
                    <Link
                      href="/sessions"
                      className="inline-flex min-h-12 items-center rounded-sm bg-primary px-4 text-xs font-bold text-on-primary"
                    >
                      {t.overview.createSessionCta}
                    </Link>
                  }
                />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-border text-on-surface-muted">
                        <th className="py-2 pr-3 font-medium">{t.overview.colSession}</th>
                        <th className="py-2 pr-3 font-medium">{t.overview.colStatus}</th>
                        <th className="py-2 pr-3 font-medium">{t.overview.colOut24h}</th>
                        <th className="py-2 font-medium">{t.overview.colIn24h}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/60">
                      {filteredSessions.map((s) => (
                        <tr key={s.sessionId}>
                          <td className="py-2.5 pr-3 font-semibold text-on-surface">{s.label}</td>
                          <td className="py-2.5 pr-3"><StatusBadge status={s.status} /></td>
                          <td className="py-2.5 pr-3 font-mono tabular-nums">{s.outbound24h}</td>
                          <td className="py-2.5 font-mono tabular-nums">{s.inbound24h}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="space-y-3 rounded-md border border-border bg-surface p-4 lg:col-span-2">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-on-surface">{t.overview.liveFeedTitle}</h2>
                <Link href="/logs" className="inline-flex min-h-12 items-center px-2 text-xs font-semibold text-accent hover:underline">
                  {t.overview.viewLogsLink}
                </Link>
              </div>
              {liveEvents.length === 0 ? (
                <EmptyStateView
                  title={t.overview.liveEmptyTitle}
                  description={t.overview.liveEmptyDescription}
                />
              ) : (
                <ul className="space-y-2">
                  {liveEvents.map((ev, idx) => (
                    <li key={`${ev.timestamp}-${idx}`} className="rounded-sm border border-border bg-surface-subtle p-2.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-semibold text-accent">{ev.type}</span>
                        <span className="font-mono text-on-surface-muted tabular-nums">
                          {formatTime(ev.timestamp)}
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>
        </>
      ) : null}
    </DashboardShell>
  );
}
