export const YT_PLAYER_STATE = {
  UNSTARTED: -1,
  ENDED: 0,
  PLAYING: 1,
  PAUSED: 2,
  BUFFERING: 3,
  CUED: 5,
} as const;

declare global {
  interface Window {
    YT?: {
      Player: new (el: string | HTMLElement, opts: YTOptions) => YTPlayer;
      PlayerState: typeof YT_PLAYER_STATE;
    };
    onYouTubeIframeAPIReady?: () => void;
  }
}

export interface YTOptions {
  videoId: string;
  playerVars?: Record<string, number | string | undefined>;
  events?: {
    onReady?: (event: { target: YTPlayer }) => void;
    onStateChange?: (event: { data: number }) => void;
    onAutoplayBlocked?: (event: { target: YTPlayer }) => void;
    onError?: (event: { data: number }) => void;
    onPlaybackQualityChange?: (event: { data: string }) => void;
    onPlaybackRateChange?: (event: { data: number }) => void;
  };
}

interface YTPlayerEvents {
  onVolumeChange: { data: { volume: number; muted: boolean } };
  /** `data` is the position in seconds. */
  onVideoProgress: { data: number };
}

export interface YTPlayer {
  addEventListener: <TName extends keyof YTPlayerEvents>(
    name: TName,
    callback: (event: YTPlayerEvents[TName]) => void
  ) => void;
  playVideo: () => void;
  pauseVideo: () => void;
  loadVideoById: (videoId: string, startSeconds?: number) => void;
  cueVideoById: (videoId: string, startSeconds?: number) => void;
  getPlayerState: () => number;
  getCurrentTime: () => number;
  getDuration: () => number;
  getVideoLoadedFraction: () => number;
  unloadModule: (module: "captions" | "cc") => void;
  seekTo: (seconds: number, allowSeekAhead: boolean) => void;
  mute: () => void;
  unMute: () => void;
  setVolume: (volume: number) => void;
  destroy: () => void;
}
