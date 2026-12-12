'use client';

import { SystemInfoDtoSchema, type SystemInfoDto } from '@san/contracts';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useI18n } from '../../i18n/i18n-context';
import { apiGetSuccess } from '../../lib/api-client';
import { useSwrQuery } from '../../lib/use-swr-query';

const HIDE_HELPER_KEY = 'san_wa_hide_setup_helper_v1';

export function SetupHelperCard({ info }: { readonly info?: SystemInfoDto | null } = {}) {
  const { t } = useI18n();
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    if (typeof window !== 'undefined' && window.localStorage.getItem(HIDE_HELPER_KEY) === '1') {
      setHidden(true);
    }
  }, []);

  const infoQuery = useSwrQuery<SystemInfoDto>(
    'system:info:helper',
    (signal) => apiGetSuccess('/api/v1/system/info', SystemInfoDtoSchema, signal),
    info === undefined
  );

  const resolvedInfo = info !== undefined ? info : infoQuery.data;
  if (hidden || !resolvedInfo) return null;

  const cl = resolvedInfo.setupChecklist;
  const steps = [
    {
      key: 'password',
      done: cl.passwordChanged,
      label: t.overview.setupHelper.steps.passwordChanged,
      href: '/settings',
      cta: t.overview.setupHelper.stepLinks.settings,
    },
    {
      key: 'totp',
      done: cl.totpEnabled,
      label: t.overview.setupHelper.steps.totpEnabled,
      href: '/settings',
      cta: t.overview.setupHelper.stepLinks.settings,
    },
    {
      key: 'session',
      done: cl.hasActiveSession,
      label: t.overview.setupHelper.steps.hasActiveSession,
      href: '/sessions',
      cta: t.overview.setupHelper.stepLinks.sessions,
    },
    {
      key: 'app',
      done: cl.hasApp,
      label: t.overview.setupHelper.steps.hasApp,
      href: '/apps',
      cta: t.overview.setupHelper.stepLinks.apps,
    },
    {
      key: 'key',
      done: cl.hasApiKey,
      label: t.overview.setupHelper.steps.hasApiKey,
      href: '/apps',
      cta: t.overview.setupHelper.stepLinks.apps,
    },
  ];

  const handleHide = () => {
    setHidden(true);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(HIDE_HELPER_KEY, '1');
    }
  };

  return (
    <section
      aria-label={t.overview.setupHelper.title}
      className="space-y-3 rounded-md border border-border bg-surface p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-sm font-bold text-on-surface">{t.overview.setupHelper.title}</h2>
            <span className="rounded-full border border-border bg-surface-subtle px-2.5 py-0.5 font-mono text-xs font-semibold text-accent tabular-nums">
              {cl.completedSteps} / {cl.totalSteps} {t.overview.setupHelper.progressLabel}
            </span>
            {cl.completedSteps === cl.totalSteps ? (
              <span className="rounded-full border border-success/50 bg-success/15 px-2.5 py-0.5 text-xs font-semibold text-success">
                {t.overview.setupHelper.allDoneBadge}
              </span>
            ) : null}
          </div>
          <p className="mt-1 text-xs text-on-surface-muted">{t.overview.setupHelper.subtitle}</p>
        </div>

        <button
          type="button"
          onClick={handleHide}
          className="inline-flex min-h-12 items-center rounded-sm border border-border bg-surface-subtle px-3 text-xs font-semibold text-on-surface-muted hover:text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-focus"
        >
          {t.overview.setupHelper.hide}
        </button>
      </div>

      <ul className="grid gap-2 md:grid-cols-2 lg:grid-cols-5">
        {steps.map((step) => (
          <li
            key={step.key}
            className="flex flex-col justify-between gap-2 rounded-sm border border-border bg-surface-subtle p-3 text-xs"
          >
            <div className="flex items-start gap-2">
              <span
                aria-hidden="true"
                className={`mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full border font-mono text-xs ${
                  step.done
                    ? 'border-success bg-success/20 text-success'
                    : 'border-border bg-surface text-on-surface-muted'
                }`}
              >
                {step.done ? '✓' : '·'}
              </span>
              <span className={step.done ? 'text-on-surface-muted line-through' : 'font-semibold text-on-surface'}>
                {step.label}
              </span>
            </div>
            {!step.done ? (
              <Link
                href={step.href}
                className="inline-flex min-h-12 items-center justify-center rounded-sm border border-border bg-surface px-3 text-xs font-semibold text-accent hover:border-border-focus"
              >
                {step.cta}
              </Link>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
