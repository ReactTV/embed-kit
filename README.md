# embed-kit

Normalized API across different embed sources (YouTube, Twitch, TikTok, and others). Includes custom elements per provider and a React wrapper (`ReactEmbedKit`).

## Install

```bash
npm install @reacttv/embed-kit
```

## Setup (developing this package)

When **developing** this package locally:

```bash
npm install
npm run build
```

The `prepare` script runs on install and builds `dist/` so consumers get a working build.

## Publishing

The package is on npm. Set the new version, log in with `npm login`, then run `npm publish`. It runs the tests and builds `dist/` first, and npm asks for a one-time code.

The workflow in `.github/workflows/publish.yml` does the same when a GitHub release is published. It needs an `NPM_TOKEN` repository secret.

## Scripts

- **`npm run build`** — Compile TypeScript to `dist/`
- **`prepare`** — Runs on `npm install`; builds the package so consumers get a working `dist/`
- **`npm run clean`** — Remove `dist/`
- **`npm test`** — Run the unit tests

## How loading works

- Attributes set together (`src`, `start`, `controls`, provider config) cause one load.
- YouTube keeps its player between videos, whatever their start times. It only creates a new one when a setting fixed at creation changes: controls, captions, annotations or `config.youtube`.
- The first video plays when `autoplay` or `playing` is on. After that, `playing` decides when it's set, so a paused player stays paused on the next video.
- `startSeconds` sets where a video starts, and a new value loads it again. For live timelines, also pass `getStartSeconds`: it's read when the player is created, so loading time isn't lost.
- YouTube, Dailymotion, Vimeo and Twitch VODs take the start position when they load. Media files seek once their metadata is in, and TikTok once its player is ready.

## Screens

A screen plays your own content for a set length, as if it were a video. Use one for a title card, a countdown or anything else that sits between videos:

```tsx
<ReactEmbedKit src="screen?seconds=60" playing onEnded={playNext}>
  <TitleCard />
</ReactEmbedKit>
```

It starts, pauses, seeks, reports its time and ends like every other source, so the code around it doesn't need a special case. The children stay in your page, so your styles, fonts and React context work, and they fill the player with `height: 100%`.

If the children need to load something first, wait to play until it arrives:

```tsx
const { forecast } = useForecast(); // undefined until it arrives

<ReactEmbedKit src="screen?seconds=60" playing={forecast !== undefined}>
  <WeatherScreen forecast={forecast} />
</ReactEmbedKit>
```

The children are on the page the whole time, so they can show a loading state. The clock starts, and `onPlaying` and `onVisibleFrame` fire, once it plays.

- The length is in seconds and has to be more than 0. Without a valid one, `onError` reports `unsupported`.
- Starting at or past the end ends it straight away. Playing it again after the end starts it over.
- The clock doesn't pause anything inside the children. Read `currentTime` from the ref, or use `onProgress`, to keep them in step.
- It has no sound or controls of its own. `muted` and `volume` are only remembered and reported.
- In a background tab the time stays right, but the browser can delay `onProgress` and `onEnded`.

## Using the player like a `<video>`

The ref works like a native video element, whichever provider is behind it:

- `play()` resolves when the video plays. It rejects when the browser blocks it, when it fails, or when it's paused first. Ignoring the promise is safe.
- `pause()`, `load()`, `currentTime`, `duration`, `muted`, `volume`, `paused`, `ended`, `readyState`, `error`, `src`, `autoplay` and `controls` work from code. Commands made before the player exists are sent once it does.
- The elements fire the standard events (`play`, `playing`, `pause`, `waiting`, `ended`, `timeupdate`, `volumechange` and so on) next to the kit's own `on*` ones. Each fires once per change.

Volume from code is 0-1, like `<video>`. The `volume` prop and `onVolumeChange` use 0-100.

Where it differs from `<video>`:

- `paused` is what the player reports, so it stays true after `play()` until playback starts.
- Reaching the end fires `onEnded` without a pause before it.
- `duration` is 0 until it's known, and there are no `seeking` or `seeked` events.
- TikTok has no volume command, only mute.
- Twitch clips take no commands and report nothing, so `play()` never settles for them.

## Errors

`onError` covers failures in the player, a provider script that couldn't load, and URLs no player understands. `code` is the provider's own number, and `reason` means the same everywhere:

| `reason` | Meaning |
|---|---|
| `embedDisabled` | The owner doesn't allow it outside the provider's site |
| `unavailable` | Removed, private or not found |
| `unplayable` | Found, but the player or browser can't play it |
| `unsupported` | No player understands the URL |
| `network` | The provider's player couldn't load, often because something blocked it |
| `unknown` | The provider gave no usable reason |

## Development

Source lives in `src/`. The build outputs to `dist/` with the same structure.

## Test pages

Each provider has its own test page: `src/elements/youtube/test.html`, `src/elements/twitch/test.html`, etc. `test/react-embed-kit.html` plays any URL through `ReactEmbedKit`. To build and serve them:

```bash
npm run test:pages
```

Then open `http://localhost:3333/test/`.
