import { desc, sql } from 'drizzle-orm';
import { index, jsonb, pgEnum, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { apps, waSessions } from './apps.js';

export const messageDirectionEnum = pgEnum('message_direction', ['inbound', 'outbound']);

export const messageTypeEnum = pgEnum('message_type', ['text', 'media', 'poll', 'menu', 'interactive']);

export const messages = pgTable(
  'messages',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    sessionId: uuid('session_id')
      .notNull()
      .references(() => waSessions.id, { onDelete: 'cascade' }),
    appId: uuid('app_id').references(() => apps.id, { onDelete: 'set null' }),
    direction: messageDirectionEnum('direction').notNull(),
    providerMsgId: text('provider_msg_id'),
    remoteJid: text('remote_jid').notNull(),
    msgType: messageTypeEnum('msg_type').notNull(),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
    status: text('status').notNull(),
    idempotencyKey: text('idempotency_key'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_messages_session_provider_msg')
      .on(table.sessionId, table.providerMsgId)
      .where(sql`${table.providerMsgId} IS NOT NULL`),
    uniqueIndex('uq_messages_app_idempotency_key')
      .on(table.appId, table.idempotencyKey)
      .where(sql`${table.idempotencyKey} IS NOT NULL`),
    index('idx_messages_session_dir_status_created').on(
      table.sessionId,
      table.direction,
      table.status,
      desc(table.createdAt)
    ),
    index('idx_messages_session_created_desc').on(table.sessionId, desc(table.createdAt)),
    index('idx_messages_app_created_desc')
      .on(table.appId, desc(table.createdAt))
      .where(sql`${table.appId} IS NOT NULL`),
  ]
);
