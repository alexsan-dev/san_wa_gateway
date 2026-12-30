import { z } from '../zod.js';

function isValidHttpUrl(val: string): boolean {
  try {
    const parsed = new URL(val);
    return (parsed.protocol === 'http:' || parsed.protocol === 'https:') && parsed.hostname.length > 0;
  } catch {
    return false;
  }
}

function isValidProxyUrl(val: string): boolean {
  try {
    const parsed = new URL(val);
    return (
      ['http:', 'https:', 'socks5:', 'socks5h:'].includes(parsed.protocol) &&
      parsed.hostname.length > 0
    );
  } catch {
    return false;
  }
}

export const ExternalHttpUrlSchema = z
  .string()
  .trim()
  .max(2048)
  .refine(isValidHttpUrl, {
    message: 'Must be a valid http or https URL',
  })
  .openapi('ExternalHttpUrl', {
    format: 'uri',
    example: 'https://hooks.example.com/whatsapp',
  });

export const ProxyUrlSchema = z
  .string()
  .trim()
  .max(2048)
  .refine(isValidProxyUrl, {
    message: 'Must be a valid http, https, socks5, or socks5h proxy URL',
  })
  .openapi('ProxyUrl', {
    format: 'uri',
    example: 'socks5://user:pass@proxy.example.com:1080',
  });
