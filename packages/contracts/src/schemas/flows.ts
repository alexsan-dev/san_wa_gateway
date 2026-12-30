import { z } from '../zod.js';
import { MenuItemSchema } from './messages.js';
import { ExternalHttpUrlSchema } from './url.js';

export const FlowTriggerSchema = z
  .object({
    type: z.enum(['keyword', 'exact', 'regex']),
    pattern: z.string().min(1).max(200),
    caseSensitive: z.boolean().optional(),
    initialState: z.string().min(1).max(64),
  })
  .openapi('FlowTrigger');

export const FlowActionSchema = z
  .discriminatedUnion('type', [
    z.object({
      type: z.literal('reply_text'),
      text: z.string().min(1).max(4096),
    }),
    z.object({
      type: z.literal('reply_menu'),
      header: z.string().max(120).optional(),
      body: z.string().min(1).max(2048),
      footer: z.string().max(120).optional(),
      items: z.array(MenuItemSchema).min(1).max(20),
    }),
    z.object({
      type: z.literal('reply_poll'),
      question: z.string().min(1).max(255),
      options: z.array(z.string().min(1).max(100)).min(2).max(12),
      selectableCount: z.number().int().min(1).max(12).default(1),
    }),
    z.object({
      type: z.literal('webhook_call'),
      event: z.string().min(1).max(100),
      url: ExternalHttpUrlSchema.optional(),
      timeoutMs: z.number().int().min(500).max(10_000).default(3000),
    }),
    z.object({
      type: z.literal('end'),
      reason: z.string().max(120).optional(),
    }),
  ])
  .openapi('FlowAction');

export const FlowTransitionSchema = z
  .object({
    on: z.enum(['text', 'menu_choice', 'poll_vote', 'webhook_ok', 'webhook_error']),
    match: z.string().max(200).optional(),
    nextState: z.string().min(1).max(64),
    actions: z.array(FlowActionSchema).optional(),
  })
  .openapi('FlowTransition');

export const FlowStateDefinitionSchema = z
  .object({
    onEnter: z.array(FlowActionSchema).optional(),
    transitions: z.array(FlowTransitionSchema),
  })
  .openapi('FlowStateDefinition');

export const FlowDefinitionSchema = z
  .object({
    ttlSeconds: z.number().int().min(30).max(86_400).default(1800),
    triggers: z.array(FlowTriggerSchema).min(1).max(50),
    states: z
      .record(FlowStateDefinitionSchema)
      .refine((s) => Object.keys(s).length <= 100, {
        message: 'A flow definition cannot contain more than 100 states',
      }),
  })
  .openapi('FlowDefinition');

export const CreateFlowRequestSchema = z
  .object({
    appId: z.string().uuid(),
    sessionId: z.string().uuid().nullable().optional(),
    name: z.string().trim().min(2).max(120),
    definition: FlowDefinitionSchema,
  })
  .openapi('CreateFlowRequest');

export const CreateFlowVersionRequestSchema = z
  .object({
    definition: FlowDefinitionSchema,
    activate: z.boolean().default(true),
  })
  .openapi('CreateFlowVersionRequest');

export const ToggleFlowRequestSchema = z
  .object({
    isEnabled: z.boolean(),
  })
  .openapi('ToggleFlowRequest');

export const FlowVersionDtoSchema = z
  .object({
    id: z.string().uuid(),
    flowId: z.string().uuid(),
    version: z.number().int().min(1),
    definition: FlowDefinitionSchema,
    createdAt: z.string().datetime(),
  })
  .openapi('FlowVersionDto');

export const FlowDtoSchema = z
  .object({
    id: z.string().uuid(),
    appId: z.string().uuid(),
    sessionId: z.string().uuid().nullable(),
    name: z.string(),
    activeVersion: z.number().int().min(1),
    isEnabled: z.boolean(),
    createdAt: z.string().datetime(),
    versions: z.array(FlowVersionDtoSchema).optional(),
  })
  .openapi('FlowDto');

export type FlowTrigger = z.infer<typeof FlowTriggerSchema>;
export type FlowAction = z.infer<typeof FlowActionSchema>;
export type FlowTransition = z.infer<typeof FlowTransitionSchema>;
export type FlowStateDefinition = z.infer<typeof FlowStateDefinitionSchema>;
export type FlowDefinition = z.infer<typeof FlowDefinitionSchema>;
export type CreateFlowRequest = z.infer<typeof CreateFlowRequestSchema>;
export type CreateFlowVersionRequest = z.infer<typeof CreateFlowVersionRequestSchema>;
export type ToggleFlowRequest = z.infer<typeof ToggleFlowRequestSchema>;
export type FlowDto = z.infer<typeof FlowDtoSchema>;
export type FlowVersionDto = z.infer<typeof FlowVersionDtoSchema>;
