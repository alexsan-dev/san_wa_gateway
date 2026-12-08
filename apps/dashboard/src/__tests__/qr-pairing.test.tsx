import { render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { QrPairingClient } from '../components/pairing/qr-pairing-client';

class FakeEventSource {
  static instances: FakeEventSource[] = [];
  private listeners = new Map<string, Array<(ev: MessageEvent) => void>>();
  constructor(public readonly url: string) {
    FakeEventSource.instances.push(this);
  }
  addEventListener(type: string, cb: (ev: MessageEvent) => void) {
    const arr = this.listeners.get(type) ?? [];
    arr.push(cb);
    this.listeners.set(type, arr);
  }
  emit(type: string, data: unknown) {
    const ev = { data: JSON.stringify(data) } as MessageEvent;
    for (const cb of this.listeners.get(type) ?? []) cb(ev);
  }
  close() {}
}

describe('Isolated /pair QR Pairing Component', () => {
  beforeEach(() => {
    FakeEventSource.instances = [];
    vi.stubGlobal('EventSource', FakeEventSource);
    vi.restoreAllMocks();
  });

  it('extracts #t= token, scrubs browser hash immediately, claims lock, renders QR, and completes on SSE open', async () => {
    window.history.replaceState(null, '', '/pair#t=' + 'a'.repeat(64));

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: async () =>
        JSON.stringify({
          success: true,
          data: {
            sessionId: '550e8400-e29b-41d4-a716-446655440000',
            label: 'Boutique Principal',
            status: 'pairing',
            expiresAt: new Date(Date.now() + 180_000).toISOString(),
          },
          meta: { timestamp: new Date().toISOString(), request_id: 'req-1' },
        }),
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<QrPairingClient />);

    await waitFor(() => expect(screen.getByText('Connecter Boutique Principal')).toBeInTheDocument());
    expect(window.location.hash).toBe('');
    expect(FakeEventSource.instances).toHaveLength(1);

    FakeEventSource.instances[0]!.emit('qr', {
      type: 'qr',
      qrRaw: '2@TEST_QR_PAYLOAD',
      expiresAt: new Date(Date.now() + 180_000).toISOString(),
    });
    await waitFor(() => expect(screen.getByAltText('QR Code WhatsApp')).toBeInTheDocument());

    FakeEventSource.instances[0]!.emit('open', {
      type: 'open',
      phoneE164: '+33655443322',
      connectedAt: new Date().toISOString(),
    });
    await waitFor(() => expect(screen.getByText('WhatsApp connecté avec succès')).toBeInTheDocument());
    expect(screen.getByText('+33655443322')).toBeInTheDocument();
  });

  it('displays explicit lock error when another browser claimed the token (409 PAIRING_ALREADY_CLAIMED)', async () => {
    window.history.replaceState(null, '', '/pair#t=' + 'b'.repeat(64));
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 409,
        text: async () =>
          JSON.stringify({
            success: false,
            error: {
              code: 'PAIRING_ALREADY_CLAIMED',
              message: 'Ce lien QR est déjà ouvert ailleurs.',
            },
            meta: { timestamp: new Date().toISOString(), request_id: 'req-2' },
          }),
      })
    );

    render(<QrPairingClient />);
    await waitFor(() =>
      expect(screen.getByText('Lien déjà ouvert dans un autre navigateur')).toBeInTheDocument()
    );
  });
});
