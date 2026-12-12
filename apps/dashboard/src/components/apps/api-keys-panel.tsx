'use client';

import type { ApiKeyDto } from '@san/contracts';
import { useI18n } from '../../i18n/i18n-context';
import { StatusBadge } from '../ui/state-views';

export function ApiKeysPanel({
  activeAppId,
  keys,
  revealedKey,
  onGenerate,
  onRevoke,
}: {
  readonly activeAppId: string;
  readonly keys: readonly ApiKeyDto[];
  readonly revealedKey: string | null;
  readonly onGenerate: () => Promise<void>;
  readonly onRevoke: (keyId: string) => Promise<void>;
}) {
  const { t } = useI18n();

  return (
    <section className="space-y-3 rounded-md border border-border bg-surface p-4">
      {revealedKey ? (
        <div role="status" className="space-y-2 rounded-md border border-primary/60 bg-surface-subtle p-3">
          <p className="text-xs font-bold text-primary">{t.apps.keysPanel.revealedTitle}</p>
          <div className="flex flex-wrap items-center gap-2">
            <code className="flex-1 break-all rounded-sm border border-border bg-surface px-3 py-2 font-mono text-xs text-on-surface">
              {revealedKey}
            </code>
            <button
              type="button"
              onClick={() => void navigator.clipboard.writeText(revealedKey)}
              className="inline-flex min-h-12 items-center rounded-sm bg-primary px-4 text-xs font-bold text-on-primary"
            >
              {t.apps.keysPanel.copy}
            </button>
          </div>
        </div>
      ) : null}

      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-bold text-on-surface">{t.apps.keysPanel.title}</h2>
        <button
          type="button"
          disabled={!activeAppId}
          onClick={() => void onGenerate()}
          className="inline-flex min-h-12 items-center rounded-sm bg-primary px-3 text-xs font-bold text-on-primary disabled:opacity-50"
        >
          {t.apps.keysPanel.generate}
        </button>
      </div>

      {keys.map((k) => (
        <div key={k.id} className="flex items-center justify-between gap-2 rounded-sm border border-border bg-surface-subtle p-3 text-xs">
          <div>
            <p className="font-mono font-semibold text-on-surface">{k.keyPrefix}…</p>
            <p className="text-on-surface-muted">{k.scopes.join(', ')}</p>
          </div>
          {k.revokedAt ? (
            <StatusBadge status="dlq" label={t.apps.keysPanel.revokedLabel} />
          ) : (
            <button
              type="button"
              onClick={() => void onRevoke(k.id)}
              className="inline-flex min-h-12 items-center rounded-sm border border-error/60 px-3 text-xs font-semibold text-on-surface"
            >
              {t.apps.keysPanel.revoke}
            </button>
          )}
        </div>
      ))}
    </section>
  );
}
