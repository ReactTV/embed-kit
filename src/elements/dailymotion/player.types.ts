/** Event names from `window.dailymotion.events`, limited to the ones the player listens to. */
export interface DailymotionEvents {
  PLAYER_ERROR: string;
  PLAYER_PLAYBACKPERMISSION: string;
  PLAYER_VOLUMECHANGE: string;
  VIDEO_BUFFERING: string;
  VIDEO_DURATIONCHANGE: string;
  VIDEO_END: string;
  VIDEO_PAUSE: string;
  VIDEO_PLAYING: string;
  VIDEO_SEEKEND: string;
  VIDEO_TIMECHANGE: string;
  /** Not present in all SDK versions. */
  VIDEO_ERROR?: string;
}

/** @see https://developers.dailymotion.com/reference/web-sdk-player-events */
export interface DailymotionPlayerState {
  playerIsMuted?: boolean;
  playerIsPlaybackAllowed?: boolean;
  /** 0-1. */
  playerVolume?: number;
  videoDuration?: number;
  videoTime?: number;
}

export interface DailymotionPlayer {
  play: () => void;
  pause: () => void;
  seek: (seconds: number) => void | Promise<void>;
  setMute: (muted: boolean) => void;
  /** 0-1. */
  setVolume?: (volume: number) => void;
  on(event: string, callback: (state?: DailymotionPlayerState) => void): void;
  destroy: () => void;
}

declare global {
  interface Window {
    dailymotion?: {
      createPlayer: (
        containerId: string,
        options: { video: string; params?: Record<string, unknown> }
      ) => Promise<DailymotionPlayer>;
      events: DailymotionEvents;
    };
  }
}
