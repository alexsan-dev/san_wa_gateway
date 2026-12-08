import { z } from '../zod.js';

export const WahaInboundWebhookSchema = z
  .object({
    event: z.string().min(1),
    session: z.string().min(1),
    engine: z.string().nullable().optional(),
    payload: z.record(z.unknown()),
    me: z
      .object({
        id: z.string().nullable().optional(),
        pushName: z.string().nullable().optional(),
      })
      .nullable()
      .optional(),
  })
  .openapi('WahaInboundWebhook');

export const WahaInboundAckSchema = z
  .object({
    received: z.literal(true),
    deduplicated: z.boolean(),
  })
  .openapi('WahaInboundAck');

export const OutboxEventStatusSchema = z
  .enum(['pending', 'dispatched', 'delivered', 'dlq'])
  .openapi('OutboxEventStatus');

export const OutboxDlqItemDtoSchema = z
  .object({
    id: z.string().uuid(),
    appId: z.string().uuid().nullable(),
    kind: z.enum(['outbound_job', 'webhook']),
    eventType: z.string(),
    payload: z.record(z.unknown()),
    status: OutboxEventStatusSchema,
    attempts: z.number().int(),
    nextRetryAt: z.string().datetime(),
    lastError: z.string().nullable(),
    createdAt: z.string().datetime(),
  })
  .openapi('OutboxDlqItemDto');

export const ReplayDlqResponseDataSchema = z
  .object({
    id: z.string().uuid(),
    status: z.literal('pending'),
    requeuedAt: z.string().datetime(),
  })
  .openapi('ReplayDlqResponseData');

export type OutboxEventStatus = z.infer<typeof OutboxEventStatusSchema>;
export type WahaInboundWebhook = z.infer<typeof WahaInboundWebhookSchema>;
export type OutboxDlqItemDto = z.infer<typeof OutboxDlqItemDtoSchema>;
export type ReplayDlqResponseData = z.infer<typeof ReplayDlqResponseDataSchema>;
