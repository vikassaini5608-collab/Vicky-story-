import { useMemo, useState, type DragEvent } from "react";
import {
  Download,
  FilePlus2,
  FileText,
  Headphones,
  Loader2,
  Trash2,
} from "lucide-react";
import {
  countWords,
  detectTextLanguage,
  estimateListeningMinutes,
} from "../lib/chunker.ts";
import type { StoryDocument } from "../types/story.ts";

interface EditorViewProps {
  document: StoryDocument;
  segmentCount: number;
  cachedCount: number;
  lastSavedAt: number | null;
  isExportingPdf: boolean;
  onUpdateTitle: (title: string) => void;
  onUpdateContent: (content: string) => void;
  onCreateNew: () => void;
  onImportTextFile: (file: File) => void;
  onExportTextFile: () => void;
  onExportPdf: () => void;
  onStartListening: () => void;
}

export function EditorView({
  document: storyDoc,
  segmentCount,
  cachedCount,
  lastSavedAt,
  isExportingPdf,
  onUpdateTitle,
  onUpdateContent,
  onCreateNew,
  onImportTextFile,
  onExportTextFile,
  onExportPdf,
  onStartListening,
}: EditorViewProps) {
  const [isDragging, setIsDragging] = useState(false);

  const { wordCount, charCount, paragraphCount, language, estMinutes } = useMemo(() => {
    const words = countWords(storyDoc.content);
    const trimmed = storyDoc.content.trim();
    const paragraphs = trimmed
      ? trimmed.split(/\r?\n+/).filter((line) => line.trim().length > 0).length
      : 0;
    return {
      wordCount: words,
      charCount: storyDoc.content.length,
      paragraphCount: paragraphs,
      language: detectTextLanguage(storyDoc.content),
      estMinutes: estimateListeningMinutes(words, storyDoc.playbackSpeed),
    };
  }, [storyDoc.content, storyDoc.playbackSpeed]);

  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = () => {
    setIsDragging(false);
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);
    const file = event.dataTransfer.files?.[0];
    if (file) {
      onImportTextFile(file);
    }
  };

  const savedLabel = lastSavedAt
    ? `Saved ${new Date(lastSavedAt).toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
      })}`
    : "Saved locally";

  return (
    <section
      aria-label="Manuscript editor"
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className={`flex flex-col gap-5 rounded-2xl bg-white dark:bg-[#161B22] border transition-colors p-4 sm:p-7 ${
        isDragging
          ? "border-[#2B4C7E] dark:border-[#7DA6E8]"
          : "border-slate-200/80 dark:border-slate-800/80"
      }`}
    >
      {/* Title & quiet contextual actions */}
      <div className="flex flex-col gap-3 pb-4 border-b border-slate-100 dark:border-slate-800/80">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <input
            type="text"
            value={storyDoc.title}
            onChange={(e) => onUpdateTitle(e.target.value)}
            placeholder="Story title..."
            aria-label="Story title"
            className="w-full bg-transparent text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-600 focus:outline-none"
          />

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onStartListening}
              disabled={!storyDoc.content.trim()}
              className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2 rounded-xl text-sm font-medium text-white bg-[#2B4C7E] hover:bg-[#223E68] disabled:opacity-40 disabled:cursor-not-allowed dark:bg-[#7DA6E8] dark:text-[#0E1116] dark:hover:bg-[#93B6EC] transition-colors whitespace-nowrap shrink-0"
            >
              <Headphones className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Listen Now</span>
            </button>
            <button
              type="button"
              onClick={onCreateNew}
              title="New blank story"
              aria-label="Create new story"
              className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl text-slate-600 hover:text-slate-900 hover:bg-slate-100 dark:text-slate-400 dark:hover:text-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <FilePlus2 className="w-4 h-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={onExportPdf}
              disabled={!storyDoc.content.trim() || isExportingPdf}
              title="Download formatted printable PDF"
              aria-label="Export formatted manuscript as PDF"
              className="inline-flex items-center gap-1.5 min-h-[44px] px-3 rounded-xl text-xs font-medium text-slate-700 hover:text-slate-900 bg-slate-100 hover:bg-slate-200/80 disabled:opacity-35 disabled:cursor-not-allowed dark:text-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 transition-colors whitespace-nowrap shrink-0"
            >
              {isExportingPdf ? (
                <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />
              ) : (
                <FileText className="w-4 h-4 shrink-0" aria-hidden="true" />
              )}
              <span>{isExportingPdf ? "Exporting..." : "PDF"}</span>
            </button>
            <button
              type="button"
              onClick={onExportTextFile}
              disabled={!storyDoc.content}
              title="Download as .txt"
              aria-label="Export manuscript as .txt"
              className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl text-slate-600 hover:text-slate-900 hover:bg-slate-100 disabled:opacity-35 dark:text-slate-400 dark:hover:text-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <Download className="w-4 h-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => onUpdateContent("")}
              disabled={!storyDoc.content}
              title="Clear text"
              aria-label="Clear manuscript text"
              className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl text-slate-600 hover:text-rose-600 hover:bg-rose-50 disabled:opacity-35 dark:text-slate-400 dark:hover:text-rose-400 dark:hover:bg-rose-950/40 transition-colors"
            >
              <Trash2 className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Clean unboxed inline metadata — zero pills */}
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
          <span className="font-mono-num font-medium text-slate-700 dark:text-slate-300">
            {wordCount.toLocaleString()} {wordCount === 1 ? "word" : "words"}
          </span>
          <span aria-hidden="true">·</span>
          <span className="font-mono-num">
            {charCount.toLocaleString()} {charCount === 1 ? "char" : "chars"}
          </span>
          <span aria-hidden="true">·</span>
          <span className="font-mono-num">
            {segmentCount} {segmentCount === 1 ? "segment" : "segments"}
          </span>
          {storyDoc.engineMode === "online-gemini" && segmentCount > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-mono-num">{cachedCount} cached</span>
            </>
          )}
          {wordCount > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <span>{language}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono-num">~{estMinutes} min</span>
            </>
          )}
          <span aria-hidden="true">·</span>
          <span>{savedLabel}</span>
        </div>
      </div>

      {/* Unbounded verbatim text editor */}
      <div className="relative flex-1">
        <textarea
          value={storyDoc.content}
          onChange={(e) => onUpdateContent(e.target.value)}
          placeholder="Paste or type your Hindi or English story, chapter, article, or book here — or drop a .txt file anywhere on this page. Original wording is preserved verbatim without length limits."
          aria-label="Manuscript text"
          spellCheck={false}
          className="w-full min-h-[46dvh] lg:min-h-[58dvh] resize-y bg-transparent font-prose text-base sm:text-[17px] leading-[1.8] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none"
        />

        {isDragging && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center rounded-xl bg-[#2B4C7E]/10 dark:bg-[#7DA6E8]/15 border-2 border-dashed border-[#2B4C7E] dark:border-[#7DA6E8]">
            <p className="text-sm font-semibold text-[#2B4C7E] dark:text-[#7DA6E8]">
              Drop your .txt manuscript to import verbatim
            </p>
          </div>
        )}
      </div>

      {/* Live Word Count Footer Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-3 border-t border-slate-100 dark:border-slate-800/80">
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Saved automatically on this device and narrated word-for-word without omission.
        </p>

        <div
          role="status"
          aria-live="polite"
          aria-label="Live manuscript word count"
          className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-500 dark:text-slate-400 shrink-0"
        >
          <span className="font-mono-num font-semibold text-[#2B4C7E] dark:text-[#7DA6E8]">
            {wordCount.toLocaleString()} {wordCount === 1 ? "word" : "words"}
          </span>
          <span aria-hidden="true">·</span>
          <span className="font-mono-num">
            {charCount.toLocaleString()} {charCount === 1 ? "char" : "chars"}
          </span>
          <span aria-hidden="true">·</span>
          <span className="font-mono-num">
            {paragraphCount.toLocaleString()}{" "}
            {paragraphCount === 1 ? "paragraph" : "paragraphs"}
          </span>
          {wordCount > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-mono-num">~{estMinutes} min</span>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
