'use client';

import { LoginRequestSchema, LoginResponseDataSchema } from '@san/contracts';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { LanguageSwitcher } from '../../components/ui/language-switcher';
import { ErrorBanner } from '../../components/ui/state-views';
import { ThemeToggle } from '../../components/ui/theme-toggle';
import { useI18n } from '../../i18n/i18n-context';
import { ApiClientError, apiMutateSuccess } from '../../lib/api-client';
import { useRuntimeConfig } from '../../lib/runtime-config-context';
import Link from 'next/link';

export default function LoginPage() {
  const router = useRouter();
  const { t } = useI18n();
  const { landingEnabled } = useRuntimeConfig();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [needsTwoFactor, setNeedsTwoFactor] = useState(false);
  const [useRecovery, setUseRecovery] = useState(false);
  const [totpCode, setTotpCode] = useState('');
  const [recoveryCode, setRecoveryCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    const payload = {
      email,
      password,
      ...(needsTwoFactor && !useRecovery && totpCode.trim() ? { totpCode: totpCode.trim() } : {}),
      ...(needsTwoFactor && useRecovery && recoveryCode.trim()
        ? { recoveryCode: recoveryCode.trim() }
        : {}),
    };

    const parsed = LoginRequestSchema.safeParse(payload);
    if (!parsed.success) {
      setError(new Error(parsed.error.issues[0]?.message ?? t.auth.invalidInputFallback));
      return;
    }

    setSubmitting(true);
    try {
      await apiMutateSuccess('POST', '/api/v1/auth/login', LoginResponseDataSchema, parsed.data);
      router.replace(landingEnabled ? '/dashboard' : '/');
    } catch (err) {
      if (err instanceof ApiClientError && err.code === 'TOTP_REQUIRED') {
        setNeedsTwoFactor(true);
        setError(null);
      } else {
        setError(err instanceof ApiClientError || err instanceof Error ? err : new Error(t.auth.connectionFailedFallback));
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-background p-4 text-on-surface">
      <div className="w-full max-w-md space-y-4 rounded-lg border border-border bg-surface p-6">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <img
              src="/assets/branding/favicon-32x32.png"
              alt={t.common.brandFull}
              width={28}
              height={28}
            />
            <div>
              <p className="text-xs font-semibold uppercase tracking-widest text-primary">
                {t.common.brandShort}
              </p>
              <h1 className="text-lg font-bold text-on-surface">{t.auth.consoleTitle}</h1>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <LanguageSwitcher />
            <ThemeToggle />
          </div>
        </div>

        <ErrorBanner error={error} />

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          {!needsTwoFactor ? (
            <>
              <div>
                <label htmlFor="email" className="block text-xs font-semibold text-on-surface">
                  {t.auth.emailLabel}
                </label>
                <input
                  id="email"
                  type="email"
                  required
                  autoComplete="username"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="mt-1 min-h-12 w-full rounded-sm border border-border bg-surface-subtle px-3 text-sm text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-focus"
                  placeholder={t.auth.emailPlaceholder}
                />
              </div>

              <div>
                <label htmlFor="password" className="block text-xs font-semibold text-on-surface">
                  {t.auth.passwordLabel}
                </label>
                <input
                  id="password"
                  type="password"
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="mt-1 min-h-12 w-full rounded-sm border border-border bg-surface-subtle px-3 text-sm text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-focus"
                />
              </div>
            </>
          ) : (
            <div className="space-y-3 rounded-sm border border-border bg-surface-subtle p-4">
              <div>
                <h2 className="text-sm font-bold text-on-surface">{t.auth.totpTitle}</h2>
                <p className="mt-1 text-xs text-on-surface-muted">{t.auth.totpHint}</p>
              </div>

              {!useRecovery ? (
                <div>
                  <label htmlFor="totpCode" className="block text-xs font-semibold text-on-surface">
                    {t.auth.totpLabel}
                  </label>
                  <input
                    id="totpCode"
                    type="text"
                    required
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    value={totpCode}
                    onChange={(e) => setTotpCode(e.target.value)}
                    placeholder="123456"
                    className="mt-1 min-h-12 w-full rounded-sm border border-border bg-surface px-3 font-mono text-sm text-on-surface tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-focus"
                  />
                </div>
              ) : (
                <div>
                  <label htmlFor="recoveryCode" className="block text-xs font-semibold text-on-surface">
                    {t.auth.recoveryLabel}
                  </label>
                  <input
                    id="recoveryCode"
                    type="text"
                    required
                    value={recoveryCode}
                    onChange={(e) => setRecoveryCode(e.target.value)}
                    placeholder={t.auth.recoveryPlaceholder}
                    className="mt-1 min-h-12 w-full rounded-sm border border-border bg-surface px-3 font-mono text-sm text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-focus"
                  />
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setUseRecovery((prev) => !prev);
                    setError(null);
                  }}
                  className="inline-flex min-h-12 items-center px-1 text-xs font-semibold text-accent hover:underline"
                >
                  {useRecovery ? t.auth.useTotpLink : t.auth.useRecoveryLink}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setNeedsTwoFactor(false);
                    setTotpCode('');
                    setRecoveryCode('');
                    setError(null);
                  }}
                  className="inline-flex min-h-12 items-center px-1 text-xs font-semibold text-on-surface-muted hover:text-on-surface"
                >
                  {t.auth.backToLogin}
                </button>
              </div>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="inline-flex min-h-12 w-full items-center justify-center rounded-sm bg-primary px-4 text-sm font-bold text-on-primary transition-colors duration-fast hover:bg-primary-hover disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-focus"
          >
            {submitting ? t.auth.submitting : needsTwoFactor ? t.auth.verifySubmit : t.auth.submit}
          </button>
        </form>
        {landingEnabled ? (
          <div className="border-t border-border pt-3 text-center">
            <Link
              href="/"
              className="inline-flex min-h-12 items-center px-3 text-xs font-semibold text-on-surface-muted hover:text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-focus"
            >
              {t.auth.backToLanding}
            </Link>
          </div>
        ) : null}
      </div>
    </main>
  );
}
