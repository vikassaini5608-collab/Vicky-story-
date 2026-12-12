import { useMemo } from "react";
import {
  Cloud,
  Languages,
  Minus,
  Moon,
  Plus,
  RotateCcw,
  Sun,
  WifiOff,
  X,
} from "lucide-react";
import {
  detectDocumentLanguage,
  getDefaultGeminiVoiceForLanguage,
  getDefaultPersonaForLanguage,
  isOfflineVoiceCompatible,
  selectCompatibleOfflineVoice,
} from "../lib/languageDetection.ts";
import {
  DEFAULT_VOICE_PITCH,
  GEMINI_MODEL_OPTIONS,
  GEMINI_VOICE_PROFILES,
  QUICK_PLAYBACK_SPEEDS,
  VOICE_PITCH_RANGE,
  type GeminiTtsModel,
  type GeminiVoiceName,
  type NarrationEngine,
  type PrimaryLanguage,
  type StoryDocument,
  type ThemeMode,
} from "../types/story.ts";

interface VoiceSettingsPanelProps {
  document: StoryDocument;
  deviceVoices: SpeechSynthesisVoice[];
  isOnline: boolean;
  theme: ThemeMode;
  onChangeEngine: (engine: NarrationEngine) => void;
  onChangeModel: (model: GeminiTtsModel) => void;
  onChangeVoice: (voice: GeminiVoiceName) => void;
  onChangePersona: (style: string) => void;
  onChangeOfflineVoice: (voiceUri: string) => void;
  onChangeSpeed: (speed: number) => void;
  onChangePitch: (pitch: number) => void;
  onApplyLanguageDefaults?: (language: PrimaryLanguage) => void;
  onToggleTheme: () => void;
  onCloseSheet?: () => void;
}

export function VoiceSettingsPanel({
  document: storyDoc,
  deviceVoices,
  isOnline,
  theme,
  onChangeEngine,
  onChangeModel,
  onChangeVoice,
  onChangePersona,
  onChangeOfflineVoice,
  onChangeSpeed,
  onChangePitch,
  onApplyLanguageDefaults,
  onToggleTheme,
  onCloseSheet,
}: VoiceSettingsPanelProps) {
  const isOnlineEngine = storyDoc.engineMode === "online-gemini";
  const currentPitch = storyDoc.voicePitch ?? DEFAULT_VOICE_PITCH;
  const pitchDescriptor =
    currentPitch <= 0.92
      ? "Deeper"
      : currentPitch >= 1.08
        ? "Higher"
        : "Natural";

  const detection = useMemo(
    () => detectDocumentLanguage(storyDoc.content),
    [storyDoc.content]
  );

  const defaultGeminiVoice = getDefaultGeminiVoiceForLanguage(
    detection.primaryLanguage
  );
  const defaultPersona = getDefaultPersonaForLanguage(detection.primaryLanguage);
  const isCustomPersona =
    storyDoc.personaStyle.trim() !== defaultPersona.trim();

  const bestCompatibleOfflineVoice = useMemo(
    () => selectCompatibleOfflineVoice(detection.primaryLanguage, deviceVoices),
    [detection.primaryLanguage, deviceVoices]
  );

  const offlineVoiceMatchesLanguage = useMemo(
    () =>
      isOfflineVoiceCompatible(
        storyDoc.offlineVoiceUri,
        detection.primaryLanguage,
        deviceVoices
      ),
    [storyDoc.offlineVoiceUri, detection.primaryLanguage, deviceVoices]
  );

  const isMatchedToLanguageDefaults =
    storyDoc.geminiVoice === defaultGeminiVoice &&
    !isCustomPersona &&
    offlineVoiceMatchesLanguage &&
    (storyDoc.offlineVoiceUri !== "" || bestCompatibleOfflineVoice === null);

  const hindiDeviceVoices = deviceVoices.filter((v) =>
    v.lang.toLowerCase().startsWith("hi")
  );
  const englishDeviceVoices = deviceVoices.filter((v) =>
    v.lang.toLowerCase().startsWith("en")
  );
  const otherDeviceVoices = deviceVoices.filter(
    (v) =>
      !v.lang.toLowerCase().startsWith("hi") &&
      !v.lang.toLowerCase().startsWith("en")
  );

  const languageDetailNote =
    detection.source === "browser-fallback"
      ? "Browser default"
      : detection.isRomanizedHindi
        ? "Romanized Hindi"
        : detection.isBilingual
          ? "Bilingual"
          : null;

  return (
    <div className="flex flex-col gap-6">
      {/* Header row */}
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Narration Studio
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Voice identity stays consistent across every segment
          </p>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={
              theme === "dark" ? "Switch to light mode" : "Switch to dark mode"
            }
            title={theme === "dark" ? "Light mode" : "Dark mode"}
            className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl text-slate-600 hover:text-slate-900 hover:bg-slate-100 dark:text-slate-300 dark:hover:text-white dark:hover:bg-slate-800 transition-colors"
          >
            {theme === "dark" ? (
              <Sun className="w-4 h-4" aria-hidden="true" />
            ) : (
              <Moon className="w-4 h-4" aria-hidden="true" />
            )}
          </button>

          {onCloseSheet && (
            <button
              type="button"
              onClick={onCloseSheet}
              aria-label="Close narration settings"
              className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl text-slate-600 hover:text-slate-900 hover:bg-slate-100 dark:text-slate-300 dark:hover:text-white dark:hover:bg-slate-800 transition-colors"
            >
              <X className="w-5 h-5" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {/* Detected Document Language & Compatible Voice Sync */}
      <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#0E1116] border border-slate-200/80 dark:border-slate-800">
        <div className="min-w-0 flex items-center gap-2">
          <Languages
            className="w-4 h-4 text-[#2B4C7E] dark:text-[#7DA6E8] shrink-0"
            aria-hidden="true"
          />
          <div className="min-w-0">
            <div className="text-xs font-medium text-slate-800 dark:text-slate-200 truncate">
              Detected: {detection.label}
              {languageDetailNote ? (
                <span className="font-normal text-slate-500 dark:text-slate-400">
                  {" "}
                  · {languageDetailNote}
                </span>
              ) : null}
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              {isMatchedToLanguageDefaults
                ? `Using compatible ${detection.label} defaults`
                : `Recommended: ${defaultGeminiVoice}${bestCompatibleOfflineVoice ? ` / ${bestCompatibleOfflineVoice.name}` : ""}`}
            </p>
          </div>
        </div>

        {onApplyLanguageDefaults && !isMatchedToLanguageDefaults && (
          <button
            type="button"
            onClick={() => onApplyLanguageDefaults(detection.primaryLanguage)}
            className="min-h-[36px] px-2.5 py-1.5 rounded-lg text-xs font-medium text-[#2B4C7E] dark:text-[#7DA6E8] hover:bg-[#2B4C7E]/[0.08] dark:hover:bg-[#7DA6E8]/[0.14] transition-colors shrink-0 whitespace-nowrap"
          >
            Match {detection.label}
          </button>
        )}
      </div>

      {/* Clear Distinction: Online AI vs Offline Device Narration */}
      <div className="flex flex-col gap-2">
        <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
          Narration Engine
        </span>
        <div
          role="group"
          aria-label="Narration engine mode"
          className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-slate-800/90"
        >
          <button
            type="button"
            onClick={() => onChangeEngine("online-gemini")}
            aria-pressed={isOnlineEngine}
            className={`min-h-[44px] px-3 py-2 rounded-lg text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
              isOnlineEngine
                ? "bg-white dark:bg-[#161B22] text-[#2B4C7E] dark:text-[#7DA6E8] shadow-xs"
                : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
            }`}
          >
            <Cloud className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Online AI</span>
          </button>
          <button
            type="button"
            onClick={() => onChangeEngine("offline-device")}
            aria-pressed={!isOnlineEngine}
            className={`min-h-[44px] px-3 py-2 rounded-lg text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
              !isOnlineEngine
                ? "bg-white dark:bg-[#161B22] text-[#2B4C7E] dark:text-[#7DA6E8] shadow-xs"
                : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
            }`}
          >
            <WifiOff className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Offline Device</span>
          </button>
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
          {isOnlineEngine
            ? isOnline
              ? "Expressive Gemini TTS processed sequentially through the secure server API, with completed segments cached locally."
              : "Network offline. Cached segments will still play, or switch to Offline Device narration."
            : "Uses your device's installed speech engine with shorter chunks. Works completely offline without using API quota."}
        </p>
      </div>

      {/* Mode-Specific Voice Controls */}
      {isOnlineEngine ? (
        <>
          {/* Gemini TTS Model Selector */}
          <div className="flex flex-col gap-2">
            <label
              htmlFor="gemini-model-select"
              className="text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Gemini TTS Model
            </label>
            <select
              id="gemini-model-select"
              value={storyDoc.geminiModel}
              onChange={(e) => onChangeModel(e.target.value as GeminiTtsModel)}
              className="w-full min-h-[44px] px-3 py-2 rounded-xl text-sm bg-slate-50 dark:bg-[#0E1116] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[#2B4C7E] dark:focus:border-[#7DA6E8]"
            >
              {GEMINI_MODEL_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.name}
                </option>
              ))}
            </select>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {
                GEMINI_MODEL_OPTIONS.find((m) => m.id === storyDoc.geminiModel)
                  ?.description
              }
            </p>
          </div>

          {/* Consistent Voice Identity Picker */}
          <div className="flex flex-col gap-2">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
              Storyteller Voice
            </span>
            <div className="flex flex-col gap-1.5">
              {GEMINI_VOICE_PROFILES.map((voice) => {
                const selected = storyDoc.geminiVoice === voice.name;
                const isLanguageDefault = voice.name === defaultGeminiVoice;
                return (
                  <button
                    key={voice.name}
                    type="button"
                    onClick={() => onChangeVoice(voice.name)}
                    aria-pressed={selected}
                    className={`w-full text-left px-3.5 py-2.5 rounded-xl border transition-colors ${
                      selected
                        ? "bg-[#2B4C7E]/[0.08] dark:bg-[#7DA6E8]/[0.14] border-[#2B4C7E]/40 dark:border-[#7DA6E8]/45"
                        : "bg-transparent border-slate-200/70 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`text-sm font-medium ${
                          selected
                            ? "text-[#2B4C7E] dark:text-[#7DA6E8]"
                            : "text-slate-900 dark:text-slate-100"
                        }`}
                      >
                        {voice.label}
                      </span>
                      {selected ? (
                        <span className="text-xs font-medium text-[#2B4C7E] dark:text-[#7DA6E8]">
                          {isLanguageDefault
                            ? `Selected · ${detection.label} default`
                            : "Selected"}
                        </span>
                      ) : isLanguageDefault ? (
                        <span className="text-xs text-slate-500 dark:text-slate-400">
                          {detection.label} default
                        </span>
                      ) : null}
                    </div>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 leading-snug">
                      {voice.tone}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Narration Persona Direction */}
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="persona-style-input"
                className="text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Narration Persona
              </label>
              {isCustomPersona && (
                <button
                  type="button"
                  onClick={() => onChangePersona(defaultPersona)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#2B4C7E] dark:text-[#7DA6E8] hover:underline"
                >
                  <RotateCcw className="w-3 h-3" aria-hidden="true" />
                  <span>Reset {detection.label} default</span>
                </button>
              )}
            </div>
            <textarea
              id="persona-style-input"
              rows={4}
              value={storyDoc.personaStyle}
              onChange={(e) => onChangePersona(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl text-xs leading-relaxed bg-slate-50 dark:bg-[#0E1116] border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200 focus:outline-none focus:border-[#2B4C7E] dark:focus:border-[#7DA6E8]"
            />
          </div>
        </>
      ) : (
        /* Offline Device SpeechSynthesis Voice Picker */
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="offline-voice-select"
              className="text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Installed Device Voice
            </label>
            {!offlineVoiceMatchesLanguage && (
              <button
                type="button"
                onClick={() =>
                  onChangeOfflineVoice(bestCompatibleOfflineVoice?.voiceURI ?? "")
                }
                className="text-xs font-medium text-[#2B4C7E] dark:text-[#7DA6E8] hover:underline"
              >
                Switch to {detection.label}
              </button>
            )}
          </div>
          <select
            id="offline-voice-select"
            value={storyDoc.offlineVoiceUri}
            onChange={(e) => onChangeOfflineVoice(e.target.value)}
            className="w-full min-h-[44px] px-3 py-2 rounded-xl text-sm bg-slate-50 dark:bg-[#0E1116] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[#2B4C7E] dark:focus:border-[#7DA6E8]"
          >
            <option value="">Auto-detect (Hindi / English)</option>
            {hindiDeviceVoices.length > 0 && (
              <optgroup label="Hindi">
                {hindiDeviceVoices.map((v, idx) => (
                  <option key={`hi-${v.voiceURI}-${v.lang}-${idx}`} value={v.voiceURI}>
                    {v.name} ({v.lang})
                  </option>
                ))}
              </optgroup>
            )}
            {englishDeviceVoices.length > 0 && (
              <optgroup label="English">
                {englishDeviceVoices.map((v, idx) => (
                  <option key={`en-${v.voiceURI}-${v.lang}-${idx}`} value={v.voiceURI}>
                    {v.name} ({v.lang})
                  </option>
                ))}
              </optgroup>
            )}
            {otherDeviceVoices.length > 0 && (
              <optgroup label="Other Languages">
                {otherDeviceVoices.map((v, idx) => (
                  <option key={`other-${v.voiceURI}-${v.lang}-${idx}`} value={v.voiceURI}>
                    {v.name} ({v.lang})
                  </option>
                ))}
              </optgroup>
            )}
          </select>
          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            {!offlineVoiceMatchesLanguage
              ? `The selected voice does not match detected ${detection.label} text.`
              : deviceVoices.length === 0
                ? "Device voices will load from your system speech engine."
                : detection.primaryLanguage === "hi" && hindiDeviceVoices.length === 0
                  ? "No local Hindi system voice detected on this device; install a Hindi TTS pack in system settings or use Online AI Narration."
                  : `${hindiDeviceVoices.length} Hindi and ${englishDeviceVoices.length} English device voices available offline.`}
          </p>
        </div>
      )}

      {/* Playback Speed Control */}
      <div className="flex flex-col gap-3 pt-3 border-t border-slate-100 dark:border-slate-800/80">
        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor="playback-speed-slider"
            className="text-xs font-medium text-slate-700 dark:text-slate-300"
          >
            Playback Speed
          </label>
          <div className="flex items-center gap-2">
            {Math.abs(storyDoc.playbackSpeed - 1.0) >= 0.01 && (
              <button
                type="button"
                onClick={() => onChangeSpeed(1.0)}
                className="text-xs font-medium text-slate-500 hover:text-[#2B4C7E] dark:text-slate-400 dark:hover:text-[#7DA6E8] transition-colors"
              >
                Reset
              </button>
            )}
            <span className="text-xs font-mono-num font-semibold text-[#2B4C7E] dark:text-[#7DA6E8]">
              {Number.isInteger(storyDoc.playbackSpeed)
                ? storyDoc.playbackSpeed.toFixed(1)
                : Number(storyDoc.playbackSpeed.toFixed(2))}
              x
            </span>
          </div>
        </div>

        {/* Quick-select buttons for common listening speeds */}
        <div
          role="group"
          aria-label="Quick-select playback speeds"
          className="grid grid-cols-5 gap-1.5"
        >
          {QUICK_PLAYBACK_SPEEDS.map((speed) => {
            const active = Math.abs(storyDoc.playbackSpeed - speed) < 0.01;
            const label = Number.isInteger(speed)
              ? `${speed.toFixed(1)}x`
              : `${speed}x`;
            return (
              <button
                key={speed}
                type="button"
                onClick={() => onChangeSpeed(speed)}
                aria-pressed={active}
                className={`min-h-[44px] rounded-xl text-xs font-mono-num font-medium transition-colors whitespace-nowrap ${
                  active
                    ? "bg-[#2B4C7E] text-white dark:bg-[#7DA6E8] dark:text-[#0E1116] shadow-xs"
                    : "bg-slate-100 text-slate-700 hover:bg-slate-200/80 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>

        {/* Fine-tuning speed slider (0.5x – 2.0x) with step nudges */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() =>
              onChangeSpeed(
                Math.max(0.5, Number((storyDoc.playbackSpeed - 0.05).toFixed(2)))
              )
            }
            disabled={storyDoc.playbackSpeed <= 0.5}
            aria-label="Decrease playback speed by 0.05x"
            className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg bg-slate-100 text-slate-600 hover:bg-slate-200/80 disabled:opacity-40 disabled:pointer-events-none dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700 transition-colors shrink-0"
          >
            <Minus className="w-3.5 h-3.5" aria-hidden="true" />
          </button>

          <input
            id="playback-speed-slider"
            type="range"
            min={0.5}
            max={2.0}
            step={0.05}
            value={Math.min(2.0, Math.max(0.5, storyDoc.playbackSpeed))}
            onChange={(e) => onChangeSpeed(Number(e.target.value))}
            aria-label="Fine-tune playback speed"
            className="w-full h-1.5 rounded-full accent-[#2B4C7E] dark:accent-[#7DA6E8] cursor-pointer"
          />

          <button
            type="button"
            onClick={() =>
              onChangeSpeed(
                Math.min(2.0, Number((storyDoc.playbackSpeed + 0.05).toFixed(2)))
              )
            }
            disabled={storyDoc.playbackSpeed >= 2.0}
            aria-label="Increase playback speed by 0.05x"
            className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg bg-slate-100 text-slate-600 hover:bg-slate-200/80 disabled:opacity-40 disabled:pointer-events-none dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700 transition-colors shrink-0"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Voice Pitch Control */}
      <div className="flex flex-col gap-2.5 pt-3 border-t border-slate-100 dark:border-slate-800/80">
        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor="voice-pitch-slider"
            className="text-xs font-medium text-slate-700 dark:text-slate-300"
          >
            Pitch
          </label>
          <div className="flex items-center gap-2">
            {Math.abs(currentPitch - DEFAULT_VOICE_PITCH) >= 0.01 && (
              <button
                type="button"
                onClick={() => onChangePitch(DEFAULT_VOICE_PITCH)}
                className="text-xs font-medium text-slate-500 hover:text-[#2B4C7E] dark:text-slate-400 dark:hover:text-[#7DA6E8] transition-colors"
              >
                Reset
              </button>
            )}
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              {pitchDescriptor}
            </span>
            <span className="text-xs font-mono-num font-semibold text-[#2B4C7E] dark:text-[#7DA6E8]">
              {currentPitch.toFixed(2)}x
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() =>
              onChangePitch(
                Math.max(
                  VOICE_PITCH_RANGE.min,
                  Number((currentPitch - VOICE_PITCH_RANGE.step).toFixed(2))
                )
              )
            }
            disabled={currentPitch <= VOICE_PITCH_RANGE.min}
            aria-label="Decrease voice pitch by 0.05"
            className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg bg-slate-100 text-slate-600 hover:bg-slate-200/80 disabled:opacity-40 disabled:pointer-events-none dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700 transition-colors shrink-0"
          >
            <Minus className="w-3.5 h-3.5" aria-hidden="true" />
          </button>

          <input
            id="voice-pitch-slider"
            type="range"
            min={VOICE_PITCH_RANGE.min}
            max={VOICE_PITCH_RANGE.max}
            step={VOICE_PITCH_RANGE.step}
            value={Math.min(
              VOICE_PITCH_RANGE.max,
              Math.max(VOICE_PITCH_RANGE.min, currentPitch)
            )}
            onChange={(e) => onChangePitch(Number(e.target.value))}
            aria-label="Adjust narration voice pitch"
            className="w-full h-1.5 rounded-full accent-[#2B4C7E] dark:accent-[#7DA6E8] cursor-pointer"
          />

          <button
            type="button"
            onClick={() =>
              onChangePitch(
                Math.min(
                  VOICE_PITCH_RANGE.max,
                  Number((currentPitch + VOICE_PITCH_RANGE.step).toFixed(2))
                )
              )
            }
            disabled={currentPitch >= VOICE_PITCH_RANGE.max}
            aria-label="Increase voice pitch by 0.05"
            className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg bg-slate-100 text-slate-600 hover:bg-slate-200/80 disabled:opacity-40 disabled:pointer-events-none dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700 transition-colors shrink-0"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>

        <div className="flex items-center justify-between px-1 text-[11px] text-slate-400 dark:text-slate-500">
          <span>Deeper</span>
          <span>Natural</span>
          <span>Higher</span>
        </div>
      </div>
    </div>
  );
}
