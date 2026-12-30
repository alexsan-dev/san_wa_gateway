import { z } from '../zod.js';
import { ExternalHttpUrlSchema } from './url.js';

export const MessageDirectionSchema = z.enum(['inbound', 'outbound']).openapi('MessageDirection');

export const MessageTypeSchema = z
  .enum(['text', 'media', 'poll', 'menu', 'interactive'])
  .openapi('MessageType');

const recipientSchema = z.string().regex(/^(\+?[1-9]\d{6,14}|[0-9]{7,20}@[sc]\.us|[0-9-]+@g\.us)$/, {
  message: 'Invalid E.164 recipient or WhatsApp JID',
});

export const TextPayloadSchema = z.object({
  type: z.literal('text'),
  text: z.string().min(1).max(4096),
  linkPreview: z.boolean().optional(),
});

export const MediaPayloadSchema = z.object({
  type: z.literal('media'),
  mediaUrl: ExternalHttpUrlSchema,
  mimeType: z.string().min(3).max(120).optional(),
  caption: z.string().max(1024).optional(),
  filename: z.string().max(255).optional(),
});

export const PollPayloadSchema = z.object({
  type: z.literal('poll'),
  question: z.string().min(1).max(255),
  options: z.array(z.string().min(1).max(100)).min(2).max(12),
  selectableCount: z.number().int().min(1).max(12).default(1),
});

export const MenuItemSchema = z.object({
  number: z.number().int().min(1).max(99),
  label: z.string().min(1).max(120),
  description: z.string().max(160).optional(),
});

export const MenuPayloadSchema = z.object({
  type: z.literal('menu'),
  header: z.string().max(120).optional(),
  body: z.string().min(1).max(2048),
  footer: z.string().max(120).optional(),
  items: z.array(MenuItemSchema).min(1).max(20),
});

export const SendMessageRequestSchema = z
  .object({
    sessionId: z.string().uuid(),
    to: recipientSchema,
    payload: z.discriminatedUnion('type', [
      TextPayloadSchema,
      MediaPayloadSchema,
      PollPayloadSchema,
      MenuPayloadSchema,
    ]),
  })
  .openapi('SendMessageRequest');

export const SendMessageAcceptedDataSchema = z
  .object({
    id: z.string().uuid(),
    status: z.literal('queued'),
    sessionId: z.string().uuid(),
    appId: z.string().uuid(),
    idempotencyKey: z.string().uuid(),
    acceptedAt: z.string().datetime(),
  })
  .openapi('SendMessageAcceptedData');

export const MessageDtoSchema = z
  .object({
    id: z.string().uuid(),
    sessionId: z.string().uuid(),
    appId: z.string().uuid().nullable(),
    direction: MessageDirectionSchema,
    providerMsgId: z.string().nullable(),
    remoteJid: z.string(),
    msgType: MessageTypeSchema,
    payload: z.record(z.unknown()),
    status: z.string(),
    idempotencyKey: z.string().nullable(),
    createdAt: z.string().datetime(),
  })
  .openapi('MessageDto');

export type MessageDirection = z.infer<typeof MessageDirectionSchema>;
export type MessageType = z.infer<typeof MessageTypeSchema>;
export type SendMessageRequest = z.infer<typeof SendMessageRequestSchema>;
export type SendMessageAcceptedData = z.infer<typeof SendMessageAcceptedDataSchema>;
export type MessageDto = z.infer<typeof MessageDtoSchema>;
