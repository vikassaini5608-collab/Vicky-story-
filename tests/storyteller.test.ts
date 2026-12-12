import test from "node:test";
import assert from "node:assert/strict";
import {
  chunkStoryText,
  computeSegmentCacheKey,
  countWords,
  detectTextLanguage,
  getMaxCharsForEngine,
} from "../src/lib/chunker.ts";
import {
  classifyApiError,
  classifyNetworkError,
  parseRetryAfterHeaderMs,
} from "../src/lib/errors.ts";
import {
  computeBackoffDelayMs,
  executeWithExponentialBackoff,
  shouldRetryNarrationError,
} from "../src/lib/backoff.ts";
import {
  buildManuscriptLines,
  paginateManuscriptLines,
  sanitizePdfFilename,
} from "../src/lib/pdfExport.ts";
import {
  buildNarrationStyleForSegment,
  computeContentHash,
  extractStoryParagraphs,
  getInterSegmentPauseMs,
  getMoodStyle,
  getOfflineSpeechProfile,
  getPrimaryMoodForSegment,
} from "../src/lib/narrativeStructure.ts";
import {
  detectDocumentLanguage,
  isOfflineVoiceCompatible,
  selectCompatibleOfflineVoice,
  selectDefaultVoicesForLanguage,
} from "../src/lib/languageDetection.ts";

test("preserves exact Hindi Devanagari text and splits on Purn Viram (।) boundaries", () => {
  const hindi =
    "पहाड़ी स्टेशन पर कोहरा बहुत घना था। प्लेटफ़ॉर्म की पीली बत्तियाँ धुँधली लग रही थीं। दूर से रेल की सीटी सुनाई दी। हरिहर बाबू ने लालटेन उठाई और आगे बढ़े।";

  const segments = chunkStoryText(hindi, { maxChars: 90 });

  assert.ok(segments.length >= 2, "Expected multiple chunks for long Hindi input");
  for (const seg of segments) {
    assert.ok(seg.charCount <= 90, `Chunk exceeded maxChars: ${seg.charCount}`);
    assert.equal(
      hindi.slice(seg.startOffset, seg.endOffset),
      seg.text,
      "Offsets must slice verbatim original text"
    );
  }

  // Rejoined words must match original word-for-word in exact order
  const originalWords = hindi.trim().split(/\s+/);
  const chunkedWords = segments.flatMap((s) => s.text.trim().split(/\s+/));
  assert.deepEqual(chunkedWords, originalWords);
});

test("respects paragraph boundaries and preserves strict sequential order", () => {
  const story = [
    "Paragraph one introduces Dr. Rao at 3.14 p.m. inside the observatory.",
    "Paragraph two continues the tale with a sudden knock at the door!",
    "Paragraph three closes the scene quietly.",
  ].join("\n\n");

  const segments = chunkStoryText(story, { maxChars: 80 });

  assert.equal(segments.length, 3);
  assert.equal(segments[0].paragraphIndex, 0);
  assert.equal(segments[1].paragraphIndex, 1);
  assert.equal(segments[2].paragraphIndex, 2);
  assert.equal(segments[0].text, "Paragraph one introduces Dr. Rao at 3.14 p.m. inside the observatory.");
  assert.equal(segments[1].text, "Paragraph two continues the tale with a sudden knock at the door!");
  assert.equal(segments[2].text, "Paragraph three closes the scene quietly.");

  // Larger limit packs adjacent short paragraphs verbatim to minimize API calls
  const packed = chunkStoryText(story, { maxChars: 240 });
  assert.equal(packed.length, 1);
  assert.equal(packed[0].text, story);
});

test("handles very long single sentences without losing or rewriting words", () => {
  const runOn =
    "The wind swept over the dark cedar ridge, carrying rain against the brass shutters, rattling the loose hinges of the watchtower, and whispering through every narrow corridor until dawn finally broke over the valley";

  const segments = chunkStoryText(runOn, { maxChars: 75 });

  assert.ok(segments.length >= 3);
  for (const seg of segments) {
    assert.ok(seg.text.length <= 75);
    assert.equal(runOn.slice(seg.startOffset, seg.endOffset), seg.text);
  }

  const originalWords = runOn.split(/\s+/);
  const rejoinedWords = segments.flatMap((s) => s.text.split(/\s+/));
  assert.deepEqual(rejoinedWords, originalWords);
});

test("supports arbitrarily long manuscripts (50,000+ chars) without dropping content", () => {
  const para =
    "रात के सन्नाटे में दूर से एक पुरानी धुन गूँज रही थी। The lantern flickered once, twice, and steadied again.";
  const hugeText = Array.from({ length: 500 }, (_, i) => `Section ${i + 1}: ${para}`).join("\n\n");

  assert.ok(hugeText.length > 50_000);
  const onlineLimit = getMaxCharsForEngine("online-gemini");
  const offlineLimit = getMaxCharsForEngine("offline-device");

  const onlineSegments = chunkStoryText(hugeText, { maxChars: onlineLimit });
  const offlineSegments = chunkStoryText(hugeText, { maxChars: offlineLimit });

  assert.ok(offlineSegments.length > onlineSegments.length);
  assert.equal(
    onlineSegments.reduce((acc, s) => acc + s.wordCount, 0),
    countWords(hugeText)
  );
  assert.equal(
    offlineSegments.reduce((acc, s) => acc + s.wordCount, 0),
    countWords(hugeText)
  );
});

test("detects Hindi, English, and bilingual text accurately", () => {
  assert.equal(detectTextLanguage("यह एक सुंदर कहानी है।"), "Hindi");
  assert.equal(detectTextLanguage("This is a quiet coastal story."), "English");
  assert.equal(
    detectTextLanguage("आज रात की कहानी begins at the old railway station."),
    "Hindi & English"
  );
  assert.equal(detectTextLanguage("   "), "Empty");
});

test("produces deterministic cache keys that invalidate when text, voice, model, or persona change", () => {
  const base = {
    text: "यह एक परीक्षण वाक्य है।",
    model: "gemini-3.8-flash-lite-tts",
    voiceName: "Charon",
    style: "Expressive storyteller",
  };

  const k1 = computeSegmentCacheKey(base);
  const k2 = computeSegmentCacheKey({ ...base });
  const kDiffVoice = computeSegmentCacheKey({ ...base, voiceName: "Kore" });
  const kDiffModel = computeSegmentCacheKey({
    ...base,
    model: "gemini-3.8-flash-tts",
  });
  const kDiffText = computeSegmentCacheKey({
    ...base,
    text: "यह दूसरा वाक्य है।",
  });

  assert.equal(k1, k2);
  assert.notEqual(k1, kDiffVoice);
  assert.notEqual(k1, kDiffModel);
  assert.notEqual(k1, kDiffText);
});

test("classifies quota, auth, offline, and transient errors with proper retry & fallback guidance", () => {
  const quotaErr = classifyApiError(429, { code: "QUOTA_EXCEEDED" }, 2);
  assert.equal(quotaErr.code, "QUOTA_EXCEEDED");
  assert.equal(quotaErr.retryable, true);
  assert.equal(quotaErr.suggestOfflineFallback, true);
  assert.equal(quotaErr.segmentIndex, 2);

  const authErr = classifyApiError(403, { code: "AUTH_ERROR" }, 0);
  assert.equal(authErr.code, "AUTH_ERROR");
  assert.equal(authErr.retryable, false);
  assert.equal(authErr.suggestOfflineFallback, true);

  const offlineErr = classifyNetworkError(new Error("Failed to fetch"), false, 4);
  assert.equal(offlineErr.code, "OFFLINE");
  assert.equal(offlineErr.suggestOfflineFallback, true);
});

test("computes exponential backoff delays with jitter cap and Retry-After support", () => {
  const d0 = computeBackoffDelayMs(0, { baseDelayMs: 1000, maxDelayMs: 12000, jitterRatio: 0 });
  const d1 = computeBackoffDelayMs(1, { baseDelayMs: 1000, maxDelayMs: 12000, jitterRatio: 0 });
  const d2 = computeBackoffDelayMs(2, { baseDelayMs: 1000, maxDelayMs: 12000, jitterRatio: 0 });
  const d5 = computeBackoffDelayMs(5, { baseDelayMs: 1000, maxDelayMs: 12000, jitterRatio: 0 });

  assert.equal(d0, 1000);
  assert.equal(d1, 2000);
  assert.equal(d2, 4000);
  assert.equal(d5, 12000);

  // Server Retry-After overrides shorter exponential delay while staying capped
  const withRetryAfter = computeBackoffDelayMs(0, {
    baseDelayMs: 1000,
    maxDelayMs: 12000,
    jitterRatio: 0,
    retryAfterMs: 3500,
  });
  assert.equal(withRetryAfter, 3500);
  assert.equal(parseRetryAfterHeaderMs("4"), 4000);
});

test("retries quota/transient failures with growing backoff and succeeds on recovery", async () => {
  const scheduledDelays: number[] = [];
  let calls = 0;

  const result = await executeWithExponentialBackoff({
    isOnline: () => true,
    maxAttempts: 4,
    baseDelayMs: 500,
    maxDelayMs: 8000,
    jitterRatio: 0,
    sleepFn: async () => {},
    onRetryScheduled: (info) => {
      scheduledDelays.push(info.delayMs);
    },
    operation: async () => {
      calls++;
      if (calls < 3) {
        throw classifyApiError(429, { code: "QUOTA_EXCEEDED" }, 0);
      }
      return "ok-audio";
    },
  });

  assert.equal(result, "ok-audio");
  assert.equal(calls, 3);
  assert.deepEqual(scheduledDelays, [500, 1000]);
});

test("fails fast without retrying auth errors or offline state, and honors AbortSignal", async () => {
  let authCalls = 0;
  await assert.rejects(async () => {
    await executeWithExponentialBackoff({
      isOnline: () => true,
      maxAttempts: 4,
      sleepFn: async () => {},
      operation: async () => {
        authCalls++;
        throw classifyApiError(403, { code: "AUTH_ERROR" }, 1);
      },
    });
  });
  assert.equal(authCalls, 1);

  assert.equal(
    shouldRetryNarrationError(classifyApiError(429, { code: "QUOTA_EXCEEDED" }, 0), false),
    false
  );

  const controller = new AbortController();
  controller.abort();
  await assert.rejects(
    async () => {
      await executeWithExponentialBackoff({
        signal: controller.signal,
        isOnline: () => true,
        operation: async () => "should-not-run",
      });
    },
    (err: unknown) => (err as { name?: string })?.name === "AbortError"
  );
});

test("sanitizes PDF manuscript filenames and paginates Hindi/English text verbatim", () => {
  assert.equal(sanitizePdfFilename("रात की आख़िरी गाड़ी"), "रात की आख़िरी गाड़ी.pdf");
  assert.equal(sanitizePdfFilename('Chapter 1: "The/Storm"?'), "Chapter 1 TheStorm.pdf");
  assert.equal(sanitizePdfFilename("   "), "story-manuscript.pdf");

  const manuscript = [
    "पहाड़ी स्टेशन पर कोहरा बहुत घना था और दूर से रेल की सीटी गूँज रही थी।",
    "Arthur opened the second ledger beneath the brass storm lamp as the tide hammered the steps.",
    "तीसरा अनुच्छेद भी पूरी तरह सुरक्षित रहना चाहिए।",
  ].join("\n\n");

  const lines = buildManuscriptLines(manuscript, 220, (s) => s.length * 8);
  const originalWords = manuscript.trim().split(/\s+/);
  const wrappedWords = lines
    .flatMap((b) => b.text.trim().split(/\s+/))
    .filter(Boolean);
  assert.deepEqual(wrappedWords, originalWords);

  const pages = paginateManuscriptLines(lines, 75, 100, 25, 13);
  assert.ok(pages.length >= 2, "Expected multi-page pagination for constrained page height");
  assert.equal(
    pages.reduce((sum, p) => sum + p.length, 0),
    lines.length,
    "All lines must appear across pages without loss"
  );
});

test("isolates chapters, headers, and dialogue transitions while preserving verbatim text", () => {
  const story = [
    "अध्याय १ — कोहरे का स्टेशन",
    "रात का आखिरी पहर था और प्लेटफ़ॉर्म पूरी तरह सुनसान था।",
    '"क्या गाड़ी आज समय पर आएगी?" मोहन ने धीरे से पूछा।',
    "स्टेशन मास्टर ने लालटेन उठाई और दूर अँधेरे में देखा।",
    "तीन दिन बाद",
    "वही शहर अब धूप में नहाया हुआ था।",
  ].join("\n\n");

  const paragraphs = extractStoryParagraphs(story);
  assert.equal(paragraphs.length, 6);

  const tags = [
    { paragraphIndex: 0, charOffset: paragraphs[0].charOffset, type: "chapter" as const },
    {
      paragraphIndex: 2,
      charOffset: paragraphs[2].charOffset,
      type: "dialogue" as const,
      label: "मोहन",
      pacingHint: "quiet curious tone",
    },
    { paragraphIndex: 4, charOffset: paragraphs[4].charOffset, type: "header" as const },
  ];

  // With a large maxChars, untagged packing would merge everything into 1 chunk;
  // structure-aware chunking isolates chapters, headers, and dialogue boundaries cleanly.
  const segments = chunkStoryText(story, { maxChars: 720, structureTags: tags });
  assert.equal(segments.length, 6);
  assert.equal(segments[0].text, paragraphs[0].text);
  assert.equal(segments[2].text, paragraphs[2].text);
  assert.equal(segments[4].text, paragraphs[4].text);

  // Every segment still slices verbatim from the original text
  for (const seg of segments) {
    assert.equal(story.slice(seg.startOffset, seg.endOffset), seg.text);
  }

  // Verify deterministic content hash and pacing utilities
  assert.equal(computeContentHash(story), computeContentHash(story));
  assert.notEqual(computeContentHash(story), computeContentHash(`${story}!`));
  assert.equal(getInterSegmentPauseMs("narration", "chapter"), 900);
  assert.equal(getInterSegmentPauseMs("chapter", "narration"), 650);
  assert.equal(getInterSegmentPauseMs("narration", "dialogue"), 240);

  const dialogueStyle = buildNarrationStyleForSegment("Warm narrator.", tags[1]);
  assert.ok(dialogueStyle.includes("मोहन"));
  assert.ok(dialogueStyle.includes("quiet curious tone"));

  const chapterSpeech = getOfflineSpeechProfile(1.0, "chapter");
  const dialogueSpeech = getOfflineSpeechProfile(1.0, "dialogue");
  assert.ok(chapterSpeech.rate < 1.0);
  assert.ok(dialogueSpeech.rate > 1.0);
});

test("resolves Narrative Mood tags per segment and builds mood-aware TTS cues", () => {
  const story = [
    "अचानक जंगल के उस पार से भारी क़दमों की आहट सुनाई दी।",
    "सुबह की धूप में बच्चों की हँसी पूरे आँगन में गूँज उठी।",
  ].join("\n\n");

  const paragraphs = extractStoryParagraphs(story);
  const tags = [
    {
      paragraphIndex: 0,
      charOffset: paragraphs[0].charOffset,
      type: "narration" as const,
      mood: "Tense" as const,
    },
    {
      paragraphIndex: 1,
      charOffset: paragraphs[1].charOffset,
      type: "narration" as const,
      mood: "Joyful" as const,
    },
  ];

  const segments = chunkStoryText(story, { maxChars: 65, structureTags: tags });
  assert.ok(segments.length >= 2);
  assert.equal(getPrimaryMoodForSegment(segments[0], tags), "Tense");
  assert.equal(getPrimaryMoodForSegment(segments[segments.length - 1], tags), "Joyful");

  assert.ok(getMoodStyle("Tense")?.barFill.includes("rose"));
  assert.ok(getMoodStyle("Joyful")?.barFill.includes("amber"));
  assert.ok(getMoodStyle("Melancholic")?.barFill.includes("indigo"));

  const moodStylePrompt = buildNarrationStyleForSegment("Audiobook narrator.", tags[0]);
  assert.ok(moodStylePrompt.includes("Emotional mood: Tense."));
});

test("detects Hindi, English, bilingual, Romanized Hindi, and fallback locales accurately", () => {
  const hindi = detectDocumentLanguage(
    "रात के सन्नाटे में पहाड़ी स्टेशन की पीली बत्ती टिमटिमा रही थी।"
  );
  assert.equal(hindi.primaryLanguage, "hi");
  assert.equal(hindi.label, "Hindi");
  assert.equal(hindi.isBilingual, false);
  assert.equal(hindi.source, "script");

  const english = detectDocumentLanguage(
    "The fog settled over the coastal watchtower before the last ferry sounded its horn."
  );
  assert.equal(english.primaryLanguage, "en");
  assert.equal(english.label, "English");
  assert.equal(english.isRomanizedHindi, false);

  const bilingualHindiPrimary = detectDocumentLanguage(
    "अध्याय एक: पहाड़ी स्टेशन पर कोहरा बहुत घना था और ट्रेन देर से आई। Chapter 1 begins here."
  );
  assert.equal(bilingualHindiPrimary.primaryLanguage, "hi");
  assert.equal(bilingualHindiPrimary.isBilingual, true);
  assert.equal(bilingualHindiPrimary.scriptSummary, "Hindi & English");

  const romanizedHindi = detectDocumentLanguage(
    "Yeh ek purani kahani hai jab raat mein bahut tez baarish ho rahi thi aur hum sab ghar mein the."
  );
  assert.equal(romanizedHindi.primaryLanguage, "hi");
  assert.equal(romanizedHindi.isRomanizedHindi, true);
  assert.equal(romanizedHindi.source, "lexical");

  const emptyHiFallback = detectDocumentLanguage("12345 !!!", "hi-IN");
  assert.equal(emptyHiFallback.primaryLanguage, "hi");
  assert.equal(emptyHiFallback.source, "browser-fallback");

  const emptyEnFallback = detectDocumentLanguage("   ", "en-US");
  assert.equal(emptyEnFallback.primaryLanguage, "en");
  assert.equal(emptyEnFallback.source, "browser-fallback");
});

test("selects compatible default Online AI and Offline Device voices for Hindi and English", () => {
  const mockVoices = [
    { voiceURI: "es-es-1", name: "Monica", lang: "es-ES", localService: true, default: false },
    { voiceURI: "en-gb-basic", name: "Daniel", lang: "en-GB", localService: true, default: false },
    { voiceURI: "en-us-google", name: "Google US English", lang: "en-US", localService: false, default: true },
    { voiceURI: "hi-in-lekha", name: "Lekha", lang: "hi-IN", localService: true, default: false },
    { voiceURI: "hi-generic", name: "Hindi Basic", lang: "hi", localService: false, default: false },
  ];

  const hiVoice = selectCompatibleOfflineVoice("hi", mockVoices);
  assert.equal(hiVoice?.voiceURI, "hi-in-lekha");

  const enVoice = selectCompatibleOfflineVoice("en", mockVoices);
  assert.equal(enVoice?.voiceURI, "en-us-google");

  const hiDefaults = selectDefaultVoicesForLanguage("hi", mockVoices);
  assert.equal(hiDefaults.geminiVoice, "Charon");
  assert.ok(hiDefaults.personaStyle.includes("Hindi"));
  assert.equal(hiDefaults.offlineVoiceUri, "hi-in-lekha");

  const enDefaults = selectDefaultVoicesForLanguage("en", mockVoices);
  assert.equal(enDefaults.geminiVoice, "Kore");
  assert.ok(enDefaults.personaStyle.includes("English"));
  assert.equal(enDefaults.offlineVoiceUri, "en-us-google");

  assert.equal(isOfflineVoiceCompatible("hi-in-lekha", "hi", mockVoices), true);
  assert.equal(isOfflineVoiceCompatible("hi-in-lekha", "en", mockVoices), false);
  assert.equal(isOfflineVoiceCompatible("", "en", mockVoices), true);
});

test("applies subtle voicePitch adjustments to Online AI style prompts and Offline Device speech profiles", () => {
  // Neutral pitch preserves the exact base prompt so existing cache keys stay valid
  assert.equal(
    buildNarrationStyleForSegment("Warm storyteller.", null, 1.0),
    "Warm storyteller."
  );

  const deeperPrompt = buildNarrationStyleForSegment("Warm storyteller.", null, 0.85);
  assert.ok(deeperPrompt.includes("deeper"));
  assert.ok(deeperPrompt.includes("0.85x"));

  const brighterPrompt = buildNarrationStyleForSegment("Warm storyteller.", null, 1.15);
  assert.ok(brighterPrompt.includes("brighter"));
  assert.ok(brighterPrompt.includes("1.15x"));

  // Offline speech profile scales pitch smoothly by user basePitch and clamps safely
  const neutralNarration = getOfflineSpeechProfile(1.0, "narration", 1.0);
  const deeperNarration = getOfflineSpeechProfile(1.0, "narration", 0.85);
  const higherDialogue = getOfflineSpeechProfile(1.0, "dialogue", 1.15);
  assert.equal(neutralNarration.pitch, 1.0);
  assert.equal(deeperNarration.pitch, 0.85);
  assert.ok(higherDialogue.pitch > 1.15);
});




