import { useEffect, useRef, useState } from "react";
import {
  Cloud,
  HardDrive,
  Loader2,
  Pause,
  Play,
  RefreshCw,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Square,
  Timer,
  WifiOff,
} from "lucide-react";
import {
  SLEEP_TIMER_PRESETS_MINUTES,
  formatCountdown,
} from "../hooks/useSleepTimer.ts";
import {
  PLAYBACK_SPEEDS,
  type AudioSourceState,
  type NarrationEngine,
  type PlaybackStatus,
  type RetryState,
} from "../types/story.ts";

interface PlayerDockProps {
  title: string;
  engineMode: NarrationEngine;
  audioSource: AudioSourceState;
  retryState: RetryState | null;
  voiceLabel: string;
  currentIndex: number;
  totalSegments: number;
  status: PlaybackStatus;
  currentTime: number;
  duration: number;
  playbackSpeed: number;
  sleepTimerRemainingSec: number | null;
  onTogglePlayPause: () => void;
  onStop: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSeek: (seconds: number) => void;
  onCycleSpeed: () => void;
  onSetSleepTimer: (minutes: number) => void;
  onExtendSleepTimer: (minutes: number) => void;
  onCancelSleepTimer: () => void;
  onOpenSettingsSheet: () => void;
}

function formatTimecode(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

export function PlayerDock({
  title,
  engineMode,
  audioSource,
  retryState,
  voiceLabel,
  currentIndex,
  totalSegments,
  status,
  currentTime,
  duration,
  playbackSpeed,
  sleepTimerRemainingSec,
  onTogglePlayPause,
  onStop,
  onPrev,
  onNext,
  onSeek,
  onCycleSpeed,
  onSetSleepTimer,
  onExtendSleepTimer,
  onCancelSleepTimer,
  onOpenSettingsSheet,
}: PlayerDockProps) {
  const [isTimerMenuOpen, setIsTimerMenuOpen] = useState(false);
  const timerMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!isTimerMenuOpen) return;

    const handlePointerDown = (event: MouseEvent) => {
      if (
        timerMenuRef.current &&
        !timerMenuRef.current.contains(event.target as Node)
      ) {
        setIsTimerMenuOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setIsTimerMenuOpen(false);
      }
    };

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isTimerMenuOpen]);

  const hasSegments = totalSegments > 0;
  const isPlaying = status === "playing";
  const isLoading = status === "loading";
  const isOnlineEngine = engineMode === "online-gemini";
  const isSleepTimerActive =
    sleepTimerRemainingSec !== null && sleepTimerRemainingSec > 0;

  const overallPercent =
    totalSegments > 0
      ? Math.round(
          ((currentIndex + (duration > 0 ? currentTime / duration : 0)) /
            totalSegments) *
            100
        )
      : 0;

  const sliderMax = duration > 0 ? duration : 1;
  const sliderPercent =
    duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  // Distinct, accessible audio source indicator (icon + explicit label, never color alone)
  const sourceIndicator = (() => {
    if (!isOnlineEngine || audioSource === "offline-device") {
      return {
        label: isPlaying ? "Offline Engine · Local TTS" : "Offline Engine",
        toneClass: "text-amber-800 dark:text-amber-300",
        Icon: WifiOff,
        spinning: false,
      };
    }

    if (retryState && isLoading) {
      const waitSec = Math.max(1, Math.ceil(retryState.delayMs / 1000));
      return {
        label: `Retrying AI (${retryState.attempt}/${retryState.maxAttempts}) · ${waitSec}s`,
        toneClass: "text-amber-800 dark:text-amber-300",
        Icon: RefreshCw,
        spinning: true,
      };
    }

    if (isLoading) {
      return {
        label: `Streaming AI · ${voiceLabel}`,
        toneClass: "text-[#2B4C7E] dark:text-[#7DA6E8]",
        Icon: Cloud,
        spinning: false,
      };
    }

    if (isPlaying && audioSource === "ai-cached") {
      return {
        label: `AI Cached · ${voiceLabel}`,
        toneClass: "text-[#2B4C7E] dark:text-[#7DA6E8]",
        Icon: HardDrive,
        spinning: false,
      };
    }

    if (isPlaying) {
      return {
        label: `Streaming AI · ${voiceLabel}`,
        toneClass: "text-[#2B4C7E] dark:text-[#7DA6E8]",
        Icon: Cloud,
        spinning: false,
      };
    }

    return {
      label: `Online AI · ${voiceLabel}`,
      toneClass: "text-slate-600 dark:text-slate-400",
      Icon: Cloud,
      spinning: false,
    };
  })();

  const SourceIcon = sourceIndicator.Icon;

  return (
    <div
      role="region"
      aria-label="Audiobook playback controls"
      className="fixed bottom-0 left-0 right-0 z-40 border-t border-slate-200/90 dark:border-slate-800/90 bg-white/95 dark:bg-[#161B22]/95 backdrop-blur-md pb-[env(safe-area-inset-bottom)]"
    >
      {/* Ultra-slim overall story progress hairline along dock top */}
      <div
        aria-hidden="true"
        className="h-0.5 w-full bg-slate-200/70 dark:bg-slate-800"
      >
        <div
          className="h-full bg-[#2B4C7E] dark:bg-[#7DA6E8] transition-all duration-200"
          style={{ width: `${Math.min(100, Math.max(0, overallPercent))}%` }}
        />
      </div>

      <div className="mx-auto max-w-7xl px-3 sm:px-6 py-2 sm:py-2.5 flex items-center justify-between gap-2 sm:gap-6">
        {/* Left: Story Title & Live Audio Source Indicator */}
        <div className="min-w-0 flex-1 max-w-[38%] sm:max-w-xs">
          <p className="text-xs sm:text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
            {title || "Untitled Story"}
          </p>
          <div className="mt-0.5 flex items-center gap-1.5 text-[11px] sm:text-xs min-w-0">
            <span
              className={`inline-flex items-center gap-1 font-medium truncate ${sourceIndicator.toneClass}`}
              aria-live="polite"
            >
              <SourceIcon
                className={`w-3.5 h-3.5 shrink-0 ${
                  sourceIndicator.spinning ? "animate-spin" : ""
                }`}
                aria-hidden="true"
              />
              <span className="truncate">{sourceIndicator.label}</span>
            </span>
            {hasSegments && (
              <>
                <span
                  aria-hidden="true"
                  className="text-slate-400 dark:text-slate-600 shrink-0"
                >
                  ·
                </span>
                <span className="font-mono-num text-slate-500 dark:text-slate-400 shrink-0">
                  {currentIndex + 1}/{totalSegments}
                </span>
              </>
            )}
          </div>
        </div>

        {/* Center: Primary Transport Controls (>= 44px touch targets) */}
        <div className="flex items-center gap-0.5 sm:gap-2 shrink-0">
          <button
            type="button"
            onClick={onPrev}
            disabled={!hasSegments || (currentIndex === 0 && currentTime < 3)}
            aria-label="Previous segment"
            className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl text-slate-700 hover:bg-slate-100 disabled:opacity-35 dark:text-slate-300 dark:hover:bg-slate-800 transition-colors"
          >
            <SkipBack className="w-5 h-5" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={onTogglePlayPause}
            disabled={!hasSegments}
            aria-label={isPlaying ? "Pause narration" : "Play narration"}
            className="min-h-[48px] min-w-[48px] inline-flex items-center justify-center rounded-full bg-[#2B4C7E] text-white hover:bg-[#223E68] disabled:opacity-35 dark:bg-[#7DA6E8] dark:text-[#0E1116] dark:hover:bg-[#93B6EC] active:scale-[0.97] transition-all"
          >
            {isLoading ? (
              <Loader2 className="w-5 h-5 animate-spin" aria-hidden="true" />
            ) : isPlaying ? (
              <Pause className="w-5 h-5 fill-current" aria-hidden="true" />
            ) : (
              <Play
                className="w-5 h-5 fill-current ml-0.5"
                aria-hidden="true"
              />
            )}
          </button>

          <button
            type="button"
            onClick={onNext}
            disabled={!hasSegments || currentIndex >= totalSegments - 1}
            aria-label="Next segment"
            className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl text-slate-700 hover:bg-slate-100 disabled:opacity-35 dark:text-slate-300 dark:hover:bg-slate-800 transition-colors"
          >
            <SkipForward className="w-5 h-5" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={onStop}
            disabled={status === "idle"}
            aria-label="Stop playback"
            className="hidden sm:inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-slate-600 hover:bg-slate-100 disabled:opacity-35 dark:text-slate-400 dark:hover:bg-slate-800 transition-colors"
          >
            <Square className="w-4 h-4 fill-current" aria-hidden="true" />
          </button>
        </div>

        {/* Right: Scrubber + Sleep Timer + Speed + Mobile Studio Trigger */}
        <div className="flex items-center gap-1 sm:gap-2.5 shrink-0 lg:flex-1 lg:justify-end">
          {isOnlineEngine && (
            <div className="hidden md:flex items-center gap-2.5 w-40 lg:w-52">
              <span className="text-[11px] font-mono-num text-slate-500 dark:text-slate-400 w-9 text-right">
                {formatTimecode(currentTime)}
              </span>
              <input
                type="range"
                min={0}
                max={sliderMax}
                step={0.1}
                value={Math.min(currentTime, sliderMax)}
                onChange={(e) => onSeek(Number(e.target.value))}
                disabled={duration <= 0}
                aria-label="Segment playback position"
                className="story-slider flex-1"
                style={{
                  background: `linear-gradient(to right, currentColor ${sliderPercent}%, rgba(148,163,184,0.3) ${sliderPercent}%)`,
                }}
              />
              <span className="text-[11px] font-mono-num text-slate-500 dark:text-slate-400 w-9">
                {formatTimecode(duration)}
              </span>
            </div>
          )}

          {/* Sleep Timer Control & Upward Popover */}
          <div ref={timerMenuRef} className="relative">
            <button
              type="button"
              onClick={() => setIsTimerMenuOpen((prev) => !prev)}
              aria-expanded={isTimerMenuOpen}
              aria-haspopup="menu"
              aria-label={
                isSleepTimerActive
                  ? `Sleep timer active, ${formatCountdown(sleepTimerRemainingSec)} remaining`
                  : "Set sleep timer"
              }
              title={
                isSleepTimerActive
                  ? `Sleep timer: ${formatCountdown(sleepTimerRemainingSec)} remaining`
                  : "Sleep timer"
              }
              className={`min-h-[44px] min-w-[44px] px-2 inline-flex items-center justify-center gap-1.5 rounded-xl text-xs font-mono-num font-semibold transition-colors whitespace-nowrap ${
                isSleepTimerActive
                  ? "bg-[#2B4C7E]/12 text-[#2B4C7E] hover:bg-[#2B4C7E]/18 dark:bg-[#7DA6E8]/18 dark:text-[#7DA6E8] dark:hover:bg-[#7DA6E8]/25"
                  : "text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
              }`}
            >
              <Timer className="w-4 h-4 shrink-0" aria-hidden="true" />
              {isSleepTimerActive && (
                <span>{formatCountdown(sleepTimerRemainingSec)}</span>
              )}
            </button>

            {isTimerMenuOpen && (
              <div
                role="menu"
                aria-label="Sleep timer durations"
                className="absolute bottom-full right-0 mb-2.5 w-60 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#161B22] shadow-lg p-3.5 flex flex-col gap-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Sleep Timer
                  </span>
                  <span className="text-xs font-mono-num text-slate-500 dark:text-slate-400">
                    {isSleepTimerActive
                      ? `${formatCountdown(sleepTimerRemainingSec)} left`
                      : "Off"}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  {SLEEP_TIMER_PRESETS_MINUTES.map((mins) => (
                    <button
                      key={mins}
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        onSetSleepTimer(mins);
                        setIsTimerMenuOpen(false);
                      }}
                      className="min-h-[44px] px-3 rounded-xl text-xs font-medium text-slate-800 dark:text-slate-100 bg-slate-100 hover:bg-[#2B4C7E] hover:text-white dark:bg-slate-800 dark:hover:bg-[#7DA6E8] dark:hover:text-[#0E1116] transition-colors whitespace-nowrap"
                    >
                      {mins} min
                    </button>
                  ))}
                </div>

                {isSleepTimerActive && (
                  <div className="flex items-center gap-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => onExtendSleepTimer(5)}
                      className="flex-1 min-h-[40px] px-3 rounded-xl text-xs font-medium text-[#2B4C7E] dark:text-[#7DA6E8] bg-[#2B4C7E]/[0.08] hover:bg-[#2B4C7E]/[0.15] dark:bg-[#7DA6E8]/[0.14] dark:hover:bg-[#7DA6E8]/[0.22] transition-colors whitespace-nowrap"
                    >
                      +5 min
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        onCancelSleepTimer();
                        setIsTimerMenuOpen(false);
                      }}
                      className="flex-1 min-h-[40px] px-3 rounded-xl text-xs font-medium text-rose-700 dark:text-rose-300 bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/40 dark:hover:bg-rose-950/70 transition-colors whitespace-nowrap"
                    >
                      Turn Off
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={onCycleSpeed}
            title={`Playback speed (${PLAYBACK_SPEEDS.map((s) => (Number.isInteger(s) ? `${s.toFixed(1)}x` : `${s}x`)).join(", ")})`}
            aria-label={`Change playback speed, currently ${Number.isInteger(playbackSpeed) ? playbackSpeed.toFixed(1) : playbackSpeed}x`}
            className="min-h-[44px] px-2 rounded-xl text-xs font-mono-num font-semibold text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
          >
            {Number.isInteger(playbackSpeed)
              ? playbackSpeed.toFixed(1)
              : Number(playbackSpeed.toFixed(2))}
            x
          </button>

          {/* Mobile & Tablet Bottom Sheet Trigger for Voice & Narration Studio */}
          <button
            type="button"
            onClick={onOpenSettingsSheet}
            aria-label="Open narration voice settings"
            className="lg:hidden min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800 transition-colors"
          >
            <SlidersHorizontal className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}
