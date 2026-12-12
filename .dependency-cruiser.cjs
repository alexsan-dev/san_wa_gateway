/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: 'no-circular',
      severity: 'error',
      comment: 'Circular dependencies are forbidden.',
      from: {},
      to: {
        circular: true,
      },
    },
    {
      name: 'domain-must-be-pure',
      severity: 'error',
      comment: 'apps/api/src/domain/ must remain 100% pure (zero infra, HTTP, DB, BullMQ, or WhatsApp SDK imports).',
      from: {
        path: '^apps/api/src/domain/',
      },
      to: {
        path: [
          '^apps/api/src/(application|infrastructure|interfaces)/',
          'node_modules/(fastify|drizzle-orm|pg|ioredis|bullmq|argon2|pino|@whiskeysockets/baileys)',
        ],
      },
    },
    {
      name: 'wa-adapters-isolated',
      severity: 'error',
      comment: 'No module outside adapters/whatsapp/ may import concrete WhatsApp adapters or SDKs.',
      from: {
        pathNot: '^apps/api/src/infrastructure/adapters/whatsapp/',
      },
      to: {
        path: [
          '^apps/api/src/infrastructure/adapters/whatsapp/.*\\.adapter\\.(ts|js)$',
          'node_modules/@whiskeysockets/baileys',
        ],
      },
    },
    {
      name: 'dashboard-isolated-from-api',
      severity: 'error',
      comment: 'apps/dashboard must never import from apps/api (import shared types exclusively from @san/contracts).',
      from: {
        path: '^apps/dashboard/',
      },
      to: {
        path: '^apps/api/',
      },
    },
    {
      name: 'contracts-self-contained',
      severity: 'error',
      comment: 'packages/contracts must remain self-contained without importing apps/.',
      from: {
        path: '^packages/contracts/',
      },
      to: {
        path: '^apps/',
      },
    },
  ],
  options: {
    doNotFollow: {
      path: ['node_modules', '\\.next', 'dist'],
    },
    tsPreCompilationDeps: true,
    tsConfig: {
      fileName: 'tsconfig.base.json',
    },
    enhancedResolveOptions: {
      exportsFields: ['exports'],
      conditionNames: ['types', 'import', 'require', 'default'],
      extensions: ['.ts', '.tsx', '.d.ts', '.js', '.jsx', '.mjs'],
    },
  },
};
