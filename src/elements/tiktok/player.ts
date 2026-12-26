import { defineEmbedElement, EmbedVideoElement } from "../_base/index.js";
import { REGEX_PLAYER, REGEX_VM, REGEX_VIDEO, REGEX_EMBED, REGEX_SHARE } from "./constants.js";

const EMBED_ORIGIN = "https://www.tiktok.com";
const ID_PATTERNS = [REGEX_PLAYER, REGEX_VIDEO, REGEX_EMBED, REGEX_SHARE, REGEX_VM];

const PLAYER_STATE = { ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3 } as const;

type TTikTokMessage =
  | { type: "onPlayerReady" }
  | { type: "onStateChange"; value: number }
  | { type: "onCurrentTime"; value?: { currentTime?: number; duration?: number } }
  | { type: "onVolumeChange"; value: number }
  | { type: "onError" | "error" };

const parseTikTokId = (src: string): string | undefined =>
  ID_PATTERNS.map((pattern) => src.match(pattern)?.[1]).find(Boolean);

class TikTokEmbedPlayer extends EmbedVideoElement {
  protected override open(src: string): void {
    const videoId = parseTikTokId(src);
    if (!videoId) return;

    const params = new URLSearchParams({ controls: this.isOn("controls") ? "1" : "0" });
    if (this.isOn("autoplay")) params.set("autoplay", "1");
    this.openIframe(`${EMBED_ORIGIN}/player/v1/${videoId}?${params}`, {
      origin: EMBED_ORIGIN,
      onMessage: (data) => {
        if (data && typeof data === "object" && "type" in data) {
          this.handleMessage(data as TTikTokMessage);
        }
      },
    });
  }

  private send(type: string, value?: unknown): void {
    this.iframe?.contentWindow?.postMessage(
      { "x-tiktok-player": true, type, ...(value !== undefined ? { value } : {}) },
      "*"
    );
  }

  private handleMessage(message: TTikTokMessage): void {
    switch (message.type) {
      case "onPlayerReady":
        this.handlePlayerReady();
        break;
      case "onStateChange":
        this.handleStateChange(message.value);
        break;
      case "onCurrentTime":
        this.updateDuration(message.value?.duration);
        if (!this.state.isPaused) this.emitVisibleFrameOnce();
        this.updateTime(message.value?.currentTime ?? this.state.currentTime);
        break;
      case "onVolumeChange":
        this.updateVolume(message.value);
        break;
      case "onError":
      case "error":
        this.reportError("TikTok embed error");
        break;
    }
  }

  private handleStateChange(playerState: number): void {
    switch (playerState) {
      case PLAYER_STATE.PAUSED:
        this.state.isPaused = true;
        this.emit("onPause");
        break;
      case PLAYER_STATE.PLAYING:
        this.state.isPaused = false;
        this.emit("onPlaying");
        break;
      case PLAYER_STATE.BUFFERING:
        this.emit("onBuffering");
        break;
      case PLAYER_STATE.ENDED:
        this.emit("onEnded");
        break;
    }
  }

  override play(): Promise<void> {
    this.emit("onPlay");
    this.send("play");
    return Promise.resolve();
  }

  override pause(): Promise<void> {
    this.send("pause");
    return Promise.resolve();
  }

  override seek(seconds: number): void {
    super.seek(seconds);
    this.send("seekTo", seconds);
  }

  // TikTok has no volume command, so `volume` only tracks what it reports.
  protected override sendMuted(muted: boolean): void {
    this.send(muted ? "mute" : "unMute");
  }
}

defineEmbedElement("tiktok-video", TikTokEmbedPlayer);
