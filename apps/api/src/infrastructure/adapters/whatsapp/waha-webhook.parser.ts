import { WahaInboundWebhookSchema } from '@san/contracts';
import {
  ProviderRequestError,
  type WaInboundEvent,
  type WaSessionHealthStatus,
} from '../../../domain/ports/whatsapp-provider.port.js';
import { verifyHmac } from '../../crypto/secrets.js';

export function normalizeWahaJid(to: string): string {
  if (to.includes('@')) return to;
  return `${to.replace(/^\+/, '')}@c.us`;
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
    throw new ProviderRequestError('Signature webhook WAHA HMAC invalide.', 401, 'INVALID_WEBHOOK_SIGNATURE');
  }

  const parsedJson = JSON.parse(rawBody) as unknown;
  const envelope = WahaInboundWebhookSchema.parse(parsedJson);
  const payload = envelope.payload;

  if (envelope.event === 'session.status') {
    const meObj = (payload.me as { id?: string | null } | null | undefined) ?? envelope.me ?? undefined;
    const status = mapWahaStatus(payload.status, String(payload.error ?? ''));
    return {
      kind: 'session.status',
      sessionName: envelope.session,
      status,
      phoneE164: toE164(meObj?.id),
      errorCode: status === 'timelock_463' ? '463' : undefined,
      timelockUntil: status === 'timelock_463' ? new Date(Date.now() + 86_400_000) : null,
      occurredAt: new Date(),
    };
  }

  if (envelope.event === 'poll.vote') {
    const vote = (payload.vote as { selectedOptions?: string[] } | undefined) ?? {};
    const pollMsg = (payload.pollMessageKey as { id?: string } | undefined) ?? {};
    return {
      kind: 'poll.vote',
      sessionName: envelope.session,
      providerMsgId: String(payload.id ?? `vote_${Date.now()}`),
      pollProviderMsgId: String(payload.pollProviderMsgId ?? pollMsg.id ?? ''),
      fromJid: normalizeWahaJid(String(payload.from ?? '')),
      selectedOptions: Array.isArray(vote.selectedOptions)
        ? vote.selectedOptions.map(String)
        : Array.isArray(payload.selectedOptions)
          ? payload.selectedOptions.map(String)
          : [],
      occurredAt: new Date(),
    };
  }

  return {
    kind: 'message.inbound',
    sessionName: envelope.session,
    providerMsgId: String(payload.id ?? `in_${Date.now()}`),
    fromJid: normalizeWahaJid(String(payload.from ?? '')),
    text: typeof payload.body === 'string' ? payload.body : null,
    rawPayload: payload,
    occurredAt: new Date(),
  };
}
