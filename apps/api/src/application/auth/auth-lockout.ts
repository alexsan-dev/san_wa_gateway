import type { Redis } from 'ioredis';
import { schema, type DbClient } from '../../infrastructure/db/client.js';
import { AppError } from '../../interfaces/http/errors/app-error.js';

const ATOMIC_INCR_EXPIRE_LUA = `
local count = redis.call('INCR', KEYS[1])
if count == 1 then
  redis.call('EXPIRE', KEYS[1], ARGV[1])
end
return count
`;

export interface AuthLockoutOptions {
  readonly maxAttempts: number;
  readonly windowSeconds: number;
}

export class AuthLockoutGuard {
  private readonly maxAttempts: number;
  private readonly windowSeconds: number;

  constructor(
    private readonly redis: Redis,
    options: AuthLockoutOptions = { maxAttempts: 5, windowSeconds: 900 }
  ) {
    this.maxAttempts = options.maxAttempts;
    this.windowSeconds = options.windowSeconds;
  }

  private key(scope: string, subject: string): string {
    return `auth:lock:${scope}:${subject.trim().toLowerCase()}`;
  }

  async assertNotLocked(scope: string, subject: string): Promise<void> {
    const raw = await this.redis.get(this.key(scope, subject));
    const attempts = raw ? Number(raw) : 0;
    if (attempts >= this.maxAttempts) {
      throw new AppError(
        'ACCOUNT_LOCKED',
        'Account temporarily locked due to repeated failed attempts. Try again later.'
      );
    }
  }

  async recordFailure(
    scope: string,
    subject: string,
    db: DbClient,
    auditMeta: { readonly actorId: string; readonly requestId: string; readonly ipAddress?: string | null }
  ): Promise<number> {
    const k = this.key(scope, subject);
    const count = Number(
      await this.redis.eval(ATOMIC_INCR_EXPIRE_LUA, 1, k, String(this.windowSeconds))
    );
    if (count === this.maxAttempts) {
      await db
        .insert(schema.auditLogs)
        .values({
          actorType: 'system',
          actorId: 'auth_lockout',
          action: 'ADMIN_ACCOUNT_LOCKED',
          targetType: 'admin_user',
          targetId: auditMeta.actorId,
          requestId: auditMeta.requestId,
          meta: {
            scope,
            attempts: count,
            windowSeconds: this.windowSeconds,
            ipAddress: auditMeta.ipAddress ?? null,
          },
        })
        .catch(() => {});
    }
    return count;
  }

  async clearFailures(scope: string, subject: string): Promise<void> {
    await this.redis.del(this.key(scope, subject));
  }
}
