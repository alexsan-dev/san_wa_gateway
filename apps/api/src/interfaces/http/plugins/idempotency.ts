import type { FastifyReply, FastifyRequest } from 'fastify';
import type { Redis } from 'ioredis';
import { z } from 'zod';
import { AppError } from '../errors/app-error.js';

const uuidV4Schema = z.string().uuid();
const LOCK_TTL_SECONDS = 60;
const REPLAY_TTL_SECONDS = 86_400;

const ACQUIRE_OR_REPLAY_LUA = `
local v = redis.call('GET', KEYS[1])
if v then return {1, v} end
local ok = redis.call('SET', KEYS[2], 'IN_PROGRESS', 'EX', ARGV[1], 'NX')
if ok then return {2, ''} end
return {3, ''}
`;

interface CachedIdempotencyEntry {
  readonly statusCode: number;
  readonly body: string;
}

export function createIdempotencyHooks(redis: Redis) {
  async function preHandler(req: FastifyRequest, reply: FastifyReply): Promise<void> {
    const rawKey = req.headers['idempotency-key'];
    const headerVal = Array.isArray(rawKey) ? rawKey[0] : rawKey;

    if (!headerVal || !uuidV4Schema.safeParse(headerVal).success) {
      throw new AppError('VALIDATION_FAILED', 'En-tête Idempotency-Key (UUIDv4) obligatoire.', {
        'idempotency-key': ['Un identifiant UUIDv4 valide est requis.'],
      });
    }

    const scopeOwner = req.apiApp?.appId ?? 'anonymous';
    const respKey = `idem:resp:${scopeOwner}:${headerVal}`;
    const lockKey = `idem:lock:${scopeOwner}:${headerVal}`;

    const evalRes = (await redis.eval(
      ACQUIRE_OR_REPLAY_LUA,
      2,
      respKey,
      lockKey,
      String(LOCK_TTL_SECONDS)
    )) as [number, string];

    if (evalRes[0] === 1) {
      const cached = JSON.parse(evalRes[1]) as CachedIdempotencyEntry;
      req.idempotencyHit = true;
      reply.header('X-Cache-Lookup', 'HIT');
      reply.header('Content-Type', 'application/json; charset=utf-8');
      reply.code(cached.statusCode).send(cached.body);
      return;
    }

    if (evalRes[0] === 3) {
      throw new AppError(
        'OPERATION_IN_PROGRESS',
        'Une requête identique est déjà en cours de traitement pour cette Idempotency-Key.'
      );
    }

    req.idempotencyCacheKey = respKey;
    req.idempotencyLockKey = lockKey;
    req.idempotencyHit = false;
  }

  async function onSend(
    req: FastifyRequest,
    reply: FastifyReply,
    payload: unknown
  ): Promise<unknown> {
    if (req.idempotencyHit || !req.idempotencyCacheKey || !req.idempotencyLockKey) {
      return payload;
    }

    let lockCleared = false;
    try {
      if (reply.statusCode >= 200 && reply.statusCode < 300 && typeof payload === 'string') {
        const entry: CachedIdempotencyEntry = {
          statusCode: reply.statusCode,
          body: payload,
        };
        await redis
          .pipeline()
          .set(req.idempotencyCacheKey, JSON.stringify(entry), 'EX', REPLAY_TTL_SECONDS)
          .del(req.idempotencyLockKey)
          .exec();
        lockCleared = true;
      }
    } finally {
      if (!lockCleared) {
        await redis.del(req.idempotencyLockKey);
      }
      req.idempotencyLockKey = undefined;
    }

    return payload;
  }

  return { preHandler, onSend };
}
