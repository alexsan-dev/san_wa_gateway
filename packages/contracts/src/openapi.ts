import { OpenApiGeneratorV31, OpenAPIRegistry } from '@asteasolutions/zod-to-openapi';
import YAML from 'yaml';
import { registerAdminPaths } from './openapi/register-admin-paths.js';
import { registerOpsPaths } from './openapi/register-ops-paths.js';
import { registerRuntimePaths } from './openapi/register-runtime-paths.js';
import { registerSecuritySystemPaths } from './openapi/register-security-system-paths.js';

export interface GeneratedOpenApiDocument {
  openapi: string;
  info: {
    title: string;
    version: string;
    description?: string;
  };
  servers?: Array<{ url: string; description?: string }>;
  paths?: Record<string, unknown>;
  components?: Record<string, unknown>;
}

export function buildOpenApiDocument(): GeneratedOpenApiDocument {
  const registry = new OpenAPIRegistry();

  registry.registerComponent('securitySchemes', 'adminCookie', {
    type: 'apiKey',
    in: 'cookie',
    name: 'san_admin_session',
  });
  registry.registerComponent('securitySchemes', 'pairingCookie', {
    type: 'apiKey',
    in: 'cookie',
    name: 'san_pair_session',
  });
  registry.registerComponent('securitySchemes', 'apiKeyBearer', {
    type: 'http',
    scheme: 'bearer',
  });

  registerAdminPaths(registry);
  registerSecuritySystemPaths(registry);
  registerRuntimePaths(registry);
  registerOpsPaths(registry);

  const generator = new OpenApiGeneratorV31(registry.definitions);
  return generator.generateDocument({
    openapi: '3.1.0',
    info: {
      title: 'SAN WhatsApp Gateway API',
      version: '1.0.0',
      description: 'Contract-first Control Plane and Messaging API (WAHA GOWS / Baileys / Meta Cloud).',
    },
    servers: [{ url: 'http://localhost:3333', description: 'Local Fastify Control Plane' }],
  }) as unknown as GeneratedOpenApiDocument;
}

export function buildOpenApiYaml(): string {
  const doc = buildOpenApiDocument();
  return YAML.stringify(doc, { sortMapEntries: false });
}
