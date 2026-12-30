import crypto from 'node:crypto';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const RECOVERY_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

/**
 * Encode raw bytes using unpadded RFC 4648 Base32.
 */
export function encodeBase32(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = '';

  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31] ?? '';
      bits -= 5;
    }
  }

  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31] ?? '';
  }

  return output;
}

/**
 * Decode an RFC 4648 Base32 string (tolerant of spaces, hyphens, and trailing '=').
 */
export function decodeBase32(raw: string): Buffer {
  const cleaned = raw.toUpperCase().replace(/[\s-]+/g, '').replace(/=+$/g, '');
  if (cleaned.length === 0) {
    throw new Error('Base32 secret must not be empty');
  }

  let bits = 0;
  let value = 0;
  const bytes: number[] = [];

  for (const ch of cleaned) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) {
      throw new Error('Invalid Base32 character in TOTP secret');
    }
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }

  return Buffer.from(bytes);
}

export function generateTotpSecret(bytes = 20): string {
  return encodeBase32(crypto.randomBytes(bytes));
}

export function computeTotpStep(nowMs: number = Date.now(), periodSeconds = 30): number {
  return Math.floor(nowMs / 1000 / periodSeconds);
}

/**
 * Compute an RFC 6238 / RFC 4226 HMAC-SHA1 code for a given time step.
 */
export function generateTotpCode(secretBase32: string, step: number, digits = 6): string {
  const key = decodeBase32(secretBase32);
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));

  const hmac = crypto.createHmac('sha1', key).update(counter).digest();
  const offset = (hmac[hmac.length - 1] ?? 0) & 0x0f;
  const binary =
    (((hmac[offset] ?? 0) & 0x7f) << 24) |
    (((hmac[offset + 1] ?? 0) & 0xff) << 16) |
    (((hmac[offset + 2] ?? 0) & 0xff) << 8) |
    ((hmac[offset + 3] ?? 0) & 0xff);

  const modulus = 10 ** digits;
  return String(binary % modulus).padStart(digits, '0');
}

export interface TotpVerificationResult {
  readonly valid: boolean;
  readonly matchedStep: number | null;
}

/**
 * Verify a 6-digit TOTP code across +/- window time steps using constant-time comparison.
 */
export function verifyTotpCode(
  secretBase32: string,
  code: string,
  options: { readonly nowMs?: number; readonly window?: number; readonly periodSeconds?: number; readonly digits?: number } = {}
): TotpVerificationResult {
  const digits = options.digits ?? 6;
  const window = options.window ?? 1;
  const periodSeconds = options.periodSeconds ?? 30;
  const nowMs = options.nowMs ?? Date.now();
  const trimmed = code.trim();

  if (!new RegExp(`^\\d{${digits}}$`).test(trimmed)) {
    return { valid: false, matchedStep: null };
  }

  const baseStep = computeTotpStep(nowMs, periodSeconds);
  const providedBuf = Buffer.from(trimmed, 'utf8');

  for (let delta = 0; delta <= window; delta++) {
    const offsets = delta === 0 ? [0] : [-delta, delta];
    for (const offset of offsets) {
      const candidateStep = baseStep + offset;
      if (candidateStep < 0) continue;
      const expected = generateTotpCode(secretBase32, candidateStep, digits);
      const expectedBuf = Buffer.from(expected, 'utf8');
      if (expectedBuf.length === providedBuf.length && crypto.timingSafeEqual(expectedBuf, providedBuf)) {
        return { valid: true, matchedStep: candidateStep };
      }
    }
  }

  return { valid: false, matchedStep: null };
}

export function buildOtpAuthUri(params: {
  readonly issuer: string;
  readonly accountName: string;
  readonly secretBase32: string;
  readonly digits?: number;
  readonly period?: number;
}): string {
  const digits = params.digits ?? 6;
  const period = params.period ?? 30;
  const label = `${encodeURIComponent(params.issuer)}:${encodeURIComponent(params.accountName)}`;
  const query = new URLSearchParams({
    secret: params.secretBase32,
    issuer: params.issuer,
    algorithm: 'SHA1',
    digits: String(digits),
    period: String(period),
  });
  return `otpauth://totp/${label}?${query.toString()}`;
}

/**
 * Generate unambiguous 16-character XXXX-XXXX-XXXX-XXXX single-use recovery codes (80-bit entropy).
 */
export function generateRecoveryCodes(count = 8): string[] {
  const codes: string[] = [];
  for (let i = 0; i < count; i++) {
    const bytes = crypto.randomBytes(16);
    let raw = '';
    for (const b of bytes) {
      raw += RECOVERY_ALPHABET[b & 31] ?? '2';
    }
    codes.push(`${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}-${raw.slice(12, 16)}`);
  }
  return codes;
}

export function normalizeRecoveryCode(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function hashRecoveryCode(raw: string, hmacKey?: string): string {
  const normalized = normalizeRecoveryCode(raw);
  if (hmacKey) {
    return crypto.createHmac('sha256', hmacKey).update(normalized, 'utf8').digest('hex');
  }
  return crypto.createHash('sha256').update(normalized, 'utf8').digest('hex');
}
