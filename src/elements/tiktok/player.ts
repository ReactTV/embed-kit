import {
  createPlayerError,
  defineEmbedElement,
  EmbedVideoElement,
  type TPlaybackStatus,
  type TPlayerErrorReason,
} from "../_base/index.js";
import { REGEX_PLAYER, REGEX_VM, REGEX_VIDEO, REGEX_EMBED, REGEX_SHARE } from "./constants.js";

const EMBED_ORIGIN = "https://www.tiktok.com";
const ID_PATTERNS = [REGEX_PLAYER, REGEX_VIDEO, REGEX_EMBED, REGEX_SHARE, REGEX_VM];

const PLAYBACK_STATUSES: Record<number, TPlaybackStatus> = {
  0: "ended",
  1: "playing",
  2: "paused",
  3: "buffering",
};

/** @see https://developers.tiktok.com/doc/embed-player */
const ERROR_REASONS: Record<number, TPlayerErrorReason> = {
  1001: "unavailable",
  2001: "unavailable",
  3001: "unplayable",
};
const AUTOPLAY_ERROR = 3002;

type TTikTokMessage =
  | { type: "onPlayerReady" }
  | { type: "onStateChange"; value: number }
  | { type: "onCurrentTime"; value?: { currentTime?: number; duration?: number } }
  | { type: "onMute"; value: boolean }
  | { type: "onVolumeChange"; value: number }
  | { type: "onPlayerError"; value?: { errorCode?: number; errorType?: string } };

const parseTikTokId = (src: string): string | undefined =>
  ID_PATTERNS.map((pattern) => src.match(pattern)?.[1]).find(Boolean);

class TikTokEmbedPlayer extends EmbedVideoElement {
  protected override open(src: string): void {
    const videoId = parseTikTokId(src);
    if (!videoId) throw createPlayerError("unsupported", "Not a TikTok video URL");

    const params = new URLSearchParams({ controls: this.isOn("controls") ? "1" : "0" });
    if (this.shouldPlay) params.set("autoplay", "1");
    this.openIframe(`${EMBED_ORIGIN}/player/v1/${videoId}?${params}`, {
      origin: EMBED_ORIGIN,
      onMessage: (data) => {
        if (data && typeof data === "object" && "type" in data) {
          this.handleMessage(data as TTikTokMessage);
        }
      },
    });
  }

  private post(type: string, value?: unknown): void {
    this.iframe?.contentWindow?.postMessage(
      { "x-tiktok-player": true, type, ...(value !== undefined ? { value } : {}) },
      "*"
    );
  }

  private handleMessage(message: TTikTokMessage): void {
    switch (message.type) {
      case "onPlayerReady":
        this.seekToStart();
        this.handlePlayerReady();
        break;
      case "onStateChange":
        this.handleStateChange(message.value);
        break;
      case "onMute":
        this.updateMuted(message.value);
        break;
      case "onCurrentTime":
        this.updateDuration(message.value?.duration);
        if (!this.state.isPaused) this.emitVisibleFrameOnce();
        this.updateTime(message.value?.currentTime);
        break;
      case "onVolumeChange":
        this.updateVolume(message.value);
        break;
      case "onPlayerError":
        this.handleError(message.value?.errorCode, message.value?.errorType);
        break;
    }
  }

  private handleStateChange(playerState: number): void {
    const status = PLAYBACK_STATUSES[playerState];
    if (status === "paused") this.reportPauseUnlessEnding();
    else if (status) this.reportPlayback(status);
  }

  private handleError(code = 0, type = "TikTok embed error"): void {
    if (code === AUTOPLAY_ERROR) this.reportPlayBlocked();
    else this.reportError(createPlayerError(ERROR_REASONS[code] ?? "unknown", type, code));
  }

  /** TikTok has no start option, so it seeks once its player is ready. */
  private seekToStart(): void {
    const start = this.takeStartSeconds();
    if (start !== undefined) this.currentTime = start;
  }

  protected override sendPlay(): void {
    this.post("play");
  }

  protected override sendPause(): void {
    this.post("pause");
  }

  protected override sendSeek(seconds: number): void {
    this.post("seekTo", seconds);
  }

  // TikTok has no volume command, so `volume` only tracks what it reports.
  protected override sendMuted(muted: boolean): void {
    this.post(muted ? "mute" : "unMute");
  }
}

defineEmbedElement("tiktok-video", TikTokEmbedPlayer);
