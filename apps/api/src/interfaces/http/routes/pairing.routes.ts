import { ClaimPairingRequestSchema, type PairingStreamEvent, type WaSessionStatus } from '@san/contracts';
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import type { Redis } from 'ioredis';
import { z } from 'zod';
import { PairingService } from '../../../application/pairing/pairing.service.js';
import type { WhatsAppProviderPort } from '../../../domain/ports/whatsapp-provider.port.js';
import type { AppEnv } from '../../../infrastructure/config/env.js';
import { sha256Hex } from '../../../infrastructure/crypto/secrets.js';
import { schema, type DbClient } from '../../../infrastructure/db/client.js';
import { buildRequireAdmin, buildRequirePairingSession, PAIRING_SESSION_COOKIE } from '../plugins/auth.js';
import { buildSseCorsHeaders } from '../plugins/cors-sse.js';
import { parseWithSchema, sendSuccess } from '../plugins/envelope.js';

const sessionIdParam = z.object({ id: z.string().uuid() });
const MAX_CONCURRENT_PAIRING_STREAMS = 50;
let activePairingStreams = 0;

function writeSse(rawReply: NodeJS.WritableStream, event: PairingStreamEvent): void {
  rawReply.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
}

export function registerPairingRoutes(
  app: FastifyInstance,
  deps: { db: DbClient; redis: Redis; env: AppEnv; waProvider: WhatsAppProviderPort }
): void {
  const service = new PairingService(deps.db, deps.redis, deps.env, deps.waProvider);
  const requireAdmin = buildRequireAdmin(deps.db);
  const requirePairingSession = buildRequirePairingSession(deps.redis);

  app.post('/api/v1/sessions/:id/pairing-links', { preHandler: requireAdmin }, async (req, reply) => {
    const { id } = parseWithSchema(sessionIdParam, req.params);
    const data = await service.createPairingLink(id, req.adminUser!.adminUserId, req.sanRequestId);
    return sendSuccess(reply, req.sanRequestId, data, 201);
  });

  app.delete('/api/v1/sessions/:id/pairing-links', { preHandler: requireAdmin }, async (req, reply) => {
    const { id } = parseWithSchema(sessionIdParam, req.params);
    const data = await service.revokePairingLinks(id, req.adminUser!.adminUserId, req.sanRequestId);
    return sendSuccess(reply, req.sanRequestId, data, 200);
  });

  app.post(
    '/api/v1/pairing/claim',
    {
      config: {
        rateLimit: {
          max: deps.env.NODE_ENV === 'test' ? 100 : 15,
          timeWindow: '1 minute',
        },
      },
    },
    async (req, reply) => {
    const body = parseWithSchema(ClaimPairingRequestSchema, req.body);
    const result = await service.claimPairingToken(body.token);

    reply.header('Referrer-Policy', 'no-referrer');
    reply.header('Cache-Control', 'no-store, no-cache, must-revalidate');
    reply.setCookie(PAIRING_SESSION_COOKIE, result.rawCookie, {
      httpOnly: true,
      sameSite: 'strict',
      path: '/api/v1/pairing',
      secure: deps.env.NODE_ENV === 'production',
      expires: result.expiresAt,
    });

    return sendSuccess(reply, req.sanRequestId, result.data, 200);
  });

  app.get('/api/v1/pairing/stream', { preHandler: requirePairingSession }, async (req, reply) => {
    if (activePairingStreams >= MAX_CONCURRENT_PAIRING_STREAMS) {
      return reply.code(429).send({
        success: false,
        data: null,
        error: {
          code: 'RATE_LIMIT_EXCEEDED',
          message: 'Too many concurrent QR pairing streams.',
        },
        meta: { timestamp: new Date().toISOString(), request_id: req.sanRequestId },
      });
    }
    activePairingStreams++;
    const pairing = req.pairingSession!;
    const once = (req.query as { once?: string } | undefined)?.once === '1';

    reply.hijack();
    reply.raw.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store, no-cache, must-revalidate',
      'Referrer-Policy': 'no-referrer',
      'X-Accel-Buffering': 'no',
      Connection: 'keep-alive',
      ...buildSseCorsHeaders(req.headers.origin, deps.env.DASHBOARD_URL, deps.env.NODE_ENV),
    });

    const controller = new AbortController();
    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      activePairingStreams = Math.max(0, activePairingStreams - 1);
      controller.abort();
    };
    req.raw.on('close', release);

    try {
      const sessionRows = await deps.db
        .select()
        .from(schema.waSessions)
        .where(eq(schema.waSessions.id, pairing.sessionId))
        .limit(1);
      const session = sessionRows[0];

      if (!session) {
        writeSse(reply.raw, { type: 'error', code: 'RESOURCE_NOT_FOUND', message: 'Session not found.' });
        return;
      }

      writeSse(reply.raw, {
        type: 'status',
        status: session.status as WaSessionStatus,
        expiresAt: pairing.expiresAt,
      });

      let lastQr = '';
      const tryEmitQrAndCheckOpen = async (): Promise<boolean> => {
        const tokenRows = await deps.db
          .select()
          .from(schema.pairingTokens)
          .where(eq(schema.pairingTokens.id, pairing.tokenId))
          .limit(1);
        const tok = tokenRows[0];
        if (!tok || tok.revokedAt || tok.expiresAt.getTime() <= Date.now()) {
          writeSse(reply.raw, { type: 'expired', reason: 'QR pairing link expired or revoked.' });
          return true;
        }

        const snap = await deps.waProvider.getSessionStatus(session.providerSessionName).catch(() => null);
        if (snap?.status === 'timelock_463') {
          writeSse(reply.raw, {
            type: 'error',
            code: 'SESSION_TIMELOCK_463',
            message: 'WhatsApp 463 timelock detected.',
          });
          return true;
        }

        if (snap?.status === 'active') {
          await service.completePairingOnOpen(session.id, snap.phoneE164, req.sanRequestId);
          const rawCookie = req.cookies?.[PAIRING_SESSION_COOKIE];
          if (rawCookie) await deps.redis.del(`pair:sess:${sha256Hex(rawCookie)}`);
          writeSse(reply.raw, {
            type: 'open',
            phoneE164: snap.phoneE164,
            connectedAt: new Date().toISOString(),
          });
          return true;
        }

        const qr = await deps.waProvider.getQrCode(session.providerSessionName).catch(() => null);
        if (qr && qr.qrRaw !== lastQr) {
          lastQr = qr.qrRaw;
          writeSse(reply.raw, { type: 'qr', qrRaw: qr.qrRaw, expiresAt: pairing.expiresAt });
        }
        return false;
      };

      const doneNow = await tryEmitQrAndCheckOpen();
      if (once || doneNow || controller.signal.aborted) {
        return;
      }

      const pollIntervalMs = deps.env.NODE_ENV === 'test' ? 50 : 1000;
      while (!controller.signal.aborted) {
        await new Promise<void>((resolve) => {
          const t = setTimeout(resolve, pollIntervalMs);
          controller.signal.addEventListener('abort', () => {
            clearTimeout(t);
            resolve();
          }, { once: true });
        });
        if (controller.signal.aborted) break;
        const done = await tryEmitQrAndCheckOpen();
        if (done) break;
      }
    } finally {
      release();
      reply.raw.end();
    }
  });
}
