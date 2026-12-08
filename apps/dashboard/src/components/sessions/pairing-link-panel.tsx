'use client';

import type { CreatePairingLinkResponseData } from '@san/contracts';
import { useState } from 'react';

export function PairingLinkPanel({
  link,
  onRevoke,
  onClose,
}: {
  readonly link: CreatePairingLinkResponseData;
  readonly onRevoke: (sessionId: string) => Promise<void>;
  readonly onClose: () => void;
}) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    await navigator.clipboard.writeText(link.pairUrl);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  };

  return (
    <section
      aria-label="Lien QR éphémère généré"
      className="space-y-3 rounded-md border border-accent/60 bg-surface p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-accent">
            Lien QR Éphémère Prêt (TTL {link.ttlSeconds}s)
          </p>
          <p className="mt-0.5 text-xs text-on-surface-muted tabular-nums">
            Expire à {new Date(link.expiresAt).toLocaleTimeString('fr-FR')} · Usage unique mono-spectateur
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="inline-flex min-h-12 min-w-12 items-center justify-center rounded-sm border border-border px-3 text-xs text-on-surface-muted hover:text-on-surface"
        >
          Fermer
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <input
          type="text"
          readOnly
          aria-label="URL de pairing signée"
          value={link.pairUrl}
          className="min-h-12 flex-1 rounded-sm border border-border bg-surface-subtle px-3 font-mono text-xs text-on-surface"
        />
        <button
          type="button"
          onClick={() => void handleCopy()}
          className="inline-flex min-h-12 min-w-12 items-center justify-center rounded-sm bg-primary px-4 text-xs font-bold text-on-primary hover:bg-primary-hover"
        >
          {copied ? 'Copié' : 'Copier'}
        </button>
        <a
          href={link.pairUrl}
          target="_blank"
          rel="noreferrer"
          className="inline-flex min-h-12 items-center justify-center rounded-sm border border-border bg-surface-subtle px-4 text-xs font-semibold text-on-surface hover:border-border-focus"
        >
          Ouvrir /pair
        </a>
        <button
          type="button"
          onClick={() => void onRevoke(link.sessionId)}
          className="inline-flex min-h-12 items-center justify-center rounded-sm border border-error/60 bg-surface px-4 text-xs font-semibold text-on-surface hover:bg-error/10"
        >
          Révoquer
        </button>
      </div>
    </section>
  );
}
