'use client';

import {
  TotpDisableRequestSchema,
  TotpDisableResponseDataSchema,
} from '@san/contracts';
import { useState, type FormEvent } from 'react';
import { useI18n } from '../../i18n/i18n-context';
import { apiMutateSuccess } from '../../lib/api-client';

export function TotpDisablePanel({
  onDisabled,
  onError,
  onSuccess,
}: {
  readonly onDisabled: () => Promise<void>;
  readonly onError: (err: Error | null) => void;
  readonly onSuccess: (msg: string) => void;
}) {
  const { t } = useI18n();
  const [disablePw, setDisablePw] = useState('');
  const [disableCode, setDisableCode] = useState('');
  const [busy, setBusy] = useState(false);

  const handleDisable = async (e: FormEvent) => {
    e.preventDefault();
    onError(null);
    const trimmed = disableCode.trim();
    const isSixDigits = /^\d{6}$/.test(trimmed);
    const parsed = TotpDisableRequestSchema.safeParse({
      currentPassword: disablePw,
      ...(isSixDigits ? { totpCode: trimmed } : { recoveryCode: trimmed }),
    });
    if (!parsed.success) {
      onError(new Error(parsed.error.issues[0]?.message ?? t.auth.invalidInputFallback));
      return;
    }
    setBusy(true);
    try {
      await apiMutateSuccess('POST', '/api/v1/auth/2fa/disable', TotpDisableResponseDataSchema, parsed.data);
      setDisablePw('');
      setDisableCode('');
      onSuccess(t.settings.totp.disabledNotice);
      await onDisabled();
    } catch (err) {
      onError(err instanceof Error ? err : new Error(String(err)));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={(e) => void handleDisable(e)} className="space-y-3 rounded-sm border border-border bg-surface-subtle p-4 text-xs">
      <p className="font-bold text-on-surface">{t.settings.totp.disableTitle}</p>
      <div>
        <label htmlFor="totp-disable-pw" className="block font-semibold text-on-surface">
          {t.settings.totp.disablePasswordLabel}
        </label>
        <input
          id="totp-disable-pw"
          type="password"
          required
          autoComplete="current-password"
          value={disablePw}
          onChange={(e) => setDisablePw(e.target.value)}
          className="mt-1 min-h-12 w-full rounded-sm border border-border bg-surface px-3 text-on-surface"
        />
      </div>
      <div>
        <label htmlFor="totp-disable-code" className="block font-semibold text-on-surface">
          {t.settings.totp.disableCodeLabel}
        </label>
        <input
          id="totp-disable-code"
          type="text"
          required
          value={disableCode}
          onChange={(e) => setDisableCode(e.target.value)}
          placeholder={t.settings.totp.disableCodePlaceholder}
          className="mt-1 min-h-12 w-full rounded-sm border border-border bg-surface px-3 font-mono text-on-surface"
        />
      </div>
      <button
        type="submit"
        disabled={busy}
        className="inline-flex min-h-12 items-center rounded-sm border border-error/60 bg-surface px-4 font-semibold text-on-surface hover:bg-error/10 disabled:opacity-60"
      >
        {busy ? t.settings.totp.disabling : t.settings.totp.disableSubmit}
      </button>
    </form>
  );
}
