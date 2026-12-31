# PryGif agent notes

## Project state

- **v1 implementation is complete** and the automated checks pass (TypeScript compile, Vitest unit suite, production build + manifest guard, and Playwright e2e against the installed Brave). **Manual smoke in real, logged-in Brave:** the user tried the production build in their logged-in Brave and reported it working (informal pass; not every edge case on the full checklist was individually confirmed by hand; see `docs/decisions.md`).
- Delivery shape and implementation stack are chosen and validated by the feasibility spike: a pure Brave extension with local, in-browser conversion (TypeScript + WXT + React; FFmpeg.wasm + gifsicle.wasm in an offscreen document, two-pass palette, gifsicle `-O2 --lossy=<15–30>`, default 30). The design is approved at `docs/superpowers/specs/2026-12-31-prygif-design.md`; the task-by-task plan is at `docs/superpowers/plans/2026-12-31-prygif-implementation.md`. Settings additions are designed at `docs/superpowers/specs/2026-12-31-settings-design.md` and planned at `docs/superpowers/plans/2026-12-31-settings.md`.
- Package manager is npm (`package-lock.json`). Node >= 22 is required (WXT 0.21); on this Windows machine Node is at `C:\Program Files\nodejs`. Target browser is Brave desktop on Windows.
- **Current version: 0.4.8.** `package.json` is the only version source; WXT derives the manifest `version` from it and the popup header shows `v<version>`. Bump before building so `brave://extensions` and the popup identify the loaded build. (0.2.0 added the popup theme: Browser/Light/Dark, dark palette, remembered choice; 0.2.1 swapped the accent to plum; 0.2.2 replaced the full palette with Aubergine and the yellow warning with Berry; 0.2.3 made the theme toggle icon-only: monitor/sun/moon; 0.2.4 centered the LOCAL ONLY header badge; 0.3.0 added the in-popup Settings screen with a header gear, three theme palettes, global lossy level 15–30, per-preset FPS caps, and per-job conversion snapshots; 0.3.1 restored Legacy Slate's original blue accent and moved LOCAL ONLY next to the title/version on the left; 0.4.0 retired the Aubergine theme, added the dark-only OLED theme, and made Aubergine Neutral the default in both modes; 0.4.1 anchored the Settings heading to the right edge of its row; 0.4.2 renamed the extension to PryGif — manifest name, toolbar tooltip, popup title/header, user-facing messages, manifest guard, and package name; 0.4.3 shortened the media picker's GIF label from `X GIF` to `GIF`; 0.4.4 changed the default FPS cap for the Compact preset from 15 to 12 fps; 0.4.5 moved every remaining identifier to the PryGif namespace — `prygif.*` storage keys, `PRYGIF_*` message types, `.prygif-*`/`--prygif-*` CSS and `data-prygif-*` attributes, `prygif-hook`/`prygif-relay` content scripts, `PRYGIF_E2E`/`__PRYGIF_E2E__` flags, and the `prygif-` download filename prefix — as a clean cut with no storage migration; 0.4.6 added the extension icon — a peeled "P" monogram (violet-paper P with a folded ink shoulder on a plum tile), with PNGs at 16/32/48/96/128 in `public/icon/` auto-discovered by WXT into the manifest `icons`; 0.4.7 sets `action.default_icon` explicitly so the toolbar action shows that icon instead of Chromium's generated "P" letter placeholder, and adds `scripts/build-icons.mjs` / `npm run icons` to re-render the PNGs from the SVG; 0.4.8 makes the header logo the first letter of the wordmark — the icon tile sits left of the visible text `ryGif` (20 px logo, 2 px gap) while the `h1` keeps the accessible name `PryGif`.)

## Layout and development

- `entrypoints/`: WXT entrypoints — `background.ts` (service worker: messaging, badge, downloads, reconcile), `popup/` (React popup container), `offscreen/` (offscreen document and `run-job.ts` conversion pipeline), `prygif-hook.content.ts` (MAIN-world `document_start` capture of X GraphQL media), `prygif-relay.content.ts` (isolated-world relay for popup queries).
- `lib/`: framework-free logic — URL/preset/filename rules (`site.ts`, `presets.ts`, `filename.ts`), theme mode/palette helpers (`theme.ts`), conversion settings defaults/validation/storage (`settings.ts`), extraction cache/hook/relay protocol (`extraction/`), job state and coordinator (`jobs/`), pipeline commands/loader/probe/source (`pipeline/`), popup view model (`popup/view.ts`), message and shared types.
- `components/popup/`: presentational React popup components and CSS, including the header `ThemeToggle` (Appearance mode) and `SettingsView` (theme palettes, lossy level, FPS caps, restore defaults); popup palette tokens and base colors live in `entrypoints/popup/style.css`, with `public/theme-boot.js` applying explicit stored mode and palette before first paint.
- `tests/unit/`: Vitest + Testing Library + jsdom + WXT fakeBrowser tests (`tests/unit/setup.ts`). `tests/e2e/`: Playwright tests run against the installed Brave (`extraction.spec.ts`, `pipeline.spec.ts`, `job-flow.spec.ts`, `theme.spec.ts`, `settings.spec.ts`) plus the E2E-only bridge page (`bridge.html`, `bridge.js`).
- `scripts/`: `prepare-assets.mjs`, `build-icons.mjs`, `fetch-e2e-fixture.mjs`, `prepare-e2e-build.mjs`, `verify-manifest.mjs`.
- `assets/`: icon source SVG — `icon.svg` (128-unit master for every size). `public/icon/{16,32,48,96,128}.png` are the committed rasters rendered from it with `npm run icons`; WXT auto-discovers that folder and fills the manifest `icons`, and `wxt.config.ts` mirrors the same five files in `action.default_icon` so the toolbar action uses the icon (manifest `icons` alone leaves Chromium showing a generated letter placeholder). There is no build-time icon generator; re-run `npm run icons` if the SVG changes.
- `types/`: ambient type declarations for `gifsicle-wasm-browser`.
- Generated and gitignored — never commit or hand-edit: `public/ffmpeg/` and `public/gifsicle-worker.js` (engine assets copied by `npm run prepare:assets`, which `npm run build` also runs), `tests/fixtures/.cache/` (sample MP4 downloaded by `npm run fixtures:e2e`), `.output/`, `.wxt/`, `test-results/`, `.superpowers/`.

### Commands

Run from the repo root. In PowerShell, put Node on PATH and use `npm.cmd` if `npm.ps1` is blocked:

```powershell
$env:PATH = 'C:\Program Files\nodejs;' + $env:PATH
npm.cmd install
npm.cmd run dev             # WXT dev server with the extension
npm.cmd run compile         # tsc --noEmit
npm.cmd test                # Vitest unit suite
npm.cmd run build           # prepare assets + production build -> .output/chrome-mv3
npm.cmd run verify:manifest # production manifest/permissions/CSP/icons/build guard
npm.cmd run icons           # re-render public/icon/*.png from assets/icon.svg (installed Brave)
npm.cmd run fixtures:e2e    # download/cache the e2e sample MP4 (network once)
npm.cmd run build:e2e       # E2E build only (PRYGIF_E2E=1 + bridge page)
npm.cmd run test:e2e        # build:e2e then Playwright against installed Brave
npm.cmd run prepare:assets  # copy FFmpeg.wasm and gifsicle worker into public/
```

- `test:e2e` leaves the E2E variant in `.output/chrome-mv3` (adds `http://127.0.0.1/*` host access and `bridge.html`/`bridge.js`). Always finish with `npm run build && npm run verify:manifest` so the production build is what remains in `.output/chrome-mv3`.
- E2E uses the installed Brave at `C:\Program Files\BraveSoftware\Brave-Browser\Application\brave.exe` by default; set `BRAVE_PATH` to override. Do not download Playwright browsers. E2E tests skip when Brave is not found.
- `fixtures:e2e` caches the public 10 s 360p sample MP4 at `tests/fixtures/.cache/sample-360.mp4`; pipeline and job-flow e2e need it. No lint or format script exists.
- Versioning: version lives only in `package.json` (never hardcode it in `wxt.config.ts`); WXT writes it into the manifest and the popup header shows `v<version>`. Bump with `npm.cmd version patch --no-git-tag-version` (or `minor`/`major`) before building; `npm.cmd run verify:manifest` fails if the manifest version does not match `package.json`.

## What we're building

- **PryGif**: grab a video or GIF from an X post while scrolling in Brave, and get a shareable GIF.
- Trigger: the Brave toolbar icon on a focused post page on `x.com` or `twitter.com` (with or without `www.`, e.g. `https://x.com/<user>/status/<id>`). A popup confirms the grab; no buttons are injected into X, and it does not activate on the feed, profiles, search, or other non-post views.
- Scope assumes the user is logged in to X in Brave: PryGif uses the active page/session with no login flow or stored credentials. Age-restricted, follower-only/protected, and logged-in-only posts work only when that session can view and play them; no bypassing restrictions. No playable media → popup says so.
- Videos download at the highest available quality and are converted to GIFs using mature local engines (working choice: FFmpeg, gifsicle/lossygif, with gifski as an option), compiled to WebAssembly.
- X "GIF" posts (served as silent looping videos) also produce true `.gif` files; the original looping video is not returned.
- If the focused post itself has multiple videos/GIFs, the popup lists only those items and the user picks one; one item per grab. Photos, replies, and quoted posts are ignored.
- Settings: a header gear opens a Settings screen inside the popup (replaces post/grab content below the header, with Back; reachable in every popup state). Contains mode-filtered theme palette radios with swatches (OLED only when effective mode is dark; Aubergine Neutral default), a global lossy slider 15–30 (default 30, higher = smaller/more loss), per-preset FPS caps (Source or 30/24/20/15/12/10/8 fps; all three presets editable; Match source defaults to Source, Balanced to 15, Compact to 12), and Restore defaults (palette returns to Aubergine Neutral + conversion defaults; leaves Appearance mode untouched). Changes apply to new grabs only.
- Every finished GIF gets one automatic optimization pass with gifsicle `-O2 --lossy=<level>` at the chosen level 15–30 (default 30). The earlier ~8 MB size cap is deferred for now.
- Popup quality presets: Match source (default; resolution ceiling 1080p; FPS cap editable, default Source), Balanced (shorter side ≤720 px; FPS cap editable, default 15), Compact (shorter side ≤480 px; FPS cap editable, default 12). Presets scale down only; caps only lower source FPS; hints show effective caps. The popup remembers the last selected preset. Resolution caps stay fixed; no extra presets or pre-conversion size estimate.
- Popup appearance: **Appearance** mode control in the header (icon-only: monitor Browser — follows Brave live, sun Light, moon Dark; accessible names/tooltips Browser/Light/Dark; Light/Dark pin the mode and are remembered in `prygif.theme.v1`). **Theme** = palette picker in Settings: **OLED** (dark only; pure black `#000000` canvas, near-black violet surface `#0d0b12`, Aubergine accent/Berry warning), **Aubergine Neutral** (default for both modes; dark near-neutral black `#0b0b0c` with violet surface `#181420`, light violet paper `#f6f3fa`; purple-plum accent, Berry warning), **Legacy Slate** (original cool slate, blue accent `#0b63ce` light / `#6cb6ff` dark, yellow warning). Theme list follows effective mode: dark shows OLED / Aubergine Neutral / Legacy Slate; light shows only Aubergine Neutral / Legacy Slate (with note `OLED is available in dark mode.`). One shared palette preference: Neutral/Legacy apply in both modes; stored OLED resolves to Neutral in light and returns in dark. Palette is stored in popup-local Web Storage `prygif.palette.v1` only when non-default (`oled`, `legacy-slate`), and root attr `data-prygif-palette` is always set (including default `aubergine-neutral`). Header is a flex row with the icon tile + visible title `ryGif` (the tile's P is the first letter of the wordmark; the `h1` keeps `aria-label="PryGif"`), version, and `LOCAL ONLY` badge grouped left and `[Appearance switch][gear]` right-aligned; gear has `aria-pressed` and min 24 px target. The header logo is `<img class="prygif-logo" src="/icon/48.png">` (20 px, 2 px gap to the text, decorative `alt=""`).
- Conversion settings live in `browser.storage.local` under `prygif.settings.v1` (`{version:1,lossy,fpsCaps}`), background-owned; the popup reads them and writes via `PRYGIF_SET_SETTINGS`. Each job snapshots `{maxShortSide,maxFps,lossy}` as `JobRecord.conversion` when created, so running jobs keep their values; legacy jobs without a snapshot fall back to defaults for their preset. No new permissions or CSP changes.
- Saving: the finished GIF auto-saves to Brave's Downloads folder, GIF only, named `prygif-YYYY-MM-DD_HH-MM-SS.gif` in local 24-hour time. No sidecar files.
- Feedback: popup shows Converting → Optimizing → Saved to Downloads (filename, actual size, Show in folder), staying open until closed. A new grab replaces the previous result notification instead of stacking them. Closing the popup does not cancel the job; the toolbar icon shows busy/done/failed. No system notifications in v1.
- Long videos: over roughly 60 s (tunable threshold), the popup shows the duration and warns, but still allows “Grab anyway.” No silent truncation or hard cap in v1; conversion failures are reported plainly.
- One grab at a time in v1; no queue, batch, or keyboard shortcut. While busy, another post's popup says PryGif is still working on the previous GIF. Model each grab as its own job with stable identity and state so a queue can be added later without redesigning conversion or tracking.
- Target: Brave on the user's desktop (Windows), on X in the browser.
- Read `docs/product-brief.md` before proposing an approach. It lists what the user asked for and what is still open.

## Guardrails

- The delivery shape is recorded in `docs/decisions.md`: a pure Brave extension with local, in-browser conversion for v1. Do not quietly add a required local helper, desktop app, or remote service; changing the shape needs a new decision.
- Keep the trigger scoped to the toolbar popup on focused post pages. Do not inject controls into X or extend activation to the feed, profiles, search, or other views without a new decision.
- The implementation stack is recorded in `docs/decisions.md` (TypeScript + WXT + React; FFmpeg.wasm + gifsicle.wasm, two-pass palette, gifsicle `-O2 --lossy=<15–30>`, default 30). The feasibility spike validated it; do not swap it without a new decision.
- Spikes are throwaway and stay outside the repo until the design is approved; keeping spike code or scaffolding is a new request that goes through design approval.
- Keep the product zero-config by default: one obvious action per post, no site hopping, no manual uploads.
- Theme rules: Aubergine Neutral is the default palette in both modes; OLED is available only when the effective Appearance mode is dark, and a stored OLED preference falls back to Aubergine Neutral in light; Legacy Slate keeps its blue accent and yellow warning. Do not reintroduce the retired Aubergine palette ID. `data-prygif-palette` is always set on the root (boot + init); `prygif.palette.v1` stores only non-default choices.
- When a download offers quality options, the highest quality wins.
- Every finished GIF gets one automatic optimization pass at the chosen lossy level 15–30 (default 30). Do not chase the old ~8 MB cap, add a second pass, or add per-preset lossy levels without a new decision.
- Respect the 1080p ceiling ("shorter side ≤1080 px"), the three-preset model, and fixed resolution caps (1080/720/480). Per-preset FPS caps and one global lossy level are the only quality settings. Do not add extra presets, resolution controls, per-preset lossy, upscaling, or pre-conversion size estimates without a new decision. Settings writes belong to the background (`PRYGIF_SET_SETTINGS`); palette/mode stay popup-local. Job conversion snapshots must never be mutated after creation.
- Keep saving automatic to Downloads with the `prygif-YYYY-MM-DD_HH-MM-SS.gif` filename and no extra files; changing that needs a new decision.
- Keep feedback in the popup and toolbar icon, with jobs surviving popup close. A new grab replaces the previous result notification; do not keep a stack of old terminal notifications. Do not add system notifications or fake progress percentages without a new decision.
- Never silently truncate long videos or impose a hard duration cap; warn and let the user proceed unless a new decision changes that.
- Do not add queue, batch, or keyboard-shortcut behavior in v1 without a new decision, but keep job tracking queue-friendly so adding one later does not require a redesign.
- The third-party sites in the brief are the workflow being replaced, not an implementation. If a remote service is ever considered as an implementation detail, raise it as an explicit decision.
- Scope boundaries: X posts on `x.com`/`twitter.com` only; not a general-purpose downloader, not a media library or manager, no paid APIs or hosted backend.
- Anything not written in the product brief or decision log is an assumption: state it as one instead of treating it as settled.

## Docs

- `README.md`: human overview, current status, development commands, and docs index.
- `docs/agent.md`: detailed engineering handbook for agents — settled decisions, architecture contracts, pipeline/test landmines, and known debt.
- `docs/product-brief.md`: problem, current manual workflow, known requirements, open questions.
- `docs/superpowers/specs/2026-12-31-prygif-design.md`: the approved technical design.
- `docs/superpowers/plans/2026-12-31-prygif-implementation.md`: the task-by-task implementation plan for v1.
- `docs/superpowers/specs/2026-12-31-popup-theme-design.md` and `docs/superpowers/plans/2026-12-31-popup-theme.md`: approved design and implementation plan for the popup theme.
- `docs/superpowers/specs/2026-12-31-settings-design.md` and `docs/superpowers/plans/2026-12-31-settings.md`: approved design and implementation plan for the Settings screen (theme palettes, lossy level, FPS caps, job snapshots).
- `docs/superpowers/specs/2026-12-31-oled-theme-design.md` and `docs/superpowers/plans/2026-12-31-oled-theme.md`: approved design and plan for the dark-only OLED theme, Neutral default, and mode-filtered Theme list (v0.4.0).
- `docs/themes.md`: theme catalog for the three shipped selectable palettes — OLED (dark only, pure black), Aubergine Neutral (default both modes), and Legacy Slate (original blue accent, yellow warning); includes full copy-paste token pairs, picker behavior, and contrast notes.
- `docs/decisions.md`: decision log. Add an entry whenever a real choice gets made.
