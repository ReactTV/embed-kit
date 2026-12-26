import {
  createPlayerError,
  defineEmbedElement,
  EmbedVideoElement,
  loadScript,
  type TPlayerErrorReason,
} from "../_base/index.js";
import {
  REGEX_PLAYER,
  REGEX_DIRECT,
  REGEX_CHANNELS,
  REGEX_GROUPS,
  REGEX_HASH,
} from "./constants.js";
import type { IVimeoError, IVimeoPlayer } from "./player.types.js";

const ID_PATTERNS = [REGEX_PLAYER, REGEX_DIRECT, REGEX_CHANNELS, REGEX_GROUPS];

/** How long Vimeo's own autoplay gets to start. A play command before it does stalls the video. */
const AUTOPLAY_GRACE_MS = 3000;

const ERROR_REASONS: Record<string, TPlayerErrorReason> = {
  NotFoundError: "unavailable",
  PasswordError: "unavailable",
  PrivacyError: "embedDisabled",
};

const toPlayerError = ({ name = "", message = "Vimeo playback error" }: IVimeoError) =>
  createPlayerError(ERROR_REASONS[name] ?? "unknown", message);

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

  private isAutoplaying = false;

  private playCommand: Promise<void> | undefined;

  private buildEmbedUrl(src: string): string | undefined {
    const videoId = ID_PATTERNS.map((pattern) => src.match(pattern)?.[1]).find(Boolean);
    if (!videoId) return undefined;

    const query = new URLSearchParams({ api: "1" });
    this.isAutoplaying = Boolean(this.shouldPlay);
    if (this.isAutoplaying) query.set("autoplay", "1");
    if (this.muted) query.set("muted", "1");
    if (!this.isOn("controls")) query.set("controls", "0");
    Object.entries(this.getProviderConfig("vimeo")).forEach(([key, value]) => {
      if (value !== undefined && value !== "") query.set(key, String(value));
    });
    const hash = src.match(REGEX_HASH)?.[1];
    if (hash) query.set("h", hash);

    const start = this.takeStartSeconds();
    const fragment = start === undefined ? "" : `#t=${Math.floor(start)}s`;
    return `https://player.vimeo.com/video/${videoId}?${query}${fragment}`;
  }

  protected override async open(src: string): Promise<void> {
    const embedUrl = this.buildEmbedUrl(src);
    if (!embedUrl) throw createPlayerError("unsupported", "Not a Vimeo video URL");

    const iframe = this.openIframe(embedUrl);
    const { loadId } = this;
    await loadVimeoSdk();
    if (loadId !== this.loadId) return;

    const player = new window.Vimeo!.Player(iframe);
    this.player = player;
    this.listenToPlayer(player);
    await player.ready().catch((error) => {
      throw toPlayerError(error);
    });
    if (loadId === this.loadId) this.handlePlayerReady();
  }

  protected override unload(): void {
    this.player?.destroy().catch(() => {});
    this.player = null;
    this.playCommand = undefined;
    super.unload();
  }

  private listenToPlayer(player: IVimeoPlayer): void {
    player.on("error", (error) => {
      // A failed command rejects its own promise.
      if (!error.method) this.reportError(toPlayerError(error));
    });
    player.on("playing", () => {
      this.reportPlayback("playing");
      this.emitVisibleFrameOnce();
    });
    player.on("pause", () => this.reportPauseUnlessEnding());
    player.on("bufferstart", () => this.reportPlayback("buffering"));
    player.on("ended", () => this.reportPlayback("ended"));
    player.on("playbackratechange", ({ playbackRate }) =>
      this.emit("onPlaybackRateChange", playbackRate)
    );
    player.on("timeupdate", ({ seconds, duration }) => {
      this.updateDuration(duration);
      this.updateTime(seconds);
    });
    player.on("volumechange", ({ volume, muted }) => {
      this.updateMuted(muted);
      // Vimeo can report 0 while muted.
      if (!muted) this.updateVolume(volume * 100);
    });
  }

  protected override sendPlay(): Promise<void> {
    this.playCommand ??= this.playUnlessStarted().finally(() => {
      this.playCommand = undefined;
    });
    return this.playCommand;
  }

  private async playUnlessStarted(): Promise<void> {
    const { player } = this;
    if (this.isAutoplaying) {
      await new Promise((resolve) => {
        setTimeout(resolve, AUTOPLAY_GRACE_MS);
      });
    }
    if (player !== this.player || !this.shouldPlay) return;

    this.isAutoplaying = false;
    if (await player?.getPaused()) await player?.play();
  }

  protected override sendPause(): Promise<void> | undefined {
    this.isAutoplaying = false;
    return this.player?.pause();
  }

  protected override sendSeek(seconds: number): Promise<number> | undefined {
    return this.player?.setCurrentTime(seconds);
  }

  protected override async sendMuted(muted: boolean): Promise<void> {
    await this.player?.setMuted(muted);
    if (!this.muted && this.requested.volume !== undefined) {
      await this.sendVolume(this.requested.volume);
    }
  }

  /** Setting the volume unmutes Vimeo, so while muted it waits for the unmute. */
  protected override async sendVolume(volume: number): Promise<void> {
    if (!this.muted) await this.player?.setVolume(volume / 100);
  }
}

defineEmbedElement("vimeo-video", VimeoEmbedPlayer);
