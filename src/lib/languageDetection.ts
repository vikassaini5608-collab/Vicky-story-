import {
  DEFAULT_ENGLISH_NARRATION_PERSONA,
  DEFAULT_NARRATION_PERSONA,
  type GeminiVoiceName,
  type PrimaryLanguage,
} from "../types/story.ts";

export interface LanguageDetectionResult {
  primaryLanguage: PrimaryLanguage;
  label: "Hindi" | "English";
  scriptSummary: "Hindi" | "English" | "Hindi & English" | "Unknown";
  isBilingual: boolean;
  isRomanizedHindi: boolean;
  confidence: number;
  devanagariChars: number;
  latinChars: number;
  source: "script" | "lexical" | "browser-fallback";
}

export interface DeviceVoiceLike {
  voiceURI: string;
  name: string;
  lang: string;
  localService?: boolean;
  default?: boolean;
}

export interface LanguageVoiceDefaults {
  language: PrimaryLanguage;
  geminiVoice: GeminiVoiceName;
  personaStyle: string;
  offlineVoiceUri: string;
  offlineVoiceName: string | null;
}

// High-signal Romanized Hindi (Hinglish) words that rarely occur in standard English prose.
const ROMANIZED_HINDI_MARKERS = new Set([
  "hai",
  "hain",
  "nahi",
  "nahin",
  "kya",
  "aur",
  "mein",
  "tha",
  "thi",
  "ek",
  "bahut",
  "raha",
  "rahi",
  "rahe",
  "hum",
  "tum",
  "woh",
  "yeh",
  "bhi",
  "lekin",
  "phir",
  "abhi",
  "kuch",
  "sab",
  "koi",
  "jab",
  "tab",
  "kyunki",
  "mera",
  "meri",
  "mere",
  "tera",
  "teri",
  "uska",
  "uski",
  "unke",
  "apna",
  "apni",
  "apne",
  "kahani",
  "raat",
  "karna",
  "karke",
  "bola",
  "boli",
  "dekha",
  "dekhi",
  "chala",
  "chali",
  "gaya",
  "gayi",
  "gaye",
  "hoon",
  "hun",
  "aap",
  "kaise",
  "kahan",
  "yahan",
  "wahan",
  "sirf",
  "yaad",
  "waqt",
  "dil",
  "ghar",
  "dost",
]);

// High-signal English stopwords that rarely occur in Romanized Hindi.
const ENGLISH_MARKERS = new Set([
  "the",
  "and",
  "that",
  "with",
  "from",
  "this",
  "they",
  "have",
  "were",
  "was",
  "for",
  "are",
  "but",
  "not",
  "you",
  "all",
  "her",
  "his",
  "she",
  "there",
  "their",
  "would",
  "could",
  "into",
  "about",
  "when",
  "which",
  "been",
  "said",
  "what",
  "where",
  "through",
  "before",
  "after",
  "under",
  "between",
  "because",
  "while",
]);

function resolveBrowserFallbackLanguage(fallbackLocale?: string): PrimaryLanguage {
  const rawLocale =
    fallbackLocale ??
    (typeof navigator !== "undefined"
      ? navigator.languages?.[0] ?? navigator.language
      : undefined);

  if (!rawLocale) return "en";

  try {
    if (typeof Intl !== "undefined" && typeof Intl.Locale === "function") {
      const parsed = new Intl.Locale(rawLocale);
      return parsed.language.toLowerCase() === "hi" ? "hi" : "en";
    }
  } catch {
    // Fall back to string prefix parsing for non-standard tags
  }

  return rawLocale.trim().toLowerCase().startsWith("hi") ? "hi" : "en";
}

/**
 * Identifies the primary language ("hi" for Hindi or "en" for English) of a
 * story manuscript using Unicode script analysis, Romanized Hindi lexical cues,
 * and standard browser locale APIs as a fallback for empty/numeric text.
 */
export function detectDocumentLanguage(
  text: string,
  fallbackLocale?: string
): LanguageDetectionResult {
  // Sample up to 24,000 chars across start + middle + end for very large files
  const sample =
    text.length <= 24_000
      ? text
      : `${text.slice(0, 12_000)}\n${text.slice(
          Math.floor(text.length / 2) - 3_000,
          Math.floor(text.length / 2) + 3_000
        )}\n${text.slice(-6_000)}`;

  const devanagariMatches = sample.match(/[\u0900-\u097F]/g);
  const latinMatches = sample.match(/[A-Za-z]/g);

  const devanagariChars = devanagariMatches?.length ?? 0;
  const latinChars = latinMatches?.length ?? 0;
  const totalScriptChars = devanagariChars + latinChars;

  if (totalScriptChars === 0) {
    const primaryLanguage = resolveBrowserFallbackLanguage(fallbackLocale);
    return {
      primaryLanguage,
      label: primaryLanguage === "hi" ? "Hindi" : "English",
      scriptSummary: "Unknown",
      isBilingual: false,
      isRomanizedHindi: false,
      confidence: 0.5,
      devanagariChars: 0,
      latinChars: 0,
      source: "browser-fallback",
    };
  }

  if (devanagariChars > 0) {
    const devanagariRatio = devanagariChars / totalScriptChars;
    const latinRatio = latinChars / totalScriptChars;
    const isBilingual =
      devanagariChars >= 6 &&
      latinChars >= 6 &&
      Math.min(devanagariRatio, latinRatio) >= 0.12;

    // Devanagari syllables encode more words per character than Latin text,
    // so >= 35% Devanagari characters reliably indicates a Hindi-primary manuscript.
    const primaryLanguage: PrimaryLanguage = devanagariRatio >= 0.35 ? "hi" : "en";
    const dominantRatio =
      primaryLanguage === "hi" ? devanagariRatio : latinRatio;
    const confidence = Math.min(
      0.99,
      Math.max(0.55, Number((0.5 + dominantRatio * 0.5).toFixed(2)))
    );

    const scriptSummary = isBilingual
      ? "Hindi & English"
      : primaryLanguage === "hi"
        ? "Hindi"
        : "English";

    return {
      primaryLanguage,
      label: primaryLanguage === "hi" ? "Hindi" : "English",
      scriptSummary,
      isBilingual,
      isRomanizedHindi: false,
      confidence,
      devanagariChars,
      latinChars,
      source: "script",
    };
  }

  // Latin-only text: distinguish English prose from Romanized Hindi (Hinglish)
  const words = sample.toLowerCase().match(/[a-z]+/g) ?? [];
  let hindiHits = 0;
  let englishHits = 0;
  for (const word of words) {
    if (ROMANIZED_HINDI_MARKERS.has(word)) hindiHits++;
    if (ENGLISH_MARKERS.has(word)) englishHits++;
  }

  const wordCount = words.length;
  const hindiDensity = wordCount > 0 ? hindiHits / wordCount : 0;
  const isRomanizedHindi =
    hindiHits >= 3 &&
    hindiDensity >= 0.1 &&
    hindiHits >= Math.max(3, Math.ceil(englishHits * 1.5));

  if (isRomanizedHindi) {
    const confidence = Math.min(
      0.92,
      Math.max(0.62, Number((0.6 + hindiDensity * 1.2).toFixed(2)))
    );
    return {
      primaryLanguage: "hi",
      label: "Hindi",
      scriptSummary: englishHits >= 3 ? "Hindi & English" : "Hindi",
      isBilingual: englishHits >= 3,
      isRomanizedHindi: true,
      confidence,
      devanagariChars: 0,
      latinChars,
      source: "lexical",
    };
  }

  const englishConfidence =
    englishHits > 0
      ? Math.min(0.98, Math.max(0.7, Number((0.72 + (englishHits / Math.max(1, wordCount)) * 1.5).toFixed(2))))
      : 0.78;

  return {
    primaryLanguage: "en",
    label: "English",
    scriptSummary: "English",
    isBilingual: false,
    isRomanizedHindi: false,
    confidence: englishConfidence,
    devanagariChars: 0,
    latinChars,
    source: "script",
  };
}

export function getDefaultGeminiVoiceForLanguage(
  language: PrimaryLanguage
): GeminiVoiceName {
  return language === "hi" ? "Charon" : "Kore";
}

export function getDefaultPersonaForLanguage(language: PrimaryLanguage): string {
  return language === "hi"
    ? DEFAULT_NARRATION_PERSONA
    : DEFAULT_ENGLISH_NARRATION_PERSONA;
}

/**
 * Selects the best compatible installed browser/device SpeechSynthesis voice
 * for the given primary language ("hi" or "en").
 */
export function selectCompatibleOfflineVoice<T extends DeviceVoiceLike>(
  language: PrimaryLanguage,
  voices: ReadonlyArray<T>
): T | null {
  const candidates = voices.filter((v) =>
    v.lang.trim().toLowerCase().startsWith(language)
  );
  if (candidates.length === 0) return null;

  const scoreVoice = (voice: T): number => {
    const lang = voice.lang.trim().toLowerCase().replace("_", "-");
    const name = voice.name.toLowerCase();
    let score = 0;

    if (language === "hi") {
      if (lang === "hi-in") score += 40;
      else if (lang === "hi") score += 30;
      else score += 20;
    } else {
      if (lang === "en-us") score += 32;
      else if (lang === "en-gb") score += 28;
      else if (lang === "en-in") score += 25;
      else if (lang === "en-au" || lang === "en-ca") score += 22;
      else score += 16;
    }

    if (
      name.includes("natural") ||
      name.includes("neural") ||
      name.includes("google") ||
      name.includes("enhanced") ||
      name.includes("samantha") ||
      name.includes("lekha") ||
      name.includes("neel")
    ) {
      score += 18;
    }

    if (voice.localService) score += 10;
    if (voice.default) score += 6;

    return score;
  };

  let best = candidates[0];
  let bestScore = scoreVoice(best);

  for (let i = 1; i < candidates.length; i++) {
    const currentScore = scoreVoice(candidates[i]);
    if (currentScore > bestScore) {
      best = candidates[i];
      bestScore = currentScore;
    }
  }

  return best;
}

export function isOfflineVoiceCompatible(
  voiceUri: string,
  language: PrimaryLanguage,
  voices: ReadonlyArray<DeviceVoiceLike>
): boolean {
  if (!voiceUri) return true; // Empty string = Auto-detect
  const selected = voices.find((v) => v.voiceURI === voiceUri);
  if (!selected) return true;
  return selected.lang.trim().toLowerCase().startsWith(language);
}

export function selectDefaultVoicesForLanguage(
  language: PrimaryLanguage,
  deviceVoices: ReadonlyArray<DeviceVoiceLike>
): LanguageVoiceDefaults {
  const bestOffline = selectCompatibleOfflineVoice(language, deviceVoices);
  return {
    language,
    geminiVoice: getDefaultGeminiVoiceForLanguage(language),
    personaStyle: getDefaultPersonaForLanguage(language),
    offlineVoiceUri: bestOffline?.voiceURI ?? "",
    offlineVoiceName: bestOffline ? `${bestOffline.name} (${bestOffline.lang})` : null,
  };
}
