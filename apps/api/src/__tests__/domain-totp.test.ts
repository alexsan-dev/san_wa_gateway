import { describe, expect, it } from 'vitest';
import {
  buildOtpAuthUri,
  computeTotpStep,
  decodeBase32,
  encodeBase32,
  generateRecoveryCodes,
  generateTotpCode,
  generateTotpSecret,
  hashRecoveryCode,
  normalizeRecoveryCode,
  verifyTotpCode,
} from '../domain/auth/totp.js';

describe('Domain Pure RFC 6238 TOTP & Recovery Codes', () => {
  // RFC 6238 Appendix B test secret: ASCII "12345678901234567890"
  const RFC_SECRET_BASE32 = encodeBase32(Buffer.from('12345678901234567890', 'ascii'));

  it('encodes and decodes RFC 4648 Base32 secrets', () => {
    expect(RFC_SECRET_BASE32).toBe('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
    expect(decodeBase32('gezd gnbv-gy3t qojq gezd gnbv gy3t qojq====').toString('ascii')).toBe(
      '12345678901234567890'
    );
    expect(() => decodeBase32('INVALID!SECRET')).toThrow();
    const randomSecret = generateTotpSecret(20);
    expect(randomSecret.length).toBe(32);
  });

  it('matches official RFC 6238 SHA-1 test vectors', () => {
    const vectors: Array<[number, string, string]> = [
      [59, '94287082', '287082'],
      [1111111109, '07081804', '081804'],
      [1111111111, '14050471', '050471'],
      [1234567890, '89005924', '005924'],
      [2000000000, '69279037', '279037'],
      [20000000000, '65353130', '353130'],
    ];

    for (const [epochSec, expected8, expected6] of vectors) {
      const step = computeTotpStep(epochSec * 1000, 30);
      expect(generateTotpCode(RFC_SECRET_BASE32, step, 8)).toBe(expected8);
      expect(generateTotpCode(RFC_SECRET_BASE32, step, 6)).toBe(expected6);
    }
  });

  it('verifies +/-1 step clock drift and rejects >=2 step offset or malformed codes', () => {
    const nowMs = 1_700_000_010_000;
    const step = computeTotpStep(nowMs, 30);
    const prevCode = generateTotpCode(RFC_SECRET_BASE32, step - 1, 6);
    const nextCode = generateTotpCode(RFC_SECRET_BASE32, step + 1, 6);
    const farCode = generateTotpCode(RFC_SECRET_BASE32, step + 2, 6);

    expect(verifyTotpCode(RFC_SECRET_BASE32, prevCode, { nowMs, window: 1 })).toEqual({
      valid: true,
      matchedStep: step - 1,
    });
    expect(verifyTotpCode(RFC_SECRET_BASE32, nextCode, { nowMs, window: 1 })).toEqual({
      valid: true,
      matchedStep: step + 1,
    });
    expect(verifyTotpCode(RFC_SECRET_BASE32, farCode, { nowMs, window: 1 })).toEqual({
      valid: false,
      matchedStep: null,
    });
    expect(verifyTotpCode(RFC_SECRET_BASE32, '12ab56', { nowMs, window: 1 }).valid).toBe(false);
  });

  it('builds otpauth URI and generates normalized SHA-256 recovery codes', () => {
    const uri = buildOtpAuthUri({
      issuer: 'SAN WhatsApp Gateway',
      accountName: 'admin@example.com',
      secretBase32: RFC_SECRET_BASE32,
    });
    expect(uri).toContain('otpauth://totp/SAN%20WhatsApp%20Gateway:admin%40example.com?');
    expect(uri).toContain(`secret=${RFC_SECRET_BASE32}`);

    const codes = generateRecoveryCodes(8);
    expect(codes).toHaveLength(8);
    expect(new Set(codes).size).toBe(8);
    for (const code of codes) {
      expect(code).toMatch(/^[23456789A-HJ-NP-Z]{4}-[23456789A-HJ-NP-Z]{4}-[23456789A-HJ-NP-Z]{4}-[23456789A-HJ-NP-Z]{4}$/);
      expect(hashRecoveryCode(code.toLowerCase().replace(/-/g, ''))).toBe(hashRecoveryCode(code));
      expect(hashRecoveryCode(code, 'test-hmac-key')).toBe(
        hashRecoveryCode(code.toLowerCase().replace(/-/g, ''), 'test-hmac-key')
      );
      expect(hashRecoveryCode(code, 'test-hmac-key')).not.toBe(hashRecoveryCode(code));
      expect(normalizeRecoveryCode(` ${code.toLowerCase()} `)).toHaveLength(16);
    }
  });
});
