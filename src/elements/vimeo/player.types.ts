/** @see https://developer.vimeo.com/player/sdk/reference */
export interface IVimeoError {
  name?: string;
  message?: string;
  /** The command that failed, when one did. */
  method?: string;
}

interface IVimeoPlayerEvents {
  playing: unknown;
  pause: unknown;
  bufferstart: unknown;
  ended: unknown;
  error: IVimeoError;
  playbackratechange: { playbackRate: number };
  timeupdate: { seconds: number; duration: number };
  /** `volume` is 0-1. */
  volumechange: { volume: number; muted: boolean };
}

export interface IVimeoPlayer {
  ready: () => Promise<void>;
  play: () => Promise<void>;
  pause: () => Promise<void>;
  getPaused: () => Promise<boolean>;
  setCurrentTime: (seconds: number) => Promise<number>;
  setMuted: (muted: boolean) => Promise<boolean>;
  /** 0-1. */
  setVolume: (volume: number) => Promise<number>;
  on: <TName extends keyof IVimeoPlayerEvents>(
    name: TName,
    callback: (data: IVimeoPlayerEvents[TName]) => void
  ) => void;
  destroy: () => Promise<void>;
}
