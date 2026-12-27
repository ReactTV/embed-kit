import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { mergeRefs } from "react-merge-refs";
import type { EmbedVideoElement, TProviderConfig } from "../elements/_base/EmbedVideoElement.js";
import { createPlayerError } from "../elements/_base/createPlayerError.js";
import type { EmbedPlayerRef, IDispatchedEventCallbacks } from "../elements/_base/player.types.js";
import { isMediaFileUrl } from "./constants.js";
import HtmlPlayer from "./HtmlPlayer.js";
import { EMBED_TAG, getProviderForUrl } from "./providers.js";

const DEFAULT_TICK_RATE_MS = 100;

const PLAYER_EVENTS = [
  "onReady",
  "onPlay",
  "onPlaying",
  "onPause",
  "onBuffering",
  "onEnded",
  "onError",
  "onProgress",
  "onDurationChange",
  "onVolumeChange",
  "onMuteChange",
  "onPlaybackRateChange",
  "onPlaybackQualityChange",
  "onCued",
  "onVisibleFrame",
] as const satisfies (keyof IDispatchedEventCallbacks)[];

export type ReactEmbedKitProps = IDispatchedEventCallbacks & {
  src?: string;
  /** What a screen (`screen?seconds=60`) shows. Other sources ignore it. */
  children?: React.ReactNode;
  width?: number;
  height?: number;
  className?: string;
  style?: React.CSSProperties;
  autoplay?: boolean;
  playing?: boolean;
  muted?: boolean;
  /** 0-100. */
  volume?: number;
  /** Where to start; a new value loads the video again from there. */
  startSeconds?: number;
  /**
   * The start position right now, read when the player is created. Use it with `startSeconds` for
   * live timelines, so the time spent loading isn't lost. A new function never causes a load.
   */
  getStartSeconds?: () => number | undefined;
  controls?: boolean;
  captions?: boolean;
  annotations?: boolean;
  config?: {
    youtube?: TProviderConfig;
    vimeo?: TProviderConfig;
  };
  playerRef?: React.Ref<EmbedPlayerRef>;
  /** Called every `tickRate` ms (100 by default) while a player is mounted. */
  onTick?: () => void;
  tickRate?: number;
};

const setAttribute = (
  element: HTMLElement,
  name: string,
  value: string | number | boolean | undefined
) => {
  if (value === undefined) {
    element.removeAttribute(name);
  } else if (element.getAttribute(name) !== String(value)) {
    element.setAttribute(name, String(value));
  }
};

const serializeConfig = (config: TProviderConfig | undefined) =>
  config && Object.keys(config).length > 0 ? JSON.stringify(config) : undefined;

export function ReactEmbedKit(props: ReactEmbedKitProps): React.ReactElement {
  const {
    src = "",
    children,
    height,
    className,
    style,
    autoplay = false,
    playing,
    muted = false,
    volume,
    startSeconds,
    controls = true,
    captions = false,
    annotations = false,
    config,
    playerRef,
    onTick,
    tickRate = DEFAULT_TICK_RATE_MS,
  } = props;

  const latestProps = useRef(props);
  useLayoutEffect(() => {
    latestProps.current = props;
  });

  // The players extend HTMLElement, so they can only be imported in the browser.
  const [isReady, setIsReady] = useState(false);
  useEffect(() => {
    import("./registerEmbedElements.js")
      .then(() => setIsReady(true))
      .catch((error) => {
        latestProps.current.onError?.(createPlayerError("network", String(error)));
      });
  }, []);

  const isMediaFile = isMediaFileUrl(src);
  const tagName = isMediaFile ? undefined : getProviderForUrl(src)?.tagName;
  const isUnsupported = isReady && src !== "" && !isMediaFile && !tagName;
  useEffect(() => {
    if (!isUnsupported) return;
    latestProps.current.onError?.(createPlayerError("unsupported", `No player for ${src}`));
  }, [isUnsupported, src]);

  const isTicking = isReady && src !== "" && Boolean(onTick) && tickRate > 0;
  useEffect(() => {
    if (!isTicking) return;

    const intervalId = setInterval(() => latestProps.current.onTick?.(), tickRate);
    return () => clearInterval(intervalId);
  }, [isTicking, tickRate, src]);

  const [element, setElement] = useState<EmbedVideoElement | null>(null);
  const elementRef = useMemo(
    () => mergeRefs([setElement, playerRef as React.Ref<unknown> | undefined]),
    [playerRef]
  );

  const start = startSeconds && startSeconds >= 1 ? Math.floor(startSeconds) : undefined;
  const youtubeConfig = serializeConfig(config?.youtube);
  const vimeoConfig = serializeConfig(config?.vimeo);
  useLayoutEffect(() => {
    if (!element || !tagName) return;

    // eslint-disable-next-line no-param-reassign -- the element reads it when it creates its player
    element.getStartSeconds = () => latestProps.current.getStartSeconds?.();
    setAttribute(element, "autoplay", autoplay);
    setAttribute(element, "muted", muted);
    setAttribute(element, "playing", playing);
    setAttribute(element, "captions", captions);
    setAttribute(element, "annotations", annotations);
    setAttribute(element, "controls", controls);
    setAttribute(element, "volume", volume);
    setAttribute(element, "youtube", youtubeConfig);
    setAttribute(element, "vimeo", vimeoConfig);
    setAttribute(element, "start", start);
    setAttribute(element, "src", src);
  }, [
    element,
    tagName,
    autoplay,
    muted,
    playing,
    captions,
    annotations,
    controls,
    volume,
    youtubeConfig,
    vimeoConfig,
    start,
    src,
  ]);

  // In the layout phase, so nothing the first load reports is missed.
  useLayoutEffect(() => {
    if (!element) return;

    const listeners = PLAYER_EVENTS.map((name) => {
      const listener = (event: Event) => {
        const callback = latestProps.current[name] as ((detail?: unknown) => void) | undefined;
        const { detail } = event as CustomEvent;
        if (detail === null || detail === undefined) callback?.();
        else callback?.(detail);
      };
      element.addEventListener(name, listener);
      return () => element.removeEventListener(name, listener);
    });
    return () => listeners.forEach((removeListener) => removeListener());
  }, [element]);

  if (!isReady || !src) return <div />;

  if (isMediaFile) {
    return <HtmlPlayer {...props} src={src} ref={playerRef as React.Ref<HTMLMediaElement>} />;
  }

  return (
    <div
      className={className}
      style={{
        position: "relative",
        width: "100%",
        ...(height != null ? { height } : {}),
        ...style,
      }}
    >
      {tagName &&
        React.createElement(
          tagName,
          {
            ref: elementRef,
            style: { display: "block", width: "100%", height: "100%" },
          },
          tagName === EMBED_TAG.SCREEN ? children : undefined
        )}
    </div>
  );
}
