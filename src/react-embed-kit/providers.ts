import * as dailymotion from "../elements/dailymotion/constants.js";
import * as screen from "../elements/screen/constants.js";
import * as tiktok from "../elements/tiktok/constants.js";
import * as twitch from "../elements/twitch/constants.js";
import * as vimeo from "../elements/vimeo/constants.js";
import * as youtube from "../elements/youtube/constants.js";

export const EMBED_TAG = {
  YOUTUBE: "youtube-video",
  TWITCH: "twitch-video",
  TIKTOK: "tiktok-video",
  DAILYMOTION: "dailymotion-video",
  VIMEO: "vimeo-video",
  SCREEN: "screen-video",
} as const;

export type EmbedTagName = (typeof EMBED_TAG)[keyof typeof EMBED_TAG];

export interface ResolvedEmbed {
  tagName: EmbedTagName;
  url: string;
}

/** Checked in order; the first provider with a matching pattern wins. */
const PROVIDER_PATTERNS: [EmbedTagName, RegExp[]][] = [
  [EMBED_TAG.YOUTUBE, [youtube.REGEX_WATCH, youtube.REGEX_SHORT, youtube.REGEX_EMBED]],
  [
    EMBED_TAG.TWITCH,
    [twitch.REGEX_VIDEO, twitch.REGEX_CLIPS_HOST, twitch.REGEX_CLIP, twitch.REGEX_CHANNEL],
  ],
  [
    EMBED_TAG.TIKTOK,
    [
      tiktok.REGEX_PLAYER,
      tiktok.REGEX_VM,
      tiktok.REGEX_VIDEO,
      tiktok.REGEX_EMBED,
      tiktok.REGEX_SHARE,
    ],
  ],
  [
    EMBED_TAG.DAILYMOTION,
    [dailymotion.REGEX_VIDEO, dailymotion.REGEX_SHORT, dailymotion.REGEX_EMBED],
  ],
  [
    EMBED_TAG.VIMEO,
    [vimeo.REGEX_PLAYER, vimeo.REGEX_DIRECT, vimeo.REGEX_CHANNELS, vimeo.REGEX_GROUPS],
  ],
  [EMBED_TAG.SCREEN, [screen.REGEX_SCREEN]],
];

/** The embed tag that plays `url`, or null when no provider matches. */
export function getProviderForUrl(url: string): ResolvedEmbed | null {
  const trimmed = url?.trim();
  if (!trimmed) return null;

  const provider = PROVIDER_PATTERNS.find(([, patterns]) =>
    patterns.some((pattern) => pattern.test(trimmed))
  );
  return provider ? { tagName: provider[0], url: trimmed } : null;
}
