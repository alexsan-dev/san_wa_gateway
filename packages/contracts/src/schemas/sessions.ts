import { z } from '../zod.js';
import { ProxyUrlSchema } from './url.js';

export const WaDriverSchema = z.enum(['waha_gows', 'baileys', 'meta_cloud']).openapi('WaDriver');

export const WaSessionStatusSchema = z
  .enum(['disconnected', 'pairing', 'active', 'timelock_463', 'paused'])
  .openapi('WaSessionStatus');

export const WaSessionDtoSchema = z
  .object({
    id: z.string().uuid(),
    label: z.string().min(2).max(120),
    providerSessionName: z.string().min(2).max(64),
    phoneE164: z.string().nullable(),
    driver: WaDriverSchema,
    status: WaSessionStatusSchema,
    warmupStartedAt: z.string().datetime().nullable(),
    timelockUntil: z.string().datetime().nullable(),
    hasProxy: z.boolean(),
    createdAt: z.string().datetime(),
  })
  .openapi('WaSessionDto');

export const CreateSessionRequestSchema = z
  .object({
    label: z.string().trim().min(2).max(120),
    providerSessionName: z
      .string()
      .trim()
      .regex(/^[a-z0-9][a-z0-9_-]{1,62}$/)
      .optional(),
    driver: WaDriverSchema.default('waha_gows').optional(),
    proxyUrl: ProxyUrlSchema.nullable().optional(),
  })
  .openapi('CreateSessionRequest');

export const UpdateSessionRequestSchema = z
  .object({
    label: z.string().trim().min(2).max(120).optional(),
    status: z.enum(['disconnected', 'active', 'paused']).optional(),
    proxyUrl: ProxyUrlSchema.nullable().optional(),
  })
  .openapi('UpdateSessionRequest');

export type WaDriver = z.infer<typeof WaDriverSchema>;
export type WaSessionStatus = z.infer<typeof WaSessionStatusSchema>;
export type WaSessionDto = z.infer<typeof WaSessionDtoSchema>;
export type CreateSessionRequest = z.infer<typeof CreateSessionRequestSchema>;
export type UpdateSessionRequest = z.infer<typeof UpdateSessionRequestSchema>;
