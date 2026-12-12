'use client';

import { useI18n } from '../../i18n/i18n-context';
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
  const { t } = useI18n();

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
        <p className="text-base font-bold text-on-surface">{t.pair.status.openTitle}</p>
        <p className="mt-2 font-mono text-sm text-accent tabular-nums">
          {phoneE164 ?? t.pair.status.verifiedNumberFallback}
        </p>
        <p className="mt-2 text-xs text-on-surface-muted">{t.pair.status.linkBurnedNote}</p>
      </div>
    );
  }

  if (phase === 'claimed_lock' || phase === 'expired' || phase === 'timelock_463' || phase === 'error') {
    const title =
      phase === 'claimed_lock'
        ? t.pair.status.claimedLockTitle
        : phase === 'timelock_463'
          ? t.pair.status.timelockTitle
          : phase === 'expired'
            ? t.pair.status.expiredTitle
            : t.pair.status.errorTitle;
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
          <img src={qrDataUrl} alt={t.pair.status.qrAlt} width={224} height={224} />
        </div>
      ) : (
        <div className="flex h-56 w-56 items-center justify-center rounded-md border border-dashed border-border bg-surface text-xs text-on-surface-muted">
          {t.pair.status.generatingQr}
        </div>
      )}

      {phase === 'ready' ? (
        <button
          type="button"
          onClick={onRefresh}
          className="inline-flex min-h-12 w-full items-center justify-center rounded-sm border border-border bg-surface px-4 text-xs font-semibold text-on-surface hover:border-border-focus focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-focus"
        >
          {t.pair.status.refreshStatus}
        </button>
      ) : null}
    </>
  );
}
