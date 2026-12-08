export interface ProviderErrorEvaluation {
  readonly isTimelock463: boolean;
  readonly retryable: boolean;
  readonly cooldownSeconds: number;
  readonly timelockUntil: Date | null;
  readonly reason: string;
}

const DEFAULT_TIMELOCK_463_SECONDS = 86_400;

export function evaluateProviderError(
  err: unknown,
  now: Date = new Date(),
  cooldownSeconds: number = DEFAULT_TIMELOCK_463_SECONDS
): ProviderErrorEvaluation {
  const message = err instanceof Error ? err.message : String(err ?? 'Unknown provider error');
  const statusCode =
    typeof err === 'object' && err !== null && 'statusCode' in err
      ? Number((err as { statusCode?: unknown }).statusCode)
      : undefined;
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code)
      : undefined;

  const is463 =
    statusCode === 463 ||
    code === 'SESSION_TIMELOCK_463' ||
    code === '463' ||
    /\b463\b|timelock/i.test(message);

  if (is463) {
    return {
      isTimelock463: true,
      retryable: false,
      cooldownSeconds,
      timelockUntil: new Date(now.getTime() + cooldownSeconds * 1000),
      reason: message,
    };
  }

  const transient =
    statusCode === 429 ||
    (statusCode !== undefined && statusCode >= 500) ||
    /ECONNREFUSED|ECONNRESET|ETIMEDOUT|fetch failed|network/i.test(message);

  return {
    isTimelock463: false,
    retryable: transient,
    cooldownSeconds: 0,
    timelockUntil: null,
    reason: message,
  };
}
