import { OpenAPIRegistry } from '@asteasolutions/zod-to-openapi';
import { createSuccessEnvelopeSchema, ErrorEnvelopeSchema } from '../envelope.js';
import { ApiKeyDtoSchema, QuotaDtoSchema } from '../schemas/apps.js';
import { HealthResponseSchema } from '../schemas/logs.js';
import { RevokePairingLinksResponseDataSchema } from '../schemas/pairing.js';
import { z } from '../zod.js';

const idParams = z.object({ id: z.string().uuid() });
const errResp = {
  description: 'Erreur normalisée',
  content: { 'application/json': { schema: ErrorEnvelopeSchema } },
};

export function registerOpsPaths(registry: OpenAPIRegistry): void {
  const adminSec = [{ adminCookie: [] }];

  registry.registerPath({
    method: 'get',
    path: '/health',
    tags: ['Observability'],
    responses: {
      200: {
        description: 'Sonde de santé API, base PostgreSQL et Redis',
        content: { 'application/json': { schema: HealthResponseSchema } },
      },
      503: errResp,
    },
  });

  registry.registerPath({
    method: 'get',
    path: '/api/v1/apps/{id}/keys',
    tags: ['Apps'],
    security: adminSec,
    request: { params: idParams },
    responses: {
      200: {
        description: 'Liste des clés API d’une application (sans secret en clair)',
        content: { 'application/json': { schema: createSuccessEnvelopeSchema(z.array(ApiKeyDtoSchema)) } },
      },
      404: errResp,
    },
  });

  registry.registerPath({
    method: 'get',
    path: '/api/v1/quotas',
    tags: ['Apps'],
    security: adminSec,
    request: {
      query: z.object({
        appId: z.string().uuid().optional(),
        sessionId: z.string().uuid().optional(),
      }),
    },
    responses: {
      200: {
        description: 'Liste des quotas (app × session)',
        content: { 'application/json': { schema: createSuccessEnvelopeSchema(z.array(QuotaDtoSchema)) } },
      },
    },
  });

  registry.registerPath({
    method: 'delete',
    path: '/api/v1/sessions/{id}/pairing-links',
    tags: ['Pairing'],
    security: adminSec,
    request: { params: idParams },
    responses: {
      200: {
        description: 'Liens QR actifs révoqués pour cette session',
        content: { 'application/json': { schema: createSuccessEnvelopeSchema(RevokePairingLinksResponseDataSchema) } },
      },
      404: errResp,
    },
  });
}
