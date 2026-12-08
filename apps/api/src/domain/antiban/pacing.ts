export interface HumanDelayInput {
  readonly msgType: 'text' | 'media' | 'poll' | 'menu' | 'interactive';
  readonly textLength: number;
  readonly fastMode?: boolean;
  readonly randomFn?: () => number;
}

export interface HumanDelayPlan {
  readonly prePresenceJitterMs: number;
  readonly composingDurationMs: number;
  readonly totalDelayMs: number;
}

function clampRand(min: number, max: number, rand: number): number {
  const r = Math.min(0.999999, Math.max(0, rand));
  return Math.round(min + r * (max - min));
}

export function computeHumanDelays(input: HumanDelayInput): HumanDelayPlan {
  const rand = input.randomFn ?? Math.random;
  if (input.fastMode) {
    const pre = clampRand(1, 5, rand());
    const composing = clampRand(1, 5, rand());
    return { prePresenceJitterMs: pre, composingDurationMs: composing, totalDelayMs: pre + composing };
  }

  const prePresenceJitterMs = clampRand(400, 1800, rand());
  const baseComposing = input.msgType === 'text' ? Math.min(2500, 600 + input.textLength * 18) : 1400;
  const composingDurationMs = clampRand(600, Math.max(800, baseComposing), rand());

  return {
    prePresenceJitterMs,
    composingDurationMs,
    totalDelayMs: prePresenceJitterMs + composingDurationMs,
  };
}
