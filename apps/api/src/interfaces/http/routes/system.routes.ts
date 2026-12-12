import type { FastifyInstance } from 'fastify';
import { SystemInfoService } from '../../../application/system/system-info.service.js';
import type { AppEnv } from '../../../infrastructure/config/env.js';
import type { DbClient } from '../../../infrastructure/db/client.js';
import { buildRequireAdmin } from '../plugins/auth.js';
import { sendSuccess } from '../plugins/envelope.js';

export function registerSystemRoutes(
  app: FastifyInstance,
  deps: { db: DbClient; env: Pick<AppEnv, 'WA_DRIVER'> }
): void {
  const requireAdmin = buildRequireAdmin(deps.db);
  const service = new SystemInfoService(deps.db, deps.env.WA_DRIVER);

  app.get('/api/v1/system/info', { preHandler: requireAdmin }, async (req, reply) => {
    const data = await service.getSystemInfo(req.adminUser!.adminUserId);
    return sendSuccess(reply, req.sanRequestId, data, 200);
  });
}
