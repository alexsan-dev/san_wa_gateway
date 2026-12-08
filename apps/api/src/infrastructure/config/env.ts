import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { z } from 'zod';

const envSchema = z.object({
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
  WAHA_BASE_URL: z.string().url().default('http://127.0.0.1:3001'),
  WAHA_API_KEY: z.string().min(1).default('dev_waha_key'),
  WAHA_WEBHOOK_SECRET: z.string().min(16),
  ENCRYPTION_KEY: z.string().regex(/^[0-9a-fA-F]{64}$/, 'ENCRYPTION_KEY must be 64 hex chars (32 bytes)'),
  ADMIN_SEED_EMAIL: z.string().email().default('admin@san-gateway.local'),
  ADMIN_SEED_PASSWORD: z.string().min(8).default('ChangeMe123!Strong'),
  ANTIBAN_FAST_MODE: z
    .enum(['true', 'false', '1', '0'])
    .optional()
    .transform((v) => v === 'true' || v === '1'),
  WEBHOOK_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(20).default(5),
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
  return envSchema.parse(merged);
}
