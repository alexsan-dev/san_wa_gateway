/**
 * Actionable fatal diagnostics: `[ERR_CODE] message -> Fix -> Docs` (see docs/TROUBLESHOOTING.md).
 * Zero dependencies so it is safe to use from any entry point (API, worker, db scripts).
 */
const DOCS_BASE_URL =
  'https://github.com/alexsan-dev/san_wa_gateway/blob/main/docs/TROUBLESHOOTING.md';

export interface DiagnosticOptions {
  code: string;
  message: string;
  fix: string;
  anchor: string;
}

export function buildTroubleshootingUrl(anchor: string): string {
  return `${DOCS_BASE_URL}#${anchor.replace(/^#/, '')}`;
}

export function formatDiagnostic(opts: DiagnosticOptions): string {
  return [
    `[${opts.code}] ${opts.message}`,
    `-> Fix: ${opts.fix}`,
    `-> Docs: ${buildTroubleshootingUrl(opts.anchor)}`,
  ].join('\n');
}

export function failWithDiagnostic(opts: DiagnosticOptions, cause?: unknown): never {
  if (cause !== undefined) {
    console.error(cause instanceof Error ? cause.message : String(cause));
  }
  console.error(formatDiagnostic(opts));
  process.exit(1);
}

/** Maps well-known Node.js errors to a specific diagnostic, else uses the fallback. */
export function diagnoseStartupError(err: unknown, fallback: DiagnosticOptions): DiagnosticOptions {
  const code = (err as { code?: unknown } | null)?.code;
  const msg = err instanceof Error ? err.message : String(err ?? '');
  if (msg.includes('ERR_INSECURE_PROD_DEFAULTS')) {
    return {
      code: 'ERR_INSECURE_PROD_DEFAULTS',
      message: 'Refusing to start in production with development default secrets.',
      fix: 'Generate unique values in shared/.env (or re-run sudo ./install.sh --reset-env) and restart.',
      anchor: 'err-insecure-prod-defaults',
    };
  }
  if (code === 'EADDRINUSE') {
    return {
      code: 'ERR_PORT_IN_USE',
      message: 'The configured listen port is already bound.',
      fix: 'Stop the conflicting process (ss -tulpn) or change API_PORT in .env, then restart.',
      anchor: 'err-port-in-use',
    };
  }
  return fallback;
}
