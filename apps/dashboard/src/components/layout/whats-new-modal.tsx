'use client';

import type { SystemInfoDto } from '@san/contracts';
import { useEffect } from 'react';
import { useI18n } from '../../i18n/i18n-context';

export function WhatsNewModal({
  open,
  systemInfo,
  onClose,
}: {
  readonly open: boolean;
  readonly systemInfo: SystemInfoDto | null;
  readonly onClose: () => void;
}) {
  const { t } = useI18n();

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="whats-new-title"
    >
      <div className="max-h-[85vh] w-full max-w-lg space-y-4 overflow-y-auto rounded-lg border border-border bg-surface p-6 shadow-lg">
        <div className="flex items-start justify-between gap-3 border-b border-border pb-3">
          <div>
            <h2 id="whats-new-title" className="text-base font-bold text-on-surface">
              {t.common.whatsNewModal.title}
            </h2>
            {systemInfo ? (
              <p className="mt-1 font-mono text-xs text-on-surface-muted tabular-nums">
                {t.common.whatsNewModal.versionLabel} v{systemInfo.version} · {t.common.whatsNewModal.driverLabel}:{' '}
                {systemInfo.waDriver} · {t.common.whatsNewModal.nodeLabel} {systemInfo.nodeVersion}
              </p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex min-h-12 min-w-12 items-center justify-center rounded-sm border border-border bg-surface-subtle px-3 text-xs font-semibold text-on-surface hover:border-border-focus focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-focus"
          >
            {t.common.whatsNewModal.close}
          </button>
        </div>

        {!systemInfo ? (
          <p className="text-xs text-on-surface-muted">{t.common.whatsNewModal.loading}</p>
        ) : systemInfo.releaseNotes.length === 0 ? (
          <p className="text-xs text-on-surface-muted">{t.common.whatsNewModal.empty}</p>
        ) : (
          <ul className="space-y-4">
            {systemInfo.releaseNotes.map((entry) => (
              <li key={entry.version} className="space-y-2 rounded-md border border-border bg-surface-subtle p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs font-bold text-primary">v{entry.version}</span>
                  <span className="font-mono text-xs text-on-surface-muted tabular-nums">{entry.date}</span>
                </div>
                <ul className="list-disc space-y-1 pl-4 text-xs text-on-surface">
                  {entry.highlights.map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
