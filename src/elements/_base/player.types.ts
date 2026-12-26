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
  onError: MediaError;
  onDurationChange: number;
  onMuteChange: boolean;
  onVolumeChange: number;
  onPlaybackRateChange: number;
  onPlaybackQualityChange: string;
  onVisibleFrame: void;
};

export interface IDispatchedEventCallbacks {
  onReady?: () => void;
  onPlay?: () => void;
  /** Fires when playback actually resumes after pause or buffering (HTML `playing` event). */
  onPlaying?: () => void;
  onPause?: () => void;
  onBuffering?: () => void;
  onEnded?: () => void;
  onError?: (error: MediaError) => void;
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
 * (play, pause, currentTime, etc.) whichever provider is behind it.
 */
export type EmbedPlayerRef = HTMLVideoElement | null;
