import { sql } from 'drizzle-orm';
import { boolean, integer, jsonb, pgEnum, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { apps, waSessions } from './apps.js';

export const flowConversationStatusEnum = pgEnum('flow_conversation_status', [
  'active',
  'completed',
  'expired',
]);

export const flows = pgTable('flows', {
  id: uuid('id').defaultRandom().primaryKey(),
  appId: uuid('app_id')
    .notNull()
    .references(() => apps.id, { onDelete: 'cascade' }),
  sessionId: uuid('session_id').references(() => waSessions.id, { onDelete: 'set null' }),
  name: text('name').notNull(),
  activeVersion: integer('active_version').notNull().default(1),
  isEnabled: boolean('is_enabled').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const flowVersions = pgTable(
  'flow_versions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    flowId: uuid('flow_id')
      .notNull()
      .references(() => flows.id, { onDelete: 'cascade' }),
    version: integer('version').notNull(),
    definition: jsonb('definition').$type<Record<string, unknown>>().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex('uq_flow_versions_flow_ver').on(table.flowId, table.version)]
);

export const flowConversations = pgTable(
  'flow_conversations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    sessionId: uuid('session_id')
      .notNull()
      .references(() => waSessions.id, { onDelete: 'cascade' }),
    remoteJid: text('remote_jid').notNull(),
    flowId: uuid('flow_id')
      .notNull()
      .references(() => flows.id, { onDelete: 'cascade' }),
    flowVersion: integer('flow_version').notNull(),
    currentState: text('current_state').notNull(),
    context: jsonb('context').$type<Record<string, unknown>>().notNull().default({}),
    status: flowConversationStatusEnum('status').notNull().default('active'),
    version: integer('version').notNull().default(1),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_flow_conversations_active_jid')
      .on(table.sessionId, table.remoteJid)
      .where(sql`${table.status} = 'active'`),
  ]
);
