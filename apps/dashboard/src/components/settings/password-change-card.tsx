'use client';

import {
  ChangePasswordRequestSchema,
  ChangePasswordResponseDataSchema,
} from '@san/contracts';
import { useState, type FormEvent } from 'react';
import { useI18n } from '../../i18n/i18n-context';
import { apiMutateSuccess } from '../../lib/api-client';
import { ErrorBanner } from '../ui/state-views';

export function PasswordChangeCard({
  onChanged,
}: {
  readonly onChanged: () => Promise<void>;
}) {
  const { t } = useI18n();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [revokeOtherSessions, setRevokeOtherSessions] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);

    if (newPassword !== confirmPassword) {
      setError(new Error(t.settings.password.mismatchError));
      return;
    }

    const parsed = ChangePasswordRequestSchema.safeParse({
      currentPassword,
      newPassword,
      revokeOtherSessions,
    });
    if (!parsed.success) {
      setError(new Error(parsed.error.issues[0]?.message ?? t.auth.invalidInputFallback));
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiMutateSuccess(
        'POST',
        '/api/v1/auth/password',
        ChangePasswordResponseDataSchema,
        parsed.data
      );
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setSuccessMsg(
        `${t.settings.password.successPrefix} (${res.revokedSessionsCount} ${t.settings.password.revokedCountSuffix})`
      );
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err : new Error(String(err)));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="space-y-4 rounded-md border border-border bg-surface p-5">
      <div>
        <h2 className="text-sm font-bold text-on-surface">{t.settings.password.title}</h2>
        <p className="mt-1 text-xs text-on-surface-muted">{t.settings.password.description}</p>
      </div>

      <ErrorBanner error={error} />
      {successMsg ? (
        <div role="status" className="rounded-sm border border-success/50 bg-success/10 p-3 text-xs font-semibold text-success">
          {successMsg}
        </div>
      ) : null}

      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
        <div>
          <label htmlFor="pw-current" className="block text-xs font-semibold text-on-surface">
            {t.settings.password.currentLabel}
          </label>
          <input
            id="pw-current"
            type="password"
            required
            autoComplete="current-password"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            className="mt-1 min-h-12 w-full rounded-sm border border-border bg-surface-subtle px-3 text-xs text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-focus"
          />
        </div>

        <div>
          <label htmlFor="pw-new" className="block text-xs font-semibold text-on-surface">
            {t.settings.password.newLabel}
          </label>
          <input
            id="pw-new"
            type="password"
            required
            autoComplete="new-password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            className="mt-1 min-h-12 w-full rounded-sm border border-border bg-surface-subtle px-3 text-xs text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-focus"
          />
        </div>

        <div>
          <label htmlFor="pw-confirm" className="block text-xs font-semibold text-on-surface">
            {t.settings.password.confirmLabel}
          </label>
          <input
            id="pw-confirm"
            type="password"
            required
            autoComplete="new-password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            className="mt-1 min-h-12 w-full rounded-sm border border-border bg-surface-subtle px-3 text-xs text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-focus"
          />
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={revokeOtherSessions}
          onClick={() => setRevokeOtherSessions((v) => !v)}
          className="inline-flex min-h-12 w-full cursor-pointer items-center gap-3 rounded-sm border border-border bg-surface-subtle px-3 text-left text-xs text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-focus"
        >
          <span
            aria-hidden="true"
            className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-sm border font-mono text-xs ${
              revokeOtherSessions
                ? 'border-primary bg-primary text-on-primary'
                : 'border-border bg-surface text-transparent'
            }`}
          >
            ✓
          </span>
          <span>{t.settings.password.revokeOthersLabel}</span>
        </button>

        <button
          type="submit"
          disabled={submitting}
          className="inline-flex min-h-12 items-center justify-center rounded-sm bg-primary px-4 text-xs font-bold text-on-primary hover:bg-primary-hover disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-focus"
        >
          {submitting ? t.settings.password.submitting : t.settings.password.submit}
        </button>
      </form>
    </section>
  );
}
