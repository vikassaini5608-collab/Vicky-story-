export interface MediaSessionHandlers {
  onPlay: () => void;
  onPause: () => void;
  onPrev: () => void;
  onNext: () => void;
  onStop: () => void;
}

const ARTWORK_SVG_DATA_URI =
  "data:image/svg+xml;charset=utf-8," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
      <rect width="512" height="512" rx="96" fill="#1E3557"/>
      <rect x="76" y="76" width="360" height="360" rx="56" fill="none" stroke="#7DA6E8" stroke-opacity="0.35" stroke-width="6"/>
      <path d="M168 320V192m44 160V160m44 192V128m44 192V176m44 144V208" stroke="#ECEFF4" stroke-width="18" stroke-linecap="round"/>
    </svg>`
  );

export function updateMediaSessionMetadata(params: {
  title: string;
  narratorLabel: string;
  segmentLabel: string;
  playbackState: "playing" | "paused" | "none";
}): void {
  if (typeof navigator === "undefined" || !("mediaSession" in navigator)) {
    return;
  }

  try {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: params.title || "AI Storyteller",
      artist: params.narratorLabel,
      album: params.segmentLabel,
      artwork: [
        {
          src: ARTWORK_SVG_DATA_URI,
          sizes: "512x512",
          type: "image/svg+xml",
        },
      ],
    });
    navigator.mediaSession.playbackState = params.playbackState;
  } catch {
    // Ignore browsers with partial MediaMetadata support
  }
}

export function bindMediaSessionHandlers(
  handlers: MediaSessionHandlers
): () => void {
  if (typeof navigator === "undefined" || !("mediaSession" in navigator)) {
    return () => {};
  }

  const pairs: Array<[MediaSessionAction, MediaSessionActionHandler]> = [
    ["play", () => handlers.onPlay()],
    ["pause", () => handlers.onPause()],
    ["previoustrack", () => handlers.onPrev()],
    ["nexttrack", () => handlers.onNext()],
    ["stop", () => handlers.onStop()],
  ];

  for (const [action, handler] of pairs) {
    try {
      navigator.mediaSession.setActionHandler(action, handler);
    } catch {
      // Action not supported on this platform
    }
  }

  return () => {
    for (const [action] of pairs) {
      try {
        navigator.mediaSession.setActionHandler(action, null);
      } catch {
        // Ignore cleanup errors
      }
    }
  };
}
