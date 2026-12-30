import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { z } from 'zod';

const DEV_DEFAULT_SECRETS = {
  WAHA_API_KEY: 'dev_waha_key',
  WAHA_WEBHOOK_SECRET: 'dev_waha_webhook_secret_32chars_min',
  ADMIN_SEED_PASSWORD: 'ChangeMe123!Strong',
  ENCRYPTION_KEY: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
} as const;

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    API_PORT: z.coerce.number().int().min(1).max(65535).default(3333),
    API_HOST: z.string().min(1).default('0.0.0.0'),
    DATABASE_URL: z.string().min(1),
    TEST_DATABASE_URL: z.string().optional(),
    REDIS_URL: z.string().min(1),
    TEST_REDIS_URL: z.string().optional(),
    DASHBOARD_URL: z.string().url().default('http://localhost:3000'),
    API_PUBLIC_URL: z.string().url().default('http://localhost:3333'),
    WA_DRIVER: z.enum(['waha_gows', 'baileys', 'meta_cloud']).default('waha_gows'),
    WA_DEFAULT_PROVIDER_SESSION: z
      .string()
      .trim()
      .regex(/^[a-z0-9][a-z0-9_-]{1,62}$/)
      .default('default'),
    WAHA_BASE_URL: z.string().url().default('http://127.0.0.1:3001'),
    WAHA_API_KEY: z.string().min(1).default(DEV_DEFAULT_SECRETS.WAHA_API_KEY),
    WAHA_WEBHOOK_SECRET: z.string().min(16),
    ENCRYPTION_KEY: z.string().regex(/^[0-9a-fA-F]{64}$/, 'ENCRYPTION_KEY must be 64 hex chars (32 bytes)'),
    ADMIN_SEED_EMAIL: z.string().email().default('admin@san-gateway.local'),
    ADMIN_SEED_PASSWORD: z.string().min(8).default(DEV_DEFAULT_SECRETS.ADMIN_SEED_PASSWORD),
    ANTIBAN_FAST_MODE: z
      .enum(['true', 'false', '1', '0'])
      .optional()
      .transform((v) => v === 'true' || v === '1'),
    SSRF_ALLOW_PRIVATE_HTTP: z
      .enum(['true', 'false', '1', '0'])
      .optional()
      .transform((v) => v === 'true' || v === '1'),
    TRUST_PROXY_HOPS: z.string().trim().min(1).default('2'),
    AUTH_LOCKOUT_MAX_ATTEMPTS: z.coerce.number().int().min(3).max(50).default(5),
    AUTH_LOCKOUT_WINDOW_SECONDS: z.coerce.number().int().min(60).max(86_400).default(900),
    WEBHOOK_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(20).default(5),
  })
  .superRefine((val, ctx) => {
    if (val.NODE_ENV !== 'production') return;
    if (val.WAHA_API_KEY === DEV_DEFAULT_SECRETS.WAHA_API_KEY) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['WAHA_API_KEY'],
        message: 'ERR_INSECURE_PROD_DEFAULTS: WAHA_API_KEY cannot use the development default in production.',
      });
    }
    if (val.WAHA_WEBHOOK_SECRET === DEV_DEFAULT_SECRETS.WAHA_WEBHOOK_SECRET) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['WAHA_WEBHOOK_SECRET'],
        message: 'ERR_INSECURE_PROD_DEFAULTS: WAHA_WEBHOOK_SECRET cannot use the development default in production.',
      });
    }
    if (val.ADMIN_SEED_PASSWORD === DEV_DEFAULT_SECRETS.ADMIN_SEED_PASSWORD) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['ADMIN_SEED_PASSWORD'],
        message: 'ERR_INSECURE_PROD_DEFAULTS: ADMIN_SEED_PASSWORD cannot use the development default in production.',
      });
    }
    if (val.ENCRYPTION_KEY.toLowerCase() === DEV_DEFAULT_SECRETS.ENCRYPTION_KEY) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['ENCRYPTION_KEY'],
        message: 'ERR_INSECURE_PROD_DEFAULTS: ENCRYPTION_KEY cannot use the development default in production.',
      });
    }
  });

export type AppEnv = z.infer<typeof envSchema>;

let rootEnvLoaded = false;

export function loadRootEnv(): void {
  if (rootEnvLoaded) return;
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.resolve(__dirname, '../../../../../.env'),
    path.resolve(process.cwd(), '.env'),
    path.resolve(process.cwd(), '../../.env'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      dotenv.config({ path: candidate, override: false });
      break;
    }
  }
  rootEnvLoaded = true;
}

export function loadEnv(overrides: Record<string, string | undefined> = {}): AppEnv {
  loadRootEnv();
  const merged = { ...process.env, ...overrides };
  const parsed = envSchema.parse(merged);
  if (parsed.NODE_ENV === 'production' && parsed.SSRF_ALLOW_PRIVATE_HTTP) {
    console.warn(
      '[security] WARNING: SSRF_ALLOW_PRIVATE_HTTP=true is enabled in production. Disable it unless strictly required.'
    );
  }
  return parsed;
}
