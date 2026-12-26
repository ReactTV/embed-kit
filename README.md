# embed-kit

Normalized API across different embed sources (YouTube, Twitch, TikTok, and others). Includes custom elements per provider and a React wrapper (`ReactEmbedKit`).

## Install (GitHub Packages)

The package is published to GitHub Package Registry. Use the scoped name `@reacttv/embed-kit`.

1. **Authenticate** with GitHub Packages (one-time). Create a [Personal Access Token](https://github.com/settings/tokens) with `read:packages` (and `write:packages` if you will publish). Then:

   ```bash
   npm login --scope=@reacttv --registry=https://npm.pkg.github.com
   # Username: your GitHub username
   # Password: your PAT (not your GitHub password)
   # Email: your email
   ```

   Or add to your project or home `~/.npmrc` (never commit a real token):

   ```
   @reacttv:registry=https://npm.pkg.github.com
   //npm.pkg.github.com/:_authToken=YOUR_GITHUB_PAT
   ```

2. **Install** the package:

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

## Publishing (GitHub Packages)

- **From CI**: Push a tag (e.g. `v0.1.0`) or create a GitHub Release; the workflow in `.github/workflows/publish.yml` builds and runs `npm publish` to GitHub Package Registry.
- **Manually**: Ensure you’re logged in to the registry (`npm login --scope=@reacttv --registry=https://npm.pkg.github.com`), then run `npm run build` and `npm publish`.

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
