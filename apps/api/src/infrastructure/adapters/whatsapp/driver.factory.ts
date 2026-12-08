import type { WaDriverName, WhatsAppProviderPort } from '../../../domain/ports/whatsapp-provider.port.js';
import type { AppEnv } from '../../config/env.js';
import { BaileysAdapter } from './baileys.adapter.js';
import { MetaCloudAdapter } from './meta-cloud.adapter.js';
import { WahaGowsAdapter } from './waha-gows.adapter.js';

export function createWhatsAppProvider(
  driver: WaDriverName,
  env: Pick<AppEnv, 'WAHA_BASE_URL' | 'WAHA_API_KEY' | 'WAHA_WEBHOOK_SECRET'>,
  options: { qrPollIntervalMs?: number } = {}
): WhatsAppProviderPort {
  if (driver === 'baileys') {
    return new BaileysAdapter();
  }
  if (driver === 'meta_cloud') {
    return new MetaCloudAdapter();
  }
  return new WahaGowsAdapter({
    baseUrl: env.WAHA_BASE_URL,
    apiKey: env.WAHA_API_KEY,
    webhookSecret: env.WAHA_WEBHOOK_SECRET,
    qrPollIntervalMs: options.qrPollIntervalMs,
  });
}
