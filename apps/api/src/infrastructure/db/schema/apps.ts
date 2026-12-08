import { sql } from 'drizzle-orm';
import { index, integer, pgEnum, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { adminUsers } from './auth.js';

export const waSessionStatusEnum = pgEnum('wa_session_status', [
  'disconnected',
  'pairing',
  'active',
  'timelock_463',
  'paused',
]);

export const apps = pgTable('apps', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: text('name').notNull(),
  status: text('status').notNull().default('active'),
  webhookUrl: text('webhook_url'),
  webhookSecretEnc: text('webhook_secret_enc'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const apiKeys = pgTable('api_keys', {
  id: uuid('id').defaultRandom().primaryKey(),
  appId: uuid('app_id')
    .notNull()
    .references(() => apps.id, { onDelete: 'cascade' }),
  keyPrefix: text('key_prefix').notNull(),
  keyHash: text('key_hash').notNull().unique(),
  scopes: text('scopes').array().notNull().default(sql`ARRAY['messages:write','messages:read']::text[]`),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
  lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const waSessions = pgTable('wa_sessions', {
  id: uuid('id').defaultRandom().primaryKey(),
  label: text('label').notNull(),
  providerSessionName: text('provider_session_name').notNull().unique(),
  phoneE164: text('phone_e164'),
  driver: text('driver').notNull().default('waha_gows'),
  status: waSessionStatusEnum('status').notNull().default('disconnected'),
  warmupStartedAt: timestamp('warmup_started_at', { withTimezone: true }),
  timelockUntil: timestamp('timelock_until', { withTimezone: true }),
  proxyUrlEnc: text('proxy_url_enc'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const appSessionQuotas = pgTable(
  'app_session_quotas',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    appId: uuid('app_id')
      .notNull()
      .references(() => apps.id, { onDelete: 'cascade' }),
    sessionId: uuid('session_id')
      .notNull()
      .references(() => waSessions.id, { onDelete: 'cascade' }),
    dailyLimit: integer('daily_limit').notNull().default(100),
    monthlyLimit: integer('monthly_limit').notNull().default(2000),
    perMinuteLimit: integer('per_minute_limit').notNull().default(10),
    dailyUsed: integer('daily_used').notNull().default(0),
    monthlyUsed: integer('monthly_used').notNull().default(0),
    dayBucket: text('day_bucket').notNull().default(''),
    monthBucket: text('month_bucket').notNull().default(''),
  },
  (table) => [uniqueIndex('uq_app_session_quotas_pair').on(table.appId, table.sessionId)]
);

export const pairingTokens = pgTable(
  'pairing_tokens',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    sessionId: uuid('session_id')
      .notNull()
      .references(() => waSessions.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull().unique(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    claimedAt: timestamp('claimed_at', { withTimezone: true }),
    usedAt: timestamp('used_at', { withTimezone: true }),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => adminUsers.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_pairing_tokens_active_session_exp')
      .on(table.sessionId, table.expiresAt)
      .where(sql`${table.usedAt} IS NULL AND ${table.revokedAt} IS NULL`),
  ]
);
