import type {
  ClaimPairingResponseData,
  CreatePairingLinkResponseData,
  RevokePairingLinksResponseData,
  WaSessionStatus,
} from '@san/contracts';
import { and, eq, isNull, sql } from 'drizzle-orm';
import type { Redis } from 'ioredis';
import type { WhatsAppProviderPort } from '../../domain/ports/whatsapp-provider.port.js';
import type { AppEnv } from '../../infrastructure/config/env.js';
import { decryptSecret, generateTokenHex, sha256Hex } from '../../infrastructure/crypto/secrets.js';
import { schema, type DbClient } from '../../infrastructure/db/client.js';
import { publishLiveEvent } from '../../infrastructure/redis/client.js';
import { AppError } from '../../interfaces/http/errors/app-error.js';

const PAIRING_TTL_SECONDS = 180;

export class PairingService {
  constructor(
    private readonly db: DbClient,
    private readonly redis: Redis,
    private readonly env: AppEnv,
    private readonly waProvider: WhatsAppProviderPort
  ) {}

  async createPairingLink(
    sessionId: string,
    adminUserId: string,
    requestId: string
  ): Promise<CreatePairingLinkResponseData> {
    const sessions = await this.db
      .select()
      .from(schema.waSessions)
      .where(eq(schema.waSessions.id, sessionId))
      .limit(1);
    const session = sessions[0];
    if (!session) throw new AppError('RESOURCE_NOT_FOUND', 'Session WhatsApp introuvable.');

    const now = new Date();
    if (
      session.status === 'timelock_463' ||
      (session.timelockUntil && session.timelockUntil.getTime() > now.getTime())
    ) {
      throw new AppError(
        'SESSION_TIMELOCK_463',
        'Ré-appairage interdit : la session est sous timelock WhatsApp 463.'
      );
    }

    const proxyUrl = session.proxyUrlEnc
      ? decryptSecret(session.proxyUrlEnc, this.env.ENCRYPTION_KEY)
      : null;
    await this.waProvider.startSession({ sessionName: session.providerSessionName, proxyUrl });

    const rawToken = generateTokenHex(32);
    const tokenHash = sha256Hex(rawToken);
    const expiresAt = new Date(now.getTime() + PAIRING_TTL_SECONDS * 1000);

    const created = await this.db.transaction(async (trx) => {
      await trx
        .update(schema.pairingTokens)
        .set({ revokedAt: now })
        .where(
          and(
            eq(schema.pairingTokens.sessionId, sessionId),
            isNull(schema.pairingTokens.usedAt),
            isNull(schema.pairingTokens.revokedAt)
          )
        );

      const [tok] = await trx
        .insert(schema.pairingTokens)
        .values({
          sessionId,
          tokenHash,
          expiresAt,
          createdBy: adminUserId,
        })
        .returning();
      if (!tok) throw new AppError('INTERNAL_SERVER_ERROR', 'Impossible de créer le lien QR.');

      await trx
        .update(schema.waSessions)
        .set({ status: 'pairing' })
        .where(eq(schema.waSessions.id, sessionId));

      await trx.insert(schema.auditLogs).values({
        actorType: 'admin',
        actorId: adminUserId,
        action: 'PAIRING_LINK_CREATED',
        targetType: 'pairing_token',
        targetId: tok.id,
        requestId,
        meta: { sessionId, expiresAt: expiresAt.toISOString() },
      });
      return tok;
    });

    const dashboardBase = this.env.DASHBOARD_URL.replace(/\/$/, '');
    return {
      tokenId: created.id,
      sessionId,
      pairUrl: `${dashboardBase}/pair#t=${rawToken}`,
      expiresAt: expiresAt.toISOString(),
      ttlSeconds: PAIRING_TTL_SECONDS,
    };
  }

  async revokePairingLinks(
    sessionId: string,
    adminUserId: string,
    requestId: string
  ): Promise<RevokePairingLinksResponseData> {
    const existing = await this.db
      .select({ id: schema.waSessions.id })
      .from(schema.waSessions)
      .where(eq(schema.waSessions.id, sessionId))
      .limit(1);
    if (!existing[0]) throw new AppError('RESOURCE_NOT_FOUND', 'Session WhatsApp introuvable.');

    const now = new Date();
    const revokedRows = await this.db.transaction(async (trx) => {
      const updated = await trx
        .update(schema.pairingTokens)
        .set({ revokedAt: now })
        .where(
          and(
            eq(schema.pairingTokens.sessionId, sessionId),
            isNull(schema.pairingTokens.usedAt),
            isNull(schema.pairingTokens.revokedAt)
          )
        )
        .returning({ id: schema.pairingTokens.id });

      await trx.insert(schema.auditLogs).values({
        actorType: 'admin',
        actorId: adminUserId,
        action: 'PAIRING_LINKS_REVOKED',
        targetType: 'wa_session',
        targetId: sessionId,
        requestId,
        meta: { revokedCount: updated.length },
      });
      return updated;
    });

    for (const row of revokedRows) {
      await this.redis.del(`pair:lock:${row.id}`);
    }

    return { sessionId, revokedCount: revokedRows.length };
  }

  async claimPairingToken(
    rawToken: string
  ): Promise<{ readonly data: ClaimPairingResponseData; readonly rawCookie: string; readonly expiresAt: Date }> {
    const tokenHash = sha256Hex(rawToken);
    const rows = await this.db
      .select({
        token: schema.pairingTokens,
        session: schema.waSessions,
      })
      .from(schema.pairingTokens)
      .innerJoin(schema.waSessions, eq(schema.pairingTokens.sessionId, schema.waSessions.id))
      .where(eq(schema.pairingTokens.tokenHash, tokenHash))
      .limit(1);

    const record = rows[0];
    const now = new Date();
    if (
      !record ||
      record.token.usedAt !== null ||
      record.token.revokedAt !== null ||
      record.token.expiresAt.getTime() <= now.getTime()
    ) {
      throw new AppError('PAIRING_TOKEN_EXPIRED', 'Ce lien QR est expiré, déjà utilisé ou révoqué.');
    }

    if (record.session.status === 'timelock_463') {
      throw new AppError('SESSION_TIMELOCK_463', 'Session bloquée par timelock WhatsApp 463.');
    }

    const remainingSec = Math.max(1, Math.ceil((record.token.expiresAt.getTime() - now.getTime()) / 1000));
    const viewerId = generateTokenHex(16);
    const lockAcquired = await this.redis.set(
      `pair:lock:${record.token.id}`,
      viewerId,
      'EX',
      remainingSec,
      'NX'
    );

    if (lockAcquired !== 'OK') {
      throw new AppError(
        'PAIRING_ALREADY_CLAIMED',
        'Ce lien QR est déjà ouvert dans un autre navigateur.'
      );
    }

    if (!record.token.claimedAt) {
      await this.db
        .update(schema.pairingTokens)
        .set({ claimedAt: now })
        .where(and(eq(schema.pairingTokens.id, record.token.id), isNull(schema.pairingTokens.claimedAt)));
    }

    const rawCookie = generateTokenHex(32);
    const sessHash = sha256Hex(rawCookie);
    await this.redis.set(
      `pair:sess:${sessHash}`,
      JSON.stringify({
        tokenId: record.token.id,
        sessionId: record.session.id,
        viewerId,
        expiresAt: record.token.expiresAt.toISOString(),
      }),
      'EX',
      remainingSec
    );

    return {
      data: {
        sessionId: record.session.id,
        label: record.session.label,
        status: record.session.status as WaSessionStatus,
        expiresAt: record.token.expiresAt.toISOString(),
      },
      rawCookie,
      expiresAt: record.token.expiresAt,
    };
  }

  async completePairingOnOpen(
    sessionId: string,
    phoneE164: string | null,
    requestId: string
  ): Promise<void> {
    const now = new Date();
    const updatedTokens = await this.db.transaction(async (trx) => {
      const tokRows = await trx
        .update(schema.pairingTokens)
        .set({ usedAt: now })
        .where(
          and(
            eq(schema.pairingTokens.sessionId, sessionId),
            isNull(schema.pairingTokens.usedAt),
            isNull(schema.pairingTokens.revokedAt)
          )
        )
        .returning({ id: schema.pairingTokens.id });

      await trx
        .update(schema.waSessions)
        .set({
          status: 'active',
          ...(phoneE164 ? { phoneE164 } : {}),
          warmupStartedAt: sql`COALESCE(${schema.waSessions.warmupStartedAt}, NOW())`,
          timelockUntil: null,
        })
        .where(eq(schema.waSessions.id, sessionId));

      await trx.insert(schema.auditLogs).values({
        actorType: 'system',
        actorId: 'pairing_stream',
        action: 'SESSION_PAIRED_ACTIVE',
        targetType: 'wa_session',
        targetId: sessionId,
        requestId,
        meta: { phoneE164, tokensCompleted: tokRows.length },
      });

      return tokRows;
    });

    for (const tok of updatedTokens) {
      await this.redis.del(`pair:lock:${tok.id}`);
    }

    await publishLiveEvent(this.redis, {
      type: 'session.status',
      sessionId,
      payload: { status: 'active', phoneE164 },
      timestamp: now.toISOString(),
    });
  }
}
