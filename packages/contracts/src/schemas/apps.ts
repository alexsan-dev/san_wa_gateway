import { z } from '../zod.js';
import { ExternalHttpUrlSchema } from './url.js';

export const AppStatusSchema = z.enum(['active', 'suspended']).openapi('AppStatus');

export const ApiKeyScopeSchema = z
  .enum(['messages:write', 'messages:read', 'sessions:read'])
  .openapi('ApiKeyScope');

export const AppDtoSchema = z
  .object({
    id: z.string().uuid(),
    name: z.string().min(2).max(120),
    status: AppStatusSchema,
    webhookUrl: ExternalHttpUrlSchema.nullable(),
    hasWebhookSecret: z.boolean(),
    createdAt: z.string().datetime(),
  })
  .openapi('AppDto');

export const CreateAppRequestSchema = z
  .object({
    name: z.string().trim().min(2).max(120),
    webhookUrl: ExternalHttpUrlSchema.nullable().optional(),
    webhookSecret: z.string().min(16).max(256).optional(),
  })
  .openapi('CreateAppRequest');

export const UpdateAppRequestSchema = z
  .object({
    name: z.string().trim().min(2).max(120).optional(),
    status: AppStatusSchema.optional(),
    webhookUrl: ExternalHttpUrlSchema.nullable().optional(),
    webhookSecret: z.string().min(16).max(256).optional(),
  })
  .openapi('UpdateAppRequest');

export const ApiKeyDtoSchema = z
  .object({
    id: z.string().uuid(),
    appId: z.string().uuid(),
    keyPrefix: z.string().min(4),
    scopes: z.array(ApiKeyScopeSchema),
    revokedAt: z.string().datetime().nullable(),
    lastUsedAt: z.string().datetime().nullable(),
    createdAt: z.string().datetime(),
  })
  .openapi('ApiKeyDto');

export const CreateApiKeyRequestSchema = z
  .object({
    scopes: z.array(ApiKeyScopeSchema).min(1).default(['messages:write', 'messages:read']),
  })
  .openapi('CreateApiKeyRequest');

export const CreateApiKeyResponseDataSchema = z
  .object({
    apiKey: ApiKeyDtoSchema,
    plainKey: z.string().min(24),
  })
  .openapi('CreateApiKeyResponseData');

export const RevokeApiKeyResponseDataSchema = z
  .object({
    id: z.string().uuid(),
    revokedAt: z.string().datetime(),
  })
  .openapi('RevokeApiKeyResponseData');

export const UpsertQuotaRequestSchema = z
  .object({
    dailyLimit: z.number().int().min(0).max(100_000),
    monthlyLimit: z.number().int().min(0).max(3_000_000),
    perMinuteLimit: z.number().int().min(1).max(120),
  })
  .openapi('UpsertQuotaRequest');

export const QuotaDtoSchema = z
  .object({
    id: z.string().uuid(),
    appId: z.string().uuid(),
    sessionId: z.string().uuid(),
    dailyLimit: z.number().int(),
    monthlyLimit: z.number().int(),
    perMinuteLimit: z.number().int(),
    dailyUsed: z.number().int(),
    monthlyUsed: z.number().int(),
    dayBucket: z.string(),
    monthBucket: z.string(),
  })
  .openapi('QuotaDto');

export type AppStatus = z.infer<typeof AppStatusSchema>;
export type ApiKeyScope = z.infer<typeof ApiKeyScopeSchema>;
export type AppDto = z.infer<typeof AppDtoSchema>;
export type CreateAppRequest = z.infer<typeof CreateAppRequestSchema>;
export type UpdateAppRequest = z.infer<typeof UpdateAppRequestSchema>;
export type ApiKeyDto = z.infer<typeof ApiKeyDtoSchema>;
export type CreateApiKeyRequest = z.infer<typeof CreateApiKeyRequestSchema>;
export type CreateApiKeyResponseData = z.infer<typeof CreateApiKeyResponseDataSchema>;
export type RevokeApiKeyResponseData = z.infer<typeof RevokeApiKeyResponseDataSchema>;
export type UpsertQuotaRequest = z.infer<typeof UpsertQuotaRequestSchema>;
export type QuotaDto = z.infer<typeof QuotaDtoSchema>;
