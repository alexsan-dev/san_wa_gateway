import type { ErrorEnvelope, PaginationMeta } from '@san/contracts';
import type { z } from 'zod';

const DEFAULT_API_BASE = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3333';

export function getApiBaseUrl(): string {
  return DEFAULT_API_BASE.replace(/\/$/, '');
}

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: Record<string, string[]>;

  constructor(
    status: number,
    code: string,
    message: string,
    details?: Record<string, string[]>
  ) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export async function apiRequestJson<T>(
  path: string,
  options: {
    method?: string;
    body?: unknown;
    headers?: Record<string, string>;
    signal?: AbortSignal;
  } = {}
): Promise<T> {
  const url = `${getApiBaseUrl()}${path}`;
  const hasBody = options.body !== undefined;
  const res = await fetch(url, {
    method: options.method ?? 'GET',
    credentials: 'include',
    headers: {
      ...(hasBody ? { 'Content-Type': 'application/json' } : {}),
      ...(options.headers ?? {}),
    },
    ...(hasBody ? { body: JSON.stringify(options.body) } : {}),
    signal: options.signal,
  });

  const text = await res.text();
  let json: unknown = null;
  if (text) {
    try {
      json = JSON.parse(text) as unknown;
    } catch {
      json = null;
    }
  }

  if (!res.ok) {
    const errEnv = json as ErrorEnvelope | null;
    throw new ApiClientError(
      res.status,
      errEnv?.error?.code ?? 'HTTP_ERROR',
      errEnv?.error?.message ?? `Erreur HTTP ${res.status}`,
      errEnv?.error?.details
    );
  }

  return json as T;
}

export async function apiGetSuccess<T extends z.ZodTypeAny>(
  path: string,
  dataSchema: T,
  signal?: AbortSignal
): Promise<z.infer<T>> {
  const raw = await apiRequestJson<{ data: unknown }>(path, { signal });
  return dataSchema.parse(raw.data);
}

export async function apiGetPaginated<T extends z.ZodTypeAny>(
  path: string,
  itemSchema: T,
  signal?: AbortSignal
): Promise<{ items: Array<z.infer<T>>; pagination: PaginationMeta }> {
  const raw = await apiRequestJson<{
    data: unknown[];
    meta: { pagination: PaginationMeta };
  }>(path, { signal });
  return {
    items: raw.data.map((row) => itemSchema.parse(row)),
    pagination: raw.meta.pagination,
  };
}

export async function apiMutateSuccess<T extends z.ZodTypeAny>(
  method: 'POST' | 'PATCH' | 'PUT' | 'DELETE',
  path: string,
  dataSchema: T,
  body?: unknown,
  headers?: Record<string, string>
): Promise<z.infer<T>> {
  const raw = await apiRequestJson<{ data: unknown }>(path, { method, body, headers });
  return dataSchema.parse(raw.data);
}
