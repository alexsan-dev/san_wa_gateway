'use client';

import {
  CreatePairingLinkResponseDataSchema,
  RevokePairingLinksResponseDataSchema,
  WaSessionDtoSchema,
  type CreatePairingLinkResponseData,
  type WaSessionDto,
} from '@san/contracts';
import { useState } from 'react';
import { useI18n } from '../../i18n/i18n-context';
import { apiGetPaginated, apiMutateSuccess } from '../../lib/api-client';
import { useSwrQuery } from '../../lib/use-swr-query';
import { DashboardShell } from '../layout/dashboard-shell';
import { ColdSkeletonRows, EmptyStateView, ErrorBanner, StatusBadge } from '../ui/state-views';
import { CreateSessionForm } from './create-session-form';
import { PairingLinkPanel } from './pairing-link-panel';

export function SessionsClient() {
  const { t } = useI18n();
  const [actionError, setActionError] = useState<Error | null>(null);
  const [activeLink, setActiveLink] = useState<CreatePairingLinkResponseData | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');

  const formatWarmupDay = (startedAt: string | null): string => {
    const p = t.sessions.warmupDayPrefix;
    const tot = t.sessions.warmupDayTotal;
    if (!startedAt) return `${p}0${tot}`;
    const days = Math.max(1, Math.floor((Date.now() - Date.parse(startedAt)) / 86_400_000) + 1);
    return `${p}${Math.min(30, days)}${tot}`;
  };

  const query = useSwrQuery('sessions:list', (signal) =>
    apiGetPaginated('/api/v1/sessions?page=1&perPage=50', WaSessionDtoSchema, signal)
  );

  const handleGenerateQr = async (sessionId: string) => {
    setActionError(null);
    try {
      const link = await apiMutateSuccess(
        'POST',
        `/api/v1/sessions/${sessionId}/pairing-links`,
        CreatePairingLinkResponseDataSchema
      );
      setActiveLink(link);
      await query.refetch();
    } catch (err) {
      setActionError(err instanceof Error ? err : new Error(String(err)));
    }
  };

  const handleRevokeLinks = async (sessionId: string) => {
    setActionError(null);
    try {
      await apiMutateSuccess(
        'DELETE',
        `/api/v1/sessions/${sessionId}/pairing-links`,
        RevokePairingLinksResponseDataSchema
      );
      setActiveLink(null);
      await query.refetch();
    } catch (err) {
      setActionError(err instanceof Error ? err : new Error(String(err)));
    }
  };

  const handleTogglePause = async (sess: WaSessionDto) => {
    setActionError(null);
    const nextStatus = sess.status === 'paused' ? 'active' : 'paused';
    try {
      await apiMutateSuccess('PATCH', `/api/v1/sessions/${sess.id}`, WaSessionDtoSchema, {
        status: nextStatus,
      });
      await query.refetch();
    } catch (err) {
      setActionError(err instanceof Error ? err : new Error(String(err)));
    }
  };

  const rows = (query.data?.items ?? []).filter((s) => {
    if (statusFilter !== 'all' && s.status !== statusFilter) return false;
    if (search.trim() && !s.label.toLowerCase().includes(search.trim().toLowerCase())) return false;
    return true;
  });

  return (
    <DashboardShell
      title={t.sessions.title}
      subtitle={t.sessions.subtitle}
      isRevalidating={query.isRevalidating}
      isOffline={query.isOffline}
      lastSyncedAt={query.lastSyncedAt}
    >
      <ErrorBanner error={actionError ?? query.error} onRetry={() => void query.refetch()} />

      {activeLink ? (
        <PairingLinkPanel
          link={activeLink}
          onRevoke={handleRevokeLinks}
          onClose={() => setActiveLink(null)}
        />
      ) : null}

      <CreateSessionForm
        onCreated={() => query.refetch()}
        onError={setActionError}
      />

      <div className="flex flex-wrap items-center gap-2">
        <input
          type="search"
          aria-label={t.sessions.searchAria}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={t.sessions.searchPlaceholder}
          className="min-h-12 rounded-sm border border-border bg-surface px-3 text-xs text-on-surface"
        />
        <select
          aria-label={t.sessions.filterStatusAria}
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="min-h-12 rounded-sm border border-border bg-surface px-3 text-xs text-on-surface"
        >
          <option value="all">{t.sessions.allStatuses}</option>
          <option value="active">{t.sessions.statusActive}</option>
          <option value="pairing">{t.sessions.statusPairing}</option>
          <option value="paused">{t.sessions.statusPaused}</option>
          <option value="timelock_463">{t.sessions.statusTimelock}</option>
        </select>
      </div>

      {query.isColdLoading ? (
        <ColdSkeletonRows rows={4} />
      ) : rows.length === 0 ? (
        <EmptyStateView
          title={t.sessions.emptyTitle}
          description={t.sessions.emptyDescription}
        />
      ) : (
        <div className="overflow-x-auto rounded-md border border-border bg-surface">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-border text-on-surface-muted">
                <th className="p-3 font-medium">{t.sessions.colLabel}</th>
                <th className="p-3 font-medium">{t.sessions.colPhone}</th>
                <th className="p-3 font-medium">{t.sessions.colStatus}</th>
                <th className="p-3 font-medium">{t.sessions.colWarmup}</th>
                <th className="p-3 text-right font-medium">{t.sessions.colActions}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {rows.map((s) => (
                <tr key={s.id}>
                  <td className="p-3 font-semibold text-on-surface">{s.label}</td>
                  <td className="p-3 font-mono tabular-nums text-on-surface-muted">
                    {s.phoneE164 ?? t.sessions.unpaired}
                  </td>
                  <td className="p-3"><StatusBadge status={s.status} /></td>
                  <td className="p-3 font-mono tabular-nums text-on-surface">
                    {formatWarmupDay(s.warmupStartedAt)}
                  </td>
                  <td className="p-3">
                    <div className="flex flex-wrap justify-end gap-2">
                      <button
                        type="button"
                        disabled={s.status === 'timelock_463'}
                        onClick={() => void handleGenerateQr(s.id)}
                        className="inline-flex min-h-12 items-center rounded-sm bg-primary px-3 text-xs font-bold text-on-primary disabled:opacity-50"
                      >
                        {t.sessions.qrLinkButton}
                      </button>
                      <button
                        type="button"
                        disabled={s.status === 'timelock_463' || s.status === 'disconnected'}
                        onClick={() => void handleTogglePause(s)}
                        className="inline-flex min-h-12 items-center rounded-sm border border-border bg-surface-subtle px-3 text-xs font-semibold text-on-surface disabled:opacity-50"
                      >
                        {s.status === 'paused' ? t.sessions.resumeButton : t.sessions.pauseButton}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </DashboardShell>
  );
}
