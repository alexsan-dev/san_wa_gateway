'use client';

import {
  QuotaDtoSchema,
  UpsertQuotaRequestSchema,
  type AppDto,
  type QuotaDto,
  type WaSessionDto,
} from '@san/contracts';
import { useState, type FormEvent } from 'react';
import { useI18n } from '../../i18n/i18n-context';
import { apiMutateSuccess } from '../../lib/api-client';

export function QuotaMatrix({
  apps,
  sessions,
  quotas,
  onSaved,
  onError,
}: {
  readonly apps: readonly AppDto[];
  readonly sessions: readonly WaSessionDto[];
  readonly quotas: readonly QuotaDto[];
  readonly onSaved: () => Promise<void>;
  readonly onError: (err: Error) => void;
}) {
  const { t } = useI18n();
  const [appId, setAppId] = useState<string>(apps[0]?.id ?? '');
  const [sessionId, setSessionId] = useState<string>(sessions[0]?.id ?? '');
  const [dailyLimit, setDailyLimit] = useState<string>('50');
  const [monthlyLimit, setMonthlyLimit] = useState<string>('1000');
  const [perMinuteLimit, setPerMinuteLimit] = useState<string>('10');

  const selectedApp = appId || apps[0]?.id || '';
  const selectedSession = sessionId || sessions[0]?.id || '';

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedApp || !selectedSession) return;
    const parsed = UpsertQuotaRequestSchema.safeParse({
      dailyLimit: Number(dailyLimit),
      monthlyLimit: Number(monthlyLimit),
      perMinuteLimit: Number(perMinuteLimit),
    });
    if (!parsed.success) {
      onError(new Error(parsed.error.issues[0]?.message ?? t.apps.quotaMatrix.invalidError));
      return;
    }
    try {
      await apiMutateSuccess(
        'PUT',
        `/api/v1/apps/${selectedApp}/quotas/${selectedSession}`,
        QuotaDtoSchema,
        parsed.data
      );
      await onSaved();
    } catch (err) {
      onError(err instanceof Error ? err : new Error(String(err)));
    }
  };

  return (
    <section className="space-y-4 rounded-md border border-border bg-surface p-4">
      <h2 className="text-sm font-bold text-on-surface">{t.apps.quotaMatrix.title}</h2>

      <form onSubmit={(e) => void handleSave(e)} className="grid gap-3 md:grid-cols-6">
        <select
          aria-label={t.apps.quotaMatrix.appAria}
          value={selectedApp}
          onChange={(e) => setAppId(e.target.value)}
          className="min-h-12 rounded-sm border border-border bg-surface-subtle px-3 text-xs text-on-surface"
        >
          {apps.map((a) => (
            <option key={a.id} value={a.id}>{a.name}</option>
          ))}
        </select>

        <select
          aria-label={t.apps.quotaMatrix.sessionAria}
          value={selectedSession}
          onChange={(e) => setSessionId(e.target.value)}
          className="min-h-12 rounded-sm border border-border bg-surface-subtle px-3 text-xs text-on-surface"
        >
          {sessions.map((s) => (
            <option key={s.id} value={s.id}>{s.label}</option>
          ))}
        </select>

        <input
          type="number"
          min={0}
          aria-label={t.apps.quotaMatrix.dailyAria}
          value={dailyLimit}
          onChange={(e) => setDailyLimit(e.target.value)}
          placeholder={t.apps.quotaMatrix.dailyPlaceholder}
          className="min-h-12 rounded-sm border border-border bg-surface-subtle px-3 font-mono text-xs tabular-nums text-on-surface"
        />

        <input
          type="number"
          min={0}
          aria-label={t.apps.quotaMatrix.monthlyAria}
          value={monthlyLimit}
          onChange={(e) => setMonthlyLimit(e.target.value)}
          placeholder={t.apps.quotaMatrix.monthlyPlaceholder}
          className="min-h-12 rounded-sm border border-border bg-surface-subtle px-3 font-mono text-xs tabular-nums text-on-surface"
        />

        <input
          type="number"
          min={1}
          aria-label={t.apps.quotaMatrix.perMinuteAria}
          value={perMinuteLimit}
          onChange={(e) => setPerMinuteLimit(e.target.value)}
          placeholder={t.apps.quotaMatrix.perMinutePlaceholder}
          className="min-h-12 rounded-sm border border-border bg-surface-subtle px-3 font-mono text-xs tabular-nums text-on-surface"
        />

        <button
          type="submit"
          disabled={!selectedApp || !selectedSession}
          className="inline-flex min-h-12 items-center justify-center rounded-sm bg-primary px-4 text-xs font-bold text-on-primary disabled:opacity-50"
        >
          {t.apps.quotaMatrix.submit}
        </button>
      </form>

      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="border-b border-border text-on-surface-muted">
              <th className="py-2 pr-3 font-medium">{t.apps.quotaMatrix.colApp}</th>
              <th className="py-2 pr-3 font-medium">{t.apps.quotaMatrix.colSession}</th>
              <th className="py-2 pr-3 font-medium">{t.apps.quotaMatrix.colDay}</th>
              <th className="py-2 pr-3 font-medium">{t.apps.quotaMatrix.colMonth}</th>
              <th className="py-2 font-medium">{t.apps.quotaMatrix.colRate}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/60">
            {quotas.map((q) => {
              const appName = apps.find((a) => a.id === q.appId)?.name ?? q.appId.slice(0, 8);
              const sessName = sessions.find((s) => s.id === q.sessionId)?.label ?? q.sessionId.slice(0, 8);
              return (
                <tr key={q.id}>
                  <td className="py-2.5 pr-3 font-semibold text-on-surface">{appName}</td>
                  <td className="py-2.5 pr-3 text-on-surface-muted">{sessName}</td>
                  <td className="py-2.5 pr-3 font-mono tabular-nums text-on-surface">
                    {q.dailyUsed} / {q.dailyLimit}
                  </td>
                  <td className="py-2.5 pr-3 font-mono tabular-nums text-on-surface">
                    {q.monthlyUsed} / {q.monthlyLimit}
                  </td>
                  <td className="py-2.5 font-mono tabular-nums text-accent">{q.perMinuteLimit}/min</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
