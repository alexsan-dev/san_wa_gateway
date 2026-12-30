import http from 'node:http';
import { describe, expect, it } from 'vitest';
import {
  SsrfBlockedError,
  assertSafeEgressUrl,
  createPinnedLookup,
  isBlockedIpAddress,
  safeFetch,
} from '../infrastructure/security/ssrf-guard.js';

describe('SSRF egress guard', () => {
  it('blocks loopback, RFC1918, link-local, CGNAT, multicast, expanded/mapped IPv6, NAT64, 6to4, and Teredo', () => {
    const blocked = [
      '0.0.0.0',
      '10.0.0.1',
      '100.64.0.1',
      '127.0.0.1',
      '127.255.255.254',
      '169.254.169.254',
      '172.16.0.5',
      '172.31.255.254',
      '192.168.1.10',
      '224.0.0.1',
      '::',
      '::1',
      '0:0:0:0:0:0:0:1',
      '::127.0.0.1',
      '::ffff:127.0.0.1',
      '::ffff:169.254.169.254',
      '0:0:0:0:0:ffff:7f00:1',
      '0:0:0:0:0:ffff:127.0.0.1',
      '64:ff9b::127.0.0.1',
      '64:ff9b::169.254.169.254',
      '2002:7f00:0001::',
      '2001:0000::1',
      'fc00::1',
      'fd12::1',
      'fe80::1',
    ];
    for (const ip of blocked) {
      expect(isBlockedIpAddress(ip), `expected ${ip} to be blocked`).toBe(true);
    }

    const allowed = ['1.1.1.1', '8.8.8.8', '93.184.216.34', '2606:2800:220:1:248:1893:25c8:1946'];
    for (const ip of allowed) {
      expect(isBlockedIpAddress(ip), `expected ${ip} to be allowed`).toBe(false);
    }
  });

  it('supports Node 22 pinned lookup for both opts.all=true and single-address callbacks', () => {
    const lookup = createPinnedLookup('93.184.216.34', 4);
    let singleRes: { addr?: unknown; fam?: number } = {};
    lookup('example.com', (err, addr, fam) => {
      expect(err).toBeNull();
      singleRes = { addr, fam };
    });
    expect(singleRes).toEqual({ addr: '93.184.216.34', fam: 4 });

    let allRes: unknown = null;
    lookup('example.com', { all: true }, (err, list) => {
      expect(err).toBeNull();
      allRes = list;
    });
    expect(allRes).toEqual([{ address: '93.184.216.34', family: 4 }]);
  });

  it('blocks plain HTTP, internal Docker hostnames, metadata IPs, and loopback when SSRF_ALLOW_PRIVATE_HTTP=false', async () => {
    const blockedUrls = [
      'http://example.com/hook',
      'https://127.0.0.1/hook',
      'https://localhost/hook',
      'https://10.0.0.1/hook',
      'https://172.16.0.5/hook',
      'https://192.168.1.1/hook',
      'https://169.254.169.254/latest/meta-data/',
      'https://[::1]/hook',
      'https://[0:0:0:0:0:0:0:1]/hook',
      'https://[64:ff9b::127.0.0.1]/hook',
      'https://[fc00::1]/hook',
      'https://[fe80::1]/hook',
      'https://waha:3000/api',
      'https://redis:6379/',
      'https://postgres:5432/',
      'https://user:pass@example.com/hook',
    ];
    for (const url of blockedUrls) {
      await expect(
        assertSafeEgressUrl(url, { allowPrivateHttp: false }),
        `expected ${url} to be blocked`
      ).rejects.toBeInstanceOf(SsrfBlockedError);
    }

    const ok = await assertSafeEgressUrl('https://93.184.216.34/webhook', {
      allowPrivateHttp: false,
    });
    expect(ok.resolvedIp).toBe('93.184.216.34');
    expect(ok.family).toBe(4);
  });

  it('follows redirects, strips HMAC/Auth on cross-origin hops, blocks redirect loops, and resolves >64 KiB bodies', async () => {
    let targetHeaders: http.IncomingHttpHeaders = {};
    const targetServer = http.createServer((req, res) => {
      targetHeaders = req.headers;
      if (req.url === '/large') {
        res.writeHead(200, { 'Content-Type': 'text/plain' });
        res.end('X'.repeat(128 * 1024));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('{"ok":true}');
    });
    await new Promise<void>((resolve) => targetServer.listen(0, '127.0.0.1', resolve));
    const targetPort = (targetServer.address() as { port: number }).port;

    const originServer = http.createServer((req, res) => {
      if (req.url === '/hop') {
        res.writeHead(302, { Location: `http://127.0.0.1:${targetPort}/dest` });
        res.end();
        return;
      }
      res.writeHead(302, { Location: '/loop' });
      res.end();
    });
    await new Promise<void>((resolve) => originServer.listen(0, '127.0.0.1', resolve));
    const originPort = (originServer.address() as { port: number }).port;

    try {
      const ok = await safeFetch(`http://127.0.0.1:${originPort}/hop`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-WA-Signature-256': 'secret-sig',
          Authorization: 'Bearer secret-token',
        },
        body: '{}',
        timeoutMs: 3000,
        allowPrivateHttp: true,
      });
      expect(ok).toEqual({ ok: true, status: 200 });
      expect(targetHeaders['x-wa-signature-256']).toBeUndefined();
      expect(targetHeaders.authorization).toBeUndefined();

      const large = await safeFetch(`http://127.0.0.1:${targetPort}/large`, {
        method: 'GET',
        timeoutMs: 3000,
        allowPrivateHttp: true,
      });
      expect(large).toEqual({ ok: true, status: 200 });

      await expect(
        safeFetch(`http://127.0.0.1:${originPort}/loop`, {
          method: 'GET',
          timeoutMs: 3000,
          allowPrivateHttp: true,
          maxRedirects: 2,
        })
      ).rejects.toBeInstanceOf(SsrfBlockedError);
    } finally {
      targetServer.closeAllConnections?.();
      originServer.closeAllConnections?.();
      await Promise.all([
        new Promise<void>((resolve) => targetServer.close(() => resolve())),
        new Promise<void>((resolve) => originServer.close(() => resolve())),
      ]);
    }
  });
});
