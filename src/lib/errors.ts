import type { NarrationError, NarrationErrorCode } from "../types/story.ts";

export interface ApiErrorPayload {
  code?: string;
  message?: string;
  retryable?: boolean;
  retryAfterMs?: number;
}

export function parseRetryAfterHeaderMs(headerValue: string | null): number | undefined {
  if (!headerValue) return undefined;
  const trimmed = headerValue.trim();
  const seconds = Number(trimmed);
  if (Number.isFinite(seconds) && seconds > 0) {
    return Math.round(seconds * 1000);
  }
  const dateMs = Date.parse(trimmed);
  if (Number.isFinite(dateMs)) {
    const delta = dateMs - Date.now();
    return delta > 0 ? delta : undefined;
  }
  return undefined;
}

export function classifyApiError(
  status: number,
  payload: ApiErrorPayload | null,
  segmentIndex: number,
  retryAfterMs?: number
): NarrationError {
  const serverMessage = payload?.message?.trim();
  const serverCode = payload?.code;
  const effectiveRetryAfterMs = payload?.retryAfterMs ?? retryAfterMs;

  if (status === 429 || serverCode === "QUOTA_EXCEEDED") {
    return {
      code: "QUOTA_EXCEEDED",
      message:
        serverMessage ||
        "Online narration quota or rate limit reached. Retry shortly or switch to Offline Device Narration.",
      retryable: true,
      suggestOfflineFallback: true,
      segmentIndex,
      retryAfterMs: effectiveRetryAfterMs,
    };
  }

  if (status === 401 || status === 403 || serverCode === "AUTH_ERROR") {
    return {
      code: "AUTH_ERROR",
      message:
        serverMessage ||
        "Unable to authenticate with Gemini TTS. Check Settings > Secrets or switch to Offline Device Narration.",
      retryable: false,
      suggestOfflineFallback: true,
      segmentIndex,
    };
  }

  if (serverCode === "MISSING_API_KEY") {
    return {
      code: "MISSING_API_KEY",
      message:
        serverMessage ||
        "Online AI Narration requires a configured Gemini API key. You can switch to Offline Device Narration immediately.",
      retryable: false,
      suggestOfflineFallback: true,
      segmentIndex,
    };
  }

  if (status === 404 || serverCode === "MODEL_UNAVAILABLE") {
    return {
      code: "MODEL_UNAVAILABLE",
      message:
        serverMessage ||
        "Selected AI voice model is unavailable. Try another model or Offline Device Narration.",
      retryable: false,
      suggestOfflineFallback: true,
      segmentIndex,
    };
  }

  if (serverCode === "CHUNK_TOO_LARGE") {
    return {
      code: "CHUNK_TOO_LARGE",
      message:
        serverMessage || "This segment exceeded the single-request limit.",
      retryable: false,
      suggestOfflineFallback: false,
      segmentIndex,
    };
  }

  const code: NarrationErrorCode =
    status >= 500 || serverCode === "TRANSIENT_ERROR"
      ? "TRANSIENT_ERROR"
      : "SYNTHESIS_FAILED";

  return {
    code,
    message:
      serverMessage ||
      "Narration encountered an unexpected interruption. Tap Retry to continue from this segment.",
    retryable: payload?.retryable ?? status >= 500,
    suggestOfflineFallback: true,
    segmentIndex,
    retryAfterMs: effectiveRetryAfterMs,
  };
}

export function classifyNetworkError(
  error: unknown,
  isOnline: boolean,
  segmentIndex: number
): NarrationError {
  if (!isOnline) {
    return {
      code: "OFFLINE",
      message:
        "You appear to be offline. Cached segments will still play, or you can switch to Offline Device Narration.",
      retryable: true,
      suggestOfflineFallback: true,
      segmentIndex,
    };
  }

  const raw = error instanceof Error ? error.message : String(error);
  return {
    code: "TRANSIENT_ERROR",
    message:
      raw && raw !== "Failed to fetch"
        ? `Connection issue: ${raw}`
        : "Could not reach the narration server. Check your connection and tap Retry, or switch to Offline Device Narration.",
    retryable: true,
    suggestOfflineFallback: true,
    segmentIndex,
  };
}
