'use client';

import {
  AuditLogDtoSchema,
  MessageDtoSchema,
  OutboxDlqItemDtoSchema,
  ReplayDlqResponseDataSchema,
} from '@san/contracts';
import { useState } from 'react';
import { apiGetPaginated, apiMutateSuccess } from '../../lib/api-client';
import { useSwrQuery } from '../../lib/use-swr-query';
import { DashboardShell } from '../layout/dashboard-shell';
import {
  ColdSkeletonRows,
  EmptyStateView,
  ErrorBanner,
  StatusBadge,
} from '../ui/state-views';

type LogsTab = 'messages' | 'dlq' | 'audit';

export function LogsClient() {
  const [tab, setTab] = useState<LogsTab>('messages');
  const [direction, setDirection] = useState('');
  const [page, setPage] = useState(1);
  const [actionError, setActionError] = useState<Error | null>(null);

  const msgUrl = `/api/v1/logs/messages?page=${page}&perPage=20${direction ? `&direction=${direction}` : ''}`;
  const messagesQuery = useSwrQuery(
    `logs:messages:${msgUrl}`,
    (s) => apiGetPaginated(msgUrl, MessageDtoSchema, s),
    tab === 'messages'
  );
  const dlqQuery = useSwrQuery(
    `logs:dlq:${page}`,
    (s) => apiGetPaginated(`/api/v1/webhooks/dlq?page=${page}&perPage=20`, OutboxDlqItemDtoSchema, s),
    tab === 'dlq'
  );
  const auditQuery = useSwrQuery(
    `logs:audit:${page}`,
    (s) => apiGetPaginated(`/api/v1/logs/audit?page=${page}&perPage=20`, AuditLogDtoSchema, s),
    tab === 'audit'
  );

  const activeQuery = tab === 'messages' ? messagesQuery : tab === 'dlq' ? dlqQuery : auditQuery;

  const handleReplayDlq = async (id: string) => {
    setActionError(null);
    try {
      await apiMutateSuccess('POST', `/api/v1/webhooks/dlq/${id}/replay`, ReplayDlqResponseDataSchema);
      await dlqQuery.refetch();
    } catch (err) {
      setActionError(err instanceof Error ? err : new Error(String(err)));
    }
  };

  return (
    <DashboardShell
      title="Logs Messages, Audit & Console DLQ"
      subtitle="Historique immuable, filtrage non-destructif SWR et rejeu des webhooks en échec."
      isRevalidating={activeQuery.isRevalidating}
      isOffline={activeQuery.isOffline}
      lastSyncedAt={activeQuery.lastSyncedAt}
    >
      <ErrorBanner error={actionError ?? activeQuery.error} onRetry={() => void activeQuery.refetch()} />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="tablist" className="flex flex-wrap gap-2">
          {(['messages', 'dlq', 'audit'] as const).map((t) => (
            <button
              key={t}
              type="button"
              role="tab"
              aria-selected={tab === t}
              onClick={() => { setTab(t); setPage(1); }}
              className={`inline-flex min-h-12 items-center rounded-sm border px-4 text-xs font-semibold ${
                tab === t
                  ? 'border-primary/60 bg-primary text-on-primary'
                  : 'border-border bg-surface text-on-surface'
              }`}
            >
              {t === 'messages' ? 'Messages' : t === 'dlq' ? 'Webhooks DLQ' : 'Audit Admin'}
            </button>
          ))}
        </div>

        {tab === 'messages' ? (
          <select
            aria-label="Filtrer direction messages"
            value={direction}
            onChange={(e) => { setDirection(e.target.value); setPage(1); }}
            className="min-h-12 rounded-sm border border-border bg-surface px-3 text-xs text-on-surface"
          >
            <option value="">Toutes directions</option>
            <option value="outbound">Sortants</option>
            <option value="inbound">Entrants</option>
          </select>
        ) : null}
      </div>

      {activeQuery.isColdLoading ? (
        <ColdSkeletonRows rows={5} />
      ) : tab === 'messages' ? (
        (messagesQuery.data?.items.length ?? 0) === 0 ? (
          <EmptyStateView title="Aucun message" description="Les échanges entrants et sortants apparaîtront ici." />
        ) : (
          <div className="overflow-x-auto rounded-md border border-border bg-surface">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-border text-on-surface-muted">
                  <th className="p-3 font-medium">Direction</th>
                  <th className="p-3 font-medium">Destinataire</th>
                  <th className="p-3 font-medium">Type</th>
                  <th className="p-3 font-medium">Statut</th>
                  <th className="p-3 font-medium">Horodatage</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {messagesQuery.data?.items.map((m) => (
                  <tr key={m.id}>
                    <td className="p-3 font-mono text-accent">{m.direction}</td>
                    <td className="p-3 font-mono tabular-nums">{m.remoteJid}</td>
                    <td className="p-3">{m.msgType}</td>
                    <td className="p-3"><StatusBadge status={m.status} /></td>
                    <td className="p-3 font-mono tabular-nums text-on-surface-muted">
                      {new Date(m.createdAt).toLocaleString('fr-FR')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      ) : tab === 'dlq' ? (
        (dlqQuery.data?.items.length ?? 0) === 0 ? (
          <EmptyStateView title="Aucun webhook en DLQ" description="Tous les webhooks sortants ont été livrés avec succès." />
        ) : (
          <ul className="space-y-2">
            {dlqQuery.data?.items.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border bg-surface p-4 text-xs">
                <div>
                  <p className="font-mono font-semibold text-on-surface">
                    {d.eventType} · <span className="tabular-nums">{d.attempts} tentative(s)</span>
                  </p>
                  <p className="mt-1 text-error">{d.lastError ?? 'Erreur inconnue'}</p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleReplayDlq(d.id)}
                  className="inline-flex min-h-12 items-center rounded-sm bg-primary px-4 text-xs font-bold text-on-primary"
                >
                  Rejouer
                </button>
              </li>
            ))}
          </ul>
        )
      ) : (auditQuery.data?.items.length ?? 0) === 0 ? (
        <EmptyStateView title="Journal d’audit vide" description="Les actions sensibles seront tracées ici." />
      ) : (
        <div className="overflow-x-auto rounded-md border border-border bg-surface">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-border text-on-surface-muted">
                <th className="p-3 font-medium">Action</th>
                <th className="p-3 font-medium">Acteur</th>
                <th className="p-3 font-medium">Cible</th>
                <th className="p-3 font-medium">Horodatage</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {auditQuery.data?.items.map((a) => (
                <tr key={a.id}>
                  <td className="p-3 font-mono font-semibold text-on-surface">{a.action}</td>
                  <td className="p-3 text-on-surface-muted">{a.actorType}:{a.actorId.slice(0, 8)}</td>
                  <td className="p-3 font-mono text-on-surface-muted">{a.targetType}</td>
                  <td className="p-3 font-mono tabular-nums text-on-surface-muted">
                    {new Date(a.createdAt).toLocaleString('fr-FR')}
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
