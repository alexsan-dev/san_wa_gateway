'use client';

import {
  ApiKeyDtoSchema,
  AppDtoSchema,
  CreateApiKeyResponseDataSchema,
  CreateAppRequestSchema,
  QuotaDtoSchema,
  RevokeApiKeyResponseDataSchema,
  WaSessionDtoSchema,
} from '@san/contracts';
import { useState, type FormEvent } from 'react';
import { z } from 'zod';
import { useI18n } from '../../i18n/i18n-context';
import { apiGetPaginated, apiGetSuccess, apiMutateSuccess } from '../../lib/api-client';
import { useSwrQuery } from '../../lib/use-swr-query';
import { DashboardShell } from '../layout/dashboard-shell';
import { ColdSkeletonRows, EmptyStateView, ErrorBanner, StatusBadge } from '../ui/state-views';
import { ApiKeysPanel } from './api-keys-panel';
import { QuotaMatrix } from './quota-matrix';

export function AppsClient() {
  const { t } = useI18n();
  const [name, setName] = useState('');
  const [webhookUrl, setWebhookUrl] = useState('');
  const [webhookSecret, setWebhookSecret] = useState('');
  const [selectedAppId, setSelectedAppId] = useState<string>('');
  const [revealedKey, setRevealedKey] = useState<string | null>(null);
  const [actionError, setActionError] = useState<Error | null>(null);

  const appsQuery = useSwrQuery('apps:list', (s) =>
    apiGetPaginated('/api/v1/apps?page=1&perPage=50', AppDtoSchema, s)
  );
  const sessionsQuery = useSwrQuery('sessions:mini', (s) =>
    apiGetPaginated('/api/v1/sessions?page=1&perPage=50', WaSessionDtoSchema, s)
  );
  const quotasQuery = useSwrQuery('quotas:list', (s) =>
    apiGetSuccess('/api/v1/quotas', z.array(QuotaDtoSchema), s)
  );

  const activeAppId = selectedAppId || appsQuery.data?.items[0]?.id || '';
  const keysQuery = useSwrQuery(
    `apps:keys:${activeAppId}`,
    (s) => apiGetSuccess(`/api/v1/apps/${activeAppId}/keys`, z.array(ApiKeyDtoSchema), s),
    Boolean(activeAppId)
  );

  const handleCreateApp = async (e: FormEvent) => {
    e.preventDefault();
    setActionError(null);
    const parsed = CreateAppRequestSchema.safeParse({
      name,
      ...(webhookUrl.trim() ? { webhookUrl: webhookUrl.trim() } : {}),
      ...(webhookSecret.trim() ? { webhookSecret: webhookSecret.trim() } : {}),
    });
    if (!parsed.success) {
      setActionError(new Error(parsed.error.issues[0]?.message ?? t.apps.form.invalidError));
      return;
    }
    try {
      const created = await apiMutateSuccess('POST', '/api/v1/apps', AppDtoSchema, parsed.data);
      setName('');
      setWebhookUrl('');
      setWebhookSecret('');
      setSelectedAppId(created.id);
      await appsQuery.refetch();
    } catch (err) {
      setActionError(err instanceof Error ? err : new Error(String(err)));
    }
  };

  const handleGenerateKey = async () => {
    if (!activeAppId) return;
    setActionError(null);
    try {
      const created = await apiMutateSuccess(
        'POST',
        `/api/v1/apps/${activeAppId}/keys`,
        CreateApiKeyResponseDataSchema,
        { scopes: ['messages:write', 'messages:read'] }
      );
      setRevealedKey(created.plainKey);
      await keysQuery.refetch();
    } catch (err) {
      setActionError(err instanceof Error ? err : new Error(String(err)));
    }
  };

  const handleRevokeKey = async (keyId: string) => {
    if (!activeAppId) return;
    setActionError(null);
    try {
      await apiMutateSuccess(
        'DELETE',
        `/api/v1/apps/${activeAppId}/keys/${keyId}`,
        RevokeApiKeyResponseDataSchema
      );
      await keysQuery.refetch();
    } catch (err) {
      setActionError(err instanceof Error ? err : new Error(String(err)));
    }
  };

  const apps = appsQuery.data?.items ?? [];

  return (
    <DashboardShell
      title={t.apps.title}
      subtitle={t.apps.subtitle}
      isRevalidating={appsQuery.isRevalidating || quotasQuery.isRevalidating}
      isOffline={appsQuery.isOffline}
      lastSyncedAt={appsQuery.lastSyncedAt}
    >
      <ErrorBanner error={actionError ?? appsQuery.error} onRetry={() => void appsQuery.refetch()} />

      <form onSubmit={(e) => void handleCreateApp(e)} className="grid gap-3 rounded-md border border-border bg-surface p-4 md:grid-cols-4">
        <input
          type="text"
          required
          aria-label={t.apps.form.nameAria}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={t.apps.form.namePlaceholder}
          className="min-h-12 rounded-sm border border-border bg-surface-subtle px-3 text-xs text-on-surface"
        />
        <input
          type="url"
          aria-label={t.apps.form.webhookUrlAria}
          value={webhookUrl}
          onChange={(e) => setWebhookUrl(e.target.value)}
          placeholder={t.apps.form.webhookUrlPlaceholder}
          className="min-h-12 rounded-sm border border-border bg-surface-subtle px-3 font-mono text-xs text-on-surface"
        />
        <input
          type="password"
          aria-label={t.apps.form.webhookSecretAria}
          value={webhookSecret}
          onChange={(e) => setWebhookSecret(e.target.value)}
          placeholder={t.apps.form.webhookSecretPlaceholder}
          className="min-h-12 rounded-sm border border-border bg-surface-subtle px-3 text-xs text-on-surface"
        />
        <button
          type="submit"
          className="inline-flex min-h-12 items-center justify-center rounded-sm bg-primary px-4 text-xs font-bold text-on-primary"
        >
          {t.apps.form.submit}
        </button>
      </form>

      {appsQuery.isColdLoading ? (
        <ColdSkeletonRows rows={3} />
      ) : apps.length === 0 ? (
        <EmptyStateView
          title={t.apps.emptyTitle}
          description={t.apps.emptyDescription}
        />
      ) : (
        <div className="grid gap-6 lg:grid-cols-2">
          <section className="space-y-2 rounded-md border border-border bg-surface p-4">
            <h2 className="text-sm font-bold text-on-surface">{t.apps.registeredTitle}</h2>
            <ul className="space-y-2">
              {apps.map((a) => (
                <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 rounded-sm border border-border bg-surface-subtle p-3 text-xs">
                  <div>
                    <p className="font-semibold text-on-surface">{a.name}</p>
                    <p className="font-mono text-on-surface-muted">{a.webhookUrl ?? t.apps.noWebhook}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusBadge status={a.status} />
                    <button
                      type="button"
                      onClick={() => setSelectedAppId(a.id)}
                      className="inline-flex min-h-12 items-center rounded-sm border border-border bg-surface px-3 text-xs font-semibold text-on-surface"
                    >
                      {t.apps.selectKeysButton}
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </section>

          <ApiKeysPanel
            activeAppId={activeAppId}
            keys={keysQuery.data ?? []}
            revealedKey={revealedKey}
            onGenerate={handleGenerateKey}
            onRevoke={handleRevokeKey}
          />
        </div>
      )}

      <QuotaMatrix
        apps={apps}
        sessions={sessionsQuery.data?.items ?? []}
        quotas={quotasQuery.data ?? []}
        onSaved={() => quotasQuery.refetch()}
        onError={setActionError}
      />
    </DashboardShell>
  );
}
