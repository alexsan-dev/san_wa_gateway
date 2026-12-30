import { and, desc, eq, or, sql } from 'drizzle-orm';
import { schema, type DbClient } from '../../infrastructure/db/client.js';

export function escapeSqlLike(raw: string): string {
  return raw.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

export async function findOriginalPoll(
  db: DbClient,
  sessionId: string,
  pollProviderMsgId: string,
  pollStanzaId?: string | null
): Promise<typeof schema.messages.$inferSelect | null> {
  if (pollProviderMsgId) {
    const exact = await db
      .select()
      .from(schema.messages)
      .where(
        and(
          eq(schema.messages.sessionId, sessionId),
          eq(schema.messages.providerMsgId, pollProviderMsgId)
        )
      )
      .limit(1);
    if (exact[0]) return exact[0];
  }

  const stanza = pollStanzaId?.trim() ?? '';
  if (stanza.length >= 6) {
    const suffixPattern = `%_${escapeSqlLike(stanza)}`;
    const byStanza = await db
      .select()
      .from(schema.messages)
      .where(
        and(
          eq(schema.messages.sessionId, sessionId),
          eq(schema.messages.direction, 'outbound'),
          eq(schema.messages.msgType, 'poll'),
          or(
            eq(schema.messages.providerMsgId, stanza),
            sql`${schema.messages.providerMsgId} LIKE ${suffixPattern} ESCAPE '\\'`
          )
        )
      )
      .orderBy(desc(schema.messages.createdAt))
      .limit(1);
    return byStanza[0] ?? null;
  }

  return null;
}
