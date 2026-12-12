'use client';

import {
  AppDtoSchema,
  CreateFlowRequestSchema,
  FlowDefinitionSchema,
  FlowDtoSchema,
  FlowVersionDtoSchema,
} from '@san/contracts';
import { useState, type FormEvent } from 'react';
import { useI18n } from '../../i18n/i18n-context';
import { apiGetPaginated, apiMutateSuccess } from '../../lib/api-client';
import { useSwrQuery } from '../../lib/use-swr-query';
import { DashboardShell } from '../layout/dashboard-shell';
import { ColdSkeletonRows, EmptyStateView, ErrorBanner, StatusBadge } from '../ui/state-views';
import { FlowDryRunTester } from './flow-dry-run';
import { PACK_PRESET_JSON } from './pack-preset';

export function FlowsClient() {
  const { t } = useI18n();
  const [customName, setCustomName] = useState<string | null>(null);
  const [selectedAppId, setSelectedAppId] = useState('');
  const [definitionJson, setDefinitionJson] = useState(PACK_PRESET_JSON);
  const [actionError, setActionError] = useState<Error | null>(null);

  const flowName = customName ?? t.flows.defaultName;

  const flowsQuery = useSwrQuery('flows:list', (s) =>
    apiGetPaginated('/api/v1/flows?page=1&perPage=50', FlowDtoSchema, s)
  );
  const appsQuery = useSwrQuery('apps:for-flows', (s) =>
    apiGetPaginated('/api/v1/apps?page=1&perPage=50', AppDtoSchema, s)
  );

  const appId = selectedAppId || appsQuery.data?.items[0]?.id || '';

  const parseDef = () => {
    const raw = JSON.parse(definitionJson) as unknown;
    const checked = FlowDefinitionSchema.safeParse(raw);
    if (!checked.success) throw new Error(checked.error.issues[0]?.message ?? t.flows.invalidJsonError);
    return checked.data;
  };

  const handleCreateFlow = async (e: FormEvent) => {
    e.preventDefault();
    setActionError(null);
    try {
      const definition = parseDef();
      const body = CreateFlowRequestSchema.parse({ appId, name: flowName, definition });
      await apiMutateSuccess('POST', '/api/v1/flows', FlowDtoSchema, body);
      await flowsQuery.refetch();
    } catch (err) {
      setActionError(err instanceof Error ? err : new Error(String(err)));
    }
  };

  const handlePublishVersion = async (flowId: string) => {
    setActionError(null);
    try {
      const definition = parseDef();
      await apiMutateSuccess('POST', `/api/v1/flows/${flowId}/versions`, FlowVersionDtoSchema, {
        definition,
        activate: true,
      });
      await flowsQuery.refetch();
    } catch (err) {
      setActionError(err instanceof Error ? err : new Error(String(err)));
    }
  };

  const handleToggle = async (flowId: string, isEnabled: boolean) => {
    setActionError(null);
    try {
      await apiMutateSuccess('PATCH', `/api/v1/flows/${flowId}/toggle`, FlowDtoSchema, { isEnabled });
      await flowsQuery.refetch();
    } catch (err) {
      setActionError(err instanceof Error ? err : new Error(String(err)));
    }
  };

  const flows = flowsQuery.data?.items ?? [];

  return (
    <DashboardShell
      title={t.flows.title}
      subtitle={t.flows.subtitle}
      isRevalidating={flowsQuery.isRevalidating}
      isOffline={flowsQuery.isOffline}
      lastSyncedAt={flowsQuery.lastSyncedAt}
    >
      <ErrorBanner error={actionError ?? flowsQuery.error} onRetry={() => void flowsQuery.refetch()} />

      <div className="grid gap-6 lg:grid-cols-2">
        <form onSubmit={(e) => void handleCreateFlow(e)} className="space-y-3 rounded-md border border-border bg-surface p-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-on-surface">{t.flows.editorTitle}</h2>
            <button
              type="button"
              onClick={() => setDefinitionJson(PACK_PRESET_JSON)}
              className="inline-flex min-h-12 items-center rounded-sm border border-border px-3 text-xs font-semibold text-accent"
            >
              {t.flows.presetButton}
            </button>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <select
              aria-label={t.flows.appSelectAria}
              value={appId}
              onChange={(e) => setSelectedAppId(e.target.value)}
              className="min-h-12 rounded-sm border border-border bg-surface-subtle px-3 text-xs text-on-surface"
            >
              {(appsQuery.data?.items ?? []).map((a) => (
                <option key={a.id} value={a.id}>{a.name}</option>
              ))}
            </select>
            <input
              type="text"
              required
              aria-label={t.flows.nameAria}
              value={flowName}
              onChange={(e) => setCustomName(e.target.value)}
              className="min-h-12 rounded-sm border border-border bg-surface-subtle px-3 text-xs text-on-surface"
            />
          </div>
          <textarea
            aria-label={t.flows.definitionAria}
            rows={10}
            value={definitionJson}
            onChange={(e) => setDefinitionJson(e.target.value)}
            className="w-full rounded-sm border border-border bg-surface-subtle p-3 font-mono text-xs text-on-surface"
          />
          <FlowDryRunTester definitionJson={definitionJson} />
          <button
            type="submit"
            disabled={!appId}
            className="inline-flex min-h-12 w-full items-center justify-center rounded-sm bg-primary px-4 text-xs font-bold text-on-primary disabled:opacity-50"
          >
            {t.flows.createButton}
          </button>
        </form>

        <section className="space-y-3 rounded-md border border-border bg-surface p-4">
          <h2 className="text-sm font-bold text-on-surface">{t.flows.listTitle}</h2>
          {flowsQuery.isColdLoading ? (
            <ColdSkeletonRows rows={3} />
          ) : flows.length === 0 ? (
            <EmptyStateView
              title={t.flows.emptyTitle}
              description={t.flows.emptyDescription}
            />
          ) : (
            <ul className="space-y-3">
              {flows.map((f) => (
                <li key={f.id} className="space-y-2 rounded-sm border border-border bg-surface-subtle p-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-semibold text-on-surface">{f.name}</p>
                      <p className="font-mono text-on-surface-muted tabular-nums">
                        {t.flows.activeVersionLabel} v{f.activeVersion}
                      </p>
                    </div>
                    <StatusBadge
                      status={f.isEnabled ? 'active' : 'paused'}
                      label={f.isEnabled ? t.flows.statusEnabled : t.flows.statusDisabled}
                    />
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => void handleToggle(f.id, !f.isEnabled)}
                      className="inline-flex min-h-12 items-center rounded-sm border border-border bg-surface px-3 font-semibold text-on-surface"
                    >
                      {f.isEnabled ? t.flows.disableButton : t.flows.enableButton}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handlePublishVersion(f.id)}
                      className="inline-flex min-h-12 items-center rounded-sm border border-accent/50 bg-surface px-3 font-semibold text-on-surface"
                    >
                      {t.flows.publishPrefix}{f.activeVersion + 1}
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </DashboardShell>
  );
}
