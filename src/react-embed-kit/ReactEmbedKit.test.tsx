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

  blockAutoplay() {
    this.options.events?.onAutoplayBlocked?.({ target: this as never });
  }

  fail(code: number) {
    this.options.events?.onError?.({ data: code });
  }

  reportVolume(volume: number, muted: boolean) {
    this.listeners.onVolumeChange?.({ data: { volume, muted } });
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
    if (vi.isFakeTimers()) {
      await vi.advanceTimersByTimeAsync(0);
      return;
    }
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

const getElement = () => host.querySelector<HTMLVideoElement>("youtube-video")!;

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

describe("acting like a video element", () => {
  const playing = () => act(async () => latestPlayer().changeState(YT_PLAYER_STATE.PLAYING));

  it("reports a pause made in the player while it's asked to play, once", async () => {
    const callbacks = { onPlay: vi.fn(), onPause: vi.fn() };
    await render({ src: youTubeUrl("a"), ...callbacks });
    await playing();
    latestPlayer().changeState(YT_PLAYER_STATE.PAUSED);
    latestPlayer().changeState(YT_PLAYER_STATE.PAUSED);
    expect(callbacks.onPause).toHaveBeenCalledOnce();
    expect(getElement().paused).toBe(true);

    await playing();
    expect(callbacks.onPlay).toHaveBeenCalledTimes(2);
  });

  it("doesn't send a pause back to a player that paused itself", async () => {
    await render({ src: youTubeUrl("a") });
    await playing();
    latestPlayer().changeState(YT_PLAYER_STATE.PAUSED);
    await render({ src: youTubeUrl("a"), playing: false });

    expect(latestPlayer().pauseVideo).not.toHaveBeenCalled();
  });

  it("is ended and paused at the end, without a pause event", async () => {
    const callbacks = { onEnded: vi.fn(), onPause: vi.fn() };
    await render({ src: youTubeUrl("a"), ...callbacks });
    await playing();
    latestPlayer().changeState(YT_PLAYER_STATE.ENDED);

    expect(getElement()).toMatchObject({ ended: true, paused: true });
    expect(callbacks.onEnded).toHaveBeenCalledOnce();
    expect(callbacks.onPause).not.toHaveBeenCalled();
  });

  it("holds commands until the player is ready", async () => {
    FakeYouTubePlayer.isAutoReady = false;
    await render({ src: youTubeUrl("a"), playing: undefined, autoplay: false });
    const element = getElement();
    element.muted = false;
    element.volume = 0.4;
    element.currentTime = 25;
    void element.play();
    expect(element).toMatchObject({ muted: false, volume: 0.4, currentTime: 25, readyState: 0 });
    expect(latestPlayer().playVideo).not.toHaveBeenCalled();

    latestPlayer().becomeReady();
    expect(latestPlayer().unMute).toHaveBeenCalledOnce();
    expect(latestPlayer().setVolume).toHaveBeenLastCalledWith(40);
    expect(latestPlayer().seekTo).toHaveBeenCalledWith(25, true);
    expect(latestPlayer().playVideo).toHaveBeenCalledOnce();
    expect(element.readyState).toBeGreaterThan(0);
  });

  it("pauses a video that was paused while it loaded", async () => {
    FakeYouTubePlayer.isAutoReady = false;
    await render({ src: youTubeUrl("a") });
    getElement().pause();
    latestPlayer().becomeReady();

    expect(latestPlayer().pauseVideo).toHaveBeenCalledOnce();
    expect(latestPlayer().playVideo).not.toHaveBeenCalled();
  });

  it("starts a video set from code at the position and play state set with it", async () => {
    await render({ src: youTubeUrl("a"), playing: false });
    const element = getElement();
    element.src = youTubeUrl("b");
    element.currentTime = 80;
    void element.play();
    await settle();

    expect(latestPlayer().loadVideoById.mock.calls).toEqual([[id("b"), 80]]);
  });

  it("settles play() with what happened", async () => {
    await render({ src: youTubeUrl("a"), playing: undefined, autoplay: false });
    const blocked = getElement().play();
    latestPlayer().blockAutoplay();
    await expect(blocked).rejects.toMatchObject({ name: "NotAllowedError" });

    const interrupted = getElement().play();
    getElement().pause();
    await expect(interrupted).rejects.toMatchObject({ name: "AbortError" });

    const played = getElement().play();
    await playing();
    await expect(played).resolves.toBeUndefined();
  });

  it("sends one command for repeated play() calls, and none once it plays or has failed", async () => {
    await render({ src: youTubeUrl("a"), playing: undefined, autoplay: false });
    void getElement().play();
    void getElement().play();
    expect(latestPlayer().playVideo).toHaveBeenCalledOnce();

    await playing();
    void getElement().play();
    latestPlayer().fail(150);
    latestPlayer().changeState(YT_PLAYER_STATE.PAUSED);
    await expect(getElement().play()).rejects.toMatchObject({ name: "NotSupportedError" });
    expect(latestPlayer().playVideo).toHaveBeenCalledOnce();
  });

  it("stays paused when a video that hasn't started is moved", async () => {
    const onPlay = vi.fn();
    await render({ src: youTubeUrl("a"), playing: undefined, autoplay: false, onPlay });
    getElement().currentTime = 50;
    latestPlayer().changeState(YT_PLAYER_STATE.BUFFERING);
    getElement().currentTime = 60;
    await playing();
    expect(latestPlayer().pauseVideo).toHaveBeenCalledOnce();
    expect(onPlay).not.toHaveBeenCalled();

    latestPlayer().changeState(YT_PLAYER_STATE.PAUSED);
    void getElement().play();
    await playing();
    expect(onPlay).toHaveBeenCalledOnce();
  });

  it("uses 0-1 volume from code and 0-100 in callbacks", async () => {
    const callbacks = { onVolumeChange: vi.fn(), onMuteChange: vi.fn() };
    await render({ src: youTubeUrl("a"), volume: 20, ...callbacks });
    latestPlayer().reportVolume(65, false);

    expect(getElement()).toMatchObject({ volume: 0.65, muted: false });
    expect(callbacks.onVolumeChange).toHaveBeenLastCalledWith(65);
    expect(callbacks.onMuteChange).toHaveBeenLastCalledWith(false);
    expect(() => {
      getElement().volume = 40;
    }).toThrow();
  });

  it("fires the standard events", async () => {
    await render({ src: youTubeUrl("a") });
    const fired: string[] = [];
    ["play", "playing", "pause", "waiting", "ended", "timeupdate", "durationchange"].forEach(
      (name) => getElement().addEventListener(name, () => fired.push(name))
    );
    await playing();
    latestPlayer().reportProgress(5);
    latestPlayer().changeState(YT_PLAYER_STATE.BUFFERING);
    latestPlayer().changeState(YT_PLAYER_STATE.PAUSED);
    latestPlayer().changeState(YT_PLAYER_STATE.ENDED);

    expect(fired).toEqual(["play", "playing", "timeupdate", "waiting", "pause", "ended"]);
  });

  it("keeps a bare muted attribute", () => {
    const element = document.createElement("youtube-video") as HTMLVideoElement;
    element.setAttribute("muted", "");
    expect(element.muted).toBe(true);
  });
});

describe("errors", () => {
  it("gives YouTube errors a reason and keeps their code", async () => {
    const onError = vi.fn();
    await render({ src: youTubeUrl("a"), onError });
    latestPlayer().fail(150);

    expect(onError).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ code: 150, reason: "embedDisabled" })
    );
    expect(getElement().error).toMatchObject({ code: 150 });
  });

  it("reports a provider script that can't load", async () => {
    const onError = vi.fn();
    delete window.Vimeo;
    const append = vi.spyOn(document.head, "appendChild").mockImplementation((node) => {
      queueMicrotask(() => (node as unknown as HTMLScriptElement).onerror?.("blocked"));
      return node;
    });
    await render({ src: "https://vimeo.com/123", onError });
    append.mockRestore();

    expect(onError).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ reason: "network" }));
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
    const callbacks = {
      onProgress: vi.fn(),
      onVolumeChange: vi.fn(),
      onPlaying: vi.fn(),
      onPause: vi.fn(),
    };
    await render({ src: "https://www.twitch.tv/somebody", ...callbacks });
    const sendMessage = (data: object) =>
      window.dispatchEvent(
        new MessageEvent("message", {
          source: getIframe()!.contentWindow as never,
          origin: "https://player.twitch.tv",
          data,
        })
      );
    const sendState = (playback: string, muted = false) =>
      sendMessage({
        namespace: "twitch-embed-player-proxy",
        eventName: "UPDATE_STATE",
        params: { playback, currentTime: 12, volume: 0.55, muted },
      });
    sendMessage({ namespace: "twitch-embed", eventName: "ready", params: {} });
    sendState("Playing", true);
    expect(callbacks.onVolumeChange).not.toHaveBeenCalled();
    sendState("Playing");
    sendState("Paused");

    expect(callbacks.onProgress).toHaveBeenLastCalledWith(12);
    expect(callbacks.onVolumeChange).toHaveBeenCalledWith(55);
    expect(callbacks.onPlaying).toHaveBeenCalledOnce();
    expect(callbacks.onPause).toHaveBeenCalledOnce();
  });

  it("starts Vimeo at the start position", async () => {
    window.Vimeo = {
      Player: class {
        on = vi.fn();
        ready = vi.fn(async () => {});
        play = vi.fn(async () => {});
        pause = vi.fn(async () => {});
        getPaused = vi.fn(async () => false);
        setMuted = vi.fn();
        setVolume = vi.fn();
        destroy = vi.fn(async () => {});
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

describe("screens", () => {
  const SCREEN = "screen?seconds=60";
  const getScreen = () => host.querySelector<HTMLVideoElement>("screen-video")!;
  const wait = (seconds: number) =>
    act(async () => {
      await vi.advanceTimersByTimeAsync(seconds * 1000);
    });

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("plays its children for its length, then ends once", async () => {
    const callbacks = { onDurationChange: vi.fn(), onEnded: vi.fn(), onPause: vi.fn() };
    await render({ src: SCREEN, children: <p>Back soon</p>, ...callbacks });
    expect(getScreen().textContent).toBe("Back soon");
    expect(getScreen().shadowRoot!.querySelector("slot")).not.toBeNull();
    expect(callbacks.onDurationChange).toHaveBeenCalledExactlyOnceWith(60);

    await wait(59.9);
    expect(callbacks.onEnded).not.toHaveBeenCalled();
    await wait(0.1);
    expect(getScreen()).toMatchObject({ currentTime: 60, ended: true, paused: true });

    await wait(60);
    expect(callbacks.onEnded).toHaveBeenCalledOnce();
    expect(callbacks.onPause).not.toHaveBeenCalled();
  });

  it("is ready, then plays, then shows", async () => {
    const order: string[] = [];
    await render({
      src: SCREEN,
      onReady: () => order.push("ready"),
      onVisibleFrame: () => order.push("visible"),
      onPlay: () => order.push("play"),
    });

    expect(order).toEqual(["ready", "play", "visible"]);
  });

  it("holds at its start position, with its children mounted, until it's played", async () => {
    const callbacks = { onReady: vi.fn(), onPlaying: vi.fn(), onVisibleFrame: vi.fn() };
    const props = { src: SCREEN, autoplay: false, startSeconds: 20, ...callbacks };
    await render({ ...props, playing: false, children: <p>Loading</p> });
    await wait(5);
    expect(callbacks.onReady).toHaveBeenCalledOnce();
    expect(callbacks.onPlaying).not.toHaveBeenCalled();
    expect(callbacks.onVisibleFrame).not.toHaveBeenCalled();
    expect(getScreen()).toMatchObject({ currentTime: 20, paused: true, textContent: "Loading" });

    await render({ ...props, playing: true, children: <p>Sunny</p> });
    await wait(5);
    expect(callbacks.onPlaying).toHaveBeenCalledOnce();
    expect(callbacks.onVisibleFrame).toHaveBeenCalledOnce();
    expect(getScreen()).toMatchObject({ currentTime: 25, textContent: "Sunny" });
  });

  it("starts at the live start position", async () => {
    const onEnded = vi.fn();
    await render({ src: SCREEN, startSeconds: 40, getStartSeconds: () => 45.5, onEnded });
    expect(getScreen().currentTime).toBe(45.5);

    await wait(14.5);
    expect(onEnded).toHaveBeenCalledOnce();
  });

  it("ends straight away when it starts past the end", async () => {
    const onEnded = vi.fn();
    await render({ src: SCREEN, startSeconds: 90, onEnded });

    expect(onEnded).toHaveBeenCalledOnce();
    expect(getScreen().currentTime).toBe(60);
  });

  it("holds its position while paused", async () => {
    const onPause = vi.fn();
    await render({ src: SCREEN, onPause });
    await wait(10);
    await render({ src: SCREEN, onPause, playing: false });
    await wait(100);
    expect(onPause).toHaveBeenCalledOnce();
    expect(getScreen()).toMatchObject({ currentTime: 10, paused: true });

    await render({ src: SCREEN, onPause });
    await wait(5);
    expect(getScreen().currentTime).toBe(15);
  });

  it("waits to be played", async () => {
    await render({ src: SCREEN, autoplay: false, playing: false });
    await wait(5);
    expect(getScreen()).toMatchObject({ currentTime: 0, paused: true });

    const played = getScreen().play();
    await wait(5);
    await expect(played).resolves.toBeUndefined();
    expect(getScreen().currentTime).toBe(5);
  });

  it("stays paused when it's paused right after play", async () => {
    await render({ src: SCREEN, autoplay: false, playing: false });
    const played = getScreen().play();
    getScreen().pause();
    await expect(played).rejects.toMatchObject({ name: "AbortError" });

    await wait(5);
    expect(getScreen()).toMatchObject({ currentTime: 0, paused: true });
  });

  it("moves when it's seeked, playing or paused", async () => {
    const callbacks = { onEnded: vi.fn(), onProgress: vi.fn() };
    await render({ src: SCREEN, ...callbacks });
    getScreen().currentTime = 50;
    await wait(5);
    expect(getScreen().currentTime).toBe(55);

    getScreen().pause();
    getScreen().currentTime = 20;
    expect(callbacks.onProgress).toHaveBeenLastCalledWith(20);
    await wait(5);
    expect(getScreen().currentTime).toBe(20);

    void getScreen().play();
    await wait(1);
    getScreen().currentTime = 500;
    expect(getScreen().currentTime).toBe(60);
    expect(callbacks.onEnded).toHaveBeenCalledOnce();
  });

  it("starts over when it's played after the end, or carries on from a seek", async () => {
    const onEnded = vi.fn();
    await render({ src: SCREEN, onEnded });
    await wait(60);
    void getScreen().play();
    await wait(10);
    expect(getScreen()).toMatchObject({ currentTime: 10, ended: false, paused: false });

    await wait(50);
    expect(onEnded).toHaveBeenCalledTimes(2);
    getScreen().currentTime = 30;
    void getScreen().play();
    await wait(1);
    expect(getScreen().currentTime).toBe(31);
  });

  it("can be paused from a progress callback", async () => {
    const onEnded = vi.fn();
    const onProgress = vi.fn((seconds: number) => {
      if (seconds >= 10) getScreen().pause();
    });
    await render({ src: SCREEN, onProgress, onEnded });
    await wait(100);

    expect(getScreen()).toMatchObject({ currentTime: 10, paused: true });
    expect(onEnded).not.toHaveBeenCalled();
  });

  it("keeps time when the browser holds its timers back", async () => {
    const onEnded = vi.fn();
    await render({ src: SCREEN, onEnded });
    const now = performance.now();
    vi.spyOn(performance, "now").mockReturnValue(now + 45_000);
    expect(getScreen().currentTime).toBe(45);

    vi.spyOn(performance, "now").mockReturnValue(now + 300_000);
    await wait(1);
    expect(getScreen().currentTime).toBe(60);
    expect(onEnded).toHaveBeenCalledOnce();
  });

  it("starts the next screen from the beginning, and keeps its children mounted", async () => {
    const onEnded = vi.fn();
    const children = <input />;
    await render({ src: SCREEN, onEnded, children });
    const input = host.querySelector("input");
    await wait(30);
    await render({ src: "screen?seconds=90", onEnded, children });
    expect(getScreen()).toMatchObject({ currentTime: 0, duration: 90, paused: false });
    expect(host.querySelector("input")).toBe(input);

    await wait(89);
    expect(onEnded).not.toHaveBeenCalled();
    await wait(1);
    expect(onEnded).toHaveBeenCalledOnce();
  });

  it("stops its clock when it's removed", async () => {
    const callbacks = { onEnded: vi.fn(), onProgress: vi.fn() };
    await render({ src: SCREEN, ...callbacks });
    await act(async () => root.unmount());
    root = createRoot(host);

    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(["screen", "screen?seconds=", "screen?seconds=0", "screen?seconds=-5"])(
    "reports %s as unsupported",
    async (src) => {
      const onError = vi.fn();
      await render({ src, onError });

      expect(onError).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ reason: "unsupported" })
      );
    }
  );

  it("only gives children to screens", async () => {
    await render({ src: youTubeUrl("a"), children: <p>Back soon</p> });

    expect(host.textContent).toBe("");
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

  it("starts files at a live position with no start time, and reports mute changes", async () => {
    const onMuteChange = vi.fn();
    await render({ src: "https://example.com/a.mp4", getStartSeconds: () => 12, onMuteChange });
    const video = host.querySelector("video")!;
    Object.defineProperty(video, "readyState", { value: 1 });
    video.dispatchEvent(new Event("loadedmetadata"));
    expect(video.currentTime).toBe(12);

    video.muted = false;
    video.dispatchEvent(new Event("volumechange"));
    expect(onMuteChange).toHaveBeenLastCalledWith(false);
  });

  it("reports a URL no provider plays", async () => {
    const onError = vi.fn();
    await render({ src: "https://example.com/page", onError });

    expect(onError).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ reason: "unsupported" })
    );
  });

  it("points the ref at the player", async () => {
    const playerRef = React.createRef<HTMLVideoElement | null>();
    await render({ src: youTubeUrl("a"), playerRef });
    playerRef.current!.currentTime = 77;

    expect(latestPlayer().seekTo).toHaveBeenCalledWith(77, true);
  });
});
