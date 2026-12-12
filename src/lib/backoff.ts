import type { NarrationError } from "../types/story.ts";

export interface BackoffOptions {
  baseDelayMs?: number;
  maxDelayMs?: number;
  multiplier?: number;
  jitterRatio?: number;
  retryAfterMs?: number;
  random?: () => number;
}

export interface RetryScheduleInfo {
  attempt: number;
  maxAttempts: number;
  delayMs: number;
  error: NarrationError;
}

export const BACKOFF_DEFAULTS = {
  maxAttempts: 4, // 1 initial attempt + up to 3 exponential retries
  prefetchMaxAttempts: 2, // Lighter ceiling for background lookahead prefetch
  baseDelayMs: 1000,
  maxDelayMs: 12000,
  multiplier: 2,
  jitterRatio: 0.2,
} as const;

/**
 * Computes exponential backoff delay with bounded positive jitter,
 * honoring any server-supplied Retry-After duration up to maxDelayMs.
 */
export function computeBackoffDelayMs(
  retryIndex: number,
  options: BackoffOptions = {}
): number {
  const baseDelayMs = options.baseDelayMs ?? BACKOFF_DEFAULTS.baseDelayMs;
  const maxDelayMs = options.maxDelayMs ?? BACKOFF_DEFAULTS.maxDelayMs;
  const multiplier = options.multiplier ?? BACKOFF_DEFAULTS.multiplier;
  const jitterRatio = options.jitterRatio ?? BACKOFF_DEFAULTS.jitterRatio;
  const random = options.random ?? Math.random;

  const safeIndex = Math.max(0, Math.floor(retryIndex));
  const rawExponential = baseDelayMs * Math.pow(multiplier, safeIndex);
  const capped = Math.min(rawExponential, maxDelayMs);
  const jitter = Math.round(capped * jitterRatio * Math.max(0, Math.min(1, random())));
  let delay = Math.min(capped + jitter, maxDelayMs);

  if (
    typeof options.retryAfterMs === "number" &&
    Number.isFinite(options.retryAfterMs) &&
    options.retryAfterMs > 0
  ) {
    delay = Math.max(delay, Math.min(Math.round(options.retryAfterMs), maxDelayMs));
  }

  return Math.max(200, Math.round(delay));
}

export function shouldRetryNarrationError(
  error: NarrationError,
  isOnline: boolean
): boolean {
  if (!isOnline) return false;
  if (!error.retryable) return false;
  return error.code === "QUOTA_EXCEEDED" || error.code === "TRANSIENT_ERROR";
}

function isAbortError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "name" in error &&
    (error as { name?: string }).name === "AbortError"
  );
}

function isNarrationError(error: unknown): error is NarrationError {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    "message" in error &&
    "retryable" in error
  );
}

export function abortableDelay(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(new DOMException("Aborted", "AbortError"));
  }

  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException("Aborted", "AbortError"));
    };

    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);

    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

export async function executeWithExponentialBackoff<T>(params: {
  operation: (attempt: number) => Promise<T>;
  signal?: AbortSignal;
  isOnline: () => boolean;
  maxAttempts?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  jitterRatio?: number;
  random?: () => number;
  sleepFn?: (ms: number, signal?: AbortSignal) => Promise<void>;
  onRetryScheduled?: (info: RetryScheduleInfo) => void;
}): Promise<T> {
  const maxAttempts = Math.max(1, params.maxAttempts ?? BACKOFF_DEFAULTS.maxAttempts);
  const sleepFn = params.sleepFn ?? abortableDelay;
  let lastError: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    if (params.signal?.aborted) {
      throw new DOMException("Aborted", "AbortError");
    }

    try {
      return await params.operation(attempt);
    } catch (error) {
      if (isAbortError(error) || params.signal?.aborted) {
        throw error;
      }

      lastError = error;

      const canRetry =
        attempt < maxAttempts &&
        isNarrationError(error) &&
        shouldRetryNarrationError(error, params.isOnline());

      if (!canRetry) {
        throw error;
      }

      const delayMs = computeBackoffDelayMs(attempt - 1, {
        baseDelayMs: params.baseDelayMs,
        maxDelayMs: params.maxDelayMs,
        jitterRatio: params.jitterRatio,
        retryAfterMs: error.retryAfterMs,
        random: params.random,
      });

      params.onRetryScheduled?.({
        attempt: attempt + 1,
        maxAttempts,
        delayMs,
        error,
      });

      await sleepFn(delayMs, params.signal);
    }
  }

  throw lastError;
}
