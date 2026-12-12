'use client';

import {
  TotpEnableRequestSchema,
  TotpEnableResponseDataSchema,
  TotpSetupResponseDataSchema,
  type TotpSetupResponseData,
} from '@san/contracts';
import QRCode from 'qrcode';
import { useState, type FormEvent } from 'react';
import { useI18n } from '../../i18n/i18n-context';
import { apiMutateSuccess } from '../../lib/api-client';
import { ErrorBanner, StatusBadge } from '../ui/state-views';
import { TotpDisablePanel } from './totp-disable-panel';

export function TotpSetupCard({
  totpEnabled,
  onUpdated,
}: {
  readonly totpEnabled: boolean;
  readonly onUpdated: () => Promise<void>;
}) {
  const { t } = useI18n();
  const [setupData, setSetupData] = useState<TotpSetupResponseData | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [enableCode, setEnableCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [copiedFlag, setCopiedFlag] = useState<'key' | 'codes' | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const handleStartSetup = async () => {
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const data = await apiMutateSuccess('POST', '/api/v1/auth/2fa/setup', TotpSetupResponseDataSchema);
      const url = await QRCode.toDataURL(data.otpauthUrl, { width: 200, margin: 2 });
      setSetupData(data);
      setQrDataUrl(url);
    } catch (err) {
      setError(err instanceof Error ? err : new Error(String(err)));
    } finally {
      setBusy(false);
    }
  };

  const handleEnable = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const parsed = TotpEnableRequestSchema.safeParse({ code: enableCode.trim() });
    if (!parsed.success) {
      setError(new Error(parsed.error.issues[0]?.message ?? t.auth.invalidInputFallback));
      return;
    }
    setBusy(true);
    try {
      await apiMutateSuccess('POST', '/api/v1/auth/2fa/enable', TotpEnableResponseDataSchema, parsed.data);
      setSetupData(null);
      setQrDataUrl(null);
      setEnableCode('');
      setNotice(t.settings.totp.enabledNotice);
      await onUpdated();
    } catch (err) {
      setError(err instanceof Error ? err : new Error(String(err)));
    } finally {
      setBusy(false);
    }
  };

  const downloadRecoveryTxt = () => {
    if (!setupData) return;
    const blob = new Blob([`${setupData.recoveryCodes.join('\n')}\n`], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'san-wa-recovery-codes.txt';
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <section className="space-y-4 rounded-md border border-border bg-surface p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-bold text-on-surface">{t.settings.totp.title}</h2>
        <StatusBadge
          status={totpEnabled ? 'active' : 'paused'}
          label={totpEnabled ? t.settings.totp.statusEnabled : t.settings.totp.statusDisabled}
        />
      </div>
      <p className="text-xs text-on-surface-muted">{t.settings.totp.description}</p>

      <ErrorBanner error={error} />
      {notice ? (
        <div role="status" className="rounded-sm border border-success/50 bg-success/10 p-3 text-xs font-semibold text-success">
          {notice}
        </div>
      ) : null}

      {!totpEnabled && !setupData ? (
        <button
          type="button"
          disabled={busy}
          onClick={() => void handleStartSetup()}
          className="inline-flex min-h-12 items-center justify-center rounded-sm bg-primary px-4 text-xs font-bold text-on-primary hover:bg-primary-hover disabled:opacity-60"
        >
          {busy ? t.settings.totp.starting : t.settings.totp.startSetup}
        </button>
      ) : null}

      {!totpEnabled && setupData ? (
        <div className="space-y-4 rounded-sm border border-border bg-surface-subtle p-4 text-xs">
          <p className="font-bold text-on-surface">{t.settings.totp.stepScanTitle}</p>
          <div className="flex flex-wrap items-center gap-4">
            {qrDataUrl ? (
              <div className="rounded-md bg-white p-2">
                <img src={qrDataUrl} alt={t.settings.totp.qrAlt} width={160} height={160} />
              </div>
            ) : null}
            <div className="flex-1 space-y-2">
              <p className="text-on-surface-muted">{t.settings.totp.manualKeyLabel}</p>
              <code className="block break-all rounded-sm border border-border bg-surface p-2 font-mono text-on-surface">
                {setupData.manualEntryKey}
              </code>
              <button
                type="button"
                onClick={() => { void navigator.clipboard.writeText(setupData.manualEntryKey); setCopiedFlag('key'); }}
                className="inline-flex min-h-12 items-center rounded-sm border border-border bg-surface px-3 font-semibold text-on-surface"
              >
                {copiedFlag === 'key' ? t.settings.totp.keyCopied : t.settings.totp.copyKey}
              </button>
            </div>
          </div>

          <div className="space-y-2 border-t border-border pt-3">
            <p className="font-bold text-on-surface">{t.settings.totp.recoveryTitle}</p>
            <p className="text-warning">{t.settings.totp.recoveryWarning}</p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {setupData.recoveryCodes.map((c) => (
                <code key={c} className="rounded-sm border border-border bg-surface px-2 py-1 text-center font-mono text-on-surface">
                  {c}
                </code>
              ))}
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => { void navigator.clipboard.writeText(setupData.recoveryCodes.join('\n')); setCopiedFlag('codes'); }}
                className="inline-flex min-h-12 items-center rounded-sm border border-border bg-surface px-3 font-semibold text-on-surface"
              >
                {copiedFlag === 'codes' ? t.settings.totp.codesCopied : t.settings.totp.copyRecovery}
              </button>
              <button
                type="button"
                onClick={downloadRecoveryTxt}
                className="inline-flex min-h-12 items-center rounded-sm border border-border bg-surface px-3 font-semibold text-on-surface"
              >
                {t.settings.totp.downloadRecovery}
              </button>
            </div>
          </div>

          <form onSubmit={(e) => void handleEnable(e)} className="space-y-2 border-t border-border pt-3">
            <label htmlFor="totp-enable-code" className="block font-bold text-on-surface">
              {t.settings.totp.confirmTitle}
            </label>
            <div className="flex flex-wrap gap-2">
              <input
                id="totp-enable-code"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                required
                aria-label={t.settings.totp.confirmCodeLabel}
                value={enableCode}
                onChange={(e) => setEnableCode(e.target.value)}
                placeholder="123456"
                className="min-h-12 w-36 rounded-sm border border-border bg-surface px-3 font-mono text-sm text-on-surface tabular-nums"
              />
              <button
                type="submit"
                disabled={busy}
                className="inline-flex min-h-12 items-center rounded-sm bg-primary px-4 font-bold text-on-primary hover:bg-primary-hover disabled:opacity-60"
              >
                {busy ? t.settings.totp.verifying : t.settings.totp.confirmSubmit}
              </button>
              <button
                type="button"
                onClick={() => { setSetupData(null); setQrDataUrl(null); }}
                className="inline-flex min-h-12 items-center rounded-sm border border-border bg-surface px-3 font-semibold text-on-surface-muted"
              >
                {t.settings.totp.cancelSetup}
              </button>
            </div>
          </form>
        </div>
      ) : null}

      {totpEnabled ? (
        <TotpDisablePanel onDisabled={onUpdated} onError={setError} onSuccess={setNotice} />
      ) : null}
    </section>
  );
}
