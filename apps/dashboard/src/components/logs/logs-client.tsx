'use client';

import {
  AuditLogDtoSchema,
  MessageDtoSchema,
  OutboxDlqItemDtoSchema,
  ReplayDlqResponseDataSchema,
} from '@san/contracts';
import { useState } from 'react';
import { useI18n } from '../../i18n/i18n-context';
import { apiGetPaginated, apiMutateSuccess } from '../../lib/api-client';
import { useSwrQuery } from '../../lib/use-swr-query';
import { DashboardShell } from '../layout/dashboard-shell';
import { ColdSkeletonRows, EmptyStateView, ErrorBanner, StatusBadge } from '../ui/state-views';

type LogsTab = 'messages' | 'dlq' | 'audit';

export function LogsClient() {
  const { t, formatDateTime } = useI18n();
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
      title={t.logs.title}
      subtitle={t.logs.subtitle}
      isRevalidating={activeQuery.isRevalidating}
      isOffline={activeQuery.isOffline}
      lastSyncedAt={activeQuery.lastSyncedAt}
    >
      <ErrorBanner error={actionError ?? activeQuery.error} onRetry={() => void activeQuery.refetch()} />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="tablist" className="flex flex-wrap gap-2">
          {(['messages', 'dlq', 'audit'] as const).map((tabKey) => (
            <button
              key={tabKey}
              type="button"
              role="tab"
              aria-selected={tab === tabKey}
              onClick={() => { setTab(tabKey); setPage(1); }}
              className={`inline-flex min-h-12 items-center rounded-sm border px-4 text-xs font-semibold ${
                tab === tabKey
                  ? 'border-primary/60 bg-primary text-on-primary'
                  : 'border-border bg-surface text-on-surface'
              }`}
            >
              {t.logs.tabs[tabKey]}
            </button>
          ))}
        </div>

        {tab === 'messages' ? (
          <select
            aria-label={t.logs.directionFilterAria}
            value={direction}
            onChange={(e) => { setDirection(e.target.value); setPage(1); }}
            className="min-h-12 rounded-sm border border-border bg-surface px-3 text-xs text-on-surface"
          >
            <option value="">{t.logs.allDirections}</option>
            <option value="outbound">{t.logs.outbound}</option>
            <option value="inbound">{t.logs.inbound}</option>
          </select>
        ) : null}
      </div>

      {activeQuery.isColdLoading ? (
        <ColdSkeletonRows rows={5} />
      ) : tab === 'messages' ? (
        (messagesQuery.data?.items.length ?? 0) === 0 ? (
          <EmptyStateView title={t.logs.messagesEmptyTitle} description={t.logs.messagesEmptyDescription} />
        ) : (
          <div className="overflow-x-auto rounded-md border border-border bg-surface">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-border text-on-surface-muted">
                  <th className="p-3 font-medium">{t.logs.colDirection}</th>
                  <th className="p-3 font-medium">{t.logs.colRecipient}</th>
                  <th className="p-3 font-medium">{t.logs.colType}</th>
                  <th className="p-3 font-medium">{t.logs.colStatus}</th>
                  <th className="p-3 font-medium">{t.logs.colTimestamp}</th>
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
                      {formatDateTime(m.createdAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      ) : tab === 'dlq' ? (
        (dlqQuery.data?.items.length ?? 0) === 0 ? (
          <EmptyStateView title={t.logs.dlqEmptyTitle} description={t.logs.dlqEmptyDescription} />
        ) : (
          <ul className="space-y-2">
            {dlqQuery.data?.items.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border bg-surface p-4 text-xs">
                <div>
                  <p className="font-mono font-semibold text-on-surface">
                    {d.eventType} · <span className="tabular-nums">{d.attempts} {t.logs.attemptsSuffix}</span>
                  </p>
                  <p className="mt-1 text-error">{d.lastError ?? t.logs.unknownError}</p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleReplayDlq(d.id)}
                  className="inline-flex min-h-12 items-center rounded-sm bg-primary px-4 text-xs font-bold text-on-primary"
                >
                  {t.logs.replayButton}
                </button>
              </li>
            ))}
          </ul>
        )
      ) : (auditQuery.data?.items.length ?? 0) === 0 ? (
        <EmptyStateView title={t.logs.auditEmptyTitle} description={t.logs.auditEmptyDescription} />
      ) : (
        <div className="overflow-x-auto rounded-md border border-border bg-surface">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-border text-on-surface-muted">
                <th className="p-3 font-medium">{t.logs.colAction}</th>
                <th className="p-3 font-medium">{t.logs.colActor}</th>
                <th className="p-3 font-medium">{t.logs.colTarget}</th>
                <th className="p-3 font-medium">{t.logs.colTimestamp}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {auditQuery.data?.items.map((a) => (
                <tr key={a.id}>
                  <td className="p-3 font-mono font-semibold text-on-surface">{a.action}</td>
                  <td className="p-3 text-on-surface-muted">{a.actorType}:{a.actorId.slice(0, 8)}</td>
                  <td className="p-3 font-mono text-on-surface-muted">{a.targetType}</td>
                  <td className="p-3 font-mono tabular-nums text-on-surface-muted">
                    {formatDateTime(a.createdAt)}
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
