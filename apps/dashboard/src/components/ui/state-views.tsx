'use client';

import type { ReactNode } from 'react';
import { useI18n } from '../../i18n/i18n-context';
import { ApiClientError } from '../../lib/api-client';

export function StatusBadge({
  status,
  label,
}: {
  readonly status: 'active' | 'pairing' | 'timelock_463' | 'paused' | 'disconnected' | 'dlq' | string;
  readonly label?: string;
}) {
  const { t } = useI18n();
  const tone =
    status === 'active' || status === 'delivered' || status === 'sent'
      ? 'border-success/50 bg-success/15 text-on-surface [&>span]:bg-success'
      : status === 'pairing' || status === 'queued' || status === 'pending'
        ? 'border-accent/50 bg-accent/15 text-on-surface [&>span]:bg-accent'
        : status === 'timelock_463' || status === 'dlq' || status === 'failed' || status === 'suspended'
          ? 'border-error/60 bg-error/15 text-on-surface [&>span]:bg-error'
          : status === 'paused'
            ? 'border-warning/50 bg-warning/15 text-on-surface [&>span]:bg-warning'
            : 'border-border bg-surface text-on-surface [&>span]:bg-on-surface-muted';

  const statusMap = t.common.statusLabels as Record<string, string>;
  const resolvedLabel = label ?? statusMap[status] ?? status;

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium tabular-nums ${tone}`}
    >
      <span className="h-2 w-2 rounded-full" aria-hidden="true" />
      {resolvedLabel}
    </span>
  );
}

export function ColdSkeletonRows({ rows = 4 }: { readonly rows?: number }) {
  const { t } = useI18n();
  return (
    <div
      role="status"
      aria-label={t.common.states.loadingAria}
      className="space-y-3 rounded-md border border-border bg-surface p-4"
    >
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center justify-between gap-4 border-b border-border/60 pb-3 last:border-0 last:pb-0">
          <div className="h-5 w-44 animate-pulse rounded-sm bg-surface-subtle" />
          <div className="h-5 w-24 animate-pulse rounded-sm bg-surface-subtle" />
          <div className="h-5 w-20 animate-pulse rounded-sm bg-surface-subtle" />
        </div>
      ))}
    </div>
  );
}

export function RevalidatingPill({
  isRevalidating,
  isOffline,
  lastSyncedAt,
}: {
  readonly isRevalidating: boolean;
  readonly isOffline?: boolean;
  readonly lastSyncedAt?: Date | null;
}) {
  const { t, formatTime } = useI18n();
  if (!isRevalidating && !isOffline) return null;
  if (isOffline) {
    return (
      <span
        role="status"
        className="inline-flex items-center gap-2 rounded-full border border-warning/40 bg-warning/10 px-3 py-1 text-xs font-medium text-warning tabular-nums"
      >
        {t.common.states.offline}
        {lastSyncedAt ? ` · ${t.common.states.syncedAt} ${formatTime(lastSyncedAt)}` : ''}
      </span>
    );
  }
  return (
    <span
      role="status"
      className="inline-flex items-center gap-2 rounded-full border border-accent/40 bg-accent/10 px-3 py-1 text-xs font-medium text-accent"
    >
      {t.common.states.revalidating}
    </span>
  );
}

export function EmptyStateView({
  title,
  description,
  action,
}: {
  readonly title: string;
  readonly description: string;
  readonly action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-md border border-dashed border-border bg-surface p-8 text-center">
      <p className="text-sm font-semibold text-on-surface">{title}</p>
      <p className="mt-1 max-w-md text-xs text-on-surface-muted">{description}</p>
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

export function ErrorBanner({
  error,
  onRetry,
}: {
  readonly error: Error | null;
  readonly onRetry?: () => void;
}) {
  const { t } = useI18n();
  if (!error) return null;
  const codeMap = t.common.errorCodes as Record<string, string>;
  const localizedHint =
    error instanceof ApiClientError && codeMap[error.code] ? codeMap[error.code] : null;
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-error/50 bg-error/10 p-4 text-sm text-on-surface"
    >
      <div>
        <p className="font-semibold text-error">{t.common.states.errorTitle}</p>
        <p className="text-xs text-on-surface-muted">{localizedHint ?? error.message}</p>
        {localizedHint ? (
          <p className="mt-0.5 font-mono text-[11px] text-on-surface-muted/80">
            {error instanceof ApiClientError ? `${error.code}: ${error.message}` : error.message}
          </p>
        ) : null}
      </div>
      {onRetry ? (
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex min-h-12 min-w-12 items-center justify-center rounded-sm border border-error/50 bg-surface px-4 text-xs font-semibold text-on-surface hover:bg-surface-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-focus"
        >
          {t.common.states.retry}
        </button>
      ) : null}
    </div>
  );
}
