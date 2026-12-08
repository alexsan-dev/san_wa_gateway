import type { FastifyError, FastifyInstance } from 'fastify';
import { ZodError } from 'zod';
import { AppError } from '../errors/app-error.js';
import { buildMeta, formatZodDetails } from './envelope.js';

export function registerErrorHandlers(app: FastifyInstance): void {
  app.setNotFoundHandler((req, reply) => {
    const requestId = req.sanRequestId || req.id;
    return reply.code(404).send({
      success: false,
      data: null,
      error: {
        code: 'RESOURCE_NOT_FOUND',
        message: `Route introuvable: ${req.method} ${req.url}`,
      },
      meta: buildMeta(requestId),
    });
  });

  app.setErrorHandler((err: FastifyError | AppError | ZodError | Error, req, reply) => {
    const requestId = req.sanRequestId || req.id;

    if (err instanceof AppError) {
      return reply.code(err.statusCode).send({
        success: false,
        data: null,
        error: {
          code: err.code,
          message: err.message,
          ...(err.details ? { details: err.details } : {}),
        },
        meta: buildMeta(requestId),
      });
    }

    if (err instanceof ZodError) {
      return reply.code(422).send({
        success: false,
        data: null,
        error: {
          code: 'VALIDATION_FAILED',
          message: 'Les données soumises comportent des erreurs de validation.',
          details: formatZodDetails(err),
        },
        meta: buildMeta(requestId),
      });
    }

    const maybeFastify = err as FastifyError;
    if (maybeFastify.statusCode === 429) {
      return reply.code(429).send({
        success: false,
        data: null,
        error: {
          code: 'RATE_LIMIT_EXCEEDED',
          message: 'Seuil maximal d’appels dépassé.',
        },
        meta: buildMeta(requestId),
      });
    }

    if (maybeFastify.statusCode === 400 || maybeFastify.statusCode === 415 || maybeFastify.validation) {
      return reply.code(422).send({
        success: false,
        data: null,
        error: {
          code: 'VALIDATION_FAILED',
          message: maybeFastify.message || 'Corps de requête JSON invalide.',
        },
        meta: buildMeta(requestId),
      });
    }

    req.log.error({ err, request_id: requestId }, 'Unhandled server error');
    return reply.code(500).send({
      success: false,
      data: null,
      error: {
        code: 'INTERNAL_SERVER_ERROR',
        message: 'Une erreur interne est survenue.',
      },
      meta: buildMeta(requestId),
    });
  });
}
