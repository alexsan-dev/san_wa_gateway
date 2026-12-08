'use client';

import { ColdSkeletonRows } from '../ui/state-views';

export type PairUiPhase =
  | 'booting'
  | 'ready'
  | 'open'
  | 'claimed_lock'
  | 'expired'
  | 'timelock_463'
  | 'error';

export function QrStatusPanel({
  phase,
  qrDataUrl,
  phoneE164,
  errMsg,
  onRefresh,
}: {
  readonly phase: PairUiPhase;
  readonly qrDataUrl: string | null;
  readonly phoneE164: string | null;
  readonly errMsg: string | null;
  readonly onRefresh: () => void;
}) {
  if (phase === 'booting') {
    return (
      <div className="w-full">
        <ColdSkeletonRows rows={3} />
      </div>
    );
  }

  if (phase === 'open') {
    return (
      <div role="status" className="w-full rounded-md border border-success/50 bg-surface p-6 text-center">
        <p className="text-base font-bold text-on-surface">WhatsApp connecté avec succès</p>
        <p className="mt-2 font-mono text-sm text-accent tabular-nums">
          {phoneE164 ?? 'Numéro actif vérifié'}
        </p>
        <p className="mt-2 text-xs text-on-surface-muted">Ce lien a été révoqué de façon définitive.</p>
      </div>
    );
  }

  if (phase === 'claimed_lock' || phase === 'expired' || phase === 'timelock_463' || phase === 'error') {
    const title =
      phase === 'claimed_lock'
        ? 'Lien déjà ouvert dans un autre navigateur'
        : phase === 'timelock_463'
          ? 'Session bloquée (Timelock 463)'
          : phase === 'expired'
            ? 'Lien QR expiré ou déjà consommé'
            : 'Erreur de session QR';
    return (
      <div role="alert" className="w-full rounded-md border border-error/50 bg-surface p-6 text-center">
        <p className="text-sm font-bold text-error">{title}</p>
        <p className="mt-2 text-xs text-on-surface-muted">{errMsg}</p>
      </div>
    );
  }

  return (
    <>
      {qrDataUrl ? (
        <div className="rounded-md bg-white p-4">
          <img src={qrDataUrl} alt="QR Code WhatsApp" width={224} height={224} />
        </div>
      ) : (
        <div className="flex h-56 w-56 items-center justify-center rounded-md border border-dashed border-border bg-surface text-xs text-on-surface-muted">
          Génération du QR GOWS…
        </div>
      )}

      {phase === 'ready' ? (
        <button
          type="button"
          onClick={onRefresh}
          className="inline-flex min-h-12 w-full items-center justify-center rounded-sm border border-border bg-surface px-4 text-xs font-semibold text-on-surface hover:border-border-focus focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-focus"
        >
          Actualiser l’état
        </button>
      ) : null}
    </>
  );
}
