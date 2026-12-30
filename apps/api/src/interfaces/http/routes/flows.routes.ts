import {
  CreateFlowRequestSchema,
  CreateFlowVersionRequestSchema,
  PaginationQuerySchema,
  ToggleFlowRequestSchema,
} from '@san/contracts';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { FlowsService } from '../../../application/flows/flows.service.js';
import type { AppEnv } from '../../../infrastructure/config/env.js';
import type { DbClient } from '../../../infrastructure/db/client.js';
import { buildRequireAdmin } from '../plugins/auth.js';
import { buildPaginationMeta, parseWithSchema, sendPaginated, sendSuccess } from '../plugins/envelope.js';

const flowIdParam = z.object({ id: z.string().uuid() });

export function registerFlowsRoutes(
  app: FastifyInstance,
  deps: { db: DbClient; env?: Pick<AppEnv, 'SSRF_ALLOW_PRIVATE_HTTP'> }
): void {
  const service = new FlowsService(deps.db, deps.env?.SSRF_ALLOW_PRIVATE_HTTP ?? false);
  const requireAdmin = buildRequireAdmin(deps.db);

  app.get('/api/v1/flows', { preHandler: requireAdmin }, async (req, reply) => {
    const query = parseWithSchema(PaginationQuerySchema, req.query);
    const { items, total } = await service.listFlows(query.page, query.perPage, query.appId);
    return sendPaginated(
      reply,
      req.sanRequestId,
      items,
      buildPaginationMeta(query.page, query.perPage, total),
      200
    );
  });

  app.post('/api/v1/flows', { preHandler: requireAdmin }, async (req, reply) => {
    const body = parseWithSchema(CreateFlowRequestSchema, req.body);
    const created = await service.createFlow(body, req.adminUser!.adminUserId, req.sanRequestId);
    return sendSuccess(reply, req.sanRequestId, created, 201);
  });

  app.get('/api/v1/flows/:id', { preHandler: requireAdmin }, async (req, reply) => {
    const { id } = parseWithSchema(flowIdParam, req.params);
    const dto = await service.getFlowById(id);
    return sendSuccess(reply, req.sanRequestId, dto, 200);
  });

  app.post('/api/v1/flows/:id/versions', { preHandler: requireAdmin }, async (req, reply) => {
    const { id } = parseWithSchema(flowIdParam, req.params);
    const body = parseWithSchema(CreateFlowVersionRequestSchema, req.body);
    const version = await service.createVersion(id, body, req.adminUser!.adminUserId, req.sanRequestId);
    return sendSuccess(reply, req.sanRequestId, version, 201);
  });

  app.patch('/api/v1/flows/:id/toggle', { preHandler: requireAdmin }, async (req, reply) => {
    const { id } = parseWithSchema(flowIdParam, req.params);
    const body = parseWithSchema(ToggleFlowRequestSchema, req.body);
    const updated = await service.toggleFlow(id, body, req.adminUser!.adminUserId, req.sanRequestId);
    return sendSuccess(reply, req.sanRequestId, updated, 200);
  });
}
