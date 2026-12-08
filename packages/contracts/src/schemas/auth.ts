import { z } from '../zod.js';

export const LoginRequestSchema = z
  .object({
    email: z.string().email(),
    password: z.string().min(8).max(128),
    totpCode: z.string().regex(/^\d{6}$/).optional(),
  })
  .openapi('LoginRequest');

export const AdminUserDtoSchema = z
  .object({
    id: z.string().uuid(),
    email: z.string().email(),
    role: z.string().min(1),
    totpEnabled: z.boolean(),
    createdAt: z.string().datetime(),
  })
  .openapi('AdminUserDto');

export const LoginResponseDataSchema = z
  .object({
    user: AdminUserDtoSchema,
    expiresAt: z.string().datetime(),
  })
  .openapi('LoginResponseData');

export const LogoutResponseDataSchema = z
  .object({
    revoked: z.literal(true),
  })
  .openapi('LogoutResponseData');

export type LoginRequest = z.infer<typeof LoginRequestSchema>;
export type AdminUserDto = z.infer<typeof AdminUserDtoSchema>;
export type LoginResponseData = z.infer<typeof LoginResponseDataSchema>;
export type LogoutResponseData = z.infer<typeof LogoutResponseDataSchema>;
