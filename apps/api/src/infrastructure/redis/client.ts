import type { LiveEventDto } from '@san/contracts';
import { Redis } from 'ioredis';

export const LIVE_EVENTS_CHANNEL = 'san:live:events';

export function createRedisClient(redisUrl: string): Redis {
  return new Redis(redisUrl, {
    maxRetriesPerRequest: null,
    enableReadyCheck: true,
    lazyConnect: false,
  });
}

export async function publishLiveEvent(redis: Redis, event: LiveEventDto): Promise<void> {
  await redis.publish(LIVE_EVENTS_CHANNEL, JSON.stringify(event));
}
