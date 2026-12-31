# XGif agent handbook

Detailed engineering notes for AI agents and developers working on XGif. Keep this practical: what is settled, how the pieces fit, where the sharp edges are, and how to verify a change.

- **Last updated:** 2026-12-31 (reflects v0.2.4: v1 complete plus popup theme with Aubergine palette, Berry warning, icon-only theme toggle, and centered `LOCAL ONLY` header badge)
- **Repository:** <https://github.com/ltwt226/XGif> (private; local `origin`, `main` tracks `origin/main`)
- **Read first:** [AGENTS.md](../AGENTS.md) (operating guardrails), [docs/decisions.md](decisions.md) (authoritative decision log), and the [approved design](superpowers/specs/2026-12-31-xgif-design.md).
- **Authority:** current user instruction > `docs/decisions.md` / approved design > this handbook > the implementation plan. If code and this file disagree, check the decision log; update both when a real choice changes.

## 1. Current state

- **v1 implementation is complete** on `main` (merged via PR [#1](https://github.com/ltwt226/XGif/pull/1), merge commit `ef5d93d`).
- **Popup theme added in v0.2.0:** light/dark appearance with Browser (default, follows Brave live), Light, and Dark choices in the popup header; the explicit choice is remembered in popup-local Web Storage. **v0.2.2** replaces the earlier palette with **Aubergine** (violet-tinted neutrals, accent `#74358f` light / `#a67cc0` dark, selected fills `#f1e8f8` / `#2a1d3a`) and changes the warning from yellow to **Berry** (`#5a2148` on `#fbe9f3` light, `#f3c8e3` on `#2e172a` dark) after a visual review with the user. **v0.2.3** replaces the header's Browser/Light/Dark text labels with icon-only controls: monitor (Browser theme), sun (Light theme), moon (Dark theme), with `aria-label` and `title` tooltips. **v0.2.4** centers the `LOCAL ONLY` badge in the header via a three-column grid (title left, badge center, theme toggle right). See the decision log entries dated 2026-12-31 and `docs/superpowers/specs/2026-12-31-popup-theme-design.md`.
- **Automated checks on final tree:** TypeScript compile clean; Vitest **21 files / 341 tests**; production build + manifest guard pass; Playwright **10/10** (3 extraction, 2 pipeline, 4 job-flow, 1 popup theme) against installed Brave.
- **Version:** `package.json` is the sole source (`0.2.4` currently); WXT writes it into the built manifest and the popup header shows `v<version>`.
- **Manual smoke:** the user loaded the production build in logged-in Brave, tried it briefly, and reported v1 working. This was an **informal pass** — the full edge-case checklist (multi-media picker, >60 s warning, every preset, cancel, Show in folder, dismiss, etc.) was not individually hand-confirmed. The new popup theme has automated Brave e2e coverage only (including computed palette, persistence, focus, and width); manual smoke of the theme with full popup content in the user's logged-in Brave is still pending.
- **Not published** to any extension store and no remote service exists. The repo is private; treat sharing/publishing as a new decision.
- **The old `xgif-v1` branch/worktree may still exist locally** and is already merged into `main`. Do not base new work on it; work from up-to-date `main`.

## 2. Decisions that must not drift silently

These are product/architecture commitments; changing any of them requires a new entry in `docs/decisions.md`.

| Area | Settled decision |
|---|---|
| Delivery shape | Pure Brave Manifest V3 extension for desktop Windows. All processing is local in the browser. No required helper, desktop app, remote service, or backend. |
| Stack | TypeScript + WXT 0.21 + React 19 popup + Vitest/Testing Library; Playwright e2e against installed Brave. Node >= 22, npm. |
| Trigger | Only the Brave toolbar icon → confirmation popup. No buttons/UI injected into X. |
| Activation scope | Focused post page only, on `x.com` / `twitter.com` (optional `www.`), path `/<first>/status/<digits>` or `/i/web/status/<digits>` with optional trailing slash or `/video/<n>` / `/photo/<n>` suffix. Not feed, profiles, search, or other views. |
| Session | Assumes the user is logged in to X in Brave; uses what the active session can view/play. No login flow, no stored credentials, no bypassing restrictions. |
| Focal media | Target only the post identified by the URL's status ID. Ignore photos, replies, and quoted posts. If the focal post itself has multiple videos/X GIFs, show a picker; one item per grab. |
| Source choice | Choose highest-bitrate MP4 variant (tie: pixel area, then original order). X "GIF" posts are silent looping MP4s and must output a **true `.gif`**, not the original MP4. |
| Presets | Match source (default; source fps; shorter-side cap 1080 px), Balanced (≤720 px short side, ≤15 fps), Compact (≤480 px short side, ≤15 fps). Scale down only, never upscale. No custom controls, no pre-conversion size estimate. Remember last preset. |
| Conversion | Two-pass FFmpeg.wasm palette workflow only: `palettegen=stats_mode=diff` → PNG palette → `paletteuse=dither=sierra2_4a`; `-loop 0 -an`. Never the single-pass `split` graph (OOMs at 1080p). |
| Optimization | Exactly one gifsicle pass: `-O2 --lossy=30`. Never `-O3`, never other lossy values, never repeated optimization to chase a size. No strict size target; the old ~8 MB cap is deferred. |
| Saving | Auto-save only the finished `.gif` to Brave's Downloads folder as `xgif-YYYY-MM-DD_HH-MM-SS.gif` (local 24h time). `saveAs: false`, `conflictAction: "uniquify"`. No subfolder, source video, or sidecar files. |
| Versioning | `package.json` is the only version source; WXT derives `manifest.version` from it (never hardcode in `wxt.config.ts`). The popup header shows `v<version>` from `runtime.getManifest()`. Patch bump for fixes, minor for new features; `verify:manifest` asserts manifest matches `package.json`. |
| Feedback | Popup: `Converting…` → `Optimizing…` → `Saved to Downloads` + filename + actual size + `Show in folder`; stays until dismissed, and a new grab replaces it (no stacked notifications). No fake percentages or system notifications. Toolbar badge shows busy/done/failed/idle. Closing popup does not cancel. |
| Theme | Header is a three-column grid: title/version left, `LOCAL ONLY` badge centered, theme toggle right (badge centered within 1px, guarded by e2e). Theme toggle is a native radio group with icon-only options: monitor = `Browser theme` (default, follows Brave live via `prefers-color-scheme`), sun = `Light theme`, moon = `Dark theme`; each has an accessible `aria-label` and `title` tooltip, 28×26px targets. Light/Dark pin the palette; Browser returns to live following. Preference is popup-local Web Storage `xgif.theme.v1` (narrow exception to background-owned persistence; synchronous pre-paint read via `public/theme-boot.js`). CSS tokens use `light-dark()` + `color-scheme`; palette is Aubergine (violet-tinted neutrals, purple-plum accent guarded by a hue-family test) with a Berry warning instead of yellow; error/success remain distinct; no new permissions or job/background changes. |
| Jobs | One active grab at a time; no queue UI/batch/shortcut in v1, but tracking is queue-friendly. Cancel allowed while queued/fetching/converting/optimizing (closes offscreen, shows `Stopped`, saves nothing); refused once `saving`. Long clips (>60 s known duration) warn with `Grab anyway`; never silently truncate. |
| Scope limits | X only; not a downloader for other sites, not a media library/history UI, no paid APIs or hosted backend. |

## 3. Architecture map

```
X page (x.com / twitter.com, four origins incl. www.)
  xgif-hook.content.ts  [world: MAIN, document_start]
    → lib/extraction/page-hook.ts + cache.ts
    fetches/page JSON is observed; focal media cached by status ID; no extension APIs
  xgif-relay.content.ts [world: ISOLATED, document_start]
    → lib/extraction/relay.ts + lib/media.ts
    ping/query/late-arrival bridge via window.postMessage; answers popup requests

Extension
  Popup (React)         entrypoints/popup/App.tsx (boot: lib/theme.ts + public/theme-boot.js)
    → lib/popup/view.ts, components/popup/* (incl. ThemeToggle), lib/site.ts, lib/jobs/state.ts
  Background (MV3 SW)   entrypoints/background.ts (thin) → lib/background/controller.ts
    → lib/jobs/coordinator.ts + lib/jobs/state.ts + lib/background/chrome.ts
  Offscreen document    entrypoints/offscreen/main.ts → run-job.ts
    → lib/pipeline/* (commands, probe, source, ffmpeg-loader) + FFmpeg.wasm + gifsicle worker
    one document per job; closed by background after save/failure/cancel
```

### Key files

- `lib/types.ts`, `lib/messages.ts`: shared records, runtime message unions, offscreen status/result types. **Update these first when a cross-context contract changes.**
- `lib/site.ts`: URL eligibility, X origin matches, strict source/thumbnail URL validators.
- `lib/presets.ts`: preset definitions and `computeOutputPlan` (dims/fps/scale/fps filter, no upscaling, 1080p ceiling).
- `lib/extraction/`: cache/normalizer (`cache.ts`), page instrumentation (`page-hook.ts`), relay state machine (`relay.ts`), protocol constants.
- `lib/media.ts`: sanitizer for untrusted `MediaItem`s from page/hook results; applied in relay and popup.
- `lib/jobs/state.ts`: persisted `PersistedState` under single key `xgif.state.v1`; validators, pruning (newest terminal + non-terminals), queue-safe active/display selectors.
- `lib/theme.ts` + `public/theme-boot.js` + `components/popup/ThemeToggle.tsx`: popup theme preference (`xgif.theme.v1` in popup-local Web Storage, values `browser | light | dark`), root attribute `data-xgif-theme` (absent in Browser mode), synchronous startup application. `theme-boot.js` duplicates the key/attribute on purpose so it runs before the bundle; `tests/unit/theme.test.ts` executes it against the TypeScript constants to catch drift. Theme tokens live at `:root` in `entrypoints/popup/style.css` (Aubergine palette, Berry warning); `popup.css` must use tokens, not hard-coded colors.
- `lib/jobs/coordinator.ts`: queue-ready job lifecycle, gates (`startGate`/`stateGate`/`reconcileGate`), stale-offscreen cleanup, reconcile, cancel/dismiss/show; the most subtle file in the repo.
- `lib/background/controller.ts` / `chrome.ts`: testable message routing/sender checks and Chrome dep implementations (offscreen create/close/status, downloads, badge, retries).
- `lib/pipeline/commands.ts`, `probe.ts`, `source.ts`, `ffmpeg-loader.ts`: exact CLI args, log parser, best-variant/probe helpers, reloadable FFmpeg loader.
- `entrypoints/offscreen/main.ts`, `run-job.ts`: protocol state (`idle` / `running` / `result-ready` / retained `error`) and conversion runner.
- `lib/background/` and `lib/pipeline/` helpers were extracted in the final fix wave specifically to make startup ordering/retry/download logic unit-testable. Keep Chrome wiring thin.

## 4. Job lifecycle and reconciliation invariants

- States: non-terminal `queued | fetching | converting | optimizing | saving`; terminal `done | error | cancelled`. Persisted newest-first in `xgif.state.v1.jobs`.
- **One terminal notification max (`MAX_TERMINAL_JOBS = 1`):** state keeps every non-terminal job plus only the newest terminal job. A new job/result replaces the previous card, so dismissing the latest result cannot resurrect an older card or badge; `normalizeState`/`pruneJobs` collapse legacy stacks on load/save. Do not raise the cap without a new decision — queue-readiness only needs non-terminal records.
- `startJob` validates status ID, preset, media, and every variant URL (`isAllowedSourceUrl`); refuses when any non-terminal job exists (`busy`); serializes same-tick calls; creates `queued`, prunes, persists, sets badge busy, dispatches. Dispatch sets `fetching`+`startedAt`, persists, ensures offscreen, sends RUN.
- If RUN replies "busy" for a stale offscreen, dispatch closes offscreen, ensures a fresh document, and retries RUN once; still busy → start failure. `dispatchedJobId`/`dispatching` mark ownership so reconcile cleanup never closes a document under an in-flight start/save.
- Save flow is idempotent: persist `saving` + result metadata **before** `downloads.download`; persist returned `downloadId` **before** waiting; duplicate/concurrent result messages call `startDownload` at most once (`savesInFlight`); `saving` + `downloadId` resumes waiting only; `saving` without `downloadId` becomes `save-interrupted` (`"Save was interrupted; try again"`) rather than downloading twice.
- Reconcile (on SW startup, popup open, and popup's ~3 s nudge while active) consumes offscreen status:
  - matching `running` → reattach; matching `result-ready` → save flow; matching `error` → apply that **specific** error, close offscreen;
  - `saving` with `downloadId` → resume wait; without → `save-interrupted`;
  - other non-terminals with no live owner → `error {code:'interrupted', message:'The GIF was interrupted. Please try again.'}`; stale/idle/`result-ready`/`error` offscreen docs not owned by a non-terminal job are closed;
  - a `queued` job with no active non-queued job and no live owner is dispatched (oldest queued = last queued in newest-first array).
- **Do not reintroduce the bug fixed in `71f7e47`:** offscreen failures must remain discoverable after the SW wakes from suspension. The offscreen keeps `active = {state:'error', jobId, error}` until the background closes it; if you change `OffscreenStatus`, update `messages.ts`, offscreen, `background/chrome.ts`, coordinator reconcile, and tests together.
- Terminal states are immutable (`updateJob` refuses terminal jobs). `failJob` refuses `saving` and is evaluated under the state gate. Cancel re-validates under the lock; closes offscreen best-effort even if already gone; late messages for cancelled/terminal jobs are ignored.
- Badge: active → `…`; reconcile-completed saves also set `done` (`✓`, auto-clear ~15 s via `chrome.ts`); error → `!` until dismissed/replaced; cancelled → idle. Badge writes are best-effort.
- Offscreen documents are created per job and closed after save/failure/cancel. `closeOffscreen` is idempotent. `getOffscreenStatus` retries while a document exists and returns an `unresponsive` state rather than fabricating `idle`/`null`; only return `null` when there is genuinely no usable document.
- Background accepts `XGIF_JOB_*` only from the offscreen page URL; popup messages are unrestricted across extension contexts.

## 5. Extraction and validation invariants

- Hook runs in MAIN world at `document_start`, wraps `window.fetch`/XHR without altering page behavior, observes JSON GraphQL/API responses + inline JSON state (`__INITIAL_STATE__`, JSON script tags), and swallows all observer errors.
- Cache keyed by numeric status ID; older/newer payload shapes both supported (`media_entities2` + base64 `Tweet:<id>` IDs, legacy `extended_entities`); quotes/replies stay under their own IDs; photos/text-only statuses are tracked as **seen with no usable media** separately from **not seen yet**. Variants: MP4 only, HTTPS `video.twimg.com` (subdomains allowed), no credentials, `.mp4`; sorted bitrate ↓, URL pixel area ↓, original order; bitrate 0 allowed for X GIFs.
- Relay: ping timeout 500 ms (`hook-missing`), query wait 5000 ms (`not-found`), immediate/late result resolves earlier. Malformed/foreign messages ignored. Relay sanitizes returned media with `lib/media.ts`.
- Do not treat "not loaded yet" as "no media": hook returns newly seen status IDs to pending queries. Popup copy distinguishes `no-media`, `not-found`, and `hook-missing`.
- URL parsing currently requires HTTPS, optional `www.` stripped, no credentials, accepted suffix rules. **Known debt:** `parsePostUrl` still accepts non-default ports (e.g., `x.com:444`); rejecting them is deferred.
- Source URL validation is layered: cache/hook → relay sanitizer → coordinator startJob → offscreen immediately before `fetch`. Do not remove any layer. E2E-localhost allowance compiles to false in production and is only active behind `__XGIF_E2E__`.

## 6. Pipeline landmines (learned the hard way)

- **Two-pass palette is non-negotiable.** The single-pass `split`/`palettegen`/`paletteuse` graph buffers frames and OOMed on a 10 s 1080p test. Palette pass writes one PNG; GIF pass reads input + palette. Clean up FFmpeg virtual FS files in `finally`; delete palette with `-frames:v 1 -update 1` style single-image output as encoded in `commands.ts`.
- Preserve exact filter order in `commands.ts`: optional `fps` then optional `scale` then palette filters; GIF pass wraps input as `[0:v]<filters or null>[x];[x][1:v]paletteuse=dither=sierra2_4a`.
- `gifsicle-wasm-browser` quirks:
  - pass the raw GIF as a **standalone `ArrayBuffer`** (not `Uint8Array` view; wrapper hangs);
  - override `gifsicle.tool.worker` to the extension-packaged `gifsicle-worker.js` (no Blob workers; CSP has `worker-src 'self'`);
  - command is exactly `-O2 --lossy=30`; wrapper has no internal timeout — cancel/cleanup closes the offscreen document to kill it.
- Engine assets are generated by `scripts/prepare-assets.mjs`: `public/ffmpeg/` (`ffmpeg-core.js/.wasm`, `worker.js`, `const.js`, `utils.js`, `errors.js`) and `public/gifsicle-worker.js` from `gifsicle.tool.workerLocalUrl`. They are gitignored — never commit or hand-edit. `@ffmpeg/ffmpeg`'s default CDN constants and a Vite-emitted worker chunk remain in bundle strings but are not loaded; all runtime loading uses local `runtime.getURL` paths (`classWorkerURL`, local core/wasm, packaged gifsicle worker).
- `lib/pipeline/ffmpeg-loader.ts`: never keep a resolved load promise when the instance is no longer `loaded`; worker crashes set `loaded=false`, and the loader must create/load a fresh instance (regression-tested in `tests/unit/ffmpeg-loader.test.ts`). Failed loads are terminated best-effort.
- Metadata: FFmpeg input probe log is preferred (works for X GIF MP4s where HTMLVideoElement duration was 0). `source.ts` falls back to media dimensions/duration, but fps is required; unknown fps fails `probe-failed`. Probe regexes are shared from `probe.ts`. **Known debt:** first log line containing `Video:` could be metadata or an attached-pic stream; tighten only if real X media ever fails probe.
- Output: `PipelineResult { blobUrl, bytes, rawGifBytes, outputWidth, outputHeight, durationSec }` + active phase updates. On success keep `result-ready` until document close; on failure retain `error` as above.
- Source fetch failures/etc. map to plain error codes/messages (`source-rejected`, `fetch-failed`, `probe-failed`, `conversion-failed`, `optimize-failed`); unknown errors collapse to `conversion-failed` without throwing out of the offscreen runner.

## 7. Testing, builds, and environment

- **Windows tooling:** Node 26 is at `C:\Program Files\nodejs` but may not be on the tool shell PATH. Prepend `$env:PATH = 'C:\Program Files\nodejs;' + $env:PATH` and use `npm.cmd` / `npx.cmd` if PowerShell blocks `npm.ps1`.
- **Version bumps:** edit `package.json` (and `package-lock.json`'s root version, e.g. `npm.cmd version patch --no-git-tag-version`), rebuild, and update the current version in §1. The popup reads the built manifest version at runtime, so no UI copy needs editing; `verify:manifest` fails on drift.
- **Brave:** `C:\Program Files\BraveSoftware\Brave-Browser\Application\brave.exe` by default; override with `BRAVE_PATH`. Playwright does not download browsers. If Brave is absent e2e tests skip.
- **Commands:** see root `AGENTS.md` and `README.md`. Core loop: `npm.cmd run compile`, `npm.cmd test`, `npm.cmd run build`, `npm.cmd run verify:manifest`, `npm.cmd run fixtures:e2e` (caches a 10 s 360p Big Buck Bunny MP4), `npm.cmd run test:e2e`.
- **Build mode hazard:** `npm.cmd run test:e2e` / `build:e2e` writes the E2E variant into `.output/chrome-mv3` (adds `http://127.0.0.1/*` host permission, localhost source allowance, `bridge.html/js`). Always finish with `npm.cmd run build && npm.cmd run verify:manifest` so `.output` holds the production variant. `verify:manifest` asserts exact production permissions/host set, CSP, content scripts (`document_start`, hook `MAIN`, relay isolated), no bridge, no `__XGIF_E2E__` identifier. Don't weaken or bypass it.
- **E2E behavior:**
  - Extraction tests route fake `https://x.com/**` HTML/GraphQL; they never hit real X.
  - Pipeline/job-flow tests serve the fixture over `127.0.0.1:0`; E2E mode adds localhost host access + source exception compile-time only.
  - Playwright intercepts extension downloads and rewrites stored paths to artifact GUID names; product code must stay unchanged (`filename` passed to `downloads.download`, `savedName = basename(item.filename)`). Tests assert the timestamp name on `job.filename` and validate bytes from the `downloads.search` path. Do not "fix" product code for Playwright's artifact naming.
  - `npm.cmd run test:e2e` on Windows may print a wrapper exit 1 due to a Node color-warning stderr line even when Playwright reports all passed — check the Playwright summary and `error` field before assuming failure.
  - Current e2e counts: 10 total — `extraction.spec.ts` 3, `pipeline.spec.ts` 2, `job-flow.spec.ts` 4 (including error retention/startup and START_JOB failure), `theme.spec.ts` 1 (opens the built `popup.html` in Brave: Browser follows `emulateMedia`, Light/Dark persist across reloads, 380px header fit, centered `LOCAL ONLY` badge within 1px and no overlap, icon-only options/24px+ targets, keyboard focus outline, boot script availability).
- **Unit tests:** 21 files / 341 tests. WXT `WxtVitest()` + `fakeBrowser` (import from `wxt/testing/fake-browser`), jsdom + Testing Library. Theme coverage: `theme.test.ts` (helpers + boot script), `theme-toggle.test.tsx` (radio behavior, storage failures, icon-only accessible names/tooltips), `theme-palette.test.ts` (parses `light-dark()` tokens from `style.css`, asserts WCAG contrast and that the accent stays in the purple/plum hue family). `coordinator-core.test.ts` and `coordinator-recovery.test.ts` use cloned persisted-state harnesses to catch in-place mutation regressions; `background-controller.test.ts`/`background-chrome.test.ts` cover ordering/sender/retry/download/badge. Keep tests real and pristine (no console noise); don't weaken assertions.
- **Manual smoke (real logged-in Brave):** load `.output/chrome-mv3` unpacked via `brave://extensions` → developer mode → Load unpacked; reload already-open X pages once so content scripts attach. Checklist: X GIF post → true GIF; regular video → highest variant; presets + persistence; close popup mid-job/reopen; Cancel then new grab; multi-media picker; photos-only no-media; feed/profile/search scope notice; >60 s warning + Grab anyway; Show in folder; Dismiss; popup theme toggle (Browser follows Brave, Light/Dark persist, readable on every popup state including job cards and errors). Current status is only the user's informal brief try for v1 and automated Brave e2e for the theme — re-run the full checklist before claiming full manual validation.

## 8. Known debt, deferred work, and non-goals

- **Deferred by decision:** ~8 MB size cap / target-size optimization; pre-conversion size estimates; custom quality fields; queue/batch/keyboard shortcuts; gifski encoder (optional future upgrade); local helper/desktop app; other sites/browsers; media library/history; system notifications; sidecar metadata.
- **Licensing before any public distribution:** FFmpeg core is GPL-2.0-or-later and gifsicle is GPL-2.0 (wrapper MIT). Personal/private use is fine; publishing the built extension needs a licensing/source-availability review (likely opening source + notices). Do not publish to a store or make the repo public without a decision.
- **Known minor debt** (none blocking, kept from the final review/PR #1; see PR description for the full list and `docs/decisions.md` history):
  - `parsePostUrl` accepts non-default ports; E2E localhost check rejects default port-80 URLs (fixtures use ephemeral ports).
  - Extraction cache edge cases: merging sightings when only one has `id_str`; non-empty photos-only `media_entities2` suppressing a legacy video array; invalid video bitrate coerced to 0; URL dedupe before sorting keeps first bitrate; independent seen/media FIFO caps.
  - Probe parser takes the first line containing `Video:`; H/M/S duration arithmetic has negligible 1-ULP differences.
  - Coordinator: loose `saveFlowRan`/`runSaveFlow` returns; queued job alongside a live active job is failed as interrupted on reconcile (v1 has one active job — revisit with queue); `handleProgress` accepts regressions; some test races depend on microtask counts; `setBadge` interleaving is cosmetic.
  - UI/polish: `lib/popup/view.ts`/`JobCard` transitively import `wxt/browser` via `state.ts`; `formatBytes` unit boundary rounding; `Show in folder` guard uses `!== undefined`; busy copy only shown in found-media branch; small uppercase labels; `EXTRACT_STATUSES` not compile-time tied to the union; a couple of minor popup test gaps; README command block omits `build:e2e`; AGENTS cites the machine Node path.
  - Bundle: unused local Vite worker chunk and unused `@ffmpeg/ffmpeg` CDN constants remain in strings (never loaded); gifsicle worker override assigned per call.
- **Deliberately not verified by hand yet:** full manual smoke checklist edges listed in §7 (automated coverage exists, but real logged-in X can change and should be re-checked before a release or after touching extraction).
- **Next-up candidates (not commitments; record decisions first):**
  - Complete the full manual smoke checklist in logged-in Brave (multi-media picker, >60 s warning, every preset, Cancel, Show in folder, Dismiss).
  - Validate Balanced/Compact output quality and size on real clips; revisit a size target only if sharing needs it.
  - Queue support: job records are queue-friendly, but the coordinator currently enforces one active job and reconcile marks queued jobs behind a live active job as interrupted; design the queue state machine and UI together before enabling it.
  - Public-sharing prep: licensing/source-availability review for FFmpeg core and gifsicle (GPL), bundle cleanup (unused worker chunk/CDN constants), extension-store packaging/permission review.
  - Pick up relevant minor debt from PR #1 when touching those areas.

## 9. Working agreements for changes

1. **Check decisions first.** If a requested change conflicts with §2/`docs/decisions.md`, surface it and record a new decision instead of silently changing behavior. Product copy in `components/popup/*` is pinned by tests — update tests and the design/decisions if copy must change.
2. **Keep process boundaries intact.** MAIN-world hook has no extension APIs; popup never writes job state or `browser.storage` (its one exception is the popup-only theme key `xgif.theme.v1` in popup-local Web Storage); background owns job state/downloads/badge; offscreen owns transformation; no remote code/workers. If adding a cross-context field, update `lib/messages.ts` (and offscreen status validation in `lib/background/chrome.ts`) plus tests.
3. **Preserve invariants when editing the coordinator/offscreen.** See §4 and §6; add a regression test for every race/error-ordering fix. Terminal states stay terminal; saving jobs are protected; generic `interrupted` must never mask a retained specific offscreen error.
4. **Verify before claiming done:** run compile, unit tests, production build + manifest guard, e2e (fixture cached), then production build + guard again; leave `.output` as production. Changes to extraction should include real-Brave manual smoke when possible.
5. **Repo hygiene:** don't commit `node_modules/`, `.output/`, `.wxt/`, `test-results/`, `public/ffmpeg/`, `public/gifsicle-worker.js`, `tests/fixtures/.cache/`, `.superpowers/`, `.worktrees/`. Do not commit downloaded GIFs or user data. Keep throwaway experiments out of the repo unless promoted via a decision.
6. **Docs to update alongside code:** `docs/decisions.md` for any real choice; this handbook for architecture/pitfalls/test changes; `README.md`/`AGENTS.md` for commands/layout/status; design doc only when the approved design changes.
7. **Repo workflow:** start from up-to-date `main` (`git fetch origin`, fast-forward `main`), do changes on a feature branch/worktree, push and open a PR, and merge once required checks are green. The remote is private (`origin` → `ltwt226/XGif`); do not make it public, publish to an extension store, or add a remote service without a recorded decision. The old `xgif-v1` branch/worktree is merged history — do not continue work from it.

## 10. Change recipes (where to edit, what to update)

| If changing... | Start here | Also update / verify |
|---|---|---|
| A product behavior or default | `docs/decisions.md` (new entry first); approved design if it changes architecture | Affected code, unit + e2e tests, manual smoke, handbook §2/§7 |
| Conversion commands, presets, scaling, probe | `lib/presets.ts`, `lib/pipeline/commands.ts`, `lib/pipeline/source.ts`, `entrypoints/offscreen/run-job.ts` | `tests/unit/presets.test.ts`, `pipeline-commands.test.ts`, `pipeline-source.test.ts`, `ffmpeg-loader.test.ts`; `tests/e2e/pipeline.spec.ts`; handbook §6 |
| Popup copy, states, actions | `components/popup/*`, `lib/popup/view.ts`, `entrypoints/popup/App.tsx` | `tests/unit/popup-view.test.tsx`, `popup-format.test.ts`, `popup-app.test.tsx`; design copy if product-facing; manual popup check |
| Popup theme, palette, tokens | `lib/theme.ts`, `public/theme-boot.js`, `entrypoints/popup/index.html`, `entrypoints/popup/style.css`, `components/popup/ThemeToggle.tsx`, `components/popup/popup.css` | `tests/unit/theme.test.ts`, `theme-toggle.test.tsx`, `theme-palette.test.ts`; `tests/e2e/theme.spec.ts`; decisions + theme design; compile/unit/e2e + production build/manifest guard; keep hard-coded colors out of `popup.css` |
| X extraction / media parsing | `lib/extraction/cache.ts`, `page-hook.ts`, `relay.ts`, `protocol.ts`, `lib/media.ts` | `tests/unit/extraction-*`, `tests/e2e/extraction.spec.ts`; real logged-in X smoke (X changes without notice) |
| Job lifecycle, recovery, saves, cancel | `lib/jobs/coordinator.ts`, `lib/jobs/state.ts`, `lib/messages.ts`, `lib/background/*` | `coordinator-core.test.ts`, `coordinator-recovery.test.ts`, `background-controller.test.ts`, `background-chrome.test.ts`, `tests/e2e/job-flow.spec.ts`; add a regression test for every race/error-ordering fix |
| Manifest, permissions, CSP, E2E mode | `wxt.config.ts`, `scripts/verify-manifest.mjs`, `scripts/prepare-e2e-build.mjs` | `npm run build && npm run verify:manifest`; confirm production has no localhost/bridge/E2E flag; rerun e2e; record a decision for privacy/user-visible changes |
| Stored schema (`xgif.state.v1`) | `lib/types.ts`, `lib/jobs/state.ts` (`normalizeState`/`loadState`) | Bump/version migrations carefully; update coordinator, popup, and state/coordinator tests; never silently drop an active job |
| Test/build tooling | `package.json`, `vitest.config.ts`, `playwright.config.ts`, `scripts/*` | `README.md`, `AGENTS.md`, handbook §7; preserve the production-vs-E2E build distinction and manifest guard |

## 11. Troubleshooting quick hits

- **`node` not recognized or `npm.ps1` blocked:** prepend `C:\Program Files\nodejs` to `PATH` in the same PowerShell command and use `npm.cmd`/`npx.cmd` (see §7).
- **`verify:manifest` complains about `127.0.0.1`, `bridge.html`, or `__XGIF_E2E__`:** `.output/chrome-mv3` still holds the E2E build from `test:e2e`. Run `npm run build` (production) then `npm run verify:manifest`.
- **E2E skips or cannot find Brave/fixture:** confirm `C:\Program Files\BraveSoftware\Brave-Browser\Application\brave.exe` (or set `BRAVE_PATH`) and run `npm run fixtures:e2e` once to cache `tests/fixtures/.cache/sample-360.mp4`.
- **Playwright e2e ends with a wrapper exit-1 line on Windows:** Node may print a color-warning line to stderr after Playwright reports all tests passed; read the Playwright summary and JSON `error` field before treating it as a test failure.
- **Popup says it cannot read the page right after loading/reloading the extension:** reload the already-open X post once so the `document_start` hook and relay are injected, then reopen the popup. Persistent failure: check manifest content scripts guard and `hook-missing`.
- **Popup says "No video or GIF" on a real video post:** confirm it is a focused single-post page and the focal status ID is correct; X may have changed payload shapes or the capture missed. Start with `tests/unit/extraction-*` + `tests/e2e/extraction.spec.ts`, then real-X smoke.
- **Conversion fails on a heavy/long clip:** browser WASM is memory/time bound; use a smaller preset, expect long jobs to take minutes, and note there is no hard duration cap. The offscreen document retains the specific error (`source-rejected`/`fetch-failed`/`probe-failed`/`conversion-failed`/`optimize-failed`) across service-worker suspension; a generic `interrupted` for a real conversion failure is an ordering regression (see §4).
- **Raw `"Offscreen is busy"` reaches the user:** the coordinator retries a stale/busy offscreen once by closing and recreating it; if it still surfaces, the stale document could not be closed or two jobs raced — inspect coordinator/background tests.
- **Playwright download filename looks like a GUID:** Playwright rewrites extension downloads to artifact paths; product naming is asserted through `job.filename` and file bytes. Do not change product code for this.
- **State appears stuck busy after a browser/tab crash:** startup reconcile should mark orphaned non-terminal jobs interrupted or resume saves; inspect `xgif.state.v1`, `coordinator-recovery` tests, and offscreen status handling.
- **Message/protocol change causes silent popup or background failures:** update `lib/messages.ts` plus both sender and receiver, extend offscreen status validation in `lib/background/chrome.ts`, and rerun background/coordinator/e2e suites; offscreen-originated `XGIF_JOB_*` messages are only accepted from the offscreen document URL.
