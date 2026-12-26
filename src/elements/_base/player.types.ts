/**
 * - `embedDisabled`: the owner doesn't allow it outside the provider's site.
 * - `unavailable`: removed, private or not found.
 * - `unplayable`: found, but the player or browser can't play it.
 * - `unsupported`: no player understands the URL.
 * - `network`: the provider's player couldn't load, often because something blocked it.
 */
export type TPlayerErrorReason =
  | "embedDisabled"
  | "unavailable"
  | "unplayable"
  | "unsupported"
  | "network"
  | "unknown";

/** `code` is the provider's own number, or 0 when it has none. */
export type TPlayerError = MediaError & { reason: TPlayerErrorReason };

/** The value each player event carries; `void` for events that carry nothing. */
export type TDispatchedEventPayloads = {
  onReady: void;
  onPlay: void;
  onPlaying: void;
  onPause: void;
  onBuffering: void;
  onEnded: void;
  onCued: void;
  onProgress: number;
  onError: TPlayerError;
  onDurationChange: number;
  onMuteChange: boolean;
  onVolumeChange: number;
  onPlaybackRateChange: number;
  onPlaybackQualityChange: string;
  onVisibleFrame: void;
};

export interface IDispatchedEventCallbacks {
  /** Fires once per video, when it takes commands. */
  onReady?: () => void;
  /** Fires when playback starts or resumes after a pause. */
  onPlay?: () => void;
  /** Fires after `onPlay`, and when playback resumes after buffering. */
  onPlaying?: () => void;
  /** Fires on a pause, whoever asked for it. The end of the video only fires `onEnded`. */
  onPause?: () => void;
  onBuffering?: () => void;
  onEnded?: () => void;
  onError?: (error: TPlayerError) => void;
  /** Playback position in seconds. */
  onProgress?: (progress: number) => void;
  onDurationChange?: (duration: number) => void;
  onMuteChange?: (muted: boolean) => void;
  /** 0-100. */
  onVolumeChange?: (volume: number) => void;
  onPlaybackRateChange?: (playbackRate: number) => void;
  onPlaybackQualityChange?: (playbackQuality: string) => void;
  onCued?: () => void;
  /** Fires once per load, when the player is showing frames. */
  onVisibleFrame?: () => void;
}

/**
 * Typed as HTMLVideoElement so apps can use the ref like a native video element
 * (play, pause, currentTime, etc.) whichever provider is behind it. The README lists the gaps.
 */
export type EmbedPlayerRef = HTMLVideoElement | null;
