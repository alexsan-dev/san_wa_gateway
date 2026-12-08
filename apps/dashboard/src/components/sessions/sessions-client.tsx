'use client';

import {
  CreatePairingLinkResponseDataSchema,
  RevokePairingLinksResponseDataSchema,
  WaSessionDtoSchema,
  type CreatePairingLinkResponseData,
  type WaSessionDto,
} from '@san/contracts';
import { useState } from 'react';
import { apiGetPaginated, apiMutateSuccess } from '../../lib/api-client';
import { useSwrQuery } from '../../lib/use-swr-query';
import { DashboardShell } from '../layout/dashboard-shell';
import { ColdSkeletonRows, EmptyStateView, ErrorBanner, StatusBadge } from '../ui/state-views';
import { CreateSessionForm } from './create-session-form';
import { PairingLinkPanel } from './pairing-link-panel';

function formatWarmupDay(startedAt: string | null): string {
  if (!startedAt) return 'J0/J30';
  const days = Math.max(1, Math.floor((Date.now() - Date.parse(startedAt)) / 86_400_000) + 1);
  return `J${Math.min(30, days)}/J30`;
}

export function SessionsClient() {
  const [actionError, setActionError] = useState<Error | null>(null);
  const [activeLink, setActiveLink] = useState<CreatePairingLinkResponseData | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');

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
      title="Sessions WhatsApp & Appairage QR"
      subtitle="Pilotage Sidecar GOWS, progression warm-up J1–J30, timelock 463 et liens QR signés #t=."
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
          aria-label="Rechercher une session"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Rechercher une session…"
          className="min-h-12 rounded-sm border border-border bg-surface px-3 text-xs text-on-surface"
        />
        <select
          aria-label="Filtrer par statut session"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="min-h-12 rounded-sm border border-border bg-surface px-3 text-xs text-on-surface"
        >
          <option value="all">Tous statuts</option>
          <option value="active">Actives</option>
          <option value="pairing">Pairing</option>
          <option value="paused">En pause</option>
          <option value="timelock_463">Timelock 463</option>
        </select>
      </div>

      {query.isColdLoading ? (
        <ColdSkeletonRows rows={4} />
      ) : rows.length === 0 ? (
        <EmptyStateView
          title="Aucune session WhatsApp"
          description="Ajoutez une session ci-dessus puis générez un lien QR éphémère."
        />
      ) : (
        <div className="overflow-x-auto rounded-md border border-border bg-surface">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-border text-on-surface-muted">
                <th className="p-3 font-medium">Label</th>
                <th className="p-3 font-medium">Numéro</th>
                <th className="p-3 font-medium">Statut</th>
                <th className="p-3 font-medium">Warm-up</th>
                <th className="p-3 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {rows.map((s) => (
                <tr key={s.id}>
                  <td className="p-3 font-semibold text-on-surface">{s.label}</td>
                  <td className="p-3 font-mono tabular-nums text-on-surface-muted">
                    {s.phoneE164 ?? 'Non appairé'}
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
                        Lien QR
                      </button>
                      <button
                        type="button"
                        disabled={s.status === 'timelock_463' || s.status === 'disconnected'}
                        onClick={() => void handleTogglePause(s)}
                        className="inline-flex min-h-12 items-center rounded-sm border border-border bg-surface-subtle px-3 text-xs font-semibold text-on-surface disabled:opacity-50"
                      >
                        {s.status === 'paused' ? 'Reprendre' : 'Pause'}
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
