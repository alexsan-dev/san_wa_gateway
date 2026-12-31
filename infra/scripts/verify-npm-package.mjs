import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const ROOT = process.cwd();
const skipFitness = process.argv.includes('--skip-fitness');

function fail(message) {
  console.error(`[verify-npm] ERROR: ${message}`);
  process.exit(1);
}

function readJson(relPath) {
  const fullPath = path.join(ROOT, relPath);
  if (!fs.existsSync(fullPath)) fail(`Missing JSON file: ${relPath}`);
  return JSON.parse(fs.readFileSync(fullPath, 'utf8'));
}

console.info('[verify-npm] Checking root package.json metadata...');
const rootPkg = readJson('package.json');

if (rootPkg.name !== '@alexsan-dev/san-wa-gateway') {
  fail(`Root package name must be "@alexsan-dev/san-wa-gateway" (found: ${rootPkg.name}).`);
}
if (rootPkg.private === true) {
  fail('Root package.json must not have "private": true.');
}
if (rootPkg.publishConfig?.access !== 'public') {
  fail('Root package.json must set "publishConfig.access" to "public".');
}
if (rootPkg.license !== 'MIT') {
  fail(`Root package.json license must be "MIT" (found: ${rootPkg.license}).`);
}
if (rootPkg.bin?.['san-wa-gateway'] !== 'bin/san-wa-gateway.mjs') {
  fail('Root package.json must expose bin["san-wa-gateway"] = "bin/san-wa-gateway.mjs".');
}
if (rootPkg.dependencies && Object.keys(rootPkg.dependencies).length > 0) {
  fail('Root package.json must have zero runtime "dependencies" so npx installs cleanly.');
}

const binPath = path.join(ROOT, 'bin/san-wa-gateway.mjs');
if (!fs.existsSync(binPath)) {
  fail('Missing CLI entrypoint: bin/san-wa-gateway.mjs');
}
const binMode = fs.statSync(binPath).mode;
if ((binMode & 0o111) === 0) {
  fail('bin/san-wa-gateway.mjs must have executable permission bits set (chmod +x).');
}

const expectedVersion = rootPkg.version;
if (!expectedVersion || !/^\d+\.\d+\.\d+/.test(expectedVersion)) {
  fail(`Invalid root version: ${expectedVersion}`);
}

console.info(`[verify-npm] Checking version alignment (${expectedVersion})...`);
for (const workspacePkgPath of [
  'packages/contracts/package.json',
  'apps/api/package.json',
  'apps/dashboard/package.json',
]) {
  const wsPkg = readJson(workspacePkgPath);
  if (wsPkg.version !== expectedVersion) {
    fail(`${workspacePkgPath} version (${wsPkg.version}) != root version (${expectedVersion}).`);
  }
}

const sanWaCli = fs.readFileSync(path.join(ROOT, 'infra/vps/san-wa'), 'utf8');
const sanWaMatch = sanWaCli.match(/^SAN_WA_VERSION="([^"]+)"/m);
if (!sanWaMatch || sanWaMatch[1] !== expectedVersion) {
  fail(
    `infra/vps/san-wa SAN_WA_VERSION (${sanWaMatch?.[1] ?? 'missing'}) != root version (${expectedVersion}).`
  );
}

const releaseNotes = fs.readFileSync(
  path.join(ROOT, 'apps/api/src/application/system/release-notes.ts'),
  'utf8'
);
const gatewayVerMatch = releaseNotes.match(/export const GATEWAY_VERSION = '([^']+)';/);
if (!gatewayVerMatch || gatewayVerMatch[1] !== expectedVersion) {
  fail(
    `apps/api/src/application/system/release-notes.ts GATEWAY_VERSION (${gatewayVerMatch?.[1] ?? 'missing'}) != root version (${expectedVersion}).`
  );
}

console.info('[verify-npm] Inspecting tarball contents via npm pack --dry-run --json...');
const packRes = spawnSync('npm', ['pack', '--dry-run', '--json', '--loglevel=silent'], {
  cwd: ROOT,
  encoding: 'utf8',
  maxBuffer: 10 * 1024 * 1024,
  shell: false,
});

if (packRes.status !== 0) {
  console.error(packRes.stderr);
  fail(`npm pack --dry-run --json failed with exit ${packRes.status ?? 1}.`);
}

let packInfo;
try {
  const parsed = JSON.parse(packRes.stdout);
  packInfo = Array.isArray(parsed) ? parsed[0] : parsed;
} catch (err) {
  fail(`Failed to parse npm pack JSON output: ${err instanceof Error ? err.message : String(err)}`);
}

if (!packInfo || !Array.isArray(packInfo.files)) {
  fail('Unexpected npm pack --dry-run --json payload (missing files array).');
}

const packagedPaths = packInfo.files.map((entry) =>
  String(entry.path).replace(/\\/g, '/').replace(/^\.\//, '')
);
const fileSet = new Set(packagedPaths);

const requiredPaths = [
  'package.json',
  'bin/san-wa-gateway.mjs',
  'install.sh',
  '.env.production.example',
  'san-wa.conf.example',
  '.dockerignore',
  'infra/docker/pnpm-lock.snapshot.yaml',
  'pnpm-workspace.yaml',
  'tsconfig.base.json',
  'README.md',
  'LICENSE',
  'CHANGELOG.md',
  'infra/docker-compose.yml',
  'infra/docker-compose.build.yml',
  'infra/docker/Dockerfile.api',
  'infra/docker/Dockerfile.dashboard',
  'infra/nginx/default.conf',
  'infra/vps/san-wa',
  'infra/proxy-templates/cloudpanel-vhost-snippet.conf',
  'packages/contracts/package.json',
  'packages/contracts/openapi.yaml',
  'apps/api/package.json',
  'apps/api/drizzle/meta/_journal.json',
  'apps/dashboard/package.json',
  'apps/dashboard/next.config.ts',
];

const missingRequired = requiredPaths.filter((p) => !fileSet.has(p));
if (missingRequired.length > 0) {
  fail(`Missing required files in npm tarball:\n - ${missingRequired.join('\n - ')}`);
}

const forbiddenPatterns = [
  { label: 'Secret or local .env file', regex: /(^|\/)\.env($|\.(?!production\.example$))/ },
  { label: 'Deploy secret file', regex: /\.env\.deploy$/ },
  { label: 'Dev/test/AI directory', regex: /^(\.agents|roadmaps|design|e2e|bruno|test-results|playwright-report)\// },
  { label: 'Build/cache/test artifacts', regex: /(^|\/)(node_modules|\.next|dist|__tests__)\// },
  { label: 'Unit/E2E test file', regex: /\.(test|spec)\.(ts|tsx|js|mjs)$/ },
  { label: 'TypeScript build cache', regex: /\.tsbuildinfo$/ },
];

const forbiddenHits = [];
for (const filePath of packagedPaths) {
  for (const pat of forbiddenPatterns) {
    if (pat.regex.test(filePath)) {
      forbiddenHits.push(`${filePath} (${pat.label})`);
    }
  }
}
if (forbiddenHits.length > 0) {
  fail(`Forbidden files included in npm tarball:\n - ${forbiddenHits.join('\n - ')}`);
}

if (!skipFitness) {
  console.info('[verify-npm] Running full architectural fitness gate...');
  const fitRes = spawnSync('node', ['infra/scripts/run-fitness.mjs'], {
    cwd: ROOT,
    stdio: 'inherit',
    shell: false,
  });
  if (fitRes.status !== 0) {
    fail(`Fitness suite failed with exit ${fitRes.status ?? 1}.`);
  }
}

const packedKb = ((packInfo.size ?? 0) / 1024).toFixed(1);
const unpackedKb = ((packInfo.unpackedSize ?? 0) / 1024).toFixed(1);
console.info(
  `[verify-npm] OK: ${packInfo.name}@${packInfo.version} (${packagedPaths.length} files, ${packedKb} KB packed / ${unpackedKb} KB unpacked)`
);
