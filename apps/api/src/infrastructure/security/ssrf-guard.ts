import dns from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { isBlockedIpAddress } from './ip-range.js';

export { isBlockedIpAddress };

export class SsrfBlockedError extends Error {
  readonly code = 'SSRF_BLOCKED' as const;

  constructor(message: string) {
    super(message);
    this.name = 'SsrfBlockedError';
  }
}

const BLOCKED_INTERNAL_HOSTS = new Set([
  'localhost',
  'waha',
  'postgres',
  'redis',
  'api',
  'worker',
  'dashboard',
  'proxy',
]);

const MAX_RESPONSE_BYTES = 64 * 1024;

export interface AssertEgressOptions {
  readonly allowPrivateHttp: boolean;
  readonly allowedProtocols?: readonly string[];
  readonly allowCredentials?: boolean;
  readonly skipDns?: boolean;
}

export interface VerifiedEgressTarget {
  readonly url: URL;
  readonly resolvedIp?: string;
  readonly family?: 4 | 6;
}

type LookupCallback = (
  err: NodeJS.ErrnoException | null,
  address: string | Array<{ address: string; family: number }>,
  family?: number
) => void;

export function createPinnedLookup(resolvedIp: string, family: 4 | 6) {
  return (
    _host: string,
    opts: { all?: boolean } | LookupCallback,
    maybeCb?: LookupCallback
  ): void => {
    const cb = typeof opts === 'function' ? opts : maybeCb;
    if (!cb) return;
    const wantAll = typeof opts === 'object' && opts !== null && Boolean(opts.all);
    if (wantAll) {
      cb(null, [{ address: resolvedIp, family }]);
    } else {
      cb(null, resolvedIp, family);
    }
  };
}

export async function assertSafeEgressUrl(
  rawUrl: string,
  options: AssertEgressOptions
): Promise<VerifiedEgressTarget> {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new SsrfBlockedError('Invalid egress URL.');
  }

  const defaultProtocols = options.allowPrivateHttp ? ['https:', 'http:'] : ['https:'];
  const allowedProtocols = options.allowedProtocols ?? defaultProtocols;
  if (!allowedProtocols.includes(url.protocol)) {
    throw new SsrfBlockedError(`Protocol not permitted for outbound egress: ${url.protocol}`);
  }

  if (!options.allowCredentials && (url.username || url.password)) {
    throw new SsrfBlockedError('Embedded credentials are not permitted in outbound HTTP URLs.');
  }

  const hostname = url.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (!hostname) throw new SsrfBlockedError('Egress URL is missing a hostname.');
  if (options.allowPrivateHttp) return { url };

  if (
    BLOCKED_INTERNAL_HOSTS.has(hostname) ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname.endsWith('.localhost')
  ) {
    throw new SsrfBlockedError(`Blocked internal hostname: ${hostname}`);
  }

  const ipType = net.isIP(hostname);
  if (ipType === 4 || ipType === 6) {
    if (isBlockedIpAddress(hostname)) {
      throw new SsrfBlockedError(`Blocked private or reserved IP address: ${hostname}`);
    }
    return { url, resolvedIp: hostname, family: ipType };
  }

  if (options.skipDns) return { url };

  let records: Array<{ address: string; family: number }>;
  try {
    records = await dns.lookup(hostname, { all: true, verbatim: true });
  } catch {
    throw new SsrfBlockedError(`DNS resolution failed for egress host: ${hostname}`);
  }
  if (records.length === 0) throw new SsrfBlockedError(`No DNS records found for egress host: ${hostname}`);
  for (const rec of records) {
    if (isBlockedIpAddress(rec.address)) {
      throw new SsrfBlockedError(`Blocked resolved IP address for host ${hostname}.`);
    }
  }
  const first = records[0]!;
  return { url, resolvedIp: first.address, family: first.family === 6 ? 6 : 4 };
}

export interface SafeFetchOptions {
  readonly method: string;
  readonly headers?: Record<string, string>;
  readonly body?: string;
  readonly timeoutMs: number;
  readonly allowPrivateHttp: boolean;
  readonly maxRedirects?: number;
}

function sendPinnedRequest(
  target: VerifiedEgressTarget,
  options: SafeFetchOptions,
  headers: Record<string, string>
): Promise<{ status: number; location: string | null }> {
  return new Promise((resolve, reject) => {
    const isHttps = target.url.protocol === 'https:';
    const transport = isHttps ? https : http;
    const reqHeaders: Record<string, string> = { ...headers };
    if (options.body !== undefined) {
      reqHeaders['Content-Length'] = String(Buffer.byteLength(options.body, 'utf8'));
    }

    const hostNoBrackets = target.url.hostname.replace(/^\[|\]$/g, '');
    const reqOpts: http.RequestOptions & https.RequestOptions = {
      protocol: target.url.protocol,
      hostname: hostNoBrackets,
      port: target.url.port || (isHttps ? 443 : 80),
      path: `${target.url.pathname}${target.url.search}`,
      method: options.method,
      headers: reqHeaders,
      signal: AbortSignal.timeout(options.timeoutMs),
      ...(isHttps ? { servername: hostNoBrackets } : {}),
      ...(target.resolvedIp && target.family
        ? { lookup: createPinnedLookup(target.resolvedIp, target.family) as http.RequestOptions['lookup'] }
        : {}),
    };

    const req = transport.request(reqOpts, (res) => {
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        const rawLoc = res.headers.location;
        const location = Array.isArray(rawLoc) ? (rawLoc[0] ?? null) : (rawLoc ?? null);
        resolve({ status: res.statusCode ?? 0, location });
      };

      let received = 0;
      res.on('data', (chunk: Buffer) => {
        received += chunk.length;
        if (received > MAX_RESPONSE_BYTES) {
          finish();
          res.destroy();
        }
      });
      res.on('end', finish);
      res.on('close', finish);
      res.on('error', finish);
    });

    req.on('error', reject);
    if (options.body !== undefined) req.write(options.body);
    req.end();
  });
}

export async function safeFetch(
  rawUrl: string,
  options: SafeFetchOptions
): Promise<{ ok: boolean; status: number }> {
  const maxRedirects = options.maxRedirects ?? 3;
  let currentUrl = rawUrl;
  const currentHeaders: Record<string, string> = { ...(options.headers ?? {}) };
  let initialOrigin: string | null = null;

  for (let hop = 0; hop <= maxRedirects; hop++) {
    const target = await assertSafeEgressUrl(currentUrl, {
      allowPrivateHttp: options.allowPrivateHttp,
      allowCredentials: false,
    });
    if (initialOrigin === null) {
      initialOrigin = target.url.origin;
    } else if (target.url.origin !== initialOrigin) {
      delete currentHeaders['X-WA-Signature-256'];
      delete currentHeaders['x-wa-signature-256'];
      delete currentHeaders['Authorization'];
      delete currentHeaders['authorization'];
    }

    const res = await sendPinnedRequest(target, options, currentHeaders);
    const isRedirect = [301, 302, 303, 307, 308].includes(res.status) && Boolean(res.location);
    if (!isRedirect) return { ok: res.status >= 200 && res.status < 300, status: res.status };
    if (hop === maxRedirects) throw new SsrfBlockedError('Too many redirects on outbound request.');
    currentUrl = new URL(res.location!, target.url).toString();
  }

  throw new SsrfBlockedError('Redirect loop blocked.');
}
