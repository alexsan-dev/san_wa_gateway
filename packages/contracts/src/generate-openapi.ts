import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildOpenApiYaml } from './openapi.js';

const yaml = buildOpenApiYaml();
if (process.argv.includes('--stdout')) {
  process.stdout.write(yaml);
} else {
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const outPath = path.resolve(__dirname, '../openapi.yaml');
  fs.writeFileSync(outPath, yaml, 'utf8');
  console.info(`[contracts] OpenAPI 3.1 generated -> ${outPath}`);
}
