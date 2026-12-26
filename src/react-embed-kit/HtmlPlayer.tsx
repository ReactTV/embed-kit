import React, { forwardRef, useEffect, useMemo, useRef } from "react";
import { mergeRefs } from "react-merge-refs";
import { AUDIO_EXTENSIONS } from "./constants.js";
import type { ReactEmbedKitProps } from "./ReactEmbedKit.js";

export type HtmlPlayerProps = Omit<ReactEmbedKitProps, "ref" | "src"> & { src: string };

const SEEK_TOLERANCE_SECONDS = 0.25;

/** Calls back once the element shows a frame, on `canplay` where the browser has no frame callback. */
const onNextFrame = (media: HTMLMediaElement, callback: () => void) => {
  if (media instanceof HTMLVideoElement && "requestVideoFrameCallback" in media) {
    media.requestVideoFrameCallback(callback);
  } else if (media.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
    callback();
  } else {
    media.addEventListener("canplay", callback, { once: true });
  }
};

const HtmlPlayer = forwardRef<HTMLMediaElement, HtmlPlayerProps>((props, ref) => {
  const {
    src,
    className,
    style,
    width,
    height,
    autoplay = false,
    playing = false,
    muted = false,
    volume,
    controls = false,
    startSeconds,
  } = props;
  const Media = AUDIO_EXTENSIONS.test(src) ? "audio" : "video";
  const mediaRef = useRef<HTMLMediaElement | null>(null);
  const mergedRef = useMemo(() => mergeRefs([mediaRef, ref]), [ref]);
  const getStartSecondsRef = useRef(props.getStartSeconds);
  getStartSecondsRef.current = props.getStartSeconds;

  const hasShownFrameRef = useRef(false);
  /** After src changes, skip one pause() so autoPlay is not undone while playing is still false. */
  const skipInitialPauseRef = useRef(false);
  useEffect(() => {
    skipInitialPauseRef.current = autoplay && !playing;
    hasShownFrameRef.current = false;
    // Only a new src starts over, so autoplay and playing are left out.
  }, [src]);

  const start = startSeconds && startSeconds >= 1 ? Math.floor(startSeconds) : undefined;
  useEffect(() => {
    const media = mediaRef.current;
    if (!media || start === undefined) return;

    // Resolved once, so the `canplay` retry doesn't seek again to a position that has moved on.
    let target: number | undefined;
    const seekToStart = () => {
      if (media.readyState === HTMLMediaElement.HAVE_NOTHING) return;

      target ??= getStartSecondsRef.current?.() ?? start;
      if (Math.abs(media.currentTime - target) >= SEEK_TOLERANCE_SECONDS) {
        media.currentTime = target;
      }
    };
    media.addEventListener("loadedmetadata", seekToStart);
    // Fallback when metadata is ready but the target time is not seekable yet.
    media.addEventListener("canplay", seekToStart, { once: true });
    seekToStart();

    return () => {
      media.removeEventListener("loadedmetadata", seekToStart);
      media.removeEventListener("canplay", seekToStart);
    };
  }, [src, start]);

  useEffect(() => {
    const media = mediaRef.current;
    if (!media) return;

    if (playing) {
      void media.play();
    } else if (!skipInitialPauseRef.current) {
      media.pause();
    }
    skipInitialPauseRef.current = false;
  }, [playing, autoplay, src]);

  useEffect(() => {
    const media = mediaRef.current;
    if (!media) return;

    if (volume !== undefined) media.volume = Math.max(0, Math.min(1, volume / 100));
    media.muted = muted;
  }, [volume, muted]);

  const handlePlaying = (event: React.SyntheticEvent<HTMLMediaElement>) => {
    props.onPlaying?.();
    if (hasShownFrameRef.current) return;

    onNextFrame(event.currentTarget, () => {
      if (hasShownFrameRef.current) return;
      hasShownFrameRef.current = true;
      props.onVisibleFrame?.();
    });
  };

  return (
    <Media
      ref={mergedRef as React.Ref<HTMLVideoElement & HTMLAudioElement>}
      src={src}
      className={className}
      style={style}
      {...(Media === "video" ? { width, height } : {})}
      autoPlay={autoplay}
      controls={controls}
      onLoadedMetadata={() => props.onCued?.()}
      onLoadedData={() => props.onReady?.()}
      onPlay={() => props.onPlay?.()}
      onPlaying={handlePlaying}
      onWaiting={() => props.onBuffering?.()}
      onPause={() => props.onPause?.()}
      onEnded={() => props.onEnded?.()}
      onVolumeChange={(event) => props.onVolumeChange?.(event.currentTarget.volume * 100)}
      onTimeUpdate={(event) => props.onProgress?.(event.currentTarget.currentTime)}
      onDurationChange={(event) => {
        const { duration } = event.currentTarget;
        if (Number.isFinite(duration)) props.onDurationChange?.(duration);
      }}
      onError={(event) => {
        const { error } = event.currentTarget;
        if (error) props.onError?.(error);
      }}
      onRateChange={(event) => props.onPlaybackRateChange?.(event.currentTarget.playbackRate)}
    />
  );
});

HtmlPlayer.displayName = "HtmlPlayer";

export default HtmlPlayer;
