# XGif agent notes

## Project state

- **v1 implementation is complete** and the automated checks pass (TypeScript compile, Vitest unit suite, production build + manifest guard, and Playwright e2e against the installed Brave). **Manual smoke in real, logged-in Brave:** the user tried the production build in their logged-in Brave and reported it working (informal pass; not every edge case on the full checklist was individually confirmed by hand; see `docs/decisions.md`).
- Delivery shape and implementation stack are chosen and validated by the feasibility spike: a pure Brave extension with local, in-browser conversion (TypeScript + WXT + React; FFmpeg.wasm + gifsicle.wasm in an offscreen document, two-pass palette, gifsicle `-O2 --lossy=30`). The design is approved at `docs/superpowers/specs/2026-12-31-xgif-design.md`; the task-by-task plan is at `docs/superpowers/plans/2026-12-31-xgif-implementation.md`.
- Package manager is npm (`package-lock.json`). Node >= 22 is required (WXT 0.21); on this Windows machine Node is at `C:\Program Files\nodejs`. Target browser is Brave desktop on Windows.
- **Current version: 0.2.4.** `package.json` is the only version source; WXT derives the manifest `version` from it and the popup header shows `v<version>`. Bump before building so `brave://extensions` and the popup identify the loaded build. (0.2.0 added the popup theme: Browser/Light/Dark, dark palette, remembered choice; 0.2.1 swapped the accent to plum; 0.2.2 replaced the full palette with Aubergine and the yellow warning with Berry; 0.2.3 made the theme toggle icon-only: monitor/sun/moon; 0.2.4 centered the LOCAL ONLY header badge.)

## Layout and development

- `entrypoints/`: WXT entrypoints — `background.ts` (service worker: messaging, badge, downloads, reconcile), `popup/` (React popup container), `offscreen/` (offscreen document and `run-job.ts` conversion pipeline), `xgif-hook.content.ts` (MAIN-world `document_start` capture of X GraphQL media), `xgif-relay.content.ts` (isolated-world relay for popup queries).
- `lib/`: framework-free logic — URL/preset/filename rules (`site.ts`, `presets.ts`, `filename.ts`), theme preference helpers (`theme.ts`), extraction cache/hook/relay protocol (`extraction/`), job state and coordinator (`jobs/`), pipeline commands/loader/probe/source (`pipeline/`), popup view model (`popup/view.ts`), message and shared types.
- `components/popup/`: presentational React popup components and CSS, including the header `ThemeToggle`; popup theme tokens and base colors live in `entrypoints/popup/style.css`, with `public/theme-boot.js` applying an explicit stored theme before first paint.
- `tests/unit/`: Vitest + Testing Library + jsdom + WXT fakeBrowser tests (`tests/unit/setup.ts`). `tests/e2e/`: Playwright tests run against the installed Brave (`extraction.spec.ts`, `pipeline.spec.ts`, `job-flow.spec.ts`, `theme.spec.ts`) plus the E2E-only bridge page (`bridge.html`, `bridge.js`).
- `scripts/`: `prepare-assets.mjs`, `fetch-e2e-fixture.mjs`, `prepare-e2e-build.mjs`, `verify-manifest.mjs`.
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
npm.cmd run verify:manifest # production manifest/permissions/CSP/build guard
npm.cmd run fixtures:e2e    # download/cache the e2e sample MP4 (network once)
npm.cmd run build:e2e       # E2E build only (XGIF_E2E=1 + bridge page)
npm.cmd run test:e2e        # build:e2e then Playwright against installed Brave
npm.cmd run prepare:assets  # copy FFmpeg.wasm and gifsicle worker into public/
```

- `test:e2e` leaves the E2E variant in `.output/chrome-mv3` (adds `http://127.0.0.1/*` host access and `bridge.html`/`bridge.js`). Always finish with `npm run build && npm run verify:manifest` so the production build is what remains in `.output/chrome-mv3`.
- E2E uses the installed Brave at `C:\Program Files\BraveSoftware\Brave-Browser\Application\brave.exe` by default; set `BRAVE_PATH` to override. Do not download Playwright browsers. E2E tests skip when Brave is not found.
- `fixtures:e2e` caches the public 10 s 360p sample MP4 at `tests/fixtures/.cache/sample-360.mp4`; pipeline and job-flow e2e need it. No lint or format script exists.
- Versioning: version lives only in `package.json` (never hardcode it in `wxt.config.ts`); WXT writes it into the manifest and the popup header shows `v<version>`. Bump with `npm.cmd version patch --no-git-tag-version` (or `minor`/`major`) before building; `npm.cmd run verify:manifest` fails if the manifest version does not match `package.json`.

## What we're building

- Working title **XGif**: grab a video or GIF from an X post while scrolling in Brave, and get a shareable GIF.
- Trigger: the Brave toolbar icon on a focused post page on `x.com` or `twitter.com` (with or without `www.`, e.g. `https://x.com/<user>/status/<id>`). A popup confirms the grab; no buttons are injected into X, and it does not activate on the feed, profiles, search, or other non-post views.
- Scope assumes the user is logged in to X in Brave: XGif uses the active page/session with no login flow or stored credentials. Age-restricted, follower-only/protected, and logged-in-only posts work only when that session can view and play them; no bypassing restrictions. No playable media → popup says so.
- Videos download at the highest available quality and are converted to GIFs using mature local engines (working choice: FFmpeg, gifsicle/lossygif, with gifski as an option), compiled to WebAssembly.
- X "GIF" posts (served as silent looping videos) also produce true `.gif` files; the original looping video is not returned.
- If the focused post itself has multiple videos/GIFs, the popup lists only those items and the user picks one; one item per grab. Photos, replies, and quoted posts are ignored.
- Every finished GIF gets one light automatic optimization pass at lossy compression level 15–30. The earlier ~8 MB size cap is deferred for now.
- Popup quality presets: Match source (default; source frame rate, resolution ceiling 1080p), Balanced (shorter side ≤720 px, ≤15 fps), Compact (shorter side ≤480 px, ≤15 fps). Presets scale down only; the popup remembers the last preset. No pre-conversion size estimate.
- Popup theme: light and dark appearance in the **Aubergine** palette (violet-tinted neutrals, purple-plum selection/focus accent, not blue) with a **Berry warning** instead of yellow. Default is Browser (follows Brave's theme live; applies when no choice is saved, including first open). The header grid places the title/version left, the `LOCAL ONLY` badge centered, and an icon-only theme control right offering **Browser theme** (monitor), **Light theme** (sun), and **Dark theme** (moon) with tooltips/accessible labels; Light and Dark pin the palette and are remembered across popup opens and browser restarts. Theme preference is popup-local Web Storage (`xgif.theme.v1`), no new permissions, and no changes to job state, conversion, or background behavior.
- Saving: the finished GIF auto-saves to Brave's Downloads folder, GIF only, named `xgif-YYYY-MM-DD_HH-MM-SS.gif` in local 24-hour time. No sidecar files.
- Feedback: popup shows Converting → Optimizing → Saved to Downloads (filename, actual size, Show in folder), staying open until closed. A new grab replaces the previous result notification instead of stacking them. Closing the popup does not cancel the job; the toolbar icon shows busy/done/failed. No system notifications in v1.
- Long videos: over roughly 60 s (tunable threshold), the popup shows the duration and warns, but still allows “Grab anyway.” No silent truncation or hard cap in v1; conversion failures are reported plainly.
- One grab at a time in v1; no queue, batch, or keyboard shortcut. While busy, another post's popup says XGif is still working on the previous GIF. Model each grab as its own job with stable identity and state so a queue can be added later without redesigning conversion or tracking.
- Target: Brave on the user's desktop (Windows), on X in the browser.
- Read `docs/product-brief.md` before proposing an approach. It lists what the user asked for and what is still open.

## Guardrails

- The delivery shape is recorded in `docs/decisions.md`: a pure Brave extension with local, in-browser conversion for v1. Do not quietly add a required local helper, desktop app, or remote service; changing the shape needs a new decision.
- Keep the trigger scoped to the toolbar popup on focused post pages. Do not inject controls into X or extend activation to the feed, profiles, search, or other views without a new decision.
- The implementation stack is recorded in `docs/decisions.md` (TypeScript + WXT + React; FFmpeg.wasm + gifsicle.wasm, two-pass palette, gifsicle `-O2 --lossy=30`). The feasibility spike validated it; do not swap it without a new decision.
- Spikes are throwaway and stay outside the repo until the design is approved; keeping spike code or scaffolding is a new request that goes through design approval.
- Keep the product zero-config by default: one obvious action per post, no site hopping, no manual uploads.
- When a download offers quality options, the highest quality wins.
- Every finished GIF gets one automatic light optimization pass at lossy compression level 15–30. Do not chase the old ~8 MB cap or add repeated recompression unless a new decision says to.
- Respect the 1080p ceiling ("shorter side ≤1080 px") and the three-preset model. Do not add extra presets, custom quality fields, upscaling, or pre-conversion size estimates without a new decision.
- Keep saving automatic to Downloads with the `xgif-YYYY-MM-DD_HH-MM-SS.gif` filename and no extra files; changing that needs a new decision.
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
- `docs/superpowers/specs/2026-12-31-xgif-design.md`: the approved technical design.
- `docs/superpowers/plans/2026-12-31-xgif-implementation.md`: the task-by-task implementation plan for v1.
- `docs/superpowers/specs/2026-12-31-popup-theme-design.md` and `docs/superpowers/plans/2026-12-31-popup-theme.md`: approved design and implementation plan for the popup theme.
- `docs/themes.md`: theme catalog for future selectable themes — current Aubergine, Aubergine Neutral (neutral-black background carbon copy), and the pre-overhaul Legacy Slate theme; includes full copy-paste token pairs and contrast notes.
- `docs/decisions.md`: decision log. Add an entry whenever a real choice gets made.
