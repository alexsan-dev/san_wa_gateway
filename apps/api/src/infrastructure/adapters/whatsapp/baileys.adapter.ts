import {
  ProviderRequestError,
  type WaInboundEvent,
  type WaQrFrame,
  type WaSendMediaInput,
  type WaSendMenuInput,
  type WaSendPollInput,
  type WaSendResult,
  type WaSendTextInput,
  type WaSessionSnapshot,
  type WaStartSessionInput,
  type WhatsAppProviderPort,
} from '../../../domain/ports/whatsapp-provider.port.js';

function disabledError(): ProviderRequestError {
  return new ProviderRequestError(
    'Baileys driver is disabled (roadmap/beta). Use WA_DRIVER=waha_gows.',
    501,
    'DRIVER_NOT_IMPLEMENTED'
  );
}

export class BaileysAdapter implements WhatsAppProviderPort {
  readonly driverName = 'baileys' as const;

  async startSession(_input: WaStartSessionInput): Promise<WaSessionSnapshot> {
    throw disabledError();
  }

  async stopSession(_sessionName: string): Promise<void> {
    throw disabledError();
  }

  async getSessionStatus(_sessionName: string): Promise<WaSessionSnapshot> {
    throw disabledError();
  }

  async getQrCode(_sessionName: string): Promise<WaQrFrame | null> {
    throw disabledError();
  }

  async subscribeQr(
    _sessionName: string,
    _onFrame: (frame: WaQrFrame) => void,
    _signal: AbortSignal
  ): Promise<void> {
    throw disabledError();
  }

  async sendPresenceComposing(): Promise<void> {
    throw disabledError();
  }

  async sendText(_input: WaSendTextInput): Promise<WaSendResult> {
    throw disabledError();
  }

  async sendMedia(_input: WaSendMediaInput): Promise<WaSendResult> {
    throw disabledError();
  }

  async sendPoll(_input: WaSendPollInput): Promise<WaSendResult> {
    throw disabledError();
  }

  async sendMenu(_input: WaSendMenuInput): Promise<WaSendResult> {
    throw disabledError();
  }

  parseInboundWebhook(
    _headers: Record<string, string | string[] | undefined>,
    _rawBody: string
  ): WaInboundEvent {
    throw new ProviderRequestError(
      'Baileys driver is disabled; inbound webhooks are rejected.',
      401,
      'INVALID_WEBHOOK_SIGNATURE'
    );
  }

  async healthCheck() {
    return {
      ok: false,
      driver: 'baileys' as const,
      detail: 'Driver disabled (roadmap/beta); set WA_DRIVER=waha_gows.',
    };
  }
}
