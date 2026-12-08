import { OpenAPIRegistry } from '@asteasolutions/zod-to-openapi';
import {
  createPaginatedEnvelopeSchema,
  createSuccessEnvelopeSchema,
  ErrorEnvelopeSchema,
} from '../envelope.js';
import {
  CreateFlowRequestSchema,
  CreateFlowVersionRequestSchema,
  FlowDtoSchema,
  FlowVersionDtoSchema,
  ToggleFlowRequestSchema,
} from '../schemas/flows.js';
import { AuditLogDtoSchema, MetricsSummaryDtoSchema, PaginationQuerySchema } from '../schemas/logs.js';
import {
  MessageDtoSchema,
  SendMessageAcceptedDataSchema,
  SendMessageRequestSchema,
} from '../schemas/messages.js';
import {
  OutboxDlqItemDtoSchema,
  ReplayDlqResponseDataSchema,
  WahaInboundAckSchema,
  WahaInboundWebhookSchema,
} from '../schemas/webhooks.js';
import { z } from '../zod.js';

const idParams = z.object({ id: z.string().uuid() });
const errResp = {
  description: 'Erreur normalisée',
  content: { 'application/json': { schema: ErrorEnvelopeSchema } },
};

export function registerRuntimePaths(registry: OpenAPIRegistry): void {
  const adminSec = [{ adminCookie: [] }];
  const apiKeySec = [{ apiKeyBearer: [] }];

  registry.registerPath({
    method: 'post',
    path: '/api/v1/messages',
    tags: ['Messaging'],
    security: apiKeySec,
    request: {
      headers: z.object({ 'idempotency-key': z.string().uuid() }),
      body: { content: { 'application/json': { schema: SendMessageRequestSchema } } },
    },
    responses: {
      202: {
        description: 'Message accepté en file anti-ban (202 Accepted)',
        content: { 'application/json': { schema: createSuccessEnvelopeSchema(SendMessageAcceptedDataSchema) } },
      },
      409: errResp,
      422: errResp,
      429: errResp,
      503: errResp,
    },
  });

  registry.registerPath({
    method: 'get',
    path: '/api/v1/messages/{id}',
    tags: ['Messaging'],
    security: apiKeySec,
    request: { params: idParams },
    responses: {
      200: {
        description: 'Statut détaillé du message',
        content: { 'application/json': { schema: createSuccessEnvelopeSchema(MessageDtoSchema) } },
      },
      404: errResp,
    },
  });

  registry.registerPath({
    method: 'get',
    path: '/api/v1/flows',
    tags: ['Flows'],
    security: adminSec,
    request: { query: PaginationQuerySchema },
    responses: {
      200: {
        description: 'Liste des flows et triggers',
        content: { 'application/json': { schema: createPaginatedEnvelopeSchema(FlowDtoSchema) } },
      },
    },
  });

  registry.registerPath({
    method: 'post',
    path: '/api/v1/flows',
    tags: ['Flows'],
    security: adminSec,
    request: { body: { content: { 'application/json': { schema: CreateFlowRequestSchema } } } },
    responses: {
      201: {
        description: 'Flow créé (v1)',
        content: { 'application/json': { schema: createSuccessEnvelopeSchema(FlowDtoSchema) } },
      },
    },
  });

  registry.registerPath({
    method: 'get',
    path: '/api/v1/flows/{id}',
    tags: ['Flows'],
    security: adminSec,
    request: { params: idParams },
    responses: {
      200: {
        description: 'Détail flow + versions',
        content: { 'application/json': { schema: createSuccessEnvelopeSchema(FlowDtoSchema) } },
      },
    },
  });

  registry.registerPath({
    method: 'post',
    path: '/api/v1/flows/{id}/versions',
    tags: ['Flows'],
    security: adminSec,
    request: { params: idParams, body: { content: { 'application/json': { schema: CreateFlowVersionRequestSchema } } } },
    responses: {
      201: {
        description: 'Nouvelle version publiée',
        content: { 'application/json': { schema: createSuccessEnvelopeSchema(FlowVersionDtoSchema) } },
      },
    },
  });

  registry.registerPath({
    method: 'patch',
    path: '/api/v1/flows/{id}/toggle',
    tags: ['Flows'],
    security: adminSec,
    request: { params: idParams, body: { content: { 'application/json': { schema: ToggleFlowRequestSchema } } } },
    responses: {
      200: {
        description: 'Statut activation mis à jour',
        content: { 'application/json': { schema: createSuccessEnvelopeSchema(FlowDtoSchema) } },
      },
    },
  });

  registry.registerPath({
    method: 'post',
    path: '/internal/webhooks/waha',
    tags: ['Webhooks'],
    request: { body: { content: { 'application/json': { schema: WahaInboundWebhookSchema } } } },
    responses: {
      200: {
        description: 'Webhook WAHA ingéré',
        content: { 'application/json': { schema: createSuccessEnvelopeSchema(WahaInboundAckSchema) } },
      },
      401: errResp,
    },
  });

  registry.registerPath({
    method: 'get',
    path: '/api/v1/webhooks/dlq',
    tags: ['Webhooks'],
    security: adminSec,
    request: { query: PaginationQuerySchema },
    responses: {
      200: {
        description: 'Événements en Dead Letter Queue',
        content: { 'application/json': { schema: createPaginatedEnvelopeSchema(OutboxDlqItemDtoSchema) } },
      },
    },
  });

  registry.registerPath({
    method: 'post',
    path: '/api/v1/webhooks/dlq/{id}/replay',
    tags: ['Webhooks'],
    security: adminSec,
    request: { params: idParams },
    responses: {
      200: {
        description: 'Événement DLQ remis en file',
        content: { 'application/json': { schema: createSuccessEnvelopeSchema(ReplayDlqResponseDataSchema) } },
      },
    },
  });

  registry.registerPath({
    method: 'get',
    path: '/api/v1/logs/messages',
    tags: ['Observability'],
    security: adminSec,
    request: { query: PaginationQuerySchema },
    responses: {
      200: {
        description: 'Historique paginé des messages',
        content: { 'application/json': { schema: createPaginatedEnvelopeSchema(MessageDtoSchema) } },
      },
    },
  });

  registry.registerPath({
    method: 'get',
    path: '/api/v1/logs/audit',
    tags: ['Observability'],
    security: adminSec,
    request: { query: PaginationQuerySchema },
    responses: {
      200: {
        description: 'Journal d’audit administratif',
        content: { 'application/json': { schema: createPaginatedEnvelopeSchema(AuditLogDtoSchema) } },
      },
    },
  });

  registry.registerPath({
    method: 'get',
    path: '/api/v1/metrics/summary',
    tags: ['Observability'],
    security: adminSec,
    responses: {
      200: {
        description: 'Métriques agrégées 24h',
        content: { 'application/json': { schema: createSuccessEnvelopeSchema(MetricsSummaryDtoSchema) } },
      },
    },
  });

  registry.registerPath({
    method: 'get',
    path: '/api/v1/events/stream',
    tags: ['Observability'],
    security: adminSec,
    responses: {
      200: { description: 'Flux SSE événements temps réel' },
      401: errResp,
    },
  });
}
