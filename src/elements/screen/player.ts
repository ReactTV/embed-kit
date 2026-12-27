import { createPlayerError, defineEmbedElement, EmbedVideoElement } from "../_base/index.js";
import { REGEX_SCREEN } from "./constants.js";

const PROGRESS_INTERVAL_MS = 250;

/** Plays its own children for a set length, with a clock in place of a video. */
class ScreenPlayer extends EmbedVideoElement {
  /** The position when the clock last started, stopped or moved. */
  private position = 0;

  /** When the clock started from `position`; undefined while it's stopped. */
  private startedAt: number | undefined;

  private timerId: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    super();
    this.embedContainer.appendChild(document.createElement("slot"));
  }

  protected override open(src: string): void {
    const seconds = Number(src.match(REGEX_SCREEN)?.[1]);
    if (!(seconds > 0)) throw createPlayerError("unsupported", "Not a screen with a length");

    this.updateDuration(seconds);
    this.position = this.clampToLength(this.takeStartSeconds() ?? 0);
    this.handlePlayerReady();
    this.emitVisibleFrameOnce();
  }

  protected override unload(): void {
    super.unload();
    this.stopClock();
    this.position = 0;
  }

  private clampToLength(seconds: number): number {
    return Math.max(0, Math.min(seconds, this.duration));
  }

  private stopClock(): void {
    this.position = this.readCurrentTime();
    this.startedAt = undefined;
    clearTimeout(this.timerId);
  }

  /** Reports the position, then waits for the next report or the end, whichever is sooner. */
  private tick(): void {
    clearTimeout(this.timerId);
    const position = this.readCurrentTime();
    this.updateTime(position);
    // A listener may have paused or moved it.
    if (this.startedAt === undefined) return;

    const remainingMs = (this.duration - this.readCurrentTime()) * 1000;
    if (remainingMs <= 0) {
      this.stopClock();
      this.reportPlayback("ended");
      return;
    }
    clearTimeout(this.timerId);
    this.timerId = setTimeout(() => this.tick(), Math.min(PROGRESS_INTERVAL_MS, remainingMs));
  }

  /** Starts a moment later, like a real player, so `onReady` always comes before `onPlay`. */
  protected override async sendPlay(): Promise<void> {
    const { loadId } = this;
    await Promise.resolve();
    if (loadId !== this.loadId || !this.shouldPlay || this.startedAt !== undefined) return;

    if (this.ended) this.position = 0;
    this.startedAt = performance.now();
    this.reportPlayback("playing");
    this.tick();
  }

  protected override sendPause(): void {
    this.stopClock();
    this.reportPlayback("paused");
  }

  protected override sendSeek(seconds: number): void {
    this.position = this.clampToLength(seconds);
    if (this.startedAt === undefined) {
      this.updateTime(this.position);
    } else {
      this.startedAt = performance.now();
      this.tick();
    }
  }

  /** Measured, not counted: browsers slow timers down in background tabs. */
  protected override readCurrentTime(): number {
    if (this.startedAt === undefined) return this.position;
    return this.clampToLength(this.position + (performance.now() - this.startedAt) / 1000);
  }
}

defineEmbedElement("screen-video", ScreenPlayer);
