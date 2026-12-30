import fs from 'node:fs';
import path from 'node:path';
import { execSync, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';

const ROOT = process.cwd();
const require = createRequire(import.meta.url);

function runStep(label, cmd, args) {
  console.info(`\n[fitness] ${label}...`);
  const res = spawnSync(cmd, args, { cwd: ROOT, stdio: 'inherit', shell: false });
  if (res.status !== 0) {
    console.error(`[fitness] FAILED: ${label} (exit ${res.status ?? 1})`);
    process.exit(res.status ?? 1);
  }
}

function collectFiles(dir, matchFn, ignoreDirs = new Set()) {
  if (!fs.existsSync(dir)) return [];
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (['node_modules', '.next', 'dist', 'drizzle', '.git'].includes(entry.name)) continue;
      if (ignoreDirs.has(entry.name) || ignoreDirs.has(path.relative(ROOT, full))) continue;
      results.push(...collectFiles(full, matchFn, ignoreDirs));
    } else if (matchFn(full, entry.name)) {
      results.push(full);
    }
  }
  return results;
}

function collectTsSourceFiles(dir, extraIgnores = []) {
  const ignore = new Set(extraIgnores);
  return collectFiles(
    dir,
    (_full, name) => /\.(ts|tsx)$/.test(name) && !/\.(test|spec|d)\.(ts|tsx)$/.test(name),
    ignore
  );
}

function checkLineBudgets() {
  console.info('\n[fitness] Checking file line budgets (<= 300 API/contracts, <= 220 UI)...');
  const violations = [];

  for (const file of collectTsSourceFiles(path.join(ROOT, 'apps/api/src'))) {
    const lines = fs.readFileSync(file, 'utf8').split('\n').length;
    if (lines > 300) violations.push(`${path.relative(ROOT, file)}: ${lines} lines (> 300)`);
  }

  for (const file of collectTsSourceFiles(path.join(ROOT, 'packages/contracts/src'))) {
    const lines = fs.readFileSync(file, 'utf8').split('\n').length;
    if (lines > 300) violations.push(`${path.relative(ROOT, file)}: ${lines} lines (> 300)`);
  }

  for (const file of collectTsSourceFiles(path.join(ROOT, 'apps/dashboard/src'), ['apps/dashboard/src/styles/tokens'])) {
    const lines = fs.readFileSync(file, 'utf8').split('\n').length;
    if (lines > 220) violations.push(`${path.relative(ROOT, file)}: ${lines} lines (> 220)`);
  }

  if (violations.length > 0) {
    console.error('[fitness] Line budget exceeded:\n - ' + violations.join('\n - '));
    process.exit(1);
  }
  console.info('[fitness] Line budgets passed.');
}

function checkOpenApiDrift() {
  console.info('\n[fitness] Checking packages/contracts/openapi.yaml zero-drift...');
  const yamlPath = path.join(ROOT, 'packages/contracts/openapi.yaml');
  if (!fs.existsSync(yamlPath)) {
    console.error('[fitness] Missing packages/contracts/openapi.yaml.');
    process.exit(1);
  }
  const onDisk = fs.readFileSync(yamlPath, 'utf8');
  const generated = execSync('pnpm exec tsx packages/contracts/src/generate-openapi.ts --stdout', {
    cwd: ROOT,
    encoding: 'utf8',
  });
  if (onDisk !== generated) {
    console.error('[fitness] Drift detected in packages/contracts/openapi.yaml. Run: pnpm run contracts:generate');
    process.exit(1);
  }
  console.info('[fitness] packages/contracts/openapi.yaml is 100% synchronized.');
}

function checkShellSyntax() {
  console.info('\n[fitness] Checking shell script syntax (bash -n)...');
  const requiredFiles = [
    'install.sh',
    'infra/vps/san-wa',
    'infra/vps/san-wa-deploy',
    'infra/vps/bootstrap-vps.sh',
  ];
  for (const rel of requiredFiles) {
    if (!fs.existsSync(path.join(ROOT, rel))) {
      console.error(`[fitness] Missing required shell script: ${rel}`);
      process.exit(1);
    }
  }
  const candidates = [
    ...requiredFiles.map((rel) => path.join(ROOT, rel)),
    ...collectFiles(path.join(ROOT, 'infra/scripts'), (_full, name) => name.endsWith('.sh')),
  ];

  for (const file of candidates) {
    const res = spawnSync('bash', ['-n', file], { cwd: ROOT, stdio: 'inherit', shell: false });
    if (res.status !== 0) {
      console.error(`[fitness] Shell syntax error in ${path.relative(ROOT, file)}`);
      process.exit(1);
    }
  }
  console.info(`[fitness] Verified shell syntax for ${candidates.length} script(s).`);
}

function checkComposeTopology() {
  console.info('\n[fitness] Checking Docker Compose YAML & profile topology...');
  const yamlLib = require(path.join(ROOT, 'packages/contracts/node_modules/yaml/dist/index.js'));
  const composeFiles = ['infra/docker-compose.yml', 'infra/docker-compose.dev.yml', 'infra/docker-compose.build.yml'];

  for (const rel of composeFiles) {
    const full = path.join(ROOT, rel);
    if (!fs.existsSync(full)) {
      console.error(`[fitness] Missing required Compose manifest: ${rel}`);
      process.exit(1);
    }
    try {
      const parsed = yamlLib.parse(fs.readFileSync(full, 'utf8'));
      if (!parsed || typeof parsed !== 'object' || !parsed.services) {
        throw new Error('Missing top-level services block');
      }
    } catch (err) {
      console.error(`[fitness] Invalid YAML in ${rel}:`, err instanceof Error ? err.message : String(err));
      process.exit(1);
    }
  }

  const prodCompose = yamlLib.parse(fs.readFileSync(path.join(ROOT, 'infra/docker-compose.yml'), 'utf8'));
  const services = prodCompose?.services ?? {};
  if (!Array.isArray(services.postgres?.profiles) || !services.postgres.profiles.includes('bundled-postgres')) {
    console.error('[fitness] infra/docker-compose.yml: postgres must belong to profile bundled-postgres');
    process.exit(1);
  }
  if (!Array.isArray(services.redis?.profiles) || !services.redis.profiles.includes('bundled-redis')) {
    console.error('[fitness] infra/docker-compose.yml: redis must belong to profile bundled-redis');
    process.exit(1);
  }
  for (const svcName of ['api', 'worker']) {
    const svc = services[svcName] ?? {};
    const env = svc.environment ?? {};
    if ('DATABASE_URL' in env || 'REDIS_URL' in env) {
      console.error(`[fitness] infra/docker-compose.yml: ${svcName}.environment must not hardcode DATABASE_URL or REDIS_URL`);
      process.exit(1);
    }
    const deps = svc.depends_on ?? {};
    if ('postgres' in deps || 'redis' in deps) {
      console.error(`[fitness] infra/docker-compose.yml: ${svcName}.depends_on must not block on profiled postgres/redis`);
      process.exit(1);
    }
  }
  const prodEnvTemplate = fs.readFileSync(path.join(ROOT, '.env.production.example'), 'utf8');
  if (!/^NEXT_PUBLIC_API_URL=""$/m.test(prodEnvTemplate)) {
    console.error('[fitness] .env.production.example must set NEXT_PUBLIC_API_URL="" for portable GHCR images.');
    process.exit(1);
  }
  if (!fs.existsSync(path.join(ROOT, 'san-wa.conf.example'))) {
    console.error('[fitness] Missing root reference config san-wa.conf.example.');
    process.exit(1);
  }
  console.info('[fitness] Compose topology validation passed.');
}

function checkI18nParity() {
  const enDir = path.join(ROOT, 'apps/dashboard/src/i18n/en');
  const frDir = path.join(ROOT, 'apps/dashboard/src/i18n/fr');
  if (!fs.existsSync(enDir) || !fs.existsSync(frDir)) {
    console.error('[fitness] Missing required i18n directories under apps/dashboard/src/i18n/{en,fr}.');
    process.exit(1);
  }

  console.info('\n[fitness] Checking EN/FR i18n dictionary key parity...');
  const script = `
    import en from './apps/dashboard/src/i18n/en/index.ts';
    import fr from './apps/dashboard/src/i18n/fr/index.ts';
    function flatten(obj, prefix = '') {
      const keys = [];
      for (const [k, v] of Object.entries(obj)) {
        const key = prefix ? prefix + '.' + k : k;
        if (v && typeof v === 'object' && !Array.isArray(v)) {
          keys.push(...flatten(v, key));
        } else {
          keys.push(key);
        }
      }
      return keys.sort();
    }
    const enKeys = flatten(en);
    const frKeys = flatten(fr);
    const enSet = new Set(enKeys);
    const frSet = new Set(frKeys);
    const missingFr = enKeys.filter((k) => !frSet.has(k));
    const extraFr = frKeys.filter((k) => !enSet.has(k));
    if (missingFr.length || extraFr.length) {
      console.error('Missing in FR:', missingFr);
      console.error('Extra in FR:', extraFr);
      process.exit(1);
    }
    console.info('[fitness] i18n parity OK (' + enKeys.length + ' keys).');
  `;
  const res = spawnSync('pnpm', ['exec', 'tsx', '-e', script], { cwd: ROOT, stdio: 'inherit', shell: false });
  if (res.status !== 0) {
    console.error('[fitness] FAILED: EN/FR i18n key parity mismatch.');
    process.exit(1);
  }
}

function checkOssAntiLeakAndEnglishHygiene() {
  console.info('\n[fitness] Checking public OSS anti-leak and English-only hygiene...');
  const forbiddenPatterns = [
    { label: 'Private VPS IP', regex: /\b31\.220\.78\.53\b/ },
    // The SAN Series brand domain signature is allowed ONLY inside logos/ (see exemption below).
    { label: 'Private VPS/Mail domain', regex: /\balexsan\.pro\b/i, exemptPrefix: 'logos/' },
    { label: 'Private deploy user', regex: /\balexsan-san-wa\b/ },
    { label: 'Machine-local path', regex: /\/home\/alexsan-dev\/|\/Users\/[A-Za-z0-9_-]+\/|file:\/\/\/[A-Za-z0-9_~-]/ },
  ];

  const trackedRaw = execSync('git ls-files', { cwd: ROOT, encoding: 'utf8' });
  const scannedPublicDirs = [
    ...collectFiles(path.join(ROOT, 'bin'), () => true),
    ...collectFiles(path.join(ROOT, 'docs'), () => true),
    ...collectFiles(path.join(ROOT, 'infra'), () => true),
    ...collectFiles(path.join(ROOT, '.github'), () => true),
    ...collectFiles(path.join(ROOT, 'logos'), () => true),
  ].map((full) => path.relative(ROOT, full));
  const extraPublicFiles = ['install.sh', 'san-wa.conf.example', 'AGENTS.md']
    .filter((f) => fs.existsSync(path.join(ROOT, f)));
  const publicFiles = Array.from(
    new Set([...trackedRaw.split('\n').filter(Boolean), ...scannedPublicDirs, ...extraPublicFiles])
  );

  const leakViolations = [];
  for (const rel of publicFiles) {
    if (rel.startsWith('.agents/') || rel.startsWith('roadmaps/') || rel.startsWith('design/')) continue;
    const full = path.join(ROOT, rel);
    if (!fs.existsSync(full) || fs.statSync(full).isDirectory()) continue;
    if (/\.(png|jpg|jpeg|gif|webp|ico|woff2?|ttf|pdf|dump)$/i.test(rel)) continue;
    const content = fs.readFileSync(full, 'utf8');
    for (const pat of forbiddenPatterns) {
      if (pat.exemptPrefix && rel.startsWith(pat.exemptPrefix)) continue;
      if (pat.regex.test(content)) {
        leakViolations.push(`${rel}: matched ${pat.label}`);
      }
    }
  }
  if (leakViolations.length > 0) {
    console.error('[fitness] Public OSS leak detected:\n - ' + leakViolations.join('\n - '));
    process.exit(1);
  }

  const frenchAccentRe = /[\u00e9\u00e8\u00ea\u00eb\u00e0\u00e2\u00e4\u00ee\u00ef\u00f4\u00f6\u00f9\u00fb\u00fc\u00e7\u00c9\u00c8\u00ca\u00cb\u00c0\u00c2\u00c4\u00ce\u00cf\u00d4\u00d6\u00d9\u00db\u00dc\u00c7\u0153\u0152\u00ab\u00bb]/;
  const englishTargets = [
    path.join(ROOT, 'packages/contracts/src'),
    path.join(ROOT, 'apps/api/src'),
    path.join(ROOT, 'apps/dashboard/src'),
    path.join(ROOT, 'bin'),
    path.join(ROOT, 'install.sh'),
    path.join(ROOT, 'san-wa.conf.example'),
    path.join(ROOT, 'AGENTS.md'),
    path.join(ROOT, 'infra'),
    path.join(ROOT, '.github'),
    path.join(ROOT, 'logos'),
    path.join(ROOT, 'README.md'),
    path.join(ROOT, 'docs'),
    path.join(ROOT, 'e2e'),
    path.join(ROOT, 'CONTRIBUTING.md'),
    path.join(ROOT, 'SECURITY.md'),
    path.join(ROOT, 'CHANGELOG.md'),
    path.join(ROOT, '.env.example'),
    path.join(ROOT, '.env.production.example'),
  ];
  const frenchViolations = [];
  for (const target of englishTargets) {
    const files = fs.statSync(target).isDirectory()
      ? collectFiles(target, (_full, name) => /\.(ts|tsx|js|mjs|sh|yml|yaml|md|conf|template|svg)$/.test(name) || !name.includes('.'))
      : [target];
    for (const file of files) {
      const rel = path.relative(ROOT, file);
      if (rel.includes('i18n/fr/')) continue;
      // French mirrors (README.fr.md, docs/*.fr.md) are intentionally non-English.
      if (/(?:^|\/)[^/]+\.fr\.md$/.test(rel)) continue;
      const lines = fs.readFileSync(file, 'utf8').split('\n');
      lines.forEach((line, idx) => {
        if (frenchAccentRe.test(line)) {
          frenchViolations.push(`${rel}:${idx + 1}: non-English text (${line.trim().slice(0, 80)})`);
        }
      });
    }
  }
  if (frenchViolations.length > 0) {
    console.error('[fitness] Non-English text detected outside src/i18n/fr/:\n - ' + frenchViolations.slice(0, 20).join('\n - '));
    process.exit(1);
  }
  console.info('[fitness] Public OSS anti-leak and English checks passed.');
}

function checkSecurityInvariants() {
  console.info('\n[fitness] Checking security & Compose hardening invariants...');
  const violations = [];

  for (const file of collectTsSourceFiles(path.join(ROOT, 'apps/api/src'))) {
    const content = fs.readFileSync(file, 'utf8');
    if (/\btrustProxy\s*:\s*true\b/.test(content)) {
      violations.push(`${path.relative(ROOT, file)}: literal trustProxy: true is forbidden`);
    }
  }

  for (const file of collectTsSourceFiles(path.join(ROOT, 'packages/contracts/src/schemas'))) {
    const lines = fs.readFileSync(file, 'utf8').split('\n');
    lines.forEach((line, idx) => {
      if (/\b(webhookUrl|mediaUrl|proxyUrl|url)\s*:\s*z\.string\(\)\.url\(/.test(line)) {
        violations.push(`${path.relative(ROOT, file)}:${idx + 1}: bare z.string().url() on egress field`);
      }
    });
  }

  const outboundWorkerPath = path.join(ROOT, 'apps/api/src/infrastructure/workers/outbound.worker.ts');
  if (fs.existsSync(outboundWorkerPath)) {
    const ow = fs.readFileSync(outboundWorkerPath, 'utf8');
    if (/throw\s+new\s+Error\([^)]*Warm-up daily cap reached/.test(ow)) {
      violations.push('outbound.worker.ts: must defer warm-up cap via DelayedError instead of throwing');
    }
  }

  const yamlLib = require(path.join(ROOT, 'packages/contracts/node_modules/yaml/dist/index.js'));
  const prodCompose = yamlLib.parse(fs.readFileSync(path.join(ROOT, 'infra/docker-compose.yml'), 'utf8'));
  const services = prodCompose?.services ?? {};
  for (const [svcName, svc] of Object.entries(services)) {
    const img = String(svc?.image ?? '');
    if (/:gows\b/.test(img) && !/@sha256:/.test(img)) {
      violations.push(`infra/docker-compose.yml: ${svcName}.image uses unpinned :gows tag (${img})`);
    }
    if (/:latest\b/.test(img) && !img.includes('${IMAGE_TAG')) {
      violations.push(`infra/docker-compose.yml: ${svcName}.image uses unpinned :latest tag (${img})`);
    }
    if (['api', 'worker', 'dashboard', 'proxy'].includes(svcName)) {
      if (!svc?.healthcheck) {
        violations.push(`infra/docker-compose.yml: ${svcName} is missing healthcheck`);
      }
      const logOpts = svc?.logging?.options ?? {};
      if (!logOpts['max-size'] || !logOpts['max-file']) {
        violations.push(`infra/docker-compose.yml: ${svcName} is missing logging max-size/max-file`);
      }
    }
  }

  const wahaNets = new Set(Array.isArray(services.waha?.networks) ? services.waha.networks : []);
  const pgNets = new Set(Array.isArray(services.postgres?.networks) ? services.postgres.networks : []);
  const redisNets = new Set(Array.isArray(services.redis?.networks) ? services.redis.networks : []);
  for (const net of wahaNets) {
    if (pgNets.has(net) || redisNets.has(net)) {
      violations.push(`infra/docker-compose.yml: waha shares network '${net}' with postgres/redis`);
    }
  }

  if (violations.length > 0) {
    console.error('[fitness] Security invariants failed:\n - ' + violations.join('\n - '));
    process.exit(1);
  }
  console.info('[fitness] Security & Compose hardening invariants passed.');
}

runStep('dependency-cruiser', 'pnpm', [
  'exec',
  'depcruise',
  '--config',
  '.dependency-cruiser.cjs',
  'packages/contracts/src',
  'apps/api/src',
  'apps/dashboard/src',
]);

runStep('madge --circular', 'pnpm', [
  'exec',
  'madge',
  '--circular',
  '--extensions',
  'ts,tsx',
  '--ts-config',
  'tsconfig.base.json',
  'packages/contracts/src',
  'apps/api/src',
  'apps/dashboard/src',
]);

checkLineBudgets();
runStep('audit_magic_values', 'bash', ['infra/scripts/audit-magic-values.sh', 'apps/dashboard/src']);
checkOpenApiDrift();
checkShellSyntax();
checkComposeTopology();
checkSecurityInvariants();
checkI18nParity();
checkOssAntiLeakAndEnglishHygiene();

console.info('\n[fitness] All Architectural Fitness Functions PASSED (exit 0).');
