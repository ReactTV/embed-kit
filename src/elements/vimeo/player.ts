import { defineEmbedElement, EmbedVideoElement, loadScript } from "../_base/index.js";
import {
  REGEX_PLAYER,
  REGEX_DIRECT,
  REGEX_CHANNELS,
  REGEX_GROUPS,
  REGEX_HASH,
} from "./constants.js";
import type { IVimeoPlayer } from "./player.types.js";

const ID_PATTERNS = [REGEX_PLAYER, REGEX_DIRECT, REGEX_CHANNELS, REGEX_GROUPS];

declare global {
  interface Window {
    Vimeo?: { Player: new (iframe: HTMLIFrameElement) => IVimeoPlayer };
  }
}

const loadVimeoSdk = (): Promise<void> =>
  loadScript("https://player.vimeo.com/api/player.js", {
    isLoaded: () => !!window.Vimeo?.Player,
    errorMessage: "Failed to load Vimeo player script",
  });

class VimeoEmbedPlayer extends EmbedVideoElement {
  private player: IVimeoPlayer | null = null;

  private buildEmbedUrl(src: string): string | undefined {
    const videoId = ID_PATTERNS.map((pattern) => src.match(pattern)?.[1]).find(Boolean);
    if (!videoId) return undefined;

    const query = new URLSearchParams({ api: "1" });
    if (this.isOn("autoplay")) query.set("autoplay", "1");
    if (!this.isOn("controls")) query.set("controls", "0");
    Object.entries(this.getProviderConfig("vimeo")).forEach(([key, value]) => {
      if (value !== undefined && value !== "") query.set(key, String(value));
    });
    const hash = src.match(REGEX_HASH)?.[1];
    if (hash) query.set("h", hash);

    const start = this.resolveStartSeconds();
    const fragment = start === undefined ? "" : `#t=${Math.floor(start)}s`;
    return `https://player.vimeo.com/video/${videoId}?${query}${fragment}`;
  }

  protected override open(src: string): void {
    const embedUrl = this.buildEmbedUrl(src);
    if (!embedUrl) return;

    const iframe = this.openIframe(embedUrl);
    const { loadId } = this;
    void loadVimeoSdk().then(() => {
      if (loadId !== this.loadId) return;

      this.player = new window.Vimeo!.Player(iframe);
      this.listenToPlayer(this.player);
      this.handlePlayerReady();
    });
  }

  protected override unload(): void {
    void this.player?.destroy();
    this.player = null;
    super.unload();
  }

  private listenToPlayer(player: IVimeoPlayer): void {
    player.on("error", ({ message }) => this.reportError(message ?? "Vimeo playback error"));
    player.on("play", () => {
      this.state.isPaused = false;
      this.emit("onPlay");
    });
    player.on("playing", () => {
      this.emit("onPlaying");
      this.emitVisibleFrameOnce();
    });
    player.on("pause", () => {
      this.state.isPaused = true;
      this.emit("onPause");
    });
    player.on("bufferstart", () => this.emit("onBuffering"));
    player.on("ended", () => this.emit("onEnded"));
    player.on("timeupdate", ({ seconds, duration }) => {
      this.updateDuration(duration);
      this.updateTime(seconds);
    });
    player.on("volumechange", ({ volume, muted }) => {
      this.updateVolume(volume * 100);
      this.updateMuted(muted);
    });
  }

  override play(): Promise<void> {
    void this.player?.play();
    return Promise.resolve();
  }

  override pause(): Promise<void> {
    void this.player?.pause();
    return Promise.resolve();
  }

  override seek(seconds: number): void {
    super.seek(seconds);
    void this.player?.setCurrentTime(seconds);
  }

  protected override sendMuted(muted: boolean): void {
    void this.player?.setMuted(muted);
  }

  protected override sendVolume(volume: number): void {
    void this.player?.setVolume(volume / 100);
  }
}

defineEmbedElement("vimeo-video", VimeoEmbedPlayer);
