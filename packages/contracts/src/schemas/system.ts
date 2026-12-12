import { z } from '../zod.js';

export const SetupChecklistDtoSchema = z
  .object({
    passwordChanged: z.boolean(),
    totpEnabled: z.boolean(),
    hasActiveSession: z.boolean(),
    hasApp: z.boolean(),
    hasApiKey: z.boolean(),
    completedSteps: z.number().int().min(0).max(5),
    totalSteps: z.literal(5),
  })
  .openapi('SetupChecklistDto');

export const ReleaseNoteEntryDtoSchema = z
  .object({
    version: z.string().min(1),
    date: z.string().min(1),
    highlights: z.array(z.string().min(1)),
  })
  .openapi('ReleaseNoteEntryDto');

export const SystemInfoDtoSchema = z
  .object({
    version: z.string().min(1),
    waDriver: z.enum(['waha_gows', 'baileys', 'meta_cloud']),
    nodeVersion: z.string().min(1),
    uptimeSeconds: z.number().int().nonnegative(),
    setupChecklist: SetupChecklistDtoSchema,
    releaseNotes: z.array(ReleaseNoteEntryDtoSchema),
  })
  .openapi('SystemInfoDto');

export type SetupChecklistDto = z.infer<typeof SetupChecklistDtoSchema>;
export type ReleaseNoteEntryDto = z.infer<typeof ReleaseNoteEntryDtoSchema>;
export type SystemInfoDto = z.infer<typeof SystemInfoDtoSchema>;
