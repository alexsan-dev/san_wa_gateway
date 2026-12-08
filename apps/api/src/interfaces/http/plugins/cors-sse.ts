export function buildAllowedOrigins(dashboardUrl: string, nodeEnv?: string): string[] {
  const base = dashboardUrl.replace(/\/$/, '');
  if (nodeEnv === 'production') {
    return [base];
  }
  return Array.from(new Set([base, 'http://localhost:3000', 'http://127.0.0.1:3000']));
}

export function buildSseCorsHeaders(
  originHeader: string | undefined,
  dashboardUrl: string,
  nodeEnv?: string
): Record<string, string> {
  if (!originHeader) return {};
  const allowedOrigins = new Set(buildAllowedOrigins(dashboardUrl, nodeEnv));
  if (!allowedOrigins.has(originHeader)) {
    return {};
  }
  return {
    'Access-Control-Allow-Origin': originHeader,
    'Access-Control-Allow-Credentials': 'true',
    Vary: 'Origin',
  };
}
