# XGif agent handbook

Detailed engineering notes for AI agents and developers working on XGif. Keep this practical: what is settled, how the pieces fit, where the sharp edges are, and how to verify a change.

- **Last updated:** 2026-12-31 (reflects `main` at `ef5d93d`, v1 complete)
- **Repository:** <https://github.com/ltwt226/XGif> (private)
- **Read first:** [AGENTS.md](../AGENTS.md) (operating guardrails), [docs/decisions.md](decisions.md) (authoritative decision log), and the [approved design](superpowers/specs/2026-12-31-xgif-design.md).
- **Authority:** current user instruction > `docs/decisions.md` / approved design > this handbook > the implementation plan. If code and this file disagree, check the decision log; update both when a real choice changes.

## 1. Current state

- **v1 implementation is complete** on `main` (merged via PR [#1](https://github.com/ltwt226/XGif/pull/1), merge commit `ef5d93d`).
- **Automated checks on final tree:** TypeScript compile clean; Vitest **18 files / 294 tests**; production build + manifest guard pass; Playwright **9/9** (3 extraction, 2 pipeline, 4 job-flow) against installed Brave.
- **Manual smoke:** the user loaded the production build in logged-in Brave, tried it briefly, and reported it working. This was an **informal pass** — the full edge-case checklist (multi-media picker, >60 s warning, every preset, cancel, Show in folder, dismiss, etc.) was not individually hand-confirmed. Automated tests cover the logic and e2e flows.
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
| Feedback | Popup: `Converting…` → `Optimizing…` → `Saved to Downloads` + filename + actual size + `Show in folder`; stays until dismissed. No fake percentages or system notifications. Toolbar badge shows busy/done/failed/idle. Closing popup does not cancel. |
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
  Popup (React)         entrypoints/popup/App.tsx
    → lib/popup/view.ts, components/popup/*, lib/site.ts, lib/jobs/state.ts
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
- `lib/jobs/state.ts`: persisted `PersistedState` under single key `xgif.state.v1`; validators, pruning (10 terminal + non-terminals), queue-safe active/display selectors.
- `lib/jobs/coordinator.ts`: queue-ready job lifecycle, gates (`startGate`/`stateGate`/`reconcileGate`), stale-offscreen cleanup, reconcile, cancel/dismiss/show; the most subtle file in the repo.
- `lib/background/controller.ts` / `chrome.ts`: testable message routing/sender checks and Chrome dep implementations (offscreen create/close/status, downloads, badge, retries).
- `lib/pipeline/commands.ts`, `probe.ts`, `source.ts`, `ffmpeg-loader.ts`: exact CLI args, log parser, best-variant/probe helpers, reloadable FFmpeg loader.
- `entrypoints/offscreen/main.ts`, `run-job.ts`: protocol state (`idle` / `running` / `result-ready` / retained `error`) and conversion runner.
- `lib/background/` and `lib/pipeline/` helpers were extracted in the final fix wave specifically to make startup ordering/retry/download logic unit-testable. Keep Chrome wiring thin.

## 4. Job lifecycle and reconciliation invariants

- States: non-terminal `queued | fetching | converting | optimizing | saving`; terminal `done | error | cancelled`. Persisted newest-first in `xgif.state.v1.jobs`.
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
- **Brave:** `C:\Program Files\BraveSoftware\Brave-Browser\Application\brave.exe` by default; override with `BRAVE_PATH`. Playwright does not download browsers. If Brave is absent e2e tests skip.
- **Commands:** see root `AGENTS.md` and `README.md`. Core loop: `npm.cmd run compile`, `npm.cmd test`, `npm.cmd run build`, `npm.cmd run verify:manifest`, `npm.cmd run fixtures:e2e` (caches a 10 s 360p Big Buck Bunny MP4), `npm.cmd run test:e2e`.
- **Build mode hazard:** `npm.cmd run test:e2e` / `build:e2e` writes the E2E variant into `.output/chrome-mv3` (adds `http://127.0.0.1/*` host permission, localhost source allowance, `bridge.html/js`). Always finish with `npm.cmd run build && npm.cmd run verify:manifest` so `.output` holds the production variant. `verify:manifest` asserts exact production permissions/host set, CSP, content scripts (`document_start`, hook `MAIN`, relay isolated), no bridge, no `__XGIF_E2E__` identifier. Don't weaken or bypass it.
- **E2E behavior:**
  - Extraction tests route fake `https://x.com/**` HTML/GraphQL; they never hit real X.
  - Pipeline/job-flow tests serve the fixture over `127.0.0.1:0`; E2E mode adds localhost host access + source exception compile-time only.
  - Playwright intercepts extension downloads and rewrites stored paths to artifact GUID names; product code must stay unchanged (`filename` passed to `downloads.download`, `savedName = basename(item.filename)`). Tests assert the timestamp name on `job.filename` and validate bytes from the `downloads.search` path. Do not "fix" product code for Playwright's artifact naming.
  - `npm.cmd run test:e2e` on Windows may print a wrapper exit 1 due to a Node color-warning stderr line even when Playwright reports all passed — check the Playwright summary and `error` field before assuming failure.
  - Current e2e counts: 9 total — `extraction.spec.ts` 3, `pipeline.spec.ts` 2, `job-flow.spec.ts` 4 (including error retention/startup and START_JOB failure).
- **Unit tests:** WXT `WxtVitest()` + `fakeBrowser` (import from `wxt/testing/fake-browser`), jsdom + Testing Library. `coordinator-core.test.ts` and `coordinator-recovery.test.ts` use cloned persisted-state harnesses to catch in-place mutation regressions; `background-controller.test.ts`/`background-chrome.test.ts` cover ordering/sender/retry/download/badge. Keep tests real and pristine (no console noise); don't weaken assertions.
- **Manual smoke (real logged-in Brave):** load `.output/chrome-mv3` unpacked via `brave://extensions` → developer mode → Load unpacked; reload already-open X pages once so content scripts attach. Checklist: X GIF post → true GIF; regular video → highest variant; presets + persistence; close popup mid-job/reopen; Cancel then new grab; multi-media picker; photos-only no-media; feed/profile/search scope notice; >60 s warning + Grab anyway; Show in folder; Dismiss. Current status is only the user's informal brief try — re-run the full checklist before claiming full manual validation.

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

## 9. Working agreements for changes

1. **Check decisions first.** If a requested change conflicts with §2/`docs/decisions.md`, surface it and record a new decision instead of silently changing behavior. Product copy in `components/popup/*` is pinned by tests — update tests and the design/decisions if copy must change.
2. **Keep process boundaries intact.** MAIN-world hook has no extension APIs; popup never writes storage; background owns state/downloads/badge; offscreen owns transformation; no remote code/workers. If adding a cross-context field, update `lib/messages.ts` (and offscreen status validation in `lib/background/chrome.ts`) plus tests.
3. **Preserve invariants when editing the coordinator/offscreen.** See §4 and §6; add a regression test for every race/error-ordering fix. Terminal states stay terminal; saving jobs are protected; generic `interrupted` must never mask a retained specific offscreen error.
4. **Verify before claiming done:** run compile, unit tests, production build + manifest guard, e2e (fixture cached), then production build + guard again; leave `.output` as production. Changes to extraction should include real-Brave manual smoke when possible.
5. **Repo hygiene:** don't commit `node_modules/`, `.output/`, `.wxt/`, `test-results/`, `public/ffmpeg/`, `public/gifsicle-worker.js`, `tests/fixtures/.cache/`, `.superpowers/`, `.worktrees/`. Do not commit downloaded GIFs or user data. Keep throwaway experiments out of the repo unless promoted via a decision.
6. **Docs to update alongside code:** `docs/decisions.md` for any real choice; this handbook for architecture/pitfalls/test changes; `README.md`/`AGENTS.md` for commands/layout/status; design doc only when the approved design changes.
