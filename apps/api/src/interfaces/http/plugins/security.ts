import type { FastifyRequest } from 'fastify';
import { AppError } from '../errors/app-error.js';
import { ADMIN_SESSION_COOKIE } from './auth.js';
import { buildAllowedOrigins } from './cors-sse.js';

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export type TrustProxyConfig = string | string[] | ((address: string, hop: number) => boolean);

export function parseTrustProxy(raw: string): TrustProxyConfig {
  const trimmed = raw.trim();
  if (/^\d+$/.test(trimmed)) {
    const hops = Number(trimmed);
    return (_address: string, hop: number) => hop < hops;
  }
  const parts = trimmed
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return (_address: string, hop: number) => hop < 1;
  return parts.length === 1 ? parts[0]! : parts;
}

function headerFirst(val: string | string[] | undefined): string | undefined {
  return Array.isArray(val) ? val[0] : val;
}

export function buildCsrfPreHandler(dashboardUrl: string, nodeEnv?: string) {
  const allowedOrigins = new Set(buildAllowedOrigins(dashboardUrl, nodeEnv));

  return async function csrfGuard(req: FastifyRequest): Promise<void> {
    if (!MUTATING_METHODS.has(req.method.toUpperCase())) return;
    if (req.url.startsWith('/internal/') || req.url.startsWith('/api/v1/pairing/claim')) return;
    if (req.headers.authorization?.startsWith('Bearer ')) return;
    if (!req.cookies?.[ADMIN_SESSION_COOKIE]) return;

    const secFetchSite = headerFirst(req.headers['sec-fetch-site']);
    if (secFetchSite && secFetchSite !== 'same-origin' && secFetchSite !== 'none') {
      throw new AppError('CSRF_REJECTED', 'Cross-site request blocked by CSRF policy.');
    }

    const origin = headerFirst(req.headers.origin);
    if (origin) {
      if (!allowedOrigins.has(origin.replace(/\/$/, ''))) {
        throw new AppError('CSRF_REJECTED', 'Request origin is not permitted by CSRF policy.');
      }
      return;
    }

    const referer = headerFirst(req.headers.referer);
    if (referer) {
      try {
        const refOrigin = new URL(referer).origin;
        if (!allowedOrigins.has(refOrigin)) {
          throw new AppError('CSRF_REJECTED', 'Request referer is not permitted by CSRF policy.');
        }
      } catch {
        throw new AppError('CSRF_REJECTED', 'Malformed referer rejected by CSRF policy.');
      }
    }
  };
}
