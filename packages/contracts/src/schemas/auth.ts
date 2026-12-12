import { z } from '../zod.js';

export const StrongPasswordSchema = z
  .string()
  .min(12, 'Password must be at least 12 characters.')
  .max(128, 'Password must be at most 128 characters.')
  .refine((v) => /[A-Z]/.test(v), 'Password must include an uppercase letter.')
  .refine((v) => /[a-z]/.test(v), 'Password must include a lowercase letter.')
  .refine((v) => /[0-9]/.test(v), 'Password must include a digit.')
  .refine((v) => /[^A-Za-z0-9]/.test(v), 'Password must include a special character.')
  .openapi('StrongPassword');

export const LoginRequestSchema = z
  .object({
    email: z.string().email(),
    password: z.string().min(8).max(128),
    totpCode: z.string().regex(/^\d{6}$/, 'Enter a 6-digit authenticator code.').optional(),
    recoveryCode: z.string().trim().min(8).max(32).optional(),
  })
  .refine((v) => !(v.totpCode && v.recoveryCode), {
    message: 'Provide either totpCode or recoveryCode, not both.',
  })
  .openapi('LoginRequest');

export const AdminUserDtoSchema = z
  .object({
    id: z.string().uuid(),
    email: z.string().email(),
    role: z.string().min(1),
    totpEnabled: z.boolean(),
    passwordChangedAt: z.string().datetime().nullable(),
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

export const ChangePasswordRequestSchema = z
  .object({
    currentPassword: z.string().min(8).max(128),
    newPassword: StrongPasswordSchema,
    revokeOtherSessions: z.boolean().default(true),
  })
  .refine((v) => v.currentPassword !== v.newPassword, {
    message: 'New password must differ from current password.',
    path: ['newPassword'],
  })
  .openapi('ChangePasswordRequest');

export const ChangePasswordResponseDataSchema = z
  .object({
    passwordChanged: z.literal(true),
    passwordChangedAt: z.string().datetime(),
    revokedSessionsCount: z.number().int().nonnegative(),
  })
  .openapi('ChangePasswordResponseData');

export const TotpSetupResponseDataSchema = z
  .object({
    otpauthUrl: z.string().min(1),
    manualEntryKey: z.string().min(16),
    issuer: z.string().min(1),
    accountName: z.string().min(1),
    expiresAt: z.string().datetime(),
    recoveryCodes: z.array(z.string().min(8)).length(8),
  })
  .openapi('TotpSetupResponseData');

export const TotpEnableRequestSchema = z
  .object({
    code: z.string().regex(/^\d{6}$/, 'Enter a 6-digit authenticator code.'),
  })
  .openapi('TotpEnableRequest');

export const TotpEnableResponseDataSchema = z
  .object({
    totpEnabled: z.literal(true),
  })
  .openapi('TotpEnableResponseData');

export const TotpDisableRequestSchema = z
  .object({
    currentPassword: z.string().min(8).max(128),
    totpCode: z.string().regex(/^\d{6}$/, 'Enter a 6-digit authenticator code.').optional(),
    recoveryCode: z.string().trim().min(8).max(32).optional(),
  })
  .refine((v) => Boolean(v.totpCode) !== Boolean(v.recoveryCode), {
    message: 'Provide either a 6-digit TOTP code or a single recovery code.',
  })
  .openapi('TotpDisableRequest');

export const TotpDisableResponseDataSchema = z
  .object({
    totpEnabled: z.literal(false),
  })
  .openapi('TotpDisableResponseData');

export const AdminSessionDtoSchema = z
  .object({
    id: z.string().uuid(),
    current: z.boolean(),
    ipAddress: z.string().nullable(),
    userAgent: z.string().nullable(),
    createdAt: z.string().datetime(),
    lastSeenAt: z.string().datetime().nullable(),
    expiresAt: z.string().datetime(),
  })
  .openapi('AdminSessionDto');

export const RevokeAdminSessionResponseDataSchema = z
  .object({
    id: z.string().uuid(),
    revoked: z.literal(true),
  })
  .openapi('RevokeAdminSessionResponseData');

export type LoginRequest = z.infer<typeof LoginRequestSchema>;
export type AdminUserDto = z.infer<typeof AdminUserDtoSchema>;
export type LoginResponseData = z.infer<typeof LoginResponseDataSchema>;
export type LogoutResponseData = z.infer<typeof LogoutResponseDataSchema>;
export type ChangePasswordRequest = z.infer<typeof ChangePasswordRequestSchema>;
export type ChangePasswordResponseData = z.infer<typeof ChangePasswordResponseDataSchema>;
export type TotpSetupResponseData = z.infer<typeof TotpSetupResponseDataSchema>;
export type TotpEnableRequest = z.infer<typeof TotpEnableRequestSchema>;
export type TotpEnableResponseData = z.infer<typeof TotpEnableResponseDataSchema>;
export type TotpDisableRequest = z.infer<typeof TotpDisableRequestSchema>;
export type TotpDisableResponseData = z.infer<typeof TotpDisableResponseDataSchema>;
export type AdminSessionDto = z.infer<typeof AdminSessionDtoSchema>;
export type RevokeAdminSessionResponseData = z.infer<typeof RevokeAdminSessionResponseDataSchema>;
