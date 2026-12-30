import { describe, expect, it } from 'vitest';
import { ProviderRequestError } from '../../../domain/ports/whatsapp-provider.port.js';
import { BaileysAdapter } from './baileys.adapter.js';
import { MetaCloudAdapter } from './meta-cloud.adapter.js';

describe('Disabled placeholder WhatsApp adapters (fail-closed)', () => {
  it('fails closed on BaileysAdapter runtime calls and inbound webhooks', async () => {
    const baileys = new BaileysAdapter();
    await expect(
      baileys.sendText({ sessionName: 'default', toJid: '1234567890@c.us', text: 'hi' })
    ).rejects.toMatchObject({ code: 'DRIVER_NOT_IMPLEMENTED', statusCode: 501 });
    expect(() => baileys.parseInboundWebhook({}, '{}')).toThrow(ProviderRequestError);
    expect((await baileys.healthCheck()).ok).toBe(false);
  });

  it('fails closed on MetaCloudAdapter runtime calls and inbound webhooks', async () => {
    const meta = new MetaCloudAdapter();
    await expect(
      meta.sendText({ sessionName: 'default', toJid: '1234567890@c.us', text: 'hi' })
    ).rejects.toMatchObject({ code: 'DRIVER_NOT_IMPLEMENTED', statusCode: 501 });
    expect(() => meta.parseInboundWebhook({}, '{}')).toThrow(ProviderRequestError);
    expect((await meta.healthCheck()).ok).toBe(false);
  });
});
