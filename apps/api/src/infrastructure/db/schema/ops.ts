import { asc, desc, sql } from 'drizzle-orm';
import { index, integer, jsonb, pgEnum, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { apps } from './apps.js';

export const outboxKindEnum = pgEnum('outbox_kind', ['outbound_job', 'webhook']);

export const outboxStatusEnum = pgEnum('outbox_status', ['pending', 'dispatched', 'delivered', 'dlq']);

export const outboxEvents = pgTable(
  'outbox_events',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    appId: uuid('app_id').references(() => apps.id, { onDelete: 'set null' }),
    kind: outboxKindEnum('kind').notNull(),
    eventType: text('event_type').notNull(),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
    status: outboxStatusEnum('status').notNull().default('pending'),
    attempts: integer('attempts').notNull().default(0),
    nextRetryAt: timestamp('next_retry_at', { withTimezone: true }).notNull().defaultNow(),
    lastError: text('last_error'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_outbox_events_pending_retry')
      .on(table.status, asc(table.nextRetryAt))
      .where(sql`${table.status} IN ('pending', 'dispatched')`),
    index('idx_outbox_events_kind_status_retry').on(table.kind, table.status, asc(table.nextRetryAt)),
  ]
);

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    actorType: text('actor_type').notNull(),
    actorId: text('actor_id').notNull(),
    action: text('action').notNull(),
    targetType: text('target_type').notNull(),
    targetId: text('target_id').notNull(),
    requestId: text('request_id').notNull(),
    meta: jsonb('meta').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('idx_audit_logs_created_desc').on(desc(table.createdAt))]
);
