import type {
  WaInboundEvent,
  WaQrFrame,
  WaSendMediaInput,
  WaSendMenuInput,
  WaSendPollInput,
  WaSendResult,
  WaSendTextInput,
  WaSessionSnapshot,
  WaStartSessionInput,
  WhatsAppProviderPort,
} from '../../../domain/ports/whatsapp-provider.port.js';

export class BaileysAdapter implements WhatsAppProviderPort {
  readonly driverName = 'baileys' as const;
  private readonly sessions = new Map<string, WaSessionSnapshot>();

  async startSession(input: WaStartSessionInput): Promise<WaSessionSnapshot> {
    const snap: WaSessionSnapshot = {
      sessionName: input.sessionName,
      status: 'pairing',
      phoneE164: null,
    };
    this.sessions.set(input.sessionName, snap);
    return snap;
  }

  async stopSession(sessionName: string): Promise<void> {
    this.sessions.set(sessionName, {
      sessionName,
      status: 'disconnected',
      phoneE164: null,
    });
  }

  async getSessionStatus(sessionName: string): Promise<WaSessionSnapshot> {
    return (
      this.sessions.get(sessionName) ?? {
        sessionName,
        status: 'disconnected',
        phoneE164: null,
      }
    );
  }

  async getQrCode(sessionName: string): Promise<WaQrFrame | null> {
    return { qrRaw: `baileys-qr:${sessionName}:${Date.now()}`, generatedAt: new Date() };
  }

  async subscribeQr(
    sessionName: string,
    onFrame: (frame: WaQrFrame) => void,
    signal: AbortSignal
  ): Promise<void> {
    if (!signal.aborted) {
      const frame = await this.getQrCode(sessionName);
      if (frame) onFrame(frame);
    }
  }

  async sendPresenceComposing(): Promise<void> {}

  async sendText(input: WaSendTextInput): Promise<WaSendResult> {
    return { providerMsgId: `baileys_${input.sessionName}_${Date.now()}`, status: 'sent', timestamp: new Date() };
  }

  async sendMedia(input: WaSendMediaInput): Promise<WaSendResult> {
    return { providerMsgId: `baileys_media_${input.sessionName}_${Date.now()}`, status: 'sent', timestamp: new Date() };
  }

  async sendPoll(input: WaSendPollInput): Promise<WaSendResult> {
    return { providerMsgId: `baileys_poll_${input.sessionName}_${Date.now()}`, status: 'sent', timestamp: new Date() };
  }

  async sendMenu(input: WaSendMenuInput): Promise<WaSendResult> {
    return { providerMsgId: `baileys_menu_${input.sessionName}_${Date.now()}`, status: 'sent', timestamp: new Date() };
  }

  parseInboundWebhook(_headers: Record<string, string | string[] | undefined>, rawBody: string): WaInboundEvent {
    const body = JSON.parse(rawBody) as { session?: string; payload?: Record<string, unknown> };
    return {
      kind: 'message.inbound',
      sessionName: body.session ?? 'default',
      providerMsgId: String(body.payload?.id ?? `baileys_in_${Date.now()}`),
      fromJid: String(body.payload?.from ?? ''),
      text: typeof body.payload?.body === 'string' ? body.payload.body : null,
      rawPayload: body.payload ?? {},
      occurredAt: new Date(),
    };
  }

  async healthCheck() {
    return { ok: true, driver: 'baileys' as const, detail: 'Baileys fallback adapter ready' };
  }
}
