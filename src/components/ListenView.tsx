import { useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import {
  AlertCircle,
  Bookmark,
  BookOpen,
  FileText,
  Heading2,
  ListTree,
  Loader2,
  MessageSquareQuote,
  Pause,
  PenLine,
  RefreshCw,
  Sparkles,
  Volume2,
  WifiOff,
  X,
} from "lucide-react";
import { countWords, estimateListeningMinutes } from "../lib/chunker.ts";
import {
  getMoodStyle,
  getPrimaryMoodForSegment,
  getPrimaryTagForSegment,
  NARRATIVE_MOODS,
} from "../lib/narrativeStructure.ts";
import type {
  NarrativeBlockTag,
  NarrativeMood,
  NarrationError,
  PlaybackStatus,
  RetryState,
  StoryBookmark,
  StoryDocument,
  TextSegment,
} from "../types/story.ts";

interface ListenViewProps {
  document: StoryDocument;
  segments: TextSegment[];
  currentIndex: number;
  status: PlaybackStatus;
  currentTime: number;
  duration: number;
  activeCharIndex: number | null;
  retryState: RetryState | null;
  error: NarrationError | null;
  storageWarning: string | null;
  cachedIndices: Set<number>;
  prefetchingIndex: number | null;
  autoScroll: boolean;
  fontSize: "normal" | "large" | "xlarge";
  isExportingPdf: boolean;
  bookmarks: StoryBookmark[];
  structureTags: NarrativeBlockTag[];
  structureAnalyzedAt: number | null;
  isAnalyzingStructure: boolean;
  structureAnalysisError: string | null;
  onAnalyzeStructure: () => void;
  onJumpToSegment: (index: number) => void;
  onToggleBookmark: (charOffset: number, excerpt: string) => void;
  onRemoveBookmark: (bookmarkId: string) => void;
  onJumpToBookmark: (charOffset: number) => void;
  onRetry: () => void;
  onSwitchToOffline: () => void;
  onOpenEditor: () => void;
  onExportPdf: () => void;
  onToggleAutoScroll: () => void;
  onCycleFontSize: () => void;
}

interface ParagraphSlice {
  index: number;
  text: string;
  start: number;
  end: number;
}

const FONT_SIZE_CLASSES = {
  normal: "text-[17px] sm:text-[18px] leading-[1.85]",
  large: "text-[19px] sm:text-[20px] leading-[1.85]",
  xlarge: "text-[21px] sm:text-[23px] leading-[1.8]",
} as const;

function splitSegmentIntoParagraphs(text: string): ParagraphSlice[] {
  const slices: ParagraphSlice[] = [];
  const regex = /\n\s*\n+/g;
  let cursor = 0;
  let pIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(text)) !== null) {
    const part = text.slice(cursor, match.index);
    if (part.trim().length > 0) {
      slices.push({
        index: pIndex++,
        text: part,
        start: cursor,
        end: match.index,
      });
    }
    cursor = match.index + match[0].length;
  }

  const tail = text.slice(cursor);
  if (tail.trim().length > 0) {
    slices.push({
      index: pIndex,
      text: tail,
      start: cursor,
      end: text.length,
    });
  }

  return slices.length > 0
    ? slices
    : [{ index: 0, text, start: 0, end: text.length }];
}

function getActiveParagraphIndex(
  paragraphs: ParagraphSlice[],
  totalChars: number,
  progressRatio: number,
  activeCharIndex: number | null
): number {
  if (paragraphs.length <= 1) return 0;

  const targetOffset =
    activeCharIndex !== null
      ? activeCharIndex
      : Math.floor(Math.min(0.9999, Math.max(0, progressRatio)) * totalChars);

  for (let i = 0; i < paragraphs.length; i++) {
    const p = paragraphs[i];
    if (targetOffset <= p.end) {
      return i;
    }
  }
  return paragraphs.length - 1;
}

export function ListenView({
  document: storyDoc,
  segments,
  currentIndex,
  status,
  currentTime,
  duration,
  activeCharIndex,
  retryState,
  error,
  storageWarning,
  cachedIndices,
  prefetchingIndex,
  autoScroll,
  fontSize,
  isExportingPdf,
  bookmarks,
  structureTags,
  structureAnalyzedAt,
  isAnalyzingStructure,
  structureAnalysisError,
  onAnalyzeStructure,
  onJumpToSegment,
  onToggleBookmark,
  onRemoveBookmark,
  onJumpToBookmark,
  onRetry,
  onSwitchToOffline,
  onOpenEditor,
  onExportPdf,
  onToggleAutoScroll,
  onCycleFontSize,
}: ListenViewProps) {
  const activeSegRef = useRef<HTMLDivElement | null>(null);
  const activeParagraphRef = useRef<HTMLDivElement | null>(null);
  const segmentNodesRef = useRef<Map<number, HTMLDivElement>>(new Map());
  const paragraphNodesRef = useRef<Map<number, HTMLDivElement>>(new Map());
  const [showBookmarksPanel, setShowBookmarksPanel] = useState(false);
  const [showOutlinePanel, setShowOutlinePanel] = useState(false);
  const [moodColoringEnabled, setMoodColoringEnabled] = useState(true);

  const bookmarkedOffsets = useMemo(
    () => new Set(bookmarks.map((b) => b.charOffset)),
    [bookmarks]
  );

  const tagByOffset = useMemo(() => {
    const map = new Map<number, NarrativeBlockTag>();
    for (const tag of structureTags) {
      map.set(tag.charOffset, tag);
    }
    return map;
  }, [structureTags]);

  const structureSummary = useMemo(() => {
    let chapters = 0;
    let headers = 0;
    let dialogues = 0;
    const outlineItems: NarrativeBlockTag[] = [];

    for (const tag of structureTags) {
      if (tag.type === "chapter") {
        chapters++;
        outlineItems.push(tag);
      } else if (tag.type === "header") {
        headers++;
        outlineItems.push(tag);
      } else if (tag.type === "dialogue") {
        dialogues++;
      }
    }
    return { chapters, headers, dialogues, outlineItems };
  }, [structureTags]);

  const segmentMoods = useMemo<Array<NarrativeMood | null>>(
    () => segments.map((seg) => getPrimaryMoodForSegment(seg, structureTags)),
    [segments, structureTags]
  );

  const hasMoodTags = useMemo(
    () => segmentMoods.some((m) => m !== null),
    [segmentMoods]
  );

  const moodSummary = useMemo(() => {
    const counts = new Map<NarrativeMood, { count: number; firstSegmentIndex: number }>();
    segmentMoods.forEach((mood, idx) => {
      if (!mood) return;
      const existing = counts.get(mood);
      if (existing) {
        existing.count++;
      } else {
        counts.set(mood, { count: 1, firstSegmentIndex: idx });
      }
    });
    return NARRATIVE_MOODS.filter((m) => counts.has(m)).map((mood) => ({
      mood,
      ...counts.get(mood)!,
    }));
  }, [segmentMoods]);

  const activeMood = segmentMoods[currentIndex] ?? null;
  const activeMoodStyle = moodColoringEnabled ? getMoodStyle(activeMood) : null;

  const handleJumpAndScrollSegment = (segmentIndex: number) => {
    onJumpToSegment(segmentIndex);
    const segNode = segmentNodesRef.current.get(segmentIndex);
    if (segNode) {
      segNode.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  };

  const resolveOffsetSegmentIndex = (charOffset: number): number => {
    if (segments.length === 0) return 0;
    const exact = segments.find(
      (seg) => charOffset >= seg.startOffset && charOffset < seg.endOffset
    );
    if (exact) return exact.index;
    return segments.reduce((closest, seg) =>
      Math.abs(seg.startOffset - charOffset) <
      Math.abs(closest.startOffset - charOffset)
        ? seg
        : closest
    ).index;
  };

  const handleJumpToOffset = (charOffset: number) => {
    onJumpToBookmark(charOffset);
    const paraNode = paragraphNodesRef.current.get(charOffset);
    if (paraNode) {
      paraNode.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  };

  const extractExcerptAtOffset = (charOffset: number): string => {
    const slice = storyDoc.content.slice(charOffset, charOffset + 140);
    const firstParagraph = slice.split(/\n\s*\n/)[0] ?? slice;
    return firstParagraph.replace(/\s+/g, " ").trim();
  };

  const activeSegment = segments[currentIndex] ?? null;

  // Synchronized progress within the active segment (0..1)
  const activeSegmentProgress = useMemo(() => {
    if (!activeSegment) return 0;
    if (storyDoc.engineMode === "online-gemini" && duration > 0) {
      return Math.min(1, Math.max(0, currentTime / duration));
    }
    if (
      storyDoc.engineMode === "offline-device" &&
      activeCharIndex !== null &&
      activeSegment.text.length > 0
    ) {
      return Math.min(1, Math.max(0, activeCharIndex / activeSegment.text.length));
    }
    return 0;
  }, [activeSegment, storyDoc.engineMode, duration, currentTime, activeCharIndex]);

  const activeParagraphs = useMemo(
    () => (activeSegment ? splitSegmentIntoParagraphs(activeSegment.text) : []),
    [activeSegment]
  );

  const activeParagraphIdx = useMemo(() => {
    if (!activeSegment) return 0;
    return getActiveParagraphIndex(
      activeParagraphs,
      activeSegment.text.length,
      activeSegmentProgress,
      storyDoc.engineMode === "offline-device" ? activeCharIndex : null
    );
  }, [
    activeSegment,
    activeParagraphs,
    activeSegmentProgress,
    storyDoc.engineMode,
    activeCharIndex,
  ]);

  // Smoothly keep the active paragraph/segment centered in the viewport during narration
  useEffect(() => {
    if (!autoScroll) return;
    if (status !== "playing" && status !== "loading") return;

    const targetEl = activeParagraphRef.current ?? activeSegRef.current;
    if (targetEl) {
      targetEl.scrollIntoView({
        behavior: "smooth",
        block: "center",
      });
    }
  }, [currentIndex, activeParagraphIdx, autoScroll, status]);

  const totalWords = countWords(storyDoc.content);
  const estMinutes = estimateListeningMinutes(totalWords, storyDoc.playbackSpeed);
  const isOnlineEngine = storyDoc.engineMode === "online-gemini";
  const isActivelyNarrating = status === "playing" || status === "loading";

  const overallProgressRatio =
    segments.length > 0
      ? Math.min(
          100,
          Math.max(0, ((currentIndex + activeSegmentProgress) / segments.length) * 100)
        )
      : 0;

  const overallReadingPercent = Math.round(overallProgressRatio);

  const remainingWords = useMemo(() => {
    if (segments.length === 0) return 0;
    let remaining = 0;
    for (let i = currentIndex; i < segments.length; i++) {
      if (i === currentIndex) {
        remaining += Math.round(segments[i].wordCount * (1 - activeSegmentProgress));
      } else {
        remaining += segments[i].wordCount;
      }
    }
    return remaining;
  }, [segments, currentIndex, activeSegmentProgress]);

  const remainingMinutes =
    remainingWords > 0
      ? estimateListeningMinutes(remainingWords, storyDoc.playbackSpeed)
      : 0;

  const activeChapterLabel = useMemo(() => {
    if (!activeSegment || structureSummary.outlineItems.length === 0) return null;
    let latest: NarrativeBlockTag | null = null;
    for (const item of structureSummary.outlineItems) {
      if (item.charOffset <= activeSegment.startOffset) {
        latest = item;
      } else {
        break;
      }
    }
    if (!latest) return null;
    return latest.label || extractExcerptAtOffset(latest.charOffset);
  }, [activeSegment, structureSummary.outlineItems, storyDoc.content]);

  const handleProgressBarClick = (event: MouseEvent<HTMLDivElement>) => {
    if (segments.length <= 1) return;
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
    const targetIdx = Math.min(
      segments.length - 1,
      Math.floor(ratio * segments.length)
    );
    onJumpToSegment(targetIdx);
  };

  if (segments.length === 0) {
    return (
      <section
        aria-label="Empty manuscript"
        className="flex flex-col items-center justify-center text-center rounded-2xl bg-white dark:bg-[#161B22] border border-slate-200/80 dark:border-slate-800/80 px-6 py-16 gap-4"
      >
        <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
          No text to narrate yet
        </h2>
        <p className="max-w-md text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
          Paste or type any Hindi or English story in the editor, or import a .txt file to begin continuous audiobook narration.
        </p>
        <button
          type="button"
          onClick={onOpenEditor}
          className="inline-flex items-center gap-2 min-h-[44px] px-5 py-2.5 rounded-xl text-sm font-medium text-white bg-[#2B4C7E] hover:bg-[#223E68] dark:bg-[#7DA6E8] dark:text-[#0E1116] dark:hover:bg-[#93B6EC] transition-colors"
        >
          <PenLine className="w-4 h-4" aria-hidden="true" />
          <span>Open Editor</span>
        </button>
      </section>
    );
  }

  return (
    <section
      aria-label="Audiobook reading view"
      className="flex flex-col rounded-2xl bg-white dark:bg-[#161B22] border border-slate-200/80 dark:border-slate-800/80"
    >
      {/* Anchored Sticky Percentage Completion & Mood Spectrum Bar at Top of Content Area */}
      <div
        aria-label="Listening progress and narrative mood bar"
        className="sticky top-14 z-20 rounded-t-2xl bg-white/95 dark:bg-[#161B22]/95 backdrop-blur-md border-b border-slate-100 dark:border-slate-800/80 px-4 sm:px-7 py-2.5"
      >
        <div className="flex items-center justify-between gap-3 text-xs mb-1.5">
          <div className="min-w-0 flex items-center gap-2 text-slate-600 dark:text-slate-400">
            <span className="font-mono-num font-medium text-slate-800 dark:text-slate-200 shrink-0">
              Segment {currentIndex + 1} of {segments.length}
            </span>
            {activeMood && (
              <>
                <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
                  ·
                </span>
                <span
                  className={`inline-flex items-center gap-1.5 font-medium shrink-0 ${
                    activeMoodStyle
                      ? activeMoodStyle.textAccent
                      : "text-slate-700 dark:text-slate-300"
                  }`}
                >
                  {activeMoodStyle && (
                    <span
                      aria-hidden="true"
                      className={`w-2 h-2 rounded-[2px] ${activeMoodStyle.barFill}`}
                    />
                  )}
                  <span>{activeMood}</span>
                </span>
              </>
            )}
            {activeChapterLabel && (
              <>
                <span
                  aria-hidden="true"
                  className="hidden sm:inline text-slate-300 dark:text-slate-600"
                >
                  ·
                </span>
                <span className="hidden sm:inline truncate font-prose text-slate-600 dark:text-slate-300">
                  {activeChapterLabel}
                </span>
              </>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="hidden sm:inline font-mono-num text-[11px] text-slate-500 dark:text-slate-400">
              {remainingMinutes > 0 ? `~${remainingMinutes} min left` : "Complete"}
            </span>
            <span
              className={`font-mono-num font-semibold ${
                activeMoodStyle
                  ? activeMoodStyle.textAccent
                  : "text-[#2B4C7E] dark:text-[#7DA6E8]"
              }`}
            >
              {overallReadingPercent}%
            </span>
          </div>
        </div>

        <div
          role="progressbar"
          aria-label="Story listening completion"
          aria-valuenow={overallReadingPercent}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuetext={`${overallReadingPercent}% complete, segment ${currentIndex + 1} of ${segments.length}${activeMood ? `, ${activeMood} mood` : ""}`}
          onClick={handleProgressBarClick}
          title={
            segments.length > 1
              ? "Click anywhere on the bar to jump to that segment"
              : undefined
          }
          className={`relative h-2.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden ${
            segments.length > 1 ? "cursor-pointer" : ""
          }`}
        >
          {hasMoodTags && moodColoringEnabled ? (
            <div className="flex h-full w-full gap-px">
              {segments.map((seg, idx) => {
                const segMood = segmentMoods[idx];
                const mStyle = getMoodStyle(segMood);
                const isDone = idx < currentIndex;
                const isCurr = idx === currentIndex;
                const fillClass = mStyle
                  ? mStyle.barFill
                  : "bg-[#2B4C7E] dark:bg-[#7DA6E8]";
                const upcomingClass = mStyle
                  ? mStyle.barUpcoming
                  : "bg-slate-200 dark:bg-slate-700";

                return (
                  <div
                    key={`prog-${seg.index}`}
                    className={`relative h-full flex-1 overflow-hidden ${upcomingClass}`}
                  >
                    {(isDone || isCurr) && (
                      <div
                        className={`h-full transition-[width] duration-200 ease-out ${fillClass}`}
                        style={{
                          width: isDone
                            ? "100%"
                            : `${Math.max(8, Math.round(activeSegmentProgress * 100))}%`,
                        }}
                      />
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <div
              className="h-full rounded-full bg-[#2B4C7E] dark:bg-[#7DA6E8] transition-[width] duration-200 ease-out"
              style={{ width: `${overallProgressRatio.toFixed(2)}%` }}
            />
          )}
        </div>
      </div>

      {/* Main Reading Content Area */}
      <div className="flex flex-col gap-5 p-4 sm:p-7 pt-4 sm:pt-5">
        {/* Document Header */}
        <div className="flex flex-col gap-3.5 pb-4 border-b border-slate-100 dark:border-slate-800/80">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100 text-balance">
              {storyDoc.title || "Untitled Story"}
            </h1>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
              <span>
                {isOnlineEngine
                  ? `Online AI Narration · ${storyDoc.geminiVoice}`
                  : "Offline Device Narration"}
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono-num">
                Segment {currentIndex + 1} of {segments.length} ({overallReadingPercent}%)
              </span>
              {isOnlineEngine && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-num">
                    {cachedIndices.size}/{segments.length} cached
                  </span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span className="font-mono-num">~{estMinutes} min</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setShowOutlinePanel((prev) => !prev)}
              aria-expanded={showOutlinePanel}
              aria-label="Narrative mood and story structure"
              title="Narrative moods, chapters, headers, and dialogue pacing"
              className={`min-h-[40px] px-3 rounded-xl text-xs font-medium transition-colors whitespace-nowrap inline-flex items-center gap-1.5 ${
                showOutlinePanel || structureTags.length > 0
                  ? "bg-[#2B4C7E]/12 text-[#2B4C7E] dark:bg-[#7DA6E8]/18 dark:text-[#7DA6E8]"
                  : "bg-slate-100 text-slate-700 hover:bg-slate-200/80 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
              }`}
            >
              {isAnalyzingStructure ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <ListTree className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>
                {isAnalyzingStructure
                  ? "Analyzing..."
                  : structureSummary.outlineItems.length > 0
                    ? `Mood & Outline (${structureSummary.outlineItems.length})`
                    : "Mood & Outline"}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setShowBookmarksPanel((prev) => !prev)}
              aria-expanded={showBookmarksPanel}
              aria-label={`Saved bookmarks (${bookmarks.length})`}
              className={`min-h-[40px] px-3 rounded-xl text-xs font-medium transition-colors whitespace-nowrap inline-flex items-center gap-1.5 ${
                showBookmarksPanel || bookmarks.length > 0
                  ? "bg-[#2B4C7E]/12 text-[#2B4C7E] dark:bg-[#7DA6E8]/18 dark:text-[#7DA6E8]"
                  : "bg-slate-100 text-slate-700 hover:bg-slate-200/80 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
              }`}
            >
              <Bookmark
                className={`w-3.5 h-3.5 ${bookmarks.length > 0 ? "fill-current" : ""}`}
                aria-hidden="true"
              />
              <span>
                Bookmarks
                {bookmarks.length > 0 && (
                  <span className="font-mono-num"> ({bookmarks.length})</span>
                )}
              </span>
            </button>
            <button
              type="button"
              onClick={onCycleFontSize}
              className="min-h-[40px] px-3 rounded-xl text-xs font-medium text-slate-700 dark:text-slate-300 bg-slate-100 hover:bg-slate-200/80 dark:bg-slate-800 dark:hover:bg-slate-700 transition-colors whitespace-nowrap"
              title="Adjust reading text size"
            >
              {fontSize === "normal"
                ? "Text: Normal"
                : fontSize === "large"
                  ? "Text: Large"
                  : "Text: XL"}
            </button>
            <button
              type="button"
              onClick={onToggleAutoScroll}
              aria-pressed={autoScroll}
              className={`min-h-[40px] px-3 rounded-xl text-xs font-medium transition-colors whitespace-nowrap ${
                autoScroll
                  ? "bg-[#2B4C7E]/12 text-[#2B4C7E] dark:bg-[#7DA6E8]/18 dark:text-[#7DA6E8]"
                  : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400"
              }`}
            >
              Auto-follow {autoScroll ? "On" : "Off"}
            </button>
            <button
              type="button"
              onClick={onExportPdf}
              disabled={isExportingPdf}
              aria-label="Export formatted manuscript as PDF"
              title="Download formatted printable PDF"
              className="min-h-[40px] px-3 rounded-xl text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-45 transition-colors whitespace-nowrap inline-flex items-center gap-1.5"
            >
              {isExportingPdf ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <FileText className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>{isExportingPdf ? "Exporting..." : "Export PDF"}</span>
            </button>
            <button
              type="button"
              onClick={onOpenEditor}
              aria-label="Edit text"
              className="min-h-[40px] px-3 rounded-xl text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap inline-flex items-center gap-1.5"
            >
              <PenLine className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Edit</span>
            </button>
          </div>
        </div>
      </div>

      {/* Semantic Narrative Structure & Chapters Outline Panel */}
      {showOutlinePanel && (
        <div
          aria-label="Story structure outline"
          className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 p-4 flex flex-col gap-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
              <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-200">
                <Sparkles
                  className="w-3.5 h-3.5 text-[#2B4C7E] dark:text-[#7DA6E8]"
                  aria-hidden="true"
                />
                <span>Narrative Mood & Structure</span>
              </span>
              {structureAnalyzedAt && (
                <>
                  <span aria-hidden="true" className="text-slate-400">·</span>
                  <span className="text-slate-500 dark:text-slate-400 font-mono-num">
                    {structureSummary.chapters} chapters · {structureSummary.headers} headers · {structureSummary.dialogues} dialogue
                  </span>
                </>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {hasMoodTags && (
                <button
                  type="button"
                  onClick={() => setMoodColoringEnabled((prev) => !prev)}
                  aria-pressed={moodColoringEnabled}
                  className={`min-h-[36px] px-3 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                    moodColoringEnabled
                      ? "bg-[#2B4C7E]/10 text-[#2B4C7E] dark:bg-[#7DA6E8]/15 dark:text-[#7DA6E8]"
                      : "bg-slate-200/70 text-slate-600 dark:bg-slate-800 dark:text-slate-400"
                  }`}
                >
                  Mood Colors {moodColoringEnabled ? "On" : "Off"}
                </button>
              )}
              <button
                type="button"
                onClick={onAnalyzeStructure}
                disabled={isAnalyzingStructure}
                className="min-h-[36px] px-3 rounded-lg text-xs font-medium text-[#2B4C7E] dark:text-[#7DA6E8] bg-[#2B4C7E]/10 hover:bg-[#2B4C7E]/15 dark:bg-[#7DA6E8]/15 dark:hover:bg-[#7DA6E8]/25 disabled:opacity-50 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                {isAnalyzingStructure ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                <span>
                  {isAnalyzingStructure
                    ? "Analyzing..."
                    : structureAnalyzedAt
                      ? "Re-analyze"
                      : "Analyze Story"}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setShowOutlinePanel(false)}
                aria-label="Close structure outline"
                className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800 transition-colors"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          {moodSummary.length > 0 && (
            <div
              aria-label="Narrative mood breakdown"
              className="flex flex-wrap items-center gap-x-4 gap-y-1.5 pt-1 border-t border-slate-200/70 dark:border-slate-800 text-xs"
            >
              {moodSummary.map(({ mood, count, firstSegmentIndex }) => {
                const mStyle = getMoodStyle(mood);
                return (
                  <button
                    key={mood}
                    type="button"
                    onClick={() => handleJumpAndScrollSegment(firstSegmentIndex)}
                    title={`Jump to first ${mood} segment`}
                    className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-300 hover:underline py-0.5"
                  >
                    <span
                      aria-hidden="true"
                      className={`w-2.5 h-2.5 rounded-[2px] ${mStyle?.barFill ?? "bg-slate-400"}`}
                    />
                    <span className={`font-medium ${mStyle?.textAccent ?? ""}`}>
                      {mood}
                    </span>
                    <span className="font-mono-num text-slate-500 dark:text-slate-400">
                      ({count})
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {structureAnalysisError && (
            <div
              role="alert"
              className="rounded-lg border border-rose-200 dark:border-rose-900/70 bg-rose-50/70 dark:bg-rose-950/30 px-3 py-2 text-xs text-rose-800 dark:text-rose-200"
            >
              {structureAnalysisError}
            </div>
          )}

          {isAnalyzingStructure && !structureAnalyzedAt ? (
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              Analyzing emotional moods, chapters, section headers, and dialogue turns across your story...
            </p>
          ) : structureSummary.outlineItems.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              {structureAnalyzedAt
                ? structureSummary.dialogues > 0
                  ? `No chapter or section headers detected in this story. ${structureSummary.dialogues} dialogue ${structureSummary.dialogues === 1 ? "block is" : "blocks are"} tagged below for conversational pacing.`
                  : "This manuscript reads as continuous narrative prose without separate chapter or header breaks."
                : "Run semantic analysis to tag chapters, narrative headers, and dialogue blocks automatically."}
            </p>
          ) : (
            <ul className="flex flex-col gap-1.5">
              {structureSummary.outlineItems.map((tag) => {
                const segIdx = resolveOffsetSegmentIndex(tag.charOffset);
                const isActiveTarget = segIdx === currentIndex;
                const headingText =
                  tag.label || extractExcerptAtOffset(tag.charOffset);
                return (
                  <li key={`outline-${tag.paragraphIndex}-${tag.charOffset}`}>
                    <button
                      type="button"
                      onClick={() => handleJumpToOffset(tag.charOffset)}
                      className={`w-full text-left flex items-center justify-between gap-3 rounded-lg border px-3 py-2 transition-colors ${
                        isActiveTarget
                          ? "border-[#2B4C7E]/40 dark:border-[#7DA6E8]/45 bg-[#2B4C7E]/[0.07] dark:bg-[#7DA6E8]/[0.12]"
                          : "border-slate-200/70 dark:border-slate-800 bg-white dark:bg-[#161B22] hover:bg-slate-50 dark:hover:bg-slate-800/70"
                      }`}
                    >
                      <div className="min-w-0 flex items-center gap-2.5">
                        {tag.type === "chapter" ? (
                          <BookOpen
                            className="w-4 h-4 text-[#2B4C7E] dark:text-[#7DA6E8] shrink-0"
                            aria-hidden="true"
                          />
                        ) : (
                          <Heading2
                            className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0"
                            aria-hidden="true"
                          />
                        )}
                        <div className="min-w-0">
                          <p
                            className={`truncate font-prose text-sm ${
                              tag.type === "chapter"
                                ? "font-semibold text-slate-900 dark:text-slate-100"
                                : "font-medium text-slate-700 dark:text-slate-300"
                            }`}
                          >
                            {headingText}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            {tag.type === "chapter" ? "Chapter" : "Section Header"}
                            {" · "}
                            <span className="font-mono-num">
                              Segment {String(segIdx + 1).padStart(2, "0")}
                            </span>
                            {tag.pacingHint ? ` · ${tag.pacingHint}` : ""}
                          </p>
                        </div>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      {/* Saved Bookmarks Quick-Reference Panel */}
      {showBookmarksPanel && (
        <div
          aria-label="Saved bookmarks"
          className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 p-4 flex flex-col gap-3"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-200">
              <Bookmark
                className="w-3.5 h-3.5 text-[#2B4C7E] dark:text-[#7DA6E8]"
                aria-hidden="true"
              />
              <span>
                Saved Bookmarks
                {bookmarks.length > 0 && (
                  <span className="font-mono-num font-normal text-slate-500 dark:text-slate-400">
                    {" "}
                    · {bookmarks.length}
                  </span>
                )}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setShowBookmarksPanel(false)}
              aria-label="Close bookmarks panel"
              className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800 transition-colors"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          {bookmarks.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              No saved paragraphs yet. Tap the bookmark icon beside any paragraph below to save it for quick reference.
            </p>
          ) : (
            <ul className="flex flex-col gap-2">
              {bookmarks.map((bookmark) => {
                const segIdx = resolveOffsetSegmentIndex(bookmark.charOffset);
                const isActiveTarget = segIdx === currentIndex;
                return (
                  <li
                    key={bookmark.id}
                    className="flex items-start justify-between gap-2 rounded-lg border border-slate-200/70 dark:border-slate-800 bg-white dark:bg-[#161B22] p-2.5"
                  >
                    <button
                      type="button"
                      onClick={() => handleJumpToOffset(bookmark.charOffset)}
                      className="min-w-0 flex-1 text-left group/bm"
                    >
                      <div className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                        <span
                          className={`font-mono-num font-semibold ${
                            isActiveTarget
                              ? "text-[#2B4C7E] dark:text-[#7DA6E8]"
                              : "text-slate-700 dark:text-slate-300"
                          }`}
                        >
                          Segment {String(segIdx + 1).padStart(2, "0")}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="group-hover/bm:text-[#2B4C7E] dark:group-hover/bm:text-[#7DA6E8] transition-colors">
                          Jump & narrate
                        </span>
                      </div>
                      <p className="mt-1 font-prose text-sm text-slate-800 dark:text-slate-200 line-clamp-2 leading-relaxed">
                        {bookmark.excerpt}
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => onRemoveBookmark(bookmark.id)}
                      aria-label="Remove bookmark"
                      title="Remove bookmark"
                      className="min-h-[40px] min-w-[40px] shrink-0 inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-rose-600 dark:text-slate-500 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors"
                    >
                      <X className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      {/* Actionable Error & Recovery Banner */}
      {error && (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 dark:border-rose-900/70 bg-rose-50/70 dark:bg-rose-950/30 p-4 flex flex-col gap-3"
        >
          <div className="flex items-start gap-3">
            <AlertCircle
              className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5"
              aria-hidden="true"
            />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-rose-900 dark:text-rose-200">
                Segment {error.segmentIndex + 1} could not be narrated
              </p>
              <p className="mt-1 text-sm text-rose-800 dark:text-rose-300 leading-relaxed">
                {error.message}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 pl-8">
            <button
              type="button"
              onClick={onRetry}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-4 py-2 rounded-xl text-xs font-medium text-white bg-rose-700 hover:bg-rose-800 dark:bg-rose-500 dark:text-slate-950 dark:hover:bg-rose-400 transition-colors whitespace-nowrap"
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Retry Segment</span>
            </button>

            {error.suggestOfflineFallback && isOnlineEngine && (
              <button
                type="button"
                onClick={onSwitchToOffline}
                className="inline-flex items-center gap-1.5 min-h-[40px] px-4 py-2 rounded-xl text-xs font-medium text-slate-900 dark:text-slate-100 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors whitespace-nowrap"
              >
                <WifiOff className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Switch to Offline Device Narration</span>
              </button>
            )}
          </div>
        </div>
      )}

      {storageWarning && (
        <div
          role="status"
          className="rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/30 px-4 py-3 text-xs text-amber-900 dark:text-amber-200"
        >
          {storageWarning}
        </div>
      )}

      {/* Verbatim Ordered Manuscript Segments + Color-Coded Vertical Mood Scrollbar Rail */}
      <div className="relative flex items-start gap-3">
        <div className="min-w-0 flex-1 flex flex-col gap-3">
        {segments.map((segment) => {
          const isCurrent = segment.index === currentIndex;
          const isCompleted = segment.index < currentIndex;
          const isPlayingThis = isCurrent && status === "playing";
          const isPausedThis = isCurrent && status === "paused";
          const isLoadingThis = isCurrent && status === "loading";
          const isCached = isOnlineEngine && cachedIndices.has(segment.index);
          const isPrefetching =
            isOnlineEngine && prefetchingIndex === segment.index && !isCached;

          const segmentPercent = isCurrent
            ? Math.round(activeSegmentProgress * 100)
            : isCompleted
              ? 100
              : 0;

          const segmentParagraphs = isCurrent
            ? activeParagraphs
            : splitSegmentIntoParagraphs(segment.text);

          const primarySegmentTag = getPrimaryTagForSegment(
            segment,
            structureTags
          );
          const isChapterSegment = primarySegmentTag?.type === "chapter";
          const isHeaderSegment = primarySegmentTag?.type === "header";
          const segmentMood = segmentMoods[segment.index];
          const moodStyle = moodColoringEnabled ? getMoodStyle(segmentMood) : null;

          const segmentBookmarkCount = segmentParagraphs.reduce(
            (count, para) =>
              bookmarkedOffsets.has(segment.startOffset + para.start)
                ? count + 1
                : count,
            0
          );

          const cardSurfaceClass = isCurrent
            ? moodStyle
              ? moodStyle.segmentActiveSurface
              : "bg-[#2B4C7E]/[0.08] dark:bg-[#7DA6E8]/[0.13] border-[#2B4C7E]/40 dark:border-[#7DA6E8]/45 shadow-xs"
            : moodStyle
              ? `${moodStyle.segmentIdleSurface}${isActivelyNarrating ? " opacity-75 hover:opacity-100" : ""}`
              : isChapterSegment
                ? "bg-slate-50/75 dark:bg-slate-900/45 border-slate-200/80 dark:border-slate-800/80 hover:border-slate-300 dark:hover:border-slate-700"
                : isActivelyNarrating
                  ? "bg-transparent border-transparent opacity-70 hover:opacity-100 hover:bg-slate-50 dark:hover:bg-slate-800/40 hover:border-slate-200/70 dark:hover:border-slate-800"
                  : "bg-transparent border-transparent hover:bg-slate-50 dark:hover:bg-slate-800/40 hover:border-slate-200/70 dark:hover:border-slate-800";

          return (
            <div
              key={`${segment.index}-${segment.startOffset}`}
              ref={(node) => {
                if (node) {
                  segmentNodesRef.current.set(segment.index, node);
                } else {
                  segmentNodesRef.current.delete(segment.index);
                }
                if (isCurrent) {
                  activeSegRef.current = node;
                }
              }}
              aria-current={isCurrent ? "true" : undefined}
              className={`group w-full text-left rounded-xl p-4 sm:p-5 transition-all duration-200 border ${
                isChapterSegment && segment.index > 0 ? "mt-3" : ""
              } ${cardSurfaceClass}`}
            >
              {/* Quiet inline segment header — clickable to jump playback */}
              <button
                type="button"
                onClick={() => onJumpToSegment(segment.index)}
                className="w-full text-left flex items-center justify-between gap-3 mb-2.5 text-xs text-slate-500 dark:text-slate-400"
              >
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <span
                    className={`font-mono-num font-semibold ${
                      isCurrent
                        ? moodStyle
                          ? moodStyle.textAccent
                          : "text-[#2B4C7E] dark:text-[#7DA6E8]"
                        : "text-slate-600 dark:text-slate-300"
                    }`}
                  >
                    {String(segment.index + 1).padStart(2, "0")}
                  </span>

                  {primarySegmentTag && primarySegmentTag.type !== "narration" && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span
                        className={`font-medium ${
                          isChapterSegment || isHeaderSegment
                            ? "text-[#2B4C7E] dark:text-[#7DA6E8]"
                            : "text-slate-700 dark:text-slate-300"
                        }`}
                      >
                        {primarySegmentTag.type === "chapter"
                          ? "Chapter"
                          : primarySegmentTag.type === "header"
                            ? "Section Header"
                            : primarySegmentTag.label
                              ? `Dialogue (${primarySegmentTag.label})`
                              : "Dialogue"}
                      </span>
                    </>
                  )}

                  {segmentMood && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span
                        className={`inline-flex items-center gap-1 font-medium ${
                          moodStyle
                            ? moodStyle.textAccent
                            : "text-slate-600 dark:text-slate-300"
                        }`}
                      >
                        {moodStyle && (
                          <span
                            aria-hidden="true"
                            className={`w-1.5 h-1.5 rounded-[2px] ${moodStyle.barFill}`}
                          />
                        )}
                        <span>{segmentMood}</span>
                      </span>
                    </>
                  )}

                  {isPlayingThis && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-medium text-[#2B4C7E] dark:text-[#7DA6E8]">
                        Now Narrating
                        {segmentPercent > 0 ? ` (${segmentPercent}%)` : ""}
                      </span>
                    </>
                  )}

                  {isPausedThis && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-medium text-slate-700 dark:text-slate-300">
                        Paused{segmentPercent > 0 ? ` (${segmentPercent}%)` : ""}
                      </span>
                    </>
                  )}

                  {!isCurrent && isCompleted && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-slate-400 dark:text-slate-500">
                        Played
                      </span>
                    </>
                  )}

                  <span aria-hidden="true">·</span>
                  <span className="font-mono-num">{segment.wordCount} words</span>

                  {segmentBookmarkCount > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-medium text-[#2B4C7E] dark:text-[#7DA6E8]">
                        {segmentBookmarkCount === 1
                          ? "Bookmarked"
                          : `${segmentBookmarkCount} bookmarked`}
                      </span>
                    </>
                  )}

                  {isOnlineEngine && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>
                        {isLoadingThis
                          ? retryState
                            ? `${retryState.reason} · Retrying in ${Math.max(
                                1,
                                Math.ceil(retryState.delayMs / 1000)
                              )}s (${retryState.attempt}/${retryState.maxAttempts})`
                            : "Generating audio..."
                          : isPrefetching
                            ? "Preparing next..."
                            : isCached
                              ? "Cached locally"
                              : "Ready to stream"}
                      </span>
                    </>
                  )}
                </div>

                {isLoadingThis && (
                  <Loader2
                    className="w-4 h-4 animate-spin text-[#2B4C7E] dark:text-[#7DA6E8] shrink-0"
                    aria-label="Generating narration"
                  />
                )}
                {isPlayingThis && (
                  <Volume2
                    className="w-4 h-4 text-[#2B4C7E] dark:text-[#7DA6E8] shrink-0"
                    aria-label="Currently playing"
                  />
                )}
                {isPausedThis && (
                  <Pause
                    className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0"
                    aria-label="Paused here"
                  />
                )}
              </button>

              {/* Verbatim Paragraphs with Semantic Structure Styling & Per-Paragraph Bookmark Action */}
              <div className="flex flex-col gap-3">
                {segmentParagraphs.map((para) => {
                  const absoluteOffset = segment.startOffset + para.start;
                  const isBookmarked = bookmarkedOffsets.has(absoluteOffset);
                  const paraTag = tagByOffset.get(absoluteOffset);
                  const paraType = paraTag?.type ?? "narration";
                  const isActivePara =
                    isCurrent &&
                    (isPlayingThis || isPausedThis || isLoadingThis) &&
                    para.index === activeParagraphIdx;
                  const isEarlierParaInActiveSeg =
                    isCurrent &&
                    segmentParagraphs.length > 1 &&
                    (isPlayingThis || isPausedThis) &&
                    para.index < activeParagraphIdx;

                  const paraContainerClass =
                    isActivePara && segmentParagraphs.length > 1
                      ? "rounded-lg bg-[#2B4C7E]/[0.11] dark:bg-[#7DA6E8]/[0.18] px-3 py-2 -mx-3"
                      : paraType === "dialogue"
                        ? "rounded-lg border border-slate-200/75 dark:border-slate-700/65 bg-slate-50/75 dark:bg-slate-800/35 px-3.5 py-2.5"
                        : "";

                  const proseTypographyClass =
                    paraType === "chapter"
                      ? "font-prose text-xl sm:text-2xl font-bold tracking-tight leading-snug"
                      : paraType === "header"
                        ? "font-prose text-lg sm:text-xl font-semibold tracking-tight leading-snug"
                        : `font-prose ${FONT_SIZE_CLASSES[fontSize]}`;

                  const proseColorClass =
                    isActivePara && segmentParagraphs.length > 1
                      ? "text-slate-950 dark:text-white"
                      : isCurrent
                        ? isEarlierParaInActiveSeg
                          ? "text-slate-600 dark:text-slate-400"
                          : "text-slate-950 dark:text-white"
                        : paraType === "chapter" || paraType === "header"
                          ? "text-slate-900 dark:text-slate-100"
                          : isCompleted
                            ? "text-slate-500 dark:text-slate-400"
                            : "text-slate-700 dark:text-slate-300";

                  return (
                    <div
                      key={`${segment.index}-p-${para.index}`}
                      ref={(node) => {
                        if (node) {
                          paragraphNodesRef.current.set(absoluteOffset, node);
                        } else {
                          paragraphNodesRef.current.delete(absoluteOffset);
                        }
                        if (isActivePara) {
                          activeParagraphRef.current = node;
                        }
                      }}
                      className={`group/para flex items-start justify-between gap-2 transition-colors duration-200 ${paraContainerClass}`}
                    >
                      <button
                        type="button"
                        onClick={() => onJumpToSegment(segment.index)}
                        className="min-w-0 flex-1 text-left"
                      >
                        {paraType === "dialogue" && (
                          <span className="mb-1 flex items-center gap-1.5 text-[11px] font-medium text-[#2B4C7E] dark:text-[#7DA6E8]">
                            <MessageSquareQuote
                              className="w-3.5 h-3.5 shrink-0"
                              aria-hidden="true"
                            />
                            <span>
                              {paraTag?.label
                                ? `Dialogue · ${paraTag.label}`
                                : "Dialogue"}
                            </span>
                          </span>
                        )}
                        {paraType === "chapter" && (
                          <span className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#2B4C7E] dark:text-[#7DA6E8]">
                            <BookOpen
                              className="w-3.5 h-3.5 shrink-0"
                              aria-hidden="true"
                            />
                            <span>Chapter</span>
                          </span>
                        )}
                        {paraType === "header" && (
                          <span className="mb-1 flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                            <Heading2
                              className="w-3.5 h-3.5 shrink-0"
                              aria-hidden="true"
                            />
                            <span>Section Header</span>
                          </span>
                        )}
                        <span
                          className={`block whitespace-pre-wrap transition-colors duration-200 ${proseTypographyClass} ${proseColorClass}`}
                        >
                          {para.text}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => onToggleBookmark(absoluteOffset, para.text)}
                        aria-pressed={isBookmarked}
                        aria-label={
                          isBookmarked
                            ? "Remove paragraph bookmark"
                            : "Bookmark this paragraph"
                        }
                        title={
                          isBookmarked
                            ? "Remove bookmark"
                            : "Bookmark paragraph"
                        }
                        className={`shrink-0 h-11 w-11 sm:h-9 sm:w-9 -mr-1.5 -mt-1 inline-flex items-center justify-center rounded-lg transition-all ${
                          isBookmarked
                            ? "text-[#2B4C7E] dark:text-[#7DA6E8] bg-[#2B4C7E]/10 dark:bg-[#7DA6E8]/15 opacity-100"
                            : "text-slate-400 dark:text-slate-500 opacity-70 sm:opacity-35 group-hover/para:opacity-100 group-hover:opacity-80 hover:text-[#2B4C7E] dark:hover:text-[#7DA6E8] hover:bg-slate-100 dark:hover:bg-slate-800 focus-visible:opacity-100"
                        }`}
                      >
                        <Bookmark
                          className={`w-4 h-4 ${isBookmarked ? "fill-current" : ""}`}
                          aria-hidden="true"
                        />
                      </button>
                    </div>
                  );
                })}
              </div>

              {/* Live Segment Synchronization Progress Hairline */}
              {isCurrent && (isPlayingThis || isPausedThis) && (
                <div
                  aria-hidden="true"
                  className="mt-4 h-1 w-full rounded-full bg-slate-200/70 dark:bg-slate-700/60 overflow-hidden"
                >
                  <div
                    className={`h-full rounded-full transition-all duration-150 ${
                      moodStyle
                        ? moodStyle.barFill
                        : "bg-[#2B4C7E] dark:bg-[#7DA6E8]"
                    }`}
                    style={{ width: `${Math.max(2, segmentPercent)}%` }}
                  />
                </div>
              )}
            </div>
          );
        })}
        </div>

        {/* Color-Coded Vertical Mood Scrollbar Rail */}
        {hasMoodTags && moodColoringEnabled && segments.length > 1 && (
          <nav
            aria-label="Narrative mood scrollbar"
            className="hidden sm:flex sticky top-36 shrink-0 flex-col gap-1 w-3 py-1 max-h-[calc(100dvh-14rem)]"
          >
            {segments.map((seg, idx) => {
              const segMood = segmentMoods[idx];
              const mStyle = getMoodStyle(segMood);
              const isCurr = idx === currentIndex;
              const isDone = idx < currentIndex;

              return (
                <button
                  key={`rail-${seg.index}`}
                  type="button"
                  onClick={() => handleJumpAndScrollSegment(seg.index)}
                  aria-current={isCurr ? "true" : undefined}
                  aria-label={`Segment ${seg.index + 1}${segMood ? `, ${segMood} mood` : ""}`}
                  title={`Segment ${seg.index + 1}${segMood ? ` · ${segMood}` : ""}`}
                  style={{ flexGrow: Math.max(1, Math.min(4, Math.ceil(seg.wordCount / 35))) }}
                  className={`min-h-[10px] w-full rounded-full transition-all duration-150 hover:scale-x-125 ${
                    mStyle
                      ? isCurr
                        ? `${mStyle.barFill} ${mStyle.railActiveRing} scale-x-125`
                        : isDone
                          ? mStyle.railSwatch
                          : `${mStyle.barUpcoming} hover:opacity-100`
                      : isCurr
                        ? "bg-[#2B4C7E] dark:bg-[#7DA6E8] ring-2 ring-[#2B4C7E]/50"
                        : "bg-slate-200 dark:bg-slate-700"
                  }`}
                />
              );
            })}
          </nav>
        )}
      </div>
      </div>
    </section>
  );
}
