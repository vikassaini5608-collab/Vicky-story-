import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import { EditorView } from "./components/EditorView.tsx";
import { LibraryView } from "./components/LibraryView.tsx";
import { ListenView } from "./components/ListenView.tsx";
import { PlayerDock } from "./components/PlayerDock.tsx";
import { TopBar } from "./components/TopBar.tsx";
import { VoiceSettingsPanel } from "./components/VoiceSettingsPanel.tsx";
import { useSleepTimer } from "./hooks/useSleepTimer.ts";
import { useStoryPlayer } from "./hooks/useStoryPlayer.ts";
import {
  detectDocumentLanguage,
  selectCompatibleOfflineVoice,
  selectDefaultVoicesForLanguage,
} from "./lib/languageDetection.ts";
import {
  computeContentHash,
  extractStoryParagraphs,
} from "./lib/narrativeStructure.ts";
import { exportStoryAsPdf } from "./lib/pdfExport.ts";
import {
  clearAudioCache,
  createBlankDocument,
  deleteDocument,
  getAudioCacheStats,
  loadAllDocuments,
  loadSettings,
  saveDocument,
  saveSettings,
} from "./lib/storage.ts";
import {
  PLAYBACK_SPEEDS,
  type AppSettings,
  type AppView,
  type GeminiTtsModel,
  type GeminiVoiceName,
  type NarrativeBlockTag,
  type NarrationEngine,
  type PrimaryLanguage,
  type StoryBookmark,
  type StoryDocument,
} from "./types/story.ts";

export default function App() {
  const [documents, setDocuments] = useState<StoryDocument[]>([]);
  const [activeDocId, setActiveDocId] = useState<string>("");
  const [activeView, setActiveView] = useState<AppView>("listen");
  const [settings, setSettings] = useState<AppSettings>({
    id: "global",
    theme: "light",
    activeDocumentId: null,
    autoScrollReader: true,
    readerFontSize: "normal",
  });
  const [isReady, setIsReady] = useState(false);
  const [lastSavedAt, setLastSavedAt] = useState<number | null>(null);
  const [cacheStats, setCacheStats] = useState({ count: 0, totalBytes: 0 });
  const [isMobileSheetOpen, setIsMobileSheetOpen] = useState(false);
  const [importNotice, setImportNotice] = useState<string | null>(null);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [isAnalyzingStructure, setIsAnalyzingStructure] = useState(false);
  const [structureAnalysisError, setStructureAnalysisError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const saveTimerRef = useRef<number | null>(null);
  const analysisAbortRef = useRef<AbortController | null>(null);
  const autoAnalyzedKeyRef = useRef<string | null>(null);
  const autoMatchedOfflineDocsRef = useRef<Set<string>>(new Set());

  const refreshCacheStats = useCallback(async () => {
    const stats = await getAudioCacheStats();
    setCacheStats(stats);
  }, []);

  // Hydrate documents, settings, and cache stats from local IndexedDB
  useEffect(() => {
    let cancelled = false;

    async function hydrate() {
      const [loadedSettings, loadedDocs, stats] = await Promise.all([
        loadSettings(),
        loadAllDocuments(),
        getAudioCacheStats(),
      ]);

      if (cancelled) return;

      setSettings(loadedSettings);
      setDocuments(loadedDocs);
      setCacheStats(stats);

      const matched = loadedDocs.find(
        (d) => d.id === loadedSettings.activeDocumentId
      );
      setActiveDocId(matched ? matched.id : loadedDocs[0]?.id ?? "");
      setIsReady(true);
    }

    void hydrate();
    return () => {
      cancelled = true;
    };
  }, []);

  // Sync Tailwind v4 dark mode class with settings.theme
  useEffect(() => {
    const root = document.documentElement;
    if (settings.theme === "dark") {
      root.classList.add("dark");
    } else {
      root.classList.remove("dark");
    }
  }, [settings.theme]);

  const activeDocument: StoryDocument =
    documents.find((d) => d.id === activeDocId) ??
    documents[0] ??
    createBlankDocument();

  const persistDocumentDebounced = useCallback((doc: StoryDocument) => {
    if (saveTimerRef.current) {
      window.clearTimeout(saveTimerRef.current);
    }
    saveTimerRef.current = window.setTimeout(() => {
      void saveDocument(doc).then(() => setLastSavedAt(Date.now()));
    }, 350);
  }, []);

  const updateActiveDocument = useCallback(
    (
      updater: (doc: StoryDocument) => StoryDocument,
      immediate = false
    ) => {
      setDocuments((prev) => {
        const idx = prev.findIndex((d) => d.id === activeDocument.id);
        if (idx === -1) return prev;
        const updated = updater(prev[idx]);
        const next = [...prev];
        next[idx] = updated;
        if (immediate) {
          void saveDocument(updated).then(() => setLastSavedAt(Date.now()));
        } else {
          persistDocumentDebounced(updated);
        }
        return next;
      });
    },
    [activeDocument.id, persistDocumentDebounced]
  );

  const updateGlobalSettings = useCallback(
    (updater: (prev: AppSettings) => AppSettings) => {
      setSettings((prev) => {
        const next = updater(prev);
        void saveSettings(next);
        return next;
      });
    },
    []
  );

  const handlePersistPosition = useCallback(
    (segmentIndex: number) => {
      setDocuments((prev) => {
        const idx = prev.findIndex((d) => d.id === activeDocument.id);
        if (idx === -1 || prev[idx].lastSegmentIndex === segmentIndex) {
          return prev;
        }
        const updated = {
          ...prev[idx],
          lastSegmentIndex: segmentIndex,
        };
        const next = [...prev];
        next[idx] = updated;
        void saveDocument(updated);
        return next;
      });
    },
    [activeDocument.id]
  );

  const handleSwitchToOffline = useCallback(() => {
    updateActiveDocument(
      (doc) => ({ ...doc, engineMode: "offline-device", updatedAt: Date.now() }),
      true
    );
  }, [updateActiveDocument]);

  const player = useStoryPlayer({
    document: activeDocument,
    onPersistPosition: handlePersistPosition,
    onSwitchToOffline: handleSwitchToOffline,
    onCacheMutated: () => void refreshCacheStats(),
  });

  const handleSleepTimerExpire = useCallback(() => {
    player.pause();
    setImportNotice("Sleep timer ended — playback paused and your position was saved.");
    window.setTimeout(() => setImportNotice(null), 6000);
  }, [player]);

  const sleepTimer = useSleepTimer(handleSleepTimerExpire);

  // Global keyboard shortcuts when not focused inside an editable field
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const isEditable =
        target &&
        (target.tagName === "TEXTAREA" ||
          target.tagName === "INPUT" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);

      if (isEditable) return;

      if (event.code === "Space") {
        event.preventDefault();
        player.togglePlayPause();
      } else if (event.code === "ArrowRight" && event.altKey) {
        event.preventDefault();
        player.nextSegment();
      } else if (event.code === "ArrowLeft" && event.altKey) {
        event.preventDefault();
        player.prevSegment();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [player]);

  const handleSelectDocument = useCallback(
    (docId: string, openInListen = true) => {
      setActiveDocId(docId);
      updateGlobalSettings((prev) => ({ ...prev, activeDocumentId: docId }));
      if (openInListen) {
        setActiveView("listen");
      }
    },
    [updateGlobalSettings]
  );

  const handleCreateDocument = useCallback(() => {
    const fresh = createBlankDocument("Untitled Story");
    setDocuments((prev) => [fresh, ...prev]);
    setActiveDocId(fresh.id);
    void saveDocument(fresh).then(() => setLastSavedAt(Date.now()));
    updateGlobalSettings((prev) => ({ ...prev, activeDocumentId: fresh.id }));
    setActiveView("write");
  }, [updateGlobalSettings]);

  const handleDeleteDocument = useCallback(
    (docId: string) => {
      void deleteDocument(docId).then(() => refreshCacheStats());
      setDocuments((prev) => {
        const remaining = prev.filter((d) => d.id !== docId);
        if (docId === activeDocId) {
          const fallback = remaining[0] ?? createBlankDocument();
          setActiveDocId(fallback.id);
          updateGlobalSettings((s) => ({ ...s, activeDocumentId: fallback.id }));
          return remaining.length > 0 ? remaining : [fallback];
        }
        return remaining;
      });
    },
    [activeDocId, refreshCacheStats, updateGlobalSettings]
  );

  const handleImportTextFile = useCallback(
    async (file: File) => {
      if (
        !file.name.toLowerCase().endsWith(".txt") &&
        file.type !== "text/plain" &&
        file.type !== ""
      ) {
        setImportNotice("Please select a plain text (.txt) file.");
        return;
      }

      try {
        // Read verbatim UTF-8 text without truncation
        const rawText = await file.text();
        const baseTitle = file.name.replace(/\.txt$/i, "").trim() || "Imported Story";

        // Detect primary language (Hindi or English) and pick compatible default voices
        const detection = detectDocumentLanguage(rawText);
        const voiceDefaults = selectDefaultVoicesForLanguage(
          detection.primaryLanguage,
          player.deviceVoices
        );

        const fresh: StoryDocument = {
          ...createBlankDocument(baseTitle),
          content: rawText,
          detectedLanguage: detection.primaryLanguage,
          engineMode: activeDocument.engineMode,
          geminiModel: activeDocument.geminiModel,
          geminiVoice: voiceDefaults.geminiVoice,
          personaStyle: voiceDefaults.personaStyle,
          offlineVoiceUri: voiceDefaults.offlineVoiceUri,
          playbackSpeed: activeDocument.playbackSpeed,
          voicePitch: activeDocument.voicePitch ?? 1.0,
        };

        if (voiceDefaults.offlineVoiceUri) {
          autoMatchedOfflineDocsRef.current.add(fresh.id);
        }

        setDocuments((prev) => [fresh, ...prev]);
        setActiveDocId(fresh.id);
        await saveDocument(fresh);
        setLastSavedAt(Date.now());
        updateGlobalSettings((prev) => ({ ...prev, activeDocumentId: fresh.id }));
        setActiveView("listen");

        const voiceSummary =
          activeDocument.engineMode === "offline-device"
            ? voiceDefaults.offlineVoiceName ?? `Auto-detect (${detection.label})`
            : `${voiceDefaults.geminiVoice} (${detection.label} default)`;

        setImportNotice(
          `Imported "${baseTitle}" (${rawText.length.toLocaleString()} chars) · Detected ${detection.label} — selected ${voiceSummary}.`
        );
        window.setTimeout(() => setImportNotice(null), 6000);
      } catch {
        setImportNotice("Could not read that .txt file. Please try another file.");
      }
    },
    [
      activeDocument.engineMode,
      activeDocument.geminiModel,
      activeDocument.playbackSpeed,
      activeDocument.voicePitch,
      player.deviceVoices,
      updateGlobalSettings,
    ]
  );

  // If browser speechSynthesis voices finish loading after import, auto-match the offline voice once
  useEffect(() => {
    if (!isReady) return;
    if (!activeDocument.detectedLanguage) return;
    if (activeDocument.offlineVoiceUri) return;
    if (player.deviceVoices.length === 0) return;
    if (autoMatchedOfflineDocsRef.current.has(activeDocument.id)) return;

    const matchedVoice = selectCompatibleOfflineVoice(
      activeDocument.detectedLanguage,
      player.deviceVoices
    );
    autoMatchedOfflineDocsRef.current.add(activeDocument.id);

    if (matchedVoice) {
      updateActiveDocument(
        (doc) =>
          doc.offlineVoiceUri
            ? doc
            : { ...doc, offlineVoiceUri: matchedVoice.voiceURI },
        true
      );
    }
  }, [
    isReady,
    activeDocument.id,
    activeDocument.detectedLanguage,
    activeDocument.offlineVoiceUri,
    player.deviceVoices,
    updateActiveDocument,
  ]);

  const handleApplyLanguageDefaults = useCallback(
    (language: PrimaryLanguage) => {
      const defaults = selectDefaultVoicesForLanguage(language, player.deviceVoices);
      autoMatchedOfflineDocsRef.current.add(activeDocument.id);
      updateActiveDocument(
        (doc) => ({
          ...doc,
          detectedLanguage: language,
          geminiVoice: defaults.geminiVoice,
          personaStyle: defaults.personaStyle,
          offlineVoiceUri: defaults.offlineVoiceUri,
          updatedAt: Date.now(),
        }),
        true
      );
    },
    [activeDocument.id, player.deviceVoices, updateActiveDocument]
  );

  const handleFileInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) {
      void handleImportTextFile(file);
    }
    event.target.value = "";
  };

  const handleExportTextFile = useCallback(() => {
    const safeName = (activeDocument.title || "story")
      .replace(/[^\p{L}\p{N}\s_-]/gu, "")
      .trim()
      .slice(0, 60) || "story";
    const blob = new Blob([activeDocument.content], {
      type: "text/plain;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${safeName}.txt`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }, [activeDocument.content, activeDocument.title]);

  const handleExportPdf = useCallback(async () => {
    if (!activeDocument.content.trim() || isExportingPdf) return;
    setIsExportingPdf(true);
    try {
      const { filename, pageCount } = await exportStoryAsPdf(activeDocument);
      setImportNotice(
        `Downloaded "${filename}" (${pageCount} formatted ${pageCount === 1 ? "page" : "pages"}).`
      );
      window.setTimeout(() => setImportNotice(null), 5000);
    } catch (err) {
      setImportNotice(
        err instanceof Error
          ? `PDF export failed: ${err.message}`
          : "Could not generate PDF manuscript. Please try again."
      );
    } finally {
      setIsExportingPdf(false);
    }
  }, [activeDocument, isExportingPdf]);

  const handleCycleSpeed = useCallback(() => {
    const currentIdx = PLAYBACK_SPEEDS.findIndex(
      (s) => Math.abs(s - activeDocument.playbackSpeed) < 0.01
    );
    const nextSpeed =
      PLAYBACK_SPEEDS[(currentIdx + 1) % PLAYBACK_SPEEDS.length];
    updateActiveDocument(
      (doc) => ({ ...doc, playbackSpeed: nextSpeed, updatedAt: Date.now() }),
      true
    );
  }, [activeDocument.playbackSpeed, updateActiveDocument]);

  const handleClearAudioCache = useCallback(async () => {
    await clearAudioCache();
    await refreshCacheStats();
  }, [refreshCacheStats]);

  const handleToggleBookmark = useCallback(
    (charOffset: number, excerpt: string) => {
      const cleanExcerpt = excerpt.replace(/\s+/g, " ").trim().slice(0, 140);
      updateActiveDocument((doc) => {
        const existing = doc.bookmarks ?? [];
        const matchIdx = existing.findIndex((b) => b.charOffset === charOffset);
        let nextBookmarks: StoryBookmark[];
        if (matchIdx !== -1) {
          nextBookmarks = existing.filter((_, idx) => idx !== matchIdx);
        } else {
          const created: StoryBookmark = {
            id:
              typeof crypto !== "undefined" && "randomUUID" in crypto
                ? crypto.randomUUID()
                : `bm-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
            charOffset,
            excerpt: cleanExcerpt,
            createdAt: Date.now(),
          };
          nextBookmarks = [...existing, created].sort(
            (a, b) => a.charOffset - b.charOffset
          );
        }
        return {
          ...doc,
          bookmarks: nextBookmarks,
          updatedAt: Date.now(),
        };
      }, true);
    },
    [updateActiveDocument]
  );

  const handleRemoveBookmark = useCallback(
    (bookmarkId: string) => {
      updateActiveDocument(
        (doc) => ({
          ...doc,
          bookmarks: (doc.bookmarks ?? []).filter((b) => b.id !== bookmarkId),
          updatedAt: Date.now(),
        }),
        true
      );
    },
    [updateActiveDocument]
  );

  const handleJumpToBookmark = useCallback(
    (charOffset: number) => {
      if (player.segments.length === 0) return;
      const exact = player.segments.find(
        (seg) => charOffset >= seg.startOffset && charOffset < seg.endOffset
      );
      const target =
        exact ??
        player.segments.reduce((closest, seg) =>
          Math.abs(seg.startOffset - charOffset) <
          Math.abs(closest.startOffset - charOffset)
            ? seg
            : closest
        );
      player.jumpToSegment(target.index, true);
    },
    [player]
  );

  const activeContentHash = useMemo(
    () => computeContentHash(activeDocument.content),
    [activeDocument.content]
  );

  const activeStructureAnalysis = useMemo(() => {
    const existing = activeDocument.structureAnalysis;
    if (
      !existing ||
      existing.contentHash !== activeContentHash ||
      (existing.version ?? 1) < 2
    ) {
      return null;
    }
    return existing;
  }, [activeDocument.structureAnalysis, activeContentHash]);

  const handleAnalyzeStructure = useCallback(
    async (targetDoc?: StoryDocument) => {
      const doc = targetDoc ?? activeDocument;
      const paragraphs = extractStoryParagraphs(doc.content);
      if (paragraphs.length === 0) return;

      const docId = doc.id;
      const contentHash = computeContentHash(doc.content);

      analysisAbortRef.current?.abort();
      const controller = new AbortController();
      analysisAbortRef.current = controller;

      setIsAnalyzingStructure(true);
      setStructureAnalysisError(null);

      try {
        const response = await fetch("/api/analyze-structure", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: doc.title,
            paragraphs: paragraphs.map((p) => ({
              index: p.index,
              charOffset: p.charOffset,
              text: p.text,
            })),
          }),
          signal: controller.signal,
        });

        if (!response.ok) {
          let errPayload: { message?: string } | null = null;
          try {
            errPayload = (await response.json()) as { message?: string };
          } catch {
            errPayload = null;
          }
          throw new Error(
            errPayload?.message ||
              `Semantic structure analysis failed (HTTP ${response.status}).`
          );
        }

        const data = (await response.json()) as {
          version?: number;
          model?: string;
          tags?: NarrativeBlockTag[];
        };

        if (controller.signal.aborted) return;

        const analysis = {
          version: data.version ?? 2,
          contentHash,
          analyzedAt: Date.now(),
          model: data.model || "gemini-4-hydrogen",
          tags: Array.isArray(data.tags) ? data.tags : [],
        };

        setDocuments((prev) => {
          const idx = prev.findIndex((d) => d.id === docId);
          if (idx === -1) return prev;
          const updated: StoryDocument = {
            ...prev[idx],
            structureAnalysis: analysis,
          };
          const next = [...prev];
          next[idx] = updated;
          void saveDocument(updated);
          return next;
        });
      } catch (err) {
        if ((err as Error)?.name === "AbortError") return;
        setStructureAnalysisError(
          err instanceof Error
            ? err.message
            : "Could not complete semantic structure analysis."
        );
      } finally {
        if (analysisAbortRef.current === controller) {
          setIsAnalyzingStructure(false);
        }
      }
    },
    [activeDocument]
  );

  // Automatically analyze story structure once per unique document text when viewing ListenView online
  useEffect(() => {
    if (!isReady || activeView !== "listen") return;
    if (!player.isOnline) return;
    if (!activeDocument.content.trim()) return;
    if (activeStructureAnalysis) return;

    const analysisKey = `${activeDocument.id}:${activeContentHash}`;
    if (autoAnalyzedKeyRef.current === analysisKey) return;
    autoAnalyzedKeyRef.current = analysisKey;

    void handleAnalyzeStructure(activeDocument);
  }, [
    isReady,
    activeView,
    player.isOnline,
    activeDocument,
    activeContentHash,
    activeStructureAnalysis,
    handleAnalyzeStructure,
  ]);

  // Clear structure error when switching documents
  useEffect(() => {
    setStructureAnalysisError(null);
  }, [activeDocument.id]);

  // Abort any in-flight analysis on unmount
  useEffect(() => {
    return () => {
      analysisAbortRef.current?.abort();
    };
  }, []);

  if (!isReady) {
    return (
      <div className="min-h-dvh flex items-center justify-center bg-[#F7F8FA] dark:bg-[#0E1116] text-sm text-slate-500 dark:text-slate-400">
        Loading your local stories...
      </div>
    );
  }

  return (
    <div className="min-h-dvh flex flex-col bg-[#F7F8FA] dark:bg-[#0E1116] text-slate-900 dark:text-slate-100">
      {/* Hidden native file picker for .txt import */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".txt,text/plain"
        onChange={handleFileInputChange}
        className="hidden"
        aria-hidden="true"
      />

      {/* Strict 3-Zone Top Bar */}
      <TopBar
        activeView={activeView}
        onChangeView={setActiveView}
        onTriggerImport={() => fileInputRef.current?.click()}
      />

      {/* Transient import confirmation banner */}
      {importNotice && (
        <div
          role="status"
          className="mx-auto w-full max-w-7xl px-4 sm:px-6 pt-3"
        >
          <div className="rounded-xl border border-[#2B4C7E]/25 dark:border-[#7DA6E8]/30 bg-[#2B4C7E]/[0.06] dark:bg-[#7DA6E8]/[0.1] px-4 py-2.5 text-xs text-slate-800 dark:text-slate-200 flex items-center justify-between gap-3">
            <span>{importNotice}</span>
            <button
              type="button"
              onClick={() => setImportNotice(null)}
              className="text-xs font-medium text-[#2B4C7E] dark:text-[#7DA6E8] hover:underline shrink-0"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Main Responsive 2-Column Studio Workspace */}
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 sm:px-6 pt-5 pb-28 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Primary Content Area */}
        <div className="lg:col-span-8 min-w-0">
          {activeView === "write" && (
            <EditorView
              document={activeDocument}
              segmentCount={player.segments.length}
              cachedCount={player.cachedIndices.size}
              lastSavedAt={lastSavedAt}
              isExportingPdf={isExportingPdf}
              onUpdateTitle={(title) =>
                updateActiveDocument((doc) => ({
                  ...doc,
                  title,
                  updatedAt: Date.now(),
                }))
              }
              onUpdateContent={(content) =>
                updateActiveDocument((doc) => ({
                  ...doc,
                  content,
                  updatedAt: Date.now(),
                }))
              }
              onCreateNew={handleCreateDocument}
              onImportTextFile={(file) => void handleImportTextFile(file)}
              onExportTextFile={handleExportTextFile}
              onExportPdf={() => void handleExportPdf()}
              onStartListening={() => {
                setActiveView("listen");
                player.playFromCurrent();
              }}
            />
          )}

          {activeView === "listen" && (
            <ListenView
              document={activeDocument}
              segments={player.segments}
              currentIndex={player.currentIndex}
              status={player.status}
              currentTime={player.currentTime}
              duration={player.duration}
              activeCharIndex={player.activeCharIndex}
              retryState={player.retryState}
              error={player.error}
              storageWarning={player.storageWarning}
              cachedIndices={player.cachedIndices}
              prefetchingIndex={player.prefetchingIndex}
              autoScroll={settings.autoScrollReader}
              fontSize={settings.readerFontSize}
              isExportingPdf={isExportingPdf}
              bookmarks={activeDocument.bookmarks ?? []}
              structureTags={activeStructureAnalysis?.tags ?? []}
              structureAnalyzedAt={activeStructureAnalysis?.analyzedAt ?? null}
              isAnalyzingStructure={isAnalyzingStructure}
              structureAnalysisError={structureAnalysisError}
              onAnalyzeStructure={() => void handleAnalyzeStructure()}
              onJumpToSegment={(idx) => player.jumpToSegment(idx, true)}
              onToggleBookmark={handleToggleBookmark}
              onRemoveBookmark={handleRemoveBookmark}
              onJumpToBookmark={handleJumpToBookmark}
              onRetry={player.retryCurrent}
              onSwitchToOffline={() => {
                handleSwitchToOffline();
                player.clearError();
              }}
              onOpenEditor={() => setActiveView("write")}
              onExportPdf={() => void handleExportPdf()}
              onToggleAutoScroll={() =>
                updateGlobalSettings((prev) => ({
                  ...prev,
                  autoScrollReader: !prev.autoScrollReader,
                }))
              }
              onCycleFontSize={() =>
                updateGlobalSettings((prev) => ({
                  ...prev,
                  readerFontSize:
                    prev.readerFontSize === "normal"
                      ? "large"
                      : prev.readerFontSize === "large"
                        ? "xlarge"
                        : "normal",
                }))
              }
            />
          )}

          {activeView === "library" && (
            <LibraryView
              documents={documents}
              activeDocumentId={activeDocument.id}
              cacheStats={cacheStats}
              onSelectDocument={handleSelectDocument}
              onCreateDocument={handleCreateDocument}
              onDeleteDocument={handleDeleteDocument}
              onClearAudioCache={() => void handleClearAudioCache()}
            />
          )}
        </div>

        {/* Desktop Narration Studio Sidebar */}
        <aside
          aria-label="Narration studio settings"
          className="hidden lg:block lg:col-span-4 sticky top-20 rounded-2xl bg-white dark:bg-[#161B22] border border-slate-200/80 dark:border-slate-800/80 p-6 max-h-[calc(100dvh-10rem)] overflow-y-auto"
        >
          <VoiceSettingsPanel
            document={activeDocument}
            deviceVoices={player.deviceVoices}
            isOnline={player.isOnline}
            theme={settings.theme}
            onChangeEngine={(engineMode: NarrationEngine) =>
              updateActiveDocument(
                (doc) => ({ ...doc, engineMode, updatedAt: Date.now() }),
                true
              )
            }
            onChangeModel={(geminiModel: GeminiTtsModel) =>
              updateActiveDocument(
                (doc) => ({ ...doc, geminiModel, updatedAt: Date.now() }),
                true
              )
            }
            onChangeVoice={(geminiVoice: GeminiVoiceName) =>
              updateActiveDocument(
                (doc) => ({ ...doc, geminiVoice, updatedAt: Date.now() }),
                true
              )
            }
            onChangePersona={(personaStyle: string) =>
              updateActiveDocument((doc) => ({
                ...doc,
                personaStyle,
                updatedAt: Date.now(),
              }))
            }
            onChangeOfflineVoice={(offlineVoiceUri: string) =>
              updateActiveDocument(
                (doc) => ({ ...doc, offlineVoiceUri, updatedAt: Date.now() }),
                true
              )
            }
            onChangeSpeed={(playbackSpeed: number) =>
              updateActiveDocument(
                (doc) => ({ ...doc, playbackSpeed, updatedAt: Date.now() }),
                true
              )
            }
            onChangePitch={(voicePitch: number) =>
              updateActiveDocument(
                (doc) => ({ ...doc, voicePitch, updatedAt: Date.now() }),
                true
              )
            }
            onApplyLanguageDefaults={handleApplyLanguageDefaults}
            onToggleTheme={() =>
              updateGlobalSettings((prev) => ({
                ...prev,
                theme: prev.theme === "dark" ? "light" : "dark",
              }))
            }
          />
        </aside>
      </main>

      {/* Mobile Material 3 Slide-Up Bottom Sheet for Narration Studio */}
      {isMobileSheetOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Narration studio settings"
          className="fixed inset-0 z-50 lg:hidden flex flex-col justify-end"
        >
          <button
            type="button"
            aria-label="Dismiss settings"
            onClick={() => setIsMobileSheetOpen(false)}
            className="absolute inset-0 bg-black/50 backdrop-blur-xs"
          />
          <div className="relative z-10 rounded-t-3xl bg-white dark:bg-[#161B22] border-t border-slate-200 dark:border-slate-800 px-5 pt-3 pb-8 max-h-[85dvh] overflow-y-auto">
            <div
              aria-hidden="true"
              className="w-10 h-1.5 rounded-full bg-slate-300 dark:bg-slate-700 mx-auto mb-4"
            />
            <VoiceSettingsPanel
              document={activeDocument}
              deviceVoices={player.deviceVoices}
              isOnline={player.isOnline}
              theme={settings.theme}
              onChangeEngine={(engineMode: NarrationEngine) =>
                updateActiveDocument(
                  (doc) => ({ ...doc, engineMode, updatedAt: Date.now() }),
                  true
                )
              }
              onChangeModel={(geminiModel: GeminiTtsModel) =>
                updateActiveDocument(
                  (doc) => ({ ...doc, geminiModel, updatedAt: Date.now() }),
                  true
                )
              }
              onChangeVoice={(geminiVoice: GeminiVoiceName) =>
                updateActiveDocument(
                  (doc) => ({ ...doc, geminiVoice, updatedAt: Date.now() }),
                  true
                )
              }
              onChangePersona={(personaStyle: string) =>
                updateActiveDocument((doc) => ({
                  ...doc,
                  personaStyle,
                  updatedAt: Date.now(),
                }))
              }
              onChangeOfflineVoice={(offlineVoiceUri: string) =>
                updateActiveDocument(
                  (doc) => ({ ...doc, offlineVoiceUri, updatedAt: Date.now() }),
                  true
                )
              }
              onChangeSpeed={(playbackSpeed: number) =>
                updateActiveDocument(
                  (doc) => ({ ...doc, playbackSpeed, updatedAt: Date.now() }),
                  true
                )
              }
              onChangePitch={(voicePitch: number) =>
                updateActiveDocument(
                  (doc) => ({ ...doc, voicePitch, updatedAt: Date.now() }),
                  true
                )
              }
              onApplyLanguageDefaults={handleApplyLanguageDefaults}
              onToggleTheme={() =>
                updateGlobalSettings((prev) => ({
                  ...prev,
                  theme: prev.theme === "dark" ? "light" : "dark",
                }))
              }
              onCloseSheet={() => setIsMobileSheetOpen(false)}
            />
          </div>
        </div>
      )}

      {/* Persistent Ergonomic Audiobook Player Dock */}
      <PlayerDock
        title={activeDocument.title}
        engineMode={activeDocument.engineMode}
        audioSource={player.audioSource}
        retryState={player.retryState}
        voiceLabel={activeDocument.geminiVoice}
        currentIndex={player.currentIndex}
        totalSegments={player.segments.length}
        status={player.status}
        currentTime={player.currentTime}
        duration={player.duration}
        playbackSpeed={activeDocument.playbackSpeed}
        sleepTimerRemainingSec={sleepTimer.remainingSeconds}
        onTogglePlayPause={player.togglePlayPause}
        onStop={player.stop}
        onPrev={player.prevSegment}
        onNext={player.nextSegment}
        onSeek={player.seekTo}
        onCycleSpeed={handleCycleSpeed}
        onSetSleepTimer={sleepTimer.startTimer}
        onExtendSleepTimer={sleepTimer.extendTimer}
        onCancelSleepTimer={sleepTimer.cancelTimer}
        onOpenSettingsSheet={() => setIsMobileSheetOpen(true)}
      />
    </div>
  );
}
