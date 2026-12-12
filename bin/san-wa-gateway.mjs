#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PKG_ROOT = path.resolve(__dirname, '..');
const INSTALL_SCRIPT = path.join(PKG_ROOT, 'install.sh');
const PKG_JSON_PATH = path.join(PKG_ROOT, 'package.json');

const pkg = JSON.parse(fs.readFileSync(PKG_JSON_PATH, 'utf8'));
const args = process.argv.slice(2);

if (args[0] === '--version' || args[0] === '-v' || args[0] === 'version') {
  console.log(`${pkg.name} v${pkg.version}`);
  process.exit(0);
}

const forwardedArgs = args[0] === 'install' ? args.slice(1) : args;

if (
  forwardedArgs[0] === 'help' ||
  forwardedArgs.includes('--help') ||
  forwardedArgs.includes('-h')
) {
  const res = spawnSync('bash', [INSTALL_SCRIPT, '--help'], {
    stdio: 'inherit',
    cwd: PKG_ROOT,
    env: { ...process.env, SAN_WA_INVOKED_VIA: 'npx' },
  });
  process.exit(res.status ?? 1);
}

const isDryRun = forwardedArgs.includes('--dry-run');

if (!isDryRun) {
  if (process.platform !== 'linux') {
    console.error(
      `[san-wa-gateway] ERROR: Live server installation requires Debian/Ubuntu Linux (detected: ${process.platform}). Use --dry-run to preview config locally.`
    );
    process.exit(1);
  }
  if (typeof process.getuid === 'function' && process.getuid() !== 0) {
    const quoted = forwardedArgs.join(' ');
    const suffix = quoted ? ` ${quoted}` : '';
    console.error('[san-wa-gateway] ERROR: Live server installation must run as root.');
    console.error(`Run: sudo npx @alexsan-dev/san-wa-gateway${suffix}`);
    console.error(
      `If Node.js is managed via nvm/fnm: sudo env "PATH=$PATH" npx @alexsan-dev/san-wa-gateway${suffix}`
    );
    process.exit(1);
  }
}

if (!fs.existsSync(INSTALL_SCRIPT)) {
  console.error(`[san-wa-gateway] ERROR: Missing installer script at ${INSTALL_SCRIPT}`);
  process.exit(1);
}

const result = spawnSync('bash', [INSTALL_SCRIPT, ...forwardedArgs], {
  stdio: 'inherit',
  cwd: PKG_ROOT,
  env: { ...process.env, SAN_WA_INVOKED_VIA: 'npx' },
});

if (result.error) {
  console.error(`[san-wa-gateway] ERROR: Failed to launch installer: ${result.error.message}`);
  process.exit(1);
}

process.exit(result.status ?? 1);
