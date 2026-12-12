import "dotenv/config";
import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { GoogleGenAI, ThinkingLevel, Type } from "@google/genai";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PRODUCTION = process.env.NODE_ENV === "production";

const ALLOWED_MODELS = new Set([
  "gemini-3.8-flash-lite-tts",
  "gemini-3.8-flash-tts",
]);

const ALLOWED_VOICES = new Set([
  "Charon",
  "Kore",
  "Fenrir",
  "Puck",
  "Zephyr",
]);

const DEFAULT_PERSONA_STYLE =
  "A professional Hindi audiobook storyteller with a natural, expressive, cinematic voice. Use realistic pauses, emotional emphasis, clear pronunciation, suspense when appropriate, and smooth storytelling rhythm. Avoid robotic delivery and excessive dramatization.";

const MAX_CHUNK_CHARS = 2600;

function createAiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    apiVersion: "v1beta",
    httpOptions: {
      apiVersion: "v1beta",
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

function createTextAiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

function getHttpStatus(error: unknown): number {
  if (typeof error === "object" && error !== null) {
    const record = error as Record<string, unknown>;
    if (typeof record.status === "number") return record.status;
    if (typeof record.statusCode === "number") return record.statusCode;
    if (typeof record.code === "number") return record.code;
  }
  return 500;
}

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === "string") return error;
  return "Unknown speech synthesis error";
}

function isTransientStatus(status: number, message: string): boolean {
  if (status >= 500 && status < 600) return true;
  const lower = message.toLowerCase();
  return (
    lower.includes("timeout") ||
    lower.includes("econnreset") ||
    lower.includes("fetch failed") ||
    lower.includes("temporarily unavailable")
  );
}

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

function extractRetryAfterMs(errorMessage: string): number | undefined {
  // Parse Google RPC RetryInfo durations like "retryDelay":"3s" or "1.5s"
  const match = errorMessage.match(/"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/i);
  if (match) {
    const secs = Number(match[1]);
    if (Number.isFinite(secs) && secs > 0) {
      return Math.round(secs * 1000);
    }
  }
  return undefined;
}

function sanitizeStyle(style: string): string {
  return style.replace(/[\u0000-\u001F\u007F]/g, " ").trim().slice(0, 600);
}

async function synthesizeWithRetry(
  ai: GoogleGenAI,
  params: {
    text: string;
    model: string;
    voiceName: string;
    style: string;
  },
  maxAttempts = 2
): Promise<{ audioBase64: string; mimeType: string }> {
  let lastError: unknown;
  const cleanStyle = sanitizeStyle(params.style);

  // Build strict v1beta Part payload: only attach speechMetadata when style is non-empty
  const textPart = cleanStyle
    ? {
        text: params.text,
        speechMetadata: {
          style: cleanStyle,
        },
      }
    : {
        text: params.text,
      };

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const response = await ai.models.generateContent({
        model: params.model,
        contents: [
          {
            role: "user",
            parts: [textPart],
          },
        ],
        config: {
          responseModalities: ["AUDIO"],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: {
                voiceName: params.voiceName,
              },
            },
          },
        },
      });

      const inlineAudio =
        response.candidates?.[0]?.content?.parts?.[0]?.inlineData;
      const base64Audio = inlineAudio?.data;

      if (!base64Audio || typeof base64Audio !== "string") {
        throw new Error("The narration model returned no audio data for this segment.");
      }

      return {
        audioBase64: base64Audio,
        mimeType: inlineAudio?.mimeType || "audio/wav",
      };
    } catch (error) {
      lastError = error;
      const status = getHttpStatus(error);
      const message = getErrorMessage(error);
      if (attempt < maxAttempts && isTransientStatus(status, message)) {
        await sleep(600 * attempt);
        continue;
      }
      throw error;
    }
  }

  throw lastError;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: "1mb" }));

  app.get("/api/health", (_req, res) => {
    res.json({
      ok: true,
      ttsConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
      apiVersion: "v1beta",
    });
  });

  app.post("/api/tts", async (req, res) => {
    const ai = createAiClient();
    if (!ai) {
      res.status(503).json({
        code: "MISSING_API_KEY",
        retryable: false,
        message:
          "Online AI Narration is not configured with a Gemini API key. Check Settings > Secrets or switch to Offline Device Narration.",
      });
      return;
    }

    const body = req.body as Record<string, unknown> | undefined;
    const rawText = typeof body?.text === "string" ? body.text : "";
    const trimmed = rawText.trim();

    if (!trimmed) {
      res.status(400).json({
        code: "INVALID_INPUT",
        retryable: false,
        message: "Text segment cannot be empty.",
      });
      return;
    }

    if (rawText.length > MAX_CHUNK_CHARS) {
      res.status(400).json({
        code: "CHUNK_TOO_LARGE",
        retryable: false,
        message: `Segment exceeds single-request safety limit of ${MAX_CHUNK_CHARS} characters. Split long manuscripts into sequential segments.`,
      });
      return;
    }

    const requestedModel =
      typeof body?.model === "string" && ALLOWED_MODELS.has(body.model)
        ? body.model
        : "gemini-3.8-flash-lite-tts";

    const requestedVoice =
      typeof body?.voiceName === "string" && ALLOWED_VOICES.has(body.voiceName)
        ? body.voiceName
        : "Charon";

    const requestedStyle =
      typeof body?.style === "string" && sanitizeStyle(body.style).length > 0
        ? sanitizeStyle(body.style)
        : DEFAULT_PERSONA_STYLE;

    try {
      // Preserve rawText verbatim without rewriting, summarizing, or omitting words.
      const { audioBase64, mimeType } = await synthesizeWithRetry(ai, {
        text: rawText,
        model: requestedModel,
        voiceName: requestedVoice,
        style: requestedStyle,
      });

      res.json({
        audioBase64,
        mimeType,
        model: requestedModel,
        voiceName: requestedVoice,
      });
    } catch (error) {
      const status = getHttpStatus(error);
      const rawMessage = getErrorMessage(error);
      const lower = rawMessage.toLowerCase();

      if (status === 429 || lower.includes("resource_exhausted") || lower.includes("quota")) {
        const retryAfterMs = extractRetryAfterMs(rawMessage) ?? 2000;
        res.setHeader("Retry-After", String(Math.ceil(retryAfterMs / 1000)));
        res.status(429).json({
          code: "QUOTA_EXCEEDED",
          retryable: true,
          retryAfterMs,
          message:
            "Gemini TTS rate limit or quota reached. Wait a moment to retry, or switch to Offline Device Narration to keep listening without interruption.",
        });
        return;
      }

      if (
        status === 401 ||
        status === 403 ||
        lower.includes("api_key_invalid") ||
        lower.includes("permission_denied")
      ) {
        res.status(403).json({
          code: "AUTH_ERROR",
          retryable: false,
          message:
            "Gemini API key was rejected or lacks permission. Verify the key in Settings > Secrets, or switch to Offline Device Narration.",
        });
        return;
      }

      if (status === 404 || lower.includes("not_found")) {
        res.status(404).json({
          code: "MODEL_UNAVAILABLE",
          retryable: false,
          message: `The selected TTS model (${requestedModel}) could not be reached. Try switching to Expressive Fast or Offline Device Narration.`,
        });
        return;
      }

      if (status === 400 || lower.includes("invalid_argument")) {
        res.status(400).json({
          code: "INVALID_INPUT",
          retryable: false,
          message: `The narration request parameters were rejected by the Gemini API: ${rawMessage}`,
        });
        return;
      }

      const retryable = isTransientStatus(status, rawMessage);
      res.status(status >= 400 && status < 600 ? status : 502).json({
        code: retryable ? "TRANSIENT_ERROR" : "SYNTHESIS_FAILED",
        retryable,
        message: retryable
          ? "Temporary service interruption while generating audio. Tap Retry to try this segment again."
          : `Narration failed: ${rawMessage}`,
      });
    }
  });

  app.post("/api/analyze-structure", async (req, res) => {
    const ai = createTextAiClient();
    if (!ai) {
      res.status(503).json({
        code: "MISSING_API_KEY",
        retryable: false,
        message:
          "Semantic structure analysis requires a Gemini API key. Check Settings > Secrets.",
      });
      return;
    }

    const body = req.body as Record<string, unknown> | undefined;
    const rawTitle = typeof body?.title === "string" ? body.title.trim().slice(0, 160) : "";
    const rawParagraphs = Array.isArray(body?.paragraphs) ? body.paragraphs : [];

    if (rawParagraphs.length === 0) {
      res.status(400).json({
        code: "INVALID_INPUT",
        retryable: false,
        message: "At least one paragraph is required for semantic analysis.",
      });
      return;
    }

    const MAX_PARAGRAPHS = 240;
    const sanitizedParagraphs: Array<{
      index: number;
      charOffset: number;
      preview: string;
    }> = [];

    for (const item of rawParagraphs.slice(0, MAX_PARAGRAPHS)) {
      if (typeof item !== "object" || item === null) continue;
      const rec = item as Record<string, unknown>;
      const index = typeof rec.index === "number" ? Math.floor(rec.index) : -1;
      const charOffset =
        typeof rec.charOffset === "number" ? Math.floor(rec.charOffset) : -1;
      const text = typeof rec.text === "string" ? rec.text.trim() : "";
      if (index >= 0 && charOffset >= 0 && text.length > 0) {
        sanitizedParagraphs.push({
          index,
          charOffset,
          preview: text.replace(/\s+/g, " ").slice(0, 260),
        });
      }
    }

    if (sanitizedParagraphs.length === 0) {
      res.status(400).json({
        code: "INVALID_INPUT",
        retryable: false,
        message: "No valid story paragraphs provided.",
      });
      return;
    }

    const offsetByIndex = new Map<number, number>();
    for (const p of sanitizedParagraphs) {
      offsetByIndex.set(p.index, p.charOffset);
    }

    const ANALYSIS_MODELS = ["gemini-4-hydrogen", "gemini-3.1-flash-lite"] as const;
    const formattedList = sanitizedParagraphs
      .map((p) => `[${p.index}] ${p.preview}`)
      .join("\n");

    const prompt = [
      rawTitle ? `Story Title: ${rawTitle}` : "Story Title: Untitled",
      "",
      "Analyze EVERY numbered paragraph below and classify both its narrative structure type and its dominant emotional mood:",
      "Structure `type`:",
      '- "chapter": Chapter headings, numbered/titled parts, prologue/epilogue titles, or major book divisions (Hindi or English, e.g., "अध्याय १", "भाग 2", "Chapter 1").',
      '- "header": Narrative section headers, scene transitions, time/location datelines (e.g., "तीन दिन बाद", "Midnight at the Station", "Scene II").',
      '- "dialogue": Paragraphs consisting primarily of spoken dialogue or direct character speech.',
      '- "narration": Standard narrative prose paragraphs.',
      "",
      "Emotional `mood` (choose the single best fit from this exact list):",
      '- "Tense": suspense, danger, conflict, urgency, fear, or anxiety.',
      '- "Joyful": warmth, laughter, celebration, hope, triumph, or delight.',
      '- "Melancholic": grief, longing, nostalgia, loneliness, sorrow, or quiet regret.',
      '- "Mysterious": intrigue, eerie atmosphere, secrets, fog/night enigma, or curiosity.',
      '- "Calm": serene description, peaceful reflection, steady exposition, or gentle pacing.',
      '- "Dramatic": high emotional intensity, confrontation, revelation, or climactic action.',
      '- "Romantic": affection, tenderness, intimacy, or heartfelt emotional connection.',
      "",
      "Optionally provide:",
      "- label: speaker's name for dialogue (if clear from context), or concise title for a chapter/header.",
      "- pacingHint: a brief 3-7 word audiobook delivery cue.",
      "",
      "Paragraphs:",
      formattedList,
    ].join("\n");

    const baseAnalysisConfig = {
      systemInstruction:
        "You are a literary structure and emotional tone analyzer for a bilingual Hindi (Devanagari) and English audiobook studio. Tag every paragraph accurately with its narrative type (chapter, header, dialogue, narration) and dominant emotional mood without altering original text. Return strict JSON matching the schema.",
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          blocks: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                paragraphIndex: {
                  type: Type.INTEGER,
                  description: "Exact numeric index from the input list.",
                },
                type: {
                  type: Type.STRING,
                  enum: ["chapter", "header", "dialogue", "narration"],
                  description: "Semantic narrative block classification.",
                },
                mood: {
                  type: Type.STRING,
                  enum: [
                    "Tense",
                    "Joyful",
                    "Melancholic",
                    "Mysterious",
                    "Calm",
                    "Dramatic",
                    "Romantic",
                  ],
                  description: "Dominant emotional tone of the paragraph.",
                },
                label: {
                  type: Type.STRING,
                  description:
                    "Optional concise speaker name (for dialogue) or short display label (for chapter/header).",
                },
                pacingHint: {
                  type: Type.STRING,
                  description:
                    "Optional 3-7 word narration pacing or delivery cue.",
                },
              },
              required: ["paragraphIndex", "type", "mood"],
            },
          },
        },
        required: ["blocks"],
      },
    };

    try {
      let response = null;
      let usedModel: string = ANALYSIS_MODELS[0];
      let lastError: unknown = null;

      for (let mIdx = 0; mIdx < ANALYSIS_MODELS.length; mIdx++) {
        const candidateModel = ANALYSIS_MODELS[mIdx];
        const modelConfig =
          candidateModel === "gemini-4-hydrogen"
            ? {
                ...baseAnalysisConfig,
                thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              }
            : baseAnalysisConfig;
        try {
          response = await ai.models.generateContent({
            model: candidateModel,
            contents: prompt,
            config: modelConfig,
          });
          usedModel = candidateModel;
          break;
        } catch (err) {
          lastError = err;
          const status = getHttpStatus(err);
          const msg = getErrorMessage(err);
          const canFailover =
            mIdx + 1 < ANALYSIS_MODELS.length &&
            (status === 503 ||
              status === 429 ||
              isTransientStatus(status, msg) ||
              msg.toLowerCase().includes("unavailable"));
          if (canFailover) {
            await sleep(400);
            continue;
          }
          throw err;
        }
      }

      if (!response) {
        throw lastError ?? new Error("No response returned from semantic analysis model.");
      }

      const rawJson = (response.text ?? "{}").trim();
      const parsed = JSON.parse(rawJson) as {
        blocks?: Array<{
          paragraphIndex?: number;
          type?: string;
          mood?: string;
          label?: string;
          pacingHint?: string;
        }>;
      };

      const validTypes = new Set(["chapter", "header", "dialogue", "narration"]);
      const validMoods = new Set([
        "Tense",
        "Joyful",
        "Melancholic",
        "Mysterious",
        "Calm",
        "Dramatic",
        "Romantic",
      ]);
      const seenIndices = new Set<number>();
      const tags: Array<{
        paragraphIndex: number;
        charOffset: number;
        type: "chapter" | "header" | "dialogue" | "narration";
        mood?: "Tense" | "Joyful" | "Melancholic" | "Mysterious" | "Calm" | "Dramatic" | "Romantic";
        label?: string;
        pacingHint?: string;
      }> = [];

      if (Array.isArray(parsed.blocks)) {
        for (const block of parsed.blocks) {
          const idx =
            typeof block.paragraphIndex === "number"
              ? Math.floor(block.paragraphIndex)
              : -1;
          const charOffset = offsetByIndex.get(idx);
          if (
            charOffset === undefined ||
            seenIndices.has(idx) ||
            typeof block.type !== "string" ||
            !validTypes.has(block.type)
          ) {
            continue;
          }
          seenIndices.add(idx);
          const cleanMood =
            typeof block.mood === "string" && validMoods.has(block.mood)
              ? (block.mood as
                  | "Tense"
                  | "Joyful"
                  | "Melancholic"
                  | "Mysterious"
                  | "Calm"
                  | "Dramatic"
                  | "Romantic")
              : undefined;
          const cleanLabel =
            typeof block.label === "string"
              ? block.label.replace(/[\u0000-\u001F\u007F]/g, " ").trim().slice(0, 80)
              : "";
          const cleanHint =
            typeof block.pacingHint === "string"
              ? block.pacingHint.replace(/[\u0000-\u001F\u007F]/g, " ").trim().slice(0, 100)
              : "";

          tags.push({
            paragraphIndex: idx,
            charOffset,
            type: block.type as "chapter" | "header" | "dialogue" | "narration",
            ...(cleanMood ? { mood: cleanMood } : {}),
            ...(cleanLabel ? { label: cleanLabel } : {}),
            ...(cleanHint ? { pacingHint: cleanHint } : {}),
          });
        }
      }

      tags.sort((a, b) => a.paragraphIndex - b.paragraphIndex);

      res.json({
        version: 2,
        model: usedModel,
        tags,
      });
    } catch (error) {
      const status = getHttpStatus(error);
      const rawMessage = getErrorMessage(error);
      const lower = rawMessage.toLowerCase();

      if (status === 429 || lower.includes("resource_exhausted") || lower.includes("quota")) {
        res.status(429).json({
          code: "QUOTA_EXCEEDED",
          retryable: true,
          message:
            "Gemini API rate limit reached while analyzing story structure. Please wait a moment and try again.",
        });
        return;
      }

      if (
        status === 401 ||
        status === 403 ||
        lower.includes("api_key_invalid") ||
        lower.includes("permission_denied")
      ) {
        res.status(403).json({
          code: "AUTH_ERROR",
          retryable: false,
          message:
            "Gemini API key was rejected or lacks permission. Please verify your key in Settings > Secrets.",
        });
        return;
      }

      const retryable =
        status === 503 ||
        isTransientStatus(status, rawMessage) ||
        lower.includes("unavailable");
      res.status(status >= 400 && status < 600 ? status : 502).json({
        code: "ANALYSIS_FAILED",
        retryable,
        message: retryable
          ? "The Gemini semantic analysis service is temporarily busy. Tap Re-analyze in a moment."
          : `Semantic structure analysis failed: ${rawMessage}`,
      });
    }
  });

  if (!IS_PRODUCTION) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, "dist");
    app.use(express.static(distPath));
    app.get("/{*splat}", (_req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`AI Storyteller server running at http://0.0.0.0:${PORT}`);
  });
}

startServer();
