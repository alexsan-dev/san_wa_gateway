import argon2 from 'argon2';

export const ARGON2_OPTIONS = {
  type: argon2.argon2id,
  memoryCost: 32_768,
  timeCost: 3,
  parallelism: 1,
} as const;

const MAX_CONCURRENT_HASHES = 2;
let activeHashes = 0;
const waitQueue: Array<() => void> = [];

async function withHashPermit<T>(fn: () => Promise<T>): Promise<T> {
  if (activeHashes >= MAX_CONCURRENT_HASHES) {
    await new Promise<void>((resolve) => waitQueue.push(resolve));
  }
  activeHashes++;
  try {
    return await fn();
  } finally {
    activeHashes--;
    const next = waitQueue.shift();
    if (next) next();
  }
}

export async function hashPassword(plain: string): Promise<string> {
  return withHashPermit(() => argon2.hash(plain, ARGON2_OPTIONS));
}

export async function verifyPassword(hash: string, plain: string): Promise<boolean> {
  return withHashPermit(() => argon2.verify(hash, plain).catch(() => false));
}
