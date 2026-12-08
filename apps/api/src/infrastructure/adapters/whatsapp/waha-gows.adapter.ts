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
import {
  mapWahaStatus,
  normalizeWahaJid,
  parseWahaInboundWebhook,
  toE164,
} from './waha-webhook.parser.js';

export interface WahaGowsConfig {
  readonly baseUrl: string;
  readonly apiKey: string;
  readonly webhookSecret: string;
  readonly qrPollIntervalMs?: number;
}

export class WahaGowsAdapter implements WhatsAppProviderPort {
  readonly driverName = 'waha_gows' as const;
  private readonly baseUrl: string;
  private readonly qrPollMs: number;

  constructor(private readonly config: WahaGowsConfig) {
    this.baseUrl = config.baseUrl.replace(/\/$/, '');
    this.qrPollMs = config.qrPollIntervalMs ?? 2000;
  }

  private async requestJson<T>(method: string, routePath: string, body?: unknown): Promise<T> {
    const res = await fetch(`${this.baseUrl}${routePath}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'X-Api-Key': this.config.apiKey,
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(8000),
    });

    const text = await res.text();
    let parsed: Record<string, unknown> = {};
    if (text) {
      try {
        parsed = JSON.parse(text) as Record<string, unknown>;
      } catch {
        parsed = { raw: text };
      }
    }

    if (!res.ok) {
      const errMsg = String(parsed.message ?? parsed.error ?? text ?? `WAHA HTTP ${res.status}`);
      const code =
        res.status === 463 || /\b463\b|timelock/i.test(errMsg) ? 'SESSION_TIMELOCK_463' : undefined;
      throw new ProviderRequestError(errMsg, code ? 463 : res.status, code);
    }
    return parsed as T;
  }

  private toSnapshot(
    sessionName: string,
    res: Record<string, unknown>,
    fallbackStatus?: string
  ): WaSessionSnapshot {
    const me = res.me as { id?: string } | undefined;
    const status = mapWahaStatus(res.status ?? fallbackStatus, String(res.error ?? ''));
    return {
      sessionName,
      status,
      phoneE164: toE164(me?.id),
      ...(status === 'timelock_463' ? { timelockUntil: new Date(Date.now() + 86_400_000) } : {}),
    };
  }

  async startSession(input: WaStartSessionInput): Promise<WaSessionSnapshot> {
    const config = input.proxyUrl ? { proxy: { server: input.proxyUrl } } : {};
    try {
      const res = await this.requestJson<Record<string, unknown>>('POST', '/api/sessions/start', {
        name: input.sessionName,
        config,
      });
      return this.toSnapshot(input.sessionName, res, 'STARTING');
    } catch (err) {
      if (!(err instanceof ProviderRequestError) || ![404, 422].includes(err.statusCode)) throw err;
      try {
        const created = await this.requestJson<Record<string, unknown>>('POST', '/api/sessions', {
          name: input.sessionName,
          start: true,
          config,
        });
        return this.toSnapshot(input.sessionName, created, 'STARTING');
      } catch (createErr) {
        if (!(createErr instanceof ProviderRequestError) || ![409, 422].includes(createErr.statusCode)) {
          throw createErr;
        }
        const existing = await this.getSessionStatus(input.sessionName);
        if (existing.status === 'disconnected') {
          const encoded = encodeURIComponent(input.sessionName);
          try {
            await this.requestJson('POST', `/api/sessions/${encoded}/restart`);
          } catch {
            await this.requestJson('POST', `/api/sessions/${encoded}/start`);
          }
          return this.getSessionStatus(input.sessionName);
        }
        return existing;
      }
    }
  }

  async stopSession(sessionName: string): Promise<void> {
    await this.requestJson('POST', '/api/sessions/stop', { name: sessionName, logout: false });
  }

  async getSessionStatus(sessionName: string): Promise<WaSessionSnapshot> {
    const res = await this.requestJson<Record<string, unknown>>(
      'GET',
      `/api/sessions/${encodeURIComponent(sessionName)}`
    );
    const snap = this.toSnapshot(sessionName, res);
    return { ...snap, timelockUntil: snap.timelockUntil ?? null };
  }

  async getQrCode(sessionName: string): Promise<WaQrFrame | null> {
    try {
      const res = await this.requestJson<Record<string, unknown>>(
        'GET',
        `/api/${encodeURIComponent(sessionName)}/auth/qr?format=raw`
      );
      const qrRaw = String(res.value ?? res.data ?? res.qr ?? '');
      if (!qrRaw) return null;
      return { qrRaw, generatedAt: new Date() };
    } catch (err) {
      if (err instanceof ProviderRequestError && [404, 422].includes(err.statusCode)) {
        return null;
      }
      throw err;
    }
  }

  async subscribeQr(
    sessionName: string,
    onFrame: (frame: WaQrFrame) => void,
    signal: AbortSignal
  ): Promise<void> {
    let lastQr = '';
    while (!signal.aborted) {
      const frame = await this.getQrCode(sessionName);
      if (frame && frame.qrRaw !== lastQr) {
        lastQr = frame.qrRaw;
        onFrame(frame);
      }
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, this.qrPollMs);
        signal.addEventListener(
          'abort',
          () => {
            clearTimeout(timer);
            resolve();
          },
          { once: true }
        );
      });
    }
  }

  async sendPresenceComposing(sessionName: string, toJid: string): Promise<void> {
    await this.requestJson('POST', '/api/startTyping', {
      session: sessionName,
      chatId: normalizeWahaJid(toJid),
    });
  }

  async sendText(input: WaSendTextInput): Promise<WaSendResult> {
    const res = await this.requestJson<Record<string, unknown>>('POST', '/api/sendText', {
      session: input.sessionName,
      chatId: normalizeWahaJid(input.toJid),
      text: input.text,
      linkPreview: input.linkPreview ?? false,
    });
    return {
      providerMsgId: String(res.id ?? `waha_${Date.now()}`),
      status: 'sent',
      timestamp: new Date(),
    };
  }

  async sendMedia(input: WaSendMediaInput): Promise<WaSendResult> {
    const res = await this.requestJson<Record<string, unknown>>('POST', '/api/sendFile', {
      session: input.sessionName,
      chatId: normalizeWahaJid(input.toJid),
      file: {
        url: input.mediaUrl,
        ...(input.mimeType ? { mimetype: input.mimeType } : {}),
        ...(input.filename ? { filename: input.filename } : {}),
      },
      caption: input.caption ?? '',
    });
    return {
      providerMsgId: String(res.id ?? `waha_${Date.now()}`),
      status: 'sent',
      timestamp: new Date(),
    };
  }

  async sendPoll(input: WaSendPollInput): Promise<WaSendResult> {
    const res = await this.requestJson<Record<string, unknown>>('POST', '/api/sendPoll', {
      session: input.sessionName,
      chatId: normalizeWahaJid(input.toJid),
      poll: {
        name: input.question,
        options: [...input.options],
        multipleAnswers: input.selectableCount > 1,
      },
    });
    return {
      providerMsgId: String(res.id ?? `waha_${Date.now()}`),
      status: 'sent',
      timestamp: new Date(),
    };
  }

  async sendMenu(input: WaSendMenuInput): Promise<WaSendResult> {
    const lines: string[] = [];
    if (input.header) lines.push(`*${input.header}*`, '');
    lines.push(input.body, '');
    for (const item of input.items) {
      lines.push(
        item.description
          ? `${item.number}. *${item.label}* — ${item.description}`
          : `${item.number}. *${item.label}*`
      );
    }
    if (input.footer) lines.push('', input.footer);
    return this.sendText({
      sessionName: input.sessionName,
      toJid: input.toJid,
      text: lines.join('\n'),
    });
  }

  parseInboundWebhook(
    headers: Record<string, string | string[] | undefined>,
    rawBody: string
  ): WaInboundEvent {
    return parseWahaInboundWebhook(this.config.webhookSecret, headers, rawBody);
  }

  async healthCheck(): Promise<{ readonly ok: boolean; readonly driver: 'waha_gows'; readonly detail?: string }> {
    try {
      await this.requestJson('GET', '/ping');
      return { ok: true, driver: 'waha_gows' };
    } catch {
      try {
        await this.requestJson('GET', '/api/health');
        return { ok: true, driver: 'waha_gows' };
      } catch (err) {
        return { ok: false, driver: 'waha_gows', detail: err instanceof Error ? err.message : String(err) };
      }
    }
  }
}
