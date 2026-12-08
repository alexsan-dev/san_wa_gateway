import crypto from 'node:crypto';

const ALGORITHM = 'aes-256-gcm';
const IV_BYTES = 12;

export function sha256Hex(raw: string): string {
  return crypto.createHash('sha256').update(raw, 'utf8').digest('hex');
}

export function apiKeyCacheKey(keyHash: string): string {
  return `apikey:v1:${keyHash}`;
}

export function generateTokenHex(bytes = 32): string {
  return crypto.randomBytes(bytes).toString('hex');
}

function keyFromHex(keyHex: string): Buffer {
  const buf = Buffer.from(keyHex, 'hex');
  if (buf.length !== 32) {
    throw new Error('ENCRYPTION_KEY must decode to exactly 32 bytes (64 hex chars)');
  }
  return buf;
}

export function encryptSecret(plaintext: string, encryptionKeyHex: string): string {
  const key = keyFromHex(encryptionKeyHex);
  const iv = crypto.randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptSecret(serialized: string, encryptionKeyHex: string): string {
  const parts = serialized.split(':');
  if (parts.length !== 4 || parts[0] !== 'v1') {
    throw new Error('Unsupported encrypted payload format');
  }
  const key = keyFromHex(encryptionKeyHex);
  const iv = Buffer.from(parts[1] ?? '', 'hex');
  const tag = Buffer.from(parts[2] ?? '', 'hex');
  if (iv.length !== IV_BYTES || tag.length !== 16) {
    throw new Error('Invalid AES-GCM authentication parameters');
  }
  const ciphertext = Buffer.from(parts[3] ?? '', 'hex');
  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
}

export type WebhookHmacAlgorithm = 'sha256' | 'sha512';

export function computeHmac(
  algorithm: WebhookHmacAlgorithm,
  secret: string,
  rawBody: string
): string {
  return crypto.createHmac(algorithm, secret).update(rawBody, 'utf8').digest('hex');
}

export function computeHmacSha256(secret: string, rawBody: string): string {
  return computeHmac('sha256', secret, rawBody);
}

export function verifyHmac(
  secret: string,
  rawBody: string,
  headerValue: string | undefined,
  algorithmHeader?: string
): boolean {
  if (!headerValue) return false;
  const cleaned = headerValue.trim().replace(/^(sha256|sha512)=/i, '').toLowerCase();
  const normalizedAlgo = algorithmHeader?.trim().toLowerCase();
  const algo: WebhookHmacAlgorithm =
    normalizedAlgo === 'sha512' || (!normalizedAlgo && cleaned.length === 128)
      ? 'sha512'
      : 'sha256';
  const expectedLen = algo === 'sha512' ? 128 : 64;
  if (cleaned.length !== expectedLen || !/^[0-9a-f]+$/.test(cleaned)) return false;

  const expectedHex = computeHmac(algo, secret, rawBody);
  const expected = Buffer.from(expectedHex, 'hex');
  const provided = Buffer.from(cleaned, 'hex');
  return expected.length === provided.length && crypto.timingSafeEqual(expected, provided);
}

export function verifyHmacSha256(
  secret: string,
  rawBody: string,
  headerValue: string | undefined
): boolean {
  return verifyHmac(secret, rawBody, headerValue, 'sha256');
}
