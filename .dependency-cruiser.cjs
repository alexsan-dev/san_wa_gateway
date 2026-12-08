/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: 'no-circular',
      severity: 'error',
      comment: 'Zéro dépendance circulaire autorisée.',
      from: {},
      to: {
        circular: true,
      },
    },
    {
      name: 'domain-must-be-pure',
      severity: 'error',
      comment: 'apps/api/src/domain/ doit rester 100 % pur (0 import infra, HTTP, DB, BullMQ ou SDK WhatsApp).',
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
      comment: 'Aucun module hors adapters/whatsapp/ ne peut importer un adapter ou SDK WhatsApp concret.',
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
      comment: 'apps/dashboard ne doit jamais importer depuis apps/api (imports exclusifs depuis @san/contracts).',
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
      comment: 'packages/contracts doit rester autonome sans importer apps/.',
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
