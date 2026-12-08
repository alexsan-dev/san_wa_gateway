import { OpenAPIRegistry } from '@asteasolutions/zod-to-openapi';
import {
  createPaginatedEnvelopeSchema,
  createSuccessEnvelopeSchema,
  ErrorEnvelopeSchema,
} from '../envelope.js';
import {
  AdminUserDtoSchema,
  LoginRequestSchema,
  LoginResponseDataSchema,
  LogoutResponseDataSchema,
} from '../schemas/auth.js';
import {
  AppDtoSchema,
  CreateApiKeyRequestSchema,
  CreateApiKeyResponseDataSchema,
  CreateAppRequestSchema,
  QuotaDtoSchema,
  RevokeApiKeyResponseDataSchema,
  UpdateAppRequestSchema,
  UpsertQuotaRequestSchema,
} from '../schemas/apps.js';
import { PaginationQuerySchema } from '../schemas/logs.js';
import {
  ClaimPairingRequestSchema,
  ClaimPairingResponseDataSchema,
  CreatePairingLinkResponseDataSchema,
} from '../schemas/pairing.js';
import {
  CreateSessionRequestSchema,
  UpdateSessionRequestSchema,
  WaSessionDtoSchema,
} from '../schemas/sessions.js';
import { z } from '../zod.js';

const idParams = z.object({ id: z.string().uuid() });
const errResp = {
  description: 'Erreur normalisée',
  content: { 'application/json': { schema: ErrorEnvelopeSchema } },
};

export function registerAdminPaths(registry: OpenAPIRegistry): void {
  const adminSec = [{ adminCookie: [] }];

  registry.registerPath({
    method: 'post',
    path: '/api/v1/auth/login',
    tags: ['Auth'],
    request: { body: { content: { 'application/json': { schema: LoginRequestSchema } } } },
    responses: {
      200: {
        description: 'Session admin créée (cookie HttpOnly)',
        content: { 'application/json': { schema: createSuccessEnvelopeSchema(LoginResponseDataSchema) } },
      },
      401: errResp,
    },
  });

  registry.registerPath({
    method: 'post',
    path: '/api/v1/auth/logout',
    tags: ['Auth'],
    security: adminSec,
    responses: {
      200: {
        description: 'Session révoquée',
        content: { 'application/json': { schema: createSuccessEnvelopeSchema(LogoutResponseDataSchema) } },
      },
    },
  });

  registry.registerPath({
    method: 'get',
    path: '/api/v1/auth/me',
    tags: ['Auth'],
    security: adminSec,
    responses: {
      200: {
        description: 'Admin authentifié',
        content: { 'application/json': { schema: createSuccessEnvelopeSchema(AdminUserDtoSchema) } },
      },
      401: errResp,
    },
  });

  registry.registerPath({
    method: 'get',
    path: '/api/v1/apps',
    tags: ['Apps'],
    security: adminSec,
    request: { query: PaginationQuerySchema },
    responses: {
      200: {
        description: 'Liste paginée des applications',
        content: { 'application/json': { schema: createPaginatedEnvelopeSchema(AppDtoSchema) } },
      },
    },
  });

  registry.registerPath({
    method: 'post',
    path: '/api/v1/apps',
    tags: ['Apps'],
    security: adminSec,
    request: { body: { content: { 'application/json': { schema: CreateAppRequestSchema } } } },
    responses: {
      201: {
        description: 'Application créée',
        content: { 'application/json': { schema: createSuccessEnvelopeSchema(AppDtoSchema) } },
      },
      422: errResp,
    },
  });

  registry.registerPath({
    method: 'get',
    path: '/api/v1/apps/{id}',
    tags: ['Apps'],
    security: adminSec,
    request: { params: idParams },
    responses: {
      200: {
        description: 'Détail application',
        content: { 'application/json': { schema: createSuccessEnvelopeSchema(AppDtoSchema) } },
      },
      404: errResp,
    },
  });

  registry.registerPath({
    method: 'patch',
    path: '/api/v1/apps/{id}',
    tags: ['Apps'],
    security: adminSec,
    request: { params: idParams, body: { content: { 'application/json': { schema: UpdateAppRequestSchema } } } },
    responses: {
      200: {
        description: 'Application mise à jour',
        content: { 'application/json': { schema: createSuccessEnvelopeSchema(AppDtoSchema) } },
      },
    },
  });

  registry.registerPath({
    method: 'post',
    path: '/api/v1/apps/{id}/keys',
    tags: ['Apps'],
    security: adminSec,
    request: { params: idParams, body: { content: { 'application/json': { schema: CreateApiKeyRequestSchema } } } },
    responses: {
      201: {
        description: 'Clé API générée (affichée une seule fois)',
        content: { 'application/json': { schema: createSuccessEnvelopeSchema(CreateApiKeyResponseDataSchema) } },
      },
    },
  });

  registry.registerPath({
    method: 'delete',
    path: '/api/v1/apps/{id}/keys/{keyId}',
    tags: ['Apps'],
    security: adminSec,
    request: { params: z.object({ id: z.string().uuid(), keyId: z.string().uuid() }) },
    responses: {
      200: {
        description: 'Clé API révoquée',
        content: { 'application/json': { schema: createSuccessEnvelopeSchema(RevokeApiKeyResponseDataSchema) } },
      },
    },
  });

  registry.registerPath({
    method: 'put',
    path: '/api/v1/apps/{id}/quotas/{sessionId}',
    tags: ['Apps'],
    security: adminSec,
    request: {
      params: z.object({ id: z.string().uuid(), sessionId: z.string().uuid() }),
      body: { content: { 'application/json': { schema: UpsertQuotaRequestSchema } } },
    },
    responses: {
      200: {
        description: 'Quota configuré',
        content: { 'application/json': { schema: createSuccessEnvelopeSchema(QuotaDtoSchema) } },
      },
    },
  });

  registry.registerPath({
    method: 'get',
    path: '/api/v1/sessions',
    tags: ['Sessions'],
    security: adminSec,
    request: { query: PaginationQuerySchema },
    responses: {
      200: {
        description: 'Sessions WhatsApp',
        content: { 'application/json': { schema: createPaginatedEnvelopeSchema(WaSessionDtoSchema) } },
      },
    },
  });

  registry.registerPath({
    method: 'post',
    path: '/api/v1/sessions',
    tags: ['Sessions'],
    security: adminSec,
    request: { body: { content: { 'application/json': { schema: CreateSessionRequestSchema } } } },
    responses: {
      201: {
        description: 'Session créée',
        content: { 'application/json': { schema: createSuccessEnvelopeSchema(WaSessionDtoSchema) } },
      },
    },
  });

  registry.registerPath({
    method: 'get',
    path: '/api/v1/sessions/{id}',
    tags: ['Sessions'],
    security: adminSec,
    request: { params: idParams },
    responses: {
      200: {
        description: 'Détail session',
        content: { 'application/json': { schema: createSuccessEnvelopeSchema(WaSessionDtoSchema) } },
      },
    },
  });

  registry.registerPath({
    method: 'patch',
    path: '/api/v1/sessions/{id}',
    tags: ['Sessions'],
    security: adminSec,
    request: { params: idParams, body: { content: { 'application/json': { schema: UpdateSessionRequestSchema } } } },
    responses: {
      200: {
        description: 'Session modifiée',
        content: { 'application/json': { schema: createSuccessEnvelopeSchema(WaSessionDtoSchema) } },
      },
    },
  });

  registry.registerPath({
    method: 'post',
    path: '/api/v1/sessions/{id}/pairing-links',
    tags: ['Pairing'],
    security: adminSec,
    request: { params: idParams },
    responses: {
      201: {
        description: 'Lien QR signé éphémère généré (ttl 180s)',
        content: { 'application/json': { schema: createSuccessEnvelopeSchema(CreatePairingLinkResponseDataSchema) } },
      },
      503: errResp,
    },
  });

  registry.registerPath({
    method: 'post',
    path: '/api/v1/pairing/claim',
    tags: ['Pairing'],
    request: { body: { content: { 'application/json': { schema: ClaimPairingRequestSchema } } } },
    responses: {
      200: {
        description: 'Verrou mono-spectateur acquis (cookie HttpOnly; SameSite=Strict)',
        content: { 'application/json': { schema: createSuccessEnvelopeSchema(ClaimPairingResponseDataSchema) } },
      },
      409: errResp,
      410: errResp,
    },
  });

  registry.registerPath({
    method: 'get',
    path: '/api/v1/pairing/stream',
    tags: ['Pairing'],
    security: [{ pairingCookie: [] }],
    responses: {
      200: { description: 'Flux SSE QR temps réel (Cache-Control: no-store)' },
      401: errResp,
    },
  });
}
