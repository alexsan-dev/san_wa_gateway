import type {
  CreateSessionRequest,
  UpdateSessionRequest,
  WaDriver,
  WaSessionDto,
  WaSessionStatus,
} from '@san/contracts';
import { count, desc, eq } from 'drizzle-orm';
import type { WhatsAppProviderPort } from '../../domain/ports/whatsapp-provider.port.js';
import { encryptSecret, generateTokenHex } from '../../infrastructure/crypto/secrets.js';
import { schema, type DbClient } from '../../infrastructure/db/client.js';
import type { QueueManager } from '../../infrastructure/queue/queues.js';
import { assertSafeEgressUrl } from '../../infrastructure/security/ssrf-guard.js';
import { AppError } from '../../interfaces/http/errors/app-error.js';

export function toWaSessionDto(row: typeof schema.waSessions.$inferSelect): WaSessionDto {
  return {
    id: row.id,
    label: row.label,
    providerSessionName: row.providerSessionName,
    phoneE164: row.phoneE164 ?? null,
    driver: row.driver as WaDriver,
    status: row.status as WaSessionStatus,
    warmupStartedAt: row.warmupStartedAt ? row.warmupStartedAt.toISOString() : null,
    timelockUntil: row.timelockUntil ? row.timelockUntil.toISOString() : null,
    hasProxy: Boolean(row.proxyUrlEnc),
    createdAt: row.createdAt.toISOString(),
  };
}

function makeProviderSessionName(label: string): string {
  const slug = label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 28);
  const prefix = slug.length >= 2 ? slug : 'wa_sess';
  return `${prefix}_${generateTokenHex(4)}`.slice(0, 62);
}

const PROXY_PROTOCOLS = ['http:', 'https:', 'socks5:', 'socks5h:'] as const;

export class SessionsService {
  constructor(
    private readonly db: DbClient,
    private readonly encryptionKey: string,
    private readonly waProvider: WhatsAppProviderPort,
    private readonly queueManager: QueueManager,
    private readonly options: {
      readonly allowPrivateHttp?: boolean;
      readonly defaultProviderSessionName?: string;
    } = {}
  ) {}

  async listSessions(page: number, perPage: number): Promise<{ items: WaSessionDto[]; total: number }> {
    const offset = (page - 1) * perPage;
    const [rows, countRows] = await Promise.all([
      this.db
        .select()
        .from(schema.waSessions)
        .orderBy(desc(schema.waSessions.createdAt))
        .limit(perPage)
        .offset(offset),
      this.db.select({ total: count() }).from(schema.waSessions),
    ]);
    return { items: rows.map(toWaSessionDto), total: Number(countRows[0]?.total ?? 0) };
  }

  async createSession(
    input: CreateSessionRequest,
    actorId: string,
    requestId: string
  ): Promise<WaSessionDto> {
    const requestedDriver = input.driver ?? this.waProvider.driverName;
    if (requestedDriver !== 'waha_gows') {
      throw new AppError(
        'DRIVER_NOT_IMPLEMENTED',
        `WhatsApp driver '${requestedDriver}' is disabled (roadmap/beta). Use 'waha_gows'.`
      );
    }
    if (input.proxyUrl) {
      await assertSafeEgressUrl(input.proxyUrl, {
        allowPrivateHttp: this.options.allowPrivateHttp ?? false,
        allowedProtocols: PROXY_PROTOCOLS,
        allowCredentials: true,
      });
    }

    let providerSessionName = input.providerSessionName;
    if (!providerSessionName) {
      const defaultName = this.options.defaultProviderSessionName ?? 'default';
      const existingDefault = await this.db
        .select({ id: schema.waSessions.id })
        .from(schema.waSessions)
        .where(eq(schema.waSessions.providerSessionName, defaultName))
        .limit(1);
      providerSessionName =
        existingDefault.length === 0 ? defaultName : makeProviderSessionName(input.label);
    }
    const proxyUrlEnc = input.proxyUrl ? encryptSecret(input.proxyUrl, this.encryptionKey) : null;

    const row = await this.db.transaction(async (trx) => {
      const [created] = await trx
        .insert(schema.waSessions)
        .values({
          label: input.label,
          providerSessionName,
          driver: requestedDriver,
          status: 'disconnected',
          proxyUrlEnc,
        })
        .returning();
      if (!created) throw new AppError('INTERNAL_SERVER_ERROR', 'Failed to create WhatsApp session.');

      await trx.insert(schema.auditLogs).values({
        actorType: 'admin',
        actorId,
        action: 'SESSION_CREATED',
        targetType: 'wa_session',
        targetId: created.id,
        requestId,
        meta: { providerSessionName, driver: created.driver },
      });
      return created;
    });

    return toWaSessionDto(row);
  }

  async getSessionById(sessionId: string): Promise<WaSessionDto> {
    const rows = await this.db
      .select()
      .from(schema.waSessions)
      .where(eq(schema.waSessions.id, sessionId))
      .limit(1);
    const found = rows[0];
    if (!found) throw new AppError('RESOURCE_NOT_FOUND', 'WhatsApp session not found.');
    return toWaSessionDto(found);
  }

  async updateSession(
    sessionId: string,
    input: UpdateSessionRequest,
    actorId: string,
    requestId: string
  ): Promise<WaSessionDto> {
    const currentRows = await this.db
      .select()
      .from(schema.waSessions)
      .where(eq(schema.waSessions.id, sessionId))
      .limit(1);
    const current = currentRows[0];
    if (!current) throw new AppError('RESOURCE_NOT_FOUND', 'WhatsApp session not found.');

    if (
      input.status === 'active' &&
      current.status === 'timelock_463' &&
      current.timelockUntil &&
      current.timelockUntil.getTime() > Date.now()
    ) {
      throw new AppError(
        'SESSION_TIMELOCK_463',
        'Circuit breaker 463 active: resume blocked until timelock expires.'
      );
    }

    const patch: Partial<typeof schema.waSessions.$inferInsert> = {};
    if (input.label !== undefined) patch.label = input.label;
    if (input.status !== undefined) {
      patch.status = input.status;
      if (input.status === 'active') {
        patch.timelockUntil = null;
        if (!current.warmupStartedAt) patch.warmupStartedAt = new Date();
      }
    }
    if (input.proxyUrl !== undefined) {
      if (input.proxyUrl) {
        await assertSafeEgressUrl(input.proxyUrl, {
          allowPrivateHttp: this.options.allowPrivateHttp ?? false,
          allowedProtocols: PROXY_PROTOCOLS,
          allowCredentials: true,
        });
      }
      patch.proxyUrlEnc = input.proxyUrl ? encryptSecret(input.proxyUrl, this.encryptionKey) : null;
    }

    const updated = await this.db.transaction(async (trx) => {
      const [row] = await trx
        .update(schema.waSessions)
        .set(patch)
        .where(eq(schema.waSessions.id, sessionId))
        .returning();
      if (!row) throw new AppError('RESOURCE_NOT_FOUND', 'WhatsApp session not found.');

      await trx.insert(schema.auditLogs).values({
        actorType: 'admin',
        actorId,
        action: 'SESSION_UPDATED',
        targetType: 'wa_session',
        targetId: row.id,
        requestId,
        meta: { fields: Object.keys(patch), status: row.status },
      });
      return row;
    });

    if (input.status === 'paused' || input.status === 'disconnected') {
      await this.queueManager.pauseSessionQueue(sessionId).catch(() => {});
      if (input.status === 'disconnected') {
        await this.waProvider.stopSession(updated.providerSessionName).catch(() => {});
      }
    } else if (input.status === 'active') {
      await this.queueManager.resumeSessionQueue(sessionId).catch(() => {});
    }

    return toWaSessionDto(updated);
  }
}
