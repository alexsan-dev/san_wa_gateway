import type { ApiKeyScope } from '@san/contracts';

export interface AuthenticatedAdminContext {
  readonly adminUserId: string;
  readonly sessionId: string;
  readonly email: string;
  readonly role: string;
  readonly totpEnabled: boolean;
  readonly passwordChangedAt: Date | null;
  readonly createdAt: Date;
}

export interface AuthenticatedAppContext {
  readonly appId: string;
  readonly keyId: string;
  readonly appName: string;
  readonly scopes: readonly ApiKeyScope[];
}

export interface AuthenticatedPairingContext {
  readonly tokenId: string;
  readonly sessionId: string;
  readonly viewerId: string;
  readonly expiresAt: string;
}

declare module 'fastify' {
  interface FastifyRequest {
    sanRequestId: string;
    rawBody?: string;
    adminUser?: AuthenticatedAdminContext;
    apiApp?: AuthenticatedAppContext;
    pairingSession?: AuthenticatedPairingContext;
    idempotencyCacheKey?: string;
    idempotencyLockKey?: string;
    idempotencyHit?: boolean;
  }
}
