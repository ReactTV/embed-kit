import { defineEmbedElement, EmbedVideoElement, loadScript } from "../_base/index.js";
import { REGEX_VIDEO, REGEX_SHORT, REGEX_EMBED } from "./constants.js";
import type { DailymotionPlayer } from "./player.types.js";

const ID_PATTERNS = [REGEX_VIDEO, REGEX_SHORT, REGEX_EMBED];

const loadDailymotionSdk = (): Promise<void> =>
  loadScript("https://geo.dailymotion.com/libs/player.js", {
    isLoaded: () => !!window.dailymotion?.createPlayer,
    errorMessage: "Failed to load Dailymotion player script",
  });

class DailymotionEmbedPlayer extends EmbedVideoElement {
  private player: DailymotionPlayer | null = null;

  constructor() {
    super();
    const slot = document.createElement("slot");
    slot.style.cssText = "position:absolute;inset:0;display:block;";
    this.embedContainer.appendChild(slot);
  }

  /** The SDK finds its mount element by ID in the page, so it goes in this element's light DOM. */
  private mountPlayerRoot(): string {
    const mountId = `dm-${Math.random().toString(36).slice(2, 11)}`;
    const mountElement = document.createElement("div");
    mountElement.id = mountId;
    mountElement.style.cssText = "width:100%;height:100%;display:block;";

    // The SDK sizes its root with padding, which would flash at the wrong height.
    const style = document.createElement("style");
    style.textContent = `#${mountId}.dailymotion-player-root{padding-bottom:0!important;height:100%!important;width:100%!important}`;
    this.replaceChildren(mountElement, style);
    return mountId;
  }

  protected override open(src: string): void {
    const video = ID_PATTERNS.map((pattern) => src.match(pattern)?.[1]).find(Boolean);
    if (!video) return;

    const mountId = this.mountPlayerRoot();
    const { loadId } = this;
    void loadDailymotionSdk()
      .then(() => {
        if (loadId !== this.loadId) return undefined;

        const startTime = this.resolveStartSeconds();
        return window.dailymotion!.createPlayer(mountId, {
          video,
          params: {
            ...(this.isOn("autoplay") ? { autoplay: true } : {}),
            ...(this.isOn("controls") ? {} : { controls: false }),
            ...(startTime === undefined ? {} : { startTime: Math.floor(startTime) }),
          },
        });
      })
      .then((player) => {
        if (!player) return;
        if (loadId !== this.loadId) {
          player.destroy();
          return;
        }

        this.player = player;
        this.listenToPlayer(player);
        this.handlePlayerReady();
      });
  }

  protected override unload(): void {
    super.unload();
    this.player?.destroy();
    this.player = null;
    this.replaceChildren();
  }

  private listenToPlayer(player: DailymotionPlayer): void {
    const { events } = window.dailymotion!;
    const reportPlaybackError = () => this.reportError("Dailymotion playback error");
    player.on(events.PLAYER_ERROR, reportPlaybackError);
    if (events.VIDEO_ERROR) player.on(events.VIDEO_ERROR, reportPlaybackError);

    player.on(events.VIDEO_PLAY, () => {
      this.state.isPaused = false;
      this.emit("onPlay");
    });
    player.on(events.VIDEO_PLAYING, () => {
      this.emit("onPlaying");
      this.emitVisibleFrameOnce();
    });
    player.on(events.VIDEO_PAUSE, () => {
      this.state.isPaused = true;
      this.emit("onPause");
    });
    player.on(events.VIDEO_BUFFERING, () => this.emit("onBuffering"));
    player.on(events.VIDEO_END, () => this.emit("onEnded"));
    player.on(events.VIDEO_SEEKEND, (state) => this.updateTime(state?.videoTime ?? 0));
    player.on(events.VIDEO_TIMECHANGE, (state) =>
      this.updateTime(state?.videoTime ?? this.state.currentTime)
    );
    player.on(events.VIDEO_DURATIONCHANGE, (state) => this.updateDuration(state?.videoDuration));
    player.on(events.PLAYER_VOLUMECHANGE, (state) => {
      this.updateMuted(state?.playerIsMuted);
      this.updateVolume(state?.playerVolume === undefined ? undefined : state.playerVolume * 100);
    });
  }

  override play(): Promise<void> {
    this.player?.play();
    return Promise.resolve();
  }

  override pause(): Promise<void> {
    this.player?.pause();
    return Promise.resolve();
  }

  override seek(seconds: number): void {
    super.seek(seconds);
    void this.player?.seek(seconds);
  }

  protected override sendMuted(muted: boolean): void {
    this.player?.setMute(muted);
  }

  protected override sendVolume(volume: number): void {
    this.player?.setVolume?.(volume / 100);
  }
}

defineEmbedElement("dailymotion-video", DailymotionEmbedPlayer);
