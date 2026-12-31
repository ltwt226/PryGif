# XGif

> Working title. Easy to rename before anything ships.

A simple way to grab a video or GIF from an X post while browsing in Brave, and turn videos into ready-to-share GIFs, without bouncing between third-party downloader and converter sites.

## Status

v1 is implemented as a pure Brave extension built with TypeScript, WXT, and React, converting locally with FFmpeg.wasm (two-pass palette) and gifsicle.wasm in an offscreen document. v0.2 adds a light/dark popup theme that follows Brave by default; v0.2.4 uses the Aubergine palette with a Berry warning, an icon-only monitor/sun/moon theme toggle, and a centered `LOCAL ONLY` header badge. Automated checks pass: TypeScript compile, the Vitest unit suite, the production build with manifest guard, and the Playwright e2e suite against the installed Brave.

**Manual smoke in real, logged-in Brave:** after loading the production build in their logged-in Brave, the user tried it and reported it working (informal pass; not every edge case on the full checklist—multi-media picker, >60 s warning, every preset, cancel, etc.—was individually confirmed by hand). Automated unit/e2e tests cover the underlying logic and flows; see `docs/decisions.md`.

## The idea in one breath

Scroll X, open the post with a video or GIF, click XGif in the toolbar, confirm, and get the file.

- Videos download at the highest available quality and convert to GIFs.
- X "GIF" posts, which are really silent looping videos, also come out as true `.gif` files.
- Three quality presets in the popup: Match source (default, capped at 1080p), Balanced, and Compact. The popup remembers your last choice.
- Light and dark popup themes in the Aubergine palette, with a purple-plum selection accent and a Berry warning. The header has the title on the left, `LOCAL ONLY` centered, and icon-only theme controls on the right — monitor (Browser theme, follows Brave live by default), sun (Light theme), moon (Dark theme) — with tooltips. Your explicit choice is remembered.
- Every finished GIF gets one light, automatic optimization pass. The earlier ~8 MB size target is deferred for now.
- The finished GIF lands in Brave's Downloads folder as `xgif-YYYY-MM-DD_HH-MM-SS.gif`.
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
npm.cmd run verify:manifest  # check production manifest, permissions, CSP, no e2e artifacts
npm.cmd run fixtures:e2e     # cache the e2e sample MP4 (one-time download)
npm.cmd run test:e2e         # e2e build + Playwright against installed Brave
```

To try the production build in Brave: run `npm run build`, then `npm run verify:manifest`, open `brave://extensions`, turn on Developer mode, and load `.output/chrome-mv3` unpacked. The current version (`0.2.4` now) is shown both on `brave://extensions` and in the popup header (`v0.2.4`). Version lives only in `package.json`; bump it with `npm.cmd version patch --no-git-tag-version` (or `minor`/`major`), rebuild, and reload the extension.

`npm run test:e2e` writes an E2E variant into `.output/chrome-mv3` (adds `http://127.0.0.1/*` host access and a test bridge page); run `npm run build && npm run verify:manifest` afterward so the production build is what remains there. `public/ffmpeg/` and `public/gifsicle-worker.js` are generated, gitignored engine assets copied during the build (`npm run prepare:assets`).

## Docs

- [Product brief](docs/product-brief.md): the manual workflow being replaced, known requirements, and open questions.
- [Design](docs/superpowers/specs/2026-12-31-xgif-design.md): the approved technical design for XGif.
- [Implementation plan](docs/superpowers/plans/2026-12-31-xgif-implementation.md): task-by-task build plan for v1.
- [Popup theme design](docs/superpowers/specs/2026-12-31-popup-theme-design.md) and [plan](docs/superpowers/plans/2026-12-31-popup-theme.md): the light/dark theme behavior and build steps.
- [Theme catalog](docs/themes.md): documented palettes for future selectable themes — current Aubergine, an Aubergine Neutral carbon copy with a neutral black dark background, and the pre-overhaul Legacy Slate theme.
- [Decisions](docs/decisions.md): choices made so far, as the project takes shape.
- [Agent notes](AGENTS.md): project layout, commands, and guardrails for AI coding agents working in this repo.
- [Agent handbook](docs/agent.md): detailed engineering decisions, architecture contracts, pipeline/test landmines, and known debt.
