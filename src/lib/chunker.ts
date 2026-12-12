import type {
  NarrativeBlockTag,
  NarrativeBlockType,
  NarrationEngine,
  TextSegment,
} from "../types/story.ts";
import { CHUNK_LIMITS } from "../types/story.ts";

export interface ChunkOptions {
  maxChars: number;
  structureTags?: NarrativeBlockTag[];
}

const ABBREVIATIONS = new Set([
  "mr.",
  "mrs.",
  "ms.",
  "dr.",
  "prof.",
  "sr.",
  "jr.",
  "st.",
  "vs.",
  "etc.",
  "e.g.",
  "i.e.",
  "no.",
  "vol.",
  "ch.",
  "fig.",
]);

export function getMaxCharsForEngine(engine: NarrationEngine): number {
  return engine === "online-gemini"
    ? CHUNK_LIMITS.onlineGemini
    : CHUNK_LIMITS.offlineDevice;
}

export function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).filter(Boolean).length;
}

export function detectTextLanguage(text: string): "Hindi" | "English" | "Hindi & English" | "Empty" {
  if (!text.trim()) return "Empty";
  const devanagariMatches = text.match(/[\u0900-\u097F]/g)?.length ?? 0;
  const latinMatches = text.match(/[A-Za-z]/g)?.length ?? 0;

  if (devanagariMatches > 0 && latinMatches > 0) {
    const ratio = devanagariMatches / (devanagariMatches + latinMatches);
    if (ratio >= 0.12 && ratio <= 0.88) return "Hindi & English";
    return ratio > 0.88 ? "Hindi" : "English";
  }
  if (devanagariMatches > 0) return "Hindi";
  return "English";
}

export function estimateListeningMinutes(wordCount: number, speed = 1.0): number {
  if (wordCount <= 0) return 0;
  const baseWordsPerMinute = 148;
  return Math.max(1, Math.round(wordCount / (baseWordsPerMinute * Math.max(0.5, speed))));
}

interface RawSpan {
  start: number;
  end: number;
  paragraphIndex: number;
}

function splitParagraphSpans(text: string): RawSpan[] {
  const spans: RawSpan[] = [];
  const regex = /\n\s*\n+/g;
  let lastIndex = 0;
  let paragraphIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(text)) !== null) {
    const slice = text.slice(lastIndex, match.index);
    if (slice.trim().length > 0) {
      const leading = slice.length - slice.trimStart().length;
      const trailing = slice.length - slice.trimEnd().length;
      spans.push({
        start: lastIndex + leading,
        end: match.index - trailing,
        paragraphIndex,
      });
      paragraphIndex++;
    }
    lastIndex = match.index + match[0].length;
  }

  const tail = text.slice(lastIndex);
  if (tail.trim().length > 0) {
    const leading = tail.length - tail.trimStart().length;
    const trailing = tail.length - tail.trimEnd().length;
    spans.push({
      start: lastIndex + leading,
      end: text.length - trailing,
      paragraphIndex,
    });
  }

  return spans;
}

function isSentenceTerminator(char: string): boolean {
  return (
    char === "." ||
    char === "!" ||
    char === "?" ||
    char === "।" ||
    char === "॥" ||
    char === "…"
  );
}

function isClosingPunctuation(char: string): boolean {
  return (
    char === '"' ||
    char === "'" ||
    char === "”" ||
    char === "’" ||
    char === ")" ||
    char === "]" ||
    char === "»"
  );
}

function splitIntoSentenceSpans(text: string, paraSpan: RawSpan): RawSpan[] {
  const sentences: RawSpan[] = [];
  let cursor = paraSpan.start;
  let i = paraSpan.start;

  while (i < paraSpan.end) {
    const ch = text[i];

    if (isSentenceTerminator(ch)) {
      // Avoid splitting decimal numbers like 3.14
      if (
        ch === "." &&
        i > paraSpan.start &&
        i + 1 < paraSpan.end &&
        /\d/.test(text[i - 1]) &&
        /\d/.test(text[i + 1])
      ) {
        i++;
        continue;
      }

      // Advance past repeated punctuation like "..." or "!!" or "।।"
      let endIdx = i + 1;
      while (endIdx < paraSpan.end && isSentenceTerminator(text[endIdx])) {
        endIdx++;
      }

      // Check common English abbreviations like "Dr." or "Mr."
      if (ch === "." && endIdx === i + 1) {
        const prefix = text.slice(cursor, endIdx);
        const lastWordMatch = prefix.match(/([A-Za-z.]+)$/);
        if (lastWordMatch && ABBREVIATIONS.has(lastWordMatch[1].toLowerCase())) {
          i = endIdx;
          continue;
        }
      }

      // Include immediately attached closing quotes or brackets
      while (endIdx < paraSpan.end && isClosingPunctuation(text[endIdx])) {
        endIdx++;
      }

      // Split if followed by whitespace, newline, or end of paragraph
      if (endIdx >= paraSpan.end || /\s/.test(text[endIdx])) {
        const rawSlice = text.slice(cursor, endIdx);
        const leading = rawSlice.length - rawSlice.trimStart().length;
        const trailing = rawSlice.length - rawSlice.trimEnd().length;
        if (rawSlice.trim().length > 0) {
          sentences.push({
            start: cursor + leading,
            end: endIdx - trailing,
            paragraphIndex: paraSpan.paragraphIndex,
          });
        }
        cursor = endIdx;
        while (cursor < paraSpan.end && /\s/.test(text[cursor])) {
          cursor++;
        }
        i = cursor;
        continue;
      }
    }

    i++;
  }

  if (cursor < paraSpan.end) {
    const tail = text.slice(cursor, paraSpan.end);
    const leading = tail.length - tail.trimStart().length;
    const trailing = tail.length - tail.trimEnd().length;
    if (tail.trim().length > 0) {
      sentences.push({
        start: cursor + leading,
        end: paraSpan.end - trailing,
        paragraphIndex: paraSpan.paragraphIndex,
      });
    }
  }

  return sentences;
}

function splitOversizedSpan(text: string, span: RawSpan, maxChars: number): RawSpan[] {
  const results: RawSpan[] = [];
  let start = span.start;

  while (start < span.end) {
    while (start < span.end && /\s/.test(text[start])) {
      start++;
    }
    if (start >= span.end) break;

    if (span.end - start <= maxChars) {
      let end = span.end;
      while (end > start && /\s/.test(text[end - 1])) end--;
      if (end > start) {
        results.push({ start, end, paragraphIndex: span.paragraphIndex });
      }
      break;
    }

    const windowEnd = Math.min(start + maxChars, span.end);
    const minBreak = start + Math.floor(maxChars * 0.45);

    // 1. Prefer clause boundary (, ; : — – newline)
    let splitAt = -1;
    for (let idx = windowEnd - 1; idx >= minBreak; idx--) {
      const ch = text[idx];
      if (
        (ch === "," || ch === ";" || ch === ":" || ch === "—" || ch === "–" || ch === "\n") &&
        (idx + 1 >= span.end || /\s/.test(text[idx + 1]) || ch === "\n")
      ) {
        splitAt = ch === "\n" ? idx : idx + 1;
        break;
      }
    }

    // 2. Fallback to nearest whitespace boundary
    if (splitAt === -1) {
      for (let idx = windowEnd; idx > start; idx--) {
        if (/\s/.test(text[idx])) {
          splitAt = idx;
          break;
        }
      }
    }

    // 3. Hard character split only for uninterrupted tokens longer than maxChars
    if (splitAt === -1 || splitAt <= start) {
      splitAt = windowEnd;
    }

    let trimmedEnd = splitAt;
    while (trimmedEnd > start && /\s/.test(text[trimmedEnd - 1])) {
      trimmedEnd--;
    }

    if (trimmedEnd > start) {
      results.push({
        start,
        end: trimmedEnd,
        paragraphIndex: span.paragraphIndex,
      });
    }

    start = splitAt;
  }

  return results;
}

/**
 * Intelligently chunks text of arbitrary length along paragraph and sentence
 * boundaries while preserving original wording and exact order.
 */
export function chunkStoryText(text: string, options: ChunkOptions): TextSegment[] {
  const maxChars = Math.max(40, Math.floor(options.maxChars));
  if (!text || !text.trim()) return [];

  const paragraphSpans = splitParagraphSpans(text);
  const tagByParagraphIndex = new Map<number, NarrativeBlockType>();
  if (options.structureTags && options.structureTags.length > 0) {
    for (const tag of options.structureTags) {
      tagByParagraphIndex.set(tag.paragraphIndex, tag.type);
    }
  }

  const mergedSpans: RawSpan[] = [];
  let pendingParagraphGroup: RawSpan | null = null;
  let pendingGroupType: NarrativeBlockType = "narration";

  for (const paraSpan of paragraphSpans) {
    const paraType: NarrativeBlockType =
      tagByParagraphIndex.get(paraSpan.paragraphIndex) ?? "narration";
    const isStandaloneHeading = paraType === "chapter" || paraType === "header";

    if (paraSpan.end - paraSpan.start <= maxChars) {
      if (isStandaloneHeading) {
        if (pendingParagraphGroup) {
          mergedSpans.push(pendingParagraphGroup);
          pendingParagraphGroup = null;
        }
        mergedSpans.push({ ...paraSpan });
        pendingGroupType = "narration";
        continue;
      }

      const canMergeWithPending =
        pendingParagraphGroup !== null &&
        pendingGroupType === paraType &&
        paraSpan.end - pendingParagraphGroup.start <= maxChars;

      if (canMergeWithPending && pendingParagraphGroup) {
        pendingParagraphGroup.end = paraSpan.end;
      } else {
        if (pendingParagraphGroup) {
          mergedSpans.push(pendingParagraphGroup);
        }
        pendingParagraphGroup = { ...paraSpan };
        pendingGroupType = paraType;
      }
      continue;
    }

    if (pendingParagraphGroup) {
      mergedSpans.push(pendingParagraphGroup);
      pendingParagraphGroup = null;
      pendingGroupType = "narration";
    }

    const sentenceSpans = splitIntoSentenceSpans(text, paraSpan);
    const atomicSpans: RawSpan[] = [];

    for (const sSpan of sentenceSpans) {
      if (sSpan.end - sSpan.start <= maxChars) {
        atomicSpans.push(sSpan);
      } else {
        atomicSpans.push(...splitOversizedSpan(text, sSpan, maxChars));
      }
    }

    // Greedily pack adjacent sentences within the same paragraph up to maxChars
    let current: RawSpan | null = null;
    for (const atom of atomicSpans) {
      if (!current) {
        current = { ...atom };
        continue;
      }

      if (atom.end - current.start <= maxChars) {
        current.end = atom.end;
      } else {
        mergedSpans.push(current);
        current = { ...atom };
      }
    }

    if (current) {
      mergedSpans.push(current);
    }
  }

  if (pendingParagraphGroup) {
    mergedSpans.push(pendingParagraphGroup);
  }

  return mergedSpans.map((span, index) => {
    const segmentText = text.slice(span.start, span.end);
    return {
      index,
      text: segmentText,
      startOffset: span.start,
      endOffset: span.end,
      paragraphIndex: span.paragraphIndex,
      wordCount: countWords(segmentText),
      charCount: segmentText.length,
    };
  });
}

/**
 * Deterministic 64-bit FNV-1a content hash for audio segment caching.
 * Changes whenever text, model, voice, or narration style changes.
 */
export function computeSegmentCacheKey(params: {
  text: string;
  model: string;
  voiceName: string;
  style: string;
}): string {
  const canonical = `${params.model}|${params.voiceName}|${params.style.trim()}|${params.text}`;
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;

  for (let i = 0; i < canonical.length; i++) {
    const code = canonical.charCodeAt(i);
    h1 ^= code;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= code + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }

  const part1 = (h1 >>> 0).toString(16).padStart(8, "0");
  const part2 = (h2 >>> 0).toString(16).padStart(8, "0");
  return `seg_${part1}${part2}_${canonical.length}`;
}
