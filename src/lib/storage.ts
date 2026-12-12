import {
  DEFAULT_NARRATION_PERSONA,
  DEFAULT_VOICE_PITCH,
  type AppSettings,
  type CachedAudioEntry,
  type StoryDocument,
} from "../types/story.ts";
import { createStarterDocuments } from "./starterStories.ts";

const DB_NAME = "ai_storyteller_local_db";
const DB_VERSION = 1;

const STORE_DOCUMENTS = "documents";
const STORE_AUDIO_CACHE = "audioCache";
const STORE_SETTINGS = "settings";

const MAX_CACHE_BYTES = 80 * 1024 * 1024; // 80 MB LRU ceiling for local audio cache

let dbPromise: Promise<IDBDatabase> | null = null;

function openDatabase(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;

      if (!db.objectStoreNames.contains(STORE_DOCUMENTS)) {
        const docStore = db.createObjectStore(STORE_DOCUMENTS, { keyPath: "id" });
        docStore.createIndex("updatedAt", "updatedAt", { unique: false });
      }

      if (!db.objectStoreNames.contains(STORE_AUDIO_CACHE)) {
        const cacheStore = db.createObjectStore(STORE_AUDIO_CACHE, {
          keyPath: "cacheKey",
        });
        cacheStore.createIndex("lastAccessedAt", "lastAccessedAt", {
          unique: false,
        });
        cacheStore.createIndex("documentId", "documentId", { unique: false });
      }

      if (!db.objectStoreNames.contains(STORE_SETTINGS)) {
        db.createObjectStore(STORE_SETTINGS, { keyPath: "id" });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      dbPromise = null;
      reject(request.error ?? new Error("Failed to open local IndexedDB storage."));
    };
  });

  return dbPromise;
}

function idbRequest<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("IndexedDB request failed."));
  });
}

function transactionDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("IndexedDB transaction error."));
    tx.onabort = () => reject(tx.error ?? new Error("IndexedDB transaction aborted."));
  });
}

export function base64ToArrayBuffer(base64: string): ArrayBuffer {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

export function createBlankDocument(title = "Untitled Story"): StoryDocument {
  const now = Date.now();
  return {
    id: `doc_${now}_${Math.random().toString(36).slice(2, 8)}`,
    title,
    content: "",
    createdAt: now,
    updatedAt: now,
    lastSegmentIndex: 0,
    playbackSpeed: 1.0,
    voicePitch: DEFAULT_VOICE_PITCH,
    engineMode: "online-gemini",
    geminiModel: "gemini-3.8-flash-lite-tts",
    geminiVoice: "Charon",
    personaStyle: DEFAULT_NARRATION_PERSONA,
    offlineVoiceUri: "",
  };
}

export async function loadSettings(): Promise<AppSettings> {
  const defaults: AppSettings = {
    id: "global",
    theme:
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-color-scheme: dark)").matches
        ? "dark"
        : "light",
    activeDocumentId: null,
    autoScrollReader: true,
    readerFontSize: "normal",
  };

  try {
    const db = await openDatabase();
    const tx = db.transaction(STORE_SETTINGS, "readonly");
    const existing = await idbRequest<AppSettings | undefined>(
      tx.objectStore(STORE_SETTINGS).get("global")
    );
    return existing ? { ...defaults, ...existing } : defaults;
  } catch {
    return defaults;
  }
}

export async function saveSettings(settings: AppSettings): Promise<void> {
  try {
    const db = await openDatabase();
    const tx = db.transaction(STORE_SETTINGS, "readwrite");
    tx.objectStore(STORE_SETTINGS).put(settings);
    await transactionDone(tx);
  } catch {
    // Non-fatal if browser blocks storage in private mode
  }
}

export async function loadAllDocuments(): Promise<StoryDocument[]> {
  const db = await openDatabase();
  const tx = db.transaction(STORE_DOCUMENTS, "readonly");
  const all = await idbRequest<StoryDocument[]>(
    tx.objectStore(STORE_DOCUMENTS).getAll()
  );

  if (all.length === 0) {
    const starters = createStarterDocuments();
    const writeTx = db.transaction(STORE_DOCUMENTS, "readwrite");
    const store = writeTx.objectStore(STORE_DOCUMENTS);
    for (const doc of starters) {
      store.put(doc);
    }
    await transactionDone(writeTx);
    return starters.sort((a, b) => b.updatedAt - a.updatedAt);
  }

  return all.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function saveDocument(doc: StoryDocument): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction(STORE_DOCUMENTS, "readwrite");
  tx.objectStore(STORE_DOCUMENTS).put(doc);
  await transactionDone(tx);
}

export async function deleteDocument(docId: string): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction([STORE_DOCUMENTS, STORE_AUDIO_CACHE], "readwrite");
  tx.objectStore(STORE_DOCUMENTS).delete(docId);

  // Also purge cached segments strictly tagged with this documentId
  const cacheStore = tx.objectStore(STORE_AUDIO_CACHE);
  const index = cacheStore.index("documentId");
  const keys = await idbRequest<IDBValidKey[]>(index.getAllKeys(docId));
  for (const key of keys) {
    cacheStore.delete(key);
  }
  await transactionDone(tx);
}

export async function getCachedAudio(
  cacheKey: string
): Promise<CachedAudioEntry | null> {
  try {
    const db = await openDatabase();
    const tx = db.transaction(STORE_AUDIO_CACHE, "readwrite");
    const store = tx.objectStore(STORE_AUDIO_CACHE);
    const entry = await idbRequest<CachedAudioEntry | undefined>(
      store.get(cacheKey)
    );
    if (!entry) return null;

    entry.lastAccessedAt = Date.now();
    store.put(entry);
    return entry;
  } catch {
    return null;
  }
}

export async function getExistingCacheKeys(keys: string[]): Promise<Set<string>> {
  const found = new Set<string>();
  if (keys.length === 0) return found;

  try {
    const db = await openDatabase();
    const tx = db.transaction(STORE_AUDIO_CACHE, "readonly");
    const store = tx.objectStore(STORE_AUDIO_CACHE);
    const allKeys = await idbRequest<IDBValidKey[]>(store.getAllKeys());
    const storedSet = new Set(allKeys.map((k) => String(k)));
    for (const key of keys) {
      if (storedSet.has(key)) found.add(key);
    }
  } catch {
    // Ignore read failures
  }

  return found;
}

async function evictOldestCacheEntries(targetBytesToFree: number): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction(STORE_AUDIO_CACHE, "readwrite");
  const store = tx.objectStore(STORE_AUDIO_CACHE);
  const allEntries = await idbRequest<CachedAudioEntry[]>(store.getAll());
  allEntries.sort((a, b) => a.lastAccessedAt - b.lastAccessedAt);

  let freed = 0;
  for (const entry of allEntries) {
    if (freed >= targetBytesToFree) break;
    store.delete(entry.cacheKey);
    freed += entry.byteLength || 0;
  }
  await transactionDone(tx);
}

export async function putCachedAudio(
  entry: CachedAudioEntry
): Promise<{ saved: boolean; warning?: string }> {
  try {
    const stats = await getAudioCacheStats();
    if (stats.totalBytes + entry.byteLength > MAX_CACHE_BYTES) {
      const overage = stats.totalBytes + entry.byteLength - MAX_CACHE_BYTES + 4 * 1024 * 1024;
      await evictOldestCacheEntries(overage);
    }

    const db = await openDatabase();
    const tx = db.transaction(STORE_AUDIO_CACHE, "readwrite");
    tx.objectStore(STORE_AUDIO_CACHE).put(entry);
    await transactionDone(tx);
    return { saved: true };
  } catch (error) {
    const errName = error instanceof Error ? error.name : "";
    if (errName === "QuotaExceededError") {
      try {
        await evictOldestCacheEntries(Math.max(entry.byteLength * 3, 10 * 1024 * 1024));
        const db = await openDatabase();
        const tx = db.transaction(STORE_AUDIO_CACHE, "readwrite");
        tx.objectStore(STORE_AUDIO_CACHE).put(entry);
        await transactionDone(tx);
        return { saved: true };
      } catch {
        return {
          saved: false,
          warning:
            "Local storage is nearly full; audio played normally but could not be cached.",
        };
      }
    }
    return { saved: false };
  }
}

export async function getAudioCacheStats(): Promise<{
  count: number;
  totalBytes: number;
}> {
  try {
    const db = await openDatabase();
    const tx = db.transaction(STORE_AUDIO_CACHE, "readonly");
    const entries = await idbRequest<CachedAudioEntry[]>(
      tx.objectStore(STORE_AUDIO_CACHE).getAll()
    );
    let totalBytes = 0;
    for (const e of entries) {
      totalBytes += e.byteLength || e.audioBuffer?.byteLength || 0;
    }
    return { count: entries.length, totalBytes };
  } catch {
    return { count: 0, totalBytes: 0 };
  }
}

export async function clearAudioCache(): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction(STORE_AUDIO_CACHE, "readwrite");
  tx.objectStore(STORE_AUDIO_CACHE).clear();
  await transactionDone(tx);
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
