# PryGif

> Renamed to **PryGif** in v0.4.2; v0.4.5 moved the saved-file prefix, storage keys, message types, CSS identifiers, and content-script names to the `prygif` namespace.

A simple way to grab a video or GIF from an X post while browsing in Brave, and turn videos into ready-to-share GIFs, without bouncing between third-party downloader and converter sites.

## Status

v1 is implemented as a pure Brave extension built with TypeScript, WXT, and React, converting locally with FFmpeg.wasm (two-pass palette) and gifsicle.wasm in an offscreen document. v0.2 added light/dark popup appearance that follows Brave by default (Aubergine palette, Berry warning, icon-only monitor/sun/moon Appearance toggle). **v0.3.0 added an in-popup Settings screen** behind a header gear: pick one of three theme palettes, set the gifsicle lossy level (15–30), and set the frame-rate cap for each quality preset. **v0.3.1** restored Legacy Slate's original blue accent and moved the `LOCAL ONLY` badge beside the title/version on the left, giving the header controls clear space on the right. **v0.4.0** retires the Aubergine palette theme and adds a dark-only **OLED** theme (pure black canvas); **Aubergine Neutral** is now the default in both light and dark modes, and light mode offers only Aubergine Neutral and Legacy Slate. **v0.4.1** anchors the Settings heading to the right edge of its row, opposite the Back button. **v0.4.2** renames the extension to **PryGif** (manifest, toolbar tooltip, popup title/header, and user-facing messages). **v0.4.3** shortens the media picker's `X GIF` label to `GIF`, matching `Video`. **v0.4.4** changes the Compact preset's default frame-rate cap to **12 fps**. **v0.4.5** moves the remaining identifiers to the PryGif namespace: saved files use the `prygif-` prefix, storage keys and CSS/HTML attributes use `prygif`, and message types, content scripts, and E2E flags use `PRYGIF`/`prygif`; existing stored preferences are not migrated. **v0.4.6** adds the extension icon: a plum tile with a peeled "P" monogram (the P's top-right shoulder folded open in ink), shipped as 16/32/48/96/128 px PNGs and written into the manifest by WXT's `public/icon/` auto-discovery. **v0.4.7** sets the toolbar action's `default_icon` to the same five PNGs so the toolbar shows the peeled-P icon instead of Chromium's generated letter placeholder, and adds `npm run icons` (`scripts/build-icons.mjs`) to re-render the PNGs from `assets/icon.svg` using the installed Brave. **v0.4.8** makes the header logo the first letter of the wordmark: the icon tile sits left of the visible title `ryGif` (20 px, tight 2 px gap), while the heading keeps the accessible name `PryGif`. **v0.4.9** adds **Teal Slate**, a fourth theme palette: Legacy Slate's slate neutrals and yellow warning with teal accents in both light and dark modes. Pre-release review hardening on main (still 0.4.9): dispatch re-checks job liveness before every offscreen RUN, terminal cleanup is serialized so an old job cannot close a new job's document or badge, light-mode `line-strong` borders now clear 3:1 contrast, the manifest requires Chromium 123+, and `verify:manifest` checks exact top-level keys plus all runtime assets. Minor review fixes followed: transient offscreen-probe retry and sanitized job media; popup settings/focus/live-status/keyboard-label polish, immediate shell render, and `/i/web` → `Post`; sorted/capped extraction variants, XHR listener cleanup, pending-query eviction handling, and stricter relay sanitization; offscreen memory hygiene and an actionable conversion-failure message; unit tests for media/run-job and a real scaled/12 fps E2E conversion. Automated checks pass: TypeScript compile, the Vitest unit suite (25 files / 546 tests), the production build with manifest guard, and the Playwright e2e suite against the installed Brave (12/12).

**Manual smoke in real, logged-in Brave:** after loading the production build in their logged-in Brave, the user tried it and reported it working (informal pass; not every edge case on the full checklist—multi-media picker, >60 s warning, every preset, cancel, etc.—was individually confirmed by hand). Automated unit/e2e tests cover the underlying logic and flows; see `docs/decisions.md`.

## The idea in one breath

Scroll X, open the post with a video or GIF, click PryGif in the toolbar, confirm, and get the file.

- Videos download at the highest available quality and convert to GIFs.
- X "GIF" posts, which are really silent looping videos, also come out as true `.gif` files.
- Three quality presets in the popup: Match source (default, capped at 1080p), Balanced (≤720p), and Compact (≤480p). Settings lets you lower the frame-rate cap for each preset (Source or 30/24/20/15/12/10/8 fps; defaults Source / 15 / 12). The popup remembers your last preset choice.
- Light and dark **Appearance** in the header: icon-only monitor (Browser, follows Brave live by default), sun (Light), and moon (Dark), with tooltips; explicit choices are remembered. The `LOCAL ONLY` badge sits with the title/version on the left, while the Appearance switch and a gear for **Settings** sit on the right. Settings lets you pick a **Theme** palette — **Aubergine Neutral** (default in both modes: dark near-neutral black with violet-tinted cards, or violet-tinted light paper), **OLED** (dark mode only: pure black canvas, near-black violet cards, plum accent), **Legacy Slate** (original slate look with blue accent and yellow warning), or **Teal Slate** (the same Legacy Slate neutrals and yellow warning with teal accents in both modes). Light mode lists Aubergine Neutral, Legacy Slate, and Teal Slate; if OLED is selected, switching to light shows Neutral’s light look and switching back to dark restores OLED. Palettes show live swatches.
- Every finished GIF gets one automatic gifsicle optimization pass. Settings sets the lossy level from 15 to 30 (default 30; higher is smaller with more visible compression). The earlier ~8 MB size target is deferred for now.
- The finished GIF lands in Brave's Downloads folder as `prygif-YYYY-MM-DD_HH-MM-SS.gif`.
- The popup shows progress and the result; closing it doesn't cancel the job.
- No separate tabs, no pasting links, no manual uploads.

## Development

Requires Node >= 22 (WXT 0.21) and npm. E2E runs against the installed Brave on Windows (`C:\Program Files\BraveSoftware\Brave-Browser\Application\brave.exe`; set `BRAVE_PATH` to override) and does not download Playwright browsers. In PowerShell, put Node on PATH first and use `npm.cmd` if `npm.ps1` is blocked.

```powershell
$env:PATH = 'C:\Program Files\nodejs;' + $env:PATH
npm.cmd install
npm.cmd run dev              # WXT dev server with the extension
npm.cmd run compile          # tsc --noEmit
npm.cmd test                 # Vitest unit suite
npm.cmd run build            # production build -> .output/chrome-mv3
npm.cmd run verify:manifest  # check production manifest, permissions, CSP, icons, no e2e artifacts
npm.cmd run icons            # re-render public/icon/*.png from assets/icon.svg (installed Brave)
npm.cmd run fixtures:e2e     # cache the e2e sample MP4 (one-time download)
npm.cmd run test:e2e         # e2e build + Playwright against installed Brave
```

To try the production build in Brave: run `npm run build`, then `npm run verify:manifest`, open `brave://extensions`, turn on Developer mode, and load `.output/chrome-mv3` unpacked. The current version (`0.4.9` now) is shown both on `brave://extensions` and in the popup header (`v0.4.9`). Version lives only in `package.json`; bump it with `npm.cmd version patch --no-git-tag-version` (or `minor`/`major`), rebuild, and reload the extension.

`npm run test:e2e` writes an E2E variant into `.output/chrome-mv3` (adds `http://127.0.0.1/*` host access and a test bridge page); run `npm run build && npm run verify:manifest` afterward so the production build is what remains there. `public/ffmpeg/` and `public/gifsicle-worker.js` are generated, gitignored engine assets copied during the build (`npm run prepare:assets`).

## Docs

- [Product brief](docs/product-brief.md): the manual workflow being replaced, known requirements, and open questions.
- [Design](docs/superpowers/specs/2026-12-31-prygif-design.md): the approved technical design.
- [Implementation plan](docs/superpowers/plans/2026-12-31-prygif-implementation.md): task-by-task build plan for v1.
- [Popup theme design](docs/superpowers/specs/2026-12-31-popup-theme-design.md) and [plan](docs/superpowers/plans/2026-12-31-popup-theme.md): the light/dark theme behavior and build steps.
- [Settings design](docs/superpowers/specs/2026-12-31-settings-design.md) and [plan](docs/superpowers/plans/2026-12-31-settings.md): the in-popup Settings screen, theme palettes, lossy level, per-preset FPS caps, and per-job conversion snapshots.
- [OLED theme design](docs/superpowers/specs/2026-12-31-oled-theme-design.md) and [plan](docs/superpowers/plans/2026-12-31-oled-theme.md): the dark-only OLED theme, Aubergine Neutral default, and mode-filtered Theme list.
- [Theme catalog](docs/themes.md): the four shipped selectable palettes — OLED (dark only, pure black), Aubergine Neutral (default both modes), Legacy Slate (original slate with blue accent and yellow warning), and Teal Slate (Legacy Slate with teal accents in both modes).
- [Decisions](docs/decisions.md): choices made so far, as the project takes shape.
- [Agent notes](AGENTS.md): project layout, commands, and guardrails for AI coding agents working in this repo.
- [Agent handbook](docs/agent.md): detailed engineering decisions, architecture contracts, pipeline/test landmines, and known debt.
