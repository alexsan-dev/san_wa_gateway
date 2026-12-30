import type { FastifyInstance } from 'fastify';
import type { Redis } from 'ioredis';
import { FsmOrchestratorService } from '../../../application/flows/fsm-orchestrator.service.js';
import { InboundService } from '../../../application/inbound/inbound.service.js';
import { PairingService } from '../../../application/pairing/pairing.service.js';
import type { WhatsAppProviderPort } from '../../../domain/ports/whatsapp-provider.port.js';
import type { AppEnv } from '../../../infrastructure/config/env.js';
import type { DbClient } from '../../../infrastructure/db/client.js';
import type { QueueManager } from '../../../infrastructure/queue/queues.js';
import { sendSuccess } from '../plugins/envelope.js';

export function registerInternalWahaRoutes(
  app: FastifyInstance,
  deps: {
    db: DbClient;
    redis: Redis;
    env: AppEnv;
    waProvider: WhatsAppProviderPort;
    queueManager: QueueManager;
  }
): void {
  const pairingService = new PairingService(deps.db, deps.redis, deps.env, deps.waProvider);
  const fsmOrchestrator = new FsmOrchestratorService(
    deps.db,
    deps.redis,
    deps.queueManager,
    deps.env.ENCRYPTION_KEY,
    deps.env.SSRF_ALLOW_PRIVATE_HTTP
  );
  const inboundService = new InboundService(
    deps.db,
    deps.redis,
    deps.waProvider,
    deps.queueManager,
    pairingService,
    fsmOrchestrator
  );

  app.post('/internal/webhooks/waha', async (req, reply) => {
    const rawBody = req.rawBody ?? JSON.stringify(req.body ?? {});
    const peerIp = req.socket.remoteAddress ?? req.ip;
    const result = await inboundService.handleWahaWebhook({
      headers: req.headers,
      rawBody,
      sourceIp: peerIp,
      requestId: req.sanRequestId,
    });
    return sendSuccess(reply, req.sanRequestId, result, 200);
  });
}
