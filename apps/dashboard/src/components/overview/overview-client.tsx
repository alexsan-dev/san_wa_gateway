'use client';

import {
  LiveEventDtoSchema,
  MetricsSummaryDtoSchema,
  type LiveEventDto,
  type MetricsSummaryDto,
} from '@san/contracts';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { apiGetSuccess, getApiBaseUrl } from '../../lib/api-client';
import { useSwrQuery } from '../../lib/use-swr-query';
import { DashboardShell } from '../layout/dashboard-shell';
import { ColdSkeletonRows, EmptyStateView, ErrorBanner, StatusBadge } from '../ui/state-views';

export function OverviewClient() {
  const [liveEvents, setLiveEvents] = useState<LiveEventDto[]>([]);
  const [sseConnected, setSseConnected] = useState<boolean>(false);
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [search, setSearch] = useState<string>('');

  const metricsQuery = useSwrQuery<MetricsSummaryDto>('metrics:summary', (signal) =>
    apiGetSuccess('/api/v1/metrics/summary', MetricsSummaryDtoSchema, signal)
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
      title="Supervision Temps Réel"
      subtitle="Santé GOWS multi-sessions, quotas Anti-Ban et flux SSE."
      isRevalidating={metricsQuery.isRevalidating}
      isOffline={metricsQuery.isOffline}
      lastSyncedAt={metricsQuery.lastSyncedAt}
      headerAction={
        <div className="flex items-center gap-2">
          <StatusBadge
            status={sseConnected ? 'active' : 'paused'}
            label={sseConnected ? 'SSE En direct' : 'SSE Reconnexion'}
          />
          <Link
            href="/sessions"
            className="inline-flex min-h-12 items-center rounded-sm bg-primary px-4 text-xs font-bold text-on-primary hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-focus"
          >
            + Lien QR
          </Link>
        </div>
      }
    >
      <ErrorBanner error={metricsQuery.error} onRetry={() => void metricsQuery.refetch()} />

      {m && m.timelockedSessionsCount > 0 ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-error/60 bg-error/10 p-4">
          <p className="text-xs font-semibold text-on-surface tabular-nums">
            Circuit Breaker actif : {m.timelockedSessionsCount} session(s) en Timelock 463 (re-pairing bloqué).
          </p>
          <Link
            href="/sessions"
            className="inline-flex min-h-12 items-center rounded-sm border border-error/60 bg-surface px-3 text-xs font-semibold text-on-surface"
          >
            Inspecter sessions
          </Link>
        </div>
      ) : null}

      {metricsQuery.isColdLoading ? (
        <ColdSkeletonRows rows={4} />
      ) : m ? (
        <>
          <section aria-label="Indicateurs clés 24h" className="grid grid-cols-2 gap-px overflow-hidden rounded-md border border-border bg-border md:grid-cols-4">
            <div className="bg-surface p-4">
              <p className="text-xs text-on-surface-muted">Messages sortants 24h</p>
              <p className="mt-1 font-mono text-2xl font-bold text-on-surface tabular-nums">
                {m.messagesOutbound24h}
              </p>
            </div>
            <div className="bg-surface p-4">
              <p className="text-xs text-on-surface-muted">Messages entrants 24h</p>
              <p className="mt-1 font-mono text-2xl font-bold text-accent tabular-nums">
                {m.messagesInbound24h}
              </p>
            </div>
            <div className="bg-surface p-4">
              <p className="text-xs text-on-surface-muted">Sessions actives</p>
              <p className="mt-1 font-mono text-2xl font-bold text-success tabular-nums">
                {m.activeSessionsCount} / {m.perSession.length}
              </p>
            </div>
            <div className="bg-surface p-4">
              <p className="text-xs text-on-surface-muted">Webhooks en DLQ</p>
              <p className="mt-1 font-mono text-2xl font-bold text-error tabular-nums">{m.dlqCount}</p>
            </div>
          </section>

          <section className="grid gap-6 lg:grid-cols-5">
            <div className="space-y-3 rounded-md border border-border bg-surface p-4 lg:col-span-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-on-surface">Santé des Sessions WhatsApp</h2>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="search"
                    aria-label="Filtrer par nom de session"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Rechercher…"
                    className="min-h-12 rounded-sm border border-border bg-surface-subtle px-3 text-xs text-on-surface"
                  />
                  <select
                    aria-label="Filtrer par statut"
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value)}
                    className="min-h-12 rounded-sm border border-border bg-surface-subtle px-3 text-xs text-on-surface"
                  >
                    <option value="all">Tous statuts</option>
                    <option value="active">Actives</option>
                    <option value="pairing">Pairing</option>
                    <option value="timelock_463">Timelock 463</option>
                  </select>
                </div>
              </div>

              {filteredSessions.length === 0 ? (
                <EmptyStateView
                  title="Aucune session affichée"
                  description="Créez votre première session WhatsApp GOWS pour démarrer l'envoi."
                  action={
                    <Link
                      href="/sessions"
                      className="inline-flex min-h-12 items-center rounded-sm bg-primary px-4 text-xs font-bold text-on-primary"
                    >
                      Créer une session
                    </Link>
                  }
                />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-border text-on-surface-muted">
                        <th className="py-2 pr-3 font-medium">Session</th>
                        <th className="py-2 pr-3 font-medium">Statut</th>
                        <th className="py-2 pr-3 font-medium">Out 24h</th>
                        <th className="py-2 font-medium">In 24h</th>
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
                <h2 className="text-sm font-bold text-on-surface">Flux Temps Réel</h2>
                <Link href="/logs" className="inline-flex min-h-12 items-center px-2 text-xs font-semibold text-accent hover:underline">
                  Voir logs & DLQ →
                </Link>
              </div>
              {liveEvents.length === 0 ? (
                <EmptyStateView
                  title="En attente d'événements"
                  description="Les statuts d'envoi, messages entrants et transitions FSM apparaîtront ici en temps réel."
                />
              ) : (
                <ul className="space-y-2">
                  {liveEvents.map((ev, idx) => (
                    <li key={`${ev.timestamp}-${idx}`} className="rounded-sm border border-border bg-surface-subtle p-2.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-semibold text-accent">{ev.type}</span>
                        <span className="font-mono text-on-surface-muted tabular-nums">
                          {new Date(ev.timestamp).toLocaleTimeString('fr-FR')}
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
