import { defineEmbedElement, EmbedVideoElement } from "../_base/index.js";
import {
  EMBED_ORIGIN,
  EmbedEvents,
  NS_EMBED,
  NS_PLAYER_PROXY,
  isPausedPlaybackState,
  PlaybackState,
  PlayerCommands,
  REGEX_CHANNEL,
  REGEX_CLIPS_HOST,
  REGEX_CLIP,
  REGEX_VIDEO,
} from "./constants.js";
import type { ITwitchUpdateStateParams, TTwitchMessage } from "./player.types.js";

/** Twitch's `time` format, e.g. `1h2m3s`. */
const formatTwitchTime = (seconds: number) =>
  `${Math.floor(seconds / 3600)}h${Math.floor((seconds % 3600) / 60)}m${Math.floor(seconds % 60)}s`;

const getEmbedUrl = (src: string, startSeconds: number | undefined): string | undefined => {
  const videoId = src.match(REGEX_VIDEO)?.[1];
  if (videoId) {
    const time = startSeconds ? `&time=${formatTwitchTime(startSeconds)}` : "";
    return `https://player.twitch.tv/?video=${videoId}${time}`;
  }

  const clipSlug = src.match(REGEX_CLIPS_HOST)?.[1] ?? src.match(REGEX_CLIP)?.[1];
  if (clipSlug) return `https://clips.twitch.tv/embed?clip=${clipSlug}`;

  const channelName = src.match(REGEX_CHANNEL)?.[1];
  return channelName ? `https://player.twitch.tv/?channel=${channelName}` : undefined;
};

class TwitchEmbedPlayer extends EmbedVideoElement {
  protected override open(src: string): void {
    const embedUrl = getEmbedUrl(src, this.resolveStartSeconds());
    if (!embedUrl) return;

    const params = new URLSearchParams({
      parent: window.location.hostname,
      controls: String(this.isOn("controls")),
      autoplay: String(this.isOn("autoplay")),
      muted: String(this.isOn("muted")),
    });
    this.openIframe(`${embedUrl}&${params}`, {
      origin: EMBED_ORIGIN,
      onMessage: (data) => this.handleMessage(data as TTwitchMessage),
    });
  }

  private send(command: number, params?: number | boolean): void {
    this.iframe?.contentWindow?.postMessage(
      { eventName: command, params, namespace: NS_PLAYER_PROXY },
      EMBED_ORIGIN
    );
  }

  private handleMessage(message: TTwitchMessage): void {
    if (message.namespace === NS_PLAYER_PROXY) {
      if (message.eventName === "UPDATE_STATE") this.handleStateUpdate(message.params);
      return;
    }
    if (message.namespace !== NS_EMBED) return;

    switch (message.eventName) {
      case EmbedEvents.READY:
        this.onCaptionsChange();
        this.handlePlayerReady();
        break;
      case EmbedEvents.ERROR:
        this.reportError(message.params?.message ?? "Twitch embed error");
        break;
      case EmbedEvents.SEEK:
        this.updateTime(message.params.position);
        break;
      case EmbedEvents.PLAY:
      case EmbedEvents.PLAYING:
      case EmbedEvents.VIDEO_PLAY:
        this.state.isPaused = false;
        this.emit("onPlay");
        break;
      case EmbedEvents.PLAYBACK_BLOCKED:
        this.updatePaused(true);
        break;
    }
  }

  private updatePaused(isPaused: boolean): void {
    if (isPaused && !this.state.isPaused) this.emit("onPause");
    this.state.isPaused = isPaused;
  }

  private handleStateUpdate(params: ITwitchUpdateStateParams): void {
    const { playback, currentTime, duration, muted, volume } = params;
    this.updatePaused(isPausedPlaybackState(playback));
    if (playback === PlaybackState.BUFFERING) this.emit("onBuffering");
    if (playback === PlaybackState.PLAYING) {
      this.emit("onPlaying");
      this.emitVisibleFrameOnce();
    }
    if (playback === PlaybackState.ENDED) this.emit("onEnded");

    this.updateDuration(duration);
    this.updateMuted(muted);
    // Twitch reports 0-1.
    this.updateVolume(volume === undefined ? undefined : Math.round(volume * 100));
    this.updateTime(currentTime);
  }

  protected override onCaptionsChange(): void {
    this.send(
      this.isOn("captions") ? PlayerCommands.ENABLE_CAPTIONS : PlayerCommands.DISABLE_CAPTIONS
    );
  }

  override play(): Promise<void> {
    this.send(PlayerCommands.PLAY);
    return Promise.resolve();
  }

  override pause(): Promise<void> {
    this.send(PlayerCommands.PAUSE);
    return Promise.resolve();
  }

  override seek(seconds: number): void {
    super.seek(seconds);
    this.send(PlayerCommands.SEEK, seconds);
  }

  protected override sendMuted(muted: boolean): void {
    this.send(PlayerCommands.SET_MUTED, muted);
  }

  protected override sendVolume(volume: number): void {
    this.send(PlayerCommands.SET_VOLUME, volume / 100);
  }
}

defineEmbedElement("twitch-video", TwitchEmbedPlayer);
