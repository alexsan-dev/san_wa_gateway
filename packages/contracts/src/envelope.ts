import { ErrorCodeSchema } from './errors.js';
import { z } from './zod.js';

export const PaginationSchema = z
  .object({
    current_page: z.number().int().min(1),
    per_page: z.number().int().min(1).max(200),
    total: z.number().int().min(0),
    last_page: z.number().int().min(1),
    has_more: z.boolean(),
  })
  .openapi('Pagination');

export type PaginationMeta = z.infer<typeof PaginationSchema>;

export const MetaSchema = z
  .object({
    timestamp: z.string().datetime(),
    version: z.string().default('v1').optional(),
    request_id: z.string().min(1),
    pagination: PaginationSchema.optional(),
  })
  .openapi('ResponseMeta');

export type ResponseMeta = z.infer<typeof MetaSchema>;

export const ErrorBodySchema = z
  .object({
    code: ErrorCodeSchema,
    message: z.string().min(1),
    details: z.record(z.array(z.string())).optional(),
  })
  .openapi('ErrorBody');

export type ErrorBody = z.infer<typeof ErrorBodySchema>;

export const ErrorEnvelopeSchema = z
  .object({
    success: z.literal(false),
    data: z.null().optional(),
    error: ErrorBodySchema,
    meta: MetaSchema,
  })
  .openapi('ErrorEnvelope');

export type ErrorEnvelope = z.infer<typeof ErrorEnvelopeSchema>;

export function createSuccessEnvelopeSchema<T extends z.ZodTypeAny>(dataSchema: T, refName?: string) {
  const schema = z.object({
    success: z.literal(true),
    data: dataSchema,
    error: z.null().optional(),
    meta: MetaSchema,
  });
  return refName ? schema.openapi(refName) : schema;
}

export function createPaginatedEnvelopeSchema<T extends z.ZodTypeAny>(itemSchema: T, refName?: string) {
  const schema = z.object({
    success: z.literal(true),
    data: z.array(itemSchema),
    error: z.null().optional(),
    meta: MetaSchema.extend({
      pagination: PaginationSchema,
    }),
  });
  return refName ? schema.openapi(refName) : schema;
}
