import { ProviderRequestError, type WaDriverName, type WhatsAppProviderPort } from '../../../domain/ports/whatsapp-provider.port.js';
import type { AppEnv } from '../../config/env.js';
import { WahaGowsAdapter } from './waha-gows.adapter.js';

export function createWhatsAppProvider(
  driver: WaDriverName,
  env: Pick<AppEnv, 'WAHA_BASE_URL' | 'WAHA_API_KEY' | 'WAHA_WEBHOOK_SECRET'>,
  options: { qrPollIntervalMs?: number } = {}
): WhatsAppProviderPort {
  if (driver === 'baileys' || driver === 'meta_cloud') {
    throw new ProviderRequestError(
      `WhatsApp driver '${driver}' is disabled (roadmap/beta). Set WA_DRIVER=waha_gows.`,
      501,
      'DRIVER_NOT_IMPLEMENTED'
    );
  }
  return new WahaGowsAdapter({
    baseUrl: env.WAHA_BASE_URL,
    apiKey: env.WAHA_API_KEY,
    webhookSecret: env.WAHA_WEBHOOK_SECRET,
    qrPollIntervalMs: options.qrPollIntervalMs,
  });
}
