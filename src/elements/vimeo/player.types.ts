/** @see https://developer.vimeo.com/player/sdk/reference */
interface IVimeoPlayerEvents {
  play: unknown;
  playing: unknown;
  pause: unknown;
  bufferstart: unknown;
  ended: unknown;
  error: { message?: string };
  timeupdate: { seconds: number; duration: number };
  /** `volume` is 0-1. */
  volumechange: { volume: number; muted: boolean };
}

export interface IVimeoPlayer {
  play: () => Promise<void>;
  pause: () => Promise<void>;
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
