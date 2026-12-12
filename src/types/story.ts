export type NarrationEngine = "online-gemini" | "offline-device";

export type GeminiTtsModel =
  | "gemini-3.8-flash-lite-tts"
  | "gemini-3.8-flash-tts";

export type GeminiVoiceName =
  | "Charon"
  | "Kore"
  | "Fenrir"
  | "Puck"
  | "Zephyr";

export type PlaybackStatus =
  | "idle"
  | "loading"
  | "playing"
  | "paused"
  | "error";

export type AppView = "write" | "listen" | "library";

export type ThemeMode = "light" | "dark";

export type PrimaryLanguage = "hi" | "en";

export interface TextSegment {
  index: number;
  text: string;
  startOffset: number;
  endOffset: number;
  paragraphIndex: number;
  wordCount: number;
  charCount: number;
}

export type NarrativeBlockType =
  | "chapter"
  | "header"
  | "dialogue"
  | "narration";

export type NarrativeMood =
  | "Tense"
  | "Joyful"
  | "Melancholic"
  | "Mysterious"
  | "Calm"
  | "Dramatic"
  | "Romantic";

export interface NarrativeBlockTag {
  paragraphIndex: number;
  charOffset: number;
  type: NarrativeBlockType;
  mood?: NarrativeMood;
  label?: string;
  pacingHint?: string;
}

export interface NarrativeStructureAnalysis {
  version?: number;
  contentHash: string;
  analyzedAt: number;
  model: string;
  tags: NarrativeBlockTag[];
}

export interface StoryBookmark {
  id: string;
  charOffset: number;
  excerpt: string;
  createdAt: number;
}

export interface StoryDocument {
  id: string;
  title: string;
  content: string;
  createdAt: number;
  updatedAt: number;
  lastSegmentIndex: number;
  playbackSpeed: number;
  voicePitch?: number;
  engineMode: NarrationEngine;
  geminiModel: GeminiTtsModel;
  geminiVoice: GeminiVoiceName;
  personaStyle: string;
  offlineVoiceUri: string;
  detectedLanguage?: PrimaryLanguage;
  bookmarks?: StoryBookmark[];
  structureAnalysis?: NarrativeStructureAnalysis;
}

export interface CachedAudioEntry {
  cacheKey: string;
  audioBuffer: ArrayBuffer;
  mimeType: string;
  byteLength: number;
  createdAt: number;
  lastAccessedAt: number;
  documentId: string;
  segmentIndex: number;
}

export interface AppSettings {
  id: "global";
  theme: ThemeMode;
  activeDocumentId: string | null;
  autoScrollReader: boolean;
  readerFontSize: "normal" | "large" | "xlarge";
}

export type AudioSourceState =
  | "ai-streaming"
  | "ai-cached"
  | "offline-device"
  | null;

export interface RetryState {
  attempt: number;
  maxAttempts: number;
  delayMs: number;
  reason: string;
}

export type NarrationErrorCode =
  | "OFFLINE"
  | "QUOTA_EXCEEDED"
  | "AUTH_ERROR"
  | "MISSING_API_KEY"
  | "MODEL_UNAVAILABLE"
  | "INVALID_INPUT"
  | "CHUNK_TOO_LARGE"
  | "TRANSIENT_ERROR"
  | "STORAGE_QUOTA"
  | "DEVICE_TTS_UNSUPPORTED"
  | "PLAYBACK_INTERRUPTED"
  | "SYNTHESIS_FAILED";

export interface NarrationError {
  code: NarrationErrorCode;
  message: string;
  retryable: boolean;
  suggestOfflineFallback: boolean;
  segmentIndex: number;
  retryAfterMs?: number;
}

export interface VoiceProfile {
  name: GeminiVoiceName;
  label: string;
  tone: string;
  recommendedFor: PrimaryLanguage[];
}

export const DEFAULT_NARRATION_PERSONA =
  "A professional Hindi audiobook storyteller with a natural, expressive, cinematic voice. Use realistic pauses, emotional emphasis, clear pronunciation, suspense when appropriate, and smooth storytelling rhythm. Avoid robotic delivery and excessive dramatization.";

export const DEFAULT_ENGLISH_NARRATION_PERSONA =
  "A professional English audiobook narrator with a natural, expressive, cinematic voice. Use realistic pauses, clear articulation, emotional nuance, subtle tension when appropriate, and smooth storytelling rhythm. Avoid robotic delivery and excessive dramatization.";

export const GEMINI_VOICE_PROFILES: VoiceProfile[] = [
  {
    name: "Charon",
    label: "Charon",
    tone: "Warm, deep cinematic storyteller — suited for suspense, classics, and long-form fiction",
    recommendedFor: ["hi", "en"],
  },
  {
    name: "Kore",
    label: "Kore",
    tone: "Clear, poised narrative voice — balanced emotional cadence for Hindi and English prose",
    recommendedFor: ["en", "hi"],
  },
  {
    name: "Fenrir",
    label: "Fenrir",
    tone: "Rich resonant baritone — grounded presence for dramatic chapters and historical works",
    recommendedFor: ["hi", "en"],
  },
  {
    name: "Zephyr",
    label: "Zephyr",
    tone: "Gentle, intimate tone — calm pacing for memoirs, poetry, and late-night listening",
    recommendedFor: ["en", "hi"],
  },
  {
    name: "Puck",
    label: "Puck",
    tone: "Lively, agile delivery — expressive character shifts for short stories and dialogue",
    recommendedFor: ["en", "hi"],
  },
];

export const GEMINI_MODEL_OPTIONS: Array<{
  id: GeminiTtsModel;
  name: string;
  description: string;
}> = [
  {
    id: "gemini-3.8-flash-lite-tts",
    name: "Gemini 3.8 Flash Lite TTS",
    description: "Low-latency, cost-efficient expressive narration for long manuscripts",
  },
  {
    id: "gemini-3.8-flash-tts",
    name: "Gemini 3.8 Flash TTS",
    description: "Flagship expressive voice design for heightened cinematic nuance",
  },
];

export const PLAYBACK_SPEEDS = [0.5, 0.75, 1.0, 1.25, 1.5, 1.75, 2.0] as const;

export const QUICK_PLAYBACK_SPEEDS = [0.5, 0.75, 1.0, 1.25, 1.5] as const;

export const DEFAULT_VOICE_PITCH = 1.0;

export const VOICE_PITCH_RANGE = {
  min: 0.75,
  max: 1.25,
  step: 0.05,
} as const;

export const CHUNK_LIMITS = {
  onlineGemini: 720,
  offlineDevice: 240,
} as const;
