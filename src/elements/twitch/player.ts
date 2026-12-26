import {
  createPlayerError,
  defineEmbedElement,
  EmbedVideoElement,
  type TPlaybackStatus,
} from "../_base/index.js";
import {
  EMBED_ORIGIN,
  EmbedEvents,
  NS_EMBED,
  NS_PLAYER_PROXY,
  PlaybackState,
  PlayerCommands,
  REGEX_CHANNEL,
  REGEX_CLIPS_HOST,
  REGEX_CLIP,
  REGEX_VIDEO,
} from "./constants.js";
import type { ITwitchUpdateStateParams, TTwitchMessage } from "./player.types.js";

/** `Ready` is left out: it comes before the first play. */
const PLAYBACK_STATUSES: Record<string, TPlaybackStatus> = {
  [PlaybackState.BUFFERING]: "buffering",
  [PlaybackState.ENDED]: "ended",
  // Also reported when playback stalls, for example when the browser blocks it.
  [PlaybackState.IDLE]: "paused",
  [PlaybackState.PAUSED]: "paused",
  [PlaybackState.PLAYING]: "playing",
};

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
    const embedUrl = getEmbedUrl(src, this.takeStartSeconds());
    if (!embedUrl) throw createPlayerError("unsupported", "Not a Twitch URL");

    const params = new URLSearchParams({
      parent: window.location.hostname,
      controls: String(this.isOn("controls")),
      autoplay: String(Boolean(this.shouldPlay)),
      muted: String(this.muted),
    });
    this.openIframe(`${embedUrl}&${params}`, {
      origin: EMBED_ORIGIN,
      onMessage: (data) => this.handleMessage(data as TTwitchMessage),
    });
  }

  private post(command: number, params?: number | boolean): void {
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
        this.reportError(
          createPlayerError("unknown", message.params?.message ?? "Twitch embed error")
        );
        break;
      case EmbedEvents.SEEK:
        this.updateTime(message.params.position);
        break;
      case EmbedEvents.PLAYING:
        this.reportPlayback("playing");
        break;
      case EmbedEvents.PLAYBACK_BLOCKED:
        this.reportPlayBlocked();
        break;
    }
  }

  private handleStateUpdate(params: ITwitchUpdateStateParams): void {
    const { playback, currentTime, duration, muted, volume } = params;
    const status = PLAYBACK_STATUSES[playback];
    if (status) this.reportPlayback(status);
    if (status === "playing") this.emitVisibleFrameOnce();

    this.updateDuration(duration);
    this.updateMuted(muted);
    // Twitch reports 0-1, and its viewer's saved volume while muted.
    if (volume !== undefined && !muted) this.updateVolume(volume * 100);
    this.updateTime(currentTime);
  }

  protected override onCaptionsChange(): void {
    this.post(
      this.isOn("captions") ? PlayerCommands.ENABLE_CAPTIONS : PlayerCommands.DISABLE_CAPTIONS
    );
  }

  protected override sendPlay(): void {
    this.post(PlayerCommands.PLAY);
  }

  protected override sendPause(): void {
    this.post(PlayerCommands.PAUSE);
  }

  protected override sendSeek(seconds: number): void {
    this.post(PlayerCommands.SEEK, seconds);
  }

  protected override sendMuted(muted: boolean): void {
    this.post(PlayerCommands.SET_MUTED, muted);
  }

  protected override sendVolume(volume: number): void {
    this.post(PlayerCommands.SET_VOLUME, volume / 100);
  }
}

defineEmbedElement("twitch-video", TwitchEmbedPlayer);
