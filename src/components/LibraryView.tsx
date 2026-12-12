import { useMemo, useState } from "react";
import { BookOpen, FilePlus2, HardDrive, Search, Trash2, X } from "lucide-react";
import {
  chunkStoryText,
  countWords,
  detectTextLanguage,
  getMaxCharsForEngine,
} from "../lib/chunker.ts";
import { formatBytes } from "../lib/storage.ts";
import type { StoryDocument } from "../types/story.ts";

interface LibraryViewProps {
  documents: StoryDocument[];
  activeDocumentId: string;
  cacheStats: { count: number; totalBytes: number };
  onSelectDocument: (docId: string, openInListen?: boolean) => void;
  onCreateDocument: () => void;
  onDeleteDocument: (docId: string) => void;
  onClearAudioCache: () => void;
}

function getPreviewSnippet(content: string, normalizedQuery: string): string {
  const trimmed = content.trim();
  if (!trimmed) return "";

  if (normalizedQuery) {
    const matchIndex = trimmed.toLocaleLowerCase().indexOf(normalizedQuery);
    if (matchIndex !== -1) {
      const start = Math.max(0, matchIndex - 45);
      const end = Math.min(trimmed.length, matchIndex + normalizedQuery.length + 95);
      const prefix = start > 0 ? "…" : "";
      const suffix = end < trimmed.length ? "…" : "";
      return `${prefix}${trimmed.slice(start, end).replace(/\s+/g, " ")}${suffix}`;
    }
  }

  return trimmed.slice(0, 140) + (trimmed.length > 140 ? "…" : "");
}

export function LibraryView({
  documents,
  activeDocumentId,
  cacheStats,
  onSelectDocument,
  onCreateDocument,
  onDeleteDocument,
  onClearAudioCache,
}: LibraryViewProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [confirmClearCache, setConfirmClearCache] = useState(false);

  const normalizedQuery = searchQuery.trim().toLocaleLowerCase();

  const filteredDocuments = useMemo(() => {
    if (!normalizedQuery) return documents;
    return documents.filter((doc) => {
      const titleMatch = (doc.title || "Untitled Story")
        .toLocaleLowerCase()
        .includes(normalizedQuery);
      if (titleMatch) return true;
      return doc.content.toLocaleLowerCase().includes(normalizedQuery);
    });
  }, [documents, normalizedQuery]);

  return (
    <section
      aria-label="Local story library"
      className="flex flex-col gap-5 rounded-2xl bg-white dark:bg-[#161B22] border border-slate-200/80 dark:border-slate-800/80 p-4 sm:p-7"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100 dark:border-slate-800/80">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Local Library
          </h1>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Stored on this device with automatic reading position and audio cache — no account required.
          </p>
        </div>

        <button
          type="button"
          onClick={onCreateDocument}
          className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2 rounded-xl text-sm font-medium text-white bg-[#2B4C7E] hover:bg-[#223E68] dark:bg-[#7DA6E8] dark:text-[#0E1116] dark:hover:bg-[#93B6EC] transition-colors whitespace-nowrap"
        >
          <FilePlus2 className="w-4 h-4" aria-hidden="true" />
          <span>New Story</span>
        </button>
      </div>

      {/* Global Library Search Bar (Title & Full Content) */}
      <div className="flex flex-col gap-2">
        <div className="relative flex items-center">
          <Search
            className="pointer-events-none absolute left-3.5 w-4 h-4 text-slate-400 dark:text-slate-500"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape" && searchQuery) {
                setSearchQuery("");
              }
            }}
            placeholder="Search saved stories by title or content (Hindi or English)..."
            aria-label="Search saved stories by title or content"
            className="w-full min-h-[44px] pl-10 pr-11 py-2.5 rounded-xl text-sm bg-slate-50 dark:bg-[#0E1116] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-[#2B4C7E] dark:focus:border-[#7DA6E8] transition-colors"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              aria-label="Clear search"
              className="absolute right-0.5 min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 transition-colors"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          )}
        </div>

        {normalizedQuery && (
          <p
            role="status"
            aria-live="polite"
            className="text-xs text-slate-500 dark:text-slate-400 font-mono-num"
          >
            Showing {filteredDocuments.length} of {documents.length}{" "}
            {documents.length === 1 ? "story" : "stories"}
          </p>
        )}
      </div>

      {/* Document List */}
      {filteredDocuments.length === 0 ? (
        <div className="py-10 text-center flex flex-col items-center gap-3">
          <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
            No stories match &ldquo;{searchQuery.trim()}&rdquo;
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Try a different title, phrase, or keyword in Hindi or English.
          </p>
          <button
            type="button"
            onClick={() => setSearchQuery("")}
            className="min-h-[44px] px-4 rounded-xl text-xs font-medium text-[#2B4C7E] dark:text-[#7DA6E8] bg-[#2B4C7E]/[0.08] hover:bg-[#2B4C7E]/[0.14] dark:bg-[#7DA6E8]/[0.14] dark:hover:bg-[#7DA6E8]/[0.2] transition-colors whitespace-nowrap"
          >
            Clear search
          </button>
        </div>
      ) : (
        <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
          {filteredDocuments.map((doc) => {
            const isActive = doc.id === activeDocumentId;
            const words = countWords(doc.content);
            const lang = detectTextLanguage(doc.content);
            const segCount = chunkStoryText(doc.content, {
              maxChars: getMaxCharsForEngine(doc.engineMode),
            }).length;
            const progressPct =
              segCount > 0
                ? Math.min(
                    100,
                    Math.round(((doc.lastSegmentIndex + 1) / segCount) * 100)
                  )
                : 0;
            const preview = getPreviewSnippet(doc.content, normalizedQuery);

            return (
              <div
                key={doc.id}
                className="py-4 first:pt-1 last:pb-1 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <button
                  type="button"
                  onClick={() => onSelectDocument(doc.id, true)}
                  className="flex-1 min-w-0 text-left group"
                >
                  <div className="flex items-center gap-2.5">
                    <span
                      className={`text-base font-semibold truncate transition-colors ${
                        isActive
                          ? "text-[#2B4C7E] dark:text-[#7DA6E8]"
                          : "text-slate-900 dark:text-slate-100 group-hover:text-[#2B4C7E] dark:group-hover:text-[#7DA6E8]"
                      }`}
                    >
                      {doc.title || "Untitled Story"}
                    </span>
                    {isActive && (
                      <span className="text-xs font-medium text-[#2B4C7E] dark:text-[#7DA6E8] shrink-0">
                        Current
                      </span>
                    )}
                  </div>

                  {preview && (
                    <p className="mt-1 font-prose text-sm text-slate-600 dark:text-slate-400 line-clamp-2">
                      {preview}
                    </p>
                  )}

                  <div className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                    <span className="font-mono-num">
                      {words.toLocaleString()} words
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{lang}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-num">
                      {segCount > 0
                        ? `Segment ${Math.min(doc.lastSegmentIndex + 1, segCount)}/${segCount} (${progressPct}%)`
                        : "Empty"}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      Updated{" "}
                      {new Date(doc.updatedAt).toLocaleDateString([], {
                        month: "short",
                        day: "numeric",
                      })}
                    </span>
                  </div>
                </button>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => onSelectDocument(doc.id, true)}
                    className="inline-flex items-center gap-1.5 min-h-[44px] px-3.5 rounded-xl text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 hover:bg-slate-200/80 dark:bg-slate-800 dark:hover:bg-slate-700 transition-colors whitespace-nowrap"
                  >
                    <BookOpen className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Open</span>
                  </button>

                  {documents.length > 1 && (
                    confirmDeleteId === doc.id ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            onDeleteDocument(doc.id);
                            setConfirmDeleteId(null);
                          }}
                          className="min-h-[44px] px-3 rounded-xl text-xs font-medium text-white bg-rose-600 hover:bg-rose-700 transition-colors whitespace-nowrap"
                        >
                          Delete
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="min-h-[44px] px-3 rounded-xl text-xs font-medium text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(doc.id)}
                        aria-label={`Delete ${doc.title || "Untitled Story"}`}
                        className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl text-slate-500 hover:text-rose-600 hover:bg-rose-50 dark:text-slate-400 dark:hover:text-rose-400 dark:hover:bg-rose-950/40 transition-colors"
                      >
                        <Trash2 className="w-4 h-4" aria-hidden="true" />
                      </button>
                    )
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Audio Segment Cache Utility */}
      <div className="pt-4 border-t border-slate-100 dark:border-slate-800/80 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <HardDrive
            className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0 mt-0.5"
            aria-hidden="true"
          />
          <div>
            <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
              Cached Narration Audio
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono-num">
              {cacheStats.count} {cacheStats.count === 1 ? "segment" : "segments"} ·{" "}
              {formatBytes(cacheStats.totalBytes)} stored locally (prevents duplicate API requests)
            </p>
          </div>
        </div>

        {cacheStats.count > 0 && (
          confirmClearCache ? (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  onClearAudioCache();
                  setConfirmClearCache(false);
                }}
                className="min-h-[40px] px-3.5 rounded-xl text-xs font-medium text-white bg-rose-600 hover:bg-rose-700 transition-colors whitespace-nowrap"
              >
                Clear All Audio
              </button>
              <button
                type="button"
                onClick={() => setConfirmClearCache(false)}
                className="min-h-[40px] px-3 rounded-xl text-xs font-medium text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmClearCache(true)}
              className="min-h-[40px] px-3.5 rounded-xl text-xs font-medium text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
            >
              Clear Audio Cache
            </button>
          )
        )}
      </div>
    </section>
  );
}
