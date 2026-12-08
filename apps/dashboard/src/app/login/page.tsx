'use client';

import { LoginRequestSchema, LoginResponseDataSchema } from '@san/contracts';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { ApiClientError, apiMutateSuccess } from '../../lib/api-client';
import { ErrorBanner } from '../../components/ui/state-views';
import { ThemeToggle } from '../../components/ui/theme-toggle';

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const parsed = LoginRequestSchema.safeParse({ email, password });
    if (!parsed.success) {
      setError(new Error(parsed.error.issues[0]?.message ?? 'Identifiants invalides'));
      return;
    }
    setSubmitting(true);
    try {
      await apiMutateSuccess('POST', '/api/v1/auth/login', LoginResponseDataSchema, parsed.data);
      router.replace('/');
    } catch (err) {
      setError(
        err instanceof ApiClientError || err instanceof Error
          ? err
          : new Error('Connexion impossible')
      );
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
              alt="SAN WhatsApp Gateway"
              width={28}
              height={28}
            />
            <div>
              <p className="text-xs font-semibold uppercase tracking-widest text-primary">SAN WA</p>
              <h1 className="text-lg font-bold text-on-surface">Console Administrateur</h1>
            </div>
          </div>
          <ThemeToggle />
        </div>

        <ErrorBanner error={error} />

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <div>
            <label htmlFor="email" className="block text-xs font-semibold text-on-surface">
              E-mail administrateur
            </label>
            <input
              id="email"
              type="email"
              required
              autoComplete="username"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="mt-1 min-h-12 w-full rounded-sm border border-border bg-surface-subtle px-3 text-sm text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-focus"
              placeholder="admin@san-gateway.local"
            />
          </div>

          <div>
            <label htmlFor="password" className="block text-xs font-semibold text-on-surface">
              Mot de passe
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

          <button
            type="submit"
            disabled={submitting}
            className="inline-flex min-h-12 w-full items-center justify-center rounded-sm bg-primary px-4 text-sm font-bold text-on-primary transition-colors duration-fast hover:bg-primary-hover disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-focus"
          >
            {submitting ? 'Connexion…' : 'Se connecter'}
          </button>
        </form>
      </div>
    </main>
  );
}
