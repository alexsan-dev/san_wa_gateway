'use client';

import { CreateSessionRequestSchema, WaSessionDtoSchema } from '@san/contracts';
import { useState, type FormEvent } from 'react';
import { apiMutateSuccess } from '../../lib/api-client';

export function CreateSessionForm({
  onCreated,
  onError,
}: {
  readonly onCreated: () => Promise<void>;
  readonly onError: (err: Error) => void;
}) {
  const [label, setLabel] = useState('');
  const [providerSessionName, setProviderSessionName] = useState('');
  const [proxyUrl, setProxyUrl] = useState('');

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmedProvider = providerSessionName.trim();
    const payload = CreateSessionRequestSchema.safeParse({
      label,
      ...(trimmedProvider ? { providerSessionName: trimmedProvider } : {}),
      ...(proxyUrl.trim() ? { proxyUrl: proxyUrl.trim() } : {}),
    });
    if (!payload.success) {
      onError(new Error(payload.error.issues[0]?.message ?? 'Données session invalides'));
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
    <form onSubmit={(e) => void handleSubmit(e)} className="grid gap-3 rounded-md border border-border bg-surface p-4 md:grid-cols-4">
      <input
        type="text"
        required
        aria-label="Nom de session"
        value={label}
        onChange={(e) => setLabel(e.target.value)}
        placeholder="Ex: Numéro Boutique Principal"
        className="min-h-12 rounded-sm border border-border bg-surface-subtle px-3 text-xs text-on-surface"
      />
      <input
        type="text"
        aria-label="Identifiant session WAHA"
        value={providerSessionName}
        onChange={(e) => setProviderSessionName(e.target.value)}
        placeholder="default (WAHA Core) ou vide = auto"
        className="min-h-12 rounded-sm border border-border bg-surface-subtle px-3 font-mono text-xs text-on-surface"
      />
      <input
        type="url"
        aria-label="Proxy sticky optionnel"
        value={proxyUrl}
        onChange={(e) => setProxyUrl(e.target.value)}
        placeholder="http://user:pass@isp-proxy:port (optionnel)"
        className="min-h-12 rounded-sm border border-border bg-surface-subtle px-3 font-mono text-xs text-on-surface"
      />
      <button
        type="submit"
        className="inline-flex min-h-12 items-center justify-center rounded-sm bg-primary px-4 text-xs font-bold text-on-primary hover:bg-primary-hover"
      >
        + Nouvelle Session
      </button>
    </form>
  );
}
