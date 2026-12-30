'use client';

import { CreateSessionRequestSchema, WaSessionDtoSchema } from '@san/contracts';
import { useState, type FormEvent } from 'react';
import { useI18n } from '../../i18n/i18n-context';
import { apiMutateSuccess } from '../../lib/api-client';

export function CreateSessionForm({
  onCreated,
  onError,
}: {
  readonly onCreated: () => Promise<void>;
  readonly onError: (err: Error) => void;
}) {
  const { t } = useI18n();
  const [label, setLabel] = useState('');
  const [providerSessionName, setProviderSessionName] = useState('');
  const [proxyUrl, setProxyUrl] = useState('');

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmedProvider = providerSessionName.trim();
    const payload = CreateSessionRequestSchema.safeParse({
      label,
      driver: 'waha_gows',
      ...(trimmedProvider ? { providerSessionName: trimmedProvider } : {}),
      ...(proxyUrl.trim() ? { proxyUrl: proxyUrl.trim() } : {}),
    });
    if (!payload.success) {
      onError(new Error(payload.error.issues[0]?.message ?? t.sessions.form.invalidError));
      return;
    }
    try {
      await apiMutateSuccess('POST', '/api/v1/sessions', WaSessionDtoSchema, payload.data);
      setLabel('');
      setProviderSessionName('');
      setProxyUrl('');
      await onCreated();
    } catch (err) {
      onError(err instanceof Error ? err : new Error(String(err)));
    }
  };

  return (
    <form onSubmit={(e) => void handleSubmit(e)} className="grid gap-3 rounded-md border border-border bg-surface p-4 md:grid-cols-5">
      <input
        type="text"
        required
        aria-label={t.sessions.form.labelAria}
        value={label}
        onChange={(e) => setLabel(e.target.value)}
        placeholder={t.sessions.form.labelPlaceholder}
        className="min-h-12 rounded-sm border border-border bg-surface-subtle px-3 text-xs text-on-surface"
      />
      <input
        type="text"
        aria-label={t.sessions.form.providerAria}
        value={providerSessionName}
        onChange={(e) => setProviderSessionName(e.target.value)}
        placeholder={t.sessions.form.providerPlaceholder}
        className="min-h-12 rounded-sm border border-border bg-surface-subtle px-3 font-mono text-xs text-on-surface"
      />
      <select
        aria-label={t.sessions.form.driverAria}
        value="waha_gows"
        onChange={() => {}}
        className="min-h-12 rounded-sm border border-border bg-surface-subtle px-3 text-xs text-on-surface"
      >
        <option value="waha_gows">{t.sessions.form.driverWaha}</option>
        <option value="baileys" disabled>{t.sessions.form.driverBaileys}</option>
        <option value="meta_cloud" disabled>{t.sessions.form.driverMeta}</option>
      </select>
      <input
        type="url"
        aria-label={t.sessions.form.proxyAria}
        value={proxyUrl}
        onChange={(e) => setProxyUrl(e.target.value)}
        placeholder={t.sessions.form.proxyPlaceholder}
        className="min-h-12 rounded-sm border border-border bg-surface-subtle px-3 font-mono text-xs text-on-surface"
      />
      <button
        type="submit"
        className="inline-flex min-h-12 items-center justify-center rounded-sm bg-primary px-4 text-xs font-bold text-on-primary hover:bg-primary-hover"
      >
        {t.sessions.form.submit}
      </button>
    </form>
  );
}
