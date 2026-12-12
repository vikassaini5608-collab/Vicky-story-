import type {
  NarrativeBlockTag,
  NarrativeBlockType,
  NarrativeMood,
  TextSegment,
} from "../types/story.ts";

export interface StoryParagraphSpan {
  index: number;
  charOffset: number;
  endOffset: number;
  text: string;
}

export interface MoodVisualStyle {
  mood: NarrativeMood;
  textAccent: string;
  segmentIdleSurface: string;
  segmentActiveSurface: string;
  barFill: string;
  barUpcoming: string;
  railSwatch: string;
  railActiveRing: string;
  swatchHex: string;
}

export const NARRATIVE_MOODS: readonly NarrativeMood[] = [
  "Tense",
  "Dramatic",
  "Mysterious",
  "Melancholic",
  "Romantic",
  "Joyful",
  "Calm",
] as const;

export const MOOD_STYLES: Record<NarrativeMood, MoodVisualStyle> = {
  Tense: {
    mood: "Tense",
    textAccent: "text-rose-700 dark:text-rose-300",
    segmentIdleSurface:
      "bg-rose-50/40 dark:bg-rose-950/15 border-rose-200/60 dark:border-rose-900/40 hover:bg-rose-50/75 dark:hover:bg-rose-950/25 hover:border-rose-300/70 dark:hover:border-rose-800/60",
    segmentActiveSurface:
      "bg-rose-50/90 dark:bg-rose-950/35 border-rose-400/70 dark:border-rose-500/60 shadow-xs",
    barFill: "bg-rose-500 dark:bg-rose-400",
    barUpcoming: "bg-rose-200/80 dark:bg-rose-900/50",
    railSwatch: "bg-rose-500/80 dark:bg-rose-400/80",
    railActiveRing: "ring-2 ring-rose-600 dark:ring-rose-300",
    swatchHex: "#E11D48",
  },
  Dramatic: {
    mood: "Dramatic",
    textAccent: "text-orange-700 dark:text-orange-300",
    segmentIdleSurface:
      "bg-orange-50/40 dark:bg-orange-950/15 border-orange-200/60 dark:border-orange-900/40 hover:bg-orange-50/75 dark:hover:bg-orange-950/25 hover:border-orange-300/70 dark:hover:border-orange-800/60",
    segmentActiveSurface:
      "bg-orange-50/90 dark:bg-orange-950/35 border-orange-400/70 dark:border-orange-500/60 shadow-xs",
    barFill: "bg-orange-500 dark:bg-orange-400",
    barUpcoming: "bg-orange-200/80 dark:bg-orange-900/50",
    railSwatch: "bg-orange-500/80 dark:bg-orange-400/80",
    railActiveRing: "ring-2 ring-orange-600 dark:ring-orange-300",
    swatchHex: "#EA580C",
  },
  Mysterious: {
    mood: "Mysterious",
    textAccent: "text-violet-700 dark:text-violet-300",
    segmentIdleSurface:
      "bg-violet-50/40 dark:bg-violet-950/15 border-violet-200/60 dark:border-violet-900/40 hover:bg-violet-50/75 dark:hover:bg-violet-950/25 hover:border-violet-300/70 dark:hover:border-violet-800/60",
    segmentActiveSurface:
      "bg-violet-50/90 dark:bg-violet-950/35 border-violet-400/70 dark:border-violet-500/60 shadow-xs",
    barFill: "bg-violet-500 dark:bg-violet-400",
    barUpcoming: "bg-violet-200/80 dark:bg-violet-900/50",
    railSwatch: "bg-violet-500/80 dark:bg-violet-400/80",
    railActiveRing: "ring-2 ring-violet-600 dark:ring-violet-300",
    swatchHex: "#7C3AED",
  },
  Melancholic: {
    mood: "Melancholic",
    textAccent: "text-indigo-700 dark:text-indigo-300",
    segmentIdleSurface:
      "bg-indigo-50/40 dark:bg-indigo-950/15 border-indigo-200/60 dark:border-indigo-900/40 hover:bg-indigo-50/75 dark:hover:bg-indigo-950/25 hover:border-indigo-300/70 dark:hover:border-indigo-800/60",
    segmentActiveSurface:
      "bg-indigo-50/90 dark:bg-indigo-950/35 border-indigo-400/70 dark:border-indigo-500/60 shadow-xs",
    barFill: "bg-indigo-500 dark:bg-indigo-400",
    barUpcoming: "bg-indigo-200/80 dark:bg-indigo-900/50",
    railSwatch: "bg-indigo-500/80 dark:bg-indigo-400/80",
    railActiveRing: "ring-2 ring-indigo-600 dark:ring-indigo-300",
    swatchHex: "#4F46E5",
  },
  Romantic: {
    mood: "Romantic",
    textAccent: "text-pink-700 dark:text-pink-300",
    segmentIdleSurface:
      "bg-pink-50/40 dark:bg-pink-950/15 border-pink-200/60 dark:border-pink-900/40 hover:bg-pink-50/75 dark:hover:bg-pink-950/25 hover:border-pink-300/70 dark:hover:border-pink-800/60",
    segmentActiveSurface:
      "bg-pink-50/90 dark:bg-pink-950/35 border-pink-400/70 dark:border-pink-500/60 shadow-xs",
    barFill: "bg-pink-500 dark:bg-pink-400",
    barUpcoming: "bg-pink-200/80 dark:bg-pink-900/50",
    railSwatch: "bg-pink-500/80 dark:bg-pink-400/80",
    railActiveRing: "ring-2 ring-pink-600 dark:ring-pink-300",
    swatchHex: "#DB2777",
  },
  Joyful: {
    mood: "Joyful",
    textAccent: "text-amber-700 dark:text-amber-300",
    segmentIdleSurface:
      "bg-amber-50/45 dark:bg-amber-950/15 border-amber-200/65 dark:border-amber-900/40 hover:bg-amber-50/80 dark:hover:bg-amber-950/25 hover:border-amber-300/75 dark:hover:border-amber-800/60",
    segmentActiveSurface:
      "bg-amber-50/95 dark:bg-amber-950/35 border-amber-400/75 dark:border-amber-500/60 shadow-xs",
    barFill: "bg-amber-500 dark:bg-amber-400",
    barUpcoming: "bg-amber-200/80 dark:bg-amber-900/50",
    railSwatch: "bg-amber-500/80 dark:bg-amber-400/80",
    railActiveRing: "ring-2 ring-amber-600 dark:ring-amber-300",
    swatchHex: "#D97706",
  },
  Calm: {
    mood: "Calm",
    textAccent: "text-teal-700 dark:text-teal-300",
    segmentIdleSurface:
      "bg-teal-50/35 dark:bg-teal-950/12 border-teal-200/55 dark:border-teal-900/35 hover:bg-teal-50/70 dark:hover:bg-teal-950/22 hover:border-teal-300/65 dark:hover:border-teal-800/55",
    segmentActiveSurface:
      "bg-teal-50/85 dark:bg-teal-950/30 border-teal-400/70 dark:border-teal-500/55 shadow-xs",
    barFill: "bg-teal-500 dark:bg-teal-400",
    barUpcoming: "bg-teal-200/75 dark:bg-teal-900/45",
    railSwatch: "bg-teal-500/75 dark:bg-teal-400/75",
    railActiveRing: "ring-2 ring-teal-600 dark:ring-teal-300",
    swatchHex: "#0D9488",
  },
};

export function getMoodStyle(mood: NarrativeMood | undefined | null): MoodVisualStyle | null {
  if (!mood) return null;
  return MOOD_STYLES[mood] ?? null;
}

/**
 * Splits story content into ordered paragraphs using the exact same blank-line
 * rule as the chunker so paragraph indices and character offsets match 1:1.
 */
export function extractStoryParagraphs(text: string): StoryParagraphSpan[] {
  if (!text || !text.trim()) return [];
  const paragraphs: StoryParagraphSpan[] = [];
  const regex = /\n\s*\n+/g;
  let lastIndex = 0;
  let paragraphIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(text)) !== null) {
    const slice = text.slice(lastIndex, match.index);
    if (slice.trim().length > 0) {
      const leading = slice.length - slice.trimStart().length;
      const trailing = slice.length - slice.trimEnd().length;
      const start = lastIndex + leading;
      const end = match.index - trailing;
      paragraphs.push({
        index: paragraphIndex++,
        charOffset: start,
        endOffset: end,
        text: text.slice(start, end),
      });
    }
    lastIndex = match.index + match[0].length;
  }

  const tail = text.slice(lastIndex);
  if (tail.trim().length > 0) {
    const leading = tail.length - tail.trimStart().length;
    const trailing = tail.length - tail.trimEnd().length;
    const start = lastIndex + leading;
    const end = text.length - trailing;
    paragraphs.push({
      index: paragraphIndex,
      charOffset: start,
      endOffset: end,
      text: text.slice(start, end),
    });
  }

  return paragraphs;
}

/**
 * Fast deterministic 64-bit content fingerprint to detect when a story's text
 * has changed since its last semantic structure analysis.
 */
export function computeContentHash(text: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    h1 ^= code;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= code + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const part1 = (h1 >>> 0).toString(16).padStart(8, "0");
  const part2 = (h2 >>> 0).toString(16).padStart(8, "0");
  return `doc_${part1}${part2}_${text.length}`;
}

const BLOCK_PRIORITY: Record<NarrativeBlockType, number> = {
  chapter: 3,
  header: 2,
  dialogue: 1,
  narration: 0,
};

const MOOD_INTENSITY: Record<NarrativeMood, number> = {
  Dramatic: 6,
  Tense: 5,
  Mysterious: 4,
  Melancholic: 3,
  Romantic: 2,
  Joyful: 2,
  Calm: 1,
};

/**
 * Resolves the highest-priority semantic tag intersecting a text segment.
 */
export function getPrimaryTagForSegment(
  segment: TextSegment,
  tags: NarrativeBlockTag[] | undefined
): NarrativeBlockTag | null {
  if (!tags || tags.length === 0) return null;

  let best: NarrativeBlockTag | null = null;
  for (const tag of tags) {
    if (
      tag.charOffset >= segment.startOffset &&
      tag.charOffset < segment.endOffset
    ) {
      if (
        !best ||
        BLOCK_PRIORITY[tag.type] > BLOCK_PRIORITY[best.type]
      ) {
        best = tag;
      }
    }
  }
  return best;
}

/**
 * Resolves the dominant emotional mood for a text segment, falling back to
 * the latest preceding tagged paragraph when a long paragraph was split into
 * multiple sub-segments.
 */
export function getPrimaryMoodForSegment(
  segment: TextSegment,
  tags: NarrativeBlockTag[] | undefined
): NarrativeMood | null {
  if (!tags || tags.length === 0) return null;

  let bestMood: NarrativeMood | null = null;
  for (const tag of tags) {
    if (
      tag.mood &&
      tag.charOffset >= segment.startOffset &&
      tag.charOffset < segment.endOffset
    ) {
      if (!bestMood || MOOD_INTENSITY[tag.mood] > MOOD_INTENSITY[bestMood]) {
        bestMood = tag.mood;
      }
    }
  }
  if (bestMood) return bestMood;

  // Fallback for continuation sub-segments of a long split paragraph
  let precedingMood: NarrativeMood | null = null;
  for (const tag of tags) {
    if (tag.charOffset <= segment.startOffset && tag.mood) {
      precedingMood = tag.mood;
    } else if (tag.charOffset > segment.startOffset) {
      break;
    }
  }
  return precedingMood;
}

/**
 * Builds an expressive narration style directive for Gemini TTS by appending
 * concise semantic pacing, emotional mood, and subtle vocal pitch instructions.
 */
export function buildNarrationStyleForSegment(
  baseStyle: string,
  tag: NarrativeBlockTag | null,
  voicePitch = 1.0
): string {
  const cleanBase = baseStyle.trim();
  const cues: string[] = [];

  if (tag) {
    if (tag.type === "chapter") {
      cues.push(
        "Deliver this chapter heading with calm, dignified presence, measured slower pacing, and a clean concluding beat."
      );
    } else if (tag.type === "header") {
      cues.push(
        "Deliver this narrative section header clearly with a composed transitional cadence and brief pause."
      );
    } else if (tag.type === "dialogue") {
      cues.push(
        tag.label
          ? `Deliver this spoken dialogue by ${tag.label} with natural conversational inflection, distinct character presence, and authentic speech rhythm.`
          : "Deliver this spoken dialogue with lively, natural conversational inflection and authentic speech rhythm."
      );
    }

    if (tag.mood) {
      cues.push(`Emotional mood: ${tag.mood}.`);
    }

    if (tag.pacingHint && tag.pacingHint.trim().length > 0) {
      cues.push(`Tone cue: ${tag.pacingHint.trim()}.`);
    }
  }

  const pitchDelta = voicePitch - 1.0;
  if (pitchDelta <= -0.15) {
    cues.push(
      `Vocal pitch: noticeably deeper, warmer lower register (${voicePitch.toFixed(2)}x).`
    );
  } else if (pitchDelta <= -0.025) {
    cues.push(
      `Vocal pitch: slightly deeper, warmer tone (${voicePitch.toFixed(2)}x).`
    );
  } else if (pitchDelta >= 0.15) {
    cues.push(
      `Vocal pitch: noticeably brighter, lighter higher register (${voicePitch.toFixed(2)}x).`
    );
  } else if (pitchDelta >= 0.025) {
    cues.push(
      `Vocal pitch: slightly brighter, higher tone (${voicePitch.toFixed(2)}x).`
    );
  }

  if (cues.length === 0) return cleanBase;
  const suffix = cues.join(" ");
  return cleanBase ? `${cleanBase} ${suffix}` : suffix;
}

/**
 * Computes a natural silence beat (ms) between consecutive segments based on
 * narrative transitions (chapter openings, scene headers, dialogue turns).
 */
export function getInterSegmentPauseMs(
  prevType: NarrativeBlockType,
  nextType: NarrativeBlockType
): number {
  if (nextType === "chapter") return 900;
  if (prevType === "chapter") return 650;
  if (nextType === "header" || prevType === "header") return 480;
  if (
    (prevType === "dialogue" && nextType === "narration") ||
    (prevType === "narration" && nextType === "dialogue")
  ) {
    return 240;
  }
  return 0;
}

/**
 * Adjusts browser SpeechSynthesis rate and pitch subtly for offline pacing
 * cues on chapters, headers, and dialogue blocks, scaled by the user's basePitch.
 */
export function getOfflineSpeechProfile(
  baseRate: number,
  blockType: NarrativeBlockType,
  basePitch = 1.0
): { rate: number; pitch: number } {
  const clampRate = (r: number) => Math.min(2.2, Math.max(0.45, Number(r.toFixed(2))));
  const clampPitch = (p: number) => Math.min(2.0, Math.max(0.5, Number(p.toFixed(2))));

  switch (blockType) {
    case "chapter":
      return { rate: clampRate(baseRate * 0.88), pitch: clampPitch(basePitch * 0.95) };
    case "header":
      return { rate: clampRate(baseRate * 0.92), pitch: clampPitch(basePitch * 0.98) };
    case "dialogue":
      return { rate: clampRate(baseRate * 1.03), pitch: clampPitch(basePitch * 1.04) };
    default:
      return { rate: clampRate(baseRate), pitch: clampPitch(basePitch) };
  }
}
