import type {
  CreateFlowRequest,
  CreateFlowVersionRequest,
  FlowDefinition,
  FlowDto,
  FlowVersionDto,
  ToggleFlowRequest,
} from '@san/contracts';
import { count, desc, eq } from 'drizzle-orm';
import { schema, type DbClient } from '../../infrastructure/db/client.js';
import { AppError } from '../../interfaces/http/errors/app-error.js';

function toFlowVersionDto(row: typeof schema.flowVersions.$inferSelect): FlowVersionDto {
  return {
    id: row.id,
    flowId: row.flowId,
    version: row.version,
    definition: row.definition as unknown as FlowDefinition,
    createdAt: row.createdAt.toISOString(),
  };
}

function toFlowDto(
  row: typeof schema.flows.$inferSelect,
  versions?: Array<typeof schema.flowVersions.$inferSelect>
): FlowDto {
  return {
    id: row.id,
    appId: row.appId,
    sessionId: row.sessionId ?? null,
    name: row.name,
    activeVersion: row.activeVersion,
    isEnabled: row.isEnabled,
    createdAt: row.createdAt.toISOString(),
    ...(versions ? { versions: versions.map(toFlowVersionDto) } : {}),
  };
}

export class FlowsService {
  constructor(private readonly db: DbClient) {}

  async listFlows(
    page: number,
    perPage: number,
    appId?: string
  ): Promise<{ items: FlowDto[]; total: number }> {
    const offset = (page - 1) * perPage;
    const whereClause = appId ? eq(schema.flows.appId, appId) : undefined;
    const [rows, countRows] = await Promise.all([
      whereClause
        ? this.db
            .select()
            .from(schema.flows)
            .where(whereClause)
            .orderBy(desc(schema.flows.createdAt))
            .limit(perPage)
            .offset(offset)
        : this.db
            .select()
            .from(schema.flows)
            .orderBy(desc(schema.flows.createdAt))
            .limit(perPage)
            .offset(offset),
      whereClause
        ? this.db.select({ total: count() }).from(schema.flows).where(whereClause)
        : this.db.select({ total: count() }).from(schema.flows),
    ]);
    return { items: rows.map((r) => toFlowDto(r)), total: Number(countRows[0]?.total ?? 0) };
  }

  async createFlow(
    input: CreateFlowRequest,
    actorId: string,
    requestId: string
  ): Promise<FlowDto> {
    const appRows = await this.db
      .select({ id: schema.apps.id })
      .from(schema.apps)
      .where(eq(schema.apps.id, input.appId))
      .limit(1);
    if (!appRows[0]) throw new AppError('RESOURCE_NOT_FOUND', 'Application introuvable.');

    if (input.sessionId) {
      const sessRows = await this.db
        .select({ id: schema.waSessions.id })
        .from(schema.waSessions)
        .where(eq(schema.waSessions.id, input.sessionId))
        .limit(1);
      if (!sessRows[0]) throw new AppError('RESOURCE_NOT_FOUND', 'Session WhatsApp introuvable.');
    }

    const result = await this.db.transaction(async (trx) => {
      const [flow] = await trx
        .insert(schema.flows)
        .values({
          appId: input.appId,
          sessionId: input.sessionId ?? null,
          name: input.name,
          activeVersion: 1,
          isEnabled: true,
        })
        .returning();
      if (!flow) throw new AppError('INTERNAL_SERVER_ERROR', 'Impossible de créer le flow.');

      const [ver] = await trx
        .insert(schema.flowVersions)
        .values({
          flowId: flow.id,
          version: 1,
          definition: input.definition as unknown as Record<string, unknown>,
        })
        .returning();

      await trx.insert(schema.auditLogs).values({
        actorType: 'admin',
        actorId,
        action: 'FLOW_CREATED',
        targetType: 'flow',
        targetId: flow.id,
        requestId,
        meta: { appId: input.appId, sessionId: input.sessionId ?? null },
      });

      return { flow, ver: ver ? [ver] : [] };
    });

    return toFlowDto(result.flow, result.ver);
  }

  async getFlowById(flowId: string): Promise<FlowDto> {
    const flows = await this.db
      .select()
      .from(schema.flows)
      .where(eq(schema.flows.id, flowId))
      .limit(1);
    const flow = flows[0];
    if (!flow) throw new AppError('RESOURCE_NOT_FOUND', 'Flow introuvable.');

    const versions = await this.db
      .select()
      .from(schema.flowVersions)
      .where(eq(schema.flowVersions.flowId, flowId))
      .orderBy(desc(schema.flowVersions.version));

    return toFlowDto(flow, versions);
  }

  async createVersion(
    flowId: string,
    input: CreateFlowVersionRequest,
    actorId: string,
    requestId: string
  ): Promise<FlowVersionDto> {
    const existing = await this.db
      .select()
      .from(schema.flows)
      .where(eq(schema.flows.id, flowId))
      .limit(1);
    if (!existing[0]) throw new AppError('RESOURCE_NOT_FOUND', 'Flow introuvable.');

    const createdVer = await this.db.transaction(async (trx) => {
      const vers = await trx
        .select({ version: schema.flowVersions.version })
        .from(schema.flowVersions)
        .where(eq(schema.flowVersions.flowId, flowId))
        .orderBy(desc(schema.flowVersions.version))
        .limit(1);
      const nextVersion = (vers[0]?.version ?? 0) + 1;

      const [ver] = await trx
        .insert(schema.flowVersions)
        .values({
          flowId,
          version: nextVersion,
          definition: input.definition as unknown as Record<string, unknown>,
        })
        .returning();
      if (!ver) throw new AppError('INTERNAL_SERVER_ERROR', 'Impossible de publier la version.');

      if (input.activate) {
        await trx
          .update(schema.flows)
          .set({ activeVersion: nextVersion })
          .where(eq(schema.flows.id, flowId));
      }

      await trx.insert(schema.auditLogs).values({
        actorType: 'admin',
        actorId,
        action: 'FLOW_VERSION_CREATED',
        targetType: 'flow_version',
        targetId: ver.id,
        requestId,
        meta: { flowId, version: nextVersion, activate: input.activate },
      });

      return ver;
    });

    return toFlowVersionDto(createdVer);
  }

  async toggleFlow(
    flowId: string,
    input: ToggleFlowRequest,
    actorId: string,
    requestId: string
  ): Promise<FlowDto> {
    const updated = await this.db.transaction(async (trx) => {
      const [row] = await trx
        .update(schema.flows)
        .set({ isEnabled: input.isEnabled })
        .where(eq(schema.flows.id, flowId))
        .returning();
      if (!row) throw new AppError('RESOURCE_NOT_FOUND', 'Flow introuvable.');

      await trx.insert(schema.auditLogs).values({
        actorType: 'admin',
        actorId,
        action: 'FLOW_TOGGLED',
        targetType: 'flow',
        targetId: flowId,
        requestId,
        meta: { isEnabled: input.isEnabled },
      });
      return row;
    });

    return toFlowDto(updated);
  }
}
