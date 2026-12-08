import type { QuotaDto, UpsertQuotaRequest } from '@san/contracts';
import { and, eq } from 'drizzle-orm';
import { schema, type DbClient } from '../../infrastructure/db/client.js';
import { AppError } from '../../interfaces/http/errors/app-error.js';

export function utcDayBucket(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

export function utcMonthBucket(now: Date = new Date()): string {
  return now.toISOString().slice(0, 7);
}

function toQuotaDto(row: typeof schema.appSessionQuotas.$inferSelect): QuotaDto {
  return {
    id: row.id,
    appId: row.appId,
    sessionId: row.sessionId,
    dailyLimit: row.dailyLimit,
    monthlyLimit: row.monthlyLimit,
    perMinuteLimit: row.perMinuteLimit,
    dailyUsed: row.dailyUsed,
    monthlyUsed: row.monthlyUsed,
    dayBucket: row.dayBucket,
    monthBucket: row.monthBucket,
  };
}

export class QuotasService {
  constructor(private readonly db: DbClient) {}

  async listQuotas(filters: { appId?: string; sessionId?: string }): Promise<QuotaDto[]> {
    const clauses = [];
    if (filters.appId) clauses.push(eq(schema.appSessionQuotas.appId, filters.appId));
    if (filters.sessionId) clauses.push(eq(schema.appSessionQuotas.sessionId, filters.sessionId));

    const rows =
      clauses.length > 0
        ? await this.db.select().from(schema.appSessionQuotas).where(and(...clauses))
        : await this.db.select().from(schema.appSessionQuotas);

    return rows.map(toQuotaDto);
  }

  async upsertQuota(
    appId: string,
    sessionId: string,
    input: UpsertQuotaRequest,
    actorId: string,
    requestId: string
  ): Promise<QuotaDto> {
    const appRows = await this.db
      .select({ id: schema.apps.id })
      .from(schema.apps)
      .where(eq(schema.apps.id, appId))
      .limit(1);
    if (!appRows[0]) throw new AppError('RESOURCE_NOT_FOUND', 'Application introuvable.');

    const sessions = await this.db
      .select({ id: schema.waSessions.id })
      .from(schema.waSessions)
      .where(eq(schema.waSessions.id, sessionId))
      .limit(1);
    if (!sessions[0]) throw new AppError('RESOURCE_NOT_FOUND', 'Session WhatsApp introuvable.');

    const day = utcDayBucket();
    const month = utcMonthBucket();

    const row = await this.db.transaction(async (trx) => {
      const [saved] = await trx
        .insert(schema.appSessionQuotas)
        .values({
          appId,
          sessionId,
          dailyLimit: input.dailyLimit,
          monthlyLimit: input.monthlyLimit,
          perMinuteLimit: input.perMinuteLimit,
          dailyUsed: 0,
          monthlyUsed: 0,
          dayBucket: day,
          monthBucket: month,
        })
        .onConflictDoUpdate({
          target: [schema.appSessionQuotas.appId, schema.appSessionQuotas.sessionId],
          set: {
            dailyLimit: input.dailyLimit,
            monthlyLimit: input.monthlyLimit,
            perMinuteLimit: input.perMinuteLimit,
          },
        })
        .returning();

      if (!saved) throw new AppError('INTERNAL_SERVER_ERROR', 'Impossible d’enregistrer le quota.');

      await trx.insert(schema.auditLogs).values({
        actorType: 'admin',
        actorId,
        action: 'QUOTA_UPSERTED',
        targetType: 'app_session_quota',
        targetId: saved.id,
        requestId,
        meta: { appId, sessionId, ...input },
      });
      return saved;
    });

    return toQuotaDto(row);
  }
}
