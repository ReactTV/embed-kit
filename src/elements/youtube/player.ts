import {
  createPlayerError,
  defineEmbedElement,
  EmbedVideoElement,
  loadScript,
  type TPlayerErrorReason,
} from "../_base/index.js";
import { parseYouTubeUrl } from "./helpers/parseYouTubeUrl.js";
import type { YTPlayer } from "./player.types.js";
import { YT_PLAYER_STATE } from "./player.types.js";

const VISIBLE_FRAME_POLL_MS = 50;
const VISIBLE_FRAME_MAX_POLLS = 100;

const ERROR_REASONS: Record<number, TPlayerErrorReason> = {
  2: "unavailable",
  5: "unplayable",
  100: "unavailable",
  101: "embedDisabled",
  150: "embedDisabled",
};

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

  /** YouTube starts playing when a video that hasn't started, or has ended, is moved. */
  private shouldPauseAfterSeek = false;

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
      this.takeStartSeconds() ?? (Number(this.getProviderConfig("youtube").start) || undefined)
    );
  }

  protected override swap(src: string): boolean {
    const { videoId } = parseYouTubeUrl(src);
    const canReusePlayer = this.createdSettings === JSON.stringify(this.getFixedSettings());
    if (!videoId || !this.player || !canReusePlayer) return false;

    this.shouldPauseAfterSeek = false;
    this.clearFramePoll();
    if (this.shouldPlay) {
      this.player.loadVideoById(videoId, this.getStart());
    } else {
      this.player.cueVideoById(videoId, this.getStart());
    }
    return true;
  }

  protected override unload(): void {
    super.unload();
    this.clearFramePoll();
    this.shouldPauseAfterSeek = false;
    this.api?.destroy();
    this.api = null;
    this.player = null;
  }

  protected override async open(src: string): Promise<void> {
    const { videoId } = parseYouTubeUrl(src);
    if (!videoId) throw createPlayerError("unsupported", "Not a YouTube video URL");

    const { loadId } = this;
    await loadYouTubeApi();
    if (loadId !== this.loadId) return;

    const ifCurrent =
      <TEvent>(handle: (event: TEvent) => void) =>
      (event: TEvent) => {
        if (loadId === this.loadId) handle(event);
      };
    const settings = this.getFixedSettings();
    const start = this.getStart();
    this.createdSettings = JSON.stringify(settings);
    this.api = new window.YT!.Player(this.embedContainer, {
      videoId,
      playerVars: {
        autoplay: this.shouldPlay ? 1 : 0,
        mute: this.muted ? 1 : 0,
        origin: window.location.origin,
        ...settings,
        ...(start !== undefined ? { start: Math.floor(start) } : {}),
      },
      events: {
        onReady: ifCurrent(({ target }) => {
          this.player = target;
          this.disableCaptions();
          this.updateDuration(target.getDuration());
          this.handlePlayerReady();
        }),
        onStateChange: ifCurrent(({ data }) => this.handleStateChange(data)),
        onAutoplayBlocked: ifCurrent(() => this.reportPlayBlocked()),
        onError: ifCurrent(({ data }) =>
          this.reportError(
            createPlayerError(ERROR_REASONS[data] ?? "unknown", "YouTube playback error", data)
          )
        ),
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
      ifCurrent(({ data }) => this.updateTime(data))
    );
  }

  private handleStateChange(playerState: number): void {
    switch (playerState) {
      case YT_PLAYER_STATE.UNSTARTED:
        this.handleVideoReady();
        break;
      case YT_PLAYER_STATE.PLAYING:
        this.disableCaptions();
        if (this.shouldPauseAfterSeek && !this.shouldPlay) {
          this.player?.pauseVideo();
        } else {
          this.reportPlayback("playing");
        }
        this.shouldPauseAfterSeek = false;
        this.updateDuration(this.player?.getDuration());
        this.pollForVisibleFrame();
        break;
      case YT_PLAYER_STATE.PAUSED:
        this.shouldPauseAfterSeek = false;
        this.reportPlayback("paused");
        break;
      case YT_PLAYER_STATE.BUFFERING:
        this.reportPlayback("buffering");
        break;
      case YT_PLAYER_STATE.ENDED:
        this.reportPlayback("ended");
        break;
      case YT_PLAYER_STATE.CUED:
        this.handleVideoReady();
        this.updateDuration(this.player?.getDuration());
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

  protected override sendPlay(): void {
    this.player?.playVideo();
  }

  protected override sendPause(): void {
    this.player?.pauseVideo();
  }

  protected override sendSeek(seconds: number): void {
    const playerState = this.player?.getPlayerState();
    const isStarted =
      playerState === YT_PLAYER_STATE.PLAYING || playerState === YT_PLAYER_STATE.PAUSED;
    if (!isStarted && !this.shouldPlay) this.shouldPauseAfterSeek = true;
    this.player?.seekTo(seconds, true);
  }

  protected override sendMuted(muted: boolean): void {
    if (muted) this.player?.mute();
    else this.player?.unMute();
  }

  protected override sendVolume(volume: number): void {
    this.player?.setVolume(volume);
  }

  protected override readCurrentTime(): number | undefined {
    return this.player?.getCurrentTime();
  }
}

defineEmbedElement("youtube-video", YouTubeEmbedPlayer);
