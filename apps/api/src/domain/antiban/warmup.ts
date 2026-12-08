const MS_PER_DAY = 86_400_000;

export function getWarmupDayNumber(warmupStartedAt: Date | null, now: Date = new Date()): number {
  if (!warmupStartedAt) return 1;
  const elapsedMs = Math.max(0, now.getTime() - warmupStartedAt.getTime());
  return Math.floor(elapsedMs / MS_PER_DAY) + 1;
}

export function computeWarmupDailyCap(warmupStartedAt: Date | null, now: Date = new Date()): number {
  const day = getWarmupDayNumber(warmupStartedAt, now);
  if (day <= 3) return 20;
  if (day <= 7) return 50;
  if (day <= 14) return 150;
  if (day <= 21) return 400;
  if (day <= 29) return 800;
  return Number.POSITIVE_INFINITY;
}
