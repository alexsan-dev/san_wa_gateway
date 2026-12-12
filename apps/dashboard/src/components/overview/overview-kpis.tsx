'use client';

import type { MetricsSummaryDto } from '@san/contracts';
import { useI18n } from '../../i18n/i18n-context';

export function OverviewKpis({ metrics }: { readonly metrics: MetricsSummaryDto }) {
  const { t } = useI18n();

  return (
    <section
      aria-label={t.overview.kpiAria}
      className="grid grid-cols-2 gap-px overflow-hidden rounded-md border border-border bg-border md:grid-cols-4"
    >
      <div className="bg-surface p-4">
        <p className="text-xs text-on-surface-muted">{t.overview.kpiOutbound}</p>
        <p className="mt-1 font-mono text-2xl font-bold text-on-surface tabular-nums">
          {metrics.messagesOutbound24h}
        </p>
      </div>
      <div className="bg-surface p-4">
        <p className="text-xs text-on-surface-muted">{t.overview.kpiInbound}</p>
        <p className="mt-1 font-mono text-2xl font-bold text-accent tabular-nums">
          {metrics.messagesInbound24h}
        </p>
      </div>
      <div className="bg-surface p-4">
        <p className="text-xs text-on-surface-muted">{t.overview.kpiActiveSessions}</p>
        <p className="mt-1 font-mono text-2xl font-bold text-success tabular-nums">
          {metrics.activeSessionsCount} / {metrics.perSession.length}
        </p>
      </div>
      <div className="bg-surface p-4">
        <p className="text-xs text-on-surface-muted">{t.overview.kpiDlq}</p>
        <p className="mt-1 font-mono text-2xl font-bold text-error tabular-nums">{metrics.dlqCount}</p>
      </div>
    </section>
  );
}
