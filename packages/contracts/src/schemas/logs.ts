import { z } from '../zod.js';
import { MessageDirectionSchema } from './messages.js';

export const PaginationQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    perPage: z.coerce.number().int().min(1).max(100).default(20),
    sessionId: z.string().uuid().optional(),
    appId: z.string().uuid().optional(),
    direction: MessageDirectionSchema.optional(),
    status: z.string().min(1).max(64).optional(),
  })
  .openapi('PaginationQuery');

export const AuditLogDtoSchema = z
  .object({
    id: z.string().uuid(),
    actorType: z.string(),
    actorId: z.string(),
    action: z.string(),
    targetType: z.string(),
    targetId: z.string(),
    requestId: z.string(),
    meta: z.record(z.unknown()),
    createdAt: z.string().datetime(),
  })
  .openapi('AuditLogDto');

export const SessionMetricRowSchema = z
  .object({
    sessionId: z.string().uuid(),
    label: z.string(),
    status: z.string(),
    outbound24h: z.number().int(),
    inbound24h: z.number().int(),
    failed24h: z.number().int(),
  })
  .openapi('SessionMetricRow');

export const MetricsSummaryDtoSchema = z
  .object({
    window: z.literal('24h'),
    messagesOutbound24h: z.number().int(),
    messagesInbound24h: z.number().int(),
    messagesFailed24h: z.number().int(),
    dlqCount: z.number().int(),
    activeSessionsCount: z.number().int(),
    timelockedSessionsCount: z.number().int(),
    perSession: z.array(SessionMetricRowSchema),
  })
  .openapi('MetricsSummaryDto');

export const LiveEventDtoSchema = z
  .object({
    type: z.enum(['message.status', 'message.inbound', 'session.status', 'webhook.dlq', 'flow.transition']),
    sessionId: z.string().uuid().optional(),
    appId: z.string().uuid().optional(),
    payload: z.record(z.unknown()),
    timestamp: z.string().datetime(),
  })
  .openapi('LiveEventDto');

export const HealthResponseSchema = z
  .object({
    status: z.literal('ok'),
    driver: z.enum(['waha_gows', 'baileys', 'meta_cloud']),
    db: z.literal('up'),
    redis: z.literal('up'),
  })
  .openapi('HealthResponse');

export type PaginationQuery = z.infer<typeof PaginationQuerySchema>;
export type AuditLogDto = z.infer<typeof AuditLogDtoSchema>;
export type MetricsSummaryDto = z.infer<typeof MetricsSummaryDtoSchema>;
export type LiveEventDto = z.infer<typeof LiveEventDtoSchema>;
export type HealthResponse = z.infer<typeof HealthResponseSchema>;
