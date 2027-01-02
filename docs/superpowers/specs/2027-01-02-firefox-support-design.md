# PryGif Firefox (Windows + Linux) support — design

**Date:** 2027-01-02
**Status:** Draft — awaiting approval
**Scope:** Add a Firefox desktop build (Windows and Linux) of PryGif from the same source tree and version, released as an unlisted AMO-signed `.xpi` alongside the existing Brave/Chromium zip. No separate Firefox version, no product-behavior changes, no store listing.

## Why

PryGif currently ships only the Brave/Chromium Manifest V3 build. The owner wants a Firefox version that also works on Linux, distributed to friends as a second download on the same GitHub release. Normal Firefox will not permanently install unsigned extensions, so the chosen distribution route is an unlisted AMO signature (free, no public store page). One signed `.xpi` works on Firefox on Windows, Linux, and macOS because the extension is pure WebExtension APIs plus WebAssembly; only Windows and Linux are claimed and tested here.

## Goals

- One codebase, one `package.json` version, one release: a Brave/Chromium build and a Firefox build of the same features and UI.
- Firefox 128+ desktop support on Windows and Linux, with identical behavior for extraction, presets/settings, conversion, optimization, cancel, saving, badge, theme, and settings snapshots.
- A Firefox JSON manifest with only the permissions and keys Firefox needs, guarded as strictly as the Chrome one.
- Existing Brave/Chromium behavior, manifest, E2E, and package artifact stay unchanged.
- Build, manifest verification, unit tests, and packaging for both targets run on the existing Ubuntu CI (so Linux build/package coverage needs no VM).
- Release artifacts: unchanged `release/prygif-<version>.zip` plus Firefox submission `release/prygif-<version>-firefox.zip`, signed `prygif-<version>-firefox.xpi` attached to the GitHub release, and a documented AMO source archive/submission step.

## Non-goals

- No listed AMO store page, auto-update (`update_url`), Chrome Web Store/Edge listing, or Safari support.
- No Firefox Android, mobile, or non-desktop support.
- No separate Firefox version number, fork, or codebase.
- No changes to presets, conversion pipeline, optimization, job lifecycle, popup UI, themes, storage schema, or settings.
- No automated Firefox browser E2E harness in this change; real-Firefox verification is a manual smoke checklist.
- No AMO credentials, API keys, or signing automation committed to the repo or encrypted into CI.

## Anti-goals

- Do not put OS-specific code anywhere in the extension runtime.
- Do not use a Firefox MV3 event page as the conversion host (it can be unloaded while idle).
- Do not replace the Chrome offscreen document path or alter its message protocol.
- Do not let Firefox manifest/permission requirements leak into the Chrome build or weaken `verify-manifest.mjs`.

## Constraints

- WXT 0.21 defaults Firefox to MV2 (`wxt build -b firefox` → `.output/firefox-mv2`) and converts `action` → `browser_action`, `host_permissions` → `permissions`, and CSP object → MV2 string. The Chrome build stays MV3 in `.output/chrome-mv3`.
- Firefox has no `chrome.offscreen`, `chrome.runtime.getContexts`, or `offscreen` permission equivalent; Mozilla closed the offscreen API request as WONTFIX. Firefox MV2 background pages are real extension pages with a DOM.
- Firefox MV2 exposes `browser.browserAction`, not `browser.action`; the toolbar manifest key is `browser_action`.
- Content scripts need Firefox 128+ for `world: "MAIN"` (supported in MV2 from Firefox 128); `light-dark()` needs 120+; `'wasm-unsafe-eval'` is supported in MV2 CSP (Firefox 102+).
- Normal Firefox release/beta requires a Mozilla-signed add-on for permanent installation. Unlisted AMO signing is free but needs an AMO account/API credentials and a source archive because the build is bundled.
- Repo rules: `package.json` is the only version source; manifests are fail-closed verified; `npm run package` leaves `.output/chrome-mv3` as the production build; changes in browser scope or distribution need a `docs/decisions.md` entry.

## Approaches considered

1. **Firefox MV2 build with a persistent background page hosting the converter through a hidden `offscreen.html` iframe (chosen).** The background page stays alive for the whole browser session and has DOM and Worker access. A hidden same-extension iframe loads the existing offscreen page, so the current offscreen protocol (`PRYGIF_OFFSCREEN_RUN/STATUS`, `PRYGIF_JOB_PROGRESS/RESULT/ERROR`), sender-URL checks, status probing, reconciliation, and cancel-by-teardown all keep working. Removing the iframe terminates FFmpeg/gifsicle workers exactly like `chrome.offscreen.closeDocument()`, including a hung gifsicle worker. Tradeoff: stays on MV2; Mozilla still supports and signs MV2, but a future forced MV3 move would need a new conversion-host design.
2. **Firefox MV3 with the background event page running conversion directly.** Matches Chrome's manifest version and needs no iframe, but Firefox event pages can be unloaded when idle; a long conversion could die after the popup closes. Cancel would also need direct worker-termination plumbing because gifsicle's wrapper has no cancel API, and MV3 host permissions are user-revocable. Rejected for reliability and missing lifecycle equivalent.
3. **Visible tab/window or iframe inside a non-persistent page as an offscreen stand-in.** Bad UX or dies with the host page. Rejected.

## Design

### Version, build targets, and release artifacts

- Single version in `package.json`; bump `0.5.0` → `0.6.0` for the new browser target. No Firefox-specific version. Both builds come from the same commit.
- `npm run build` remains the production Chrome MV3 build in `.output/chrome-mv3` (unchanged).
- Add `npm run build:firefox`: `node scripts/prepare-assets.mjs && wxt build -b firefox` → `.output/firefox-mv2`.
- Add `npm run verify:manifest:firefox`: verifies the Firefox production manifest/runtime files against the Firefox contract below.
- `npm run package` remains Chrome-only: `build` + `verify:manifest` + Chrome release zip `release/prygif-<version>.zip` (unchanged name/layout).
- Add `npm run package:firefox`: Firefox build + manifest verify + writes `release/prygif-<version>-firefox.zip`. That zip contains the Firefox extension files at the archive root plus the same distribution docs/license files as the Chrome release zip (`INSTALL.md`, `LICENSE`, `THIRD_PARTY_NOTICES.md`, `licenses/*.txt`). If AMO validation rejects the extra docs in an uploaded package, the release step may strip docs from the upload and publish them alongside the XPI.
- Add `npm run package:all` (`package` + `package:firefox`) for convenience/CI; both production outputs remain in `.output/`.
- **Signing is a manual release step**, not part of `npm run package:firefox`: upload `release/prygif-<version>-firefox.zip` as a new version of the add-on on AMO (unlisted channel) with a source archive of the repo source (`git archive` of the release commit, containing `package-lock.json` and build instructions), then download the Mozilla-signed `prygif-<version>-firefox.xpi`. Attach both the Chrome zip and signed Firefox `.xpi` to the GitHub release. No credentials are stored in the repo or CI.
- No `update_url` / auto-update: Firefox users update manually by downloading the new signed `.xpi` and installing it; the stable add-on ID preserves stored settings and state.
- Add-on ID: `prygif@ltwt226.github.io`, fixed forever once the first version is signed.
- `THIRD_PARTY_NOTICES.md`/`licenses/` content is unchanged unless dependencies change (none planned for runtime).

### Build configuration and platform selection

- `wxt.config.ts` changes `manifest` to a function of the WXT build environment (`browser`, `manifestVersion`, `mode`, `command`) so each target gets its own manifest object.
  - Chrome branch keeps the current MV3 manifest byte-for-byte in contract: `permissions: ['storage', 'downloads', 'offscreen']`, `host_permissions`, MV3 CSP object, `minimum_chrome_version: '123'`, `action` with title/icon map.
  - Firefox branch omits `minimum_chrome_version` and the `offscreen` permission; adds `browser_specific_settings.gecko` and keeps the same name/description/icons/action/content scripts/CSP. WXT performs the MV2 key moves.
- Background entrypoint: `defineBackground({ persistent: { firefox: true }, main() { ... } })`. Firefox MV2 emits `background.scripts: ['background.js'], persistent: true`; Chrome MV3 remains `background.service_worker: 'background.js'`.
- Chrome-only `chrome.offscreen`/`chrome.runtime.getContexts` calls stay out of the Firefox runtime path (build-time `import.meta.env.FIREFOX` branch in thin wiring; keep Chrome behavior unchanged). The offscreen HTML/JS entrypoint remains built for both targets because Firefox loads it in the hidden iframe.
- The Firefox branch of the manifest is only emitted for `wxt build -b firefox`; default `wxt build` remains the Chrome target.

### Manifest contracts

**Chrome (unchanged):** existing `verify-manifest.mjs` expectations stay exactly as they are — MV3, permissions `storage/downloads/offscreen`, exact host set, MV3 CSP object, `minimum_chrome_version: '123'`, `action.default_icon`, `background.service_worker`, exact content scripts, icons, all runtime files, no E2E artifacts/`127.0.0.1`/`__PRYGIF_E2E__`.

**Firefox (`.output/firefox-mv2/manifest.json`):**

- `manifest_version: 2`.
- `name: "PryGif"`, same description, `version` equal to `package.json`.
- `icons`: same five PNGs.
- `browser_action`: `default_popup: "popup.html"`, `default_title: "PryGif"`, `default_icon` map with all five sizes (WXT converts the shared `action` config).
- `background`: `{ "scripts": ["background.js"], "persistent": true }`.
- `permissions`: API permissions `storage` and `downloads` **plus** the six host patterns (`https://x.com/*`, `https://www.x.com/*`, `https://twitter.com/*`, `https://www.twitter.com/*`, `https://video.twimg.com/*`, `https://pbs.twimg.com/*`) because WXT moves `host_permissions` into MV2 `permissions`. No `offscreen`, no extra API permissions.
- `content_security_policy`: string form of the shared policy, `"script-src 'self' 'wasm-unsafe-eval'; object-src 'self'; worker-src 'self';"` (validate that Firefox/AMO accepts it; if Firefox rejects `worker-src`, it can be dropped since self workers still fall back to `script-src 'self'`).
- `browser_specific_settings.gecko`: `id: "prygif@ltwt226.github.io"`, `strict_min_version: "128.0"`, `data_collection_permissions: { "required": ["none"] }`.
- `content_scripts`: same two entries as Chrome — hook in `world: "MAIN"` at `document_start`, relay isolated at `document_start`, same four X/Twitter matches, no CSS.
- Absent: `minimum_chrome_version`, `action`, `host_permissions`, `offscreen` permission, optional permissions, web-accessible resources, `update_url`, `bridge.html`/`bridge.js`, `127.0.0.1` host access.
- Required runtime files present and non-empty: `background.js`, `popup.html`, `offscreen.html`, `theme-boot.js`, `gifsicle-worker.js`, all six `ffmpeg/*` assets, both content scripts, all five icons.
- The Firefox verifier scans JS/HTML for `__PRYGIF_E2E__` like the Chrome guard and rejects unexpected top-level permission/runtime entries.
- Share common checks/helpers between the Chrome and Firefox verifier scripts; do not weaken the Chrome guard.

### Background and conversion host

Shared behavior (both targets):

- `JobCoordinator` and its dependencies stay the same. The background still owns `prygif.state.v1` and `prygif.settings.v1`, downloads, badges, reconciliation, and job snapshots.
- The offscreen protocol is unchanged: `PRYGIF_OFFSCREEN_RUN` (job id, media, resolved `ConversionSnapshot`) and `PRYGIF_OFFSCREEN_STATUS` to the converter; `PRYGIF_JOB_PROGRESS`/`RESULT`/`ERROR` back; background accepts job notifications only from the offscreen document URL (`browser.runtime.getURL('offscreen.html')`).
- `downloads.download` is called by the background with the result's `blobUrl` and filename; `waitForDownloadWith` polls `downloads.search`; `downloads.show` implements Show in folder. `startDownload`/`waitForDownload`/`showDownload` are shared.

Chrome (unchanged):

- Service worker creates/uses the `chrome.offscreen` document (`offscreen.html`), queries its status through `getOffscreenProbe`, and closes it on cancel/failure/completion/stale cleanup.

Firefox:

- Background page is persistent for the browser session. It hosts a **single hidden iframe** whose `src` is `browser.runtime.getURL('offscreen.html')` (hidden via `display: none` or zero-size offscreen styling, appended to the background page DOM). The same `offscreen.html`/`main.ts`/`run-job.ts` runs inside it unchanged.
- `ensureOffscreen()` Firefox implementation: if the hidden iframe exists and is connected, reuse it; otherwise create and append one (guard concurrent calls so only one iframe is ever created), then wait until `PRYGIF_OFFSCREEN_STATUS` answers using the existing readiness loop/timeouts. If the iframe never answers, surface the same engine-start failure.
- `closeOffscreen()` Firefox implementation: remove the iframe from the DOM and clear the stored reference; idempotent when absent. Removing the iframe unloads its document and terminates its FFmpeg/gifsicle workers, preserving Cancel for both ordinary conversion and a stuck gifsicle run. Closing the browser/extension unloads the background page and iframe together.
- `queryOffscreenStatus()` and `runOffscreen()` stay the same runtime messages. The iframe is an extension document at `offscreen.html`, so sender-URL checks and message routing match Chrome.
- `reconcile` works unchanged: live iframe status (`running`, `result-ready`, `error`) reattaches/saves/applies the real error; absent iframe with a non-terminal job fails `interrupted`; stale/idle iframe documents are removed; busy-response retry removes the old iframe and creates a fresh one.
- Badge: use `browser.action` when present, otherwise `browser.browserAction` (Firefox MV2). Same text/colors/timers/behavior.
- Real-Firefox smoke must confirm `runtime.sendMessage` reaches the hidden iframe and that a blob URL created in that iframe can be passed to `downloads.download`. If hidden-iframe messaging is not viable in Firefox, fallback is a dedicated conversion Web Worker entrypoint using the same `runConversionJob` and a small adapter (same coordinator deps); if Firefox rejects cross-context blob URLs, have the offscreen return bytes for the background to wrap in a blob. These are validation fallbacks, not planned redesigns.

Structure for testability:

- Keep `entrypoints/background.ts` as thin wiring. Put platform-specific offscreen-document management and badge API selection in framework-free helper modules under `lib/background/` with injected browser/document APIs so unit tests cover iframe create/reuse/remove/idempotence, status probes, sender-URL acceptance, and `action` vs `browserAction` choice. Chrome path behavior and existing helper tests remain green.

### Popup, content scripts, extraction, and pipeline

- Popup React code, themes, settings screen, and storage are unchanged; `light-dark()` and native radios/selects work in Firefox 128+. Popup uses the standard `browser.*` APIs already in use (`tabs.query`, `tabs.sendMessage`, `runtime`, `storage`).
- Content scripts are the same two entries; Firefox 128+ supports `world: "MAIN"` for the hook in MV2. The page hook wraps page `fetch`/XHR and uses `postMessage`; the relay uses standard extension messaging. X extraction needs real-Firefox smoke.
- Host permissions in MV2 are granted at install (with the normal Firefox permission prompt) and cover x.com/twitter.com content scripts and extension-page fetches to video.twimg.com/pbs.twimg.com.
- FFmpeg.wasm (`@ffmpeg/core` single-thread, local `classWorkerURL` module worker + local core/wasm) and `gifsicle-worker.js` (classic worker with WASM) are loaded from packaged extension assets; no CDN, no blob workers, no SharedArrayBuffer requirement. CSP has `'wasm-unsafe-eval'` and `worker-src 'self'`.
- No pipeline command, palette, optimization (`-O2 --lossy`), filter, snapshot, or filename changes.

### Docs and decisions

- `docs/decisions.md`: new entry recording Firefox desktop support (Windows + Linux), Firefox 128+ MV2 persistent-background + hidden-iframe conversion host, single version/source, unlisted AMO-signed XPI alongside the Brave zip, manual signing with no credentials in repo/CI, and CI verification on Ubuntu. Supersedes the "other browsers deferred" nor "pure Brave only" statements for Firefox.
- `README.md`: mention both downloads and Firefox 128+ on Windows/Linux; keep install links to INSTALL and the latest release.
- `INSTALL.md`: add a Firefox section (download the signed `.xpi` from the release, install/open with Firefox, Add; requires Firefox 128+; manual update by installing the newer signed `.xpi`; uninstall from Add-ons); keep the Chromium instructions; remove "does not work in Firefox"; keep Safari unsupported; update requirements/More links.
- `CONTRIBUTING.md`: add `build:firefox`, `verify:manifest:firefox`, `package:firefox`, `package:all`; document Firefox dev loading (`wxt -b firefox` / load `.output/firefox-mv2` temporarily via `about:debugging`), and release steps for AMO unlisted signing/source archive/attaching both assets.
- `AGENTS.md` and `docs/agent.md`: update project state, browser support, layout (Firefox host helper, new scripts/manifests), commands, verification counts, decisions summary, and manual-smoke caveats. Keep the existing Chrome guardrails intact.
- Version bump `0.5.0` → `0.6.0` in `package.json`/`package-lock.json`; popup/header shows the version from the manifest. No separate Firefox version.

### Verification

Automated (run locally and on CI Ubuntu):

- `npm run compile`.
- `npm test`: existing unit suite plus new platform-helper tests; coordinator/state/settings/pipeline tests must stay untouched and passing.
- `npm run package`: Chrome build + exact Chrome manifest guard + Chrome zip unchanged.
- `npm run package:firefox`: Firefox build + Firefox manifest guard + `release/prygif-<version>-firefox.zip`; assert version matches `package.json`, docs/licenses present, no E2E artifacts, no `127.0.0.1`, no `offscreen` permission, and expected MV2 keys/files.
- `.github/workflows/ci.yml` runs compile, tests, and both packages on `ubuntu-latest` (covers Linux build/package path without a VM).
- Existing Playwright E2E against Brave remains 12/12 (run locally since it needs installed Brave); finish with Chrome production build + manifest guard.

Manual real-Firefox smoke (Windows install of Firefox 128+; repeat on Linux VM when available):

- Load `.output/firefox-mv2` temporarily via `about:debugging` (or install the signed XPI once available); open a logged-in X post; popup reads extraction; grab a video and an X "GIF" post; true GIF lands in Downloads with the `prygif-...gif` name; Show in folder works.
- Multi-media picker, long-video warning, presets/settings snapshots, close popup mid-job and reopen, Cancel mid-conversion and mid-optimization (workers stop, nothing saved, new grab works), error copy, Dismiss, badge busy/done/error/idle, light/dark appearance and all palettes/settings, restore defaults.
- Confirm hidden-iframe conversion in the persistent background page (no console errors; worker termination on cancel), and no double-offscreen or stale iframe after completion/failure.
- AMO unlisted validation/signing (once the owner signs) installs on normal Firefox (Windows and Linux) and keeps settings across an XPI update.
- Record smoke status honestly in `docs/agent.md`; if the Linux VM isn't ready, Linux is covered by Ubuntu CI build/package checks, and the Linux manual smoke remains pending.

## Open items / calls made in this design

- **Add-on ID:** `prygif@ltwt226.github.io` (fixed from first AMO upload onward).
- **Minimum Firefox:** 128.0 (needed for `world: "MAIN"` content scripts in MV2); implied macOS support is not claimed or tested in this pass.
- **Package names:** Firefox submission `release/prygif-<version>-firefox.zip`; signed artifact `prygif-<version>-firefox.xpi`; Brave zip unchanged.
- **Version:** bump to `0.6.0`; both browser builds share it.
- **Signing:** manual AMO unlisted flow; no credentials or automated signing in the repo/CI for now.
- **Firefox conversion host detail:** persistent MV2 background page + hidden `offscreen.html` iframe (validates messaging and blob-download assumptions early in real Firefox; Worker fallback only if iframe messaging fails).
- **Manual vs automated Firefox browser tests:** manual smoke checklist now; no Playwright/WebDriver Firefox E2E harness in this change.
