import { z } from '../zod.js';
import { WaSessionStatusSchema } from './sessions.js';

export const CreatePairingLinkResponseDataSchema = z
  .object({
    tokenId: z.string().uuid(),
    sessionId: z.string().uuid(),
    pairUrl: z.string().min(10),
    expiresAt: z.string().datetime(),
    ttlSeconds: z.number().int().positive(),
  })
  .openapi('CreatePairingLinkResponseData');

export const ClaimPairingRequestSchema = z
  .object({
    token: z.string().min(32).max(256),
  })
  .openapi('ClaimPairingRequest');

export const ClaimPairingResponseDataSchema = z
  .object({
    sessionId: z.string().uuid(),
    label: z.string().min(1),
    status: WaSessionStatusSchema,
    expiresAt: z.string().datetime(),
  })
  .openapi('ClaimPairingResponseData');

export const PairingStreamEventSchema = z
  .discriminatedUnion('type', [
    z.object({
      type: z.literal('qr'),
      qrRaw: z.string().min(1),
      expiresAt: z.string().datetime(),
    }),
    z.object({
      type: z.literal('status'),
      status: WaSessionStatusSchema,
      expiresAt: z.string().datetime(),
    }),
    z.object({
      type: z.literal('open'),
      phoneE164: z.string().nullable(),
      connectedAt: z.string().datetime(),
    }),
    z.object({
      type: z.literal('expired'),
      reason: z.string(),
    }),
    z.object({
      type: z.literal('error'),
      code: z.string(),
      message: z.string(),
    }),
  ])
  .openapi('PairingStreamEvent');

export const RevokePairingLinksResponseDataSchema = z
  .object({
    sessionId: z.string().uuid(),
    revokedCount: z.number().int().min(0),
  })
  .openapi('RevokePairingLinksResponseData');

export type CreatePairingLinkResponseData = z.infer<typeof CreatePairingLinkResponseDataSchema>;
export type ClaimPairingRequest = z.infer<typeof ClaimPairingRequestSchema>;
export type ClaimPairingResponseData = z.infer<typeof ClaimPairingResponseDataSchema>;
export type PairingStreamEvent = z.infer<typeof PairingStreamEventSchema>;
export type RevokePairingLinksResponseData = z.infer<typeof RevokePairingLinksResponseDataSchema>;
