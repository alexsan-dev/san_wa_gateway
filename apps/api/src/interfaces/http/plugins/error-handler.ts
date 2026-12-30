import type { FastifyError, FastifyInstance } from 'fastify';
import { ZodError } from 'zod';
import { ProviderRequestError } from '../../../domain/ports/whatsapp-provider.port.js';
import { SsrfBlockedError } from '../../../infrastructure/security/ssrf-guard.js';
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
        message: `Route not found: ${req.method} ${req.url}`,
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

    if (err instanceof SsrfBlockedError) {
      return reply.code(422).send({
        success: false,
        data: null,
        error: {
          code: 'SSRF_BLOCKED',
          message: err.message,
        },
        meta: buildMeta(requestId),
      });
    }

    if (err instanceof ProviderRequestError) {
      if (err.code === 'DRIVER_NOT_IMPLEMENTED') {
        return reply.code(501).send({
          success: false,
          data: null,
          error: {
            code: 'DRIVER_NOT_IMPLEMENTED',
            message: err.message,
          },
          meta: buildMeta(requestId),
        });
      }
      if (err.code === 'INVALID_WEBHOOK_SIGNATURE') {
        return reply.code(401).send({
          success: false,
          data: null,
          error: {
            code: 'INVALID_WEBHOOK_SIGNATURE',
            message: err.message,
          },
          meta: buildMeta(requestId),
        });
      }
    }

    if (err instanceof ZodError) {
      return reply.code(422).send({
        success: false,
        data: null,
        error: {
          code: 'VALIDATION_FAILED',
          message: 'Submitted payload contains validation errors.',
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
          message: 'Rate limit exceeded.',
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
          message: maybeFastify.message || 'Invalid JSON request body.',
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
        message: 'An internal server error occurred.',
      },
      meta: buildMeta(requestId),
    });
  });
}
