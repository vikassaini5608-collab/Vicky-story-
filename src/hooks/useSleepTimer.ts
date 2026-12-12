import { useCallback, useEffect, useRef, useState } from "react";

export const SLEEP_TIMER_PRESETS_MINUTES = [5, 15, 30, 60] as const;

export function formatCountdown(totalSeconds: number): string {
  const clamped = Math.max(0, Math.ceil(totalSeconds));
  const hours = Math.floor(clamped / 3600);
  const mins = Math.floor((clamped % 3600) / 60);
  const secs = clamped % 60;

  if (hours > 0) {
    return `${hours}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

export interface SleepTimerApi {
  remainingSeconds: number | null;
  isActive: boolean;
  startTimer: (minutes: number) => void;
  extendTimer: (minutes: number) => void;
  cancelTimer: () => void;
}

export function useSleepTimer(onExpire: () => void): SleepTimerApi {
  const [endsAtMs, setEndsAtMs] = useState<number | null>(null);
  const [remainingSeconds, setRemainingSeconds] = useState<number | null>(null);
  const onExpireRef = useRef(onExpire);
  onExpireRef.current = onExpire;

  const startTimer = useCallback((minutes: number) => {
    const safeMinutes = Math.max(1, minutes);
    const target = Date.now() + safeMinutes * 60_000;
    setEndsAtMs(target);
    setRemainingSeconds(safeMinutes * 60);
  }, []);

  const extendTimer = useCallback((minutes: number) => {
    setEndsAtMs((prev) => {
      const base = prev && prev > Date.now() ? prev : Date.now();
      const next = base + Math.max(1, minutes) * 60_000;
      setRemainingSeconds(Math.ceil((next - Date.now()) / 1000));
      return next;
    });
  }, []);

  const cancelTimer = useCallback(() => {
    setEndsAtMs(null);
    setRemainingSeconds(null);
  }, []);

  useEffect(() => {
    if (endsAtMs === null) {
      setRemainingSeconds(null);
      return;
    }

    const tick = () => {
      const diffMs = endsAtMs - Date.now();
      if (diffMs <= 0) {
        setEndsAtMs(null);
        setRemainingSeconds(null);
        onExpireRef.current();
        return;
      }
      setRemainingSeconds(Math.ceil(diffMs / 1000));
    };

    tick();
    const intervalId = window.setInterval(tick, 1000);
    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        tick();
      }
    };
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [endsAtMs]);

  return {
    remainingSeconds,
    isActive: endsAtMs !== null && remainingSeconds !== null && remainingSeconds > 0,
    startTimer,
    extendTimer,
    cancelTimer,
  };
}
