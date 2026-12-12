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
  description: 'Canonical error response',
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
        description: 'Message accepted into anti-ban outbound queue (202 Accepted)',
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
        description: 'Detailed message delivery status',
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
        description: 'List flows and keyword triggers',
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
        description: 'Flow created (v1)',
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
        description: 'Flow details and versions',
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
        description: 'New flow version published',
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
        description: 'Flow activation status updated',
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
        description: 'Inbound WAHA webhook ingested',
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
        description: 'Dead Letter Queue webhook events',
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
        description: 'DLQ event requeued for delivery',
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
        description: 'Paginated message history',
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
        description: 'Administrative audit log',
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
        description: '24h aggregated metrics summary',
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
      200: { description: 'Real-time live events SSE stream' },
      401: errResp,
    },
  });
}
