import { LoginRequestSchema } from '@san/contracts';
import type { FastifyInstance } from 'fastify';
import { AuthService, toAdminUserDto } from '../../../application/auth/auth.service.js';
import type { AppEnv } from '../../../infrastructure/config/env.js';
import type { DbClient } from '../../../infrastructure/db/client.js';
import { ADMIN_SESSION_COOKIE, buildRequireAdmin } from '../plugins/auth.js';
import { parseWithSchema, sendSuccess } from '../plugins/envelope.js';

export function registerAuthRoutes(app: FastifyInstance, deps: { db: DbClient; env: AppEnv }): void {
  const authService = new AuthService(deps.db);
  const requireAdmin = buildRequireAdmin(deps.db);

  app.post(
    '/api/v1/auth/login',
    {
      config: {
        rateLimit: {
          max: deps.env.NODE_ENV === 'test' ? 60 : 10,
          timeWindow: '1 minute',
        },
      },
    },
    async (req, reply) => {
    const body = parseWithSchema(LoginRequestSchema, req.body);
    const result = await authService.login(body, req.sanRequestId);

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
    reply.clearCookie(ADMIN_SESSION_COOKIE, { path: '/' });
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
        createdAt: admin.createdAt,
      }),
      200
    );
  });
}
