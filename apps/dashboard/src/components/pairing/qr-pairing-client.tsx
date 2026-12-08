'use client';

import {
  ClaimPairingResponseDataSchema,
  PairingStreamEventSchema,
  type ClaimPairingResponseData,
} from '@san/contracts';
import QRCode from 'qrcode';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiClientError, apiMutateSuccess, getApiBaseUrl } from '../../lib/api-client';
import { StatusBadge } from '../ui/state-views';
import { QrStatusPanel, type PairUiPhase } from './qr-status-panel';

function formatCountdown(totalSec: number): string {
  const clamped = Math.max(0, totalSec);
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function QrPairingClient() {
  const [phase, setPhase] = useState<PairUiPhase>('booting');
  const [claimInfo, setClaimInfo] = useState<ClaimPairingResponseData | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [phoneE164, setPhoneE164] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [secondsLeft, setSecondsLeft] = useState<number>(180);
  const streamCleanupRef = useRef<(() => void) | undefined>(undefined);
  const expiresIsoRef = useRef<string | null>(null);

  const startStream = useCallback((expiresIso?: string) => {
    streamCleanupRef.current?.();
    if (expiresIso) expiresIsoRef.current = expiresIso;

    let timer = 0;
    const armCountdown = (iso: string) => {
      const expMs = Date.parse(iso);
      setSecondsLeft(Math.max(0, Math.floor((expMs - Date.now()) / 1000)));
      if (timer) window.clearInterval(timer);
      timer = window.setInterval(() => {
        const left = Math.max(0, Math.floor((expMs - Date.now()) / 1000));
        setSecondsLeft(left);
        if (left <= 0) setPhase((prev) => (prev === 'open' ? 'open' : 'expired'));
      }, 1000);
    };
    if (expiresIso) armCountdown(expiresIso);

    const es = new EventSource(`${getApiBaseUrl()}/api/v1/pairing/stream`, { withCredentials: true });
    const handleRaw = (rawData: string) => {
      const parsed = PairingStreamEventSchema.safeParse(JSON.parse(rawData) as unknown);
      if (!parsed.success) return;
      const ev = parsed.data;
      if (ev.type === 'status') {
        expiresIsoRef.current = ev.expiresAt;
        armCountdown(ev.expiresAt);
        setPhase((prev) => (prev === 'booting' ? 'ready' : prev));
      } else if (ev.type === 'qr') {
        void QRCode.toDataURL(ev.qrRaw, { width: 256, margin: 2 }).then(setQrDataUrl);
      } else if (ev.type === 'open') {
        setPhoneE164(ev.phoneE164);
        setPhase('open');
        es.close();
      } else if (ev.type === 'expired') {
        setPhase('expired');
        es.close();
      } else if (ev.type === 'error') {
        setErrMsg(ev.message);
        setPhase(ev.code === 'SESSION_TIMELOCK_463' ? 'timelock_463' : 'error');
        es.close();
      }
    };

    for (const typeName of ['status', 'qr', 'open', 'expired', 'error']) {
      es.addEventListener(typeName, (e) => handleRaw((e as MessageEvent).data));
    }

    const cleanup = () => {
      if (timer) window.clearInterval(timer);
      es.close();
    };
    streamCleanupRef.current = cleanup;
    return cleanup;
  }, []);

  useEffect(() => {
    const hash = window.location.hash;
    const match = hash.match(/#t=([^&]+)/);
    const rawToken = match?.[1] ? decodeURIComponent(match[1]) : '';
    if (hash) {
      window.history.replaceState(null, '', window.location.pathname);
    }

    if (!rawToken || rawToken.length < 32) {
      let aborted = false;
      void fetch(`${getApiBaseUrl()}/api/v1/pairing/stream?once=1`, { credentials: 'include' })
        .then((res) => {
          if (aborted) return;
          if (res.ok) {
            setPhase('ready');
            startStream();
          } else {
            setErrMsg('Jeton d’appairage manquant ou invalide dans le fragment URL.');
            setPhase('expired');
          }
        })
        .catch(() => {
          if (!aborted) {
            setErrMsg('Jeton d’appairage manquant ou invalide dans le fragment URL.');
            setPhase('expired');
          }
        });
      return () => {
        aborted = true;
        streamCleanupRef.current?.();
      };
    }

    void apiMutateSuccess('POST', '/api/v1/pairing/claim', ClaimPairingResponseDataSchema, {
      token: rawToken,
    })
      .then((claimed) => {
        setClaimInfo(claimed);
        setPhase('ready');
        startStream(claimed.expiresAt);
      })
      .catch((err) => {
        if (err instanceof ApiClientError) {
          setErrMsg(err.message);
          if (err.code === 'PAIRING_ALREADY_CLAIMED') setPhase('claimed_lock');
          else if (err.code === 'PAIRING_TOKEN_EXPIRED') setPhase('expired');
          else if (err.code === 'SESSION_TIMELOCK_463') setPhase('timelock_463');
          else setPhase('error');
        } else {
          setErrMsg(err instanceof Error ? err.message : 'Erreur réseau');
          setPhase('error');
        }
      });

    return () => streamCleanupRef.current?.();
  }, [startStream]);

  return (
    <main className="mx-auto flex min-h-screen max-w-4xl items-center justify-center p-4">
      <section className="grid w-full gap-6 rounded-lg border border-border bg-surface p-6 md:grid-cols-2">
        <div className="order-2 flex flex-col justify-between gap-4 md:order-1">
          <div>
            <p className="font-mono text-xs font-semibold uppercase tracking-widest text-accent">
              Canal Isolé · Sans Navigation Admin
            </p>
            <h1 className="mt-2 text-xl font-bold text-on-surface">
              {claimInfo ? `Connecter ${claimInfo.label}` : 'Appairage WhatsApp Éphémère'}
            </h1>
            <ol className="mt-4 space-y-2 text-xs text-on-surface-muted">
              <li>1. Ouvrez WhatsApp sur le téléphone dédié.</li>
              <li>2. Accédez à Appareils connectés → Connecter un appareil.</li>
              <li>3. Scannez le QR code ci-contre avant expiration.</li>
            </ol>
          </div>
          <div className="rounded-md border border-border bg-surface-subtle p-3 text-xs text-on-surface-muted">
            <p className="font-semibold text-on-surface">Sécurité active</p>
            <p className="mt-1">Verrou mono-spectateur Redis · Cookie SameSite=Strict · Referrer-Policy: no-referrer</p>
          </div>
        </div>

        <div className="order-1 flex flex-col items-center justify-center gap-4 rounded-md border border-border bg-surface-subtle p-5 md:order-2">
          <div className="flex w-full items-center justify-between gap-2 text-xs font-semibold">
            <StatusBadge
              status={phase === 'open' ? 'active' : phase === 'timelock_463' ? 'timelock_463' : 'pairing'}
              label={
                phase === 'open'
                  ? '1/3→3/3 Connecté'
                  : phase === 'ready'
                    ? '2/3 En attente scan'
                    : '1/3 Vérification'
              }
            />
            <span className="font-mono text-sm font-bold text-warning tabular-nums">
              {formatCountdown(secondsLeft)}
            </span>
          </div>

          <QrStatusPanel
            phase={phase}
            qrDataUrl={qrDataUrl}
            phoneE164={phoneE164}
            errMsg={errMsg}
            onRefresh={() => startStream(expiresIsoRef.current ?? undefined)}
          />
        </div>
      </section>
    </main>
  );
}
