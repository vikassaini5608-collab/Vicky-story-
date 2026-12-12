import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BACKOFF_DEFAULTS,
  executeWithExponentialBackoff,
} from "../lib/backoff.ts";
import {
  chunkStoryText,
  computeSegmentCacheKey,
  detectTextLanguage,
  getMaxCharsForEngine,
} from "../lib/chunker.ts";
import {
  classifyApiError,
  classifyNetworkError,
  parseRetryAfterHeaderMs,
} from "../lib/errors.ts";
import {
  bindMediaSessionHandlers,
  updateMediaSessionMetadata,
} from "../lib/mediaSession.ts";
import {
  buildNarrationStyleForSegment,
  computeContentHash,
  getInterSegmentPauseMs,
  getOfflineSpeechProfile,
  getPrimaryTagForSegment,
} from "../lib/narrativeStructure.ts";
import {
  base64ToArrayBuffer,
  getCachedAudio,
  getExistingCacheKeys,
  putCachedAudio,
} from "../lib/storage.ts";
import type {
  AudioSourceState,
  NarrativeBlockTag,
  NarrationError,
  PlaybackStatus,
  RetryState,
  StoryDocument,
  TextSegment,
} from "../types/story.ts";

export interface UseStoryPlayerOptions {
  document: StoryDocument;
  onPersistPosition: (segmentIndex: number) => void;
  onSwitchToOffline: () => void;
  onCacheMutated: () => void;
}

export interface StoryPlayerApi {
  segments: TextSegment[];
  currentIndex: number;
  status: PlaybackStatus;
  audioSource: AudioSourceState;
  retryState: RetryState | null;
  error: NarrationError | null;
  storageWarning: string | null;
  currentTime: number;
  duration: number;
  activeCharIndex: number | null;
  cachedIndices: Set<number>;
  prefetchingIndex: number | null;
  deviceVoices: SpeechSynthesisVoice[];
  isOnline: boolean;
  playFromCurrent: () => void;
  togglePlayPause: () => void;
  pause: () => void;
  resume: () => void;
  stop: () => void;
  nextSegment: () => void;
  prevSegment: () => void;
  jumpToSegment: (index: number, autoPlay?: boolean) => void;
  seekTo: (seconds: number) => void;
  retryCurrent: () => void;
  clearError: () => void;
}

export function useStoryPlayer({
  document: storyDoc,
  onPersistPosition,
  onSwitchToOffline,
  onCacheMutated,
}: UseStoryPlayerOptions): StoryPlayerApi {
  const maxChars = getMaxCharsForEngine(storyDoc.engineMode);

  const activeStructureTags = useMemo<NarrativeBlockTag[]>(() => {
    const analysis = storyDoc.structureAnalysis;
    if (!analysis || analysis.tags.length === 0) return [];
    const currentHash = computeContentHash(storyDoc.content);
    return analysis.contentHash === currentHash ? analysis.tags : [];
  }, [storyDoc.content, storyDoc.structureAnalysis]);

  const segments = useMemo(
    () =>
      chunkStoryText(storyDoc.content, {
        maxChars,
        structureTags: activeStructureTags,
      }),
    [storyDoc.content, maxChars, activeStructureTags]
  );

  const [currentIndex, setCurrentIndex] = useState<number>(() =>
    Math.min(Math.max(0, storyDoc.lastSegmentIndex), Math.max(0, segments.length - 1))
  );
  const [status, setStatus] = useState<PlaybackStatus>("idle");
  const [audioSource, setAudioSource] = useState<AudioSourceState>(null);
  const [retryState, setRetryState] = useState<RetryState | null>(null);
  const [error, setError] = useState<NarrationError | null>(null);
  const [storageWarning, setStorageWarning] = useState<string | null>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [activeCharIndex, setActiveCharIndex] = useState<number | null>(null);
  const [cachedIndices, setCachedIndices] = useState<Set<number>>(new Set());
  const [prefetchingIndex, setPrefetchingIndex] = useState<number | null>(null);
  const [deviceVoices, setDeviceVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== "undefined" ? navigator.onLine : true
  );

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const activeObjectUrlRef = useRef<string | null>(null);
  const fetchAbortRef = useRef<AbortController | null>(null);
  const prefetchAbortRef = useRef<AbortController | null>(null);
  const pacingTimerRef = useRef<number | null>(null);
  const playSessionIdRef = useRef(0);
  const docIdRef = useRef(storyDoc.id);
  const currentIndexRef = useRef(currentIndex);
  const statusRef = useRef(status);
  const segmentsRef = useRef(segments);
  const structureTagsRef = useRef(activeStructureTags);
  const storyDocRef = useRef(storyDoc);
  const deviceVoicesRef = useRef(deviceVoices);

  currentIndexRef.current = currentIndex;
  statusRef.current = status;
  segmentsRef.current = segments;
  structureTagsRef.current = activeStructureTags;
  storyDocRef.current = storyDoc;
  deviceVoicesRef.current = deviceVoices;

  // Keep currentIndex valid when switching documents or editing text
  useEffect(() => {
    if (docIdRef.current !== storyDoc.id) {
      docIdRef.current = storyDoc.id;
      stopPlaybackInternal(false);
      const restored = Math.min(
        Math.max(0, storyDoc.lastSegmentIndex),
        Math.max(0, segments.length - 1)
      );
      setCurrentIndex(restored);
      setError(null);
      setStorageWarning(null);
    } else if (segments.length > 0 && currentIndex >= segments.length) {
      setCurrentIndex(segments.length - 1);
    } else if (segments.length === 0 && currentIndex !== 0) {
      setCurrentIndex(0);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storyDoc.id, segments.length]);

  // Monitor network connectivity for graceful offline awareness
  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);

  // Load installed device TTS voices (Android / desktop browser speechSynthesis)
  useEffect(() => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;

    const loadVoices = () => {
      const voices = window.speechSynthesis.getVoices();
      if (voices.length > 0) {
        const seen = new Set<string>();
        const uniqueVoices: SpeechSynthesisVoice[] = [];
        for (const v of voices) {
          const id = `${v.voiceURI}::${v.lang}::${v.name}`;
          if (!seen.has(id)) {
            seen.add(id);
            uniqueVoices.push(v);
          }
        }
        const sorted = uniqueVoices.sort((a, b) => {
          const aPriority = a.lang.startsWith("hi") ? 0 : a.lang.startsWith("en") ? 1 : 2;
          const bPriority = b.lang.startsWith("hi") ? 0 : b.lang.startsWith("en") ? 1 : 2;
          if (aPriority !== bPriority) return aPriority - bPriority;
          return a.name.localeCompare(b.name);
        });
        setDeviceVoices(sorted);
      }
    };

    loadVoices();
    window.speechSynthesis.addEventListener("voiceschanged", loadVoices);
    return () => {
      window.speechSynthesis.removeEventListener("voiceschanged", loadVoices);
    };
  }, []);

  // Re-index cached segment indicators whenever segments or online narration settings change
  const refreshCachedIndices = useCallback(async () => {
    if (storyDoc.engineMode !== "online-gemini" || segments.length === 0) {
      setCachedIndices(new Set());
      return;
    }

    const keys = segments.map((seg) => {
      const segTag = getPrimaryTagForSegment(seg, activeStructureTags);
      const effectiveStyle = buildNarrationStyleForSegment(
        storyDoc.personaStyle,
        segTag,
        storyDoc.voicePitch ?? 1.0
      );
      return computeSegmentCacheKey({
        text: seg.text,
        model: storyDoc.geminiModel,
        voiceName: storyDoc.geminiVoice,
        style: effectiveStyle,
      });
    });

    const existing = await getExistingCacheKeys(keys);
    const nextSet = new Set<number>();
    keys.forEach((key, idx) => {
      if (existing.has(key)) nextSet.add(idx);
    });
    setCachedIndices(nextSet);
  }, [
    segments,
    activeStructureTags,
    storyDoc.engineMode,
    storyDoc.geminiModel,
    storyDoc.geminiVoice,
    storyDoc.personaStyle,
    storyDoc.voicePitch,
  ]);

  useEffect(() => {
    void refreshCachedIndices();
  }, [refreshCachedIndices]);

  // Apply playbackSpeed live to active HTMLAudioElement
  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.playbackRate = storyDoc.playbackSpeed;
    }
  }, [storyDoc.playbackSpeed]);

  // Persist reading position on page interruption / backgrounding
  useEffect(() => {
    const saveNow = () => {
      onPersistPosition(currentIndexRef.current);
    };
    const handleVisibility = () => {
      if (window.document.visibilityState === "hidden") {
        saveNow();
      }
    };
    window.addEventListener("pagehide", saveNow);
    window.document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      window.removeEventListener("pagehide", saveNow);
      window.document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [onPersistPosition]);

  const revokeActiveAudioUrl = useCallback(() => {
    if (activeObjectUrlRef.current) {
      URL.revokeObjectURL(activeObjectUrlRef.current);
      activeObjectUrlRef.current = null;
    }
  }, []);

  const stopPlaybackInternal = useCallback(
    (resetPosition: boolean) => {
      playSessionIdRef.current++;
      if (pacingTimerRef.current !== null) {
        window.clearTimeout(pacingTimerRef.current);
        pacingTimerRef.current = null;
      }
      fetchAbortRef.current?.abort();
      fetchAbortRef.current = null;
      prefetchAbortRef.current?.abort();
      prefetchAbortRef.current = null;
      setPrefetchingIndex(null);

      if (audioRef.current) {
        audioRef.current.onended = null;
        audioRef.current.onerror = null;
        audioRef.current.ontimeupdate = null;
        audioRef.current.onloadedmetadata = null;
        audioRef.current.pause();
        audioRef.current.src = "";
        audioRef.current = null;
      }
      revokeActiveAudioUrl();

      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }

      setCurrentTime(0);
      setDuration(0);
      setActiveCharIndex(null);
      setStatus("idle");
      setAudioSource(null);
      setRetryState(null);

      if (resetPosition) {
        setCurrentIndex(0);
        onPersistPosition(0);
      }
    },
    [onPersistPosition, revokeActiveAudioUrl]
  );

  // Stop active playback cleanly if user switches between Online AI and Offline Device engine
  const previousEngineRef = useRef(storyDoc.engineMode);
  useEffect(() => {
    if (previousEngineRef.current !== storyDoc.engineMode) {
      previousEngineRef.current = storyDoc.engineMode;
      stopPlaybackInternal(false);
      setError(null);
    }
  }, [storyDoc.engineMode, stopPlaybackInternal]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (pacingTimerRef.current !== null) {
        window.clearTimeout(pacingTimerRef.current);
        pacingTimerRef.current = null;
      }
      fetchAbortRef.current?.abort();
      prefetchAbortRef.current?.abort();
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.src = "";
      }
      revokeActiveAudioUrl();
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, [revokeActiveAudioUrl]);

  const fetchOrLoadSegmentAudio = useCallback(
    async (
      segment: TextSegment,
      signal: AbortSignal,
      options?: { isForeground?: boolean }
    ): Promise<{ buffer: ArrayBuffer; mimeType: string; fromCache: boolean }> => {
      const isForeground = options?.isForeground ?? true;
      const doc = storyDocRef.current;
      const segTag = getPrimaryTagForSegment(segment, structureTagsRef.current);
      const effectiveStyle = buildNarrationStyleForSegment(
        doc.personaStyle,
        segTag,
        doc.voicePitch ?? 1.0
      );
      const cacheKey = computeSegmentCacheKey({
        text: segment.text,
        model: doc.geminiModel,
        voiceName: doc.geminiVoice,
        style: effectiveStyle,
      });

      const cached = await getCachedAudio(cacheKey);
      if (cached) {
        return {
          buffer: cached.audioBuffer,
          mimeType: cached.mimeType || "audio/wav",
          fromCache: true,
        };
      }

      if (typeof navigator !== "undefined" && !navigator.onLine) {
        throw classifyNetworkError(new Error("Offline"), false, segment.index);
      }

      const fetchOnce = async (): Promise<{
        audioBase64: string;
        mimeType: string;
      }> => {
        let response: Response;
        try {
          response = await fetch("/api/tts", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              text: segment.text,
              model: doc.geminiModel,
              voiceName: doc.geminiVoice,
              style: effectiveStyle,
            }),
            signal,
          });
        } catch (err) {
          if ((err as Error)?.name === "AbortError") throw err;
          throw classifyNetworkError(
            err,
            typeof navigator !== "undefined" ? navigator.onLine : true,
            segment.index
          );
        }

        if (!response.ok) {
          let payload = null;
          try {
            payload = await response.json();
          } catch {
            payload = null;
          }
          const retryAfterMs = parseRetryAfterHeaderMs(
            response.headers.get("Retry-After")
          );
          throw classifyApiError(response.status, payload, segment.index, retryAfterMs);
        }

        const data = (await response.json()) as {
          audioBase64?: string;
          mimeType?: string;
        };

        if (!data.audioBase64) {
          throw classifyApiError(
            502,
            { message: "Empty audio payload returned from server." },
            segment.index
          );
        }

        return {
          audioBase64: data.audioBase64,
          mimeType: data.mimeType || "audio/wav",
        };
      };

      const { audioBase64, mimeType } = await executeWithExponentialBackoff({
        operation: () => fetchOnce(),
        signal,
        isOnline: () =>
          typeof navigator !== "undefined" ? navigator.onLine : true,
        maxAttempts: isForeground
          ? BACKOFF_DEFAULTS.maxAttempts
          : BACKOFF_DEFAULTS.prefetchMaxAttempts,
        onRetryScheduled: (info) => {
          if (isForeground) {
            // Pause any competing lookahead prefetch while backing off on foreground request
            prefetchAbortRef.current?.abort();
            setPrefetchingIndex(null);
            setRetryState({
              attempt: info.attempt,
              maxAttempts: info.maxAttempts,
              delayMs: info.delayMs,
              reason:
                info.error.code === "QUOTA_EXCEEDED"
                  ? "Rate limit reached"
                  : "Network interruption",
            });
          }
        },
      });

      if (isForeground) {
        setRetryState(null);
      }

      const buffer = base64ToArrayBuffer(audioBase64);

      const cacheResult = await putCachedAudio({
        cacheKey,
        audioBuffer: buffer,
        mimeType,
        byteLength: buffer.byteLength,
        createdAt: Date.now(),
        lastAccessedAt: Date.now(),
        documentId: doc.id,
        segmentIndex: segment.index,
      });

      if (cacheResult.warning) {
        setStorageWarning(cacheResult.warning);
      }

      if (cacheResult.saved) {
        setCachedIndices((prev) => {
          const next = new Set(prev);
          next.add(segment.index);
          return next;
        });
        onCacheMutated();
      }

      return { buffer, mimeType, fromCache: false };
    },
    [onCacheMutated]
  );

  // Sequential single-segment lookahead prefetch (never bulk-requests the entire book)
  const prefetchNextSegment = useCallback(
    (nextIdx: number, sessionId: number) => {
      const segs = segmentsRef.current;
      const doc = storyDocRef.current;
      if (doc.engineMode !== "online-gemini") return;
      if (nextIdx < 0 || nextIdx >= segs.length) return;

      prefetchAbortRef.current?.abort();
      const controller = new AbortController();
      prefetchAbortRef.current = controller;

      setPrefetchingIndex(nextIdx);
      void fetchOrLoadSegmentAudio(segs[nextIdx], controller.signal, {
        isForeground: false,
      })
        .catch(() => {
          // Prefetch failures are silent; real errors surface if user reaches that segment
        })
        .finally(() => {
          if (playSessionIdRef.current === sessionId) {
            setPrefetchingIndex((curr) => (curr === nextIdx ? null : curr));
          }
        });
    },
    [fetchOrLoadSegmentAudio]
  );

  const playSegmentAt = useCallback(
    async (index: number) => {
      const segs = segmentsRef.current;
      const doc = storyDocRef.current;

      if (segs.length === 0) {
        setStatus("idle");
        return;
      }

      const clamped = Math.min(Math.max(0, index), segs.length - 1);
      const segment = segs[clamped];

      // Cancel any prior active playback, pacing timer, or pending fetch cleanly
      const sessionId = ++playSessionIdRef.current;
      if (pacingTimerRef.current !== null) {
        window.clearTimeout(pacingTimerRef.current);
        pacingTimerRef.current = null;
      }
      fetchAbortRef.current?.abort();
      prefetchAbortRef.current?.abort();
      setPrefetchingIndex(null);

      if (audioRef.current) {
        audioRef.current.onended = null;
        audioRef.current.onerror = null;
        audioRef.current.pause();
        audioRef.current.src = "";
        audioRef.current = null;
      }
      revokeActiveAudioUrl();

      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }

      setCurrentIndex(clamped);
      onPersistPosition(clamped);
      setError(null);
      setRetryState(null);
      setCurrentTime(0);
      setDuration(0);
      setActiveCharIndex(null);

      const currentTag = getPrimaryTagForSegment(segment, structureTagsRef.current);
      const currentBlockType = currentTag?.type ?? "narration";

      const advanceAfterNaturalPause = () => {
        const latestSegs = segmentsRef.current;
        if (clamped + 1 < latestSegs.length) {
          const nextSeg = latestSegs[clamped + 1];
          const nextTag = getPrimaryTagForSegment(nextSeg, structureTagsRef.current);
          const nextBlockType = nextTag?.type ?? "narration";
          const pauseMs = getInterSegmentPauseMs(currentBlockType, nextBlockType);
          if (pauseMs > 0) {
            pacingTimerRef.current = window.setTimeout(() => {
              pacingTimerRef.current = null;
              if (playSessionIdRef.current === sessionId) {
                void playSegmentAt(clamped + 1);
              }
            }, pauseMs);
          } else {
            void playSegmentAt(clamped + 1);
          }
        } else {
          setStatus("idle");
          onPersistPosition(clamped);
        }
      };

      // Branch 1: Offline Device Narration (Browser / Android SpeechSynthesis)
      if (doc.engineMode === "offline-device") {
        setAudioSource("offline-device");
        if (typeof window === "undefined" || !("speechSynthesis" in window)) {
          setStatus("error");
          setError({
            code: "DEVICE_TTS_UNSUPPORTED",
            message:
              "This browser does not expose local device speech synthesis. Switch to Online AI Narration.",
            retryable: false,
            suggestOfflineFallback: false,
            segmentIndex: clamped,
          });
          return;
        }

        const utterance = new SpeechSynthesisUtterance(segment.text);
        const speechProfile = getOfflineSpeechProfile(
          doc.playbackSpeed,
          currentBlockType,
          doc.voicePitch ?? 1.0
        );
        utterance.rate = speechProfile.rate;
        utterance.pitch = speechProfile.pitch;

        const voices = deviceVoicesRef.current;
        const selectedVoice = doc.offlineVoiceUri
          ? voices.find((v) => v.voiceURI === doc.offlineVoiceUri)
          : null;

        if (selectedVoice) {
          utterance.voice = selectedVoice;
          utterance.lang = selectedVoice.lang;
        } else {
          const detected = detectTextLanguage(segment.text);
          const preferredLang = detected === "Hindi" ? "hi" : "en";
          const autoVoice =
            voices.find((v) => v.lang.toLowerCase().startsWith(preferredLang)) ||
            voices[0];
          if (autoVoice) {
            utterance.voice = autoVoice;
            utterance.lang = autoVoice.lang;
          } else {
            utterance.lang = detected === "Hindi" ? "hi-IN" : "en-US";
          }
        }

        utterance.onstart = () => {
          if (playSessionIdRef.current !== sessionId) return;
          setAudioSource("offline-device");
          setActiveCharIndex(0);
          setStatus("playing");
        };

        utterance.onboundary = (event) => {
          if (playSessionIdRef.current !== sessionId) return;
          if (typeof event.charIndex === "number" && event.charIndex >= 0) {
            setActiveCharIndex(event.charIndex);
          }
        };

        utterance.onend = () => {
          if (playSessionIdRef.current !== sessionId) return;
          setActiveCharIndex(null);
          advanceAfterNaturalPause();
        };

        utterance.onerror = (ev) => {
          if (playSessionIdRef.current !== sessionId) return;
          if (ev.error === "canceled" || ev.error === "interrupted") return;
          setStatus("error");
          setError({
            code: "PLAYBACK_INTERRUPTED",
            message: `Device speech engine error (${ev.error}). Try selecting a different installed voice or tap Retry.`,
            retryable: true,
            suggestOfflineFallback: false,
            segmentIndex: clamped,
          });
        };

        setStatus("playing");
        window.speechSynthesis.speak(utterance);
        return;
      }

      // Branch 2: Online Expressive AI Narration (Gemini TTS via /api/tts + IndexedDB cache)
      setAudioSource("ai-streaming");
      setStatus("loading");
      const controller = new AbortController();
      fetchAbortRef.current = controller;

      try {
        const { buffer, mimeType, fromCache } = await fetchOrLoadSegmentAudio(
          segment,
          controller.signal,
          { isForeground: true }
        );

        if (playSessionIdRef.current !== sessionId) return;

        setRetryState(null);
        setAudioSource(fromCache ? "ai-cached" : "ai-streaming");

        const blob = new Blob([buffer], { type: mimeType });
        const url = URL.createObjectURL(blob);
        activeObjectUrlRef.current = url;

        const audio = new Audio(url);
        audio.playbackRate = storyDocRef.current.playbackSpeed;
        audio.preload = "auto";
        audioRef.current = audio;

        audio.onloadedmetadata = () => {
          if (playSessionIdRef.current !== sessionId) return;
          if (Number.isFinite(audio.duration)) {
            setDuration(audio.duration);
          }
        };

        audio.ontimeupdate = () => {
          if (playSessionIdRef.current !== sessionId) return;
          setCurrentTime(audio.currentTime);
        };

        audio.onended = () => {
          if (playSessionIdRef.current !== sessionId) return;
          setCurrentTime(0);
          advanceAfterNaturalPause();
        };

        audio.onerror = () => {
          if (playSessionIdRef.current !== sessionId) return;
          setStatus("error");
          setError({
            code: "PLAYBACK_INTERRUPTED",
            message:
              "Audio output was interrupted on this device. Tap Retry to resume this segment.",
            retryable: true,
            suggestOfflineFallback: true,
            segmentIndex: clamped,
          });
        };

        await audio.play();
        if (playSessionIdRef.current !== sessionId) return;

        setStatus("playing");

        // Warm ONLY the single next segment sequentially for gapless audiobook flow
        if (clamped + 1 < segmentsRef.current.length) {
          prefetchNextSegment(clamped + 1, sessionId);
        }
      } catch (err) {
        if ((err as Error)?.name === "AbortError") return;
        if (playSessionIdRef.current !== sessionId) return;

        setRetryState(null);

        if (
          typeof err === "object" &&
          err !== null &&
          "code" in err &&
          "message" in err
        ) {
          setStatus("error");
          setError(err as NarrationError);
        } else {
          setStatus("error");
          setError({
            code: "PLAYBACK_INTERRUPTED",
            message:
              err instanceof Error
                ? err.message
                : "Playback could not start. Tap Play or Retry to continue.",
            retryable: true,
            suggestOfflineFallback: true,
            segmentIndex: clamped,
          });
        }
      }
    },
    [
      fetchOrLoadSegmentAudio,
      onPersistPosition,
      prefetchNextSegment,
      revokeActiveAudioUrl,
    ]
  );

  const pause = useCallback(() => {
    const doc = storyDocRef.current;
    if (pacingTimerRef.current !== null) {
      window.clearTimeout(pacingTimerRef.current);
      pacingTimerRef.current = null;
    }
    if (statusRef.current === "loading") {
      fetchAbortRef.current?.abort();
      setRetryState(null);
      setStatus("paused");
      onPersistPosition(currentIndexRef.current);
      return;
    }

    if (doc.engineMode === "offline-device") {
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.pause();
      }
      setStatus("paused");
      onPersistPosition(currentIndexRef.current);
      return;
    }

    if (audioRef.current) {
      audioRef.current.pause();
    }
    setStatus("paused");
    onPersistPosition(currentIndexRef.current);
  }, [onPersistPosition]);

  const resume = useCallback(() => {
    const doc = storyDocRef.current;

    if (doc.engineMode === "offline-device") {
      if (
        typeof window !== "undefined" &&
        "speechSynthesis" in window &&
        window.speechSynthesis.paused
      ) {
        window.speechSynthesis.resume();
        setStatus("playing");
        return;
      }
      void playSegmentAt(currentIndexRef.current);
      return;
    }

    if (audioRef.current && audioRef.current.src) {
      audioRef.current.playbackRate = doc.playbackSpeed;
      void audioRef.current
        .play()
        .then(() => setStatus("playing"))
        .catch(() => void playSegmentAt(currentIndexRef.current));
      return;
    }

    void playSegmentAt(currentIndexRef.current);
  }, [playSegmentAt]);

  const togglePlayPause = useCallback(() => {
    if (statusRef.current === "playing" || statusRef.current === "loading") {
      pause();
    } else if (statusRef.current === "paused") {
      resume();
    } else {
      void playSegmentAt(currentIndexRef.current);
    }
  }, [pause, resume, playSegmentAt]);

  const playFromCurrent = useCallback(() => {
    void playSegmentAt(currentIndexRef.current);
  }, [playSegmentAt]);

  const stop = useCallback(() => {
    stopPlaybackInternal(false);
  }, [stopPlaybackInternal]);

  const nextSegment = useCallback(() => {
    const nextIdx = Math.min(
      segmentsRef.current.length - 1,
      currentIndexRef.current + 1
    );
    const shouldAutoPlay =
      statusRef.current === "playing" || statusRef.current === "loading";
    if (shouldAutoPlay) {
      void playSegmentAt(nextIdx);
    } else {
      stopPlaybackInternal(false);
      setCurrentIndex(nextIdx);
      onPersistPosition(nextIdx);
    }
  }, [onPersistPosition, playSegmentAt, stopPlaybackInternal]);

  const prevSegment = useCallback(() => {
    // If more than 3 seconds into current segment, restart segment; else go back one
    if (audioRef.current && audioRef.current.currentTime > 3) {
      audioRef.current.currentTime = 0;
      setCurrentTime(0);
      return;
    }
    const prevIdx = Math.max(0, currentIndexRef.current - 1);
    const shouldAutoPlay =
      statusRef.current === "playing" || statusRef.current === "loading";
    if (shouldAutoPlay) {
      void playSegmentAt(prevIdx);
    } else {
      stopPlaybackInternal(false);
      setCurrentIndex(prevIdx);
      onPersistPosition(prevIdx);
    }
  }, [onPersistPosition, playSegmentAt, stopPlaybackInternal]);

  const jumpToSegment = useCallback(
    (index: number, autoPlay = true) => {
      const clamped = Math.min(
        Math.max(0, index),
        Math.max(0, segmentsRef.current.length - 1)
      );
      if (autoPlay) {
        void playSegmentAt(clamped);
      } else {
        stopPlaybackInternal(false);
        setCurrentIndex(clamped);
        onPersistPosition(clamped);
      }
    },
    [onPersistPosition, playSegmentAt, stopPlaybackInternal]
  );

  const seekTo = useCallback((seconds: number) => {
    if (audioRef.current && Number.isFinite(audioRef.current.duration)) {
      const target = Math.min(Math.max(0, seconds), audioRef.current.duration);
      audioRef.current.currentTime = target;
      setCurrentTime(target);
    }
  }, []);

  const retryCurrent = useCallback(() => {
    setError(null);
    void playSegmentAt(currentIndexRef.current);
  }, [playSegmentAt]);

  const clearError = useCallback(() => {
    setError(null);
    if (statusRef.current === "error") {
      setStatus("idle");
    }
  }, []);

  // Update Media Session metadata & hardware controls (headsets / Bluetooth / lock screen)
  useEffect(() => {
    const narratorLabel =
      storyDoc.engineMode === "online-gemini"
        ? `Online AI · ${storyDoc.geminiVoice}`
        : "Offline Device Narration";
    const segmentLabel =
      segments.length > 0
        ? `Segment ${currentIndex + 1} of ${segments.length}`
        : "Empty manuscript";

    updateMediaSessionMetadata({
      title: storyDoc.title || "AI Storyteller",
      narratorLabel,
      segmentLabel,
      playbackState:
        status === "playing"
          ? "playing"
          : status === "paused"
            ? "paused"
            : "none",
    });
  }, [
    storyDoc.title,
    storyDoc.engineMode,
    storyDoc.geminiVoice,
    currentIndex,
    segments.length,
    status,
  ]);

  useEffect(() => {
    return bindMediaSessionHandlers({
      onPlay: () => resume(),
      onPause: () => pause(),
      onPrev: () => prevSegment(),
      onNext: () => nextSegment(),
      onStop: () => stop(),
    });
  }, [resume, pause, prevSegment, nextSegment, stop]);

  // Keep lint happy if onSwitchToOffline is referenced by consumer
  void onSwitchToOffline;

  return {
    segments,
    currentIndex,
    status,
    audioSource,
    retryState,
    error,
    storageWarning,
    currentTime,
    duration,
    activeCharIndex,
    cachedIndices,
    prefetchingIndex,
    deviceVoices,
    isOnline,
    playFromCurrent,
    togglePlayPause,
    pause,
    resume,
    stop,
    nextSegment,
    prevSegment,
    jumpToSegment,
    seekTo,
    retryCurrent,
    clearError,
  };
}
