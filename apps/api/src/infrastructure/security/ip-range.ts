import net from 'node:net';

function parseIpv4Int(ip: string): number | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  let num = 0;
  for (const part of parts) {
    if (!/^\d+$/.test(part)) return null;
    const octet = Number(part);
    if (octet < 0 || octet > 255) return null;
    num = (num << 8) | octet;
  }
  return num >>> 0;
}

function inIpv4Cidr(ipInt: number, network: string, prefixLen: number): boolean {
  const netInt = parseIpv4Int(network);
  if (netInt === null) return false;
  const mask = prefixLen === 0 ? 0 : (~0 << (32 - prefixLen)) >>> 0;
  return (ipInt & mask) === (netInt & mask);
}

function parseIpv6ToBigInt(raw: string): bigint | null {
  let addr = raw.toLowerCase();
  const lastColon = addr.lastIndexOf(':');
  if (addr.includes('.') && lastColon !== -1) {
    const v4Int = parseIpv4Int(addr.slice(lastColon + 1));
    if (v4Int === null) return null;
    addr = `${addr.slice(0, lastColon)}:${((v4Int >>> 16) & 0xffff).toString(16)}:${(v4Int & 0xffff).toString(16)}`;
  }

  const halves = addr.split('::');
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(':').filter(Boolean) : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(':').filter(Boolean) : [];
  if (halves.length === 1 && left.length !== 8) return null;
  const missing = 8 - left.length - right.length;
  if (missing < 0) return null;
  const hextets = halves.length === 2 ? [...left, ...Array<string>(missing).fill('0'), ...right] : left;
  if (hextets.length !== 8) return null;

  let value = 0n;
  for (const h of hextets) {
    if (!/^[0-9a-f]{1,4}$/.test(h)) return null;
    value = (value << 16n) | BigInt(parseInt(h, 16));
  }
  return value;
}

function inIpv6Cidr(ip: bigint, baseHex: string, prefixLen: number): boolean {
  const base = parseIpv6ToBigInt(baseHex);
  if (base === null) return false;
  const shift = BigInt(128 - prefixLen);
  return (ip >> shift) === (base >> shift);
}

function v4FromLower32(ip: bigint): string {
  const lo = Number(ip & 0xffffffffn) >>> 0;
  return `${(lo >>> 24) & 0xff}.${(lo >>> 16) & 0xff}.${(lo >>> 8) & 0xff}.${lo & 0xff}`;
}

export function isBlockedIpAddress(rawIp: string): boolean {
  const cleaned = rawIp.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (net.isIPv4(cleaned)) {
    const ipInt = parseIpv4Int(cleaned);
    if (ipInt === null) return true;
    return (
      inIpv4Cidr(ipInt, '0.0.0.0', 8) ||
      inIpv4Cidr(ipInt, '10.0.0.0', 8) ||
      inIpv4Cidr(ipInt, '100.64.0.0', 10) ||
      inIpv4Cidr(ipInt, '127.0.0.0', 8) ||
      inIpv4Cidr(ipInt, '169.254.0.0', 16) ||
      inIpv4Cidr(ipInt, '172.16.0.0', 12) ||
      inIpv4Cidr(ipInt, '192.0.0.0', 24) ||
      inIpv4Cidr(ipInt, '192.168.0.0', 16) ||
      inIpv4Cidr(ipInt, '224.0.0.0', 4) ||
      inIpv4Cidr(ipInt, '240.0.0.0', 4)
    );
  }

  if (net.isIPv6(cleaned)) {
    const v6 = parseIpv6ToBigInt(cleaned);
    if (v6 === null) return true;
    if (inIpv6Cidr(v6, '::', 96)) return true;
    if (inIpv6Cidr(v6, '::ffff:0:0', 96)) return isBlockedIpAddress(v4FromLower32(v6));
    if (inIpv6Cidr(v6, '64:ff9b::', 96)) return true;
    if (inIpv6Cidr(v6, '64:ff9b:1::', 48)) return true;
    if (inIpv6Cidr(v6, '2002::', 16)) return true;
    if (inIpv6Cidr(v6, '2001::', 32)) return true;
    if (inIpv6Cidr(v6, 'fc00::', 7)) return true;
    if (inIpv6Cidr(v6, 'fe80::', 10)) return true;
    if (inIpv6Cidr(v6, 'ff00::', 8)) return true;
    return false;
  }

  return true;
}
