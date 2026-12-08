import type { PaginationMeta, ResponseMeta } from '@san/contracts';
import type { FastifyReply } from 'fastify';
import { ZodError, type z } from 'zod';
import { AppError } from '../errors/app-error.js';

export function buildMeta(requestId: string, pagination?: PaginationMeta): ResponseMeta {
  return {
    timestamp: new Date().toISOString(),
    version: 'v1',
    request_id: requestId,
    ...(pagination ? { pagination } : {}),
  };
}

export function buildPaginationMeta(page: number, perPage: number, total: number): PaginationMeta {
  const lastPage = Math.max(1, Math.ceil(total / perPage));
  return {
    current_page: page,
    per_page: perPage,
    total,
    last_page: lastPage,
    has_more: page < lastPage,
  };
}

export function sendSuccess<T>(
  reply: FastifyReply,
  requestId: string,
  data: T,
  statusCode = 200
): FastifyReply {
  return reply.code(statusCode).send({
    success: true,
    data,
    meta: buildMeta(requestId),
  });
}

export function sendPaginated<T>(
  reply: FastifyReply,
  requestId: string,
  data: T[],
  pagination: PaginationMeta,
  statusCode = 200
): FastifyReply {
  return reply.code(statusCode).send({
    success: true,
    data,
    meta: buildMeta(requestId, pagination),
  });
}

export function formatZodDetails(err: ZodError): Record<string, string[]> {
  const details: Record<string, string[]> = {};
  for (const issue of err.issues) {
    const key = issue.path.length > 0 ? issue.path.join('.') : '_root';
    const existing = details[key] ?? [];
    existing.push(issue.message);
    details[key] = existing;
  }
  return details;
}

export function parseWithSchema<T extends z.ZodTypeAny>(schema: T, input: unknown): z.infer<T> {
  const res = schema.safeParse(input);
  if (!res.success) {
    throw new AppError(
      'VALIDATION_FAILED',
      'Les données soumises comportent des erreurs de validation.',
      formatZodDetails(res.error)
    );
  }
  return res.data;
}
