import fs from 'node:fs';
import path from 'node:path';
import { execSync, spawnSync } from 'node:child_process';

const ROOT = process.cwd();

function runStep(label, cmd, args) {
  console.info(`\n[fitness] ${label}...`);
  const res = spawnSync(cmd, args, { cwd: ROOT, stdio: 'inherit', shell: false });
  if (res.status !== 0) {
    console.error(`[fitness] FAILED: ${label} (exit ${res.status ?? 1})`);
    process.exit(res.status ?? 1);
  }
}

function collectSourceFiles(dir, ignoreSubdirs = []) {
  if (!fs.existsSync(dir)) return [];
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (['node_modules', '.next', 'dist', 'drizzle'].includes(entry.name)) continue;
      if (ignoreSubdirs.some((ignored) => full.endsWith(ignored))) continue;
      results.push(...collectSourceFiles(full, ignoreSubdirs));
    } else if (/\.(ts|tsx)$/.test(entry.name) && !/\.(test|spec|d)\.(ts|tsx)$/.test(entry.name)) {
      results.push(full);
    }
  }
  return results;
}

function checkLineBudgets() {
  console.info('\n[fitness] Vérification budgets de lignes (<= 300 API/contracts, <= 220 UI)...');
  const violations = [];

  for (const file of collectSourceFiles(path.join(ROOT, 'apps/api/src'))) {
    const lines = fs.readFileSync(file, 'utf8').split('\n').length;
    if (lines > 300) violations.push(`${path.relative(ROOT, file)}: ${lines} lignes (> 300)`);
  }

  for (const file of collectSourceFiles(path.join(ROOT, 'packages/contracts/src'))) {
    const lines = fs.readFileSync(file, 'utf8').split('\n').length;
    if (lines > 300) violations.push(`${path.relative(ROOT, file)}: ${lines} lignes (> 300)`);
  }

  for (const file of collectSourceFiles(path.join(ROOT, 'apps/dashboard/src'), ['src/styles/tokens'])) {
    const lines = fs.readFileSync(file, 'utf8').split('\n').length;
    if (lines > 220) violations.push(`${path.relative(ROOT, file)}: ${lines} lignes (> 220)`);
  }

  if (violations.length > 0) {
    console.error('[fitness] Dépassement budget lignes :\n - ' + violations.join('\n - '));
    process.exit(1);
  }
  console.info('[fitness] Budgets de lignes respectés.');
}

function checkOpenApiDrift() {
  console.info('\n[fitness] Contrôle anti-dérive packages/contracts/openapi.yaml...');
  const yamlPath = path.join(ROOT, 'packages/contracts/openapi.yaml');
  if (!fs.existsSync(yamlPath)) {
    console.error('[fitness] packages/contracts/openapi.yaml introuvable.');
    process.exit(1);
  }
  const onDisk = fs.readFileSync(yamlPath, 'utf8');
  const generated = execSync(
    'pnpm exec tsx packages/contracts/src/generate-openapi.ts --stdout',
    { cwd: ROOT, encoding: 'utf8' }
  );
  if (onDisk !== generated) {
    console.error('[fitness] Dérive détectée dans packages/contracts/openapi.yaml. Exécutez: pnpm run contracts:generate');
    process.exit(1);
  }
  console.info('[fitness] packages/contracts/openapi.yaml synchronisé à 100 %.');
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
runStep('audit_magic_values', 'bash', [
  'infra/scripts/audit-magic-values.sh',
  'apps/dashboard/src',
]);
checkOpenApiDrift();

console.info('\n[fitness] Toutes les Architectural Fitness Functions sont AU VERT (exit 0).');
