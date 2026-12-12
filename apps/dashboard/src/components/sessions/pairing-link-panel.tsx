'use client';

import type { CreatePairingLinkResponseData } from '@san/contracts';
import { useState } from 'react';
import { useI18n } from '../../i18n/i18n-context';

export function PairingLinkPanel({
  link,
  onRevoke,
  onClose,
}: {
  readonly link: CreatePairingLinkResponseData;
  readonly onRevoke: (sessionId: string) => Promise<void>;
  readonly onClose: () => void;
}) {
  const { t, formatTime } = useI18n();
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    await navigator.clipboard.writeText(link.pairUrl);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  };

  return (
    <section
      aria-label={t.sessions.pairingPanel.regionAria}
      className="space-y-3 rounded-md border border-accent/60 bg-surface p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-accent">
            {t.sessions.pairingPanel.badgePrefix} {link.ttlSeconds}s)
          </p>
          <p className="mt-0.5 text-xs text-on-surface-muted tabular-nums">
            {t.sessions.pairingPanel.expiresPrefix} {formatTime(link.expiresAt)} · {t.sessions.pairingPanel.singleViewerNote}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="inline-flex min-h-12 min-w-12 items-center justify-center rounded-sm border border-border px-3 text-xs text-on-surface-muted hover:text-on-surface"
        >
          {t.sessions.pairingPanel.close}
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <input
          type="text"
          readOnly
          aria-label={t.sessions.pairingPanel.urlAria}
          value={link.pairUrl}
          className="min-h-12 flex-1 rounded-sm border border-border bg-surface-subtle px-3 font-mono text-xs text-on-surface"
        />
        <button
          type="button"
          onClick={() => void handleCopy()}
          className="inline-flex min-h-12 min-w-12 items-center justify-center rounded-sm bg-primary px-4 text-xs font-bold text-on-primary hover:bg-primary-hover"
        >
          {copied ? t.sessions.pairingPanel.copied : t.sessions.pairingPanel.copy}
        </button>
        <a
          href={link.pairUrl}
          target="_blank"
          rel="noreferrer"
          className="inline-flex min-h-12 items-center justify-center rounded-sm border border-border bg-surface-subtle px-4 text-xs font-semibold text-on-surface hover:border-border-focus"
        >
          {t.sessions.pairingPanel.openPair}
        </a>
        <button
          type="button"
          onClick={() => void onRevoke(link.sessionId)}
          className="inline-flex min-h-12 items-center justify-center rounded-sm border border-error/60 bg-surface px-4 text-xs font-semibold text-on-surface hover:bg-error/10"
        >
          {t.sessions.pairingPanel.revoke}
        </button>
      </div>
    </section>
  );
}
