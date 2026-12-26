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
- `startSeconds` sets where a video starts, and a new value loads it again. For live timelines, also pass `getStartSeconds`: it's read when the player is created, so loading time isn't lost.
- YouTube, Dailymotion, Vimeo and Twitch VODs take the start position when they load. Media files seek once their metadata is in. TikTok has no start option.

## Development

Source lives in `src/`. The build outputs to `dist/` with the same structure.

## Test pages

Each provider has its own test page: `src/elements/youtube/test.html`, `src/elements/twitch/test.html`, etc. `test/react-embed-kit.html` plays any URL through `ReactEmbedKit`. To build and serve them:

```bash
npm run test:pages
```

Then open `http://localhost:3333/test/`.
