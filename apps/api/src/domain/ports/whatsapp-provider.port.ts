export type WaDriverName = 'waha_gows' | 'baileys' | 'meta_cloud';

export class ProviderRequestError extends Error {
  readonly statusCode: number;
  readonly code?: string;
  constructor(message: string, statusCode: number, code?: string) {
    super(message);
    this.name = 'ProviderRequestError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

export type WaSessionHealthStatus =
  | 'disconnected'
  | 'pairing'
  | 'active'
  | 'timelock_463'
  | 'paused';

export interface WaStartSessionInput {
  readonly sessionName: string;
  readonly proxyUrl?: string | null;
}

export interface WaSessionSnapshot {
  readonly sessionName: string;
  readonly status: WaSessionHealthStatus;
  readonly phoneE164: string | null;
  readonly timelockUntil?: Date | null;
}

export interface WaQrFrame {
  readonly qrRaw: string;
  readonly generatedAt: Date;
}

export interface WaSendTextInput {
  readonly sessionName: string;
  readonly toJid: string;
  readonly text: string;
  readonly linkPreview?: boolean;
}

export interface WaSendMediaInput {
  readonly sessionName: string;
  readonly toJid: string;
  readonly mediaUrl: string;
  readonly mimeType?: string;
  readonly caption?: string;
  readonly filename?: string;
}

export interface WaSendPollInput {
  readonly sessionName: string;
  readonly toJid: string;
  readonly question: string;
  readonly options: readonly string[];
  readonly selectableCount: number;
}

export interface WaMenuItem {
  readonly number: number;
  readonly label: string;
  readonly description?: string;
}

export interface WaSendMenuInput {
  readonly sessionName: string;
  readonly toJid: string;
  readonly header?: string;
  readonly body: string;
  readonly footer?: string;
  readonly items: readonly WaMenuItem[];
}

export interface WaSendResult {
  readonly providerMsgId: string;
  readonly status: 'sent' | 'queued';
  readonly timestamp: Date;
}

export type WaInboundEvent =
  | {
      readonly kind: 'message.inbound';
      readonly sessionName: string;
      readonly providerMsgId: string;
      readonly fromJid: string;
      readonly text: string | null;
      readonly rawPayload: Record<string, unknown>;
      readonly occurredAt: Date;
    }
  | {
      readonly kind: 'poll.vote';
      readonly sessionName: string;
      readonly providerMsgId: string;
      readonly pollProviderMsgId: string;
      readonly pollStanzaId?: string | null;
      readonly pollQuestion?: string | null;
      readonly fromJid: string;
      readonly selectedOptions: readonly string[];
      readonly occurredAt: Date;
    }
  | {
      readonly kind: 'ignored';
      readonly sessionName: string;
      readonly reason: string;
      readonly occurredAt: Date;
    }
  | {
      readonly kind: 'session.status';
      readonly sessionName: string;
      readonly status: WaSessionHealthStatus;
      readonly phoneE164: string | null;
      readonly errorCode?: string;
      readonly timelockUntil?: Date | null;
      readonly eventTimestampMs?: number | null;
      readonly occurredAt: Date;
    };

export interface WhatsAppProviderPort {
  readonly driverName: WaDriverName;
  startSession(input: WaStartSessionInput): Promise<WaSessionSnapshot>;
  stopSession(sessionName: string): Promise<void>;
  getSessionStatus(sessionName: string): Promise<WaSessionSnapshot>;
  getQrCode(sessionName: string): Promise<WaQrFrame | null>;
  subscribeQr(
    sessionName: string,
    onFrame: (frame: WaQrFrame) => void,
    signal: AbortSignal
  ): Promise<void>;
  sendPresenceComposing(sessionName: string, toJid: string): Promise<void>;
  sendText(input: WaSendTextInput): Promise<WaSendResult>;
  sendMedia(input: WaSendMediaInput): Promise<WaSendResult>;
  sendPoll(input: WaSendPollInput): Promise<WaSendResult>;
  sendMenu(input: WaSendMenuInput): Promise<WaSendResult>;
  parseInboundWebhook(
    headers: Record<string, string | string[] | undefined>,
    rawBody: string
  ): WaInboundEvent;
  healthCheck(): Promise<{ readonly ok: boolean; readonly driver: WaDriverName; readonly detail?: string }>;
}
