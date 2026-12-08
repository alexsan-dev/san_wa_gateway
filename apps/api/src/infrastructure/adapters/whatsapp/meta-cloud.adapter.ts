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

export class MetaCloudAdapter implements WhatsAppProviderPort {
  readonly driverName = 'meta_cloud' as const;

  async startSession(input: WaStartSessionInput): Promise<WaSessionSnapshot> {
    return { sessionName: input.sessionName, status: 'active', phoneE164: null };
  }

  async stopSession(): Promise<void> {}

  async getSessionStatus(sessionName: string): Promise<WaSessionSnapshot> {
    return { sessionName, status: 'active', phoneE164: null };
  }

  async getQrCode(): Promise<WaQrFrame | null> {
    return null;
  }

  async subscribeQr(): Promise<void> {}

  async sendPresenceComposing(): Promise<void> {}

  async sendText(input: WaSendTextInput): Promise<WaSendResult> {
    return { providerMsgId: `meta_${input.sessionName}_${Date.now()}`, status: 'queued', timestamp: new Date() };
  }

  async sendMedia(input: WaSendMediaInput): Promise<WaSendResult> {
    return { providerMsgId: `meta_media_${input.sessionName}_${Date.now()}`, status: 'queued', timestamp: new Date() };
  }

  async sendPoll(input: WaSendPollInput): Promise<WaSendResult> {
    return { providerMsgId: `meta_poll_${input.sessionName}_${Date.now()}`, status: 'queued', timestamp: new Date() };
  }

  async sendMenu(input: WaSendMenuInput): Promise<WaSendResult> {
    return { providerMsgId: `meta_menu_${input.sessionName}_${Date.now()}`, status: 'queued', timestamp: new Date() };
  }

  parseInboundWebhook(_headers: Record<string, string | string[] | undefined>, rawBody: string): WaInboundEvent {
    const parsed = JSON.parse(rawBody) as { session?: string; payload?: Record<string, unknown> };
    return {
      kind: 'message.inbound',
      sessionName: parsed.session ?? 'meta_cloud',
      providerMsgId: String(parsed.payload?.id ?? `meta_in_${Date.now()}`),
      fromJid: String(parsed.payload?.from ?? ''),
      text: typeof parsed.payload?.body === 'string' ? parsed.payload.body : null,
      rawPayload: parsed.payload ?? {},
      occurredAt: new Date(),
    };
  }

  async healthCheck() {
    return { ok: true, driver: 'meta_cloud' as const, detail: 'Meta Cloud Phase 2 adapter ready' };
  }
}
