import { createIframe } from "./createIframe.js";
import type { TDispatchedEventPayloads } from "./player.types.js";

export type TProviderConfig = Record<string, number | string | undefined>;

type TEventDetail<TName extends keyof TDispatchedEventPayloads> =
  TDispatchedEventPayloads[TName] extends void ? [] : [TDispatchedEventPayloads[TName]];

/**
 * Mimics HTMLVideoElement over a provider's embed. A provider implements `open` and `unload`,
 * sends commands to its player, and reports the player's state through the `update*` methods.
 *
 * Attributes set together cause one load, run in a microtask once they have all been applied.
 */
export class EmbedVideoElement extends HTMLElement {
  static observedAttributes = [
    "src",
    "start",
    "controls",
    "youtube",
    "vimeo",
    "captions",
    "muted",
    "playing",
    "volume",
  ];

  /** Read when the player is created, so time spent loading isn't lost. Falls back to `start`. */
  getStartSeconds: (() => number | undefined) | undefined;

  protected readonly embedContainer: HTMLDivElement;

  protected iframe: HTMLIFrameElement | null = null;

  /** Changes whenever the player is torn down, so late callbacks can tell they are stale. */
  protected loadId = 0;

  protected state = {
    currentTime: 0,
    duration: 0,
    isPaused: true,
    hasShownFrame: false,
    muted: false,
    volume: 100,
    error: null as MediaError | null,
  };

  private isLoadScheduled = false;

  private removeMessageListener: (() => void) | undefined;

  constructor() {
    super();
    this.embedContainer = document.createElement("div");
    this.embedContainer.style.cssText = "width:100%;height:100%;display:block;position:relative;";
    this.attachShadow({ mode: "open" }).appendChild(this.embedContainer);
  }

  /** Creates the player for `src`. */
  protected open(_src: string): void {}

  /** Moves the existing player to `src`; returns false when it needs a new one. */
  protected swap(_src: string): boolean {
    return false;
  }

  /** Removes the player. */
  protected unload(): void {
    this.loadId += 1;
    this.removeMessageListener?.();
    this.removeMessageListener = undefined;
    this.iframe?.remove();
    this.iframe = null;
  }

  protected sendMuted(_muted: boolean): void {}

  /** `volume` is 0-100. */
  protected sendVolume(_volume: number): void {}

  protected onCaptionsChange(): void {}

  /** Whether a new player ignores `playing="false"` in favor of `autoplay`. */
  protected shouldKeepAutoplay(): boolean {
    return false;
  }

  play(): Promise<void> {
    return Promise.resolve();
  }

  pause(): Promise<void> {
    return Promise.resolve();
  }

  seek(seconds: number): void {
    this.state.currentTime = seconds;
  }

  load(): void {
    const src = this.getAttribute("src") ?? "";
    Object.assign(this.state, { currentTime: 0, duration: 0, hasShownFrame: false, error: null });
    if (this.swap(src)) return;

    this.unload();
    this.open(src);
  }

  destroy(): void {
    this.unload();
  }

  connectedCallback(): void {
    this.scheduleLoad();
  }

  disconnectedCallback(): void {
    this.unload();
  }

  attributeChangedCallback(name: string, oldValue: string | null, newValue: string | null): void {
    if (oldValue === newValue) return;

    if (name === "muted") {
      this.muted = newValue === "true";
    } else if (name === "playing") {
      this.playing = newValue === "true";
    } else if (name === "volume") {
      if (newValue !== null) this.volume = parseFloat(newValue);
    } else if (name === "captions") {
      this.onCaptionsChange();
    } else {
      this.scheduleLoad();
    }
  }

  protected scheduleLoad(): void {
    if (this.isLoadScheduled || !this.isConnected) return;

    this.isLoadScheduled = true;
    queueMicrotask(() => {
      this.isLoadScheduled = false;
      if (this.isConnected) this.load();
    });
  }

  protected isOn(attribute: string): boolean {
    const value = this.getAttribute(attribute);
    return value === "true" || value === "";
  }

  protected getProviderConfig(attribute: "youtube" | "vimeo"): TProviderConfig {
    const config = this.getAttribute(attribute);
    return config ? JSON.parse(config) : {};
  }

  protected resolveStartSeconds(): number | undefined {
    const start = this.getStartSeconds?.() ?? Number(this.getAttribute("start"));
    return Number.isFinite(start) && start > 0 ? start : undefined;
  }

  protected openIframe(
    src: string,
    messages?: { origin: string; onMessage: (data: unknown) => void }
  ): HTMLIFrameElement {
    const iframe = createIframe(src);
    if (messages) {
      const handleMessage = ({ source, origin, data }: MessageEvent) => {
        if (source === iframe.contentWindow && origin === messages.origin) messages.onMessage(data);
      };
      window.addEventListener("message", handleMessage);
      this.removeMessageListener = () => window.removeEventListener("message", handleMessage);
    }

    this.iframe = iframe;
    this.embedContainer.appendChild(iframe);
    return iframe;
  }

  /** Sends the player the values set before it existed, then announces it. */
  protected handlePlayerReady(): void {
    if (this.hasAttribute("volume")) this.sendVolume(this.state.volume);
    if (this.hasAttribute("muted")) this.sendMuted(this.isOn("muted"));
    if (this.hasAttribute("playing") && !this.shouldKeepAutoplay()) {
      this.playing = this.isOn("playing");
    }
    this.emit("onReady");
  }

  protected emit<TName extends keyof TDispatchedEventPayloads>(
    name: TName,
    ...[detail]: TEventDetail<TName>
  ): void {
    this.dispatchEvent(new CustomEvent(name, { detail }));
  }

  protected emitVisibleFrameOnce(): void {
    if (this.state.hasShownFrame) return;
    this.state.hasShownFrame = true;
    this.emit("onVisibleFrame");
  }

  protected updateTime(seconds: number): void {
    this.state.currentTime = seconds;
    this.emit("onProgress", seconds);
  }

  protected updateDuration(duration: number | undefined): void {
    if (duration === undefined || duration === this.state.duration) return;
    this.state.duration = duration;
    this.emit("onDurationChange", duration);
  }

  protected updateMuted(muted: boolean | undefined): void {
    if (muted === undefined || muted === this.state.muted) return;
    this.state.muted = muted;
    this.emit("onMuteChange", muted);
  }

  /** `volume` is 0-100. */
  protected updateVolume(volume: number | undefined): void {
    if (volume === undefined || Number.isNaN(volume) || volume === this.state.volume) return;
    this.state.volume = volume;
    this.emit("onVolumeChange", volume);
  }

  protected reportError(message: string, code = 0): void {
    this.state.error = { code, message } as MediaError;
    this.emit("onError", this.state.error);
  }

  mute(): void {
    this.muted = true;
  }

  unmute(): void {
    this.muted = false;
  }

  get playing(): boolean {
    return !this.paused;
  }

  set playing(isPlaying: boolean) {
    void (isPlaying ? this.play() : this.pause());
  }

  get paused(): boolean {
    return this.state.isPaused;
  }

  get currentTime(): number {
    return this.state.currentTime;
  }

  set currentTime(seconds: number) {
    this.seek(seconds);
  }

  get duration(): number {
    return this.state.duration;
  }

  get muted(): boolean {
    return this.state.muted;
  }

  set muted(muted: boolean) {
    this.updateMuted(muted);
    this.sendMuted(muted);
  }

  /** 0-100. */
  get volume(): number {
    return this.state.volume;
  }

  set volume(volume: number) {
    this.updateVolume(Math.max(0, Math.min(100, volume)));
    this.sendVolume(this.state.volume);
  }

  get error(): MediaError | null {
    return this.state.error;
  }
}
