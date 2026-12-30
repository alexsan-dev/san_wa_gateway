import {
  ChangePasswordRequestSchema,
  LoginRequestSchema,
  TotpDisableRequestSchema,
  TotpEnableRequestSchema,
} from '@san/contracts';
import type { FastifyInstance } from 'fastify';
import type { Redis } from 'ioredis';
import { z } from 'zod';
import { AuthService, toAdminUserDto } from '../../../application/auth/auth.service.js';
import type { AppEnv } from '../../../infrastructure/config/env.js';
import type { DbClient } from '../../../infrastructure/db/client.js';
import { ADMIN_SESSION_COOKIE, buildRequireAdmin } from '../plugins/auth.js';
import { parseWithSchema, sendSuccess } from '../plugins/envelope.js';

const sessionIdParam = z.object({ id: z.string().uuid() });

export function registerAuthRoutes(
  app: FastifyInstance,
  deps: { db: DbClient; redis: Redis; env: AppEnv }
): void {
  const authService = new AuthService(deps.db, deps.redis, deps.env);
  const requireAdmin = buildRequireAdmin(deps.db);
  const authRateLimit = {
    rateLimit: {
      max: deps.env.NODE_ENV === 'test' ? 60 : 10,
      timeWindow: '1 minute',
    },
  };

  app.post('/api/v1/auth/login', { config: authRateLimit }, async (req, reply) => {
    const body = parseWithSchema(LoginRequestSchema, req.body);
    const userAgent = Array.isArray(req.headers['user-agent'])
      ? req.headers['user-agent'][0]
      : req.headers['user-agent'];
    const result = await authService.login(body, {
      requestId: req.sanRequestId,
      ipAddress: req.ip ?? null,
      userAgent: userAgent ?? null,
    });

    reply.setCookie(ADMIN_SESSION_COOKIE, result.rawSessionToken, {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      secure: deps.env.NODE_ENV === 'production',
      expires: result.expiresAt,
    });

    return sendSuccess(reply, req.sanRequestId, result.data, 200);
  });

  app.post('/api/v1/auth/logout', { preHandler: requireAdmin }, async (req, reply) => {
    const admin = req.adminUser!;
    await authService.logout(admin.sessionId, admin.adminUserId, req.sanRequestId);
    reply.clearCookie(ADMIN_SESSION_COOKIE, {
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      secure: deps.env.NODE_ENV === 'production',
    });
    return sendSuccess(reply, req.sanRequestId, { revoked: true as const }, 200);
  });

  app.get('/api/v1/auth/me', { preHandler: requireAdmin }, async (req, reply) => {
    const admin = req.adminUser!;
    return sendSuccess(
      reply,
      req.sanRequestId,
      toAdminUserDto({
        id: admin.adminUserId,
        email: admin.email,
        role: admin.role,
        totpEnabled: admin.totpEnabled,
        passwordChangedAt: admin.passwordChangedAt,
        createdAt: admin.createdAt,
      }),
      200
    );
  });

  app.post(
    '/api/v1/auth/password',
    { preHandler: requireAdmin, config: authRateLimit },
    async (req, reply) => {
      const admin = req.adminUser!;
      const body = parseWithSchema(ChangePasswordRequestSchema, req.body);
      const result = await authService.changePassword(
        admin.adminUserId,
        admin.sessionId,
        body,
        req.sanRequestId
      );
      reply.setCookie(ADMIN_SESSION_COOKIE, result.rawSessionToken, {
        httpOnly: true,
        sameSite: 'lax',
        path: '/',
        secure: deps.env.NODE_ENV === 'production',
        expires: result.expiresAt,
      });
      return sendSuccess(reply, req.sanRequestId, result.data, 200);
    }
  );

  app.post(
    '/api/v1/auth/2fa/setup',
    { preHandler: requireAdmin, config: authRateLimit },
    async (req, reply) => {
      const admin = req.adminUser!;
      const data = await authService.totp.setupTotp(admin.adminUserId, req.sanRequestId);
      return sendSuccess(reply, req.sanRequestId, data, 200);
    }
  );

  app.post(
    '/api/v1/auth/2fa/enable',
    { preHandler: requireAdmin, config: authRateLimit },
    async (req, reply) => {
      const admin = req.adminUser!;
      const body = parseWithSchema(TotpEnableRequestSchema, req.body);
      const data = await authService.totp.enableTotp(admin.adminUserId, body.code, req.sanRequestId);
      return sendSuccess(reply, req.sanRequestId, data, 200);
    }
  );

  app.post(
    '/api/v1/auth/2fa/disable',
    { preHandler: requireAdmin, config: authRateLimit },
    async (req, reply) => {
      const admin = req.adminUser!;
      const body = parseWithSchema(TotpDisableRequestSchema, req.body);
      const data = await authService.totp.disableTotp(admin.adminUserId, body, req.sanRequestId);
      return sendSuccess(reply, req.sanRequestId, data, 200);
    }
  );

  app.get('/api/v1/auth/sessions', { preHandler: requireAdmin }, async (req, reply) => {
    const admin = req.adminUser!;
    const sessions = await authService.listSessions(admin.adminUserId, admin.sessionId);
    return sendSuccess(reply, req.sanRequestId, sessions, 200);
  });

  app.delete('/api/v1/auth/sessions/:id', { preHandler: requireAdmin }, async (req, reply) => {
    const admin = req.adminUser!;
    const { id } = parseWithSchema(sessionIdParam, req.params);
    const data = await authService.revokeSession(
      admin.adminUserId,
      admin.sessionId,
      id,
      req.sanRequestId
    );
    return sendSuccess(reply, req.sanRequestId, data, 200);
  });
}
