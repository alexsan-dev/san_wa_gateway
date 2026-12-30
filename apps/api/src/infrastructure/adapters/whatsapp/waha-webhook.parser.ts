import { WahaInboundWebhookSchema } from '@san/contracts';
import {
  ProviderRequestError,
  type WaInboundEvent,
  type WaSessionHealthStatus,
} from '../../../domain/ports/whatsapp-provider.port.js';
import { verifyHmac } from '../../crypto/secrets.js';

function asRecord(val: unknown): Record<string, unknown> | undefined {
  return val && typeof val === 'object' && !Array.isArray(val)
    ? (val as Record<string, unknown>)
    : undefined;
}

function asString(val: unknown): string | undefined {
  if (typeof val !== 'string') return undefined;
  const trimmed = val.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export function normalizeWahaJid(to: string): string {
  const trimmed = to.trim();
  if (!trimmed) return '';
  const phoneMatch = trimmed.match(/^(\d+)(?::\d+)?@(?:s\.whatsapp\.net|c\.us)$/i);
  if (phoneMatch?.[1]) return `${phoneMatch[1]}@c.us`;
  if (trimmed.includes('@')) return trimmed;
  return `${trimmed.replace(/^\+/, '')}@c.us`;
}

function normalizePhoneJid(raw: unknown): string | null {
  const value = asString(raw);
  if (!value) return null;
  const match = value.match(/^(\d{5,20})(?::\d+)?@(?:s\.whatsapp\.net|c\.us)$/i);
  return match?.[1] ? `${match[1]}@c.us` : null;
}

function isIgnoredChatJid(jid: string): boolean {
  const lower = jid.trim().toLowerCase();
  return (
    lower === 'status@broadcast' ||
    lower.endsWith('@broadcast') ||
    lower.endsWith('@newsletter')
  );
}

function resolveWahaSenderJid(
  rawFrom: string,
  rawData: Record<string, unknown> | undefined
): string {
  const primary = normalizeWahaJid(rawFrom);
  const info = asRecord(rawData?.Info);
  const isGroup = info?.IsGroup === true || primary.endsWith('@g.us');
  if (!isGroup && (!primary || primary.endsWith('@lid'))) {
    const alt = normalizePhoneJid(info?.SenderAlt) ?? normalizePhoneJid(info?.Chat);
    if (alt) return alt;
  }
  return primary;
}

function extractPollStanzaId(
  pollProviderMsgId: string,
  rawData: Record<string, unknown> | undefined
): string | null {
  const pollCreationKey = asRecord(
    asRecord(asRecord(rawData?.Message)?.pollUpdateMessage)?.pollCreationMessageKey
  );
  const keyId = asString(pollCreationKey?.ID);
  if (keyId) return keyId;

  const serializedMatch = pollProviderMsgId.match(/^(?:true|false)_[^_]+_([^_]+)(?:_.*)?$/i);
  if (serializedMatch?.[1]) return serializedMatch[1];

  if (
    pollProviderMsgId &&
    !pollProviderMsgId.includes('_') &&
    !pollProviderMsgId.includes('@')
  ) {
    return pollProviderMsgId;
  }
  return null;
}

function parseTimestampMs(raw: unknown): number | null {
  if (typeof raw !== 'number' && typeof raw !== 'string') return null;
  if (typeof raw === 'string' && !raw.trim()) return null;
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0) return null;
  return num < 10_000_000_000 ? Math.floor(num * 1000) : Math.floor(num);
}

export function toE164(rawId?: string | null): string | null {
  const digits = rawId?.split('@')[0]?.replace(/\D/g, '');
  return digits ? `+${digits}` : null;
}

export function mapWahaStatus(rawStatus: unknown, detailText = ''): WaSessionHealthStatus {
  const s = String(rawStatus ?? '').toUpperCase();
  if (/\b463\b|TIMELOCK/i.test(s) || /\b463\b|timelock/i.test(detailText)) return 'timelock_463';
  if (s === 'WORKING' || s === 'OPEN') return 'active';
  if (s === 'SCAN_QR_CODE' || s === 'STARTING') return 'pairing';
  if (s === 'PAUSED') return 'paused';
  return 'disconnected';
}

export function parseWahaInboundWebhook(
  webhookSecret: string,
  headers: Record<string, string | string[] | undefined>,
  rawBody: string
): WaInboundEvent {
  const rawHeader = headers['x-webhook-hmac'] ?? headers['x-webhook-hmac-sha256'];
  const rawAlgo = headers['x-webhook-hmac-algorithm'];
  const sig = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
  const algo = Array.isArray(rawAlgo) ? rawAlgo[0] : rawAlgo;
  if (!verifyHmac(webhookSecret, rawBody, sig, algo)) {
    throw new ProviderRequestError('Invalid WAHA HMAC webhook signature.', 401, 'INVALID_WEBHOOK_SIGNATURE');
  }

  const parsedJson = JSON.parse(rawBody) as unknown;
  const envelope = WahaInboundWebhookSchema.parse(parsedJson);
  const payload = envelope.payload;

  if (envelope.event === 'session.status') {
    const rawRoot = asRecord(parsedJson);
    const rawTsHdr = headers['x-webhook-timestamp'];
    const tsHdr = Array.isArray(rawTsHdr) ? rawTsHdr[0] : rawTsHdr;
    const eventTimestampMs =
      parseTimestampMs(rawRoot?.timestamp) ??
      parseTimestampMs(payload.timestamp) ??
      parseTimestampMs(tsHdr);
    const meObj = (payload.me as { id?: string | null } | null | undefined) ?? envelope.me ?? undefined;
    const status = mapWahaStatus(payload.status, String(payload.error ?? ''));
    return {
      kind: 'session.status',
      sessionName: envelope.session,
      status,
      phoneE164: toE164(meObj?.id),
      errorCode: status === 'timelock_463' ? '463' : undefined,
      timelockUntil: status === 'timelock_463' ? new Date(Date.now() + 86_400_000) : null,
      eventTimestampMs,
      occurredAt: new Date(),
    };
  }

  if (envelope.event === 'poll.vote') {
    const vote = asRecord(payload.vote);
    const poll = asRecord(payload.poll);
    const pollMsg = asRecord(payload.pollMessageKey);
    const rawData = asRecord(payload._data);
    const info = asRecord(rawData?.Info);

    if (vote?.fromMe === true || payload.fromMe === true || info?.IsFromMe === true) {
      return {
        kind: 'ignored',
        sessionName: envelope.session,
        reason: 'from_me',
        occurredAt: new Date(),
      };
    }

    const rawVoteFrom =
      asString(vote?.from) ?? asString(payload.from) ?? asString(payload.sender) ?? '';
    if (isIgnoredChatJid(rawVoteFrom) || isIgnoredChatJid(asString(info?.Chat) ?? '')) {
      return {
        kind: 'ignored',
        sessionName: envelope.session,
        reason: 'non_chat_jid',
        occurredAt: new Date(),
      };
    }

    const fromJid = resolveWahaSenderJid(rawVoteFrom, rawData);
    const providerMsgId =
      asString(vote?.id) ?? asString(payload.id) ?? asString(info?.ID) ?? `vote_${Date.now()}`;
    const pollProviderMsgId =
      asString(payload.pollProviderMsgId) ??
      asString(poll?.id) ??
      asString(pollMsg?.id) ??
      asString(payload.pollId) ??
      '';
    const pollStanzaId = extractPollStanzaId(pollProviderMsgId, rawData);
    const pollQuestion =
      asString(asRecord(poll?.poll)?.name) ?? asString(payload.pollQuestion) ?? null;
    const selectedOptions = Array.isArray(vote?.selectedOptions)
      ? vote.selectedOptions.map(String)
      : Array.isArray(payload.selectedOptions)
        ? payload.selectedOptions.map(String)
        : [];

    return {
      kind: 'poll.vote',
      sessionName: envelope.session,
      providerMsgId,
      pollProviderMsgId,
      pollStanzaId,
      pollQuestion,
      fromJid,
      selectedOptions,
      occurredAt: new Date(),
    };
  }

  if (envelope.event === 'message' || envelope.event === 'message.any') {
    const rawData = asRecord(payload._data);
    const info = asRecord(rawData?.Info);
    if (payload.fromMe === true || info?.IsFromMe === true) {
      return {
        kind: 'ignored',
        sessionName: envelope.session,
        reason: 'from_me',
        occurredAt: new Date(),
      };
    }

    const rawFrom = asString(payload.from) ?? '';
    if (isIgnoredChatJid(rawFrom) || isIgnoredChatJid(asString(info?.Chat) ?? '')) {
      return {
        kind: 'ignored',
        sessionName: envelope.session,
        reason: 'non_chat_jid',
        occurredAt: new Date(),
      };
    }

    const fromJid = resolveWahaSenderJid(rawFrom, rawData);
    if (!fromJid) {
      return {
        kind: 'ignored',
        sessionName: envelope.session,
        reason: 'missing_sender',
        occurredAt: new Date(),
      };
    }

    return {
      kind: 'message.inbound',
      sessionName: envelope.session,
      providerMsgId: asString(payload.id) ?? `in_${Date.now()}`,
      fromJid,
      text: typeof payload.body === 'string' ? payload.body : null,
      rawPayload: payload,
      occurredAt: new Date(),
    };
  }

  return {
    kind: 'ignored',
    sessionName: envelope.session,
    reason: `unsupported_event:${envelope.event}`,
    occurredAt: new Date(),
  };
}
