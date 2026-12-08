'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

export interface SwrState<T> {
  readonly data: T | null;
  readonly error: Error | null;
  readonly isColdLoading: boolean;
  readonly isRevalidating: boolean;
  readonly isOffline: boolean;
  readonly lastSyncedAt: Date | null;
  readonly refetch: () => Promise<void>;
}

export function useSwrQuery<T>(
  key: string,
  fetcher: (signal: AbortSignal) => Promise<T>,
  enabled = true
): SwrState<T> {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(enabled);
  const [isOffline, setIsOffline] = useState<boolean>(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<Date | null>(null);
  const dataRef = useRef<T | null>(null);
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;

  const execute = useCallback(
    async (signal?: AbortSignal) => {
      if (!enabled) return;
      setIsLoading(true);
      setError(null);
      try {
        const res = await fetcherRef.current(signal ?? new AbortController().signal);
        if (signal?.aborted) return;
        dataRef.current = res;
        setData(res);
        setLastSyncedAt(new Date());
        setIsOffline(false);
      } catch (err) {
        if (signal?.aborted) return;
        const e = err instanceof Error ? err : new Error(String(err));
        setError(e);
        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
          setIsOffline(true);
        }
      } finally {
        if (!signal?.aborted) {
          setIsLoading(false);
        }
      }
    },
    [enabled]
  );

  useEffect(() => {
    if (!enabled) {
      setIsLoading(false);
      return;
    }
    const ctrl = new AbortController();
    void execute(ctrl.signal);
    return () => ctrl.abort();
  }, [key, enabled, execute]);

  const refetch = useCallback(() => execute(), [execute]);

  const hasData = data !== null;
  return {
    data,
    error,
    isColdLoading: isLoading && !hasData,
    isRevalidating: isLoading && hasData,
    isOffline,
    lastSyncedAt,
    refetch,
  };
}
