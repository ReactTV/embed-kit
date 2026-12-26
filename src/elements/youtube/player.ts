import { defineEmbedElement, EmbedVideoElement, loadScript } from "../_base/index.js";
import { parseYouTubeUrl } from "./helpers/parseYouTubeUrl.js";
import type { YTPlayer } from "./player.types.js";
import { YT_PLAYER_STATE } from "./player.types.js";

const VISIBLE_FRAME_POLL_MS = 50;
const VISIBLE_FRAME_MAX_POLLS = 100;

const loadYouTubeApi = (): Promise<void> =>
  loadScript("https://www.youtube.com/iframe_api", {
    isLoaded: () => !!window.YT?.Player,
    ready: () =>
      new Promise((resolve) => {
        const previousCallback = window.onYouTubeIframeAPIReady;
        window.onYouTubeIframeAPIReady = () => {
          previousCallback?.();
          resolve();
        };
      }),
    errorMessage: "Failed to load YouTube iframe API",
  });

class YouTubeEmbedPlayer extends EmbedVideoElement {
  /** Set once the player is ready for commands. */
  private player: YTPlayer | null = null;

  private api: YTPlayer | null = null;

  /** The settings `api` was created with; YouTube can't change them afterwards. */
  private createdSettings = "";

  /** From asking the player for another video until that video plays; it still reports the old one. */
  private isSwapping = false;

  private hasAnnouncedPlay = false;

  private framePollId: ReturnType<typeof setInterval> | undefined;

  private getFixedSettings() {
    const { start, ...config } = this.getProviderConfig("youtube");
    return {
      controls: this.isOn("controls") ? 1 : 0,
      cc_load_policy: this.isOn("captions") ? 1 : 3,
      iv_load_policy: this.isOn("annotations") ? 1 : 3,
      rel: 0,
      ...config,
    };
  }

  private getStart(): number | undefined {
    return (
      this.resolveStartSeconds() ?? (Number(this.getProviderConfig("youtube").start) || undefined)
    );
  }

  protected override swap(src: string): boolean {
    const { videoId } = parseYouTubeUrl(src);
    const canReusePlayer = this.createdSettings === JSON.stringify(this.getFixedSettings());
    if (!videoId || !this.player || !canReusePlayer) return false;

    this.isSwapping = true;
    this.clearFramePoll();
    const shouldPlay = this.isOn(this.hasAttribute("playing") ? "playing" : "autoplay");
    if (shouldPlay) {
      this.player.loadVideoById(videoId, this.getStart());
    } else {
      this.player.cueVideoById(videoId, this.getStart());
    }
    return true;
  }

  protected override unload(): void {
    super.unload();
    this.clearFramePoll();
    this.isSwapping = false;
    this.api?.destroy();
    this.api = null;
    this.player = null;
  }

  protected override open(src: string): void {
    const { videoId } = parseYouTubeUrl(src);
    if (!videoId) return;

    const { loadId } = this;
    const ifCurrent =
      <TEvent>(handle: (event: TEvent) => void) =>
      (event: TEvent) => {
        if (loadId === this.loadId) handle(event);
      };

    void loadYouTubeApi().then(() => {
      if (loadId !== this.loadId) return;

      const settings = this.getFixedSettings();
      const start = this.getStart();
      this.createdSettings = JSON.stringify(settings);
      this.api = new window.YT!.Player(this.embedContainer, {
        videoId,
        playerVars: {
          autoplay: this.isOn("autoplay") ? 1 : 0,
          mute: this.isOn("muted") ? 1 : 0,
          origin: window.location.origin,
          ...settings,
          ...(start !== undefined ? { start: Math.floor(start) } : {}),
        },
        events: {
          onReady: ifCurrent(({ target }) => {
            this.player = target;
            this.disableCaptions();
            this.handlePlayerReady();
          }),
          onStateChange: ifCurrent(({ data }) => this.handleStateChange(data)),
          onError: ifCurrent(({ data }) => this.reportError("YouTube playback error", data)),
          onPlaybackRateChange: ifCurrent(({ data }) => this.emit("onPlaybackRateChange", data)),
          onPlaybackQualityChange: ifCurrent(({ data }) =>
            this.emit("onPlaybackQualityChange", data)
          ),
        },
      });
      this.api.addEventListener(
        "onVolumeChange",
        ifCurrent(({ data }) => {
          this.updateVolume(data.volume);
          this.updateMuted(data.muted);
        })
      );
      this.api.addEventListener(
        "onVideoProgress",
        ifCurrent(({ data }) => {
          if (!this.isSwapping) this.updateTime(data);
        })
      );
    });
  }

  private handleStateChange(playerState: number): void {
    switch (playerState) {
      case YT_PLAYER_STATE.UNSTARTED:
        this.emit("onReady");
        break;
      case YT_PLAYER_STATE.PLAYING:
        this.isSwapping = false;
        this.disableCaptions();
        if (!this.hasAnnouncedPlay) this.emit("onPlay");
        this.hasAnnouncedPlay = false;
        this.emit("onPlaying");
        this.pollForVisibleFrame();
        break;
      case YT_PLAYER_STATE.PAUSED:
        // YouTube reports a pause while it changes videos. Passing it on would have the app
        // pause the new video.
        if (this.isSwapping || this.getAttribute("playing") === "true") break;
        this.hasAnnouncedPlay = false;
        this.emit("onPause");
        break;
      case YT_PLAYER_STATE.BUFFERING:
        this.emit("onBuffering");
        break;
      case YT_PLAYER_STATE.ENDED:
        if (this.isSwapping) break;
        this.hasAnnouncedPlay = false;
        this.emit("onEnded");
        break;
      case YT_PLAYER_STATE.CUED:
        this.isSwapping = false;
        this.emit("onCued");
        break;
    }
  }

  private clearFramePoll(): void {
    clearInterval(this.framePollId);
  }

  /** YouTube has no frame event, so check until the playing video has data or its time moves. */
  private pollForVisibleFrame(): void {
    this.clearFramePoll();

    const checkForFrame = (): boolean => {
      const { player } = this;
      if (player?.getPlayerState() !== YT_PLAYER_STATE.PLAYING) return false;
      if (player.getVideoLoadedFraction() <= 0 && player.getCurrentTime() <= 0) return false;

      this.emitVisibleFrameOnce();
      return true;
    };
    if (checkForFrame()) return;

    let pollCount = 0;
    this.framePollId = setInterval(() => {
      pollCount += 1;
      if (checkForFrame() || pollCount >= VISIBLE_FRAME_MAX_POLLS) this.clearFramePoll();
    }, VISIBLE_FRAME_POLL_MS);
  }

  private disableCaptions(): void {
    if (this.isOn("captions")) return;
    this.player?.unloadModule("captions");
    this.player?.unloadModule("cc");
  }

  protected override onCaptionsChange(): void {
    // Captions can be turned off in place, but turning them on takes a new player.
    if (this.isOn("captions")) {
      this.scheduleLoad();
    } else {
      this.disableCaptions();
    }
  }

  /** React sets playing="false" alongside autoplay on mount; pausing would undo the autoplay. */
  protected override shouldKeepAutoplay(): boolean {
    return this.isOn("autoplay") && !this.isOn("playing");
  }

  override attributeChangedCallback(
    name: string,
    oldValue: string | null,
    newValue: string | null
  ): void {
    if (name === "playing" && !oldValue && this.shouldKeepAutoplay()) return;

    super.attributeChangedCallback(name, oldValue, newValue);
  }

  override play(): Promise<void> {
    this.hasAnnouncedPlay = true;
    this.emit("onPlay");
    this.player?.playVideo();
    return Promise.resolve();
  }

  override pause(): Promise<void> {
    this.player?.pauseVideo();
    return Promise.resolve();
  }

  override seek(seconds: number): void {
    this.player?.seekTo(seconds, true);
  }

  protected override sendMuted(muted: boolean): void {
    if (muted) this.player?.mute();
    else this.player?.unMute();
  }

  protected override sendVolume(volume: number): void {
    this.player?.setVolume(volume);
  }

  override get paused(): boolean {
    const playerState = this.player?.getPlayerState();
    return playerState === YT_PLAYER_STATE.PAUSED || playerState === YT_PLAYER_STATE.ENDED;
  }

  override get currentTime(): number {
    return this.player?.getCurrentTime() ?? 0;
  }

  override set currentTime(seconds: number) {
    this.seek(seconds);
  }

  override get duration(): number {
    return this.player?.getDuration() ?? 0;
  }
}

defineEmbedElement("youtube-video", YouTubeEmbedPlayer);
