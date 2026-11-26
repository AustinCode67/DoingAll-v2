// Small fetch wrapper for the same-origin API. The browser adds the Origin header itself, and
// the session cookie travels automatically (HttpOnly; JavaScript never sees it).
import type { ApiErrorBody, ErrorCode, ValidationIssue } from '../../shared/api';

export class ApiError extends Error {
  readonly status: number;
  readonly code: ErrorCode | 'NETWORK_ERROR';
  readonly details: ValidationIssue[];
  readonly requestId: string | null;
  constructor(status: number, code: ApiError['code'], message: string, details: ValidationIssue[] = [], requestId: string | null = null) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
    this.requestId = requestId;
  }
}

// ---- "Waking up the database…": requests slower than 1.5 s are counted here. ----
const SLOW_AFTER_MS = 1500;
let slowCount = 0;
const listeners = new Set<(slow: boolean) => void>();
const emit = () => listeners.forEach((fn) => fn(slowCount > 0));
export function subscribeSlow(fn: (slow: boolean) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
export const isSlow = () => slowCount > 0;

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  headers?: Record<string, string>;
  signal?: AbortSignal;
}

export async function api<T>(path: string, { method = 'GET', body, headers, signal }: RequestOptions = {}): Promise<T> {
  let slow = false;
  const timer = setTimeout(() => {
    slow = true;
    slowCount++;
    emit();
  }, SLOW_AFTER_MS);
  try {
    let res: Response;
    try {
      res = await fetch(path, {
        method,
        credentials: 'same-origin',
        headers: { Accept: 'application/json', ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...headers },
        body: body !== undefined ? JSON.stringify(body) : null,
        signal: signal ?? null,
      });
    } catch {
      throw new ApiError(0, 'NETWORK_ERROR', 'Could not reach DoingAll. Check your connection and try again.');
    }
    if (res.status === 204) return undefined as T;
    const data: unknown = await res.json().catch(() => null);
    if (!res.ok) {
      const err = (data as ApiErrorBody | null)?.error;
      throw new ApiError(res.status, err?.code ?? 'INTERNAL_ERROR', err?.message ?? 'Something went wrong. Please try again.', err?.details ?? [], err?.requestId ?? null);
    }
    return data as T;
  } finally {
    clearTimeout(timer);
    if (slow) {
      slowCount--;
      emit();
    }
  }
}

/** Retry queries at most once, and only for network/server errors (never 4xx). Mutations never retry. */
export function shouldRetry(failureCount: number, error: unknown): boolean {
  if (failureCount >= 1) return false;
  return !(error instanceof ApiError) || error.status === 0 || error.status >= 500;
}
