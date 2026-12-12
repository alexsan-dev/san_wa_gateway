import { OpenAPIRegistry } from '@asteasolutions/zod-to-openapi';
import { createSuccessEnvelopeSchema, ErrorEnvelopeSchema } from '../envelope.js';
import {
  AdminSessionDtoSchema,
  ChangePasswordRequestSchema,
  ChangePasswordResponseDataSchema,
  RevokeAdminSessionResponseDataSchema,
  TotpDisableRequestSchema,
  TotpDisableResponseDataSchema,
  TotpEnableRequestSchema,
  TotpEnableResponseDataSchema,
  TotpSetupResponseDataSchema,
} from '../schemas/auth.js';
import { SystemInfoDtoSchema } from '../schemas/system.js';
import { z } from '../zod.js';

const idParams = z.object({ id: z.string().uuid() });
const errResp = {
  description: 'Canonical error response',
  content: { 'application/json': { schema: ErrorEnvelopeSchema } },
};

export function registerSecuritySystemPaths(registry: OpenAPIRegistry): void {
  const adminSec = [{ adminCookie: [] }];

  registry.registerPath({
    method: 'post',
    path: '/api/v1/auth/password',
    tags: ['Auth'],
    security: adminSec,
    request: { body: { content: { 'application/json': { schema: ChangePasswordRequestSchema } } } },
    responses: {
      200: {
        description: 'Administrator password updated',
        content: {
          'application/json': { schema: createSuccessEnvelopeSchema(ChangePasswordResponseDataSchema) },
        },
      },
      401: errResp,
      422: errResp,
    },
  });

  registry.registerPath({
    method: 'post',
    path: '/api/v1/auth/2fa/setup',
    tags: ['Auth'],
    security: adminSec,
    responses: {
      200: {
        description: 'Pending TOTP enrollment secret and one-time recovery codes generated',
        content: { 'application/json': { schema: createSuccessEnvelopeSchema(TotpSetupResponseDataSchema) } },
      },
      401: errResp,
      409: errResp,
    },
  });

  registry.registerPath({
    method: 'post',
    path: '/api/v1/auth/2fa/enable',
    tags: ['Auth'],
    security: adminSec,
    request: { body: { content: { 'application/json': { schema: TotpEnableRequestSchema } } } },
    responses: {
      200: {
        description: 'Two-factor TOTP enabled for administrator account',
        content: {
          'application/json': { schema: createSuccessEnvelopeSchema(TotpEnableResponseDataSchema) },
        },
      },
      401: errResp,
      409: errResp,
    },
  });

  registry.registerPath({
    method: 'post',
    path: '/api/v1/auth/2fa/disable',
    tags: ['Auth'],
    security: adminSec,
    request: { body: { content: { 'application/json': { schema: TotpDisableRequestSchema } } } },
    responses: {
      200: {
        description: 'Two-factor TOTP disabled for administrator account',
        content: {
          'application/json': { schema: createSuccessEnvelopeSchema(TotpDisableResponseDataSchema) },
        },
      },
      401: errResp,
      409: errResp,
    },
  });

  registry.registerPath({
    method: 'get',
    path: '/api/v1/auth/sessions',
    tags: ['Auth'],
    security: adminSec,
    responses: {
      200: {
        description: 'List active administrator web sessions',
        content: {
          'application/json': { schema: createSuccessEnvelopeSchema(z.array(AdminSessionDtoSchema)) },
        },
      },
      401: errResp,
    },
  });

  registry.registerPath({
    method: 'delete',
    path: '/api/v1/auth/sessions/{id}',
    tags: ['Auth'],
    security: adminSec,
    request: { params: idParams },
    responses: {
      200: {
        description: 'Administrator session revoked',
        content: {
          'application/json': {
            schema: createSuccessEnvelopeSchema(RevokeAdminSessionResponseDataSchema),
          },
        },
      },
      401: errResp,
      404: errResp,
      409: errResp,
    },
  });

  registry.registerPath({
    method: 'get',
    path: '/api/v1/system/info',
    tags: ['Observability'],
    security: adminSec,
    responses: {
      200: {
        description: 'Gateway version, active driver, setup checklist, and release notes',
        content: { 'application/json': { schema: createSuccessEnvelopeSchema(SystemInfoDtoSchema) } },
      },
      401: errResp,
    },
  });
}
