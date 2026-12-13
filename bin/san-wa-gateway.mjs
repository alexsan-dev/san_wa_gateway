#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PKG_ROOT = path.resolve(__dirname, '..');
const INSTALL_SCRIPT = path.join(PKG_ROOT, 'install.sh');
const PKG_JSON_PATH = path.join(PKG_ROOT, 'package.json');

// Inlined diagnostic helper (this CLI must stay self-contained in the npm tarball).
const DOCS_URL = 'https://github.com/alexsan-dev/san_wa_gateway/blob/main/docs/TROUBLESHOOTING.md';

function failWithDiagnostic({ code, message, fix, anchor, extra = [] }) {
  console.error(`[${code}] ${message}`);
  for (const line of extra) console.error(line);
  console.error(`-> Fix: ${fix}`);
  console.error(`-> Docs: ${DOCS_URL}#${anchor}`);
  process.exit(1);
}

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
    failWithDiagnostic({
      code: 'ERR_WINDOWS_UNSUPPORTED',
      message: `Live server installation requires Debian/Ubuntu Linux (detected: ${process.platform}).`,
      fix: 'Run on a Linux server, or use --dry-run (inside WSL2 on Windows) to preview the configuration.',
      anchor: 'err-windows-unsupported',
    });
  }
  if (typeof process.getuid === 'function' && process.getuid() !== 0) {
    const quoted = forwardedArgs.join(' ');
    const suffix = quoted ? ` ${quoted}` : '';
    failWithDiagnostic({
      code: 'ERR_ROOT_REQUIRED',
      message: 'Live server installation must run as root.',
      extra: [
        `Run: sudo npx @alexsan-dev/san-wa-gateway${suffix}`,
        `If Node.js is managed via nvm/fnm: sudo env "PATH=$PATH" npx @alexsan-dev/san-wa-gateway${suffix}`,
      ],
      fix: 'Re-run the command with sudo (preserve PATH when Node.js comes from nvm/fnm).',
      anchor: 'err-root-required',
    });
  }
}

if (!fs.existsSync(INSTALL_SCRIPT)) {
  failWithDiagnostic({
    code: 'ERR_INSTALLER_MISSING',
    message: `Missing installer script at ${INSTALL_SCRIPT}`,
    fix: 'Reinstall the package (npx @alexsan-dev/san-wa-gateway@latest) or clone the repository and run sudo ./install.sh.',
    anchor: 'err-installer-missing',
  });
}

const result = spawnSync('bash', [INSTALL_SCRIPT, ...forwardedArgs], {
  stdio: 'inherit',
  cwd: PKG_ROOT,
  env: { ...process.env, SAN_WA_INVOKED_VIA: 'npx' },
});

if (result.error) {
  failWithDiagnostic({
    code: 'ERR_INSTALLER_LAUNCH',
    message: `Failed to launch installer: ${result.error.message}`,
    fix: 'Ensure bash is installed and available in PATH, then retry.',
    anchor: 'err-installer-launch',
  });
}

process.exit(result.status ?? 1);
