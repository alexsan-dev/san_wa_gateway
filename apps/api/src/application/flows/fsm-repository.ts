import { FlowDefinitionSchema, type FlowDefinition } from '@san/contracts';
import { and, asc, desc, eq, isNull, or, sql } from 'drizzle-orm';
import { schema, type DbClient } from '../../infrastructure/db/client.js';

export class FsmRepository {
  constructor(private readonly db: DbClient) {}

  async findActiveConversation(sessionId: string, remoteJid: string) {
    const rows = await this.db
      .select()
      .from(schema.flowConversations)
      .where(
        and(
          eq(schema.flowConversations.sessionId, sessionId),
          eq(schema.flowConversations.remoteJid, remoteJid),
          eq(schema.flowConversations.status, 'active')
        )
      )
      .limit(1);
    return rows[0] ?? null;
  }

  async findConversationById(id: string) {
    const rows = await this.db
      .select()
      .from(schema.flowConversations)
      .where(eq(schema.flowConversations.id, id))
      .limit(1);
    return rows[0] ?? null;
  }

  async expireConversation(id: string, expectedVersion: number): Promise<void> {
    await this.db
      .update(schema.flowConversations)
      .set({ status: 'expired', version: expectedVersion + 1, updatedAt: new Date() })
      .where(and(eq(schema.flowConversations.id, id), eq(schema.flowConversations.version, expectedVersion)));
  }

  async loadFlowVersionDefinition(flowId: string, version: number): Promise<{
    readonly appId: string;
    readonly definition: FlowDefinition;
  } | null> {
    const rows = await this.db
      .select({ appId: schema.flows.appId, definition: schema.flowVersions.definition })
      .from(schema.flowVersions)
      .innerJoin(schema.flows, eq(schema.flowVersions.flowId, schema.flows.id))
      .innerJoin(schema.apps, eq(schema.apps.id, schema.flows.appId))
      .where(
        and(
          eq(schema.flowVersions.flowId, flowId),
          eq(schema.flowVersions.version, version),
          eq(schema.apps.status, 'active')
        )
      )
      .limit(1);
    const row = rows[0];
    if (!row) return null;
    const parsed = FlowDefinitionSchema.safeParse(row.definition);
    return parsed.success ? { appId: row.appId, definition: parsed.data } : null;
  }

  async listCandidateFlows(sessionId: string) {
    return this.db
      .select({ flow: schema.flows, version: schema.flowVersions })
      .from(schema.flows)
      .innerJoin(
        schema.flowVersions,
        and(
          eq(schema.flowVersions.flowId, schema.flows.id),
          eq(schema.flowVersions.version, schema.flows.activeVersion)
        )
      )
      .innerJoin(schema.apps, eq(schema.apps.id, schema.flows.appId))
      .innerJoin(
        schema.appSessionQuotas,
        and(
          eq(schema.appSessionQuotas.appId, schema.flows.appId),
          eq(schema.appSessionQuotas.sessionId, sessionId)
        )
      )
      .where(
        and(
          eq(schema.flows.isEnabled, true),
          eq(schema.apps.status, 'active'),
          or(eq(schema.flows.sessionId, sessionId), isNull(schema.flows.sessionId))
        )
      )
      .orderBy(desc(schema.flows.sessionId), asc(schema.flows.createdAt));
  }

  async createConversation(input: {
    readonly sessionId: string;
    readonly remoteJid: string;
    readonly flowId: string;
    readonly flowVersion: number;
    readonly initialState: string;
    readonly triggerText: string;
    readonly expiresAt: Date;
  }) {
    const rows = await this.db
      .insert(schema.flowConversations)
      .values({
        sessionId: input.sessionId,
        remoteJid: input.remoteJid,
        flowId: input.flowId,
        flowVersion: input.flowVersion,
        currentState: input.initialState,
        context: { triggerText: input.triggerText },
        status: 'active',
        version: 1,
        expiresAt: input.expiresAt,
      })
      .onConflictDoNothing()
      .returning();
    return rows[0] ?? null;
  }

  async tryOptimisticTransition(
    conversationId: string,
    expectedVersion: number,
    nextState: string,
    nextStatus: 'active' | 'completed',
    context: Record<string, unknown>,
    expiresAt: Date
  ): Promise<boolean> {
    const rows = await this.db
      .update(schema.flowConversations)
      .set({
        currentState: nextState,
        context,
        status: nextStatus,
        expiresAt,
        version: sql`${schema.flowConversations.version} + 1`,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(schema.flowConversations.id, conversationId),
          eq(schema.flowConversations.version, expectedVersion)
        )
      )
      .returning({ id: schema.flowConversations.id });
    return rows.length > 0;
  }
}
