// @vitest-environment happy-dom
// @vitest-environment-options { "settings": { "disableIframePageLoading": true, "handleDisabledFileLoadingAsSuccess": true } }
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { YT_PLAYER_STATE, type YTOptions } from "../elements/youtube/player.types.js";
import { ReactEmbedKit, type ReactEmbedKitProps } from "./ReactEmbedKit.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const youTubeUrl = (letter: string) => `https://www.youtube.com/watch?v=${letter.repeat(11)}`;
const id = (letter: string) => letter.repeat(11);

class FakeYouTubePlayer {
  static created: FakeYouTubePlayer[] = [];

  static isAutoReady = true;

  listeners: Record<string, (event: { data: unknown }) => void> = {};

  state: number = YT_PLAYER_STATE.UNSTARTED;

  loadVideoById = vi.fn();

  cueVideoById = vi.fn();

  playVideo = vi.fn();

  pauseVideo = vi.fn();

  seekTo = vi.fn();

  mute = vi.fn();

  unMute = vi.fn();

  setVolume = vi.fn();

  unloadModule = vi.fn();

  destroy = vi.fn();

  getPlayerState = () => this.state;

  getCurrentTime = () => 1;

  getDuration = () => 100;

  getVideoLoadedFraction = () => 1;

  constructor(
    _element: HTMLElement,
    public options: YTOptions
  ) {
    FakeYouTubePlayer.created.push(this);
    if (FakeYouTubePlayer.isAutoReady) queueMicrotask(() => this.becomeReady());
  }

  becomeReady() {
    this.options.events?.onReady?.({ target: this as never });
  }

  addEventListener(name: string, listener: (event: { data: unknown }) => void) {
    this.listeners[name] = listener;
  }

  changeState(state: number) {
    this.state = state;
    this.options.events?.onStateChange?.({ data: state });
  }

  reportProgress(seconds: number) {
    this.listeners.onVideoProgress?.({ data: seconds });
  }
}

let root: Root;
let host: HTMLElement;

const settle = () =>
  act(async () => {
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
  });

const render = async (props: ReactEmbedKitProps) => {
  await act(async () => {
    root.render(<ReactEmbedKit autoplay muted playing controls={false} volume={0} {...props} />);
  });
  await settle();
};

const latestPlayer = () => FakeYouTubePlayer.created.at(-1)!;

const getIframe = () =>
  host
    .querySelector("twitch-video, tiktok-video, vimeo-video")
    ?.shadowRoot?.querySelector("iframe");

beforeEach(async () => {
  FakeYouTubePlayer.created = [];
  FakeYouTubePlayer.isAutoReady = true;
  window.YT = { Player: FakeYouTubePlayer as never, PlayerState: YT_PLAYER_STATE };
  await import("./registerEmbedElements.js");
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

describe("YouTube", () => {
  it("creates one player at the start position", async () => {
    await render({ src: youTubeUrl("a"), startSeconds: 600.9 });

    expect(FakeYouTubePlayer.created).toHaveLength(1);
    expect(latestPlayer().options.videoId).toBe(id("a"));
    expect(latestPlayer().options.playerVars).toMatchObject({ start: 600, mute: 1, autoplay: 1 });
  });

  it("keeps its player when the video and the start position change together", async () => {
    await render({ src: youTubeUrl("a"), startSeconds: 600 });
    await render({ src: youTubeUrl("b"), startSeconds: 0 });
    await render({ src: youTubeUrl("c"), startSeconds: 300 });

    expect(FakeYouTubePlayer.created).toHaveLength(1);
    expect(latestPlayer().destroy).not.toHaveBeenCalled();
    expect(latestPlayer().loadVideoById.mock.calls).toEqual([
      [id("b"), undefined],
      [id("c"), 300],
    ]);
  });

  it("keeps its player when only the start position changes", async () => {
    await render({ src: youTubeUrl("a"), startSeconds: 600 });
    await render({ src: youTubeUrl("a"), startSeconds: 20 });

    expect(FakeYouTubePlayer.created).toHaveLength(1);
    expect(latestPlayer().loadVideoById.mock.calls).toEqual([[id("a"), 20]]);
  });

  it("creates a new player when a setting fixed at creation changes", async () => {
    await render({ src: youTubeUrl("a") });
    await render({ src: youTubeUrl("a"), controls: true });

    expect(FakeYouTubePlayer.created).toHaveLength(2);
    expect(FakeYouTubePlayer.created[0]!.destroy).toHaveBeenCalledOnce();
    expect(latestPlayer().options.playerVars).toMatchObject({ controls: 1 });
  });

  it("creates a new player to turn captions on, but not to turn them off", async () => {
    await render({ src: youTubeUrl("a") });
    await render({ src: youTubeUrl("a"), captions: true });
    expect(FakeYouTubePlayer.created).toHaveLength(2);

    await render({ src: youTubeUrl("a"), captions: false });
    expect(FakeYouTubePlayer.created).toHaveLength(2);
    expect(latestPlayer().unloadModule).toHaveBeenCalledWith("captions");
  });

  it("cues the next video instead of playing it while paused", async () => {
    await render({ src: youTubeUrl("a") });
    await render({ src: youTubeUrl("b"), playing: false });

    expect(latestPlayer().loadVideoById).not.toHaveBeenCalled();
    expect(latestPlayer().cueVideoById).toHaveBeenCalledWith(id("b"), undefined);
  });

  it("drops a video that is replaced before its player is ready", async () => {
    FakeYouTubePlayer.isAutoReady = false;
    const onReady = vi.fn();
    await render({ src: youTubeUrl("a"), onReady });
    await render({ src: youTubeUrl("b"), onReady });
    FakeYouTubePlayer.created[0]!.becomeReady();
    expect(onReady).not.toHaveBeenCalled();

    latestPlayer().becomeReady();
    expect(onReady).toHaveBeenCalledOnce();
    expect(latestPlayer().options.videoId).toBe(id("b"));
  });

  it("reads the live start position when it loads, without loading again when the function changes", async () => {
    let position = 100;
    await render({ src: youTubeUrl("a"), startSeconds: 90, getStartSeconds: () => position });
    expect(latestPlayer().options.playerVars).toMatchObject({ start: 100 });

    position = 250.5;
    await render({ src: youTubeUrl("a"), startSeconds: 90, getStartSeconds: () => position });
    expect(latestPlayer().loadVideoById).not.toHaveBeenCalled();

    await render({ src: youTubeUrl("b"), startSeconds: 240, getStartSeconds: () => position });
    expect(latestPlayer().loadVideoById.mock.calls).toEqual([[id("b"), 250.5]]);
  });

  it("ignores the old video's progress, pause and end until the new one plays", async () => {
    const callbacks = { onProgress: vi.fn(), onPause: vi.fn(), onEnded: vi.fn() };
    await render({ src: youTubeUrl("a"), ...callbacks });
    latestPlayer().changeState(YT_PLAYER_STATE.PLAYING);
    latestPlayer().reportProgress(50);
    expect(callbacks.onProgress).toHaveBeenLastCalledWith(50);

    await render({ src: youTubeUrl("b"), startSeconds: 300, ...callbacks });
    latestPlayer().reportProgress(51);
    latestPlayer().changeState(YT_PLAYER_STATE.PAUSED);
    latestPlayer().changeState(YT_PLAYER_STATE.ENDED);
    expect(callbacks.onProgress).toHaveBeenCalledOnce();
    expect(callbacks.onPause).not.toHaveBeenCalled();
    expect(callbacks.onEnded).not.toHaveBeenCalled();

    latestPlayer().changeState(YT_PLAYER_STATE.PLAYING);
    latestPlayer().reportProgress(301);
    latestPlayer().changeState(YT_PLAYER_STATE.ENDED);
    expect(callbacks.onProgress).toHaveBeenLastCalledWith(301);
    expect(callbacks.onEnded).toHaveBeenCalledOnce();
  });

  it("reports a visible frame once per video", async () => {
    const onVisibleFrame = vi.fn();
    await render({ src: youTubeUrl("a"), onVisibleFrame });
    latestPlayer().changeState(YT_PLAYER_STATE.PLAYING);
    latestPlayer().changeState(YT_PLAYER_STATE.PLAYING);
    expect(onVisibleFrame).toHaveBeenCalledOnce();

    await render({ src: youTubeUrl("b"), onVisibleFrame });
    latestPlayer().changeState(YT_PLAYER_STATE.PLAYING);
    expect(onVisibleFrame).toHaveBeenCalledTimes(2);
  });

  it("sends mute, volume and play changes to its player", async () => {
    await render({ src: youTubeUrl("a") });
    await render({ src: youTubeUrl("a"), muted: false, volume: 40, playing: false });

    expect(latestPlayer().unMute).toHaveBeenCalledOnce();
    expect(latestPlayer().setVolume).toHaveBeenLastCalledWith(40);
    expect(latestPlayer().pauseVideo).toHaveBeenCalledOnce();
  });

  it("doesn't pause an autoplaying video that mounts with playing off", async () => {
    await render({ src: youTubeUrl("a"), playing: false });

    expect(latestPlayer().pauseVideo).not.toHaveBeenCalled();
  });

  it("destroys its player on unmount", async () => {
    await render({ src: youTubeUrl("a") });
    await act(async () => root.unmount());
    root = createRoot(host);

    expect(latestPlayer().destroy).toHaveBeenCalledOnce();
  });
});

describe("iframe providers", () => {
  it("creates one Twitch frame per video, muted and at the start position", async () => {
    const createElement = vi.spyOn(document, "createElement");
    const countIframes = () => createElement.mock.calls.filter(([tag]) => tag === "iframe").length;
    await render({ src: "https://www.twitch.tv/videos/111", startSeconds: 3725 });
    expect(countIframes()).toBe(1);
    expect(getIframe()!.src).toContain("video=111&time=1h2m5s");
    expect(getIframe()!.src).toContain("muted=true");
    expect(getIframe()!.allow).toContain("autoplay");

    await render({ src: "https://www.twitch.tv/videos/222", startSeconds: 50 });
    expect(countIframes()).toBe(2);
    expect(getIframe()!.src).toContain("video=222&time=0h0m50s");
    createElement.mockRestore();
  });

  it("reports Twitch playback", async () => {
    const callbacks = { onProgress: vi.fn(), onVolumeChange: vi.fn(), onPause: vi.fn() };
    await render({ src: "https://www.twitch.tv/somebody", ...callbacks });
    const sendState = (playback: string) =>
      window.dispatchEvent(
        new MessageEvent("message", {
          source: getIframe()!.contentWindow as never,
          origin: "https://player.twitch.tv",
          data: {
            namespace: "twitch-embed-player-proxy",
            eventName: "UPDATE_STATE",
            params: { playback, currentTime: 12, volume: 0.55, muted: true },
          },
        })
      );
    sendState("Playing");
    sendState("Paused");

    expect(callbacks.onProgress).toHaveBeenLastCalledWith(12);
    expect(callbacks.onVolumeChange).toHaveBeenCalledWith(55);
    expect(callbacks.onPause).toHaveBeenCalledOnce();
  });

  it("starts Vimeo at the start position", async () => {
    window.Vimeo = {
      Player: class {
        on = vi.fn();
        play = vi.fn();
        pause = vi.fn();
        setMuted = vi.fn();
        setVolume = vi.fn();
        destroy = vi.fn();
      } as never,
    };
    await render({ src: "https://vimeo.com/123", startSeconds: 42 });

    expect(getIframe()!.src).toMatch(/video\/123\?.*#t=42s$/);
  });

  it("starts Dailymotion at the live start position", async () => {
    const player = {
      on: vi.fn(),
      destroy: vi.fn(),
      play: vi.fn(),
      pause: vi.fn(),
      setMute: vi.fn(),
    };
    const createPlayer = vi.fn(async () => player);
    window.dailymotion = { createPlayer, events: {} } as never;
    await render({
      src: "https://www.dailymotion.com/video/x1",
      startSeconds: 10,
      getStartSeconds: () => 12.7,
    });

    expect(createPlayer).toHaveBeenCalledExactlyOnceWith(expect.any(String), {
      video: "x1",
      params: { autoplay: true, controls: false, startTime: 12 },
    });
  });

  it("swaps the element when the provider changes", async () => {
    await render({ src: youTubeUrl("a") });
    await render({ src: "https://www.tiktok.com/player/v1/99" });

    expect(latestPlayer().destroy).toHaveBeenCalledOnce();
    expect(getIframe()!.src).toContain("/player/v1/99?controls=0&autoplay=1");
  });
});

describe("ReactEmbedKit", () => {
  it("plays media files in a video element from the live start position", async () => {
    await render({
      src: "https://example.com/a.mp4",
      startSeconds: 30,
      getStartSeconds: () => 33,
    });
    const video = host.querySelector("video")!;
    Object.defineProperty(video, "readyState", { value: 1 });
    video.dispatchEvent(new Event("loadedmetadata"));

    expect(video.currentTime).toBe(33);
  });

  it("reports a URL no provider plays", async () => {
    const onUnsupportedUrl = vi.fn();
    await render({ src: "https://example.com/page", onUnsupportedUrl });

    expect(onUnsupportedUrl).toHaveBeenCalledExactlyOnceWith("https://example.com/page");
  });

  it("points the ref at the player", async () => {
    const playerRef = React.createRef<HTMLVideoElement | null>();
    await render({ src: youTubeUrl("a"), playerRef });
    playerRef.current!.currentTime = 77;

    expect(latestPlayer().seekTo).toHaveBeenCalledWith(77, true);
  });
});
