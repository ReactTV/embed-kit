import { createDeferred, type IDeferred } from "./createDeferred.js";
import { createIframe } from "./createIframe.js";
import { createPlayerError, isPlayerError } from "./createPlayerError.js";
import type { TDispatchedEventPayloads, TPlayerError } from "./player.types.js";

export type TProviderConfig = Record<string, number | string | undefined>;

export type TPlaybackStatus = "playing" | "paused" | "buffering" | "ended";

type TEventDetail<TName extends keyof TDispatchedEventPayloads> =
  TDispatchedEventPayloads[TName] extends void ? [] : [TDispatchedEventPayloads[TName]];

/** The event a `<video>` fires at the same moment. */
const NATIVE_EVENTS: Partial<Record<keyof TDispatchedEventPayloads, string>> = {
  onReady: "canplay",
  onPlay: "play",
  onPlaying: "playing",
  onPause: "pause",
  onBuffering: "waiting",
  onEnded: "ended",
  onError: "error",
  onProgress: "timeupdate",
  onDurationChange: "durationchange",
  onMuteChange: "volumechange",
  onVolumeChange: "volumechange",
  onPlaybackRateChange: "ratechange",
  onVisibleFrame: "loadeddata",
};

/** The values of `HTMLMediaElement.readyState` the players use. */
const READY_STATE = { NOTHING: 0, METADATA: 1, CURRENT_DATA: 2, ENOUGH_DATA: 4 } as const;

/** How often `play()` repeats a command the player hasn't acted on, however often it's called. */
const PLAY_RETRY_MS = 500;

/** Some players report their time this rarely, so the last one can be this far from the end. */
const END_TOLERANCE_SECONDS = 1.2;

/**
 * Mimics HTMLVideoElement over a provider's embed. A provider implements `open`, `unload` and the
 * `send*` commands, and reports what its player does through `handlePlayerReady`, `reportPlayback`
 * and the `update*` methods. What was asked for is kept apart from what the player reports:
 * commands made too early wait for the player, and events only fire for real changes.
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

  /** What the player last reported. */
  protected state = {
    status: null as TPlaybackStatus | null,
    isPaused: true,
    currentTime: 0,
    duration: 0,
    hasShownFrame: false,
    muted: false,
    /** 0-100. */
    volume: 100,
    error: null as TPlayerError | null,
  };

  /** Whether the video should be playing; undefined until a load decides. */
  protected shouldPlay: boolean | undefined;

  /** Sent to every new player. Volume is 0-100. */
  protected requested: { muted?: boolean; volume?: number } = {};

  /** The player exists and takes commands. It outlasts a video when the provider can swap. */
  private isPlayerReady = false;

  /** The player has moved on to the current video. */
  private isVideoReady = false;

  private isLoadScheduled = false;

  private hasLoaded = false;

  private pendingSeconds: number | undefined;

  private shouldPauseWhenReady = false;

  private playAttempt: (IDeferred & { sentAt: number }) | undefined;

  private removeMessageListener: (() => void) | undefined;

  constructor() {
    super();
    this.embedContainer = document.createElement("div");
    this.embedContainer.style.cssText = "width:100%;height:100%;display:block;position:relative;";
    this.attachShadow({ mode: "open" }).appendChild(this.embedContainer);
  }

  /** Creates the player for `src`. Throwing or rejecting reports the error. */
  protected open(_src: string): void | Promise<void> {}

  /** Moves the existing player to `src`; returns false when it needs a new one. */
  protected swap(_src: string): boolean {
    return false;
  }

  /** Removes the player. */
  protected unload(): void {
    this.loadId += 1;
    this.isPlayerReady = false;
    this.isVideoReady = false;
    this.removeMessageListener?.();
    this.removeMessageListener = undefined;
    this.iframe?.remove();
    this.iframe = null;
  }

  // A command that returns a promise has its rejection handled.
  protected sendPlay(): unknown {
    return undefined;
  }

  protected sendPause(): unknown {
    return undefined;
  }

  protected sendSeek(_seconds: number): unknown {
    return undefined;
  }

  protected sendMuted(_muted: boolean): unknown {
    return undefined;
  }

  /** `volume` is 0-100. */
  protected sendVolume(_volume: number): unknown {
    return undefined;
  }

  protected onCaptionsChange(): void {}

  /** The exact position, for players that can be asked. Others use the last one reported. */
  protected readCurrentTime(): number | undefined {
    return undefined;
  }

  /** Resolves when the video plays; rejects when it is blocked, fails or is paused first. */
  play(): Promise<void> {
    const { error } = this.state;
    if (this.isVideoReady && !this.state.isPaused) return Promise.resolve();
    if (error && error.reason !== "unknown") {
      return this.createFailedPlay(new DOMException(error.message, "NotSupportedError"));
    }

    this.shouldPlay = true;
    this.shouldPauseWhenReady = false;
    const attempt = this.playAttempt ?? { ...createDeferred(), sentAt: -Infinity };
    this.playAttempt = attempt;

    const now = performance.now();
    if (this.isVideoReady && now - attempt.sentAt >= PLAY_RETRY_MS) {
      attempt.sentAt = now;
      Promise.resolve(this.sendPlay()).catch((reason) => {
        if (this.playAttempt === attempt) this.failPlay(reason);
      });
    }
    return attempt.promise;
  }

  pause(): void {
    const isAlreadyPaused = this.state.isPaused && this.shouldPlay === false;
    this.shouldPlay = false;
    this.failPlay(new DOMException("Paused before it could play", "AbortError"));
    if (isAlreadyPaused || this.isLoadScheduled) return;

    if (this.isVideoReady) this.send(this.sendPause());
    else this.shouldPauseWhenReady = true;
  }

  load(): void {
    this.beginLoad();
    void this.loadSource();
  }

  destroy(): void {
    this.unload();
  }

  connectedCallback(): void {
    this.scheduleLoad();
  }

  disconnectedCallback(): void {
    this.failPlay(new DOMException("Removed from the page", "AbortError"));
    this.unload();
  }

  attributeChangedCallback(name: string, oldValue: string | null, newValue: string | null): void {
    if (oldValue === newValue) return;

    if (name === "muted") {
      this.muted = this.isOn("muted");
    } else if (name === "playing") {
      // A scheduled load reads it.
      if (!this.isLoadScheduled) this.playing = this.isOn("playing");
    } else if (name === "volume") {
      if (newValue !== null) this.requestVolume(parseFloat(newValue));
    } else if (name === "captions") {
      this.onCaptionsChange();
    } else {
      this.scheduleLoad();
    }
  }

  protected scheduleLoad(): void {
    if (this.isLoadScheduled || !this.isConnected) return;

    this.beginLoad();
    this.isLoadScheduled = true;
    queueMicrotask(() => {
      this.isLoadScheduled = false;
      if (this.isConnected) void this.loadSource();
    });
  }

  /** Commands made from here on are for the new video. */
  private beginLoad(): void {
    this.failPlay(new DOMException("Interrupted by a new load", "AbortError"));
    this.isVideoReady = false;
    this.shouldPlay = undefined;
    this.shouldPauseWhenReady = false;
    this.pendingSeconds = undefined;
    Object.assign(this.state, {
      status: null,
      isPaused: true,
      currentTime: 0,
      duration: 0,
      hasShownFrame: false,
      error: null,
    });
  }

  private async loadSource(): Promise<void> {
    const src = this.src.trim();
    this.shouldPlay ??= this.shouldPlayOnLoad();
    if (src) this.hasLoaded = true;

    let { loadId } = this;
    try {
      if (src && this.isPlayerReady && this.swap(src)) return;

      this.unload();
      loadId = this.loadId;
      if (src) await this.open(src);
    } catch (error) {
      if (loadId !== this.loadId) return;
      this.reportError(isPlayerError(error) ? error : createPlayerError("unknown", String(error)));
    }
  }

  /** React sets playing="false" next to autoplay on mount, so autoplay wins for the first video. */
  private shouldPlayOnLoad(): boolean {
    if (!this.hasLoaded && this.autoplay) return true;
    return this.hasAttribute("playing") ? this.isOn("playing") : this.autoplay;
  }

  protected isOn(attribute: string): boolean {
    const value = this.getAttribute(attribute);
    return value === "true" || value === "";
  }

  protected getProviderConfig(attribute: "youtube" | "vimeo"): TProviderConfig {
    const config = this.getAttribute(attribute);
    return config ? JSON.parse(config) : {};
  }

  /** Where the video starts, for players that take it when they're created or swapped. */
  protected takeStartSeconds(): number | undefined {
    const start =
      this.pendingSeconds ?? this.getStartSeconds?.() ?? Number(this.getAttribute("start"));
    this.pendingSeconds = undefined;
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

  /** The player exists: sends it what was asked for before it did. */
  protected handlePlayerReady(): void {
    this.isPlayerReady = true;
    const { muted, volume } = this.requested;
    if (volume !== undefined) this.send(this.sendVolume(volume));
    if (muted !== undefined) this.send(this.sendMuted(muted));
    this.handleVideoReady();
  }

  /** The player is on the current video. Only a provider that can swap needs to call this. */
  protected handleVideoReady(): void {
    if (this.isVideoReady || this.isLoadScheduled) return;

    this.isVideoReady = true;
    if (this.pendingSeconds !== undefined) this.send(this.sendSeek(this.pendingSeconds));
    this.pendingSeconds = undefined;
    if (this.shouldPlay) void this.play();
    else if (this.shouldPauseWhenReady) this.send(this.sendPause());
    this.shouldPauseWhenReady = false;
    this.emit("onReady");
  }

  protected reportPlayback(status: TPlaybackStatus): void {
    if (this.isLoadScheduled) return;
    if (status === "playing") this.handleVideoReady();
    // Until the video is ready, a pause or end belongs to the one before it.
    else if (status !== "buffering" && !this.isVideoReady) return;
    if (status === this.state.status) return;
    if (status === "paused" && this.ended) return;

    const wasPaused = this.state.isPaused;
    this.state.status = status;
    switch (status) {
      case "playing":
        this.state.isPaused = false;
        this.state.error = null;
        this.shouldPlay = true;
        this.playAttempt?.resolve();
        this.playAttempt = undefined;
        if (wasPaused) this.emit("onPlay");
        this.emit("onPlaying");
        break;
      case "paused":
        if (wasPaused) break;
        this.state.isPaused = true;
        this.shouldPlay = false;
        this.emit("onPause");
        break;
      case "buffering":
        this.emit("onBuffering");
        break;
      case "ended":
        this.state.isPaused = true;
        this.shouldPlay = false;
        this.emit("onEnded");
        break;
    }
  }

  /** For players that report a pause just before the end. Not for livestreams, always at theirs. */
  protected reportPauseUnlessEnding(): void {
    const { currentTime, duration } = this.state;
    const isEnding = duration > 0 && duration - currentTime < END_TOLERANCE_SECONDS;
    if (!isEnding) this.reportPlayback("paused");
  }

  /** The browser refused to start playback without a click. */
  protected reportPlayBlocked(): void {
    this.failPlay(new DOMException("The browser blocked playback", "NotAllowedError"));
    this.reportPlayback("paused");
  }

  private createFailedPlay(reason: unknown): Promise<void> {
    const failed = createDeferred();
    failed.reject(reason);
    return failed.promise;
  }

  private failPlay(reason: unknown): void {
    this.playAttempt?.reject(reason);
    this.playAttempt = undefined;
  }

  private send(command: unknown): void {
    Promise.resolve(command).catch(() => {});
  }

  protected emit<TName extends keyof TDispatchedEventPayloads>(
    name: TName,
    ...[detail]: TEventDetail<TName>
  ): void {
    this.dispatchEvent(new CustomEvent(name, { detail }));
    const nativeName = NATIVE_EVENTS[name];
    if (nativeName) this.dispatchEvent(new Event(nativeName));
  }

  protected emitVisibleFrameOnce(): void {
    if (this.state.hasShownFrame) return;
    this.state.hasShownFrame = true;
    this.emit("onVisibleFrame");
  }

  protected updateTime(seconds: number | undefined): void {
    if (seconds === undefined || !this.isVideoReady) return;
    this.state.currentTime = seconds;
    if (this.state.status !== "buffering") this.emit("onProgress", seconds);
  }

  protected updateDuration(duration: number | undefined): void {
    if (!duration || duration === this.state.duration) return;
    this.state.duration = duration;
    this.emit("onDurationChange", duration);
  }

  protected updateMuted(muted: boolean | undefined): void {
    if (muted === undefined || muted === this.state.muted || !this.isPlayerReady) return;
    this.state.muted = muted;
    this.emit("onMuteChange", muted);
  }

  /** `volume` is 0-100. */
  protected updateVolume(volume: number | undefined): void {
    if (volume === undefined || !Number.isFinite(volume) || !this.isPlayerReady) return;
    const rounded = Math.round(volume);
    if (rounded === this.state.volume) return;
    this.state.volume = rounded;
    this.emit("onVolumeChange", rounded);
  }

  protected reportError(error: TPlayerError): void {
    this.state.error = error;
    this.failPlay(new DOMException(error.message, "NotSupportedError"));
    this.emit("onError", error);
  }

  /** `volume` is 0-100. */
  private requestVolume(volume: number): void {
    if (!Number.isFinite(volume)) return;

    const clamped = Math.round(Math.max(0, Math.min(100, volume)));
    this.requested.volume = clamped;
    if (this.isPlayerReady) {
      this.updateVolume(clamped);
      this.send(this.sendVolume(clamped));
    } else {
      this.state.volume = clamped;
    }
  }

  mute(): void {
    this.muted = true;
  }

  unmute(): void {
    this.muted = false;
  }

  get src(): string {
    return this.getAttribute("src") ?? "";
  }

  set src(src: string) {
    this.setAttribute("src", src);
  }

  get autoplay(): boolean {
    return this.isOn("autoplay");
  }

  set autoplay(isOn: boolean) {
    this.toggleAttribute("autoplay", isOn);
  }

  get controls(): boolean {
    return this.isOn("controls");
  }

  set controls(isOn: boolean) {
    this.toggleAttribute("controls", isOn);
  }

  get playing(): boolean {
    return !this.paused;
  }

  set playing(isPlaying: boolean) {
    if (isPlaying) void this.play();
    else this.pause();
  }

  /** What the player reports, so it stays true until playback starts. */
  get paused(): boolean {
    return this.state.isPaused;
  }

  get ended(): boolean {
    return this.state.status === "ended";
  }

  /** 0 until the video takes commands, then 1 until it has shown a frame. */
  get readyState(): number {
    if (!this.isVideoReady) return READY_STATE.NOTHING;
    if (!this.state.hasShownFrame) return READY_STATE.METADATA;
    return this.state.status === "buffering" ? READY_STATE.CURRENT_DATA : READY_STATE.ENOUGH_DATA;
  }

  get currentTime(): number {
    return (this.isVideoReady ? this.readCurrentTime() : undefined) ?? this.state.currentTime;
  }

  set currentTime(seconds: number) {
    this.state.currentTime = seconds;
    if (this.state.status === "ended") this.state.status = "paused";
    if (this.isVideoReady) this.send(this.sendSeek(seconds));
    else this.pendingSeconds = seconds;
  }

  get duration(): number {
    return this.state.duration;
  }

  get muted(): boolean {
    return this.state.muted;
  }

  set muted(muted: boolean) {
    this.requested.muted = muted;
    if (this.isPlayerReady) {
      this.updateMuted(muted);
      this.send(this.sendMuted(muted));
    } else {
      this.state.muted = muted;
    }
  }

  /** 0-1, like `<video>`. The `volume` attribute and `onVolumeChange` use 0-100. */
  get volume(): number {
    return this.state.volume / 100;
  }

  set volume(volume: number) {
    if (!(volume >= 0 && volume <= 1)) {
      throw new DOMException(`The volume provided (${volume}) is outside 0-1`, "IndexSizeError");
    }
    this.requestVolume(volume * 100);
  }

  get error(): TPlayerError | null {
    return this.state.error;
  }
}
