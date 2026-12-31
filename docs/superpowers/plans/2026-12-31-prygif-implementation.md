# PryGif v1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the PryGif Brave extension: one toolbar-popup action on a focused X post saves a locally converted, light-lossy-optimized GIF to Downloads.

**Architecture:** WXT + TypeScript + React MV3 extension. A `document_start` MAIN-world hook captures X GraphQL media by status ID; an isolated relay answers popup queries; the React popup selects media/preset; the background worker coordinates queue-ready job records, downloads, badge, reconcile, and a per-job offscreen document running FFmpeg.wasm (two-pass palette) then gifsicle WASM (`-O2 --lossy=30`).

**Tech Stack:** WXT 0.21.5, TypeScript, React 19, Vitest + Testing Library + jsdom + WXT fakeBrowser, Playwright (installed Brave), `@ffmpeg/ffmpeg` + `@ffmpeg/core` 0.13.0, `gifsicle-wasm-browser` 1.5.19.

**Spec:** `docs/superpowers/specs/2026-12-31-prygif-design.md`

## Global Constraints

- Target: Brave desktop (Windows), Manifest V3 Chromium extension. Node >= 22 (WXT 0.21). On this Windows machine, if PowerShell blocks `npm.ps1`, run `npm.cmd`.
- Permissions exactly: `storage`, `downloads`, `offscreen`. Host permissions exactly: `https://x.com/*`, `https://www.x.com/*`, `https://twitter.com/*`, `https://www.twitter.com/*`, `https://video.twimg.com/*`, `https://pbs.twimg.com/*`. No `tabs`, `webRequest`, `cookies`, `scripting`, `notifications`, clipboard, history, or `<all_urls>`.
- CSP `extension_pages`: `script-src 'self' 'wasm-unsafe-eval'; object-src 'self'; worker-src 'self';`. No remote scripts, WASM, or workers; all engine assets bundled locally and workers loaded from extension URLs, never Blob URLs.
- Accepted post URLs: host `x.com` or `twitter.com` (case-insensitive, optional leading `www.`); path `/<first>/status/<digits>` or `/i/web/status/<digits>` with optional single trailing slash or `/video/<n>` or `/photo/<n>` suffix. Query/hash ignored. Everything else is unsupported.
- Presets, scale down only and never upscale: `match-source` (label `Match source`, short side <= 1080 px, source fps, default), `balanced` (`Balanced`, short side <= 720 px, fps <= 15), `compact` (`Compact`, short side <= 480 px, fps <= 15). No custom fields, no estimates, no size target; the ~8 MB cap stays deferred.
- Conversion: two-pass FFmpeg palette only (`palettegen=stats_mode=diff`, then `paletteuse=dither=sierra2_4a`), infinite loop (`-loop 0`), no audio. One gifsicle pass `-O2 --lossy=30`; never `-O3`, never re-optimize. GIF bytes pass to gifsicle as an `ArrayBuffer`.
- Popup/feedback copy: exact labels/states in spec §5.2–5.4. Only `.gif` saved, filename `prygif-YYYY-MM-DD_HH-MM-SS.gif` in local 24-hour time, Downloads folder, `saveAs: false`, `conflictAction: "uniquify"`. No system notifications.
- Job rules: one active (non-terminal) job at a time; job states `queued | fetching | converting | optimizing | saving | done | error | cancelled`; keep newest-first records, at most 10 terminal jobs plus non-terminals; cancel allowed for `queued/fetching/converting/optimizing`, refused for `saving`; long-clip warning above 60,000 ms (strictly greater), never truncate; extraction wait 5,000 ms; terminal records dismissable.
- Worker restart rule: reattach to a live offscreen job; resume `saving` with a persisted `downloadId` without calling downloads again; `saving` without a `downloadId` fails as interrupted; orphan non-terminal records fail as interrupted.
- E2E build mode (`PRYGIF_E2E=1`) may add `http://127.0.0.1/*` host access, a localhost source exception, and copy a test bridge page into the build; production manifests/checks must exclude all three.
- Do not add scope from spec non-goals without a new decision. Commit after every task.

## Review Focus

- **Hostile or malformed X payloads/URLs** (wrong hosts, credentials in URLs, HLS-only, photos, cyclic/huge JSON): the hook must never crash the page or cache/fetch anything outside HTTPS `video.twimg.com`. Pinned in Tasks 2 and 3 tests.
- **Unusable/extreme source metadata** (zero dimensions, unknown fps, odd aspect ratios, probe failures): conversion must fail cleanly or scale without upscaling/div-by-zero. Pinned in Tasks 2, 5, and 9 tests.
- **Slow-loading posts and rapid reopen/poll during saving**: never report a false "no media" for a not-yet-seen status, and never start a duplicate save. Pinned in Tasks 4, 6, and 8 tests.
- **Cancel racing with completion**: a result/progress/error arriving after cancel must never download a file or change `cancelled`; cancel during `saving` must be refused. Pinned in Tasks 8 and 10 tests.
- **Corrupt/stale stored state**: missing, invalid, or old-shaped storage must fall back safely rather than brick popup/background. Pinned in Task 6 tests.

---

### Task 1: Repository, WXT scaffold, test tooling, manifest guard

**Files:**
- Create: `.gitignore`, `package.json`, `package-lock.json`, `tsconfig.json`, `wxt.config.ts`, `vitest.config.ts`, `env.d.ts`, `tests/unit/setup.ts`, `entrypoints/background.ts`, `entrypoints/popup/index.html`, `entrypoints/popup/main.tsx`, `entrypoints/popup/App.tsx`, `entrypoints/popup/style.css`, `scripts/verify-manifest.mjs`
- Test: `scripts/verify-manifest.mjs` (build check run via `npm run verify:manifest`)

**Interfaces:**
- Produces: scripts `dev`, `build`, `build:e2e` (added fully in Task 9), `compile`, `test`, `test:e2e`, `verify:manifest`; `X_URL_MATCHES` is not yet defined.
- Produces build output `.output/chrome-mv3/manifest.json`; placeholder popup/background only.

- [ ] **Step 1: Initialize git and commit the existing planning docs**

```powershell
git init -b main
git add README.md AGENTS.md docs
git commit -m "docs: baseline PryGif planning documents"
```

- [ ] **Step 2: Install dependencies and create `.gitignore`**

Run:
```powershell
npm install react@^19.3.1 react-dom@^19.3.1
npm install -D wxt@0.21.5 @wxt-dev/module-react@^1.2.2 typescript@^5.9.3 @types/react @types/react-dom @types/chrome @types/node vitest jsdom @testing-library/react @testing-library/jest-dom @playwright/test
```
`.gitignore`: `node_modules/`, `.output/`, `.wxt/`, `coverage/`, `test-results/`, `playwright-report/`, `tests/fixtures/.cache/`, `public/ffmpeg/`, `public/gifsicle-worker.js`, `*.tsbuildinfo`.

- [ ] **Step 3: Write the manifest guard and watch it fail before the build exists**

`scripts/verify-manifest.mjs` reads `.output/chrome-mv3/manifest.json` and exits non-zero unless:
- `manifest_version === 3`, `name === "PryGif"`, `action.default_popup === "popup.html"`, `background.service_worker` is set;
- permissions as a set equal `["storage","downloads","offscreen"]`;
- host permissions as a set equal the six production origins (`https://x.com/*`, `https://www.x.com/*`, `https://twitter.com/*`, `https://www.twitter.com/*`, `https://video.twimg.com/*`, `https://pbs.twimg.com/*`) and do not include `127.0.0.1`;
- `content_security_policy.extension_pages === "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'; worker-src 'self';"`;
- `.output/chrome-mv3/bridge.html` does not exist.
Add `"verify:manifest": "node scripts/verify-manifest.mjs"` to `package.json`. Run `npm run verify:manifest`; expect failure because the manifest does not exist.

- [ ] **Step 4: Scaffold WXT, TypeScript, Vitest, and placeholder entrypoints**

`package.json`: `"type": "module"`, `"engines": { "node": ">=22" }`, scripts `"dev": "wxt"`, `"build": "wxt build"`, `"compile": "tsc --noEmit"`, `"test": "vitest run"`, `"test:e2e": "npm run build && playwright test"`, `"postinstall": "wxt prepare"`.
`tsconfig.json`: extends `./.wxt/tsconfig.json`, `allowImportingTsExtensions`, `jsx: "react-jsx"`.
`wxt.config.ts`: `defineConfig({ modules: ['@wxt-dev/module-react'], manifest: { name: 'PryGif', description: 'Save an X post video or GIF as a ready-to-share GIF.', version: '0.1.0', permissions: ['storage','downloads','offscreen'], host_permissions: [six origins], content_security_policy: { extension_pages: "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'; worker-src 'self';" }, action: { default_title: 'PryGif' } } })`.
`vitest.config.ts`: `defineConfig({ plugins: [WxtVitest()], define: { __PRYGIF_E2E__: 'false' }, test: { environment: 'jsdom', include: ['tests/unit/**/*.test.{ts,tsx}'], setupFiles: ['tests/unit/setup.ts'], restoreMocks: true, mockReset: true } })` using `WxtVitest` from `wxt/testing/vitest-plugin`.
`env.d.ts`: `/// <reference types="wxt" />` and `declare const __PRYGIF_E2E__: boolean;`.
`tests/unit/setup.ts`: `import '@testing-library/jest-dom/vitest';`.
`entrypoints/background.ts`: `export default defineBackground(() => { console.log('PryGif background ready'); });`.
`entrypoints/popup/index.html` loads `./main.tsx`; `main.tsx` mounts `<App />` from `App.tsx` (placeholder `<h1>PryGif</h1>`); `style.css` sets body width 380px, system font, `button { font: inherit }`.

- [ ] **Step 5: Verify build and manifest, then commit**

Run: `npm run compile`, `npm run build`, `npm run verify:manifest`. Expected: compile succeeds, WXT reports built `chrome-mv3`, manifest check prints `manifest OK`.
Commit: `git add -A && git commit -m "chore: scaffold WXT extension and manifest guard"`.

---

### Task 2: Core types, URL rules, presets, filename formatting

**Files:**
- Create: `lib/types.ts`, `lib/site.ts`, `lib/presets.ts`, `lib/filename.ts`
- Test: `tests/unit/site.test.ts`, `tests/unit/presets.test.ts`, `tests/unit/filename.test.ts`

**Interfaces:**
- Produces (from `lib/types.ts`): `PRESET_IDS`, `PresetId`, `PresetDef`, `MediaVariant`, `MediaItem`, `JobState`, `JobError`, `JobResult`, `JobRecord`, `PersistedState`, `OutputPlan`, `SourceProbe` exactly as specified in design §6.6 plus `OutputPlan { width; height; fps; scaleFilter?; fpsFilter? }` and `SourceProbe { width; height; durationSec; fps }`.
- Produces (`lib/site.ts`): `X_URL_MATCHES: readonly string[]` (the four X origins), `PostRef { statusId: string; handle: string }`, `parsePostUrl(raw: string | undefined): PostRef | null`, `isAllowedSourceUrlWithMode(raw: string, allowLocalE2E: boolean): boolean`, `isAllowedSourceUrl(raw: string): boolean`, `isAllowedThumbnailUrl(raw: string): boolean`.
- Produces (`lib/presets.ts`): `PRESETS: Record<PresetId, PresetDef>`, `PRESET_LIST: readonly PresetDef[]`, `DEFAULT_PRESET = 'match-source'`, `isPresetId(value: unknown): value is PresetId`, `computeOutputPlan(source: SourceProbe, preset: PresetId): OutputPlan`.
- Produces (`lib/filename.ts`): `formatGifFilename(date: Date): string`.

- [ ] **Step 1: Write failing unit tests**

`tests/unit/site.test.ts`:
```ts
expect(parsePostUrl('https://x.com/liyohehe/status/2137645386617749792')).toEqual({ statusId: '2137645386617749792', handle: 'liyohehe' });
expect(parsePostUrl('https://www.twitter.com/a/status/42/?s=20')).toEqual({ statusId: '42', handle: 'a' });
expect(parsePostUrl('https://x.com/i/web/status/99')).toEqual({ statusId: '99', handle: 'i/web' });
expect(parsePostUrl('https://x.com/a/status/42/video/1')).toEqual({ statusId: '42', handle: 'a' });
expect(parsePostUrl('https://x.com/a/status/42/photo/2')).toEqual({ statusId: '42', handle: 'a' });
for (const bad of ['https://x.com/home', 'https://x.com/a/status/42/analytics', 'https://mobile.twitter.com/a/status/42', 'https://example.com/a/status/42', 'https://x.com/a/status/abc', undefined])
  expect(parsePostUrl(bad)).toBeNull();
expect(X_URL_MATCHES).toEqual(['https://x.com/*', 'https://www.x.com/*', 'https://twitter.com/*', 'https://www.twitter.com/*']);

const ok = 'https://video.twimg.com/amplify_video/1/vid/avc1/1280x720/x.mp4?tag=29';
expect(isAllowedSourceUrlWithMode(ok, false)).toBe(true);
expect(isAllowedSourceUrlWithMode('http://video.twimg.com/a.mp4', false)).toBe(false);
for (const bad of ['https://video.twimg.com.evil.example/a.mp4', 'https://video.twimg.com@evil.example/a.mp4', 'https://user:pw@video.twimg.com/a.mp4', 'https://evil.example/a.mp4', 'https://video.twimg.com/a.m3u8'])
  expect(isAllowedSourceUrlWithMode(bad, false)).toBe(false);
expect(isAllowedSourceUrlWithMode('http://127.0.0.1:4321/sample.mp4', true)).toBe(true);
expect(isAllowedSourceUrlWithMode('http://127.0.0.1:4321/sample.mp4', false)).toBe(false);
expect(isAllowedThumbnailUrl('https://pbs.twimg.com/tweet_video_thumb/x.jpg')).toBe(true);
expect(isAllowedThumbnailUrl('https://pbs.twimg.com.evil.example/x.jpg')).toBe(false);
```
`tests/unit/presets.test.ts`:
```ts
expect(DEFAULT_PRESET).toBe('match-source');
expect(PRESET_LIST.map(p => [p.id, p.maxShortSide, p.maxFps])).toEqual([
  ['match-source', 1080, null], ['balanced', 720, 15], ['compact', 480, 15],
]);
expect(computeOutputPlan({ width: 1920, height: 1080, durationSec: 5, fps: 30 }, 'match-source'))
  .toEqual({ width: 1920, height: 1080, fps: 30 });
expect(computeOutputPlan({ width: 3840, height: 2160, durationSec: 5, fps: 30 }, 'match-source'))
  .toEqual({ width: 1920, height: 1080, fps: 30, scaleFilter: 'scale=1920:1080:flags=lanczos' });
expect(computeOutputPlan({ width: 3840, height: 2160, durationSec: 5, fps: 30 }, 'balanced'))
  .toEqual({ width: 1280, height: 720, fps: 15, scaleFilter: 'scale=1280:720:flags=lanczos', fpsFilter: 'fps=15' });
expect(computeOutputPlan({ width: 1080, height: 1920, durationSec: 5, fps: 12 }, 'balanced'))
  .toEqual({ width: 720, height: 1280, fps: 12, scaleFilter: 'scale=720:1280:flags=lanczos' }); // source fps <= 15: no fpsFilter
expect(computeOutputPlan({ width: 1080, height: 1920, durationSec: 5, fps: 30 }, 'compact'))
  .toEqual({ width: 480, height: 853, fps: 15, scaleFilter: 'scale=480:853:flags=lanczos', fpsFilter: 'fps=15' }); // Math.round, never upscale
expect(computeOutputPlan({ width: 640, height: 360, durationSec: 5, fps: 30 }, 'compact'))
  .toEqual({ width: 640, height: 360, fps: 15, fpsFilter: 'fps=15' });
for (const bad of [{ width: 0, height: 360, durationSec: 5, fps: 30 }, { width: 640, height: 360, durationSec: 5, fps: 0 }, { width: -1, height: 360, durationSec: 5, fps: 30 }])
  expect(() => computeOutputPlan(bad, 'match-source')).toThrow();
```
`tests/unit/filename.test.ts`:
```ts
expect(formatGifFilename(new Date(2026, 11, 31, 14, 5, 32))).toBe('prygif-2026-12-31_14-05-32.gif');
expect(formatGifFilename(new Date(2027, 0, 2, 3, 4, 5))).toBe('prygif-2027-01-02_03-04-05.gif');
```
Run `npx vitest run tests/unit/site.test.ts tests/unit/presets.test.ts tests/unit/filename.test.ts`; expect module-not-found failures.

- [ ] **Step 2: Implement the four modules**

`lib/presets.ts`: `computeOutputPlan` validates finite `width/height/fps > 0`; `scale = maxShortSide / Math.min(width, height)` only when short side > cap; target dims `Math.max(2, Math.round(dim * scale))`; `scaleFilter = "scale=W:H:flags=lanczos"`; `fpsFilter = maxFps !== null && source.fps > maxFps ? "fps=" + maxFps : undefined`; effective fps = capped or source. `lib/site.ts` uses `isAllowedSourceUrl` with `typeof __PRYGIF_E2E__ !== 'undefined' && __PRYGIF_E2E__`; production source URL requires HTTPS, no username/password, hostname `video.twimg.com` or `*.video.twimg.com`, pathname ending `.mp4`; E2E mode additionally allows `http://127.0.0.1:<port>/…mp4`. Thumbnail requires HTTPS, no credentials, hostname `pbs.twimg.com`.

- [ ] **Step 3: Run tests and compile; commit**

Run `npx vitest run tests/unit/site.test.ts tests/unit/presets.test.ts tests/unit/filename.test.ts` and `npm run compile`; expect pass.
Commit: `git add lib tests && git commit -m "feat: add URL, preset, filename, and core types"`.

---

### Task 3: Extraction cache and tweet-media normalization

**Files:**
- Create: `lib/extraction/cache.ts`
- Test: `tests/unit/extraction-cache.test.ts`

**Interfaces:**
- Produces: `ExtractionCache` with `ingest(payload: unknown, source?: string): string[]` (returns newly seen status IDs), `lookup(statusId: string): { seen: boolean; media: MediaItem[] }`, `keys(): string[]`, readonly `mediaCount: number`, `seenCount: number`; `createExtractionCache(options?: { maxMedia?: number; maxSeen?: number }): ExtractionCache` (defaults 250/500).

- [ ] **Step 1: Write failing tests**

```ts
const mediaTweet = (id: string, variants: any[]) => ({
  rest_id: id,
  legacy: { full_text: 'hello' },
  extended_entities: { media: [{ type: 'video', id_str: 'm-' + id, video_info: { duration_millis: 5200, variants }, original_info: { width: 1920, height: 1080 } }] },
});
// legacy variants: only https video.twimg.com mp4; sorted bitrate desc then pixel area; hostile URLs dropped
const cache = createExtractionCache();
expect(cache.ingest({
  a: mediaTweet('100', [
    { content_type: 'application/x-mpegURL', url: 'https://video.twimg.com/pl/x.m3u8' },
    { content_type: 'video/mp4', bitrate: 832000, url: 'https://video.twimg.com/v/640x360/low.mp4?tag=12' },
    { content_type: 'video/mp4', bitrate: 2176000, url: 'https://video.twimg.com/v/1280x720/high.mp4?tag=12' },
    { content_type: 'video/mp4', bitrate: 9999999, url: 'https://video.twimg.com.evil.example/x.mp4' },
    { content_type: 'video/mp4', bitrate: 9999999, url: 'https://video.twimg.com@evil.example/x.mp4' },
    { content_type: 'video/mp4', bitrate: 500000, url: 'http://video.twimg.com/insecure.mp4' },
  ]),
})).toEqual(['100']);
const hit = cache.lookup('100');
expect(hit.seen).toBe(true);
expect(hit.media).toHaveLength(1);
expect(hit.media[0]).toMatchObject({ kind: 'video', durationMs: 5200, width: 1920, height: 1080 });
expect(hit.media[0].variants.map(v => [v.bitrate, v.width, v.height])).toEqual([[2176000, 1280, 720], [832000, 640, 360]]);
expect(hit.media[0].variants.every(v => v.contentType === 'video/mp4')).toBe(true);
```
More tests in the same file:
- New shape base64 id: `{ id: btoa('Tweet:200'), details: { full_text: 'x' }, media_entities2: [{ type: 'animated_gif', id_str: 'g1', video_info: { variants: [{ content_type: 'video/mp4', bitrate: 0, url: 'https://video.twimg.com/tweet_video/a.mp4' }] } }] }` → lookup `200` seen, one `animated_gif` item with bitrate `0`; bitrate-0 item sorted after positive bitrate if both exist.
- Isolation: one payload with focal `rest_id: '300'`, quoted `quoted_tweet_results.result` (`rest_id: '301'`, gif variant `https://video.twimg.com/quoted.mp4`), reply `rest_id: '302'`; lookup 300 returns only focal media, lookup 301 returns only quoted, 302 is seen (possibly no media); never merged.
- Seen/no-media: photos-only tweet `{ rest_id:'400', legacy:{ full_text:'pic', extended_entities:{ media:[{ type:'photo' }] } } }` → lookup 400 `{ seen: true, media: [] }`; text-only `{ rest_id:'401', legacy:{ full_text:'txt' } }` → seen true; user-like object `{ rest_id:'500', legacy:{ screen_name:'someone' } }` → not seen.
- Duplicate merge: ingest `rest_id:'600'` first with one 640x360 variant, then with that plus 1280x720 variant → one media item with both, sorted; `ingest` second time returns `[]` (not newly seen).
- Multiple media preserved in order in one focal tweet.
- Bounds: ingest 251 unique media tweets → `mediaCount === 250`, `lookup(firstId).seen` may be false/evicted, newest present; defaults.
- Safety: cyclic object (`payload.self = payload`) does not hang; oversized traversal (> 80,000 nodes) returns without throwing; invalid/malformed objects ignored; `seen` tracking bounded by `maxSeen`.

Run `npx vitest run tests/unit/extraction-cache.test.ts`; expect failure (module missing).

- [ ] **Step 2: Implement `lib/extraction/cache.ts`**

Recursive stack traversal with visited `WeakSet` and node budget 80,000 per ingest. Tweet-like test: resolved tweet ID AND (`legacy.full_text` string OR `details.full_text` string OR media arrays on `media_entities2`/`legacy.extended_entities`/`extended_entities`/`legacy.entities`). ID resolution checks `rest_id`, `id_str`, `legacy.id_str`, `legacy.id`, `id` digits, and base64 `Tweet:<digits>` via `atob`. Media reads `media_entities2` first, then `legacy.extended_entities.media`, `extended_entities.media`, `legacy.entities.media`; keeps only `type === 'video'` or `animated_gif` with >= 1 valid MP4 variant; keeps thumbnail only if `isAllowedThumbnailUrl(media_url_https)`. Variant sort: bitrate desc, then (width*height from URL path `/(\d+)x(\d+)/` or 0) desc, then original order. Mark every tweet-like status seen; evict oldest seen entries beyond `maxSeen` (FIFO); evict oldest media entries beyond `maxMedia`; return newly seen IDs from `ingest`. Let ingest errors be swallowed per payload (never throw into the page).

- [ ] **Step 3: Run tests and compile; commit**

Run `npx vitest run tests/unit/extraction-cache.test.ts` and `npm run compile`; expect pass.
Commit: `git add lib/extraction tests/unit/extraction-cache.test.ts && git commit -m "feat: add X tweet media extraction cache"`.

---

### Task 4: Page hook, isolated relay, content scripts, extraction e2e

**Files:**
- Create: `lib/extraction/protocol.ts`, `lib/extraction/relay.ts`, `lib/extraction/page-hook.ts`, `entrypoints/prygif-hook.content.ts`, `entrypoints/prygif-relay.content.ts`, `playwright.config.ts`, `tests/e2e/helpers.ts`, `tests/e2e/extraction.spec.ts`
- Modify: `scripts/verify-manifest.mjs`, `package.json` (e2e script already present)
- Test: `tests/unit/extraction-relay.test.ts`, `tests/e2e/extraction.spec.ts`

**Interfaces:**
- Produces (`protocol.ts`): `EXTRACT_WAIT_MS = 5000`, `HOOK_PING_TIMEOUT_MS = 500`, `HOOK_CHANNEL = 'prygif-page-hook'`;
  `ExtractResponse = { ok: true; statusId: string; status: 'found' | 'no-media' | 'not-found' | 'hook-missing'; media: MediaItem[]; diagnostics?: { captureCount: number; cacheKeys: string[] } } | { ok: false; error: string }`.
  Internal window messages use `{ channel: HOOK_CHANNEL, kind: 'ping' | 'query' | 'cancel' | 'pong' | 'result', requestId, statusId?, seen?, media? }`.
- Produces (`relay.ts`): `WindowBus { postMessage(data: unknown, targetOrigin: string): void; addEventListener(type: 'message', cb: (event: MessageEvent) => void): void; removeEventListener(type: 'message', cb: (event: MessageEvent) => void): void }`; `createExtractionRelay(win: WindowBus, options?: { waitMs?: number; pingMs?: number }): { query(statusId: string): Promise<ExtractResponse> }`.
- Produces (`page-hook.ts`): `installPageHook(win: Window = window): void` (idempotent).
- Runtime message handled by relay content script: `{ type: 'PRYGIF_EXTRACT', statusId: string }` → `ExtractResponse`.

- [ ] **Step 1: Write failing relay unit tests**

`tests/unit/extraction-relay.test.ts` with a fake message bus and Vitest fake timers:
```ts
// no hook answers ping: after 500ms -> hook-missing immediately (not waiting 5000ms)
await expect(relay.query('1')).resolves.toMatchObject({ ok: true, status: 'hook-missing' });
// hook answers pong, query returns seen media immediately
// hook answers pong, query for unseen status registers; a late "result" posted at t=1200ms resolves found before 5000ms
// hook answers pong, never sends result: resolves { status: 'not-found' } at 5000ms and posts a cancel message for the requestId
// hook result with seen:true, media:[] resolves { status: 'no-media', media: [] }
// malformed/foreign postMessage data (wrong channel/requestId, null, event.source not win) is ignored
```
Run `npx vitest run tests/unit/extraction-relay.test.ts`; expect failure.

- [ ] **Step 2: Implement relay, protocol, and page hook; run unit tests**

Relay: send ping with unique requestId, wait up to `pingMs` (500) for matching pong; if none return `hook-missing`. Then send query; resolve on matching result (`seen ? (media.length ? 'found' : 'no-media') : 'not-found'`), or timeout `waitMs` (5000) → `not-found` and post cancel. Only handle messages whose data has `channel === HOOK_CHANNEL` and matching requestId; clean up listeners/timers on every path.
Page hook: idempotent guard via a `Symbol.for('prygif.pageHook.installed')` flag on `win`; create `createExtractionCache()`; wrap `win.fetch` (observe only URLs matching `/\/graphql\/|\/i\/api\/|\/2\/timeline/`, clone OK JSON responses, ingest async, never alter returned promise/response/errors) and XHR `open`/`send` (load listener, JSON responseText/response, same URL filter); scan `script[type="application/json"]` (length < 3,000,000) on DOMContentLoaded and `__INITIAL_STATE__` / `__NEXT_DATA__`; answer pings with pong immediately; on query reply with result if seen, else store pending request keyed by statusId; whenever `cache.ingest` returns newly seen IDs, post results to pending queries for those IDs; include diagnostics `{ captureCount, cacheKeys: cache.keys() }` (captureCount = number of payloads ingested). All hook errors are swallowed. Handle `cancel` by dropping pending request(s).
`lib/extraction/relay.ts` exposes pure `WindowBus` relay. `entrypoints/prygif-hook.content.ts`: `defineContentScript({ matches: [...X_URL_MATCHES], runAt: 'document_start', world: 'MAIN', main() { installPageHook(window); } })`. `entrypoints/prygif-relay.content.ts`: `defineContentScript({ matches: [...X_URL_MATCHES], runAt: 'document_start', world: 'ISOLATED', main() { const relay = createExtractionRelay(window as unknown as WindowBus); browser.runtime.onMessage.addListener((msg, _sender, sendResponse) => { if (msg?.type !== 'PRYGIF_EXTRACT') return; relay.query(String(msg.statusId)).then(sendResponse); return true; }); } })`.

- [ ] **Step 3: Extend manifest guard for content scripts**

Update `scripts/verify-manifest.mjs`: production manifest has exactly two content scripts; their matches arrays (as sets) each equal the four X origins; both have `run_at: "document_start"`; the entry whose `js[0]` includes `prygif-hook` has `world: "MAIN"`, the one whose `js[0]` includes `prygif-relay` has no `MAIN` world (absent or `ISOLATED`); both default `all_frames` absent/false. Run `npm run build && npm run verify:manifest`; expect `manifest OK`.

- [ ] **Step 4: Set up Playwright and write extraction e2e**

`playwright.config.ts`: `testDir: 'tests/e2e'`, `timeout: 180000`, `workers: 1`, `reporter: 'list'`, `use: { trace: 'off' }`.
`tests/e2e/helpers.ts`: `BRAVE_PATH = process.env.BRAVE_PATH ?? 'C:/Program Files/BraveSoftware/Brave-Browser/Application/brave.exe'`; export `launchWithExtension(userDataDir: string)` using `chromium.launchPersistentContext(userDataDir, { executablePath: BRAVE_PATH, headless: true, args: ['--disable-extensions-except=' + dist, '--load-extension=' + dist, '--no-first-run', '--no-default-browser-check'] })`, wait for `serviceworker` (20s) and return `{ context, extensionId, serviceWorker }`; if Brave is missing, `test.skip(true, ...)`.
`tests/e2e/extraction.spec.ts`: fake X page via `context.route('https://x.com/**')` (HTML for document requests, JSON for `/graphql/`), payload includes focal video + quoted gif + reply + photo-only tweet. Open `https://x.com/fake/status/300`, page-evaluate `fetch('https://x.com/i/api/graphql/test/TweetDetail')` to feed the hook, then from `serviceWorker.evaluate` helper call `chrome.tabs.sendMessage(xTabId, { type: 'PRYGIF_EXTRACT', statusId })`; assert `found`, focal-only media, highest bitrate first; query quoted id → its own media; query a seen photo-only id → `no-media`; second test delays the page's fake GraphQL fetch by 400 ms and queries immediately → relay resolves `found` via late arrival (not `not-found`).

- [ ] **Step 5: Run tests and commit**

Run `npx vitest run tests/unit/extraction-relay.test.ts`, `npx playwright test tests/e2e/extraction.spec.ts` (after `npm run build`); expect pass. Commit: `git add -A && git commit -m "feat: capture focal-post media with page hook and relay"`.

---

### Task 5: FFmpeg command builder and probe-log parser

**Files:**
- Create: `lib/pipeline/commands.ts`, `lib/pipeline/probe.ts`
- Test: `tests/unit/pipeline-commands.test.ts`, `tests/unit/probe.test.ts`

**Interfaces:**
- Produces: `buildFfmpegPasses(opts: { input: string; palette: string; rawGif: string; plan: OutputPlan }): { paletteArgs: string[]; gifArgs: string[] }`.
- Produces: `buildGifsicleCommand(input: string, output: string): string[]`.
- Produces: `parseFfmpegProbe(logLines: string[]): SourceProbe | null`.

- [ ] **Step 1: Write failing tests**

`tests/unit/pipeline-commands.test.ts`:
```ts
const names = { input: 'input.mp4', palette: 'palette.png', rawGif: 'out-raw.gif' };
const none = buildFfmpegPasses({ ...names, plan: { width: 640, height: 360, fps: 30 } });
expect(none.paletteArgs).toEqual(['-y','-i','input.mp4','-vf','palettegen=stats_mode=diff','-frames:v','1','-update','1','palette.png']);
expect(none.gifArgs).toEqual(['-y','-i','input.mp4','-i','palette.png','-lavfi','[0:v]null[x];[x][1:v]paletteuse=dither=sierra2_4a','-loop','0','-an','out-raw.gif']);
const capped = buildFfmpegPasses({ ...names, plan: { width: 720, height: 1280, fps: 15, scaleFilter: 'scale=720:1280:flags=lanczos', fpsFilter: 'fps=15' } });
expect(capped.paletteArgs[4]).toBe('fps=15,scale=720:1280:flags=lanczos,palettegen=stats_mode=diff');
expect(capped.gifArgs[5]).toBe('[0:v]fps=15,scale=720:1280:flags=lanczos[x];[x][1:v]paletteuse=dither=sierra2_4a');
expect(buildGifsicleCommand('in.gif', '/out/out.gif')).toEqual(['-O2 --lossy=30 in.gif -o /out/out.gif']);
expect(buildGifsicleCommand('in.gif', '/out/out.gif')[0]).not.toMatch(/-O3|lossy=(?!30)/);
```
`tests/unit/probe.test.ts`:
```ts
expect(parseFfmpegProbe(['  Duration: 00:00:03.55, start: 0.000000, bitrate: 125 kb/s', '  Stream #0:0[0x1](und): Video: h264 (Main) (avc1), yuv420p(progressive), 480x382, 121 kb/s, 14.93 fps, 20 tbr, 100 tbn (default)']))
  .toEqual({ width: 480, height: 382, durationSec: 3.55, fps: 14.93 });
expect(parseFfmpegProbe(['Duration: 00:00:10.00, start: 0.000000, bitrate: 8000 kb/s', 'Stream #0:0(und): Video: h264 (High), yuv420p, 1920x1080 [SAR 1:1 DAR 16:9], 29.97 fps, 29.97 tbr, 90k tbn']))
  .toEqual({ width: 1920, height: 1080, durationSec: 10, fps: 29.97 });
for (const bad of [[], ['Duration: N/A'], ['Duration: 00:00:05.00'], ['Stream #0:0: Video: h264, 640x360, 30 fps'], ['Duration: 00:00:05.00', 'Stream #0:0: Audio: aac']])
  expect(parseFfmpegProbe(bad)).toBeNull();
```
Run both; expect failures.

- [ ] **Step 2: Implement both modules**

`commands.ts`: palette filter joins `[plan.fpsFilter, plan.scaleFilter, 'palettegen=stats_mode=diff'].filter(Boolean).join(',')`; gif filter joins `[plan.fpsFilter, plan.scaleFilter].filter(Boolean).join(',') || 'null'` into `[0:v]${filters}[x];[x][1:v]paletteuse=dither=sierra2_4a`. `probe.ts`: parse duration from `Duration: HH:MM:SS.ss`, find first line containing `Video:` (and not `Audio:` only), parse first `(\d{2,5})x(\d{2,5})`, parse `(\d+(?:\.\d+)?)\s+fps`; return `null` if any missing or duration is `N/A`.

- [ ] **Step 3: Run tests and compile; commit**

Run tests + compile; commit `git add lib/pipeline tests/unit/pipeline-commands.test.ts tests/unit/probe.test.ts && git commit -m "feat: add two-pass FFmpeg commands and probe parser"`.

---

### Task 6: Persisted state and job helpers

**Files:**
- Create: `lib/jobs/state.ts`
- Test: `tests/unit/job-state.test.ts`

**Interfaces:**
- Produces: `STATE_STORAGE_KEY = 'prygif.state.v1'`, `MAX_TERMINAL_JOBS = 10`, `createDefaultState(): PersistedState`, `normalizeState(raw: unknown): PersistedState`, `pruneJobs(jobs: JobRecord[]): JobRecord[]`, `loadState(): Promise<PersistedState>`, `saveState(state: PersistedState): Promise<void>`, `createJobRecord(input: { id; statusId; preset; media; filename; now }): JobRecord`, `isTerminalState(state: JobState): boolean`, `isNonTerminal(state: JobState): boolean`, `canCancel(job: JobRecord): boolean`, `getActiveJob(jobs: JobRecord[]): JobRecord | null`, `getDisplayJob(jobs: JobRecord[]): JobRecord | null` (active if any else `jobs[0]` else null), `pickNextQueuedJob(jobs: JobRecord[]): JobRecord | null` (oldest queued in newest-first array, i.e. last queued entry).

- [ ] **Step 1: Write failing tests** (`fakeBrowser.reset()` in `beforeEach`)

```ts
expect(createDefaultState()).toEqual({ version: 1, lastPreset: 'match-source', jobs: [] });
expect(normalizeState(null)).toEqual(createDefaultState());
expect(normalizeState({ version: 99, lastPreset: 'compact', jobs: [] })).toEqual(createDefaultState());
expect(normalizeState({ version: 1, lastPreset: 'turbo', jobs: [] }).lastPreset).toBe('match-source');
expect(normalizeState({ version: 1, lastPreset: 'compact', jobs: [{ garbage: true }] })).toEqual({ version: 1, lastPreset: 'compact', jobs: [] });
// loadState: fakeBrowser.storage.local.set({ [STATE_STORAGE_KEY]: { version: 1, lastPreset: 'balanced', jobs: [] } }) -> balanced
// saveState then loadState round-trips
// pruneJobs: 12 terminal newest-first + 1 optimizing in the middle -> 11 entries, all non-terminal kept, newest 10 terminal kept in order
expect(isTerminalState('done')).toBe(true); expect(isTerminalState('optimizing')).toBe(false);
expect(canCancel(jobAt('queued'))).toBe(true); expect(canCancel(jobAt('optimizing'))).toBe(true);
expect(canCancel(jobAt('saving'))).toBe(false); expect(canCancel(jobAt('cancelled'))).toBe(false);
// createJobRecord: schemaVersion 1, state 'queued', timestamps = now, no result/downloadId/error, preset/media/statusId/filename copied
// pickNextQueuedJob([queuedNewest, queuedOldest]) returns queuedOldest; pickNextQueuedJob([optimizing, queuedOldest]) returns queuedOldest; none -> null
// getDisplayJob([doneNewest, errorOlder]) returns doneNewest; getDisplayJob([optimizing, doneNewer]) returns optimizing; [] -> null
```
Run `npx vitest run tests/unit/job-state.test.ts`; expect failure.

- [ ] **Step 2: Implement `lib/jobs/state.ts`**

`normalizeState` must validate every job record with a type guard (known id/statusId/preset/state/filename/createdAt/updatedAt, valid media shape) and drop invalid entries; cap jobs via `pruneJobs`. `loadState` reads `STATE_STORAGE_KEY` and normalizes; `saveState` writes it. `isTerminalState` = `done|error|cancelled`; `canCancel` = `queued|fetching|converting|optimizing`. `createJobRecord` sets `state:'queued'`, `schemaVersion:1`, `createdAt/updatedAt:now`. `pickNextQueuedJob` scans from the end of the newest-first array for the first `queued` entry.

- [ ] **Step 3: Run tests and compile; commit**

Run test + compile; commit `git add lib/jobs tests/unit/job-state.test.ts && git commit -m "feat: add persisted job state and queue-ready helpers"`.

---

### Task 7: Message contracts and JobCoordinator core (start, dispatch, save, errors)

**Files:**
- Create: `lib/messages.ts`, `lib/jobs/coordinator.ts`
- Test: `tests/unit/coordinator-core.test.ts`

**Interfaces:**
- Produces (`lib/messages.ts`):
```ts
export interface PipelineResult { blobUrl: string; bytes: number; rawGifBytes: number; outputWidth: number; outputHeight: number; durationSec: number; }
export type OffscreenPhase = 'fetching' | 'converting' | 'optimizing';
export type OffscreenStatus = { state: 'idle' } | { state: 'running'; jobId: string; phase: OffscreenPhase } | { state: 'result-ready'; jobId: string; result: PipelineResult };
export type StartJobResponse = { ok: true; job: JobRecord } | { ok: false; code: 'busy'; job: JobRecord; error: string } | { ok: false; code: 'invalid' | 'failed'; error: string; job?: JobRecord };
export type SimpleResponse = { ok: true } | { ok: false; error: string };
export type PopupToBackground =
  | { type: 'PRYGIF_START_JOB'; statusId: string; preset: PresetId; media: MediaItem }
  | { type: 'PRYGIF_SET_PRESET'; preset: PresetId }
  | { type: 'PRYGIF_CANCEL_JOB'; jobId: string }
  | { type: 'PRYGIF_DISMISS_JOB'; jobId: string }
  | { type: 'PRYGIF_SHOW_IN_FOLDER'; jobId: string }
  | { type: 'PRYGIF_RECONCILE' };
export type OffscreenToBackground =
  | { type: 'PRYGIF_JOB_PROGRESS'; jobId: string; phase: OffscreenPhase }
  | { type: 'PRYGIF_JOB_RESULT'; jobId: string; result: PipelineResult }
  | { type: 'PRYGIF_JOB_ERROR'; jobId: string; error: JobError };
export type BackgroundToOffscreen =
  | { type: 'PRYGIF_OFFSCREEN_RUN'; jobId: string; media: MediaItem; preset: PresetId }
  | { type: 'PRYGIF_OFFSCREEN_STATUS' };
export type OffscreenRunResponse = { ok: true } | { ok: false; error: string };
```
- Produces (`lib/jobs/coordinator.ts`):
```ts
export type BadgeState = 'idle' | 'busy' | 'done' | 'error';
export interface CoordinatorDeps {
  loadState(): Promise<PersistedState>; saveState(state: PersistedState): Promise<void>;
  now(): number; newId(): string;
  ensureOffscreen(): Promise<void>; closeOffscreen(): Promise<void>;
  getOffscreenStatus(): Promise<OffscreenStatus | null>;
  runOffscreen(job: JobRecord): Promise<OffscreenRunResponse>;
  startDownload(blobUrl: string, filename: string): Promise<number>;
  waitForDownload(downloadId: number): Promise<{ savedName?: string }>;
  showDownload(downloadId: number): Promise<void>;
  setBadge(state: BadgeState): Promise<void>;
}
export class JobCoordinator {
  constructor(deps: CoordinatorDeps);
  init(): Promise<void>; reconcile(): Promise<void>;
  setPreset(preset: PresetId): Promise<SimpleResponse>;
  startJob(input: { statusId: string; preset: PresetId; media: MediaItem }): Promise<StartJobResponse>;
  handleProgress(jobId: string, phase: OffscreenPhase): Promise<void>;
  handleResult(jobId: string, result: PipelineResult): Promise<void>;
  handleError(jobId: string, error: JobError): Promise<void>;
  cancelJob(jobId: string): Promise<SimpleResponse>;
  dismissJob(jobId: string): Promise<SimpleResponse>;
  showInFolder(jobId: string): Promise<SimpleResponse>;
}
```
Task 8 finishes `reconcile`, `cancelJob`, `dismissJob`, `showInFolder`; this task implements the rest and may stub those returning errors until Task 8.

- [ ] **Step 1: Write failing tests for core behavior** (in-memory fake deps; state saved to an array)

```ts
// startJob happy path: empty state -> response ok, job state 'fetching', startedAt set, filename '/^prygif-\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}\.gif$/';
// ensureOffscreen called once; runOffscreen called once with job.id/media/preset; badge calls include 'busy'; persisted jobs[0].id === job.id
// busy: existing job in 'optimizing' -> startJob returns { ok:false, code:'busy', job: active }; no new job, runOffscreen not called, state unchanged
// invalid: statusId 'abc', preset 'turbo' as any, media.variants [] -> { ok:false, code:'invalid' }; no state change
// dispatch failure: ensureOffscreen rejects or runOffscreen returns {ok:false} -> job saved state 'error' (code 'start-failed'), badge 'error', response {ok:false, code:'failed', job}
// setPreset: valid persists lastPreset; invalid returns ok:false and leaves state
// handleProgress: job optimizing; 'converting' then 'optimizing' persist states; progress for unknown or done job is ignored
// handleResult: job optimizing; startDownload resolves 77, waitForDownload resolves {savedName:'prygif-x.gif'} ->
//   job state 'done', downloadId 77, savedName, result fields, finishedAt set, closeOffscreen called, badge 'done', startDownload called once with (blobUrl, job.filename)
// duplicate result while first waitForDownload is pending -> startDownload called exactly once (deferred promise in fake)
// handleResult save failure (startDownload or waitForDownload rejects) -> state 'error', error.code 'save-failed', badge 'error', closeOffscreen called
// handleError(jobId, {code:'conversion-failed', message:'boom'}) on optimizing -> state 'error' with that error, badge 'error', closeOffscreen; ignored for done/cancelled/missing
```
Run `npx vitest run tests/unit/coordinator-core.test.ts`; expect failure.

- [ ] **Step 2: Implement `lib/messages.ts` and core coordinator methods**

Rules: state loaded fresh at the top of each entry point and persisted after every mutation via `deps.saveState`; `startJob` validates `^\d+$` statusId, `isPresetId`, media kind in `video|animated_gif`, non-empty variants each with `isAllowedSourceUrl`; validates via `SimpleResponse`/`StartJobResponse`. Creates job with `createJobRecord({ id: deps.newId(), statusId, preset, media, filename: formatGifFilename(new Date(deps.now())), now: deps.now() })`, inserts at front, prunes, persists, sets badge `busy`, then dispatches oldest queued job only if no active job: set `fetching`, `startedAt`, persist, `ensureOffscreen`, `runOffscreen(job)`; any error sets job `error { code:'start-failed', message }`, `finishedAt`, persists, badge `error`, best-effort `closeOffscreen`. Save flow is guarded by a `savesInFlight: Set<string>` so concurrent/duplicate results do not call `startDownload` twice: set `saving` and persist result metadata before `startDownload`; immediately persist returned `downloadId`; await `waitForDownload`; then set `done`, `savedName`, `finishedAt`, persist, badge `done`, close offscreen; failures set `error { code:'save-failed', message }`, persist, badge `error`, close offscreen. `handleResult` ignores missing/terminal jobs; if job already has `downloadId` it resumes waiting without calling `startDownload`. `handleError` ignores terminal/missing jobs. `init()` calls `reconcile()`.

- [ ] **Step 3: Run tests and compile; commit**

Run `npx vitest run tests/unit/coordinator-core.test.ts`, `npm run compile`; commit `git add lib/messages.ts lib/jobs/coordinator.ts tests/unit/coordinator-core.test.ts && git commit -m "feat: add job coordinator start, dispatch, and idempotent save"`.

---

### Task 8: Coordinator recovery, reattach, cancel, dismiss, show, badge

**Files:**
- Modify: `lib/jobs/coordinator.ts`
- Test: `tests/unit/coordinator-recovery.test.ts`, plus extend `coordinator-core.test.ts` if needed

**Interfaces:**
- Consumes Task 7 coordinator/deps/messages; completes `reconcile`, `cancelJob`, `dismissJob`, `showInFolder` with the signatures from Task 7.
- Error codes/messages pinned here: `save-interrupted` → `"Save was interrupted; try again"`; `interrupted` → `"The GIF was interrupted. Please try again."`; cancel during saving → `ok:false, error: "The GIF is already being saved."`.

- [ ] **Step 1: Write failing recovery/cancel tests**

```ts
// reconcile + live running offscreen (job 'optimizing', status { state:'running', jobId, phase:'optimizing' }):
//   job stays 'optimizing'; badge busy; closeOffscreen not called; runOffscreen not called
// reconcile + result-ready matching job -> startDownload called once, waitForDownload awaited, job 'done', offscreen closed
// reconcile + saving job with downloadId 55, waitForDownload resolves -> job 'done' (savedName set), startDownload NOT called, offscreen closed
// reconcile + saving job WITHOUT downloadId -> job state 'error', error.code 'save-interrupted', error.message 'Save was interrupted; try again', badge 'error'
// reconcile + optimizing job with offscreen null / {state:'idle'} / running another jobId -> job 'error', error.code 'interrupted', error.message 'The GIF was interrupted. Please try again.', badge 'error'; stale offscreen closed when present and not matching
// reconcile + terminal jobs only -> unchanged; no downloads/offscreen calls except closing an idle stale doc if driver reports one
// reconcile + queued oldest job, no active, offscreen null -> dispatches it: ensureOffscreen + runOffscreen called, state 'fetching'
// cancel active optimizing job -> closeOffscreen called, state 'cancelled', finishedAt set, badge idle, response ok; subsequent startJob succeeds
// cancel('saving') -> ok:false with exact message; state and download untouched; closeOffscreen not called
// cancel terminal/unknown job -> ok:false; no state change
// late handleProgress/handleResult/handleError after cancel -> ignored: state remains 'cancelled', startDownload never called, result/downloadId stay undefined
// cancel when deps.closeOffscreen rejects -> still becomes 'cancelled' and returns ok
// dismiss done/error/cancelled -> removed from jobs, saved; badge idle when no jobs; dismiss active/saving -> ok:false
// showInFolder job with downloadId -> showDownload(id) called, ok; missing job/downloadId -> ok:false
```
Run `npx vitest run tests/unit/coordinator-recovery.test.ts`; expect failures.

- [ ] **Step 2: Implement reconcile, cancel, dismiss, showInFolder**

`reconcile()`: load state; `status = await getOffscreenStatus()` (treat null as no document). If status is `result-ready` for a matching non-terminal job → save flow (no re-download if it is already `saving` with downloadId). For each non-terminal job without a matching live offscreen result/running status:
- `saving` + `downloadId` → resume wait only (`startDownload` never called); success → `done`; failure → `error { code:'save-failed' }`.
- `saving` without `downloadId` → `error { code:'save-interrupted', message }`.
- any other non-terminal (`queued`/`fetching`/`converting`/`optimizing`) → `error { code:'interrupted', message }` — except a `queued` job when no non-queued active job exists and offscreen is idle/absent, which is dispatched via `dispatchNextJob` (oldest queued) instead of failed.
After processing, if an offscreen document exists and does not belong to a live non-terminal job, best-effort `closeOffscreen()`. Persist final state; set badge `busy` if any non-terminal remains, else `error` if the newest job is an error, else `idle` (done badge stays ephemeral). `init()` = `reconcile()`. Late offscreen messages for cancelled/terminal jobs are ignored by the existing handlers. `cancelJob`: refuse unknown/terminal/saving; allowed states call `closeOffscreen()` best-effort, set `cancelled`, `finishedAt`, persist, badge idle, return ok. `dismissJob`: only terminal; remove, persist, recompute badge. `showInFolder`: requires job with `downloadId`; call `showDownload`; error → `ok:false`.

- [ ] **Step 3: Run tests and compile; commit**

Run coordinator tests + compile; commit `git add lib/jobs/coordinator.ts tests/unit/coordinator-recovery.test.ts && git commit -m "feat: coordinate recovery, cancel, dismiss, and show-in-folder"`.

---

### Task 9: Offscreen conversion host, bundled engine assets, E2E mode, pipeline e2e

**Files:**
- Create: `scripts/prepare-assets.mjs`, `scripts/prepare-e2e-build.mjs`, `scripts/fetch-e2e-fixture.mjs`, `entrypoints/offscreen/index.html`, `entrypoints/offscreen/main.ts`, `tests/e2e/bridge.html`, `tests/e2e/bridge.js`, `tests/e2e/pipeline.spec.ts`
- Modify: `package.json`, `wxt.config.ts`, `scripts/verify-manifest.mjs`
- Test: `tests/e2e/pipeline.spec.ts` plus script checks

**Interfaces:**
- Produces offscreen runtime handlers: `PRYGIF_OFFSCREEN_RUN {jobId, media, preset}` → responds `{ok:true}` and starts, or `{ok:false, error:'Offscreen is busy'}`; `PRYGIF_OFFSCREEN_STATUS` → `OffscreenStatus` (`idle` | `running` with phase | `result-ready` with result). Offscreen emits `PRYGIF_JOB_PROGRESS {jobId, phase}`, then `PRYGIF_JOB_RESULT {jobId, result}`, or `PRYGIF_JOB_ERROR {jobId, error:{code, message}}` and returns to `idle` on error.
- Produces e2e bridge (`window.prygifBridge`): `send(message): Promise<unknown>` (runtime.sendMessage), `getState()` (reads `prygif.state.v1`), `downloadsSearch(query)`, `messages: unknown[]` (records runtime messages received); copied into the e2e build only.

- [ ] **Step 1: Add dependencies, asset generation, e2e build mode**

`npm install @ffmpeg/ffmpeg@0.13.0 @ffmpeg/core@0.13.0 @ffmpeg/util@0.13.0 gifsicle-wasm-browser@1.5.19`.
`scripts/prepare-assets.mjs`: copy `@ffmpeg/core/dist/esm/ffmpeg-core.js` and `.wasm`, `@ffmpeg/ffmpeg/dist/esm/worker.js`, `const.js`, `utils.js`, `errors.js` into `public/ffmpeg/`; write `public/gifsicle-worker.js` with `gifsicle.tool.workerLocalUrl` imported from `gifsicle-wasm-browser`. Add `"prepare:assets": "node scripts/prepare-assets.mjs"` and set `"build": "node scripts/prepare-assets.mjs && wxt build"`.
`wxt.config.ts`: `const e2e = process.env.PRYGIF_E2E === '1';` add `'http://127.0.0.1/*'` to `host_permissions` only when `e2e`; add `vite: { define: { __PRYGIF_E2E__: JSON.stringify(e2e) } }`.
`scripts/prepare-e2e-build.mjs`: spawn `npm run build` with env `PRYGIF_E2E=1` (use `npm.cmd` on win32), then copy `tests/e2e/bridge.html` and `bridge.js` into `.output/chrome-mv3/`. Add `"build:e2e": "node scripts/prepare-e2e-build.mjs"` and change `"test:e2e"` to `"npm run build:e2e && playwright test"`.
`scripts/fetch-e2e-fixture.mjs` (add `"fixtures:e2e"`): downloads `https://test-videos.co.uk/vids/bigbuckbunny/mp4/h264/360/Big_Buck_Bunny_360_10s_1MB.mp4` to `tests/fixtures/.cache/sample-360.mp4` if absent.
`tests/e2e/bridge.html` loads `./bridge.js`; `bridge.js` defines `window.prygifBridge = { send: (m) => chrome.runtime.sendMessage(m), getState: async () => (await chrome.storage.local.get('prygif.state.v1'))['prygif.state.v1'], downloadsSearch: (q) => chrome.downloads.search(q), messages: [] }` and collects `chrome.runtime.onMessage` into `messages`.
`verify-manifest.mjs`: still asserts production manifest excludes `127.0.0.1` and bridge file. Run `npm run prepare:assets && npm run build && npm run verify:manifest`; check files exist (`public/ffmpeg/ffmpeg-core.wasm` ≈ 34.7 MB, `gifsicle-worker.js` ≈ 339 KB; output contains `ffmpeg/ffmpeg-core.wasm`, `ffmpeg/worker.js`, `gifsicle-worker.js`).

- [ ] **Step 2: Implement offscreen host**

`entrypoints/offscreen/index.html` loads `./main.ts` as module. `main.ts` state: `active: null | { state:'running', jobId, phase } | { state:'result-ready', jobId, result }`. On RUN: if `active` non-null respond `{ok:false,error:'Offscreen is busy'}`; else set running/fetching, respond `{ok:true}`, call `void runJob(jobId, media, preset)`.
`runJob`:
1. pick best variant: bitrate desc, then pixel area from variant width/height or URL path `/(\d+)x(\d+)/`, then order; validate `isAllowedSourceUrl(variant.url)` and throw `{code:'source-rejected', message}` if none; `fetch(url)` → require `ok` and non-empty bytes; timeline `performance.now()`.
2. initialize FFmpeg (new `FFmpeg`, log lines captured, `load({ coreURL: runtimeUrl('ffmpeg/ffmpeg-core.js'), wasmURL: runtimeUrl('ffmpeg/ffmpeg-core.wasm'), classWorkerURL: runtimeUrl('ffmpeg/worker.js') })`; cache instance across runs in the document), write `input.mp4` to FFmpeg FS.
3. probe: run metadata-only FFmpeg exec with `['-i','input.mp4']`, collect log lines, pass to `parseFfmpegProbe`; if null, fallback dimensions/duration from `media.width/height/durationMs` but fps still required → throw `{code:'probe-failed', message:'Could not read video metadata.'}` when fps is unavailable.
4. `computeOutputPlan(probe, preset)`; update active phase `converting` and post PROGRESS; run `buildFfmpegPasses({input:'input.mp4', palette:'palette.png', rawGif:'out-raw.gif', plan})`; first execute `paletteArgs`, then `gifArgs`; non-zero exit → throw `{code:'conversion-failed', message:'Could not convert this video.'}`; read `out-raw.gif` bytes (Uint8Array), delete FFmpeg FS files (`input.mp4`, `palette.png`, `out-raw.gif`) in a `finally`-style cleanup; empty → error.
5. phase `optimizing` PROGRESS; override `gifsicle.tool.worker = () => runtimeUrl('gifsicle-worker.js')`; convert raw GIF bytes to a standalone `ArrayBuffer` slice; `gifsicle.run({ input: [{ name:'in.gif', file: arrayBuffer }], command: buildGifsicleCommand('in.gif','/out/out.gif') })`; null/empty → `{code:'optimize-failed', message:'Could not optimize this GIF.'}`; take `out.gif` (or first output) bytes.
6. `blobUrl = URL.createObjectURL(new Blob([finalBytes], {type:'image/gif'}))`; result `{ blobUrl, bytes: finalBytes.length, rawGifBytes: rawBytes.length, outputWidth: plan.width, outputHeight: plan.height, durationSec: probe.durationSec }`; set active `result-ready` and send RESULT. Never clear active until document closed.
Error path: set active `null`, send `{ type:'PRYGIF_JOB_ERROR', jobId, error }` (wrap unknown errors as `{code:'conversion-failed', message}`); no throw escapes. Notify helpers for progress/result/error are fire-and-forget: `runtime.sendMessage(...).catch(() => {})` so a missing/unresponsive receiver never breaks the pipeline. Runtime listener uses `target`-free message types per `lib/messages.ts`; return `true` only when replying asynchronously, or call `sendResponse` synchronously for RUN/STATUS. Message listeners must not respond to unrelated/background/other messages.

- [ ] **Step 3: Write and run pipeline e2e**

`tests/e2e/pipeline.spec.ts` (requires `npm run fixtures:e2e`; `test.skip` with clear message if fixture missing): start local HTTP server on `127.0.0.1:0` serving `sample-360.mp4` at `/sample-360.mp4` and `/bad.mp4` (100 bytes of junk); launch extension from e2e build; open `chrome-extension://<id>/bridge.html`; from bridge evaluate `chrome.offscreen.createDocument({url:'offscreen.html', reasons:['WORKERS','BLOBS'], justification:'e2e'})`; send `PRYGIF_OFFSCREEN_RUN` with jobId `e2e-1`, compact preset, media `{kind:'video', variants:[{url:'http://127.0.0.1:<port>/sample-360.mp4', bitrate:0, contentType:'video/mp4'}]}`; poll `PRYGIF_OFFSCREEN_STATUS` until `result-ready` (timeout 120 s); assert result `outputWidth 640`, `outputHeight 360`, `bytes > 0`, `blobUrl` starts `blob:`; in page fetch blobUrl bytes, assert header bytes 6-9 `GIF89a`, width 640, height 360, and `NETSCAPE2.0` loop count 0. Second test: RUN with `http://127.0.0.1:<port>/bad.mp4` → expect a captured `PRYGIF_JOB_ERROR` message with non-empty message and status back to `idle` within 30 s (no result-ready). Close offscreen doc in `finally`.
Run `npm run fixtures:e2e` (once) and `node scripts/prepare-e2e-build.mjs` + `npx playwright test tests/e2e/pipeline.spec.ts`; expect pass.

- [ ] **Step 4: Re-run existing e2e + verify production build; commit**

Run `npm run build && npm run verify:manifest`; run `npx vitest run`; commit `git add -A && git commit -m "feat: add offscreen conversion pipeline and bundled engines"`.

---

### Task 10: Background Chrome wiring and job-flow e2e

**Files:**
- Modify: `entrypoints/background.ts`
- Create: `tests/e2e/job-flow.spec.ts`
- Test: `tests/e2e/job-flow.spec.ts`; existing unit tests unaffected

**Interfaces:**
- Consumes `JobCoordinator`, `CoordinatorDeps`, `lib/messages.ts`, `lib/jobs/state.ts`, `lib/site.ts`.
- Produces background message handling for all `PopupToBackground` and `OffscreenToBackground` types; Chrome deps: `ensureOffscreen`, `closeOffscreen`, `getOffscreenStatus`, `runOffscreen`, `startDownload`, `waitForDownload`, `showDownload`, `setBadge`.

- [ ] **Step 1: Implement `entrypoints/background.ts`**

Build deps from `browser`/`chrome`:
- `loadState`/`saveState` from `lib/jobs/state.ts`; `now: Date.now`; `newId: () => crypto.randomUUID()`.
- `ensureOffscreen`: `const url = chrome.runtime.getURL('offscreen.html');` if `chrome.runtime.getContexts({contextTypes:['OFFSCREEN_DOCUMENT'], documentUrls:[url]})` is non-empty return; `chrome.offscreen.createDocument({ url:'offscreen.html', reasons:['WORKERS','BLOBS'], justification:'Convert media to GIF locally' })`; then poll `PRYGIF_OFFSCREEN_STATUS` via `browser.runtime.sendMessage` every 50 ms (up to 2 s) until an `OffscreenStatus` arrives, so the RUN message cannot race the new document.
- `closeOffscreen`: if contexts exist, `chrome.offscreen.closeDocument()`; swallow "no document" errors.
- `getOffscreenStatus`: if no context return null; `try { return await browser.runtime.sendMessage({ type:'PRYGIF_OFFSCREEN_STATUS' }) as OffscreenStatus } catch { return null }`.
- `runOffscreen(job)`: `browser.runtime.sendMessage({ type:'PRYGIF_OFFSCREEN_RUN', jobId: job.id, media: job.media, preset: job.preset })` and return response (catch → `{ok:false,error}`).
- `startDownload(blobUrl, filename)`: `browser.downloads.download({ url: blobUrl, filename, saveAs: false, conflictAction:'uniquify' })`; assert numeric result.
- `waitForDownload(id)`: poll `browser.downloads.search({ id })` every 250 ms up to 120 s; `complete` → `{ savedName: basename(item.filename) }`; `interrupted` → throw Error; timeout → throw Error.
- `showDownload(id)`: `browser.downloads.show(id)`.
- `setBadge(state)`: `busy` → text `…`/color `#1d9bf0`; `done` → `✓`/`#1a8f4c` and schedule clearing text after 15 s; `error` → `!`/`#cc3333`; `idle` → `''`. Use `browser.action.setBadgeText`/`setBadgeBackgroundColor`.
Create `const coordinator = new JobCoordinator(deps)`. In `defineBackground` main: call `void coordinator.init().catch(console.error)`; add one `browser.runtime.onMessage` listener (return `true` for async):
- `PRYGIF_START_JOB` → `coordinator.startJob({ statusId, preset, media })`
- `PRYGIF_SET_PRESET` → `coordinator.setPreset(preset)`
- `PRYGIF_CANCEL_JOB` → `coordinator.cancelJob(jobId)`
- `PRYGIF_DISMISS_JOB` → `coordinator.dismissJob(jobId)`
- `PRYGIF_SHOW_IN_FOLDER` → `coordinator.showInFolder(jobId)`
- `PRYGIF_RECONCILE` → `coordinator.reconcile().then(() => ({ ok: true }))`
- `PRYGIF_JOB_PROGRESS` → `coordinator.handleProgress(jobId, phase).then(() => ({ ok: true }))`
- `PRYGIF_JOB_RESULT` → `coordinator.handleResult(jobId, result).then(() => ({ ok: true }))`
- `PRYGIF_JOB_ERROR` → `coordinator.handleError(jobId, error).then(() => ({ ok: true }))`
Ignore all other messages (including offscreen/status/unknown). Catch handler errors → `{ ok:false, error: message }`.

- [ ] **Step 2: Write and run job-flow e2e**

`tests/e2e/job-flow.spec.ts`: local fixture server as in Task 9; launch e2e build; open bridge page; helper `startSampleJob(preset='compact')` calls `window.prygifBridge.send({type:'PRYGIF_START_JOB', statusId:'123456789', preset, media:{kind:'video', variants:[{url:'http://127.0.0.1:<port>/sample-360.mp4', bitrate:0, contentType:'video/mp4'}]}})`.
Test 1 (happy path + busy): start job; immediately send a second START_JOB → expect `{ok:false, code:'busy', job}`; poll `getState()` until job `done` (timeout 120 s); assert result.bytes > 0, outputWidth 640, outputHeight 360, downloadId numeric, savedName matches `/^prygif-\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}\.gif$/`; via bridge `downloadsSearch({id: job.downloadId})` returns item state complete and filename; Node reads that file, checks GIF89a, 640×360, loop 0. Test 2 (cancel then new job): start job; poll until state is `converting` or `optimizing`; send `PRYGIF_CANCEL_JOB` → expect `{ok:true}`; poll until `cancelled`; wait 500 ms and assert no `downloadId`/`result` and no downloaded file for that job; start a new job and wait `done`. Test 3 (persisted state/dismiss): after done, send `PRYGIF_DISMISS_JOB` → expect `{ok:true}` and state jobs empty; sending reconcile returns `{ok:true}` without throwing.
Run `npm run fixtures:e2e` once, then `npx playwright test tests/e2e/job-flow.spec.ts` (via e2e build: `node scripts/prepare-e2e-build.mjs` first); expect pass.

- [ ] **Step 3: Run unit tests, compile, production build/guard; commit**

Run `npm test`, `npm run compile`, `npm run build && npm run verify:manifest`; commit `git add entrypoints/background.ts tests/e2e/job-flow.spec.ts && git commit -m "feat: wire background worker to coordinator and downloads"`.

---

### Task 11: Popup pure UI components and view model

**Files:**
- Create: `lib/popup/view.ts`, `components/popup/PopupView.tsx`, `components/popup/MediaPicker.tsx`, `components/popup/PresetSelector.tsx`, `components/popup/JobCard.tsx`, `components/popup/popup.css`
- Test: `tests/unit/popup-format.test.ts`, `tests/unit/popup-view.test.tsx`

**Interfaces:**
- Produces (`lib/popup/view.ts`):
```ts
export const LONG_CLIP_WARNING_MS = 60_000;
export function formatBytes(bytes: number): string; // 1024-based: B, KB (1 decimal), MB (2 decimals)
export type ExtractionViewState =
  | { phase: 'loading' }
  | { phase: 'ready'; response: ExtractResponse }
  | { phase: 'error'; message: string };
export type PopupPage = { supported: false } | { supported: true; handle: string; statusId: string };
export interface PopupViewModel {
  page: PopupPage;
  extraction: ExtractionViewState;
  selectedMediaIndex: number;
  preset: PresetId;
  job: JobRecord | null; // current active job if any, else latest job
  actionError?: string | null;
  starting?: boolean;
}
export interface PopupActions {
  onSelectMedia(index: number): void;
  onSelectPreset(preset: PresetId): void;
  onGrab(): void;
  onCancel(jobId: string): void;
  onDismiss(jobId: string): void;
  onShowInFolder(jobId: string): void;
}
export function isGrabDisabled(view: PopupViewModel): boolean;
export function shouldNudgeReconcile(job: JobRecord | null): boolean; // true iff job non-terminal
```
- Produces `PopupView({ view, actions }: { view: PopupViewModel; actions: PopupActions })` and pure subcomponents; no browser APIs inside.

- [ ] **Step 1: Write failing format/view tests**

`popup-format.test.ts`:
```ts
expect(formatBytes(512)).toBe('512 B');
expect(formatBytes(574_667)).toBe('561.2 KB');
expect(formatBytes(31_129_902)).toBe('29.69 MB');
expect(shouldNudgeReconcile(jobAt('optimizing'))).toBe(true);
expect(shouldNudgeReconcile(jobAt('saving'))).toBe(true);
expect(shouldNudgeReconcile(jobAt('done'))).toBe(false);
```
`popup-view.test.tsx` (React Testing Library, render `<PopupView view={...} actions={spyActions} />`):
- unsupported: shows `Open a focused X post first.`, no `Grab as GIF` button; with a done job still shows `Saved to Downloads` and Dismiss.
- loading: `Reading the post…`; no Grab.
- ready + `no-media`: exact "No video or GIF found in this post."; no Grab.
- ready + `not-found`: exact "PryGif couldn't read this post yet. Wait for the post to finish loading, then open PryGif again."; no Grab.
- ready + `hook-missing`: reload guidance; no Grab.
- ready + `response.ok === false`: shows the returned error message; no Grab.
- extraction error: shows error message; no Grab.
- ready + single found media (`Video · 4.5 s · 704×1248`, variants): no media radiogroup; one summary; preset radiogroup with three radios (`Match source`, `Balanced`, `Compact`), checked according to `view.preset`; selecting Balanced calls `onSelectPreset('balanced')`; clicking `Grab as GIF` calls `onGrab`.
- multiple media: radiogroup has one radio per item; selecting index 1 calls `onSelectMedia(1)`.
- long media durationMs 60001: shows warning containing `60.0 s`/duration and button text `Grab anyway`; durationMs 60000 → `Grab as GIF` and no warning.
- active job optimizing: `Optimizing…`, note about closing popup, `Cancel` button calls `onCancel(job.id)`, Grab disabled, text `PryGif is still working on the previous GIF.`; active job `saving` → Cancel not in document; active job `fetching` → `Converting…`.
- done job: `Saved to Downloads`, filename, formatted actual size, `Show in folder` calls `onShowInFolder(job.id)`, `Dismiss` calls `onDismiss(job.id)`.
- error job: `Couldn't create this GIF`, job.error.message, Dismiss; Grab enabled when media exists (not busy).
- cancelled job: `Stopped`, Dismiss, no Show in folder; Grab enabled when media exists.
- `isGrabDisabled`: true for loading/unsupported/not-found/no-media/hook-missing/error, busy job, `starting: true`, or selected media missing.
Run `npx vitest run tests/unit/popup-format.test.ts tests/unit/popup-view.test.tsx`; expect failures.

- [ ] **Step 2: Implement view helpers and components**

Implement exact copy from spec §5.2 and this task. Use native `<input type="radio">` inside labeled groups (`role="radiogroup"` with `aria-label="Media"` / `"Quality"`), real `<button>` elements, disabled states per `isGrabDisabled`; job card wrapper has `aria-live="polite"`; long warning styling; `popup.css` compact 380px layout with visible focus outlines; thumbnails rendered only when `media.thumbnailUrl` passes `isAllowedThumbnailUrl` and media count > 1, `<img alt="" referrerPolicy="no-referrer">` hidden on error (placeholder span otherwise). Job labels mapping: created/queued/fetching/converting → `Converting…`; optimizing → `Optimizing…`; done → done card; error → error card; cancelled → cancelled card. Buttons: terminal cards show `Dismiss`; done also `Show in folder`; active optimizing/converting/fetching (not saving) shows `Cancel`.

- [ ] **Step 3: Run tests and compile; commit**

Run view/format tests + compile; commit `git add lib/popup components tests/unit/popup-format.test.ts tests/unit/popup-view.test.tsx && git commit -m "feat: add popup view components and state rendering"`.

---

### Task 12: Popup container wiring

**Files:**
- Modify: `entrypoints/popup/App.tsx`, `entrypoints/popup/style.css`, `entrypoints/popup/index.html` (title `PryGif`)
- Test: existing unit suite (view tests) + manual check; add `tests/unit/popup-helpers.test.ts` if extracting helpers beyond `lib/popup/view.ts`

**Interfaces:**
- Consumes `PopupView`/`PopupViewModel`/`PopupActions`, `parsePostUrl`, `STATE_STORAGE_KEY`/`loadState`/`normalizeState`/`getDisplayJob`/`isNonTerminal`, messages.
- Produces working `App` component that reads the active tab, extracts media, persists preset, starts/cancels/dismisses/shows jobs, and polls reconcile.

- [ ] **Step 1: Implement container behavior in `entrypoints/popup/App.tsx`**

On mount:
- `const [tab] = await browser.tabs.query({ active: true, currentWindow: true });` `parsePostUrl(tab?.url)`; if null or no `tab.id` → page `{supported:false}`; else page `{supported:true, handle, statusId}`.
- Read stored state via `loadState()`; subscribe to `browser.storage.onChanged` for `state` key (`areaName === 'local'`), normalize `newValue` and update jobs/lastPreset. Initialize `preset = state.lastPreset`, `job = getDisplayJob(state.jobs)`.
- If supported: set extraction loading; `browser.tabs.sendMessage(tab.id, { type:'PRYGIF_EXTRACT', statusId })`; on response `ok:true` set `{phase:'ready', response}` and `selectedMediaIndex=0` if `status === 'found' && media.length > 0`; on thrown error or `ok:false` set `{phase:'error', message}` with reload-once guidance. On `hook-missing` status leave view to render reload guidance via response.
- `onSelectPreset(p)`: set local preset immediately and `void browser.runtime.sendMessage({ type:'PRYGIF_SET_PRESET', preset:p })`; ignore failure (storage will stay previous).
- `onGrab`: requires supported page + found media + selected index; set `starting` true, `actionError null`; `const res = await browser.runtime.sendMessage({ type:'PRYGIF_START_JOB', statusId, preset, media: selectedMedia })`; if `!res?.ok` set `actionError = res?.error ?? 'Could not start.'`; finally `starting=false`. Storage listener updates job.
- `onCancel(id)`, `onDismiss(id)`, `onShowInFolder(id)`: send corresponding message; if response `ok:false`, set `actionError`; on dismiss also clear local `actionError` if needed.
- Reconciliation nudge: `useEffect` when `shouldNudgeReconcile(job)` is true, `setInterval(() => void browser.runtime.sendMessage({ type:'PRYGIF_RECONCILE' }), 3000)`; cleanup on job change/unmount. Also send one nudge on popup open when display job is active.
- Render `<PopupView view={{ page, extraction, selectedMediaIndex, preset, job: displayJob, actionError, starting }} actions={...} />`; hidden state selection when extraction not found. `getDisplayJob(state.jobs)` provides active else latest. Do not write storage directly; background owns writes. No network fetches from popup.

- [ ] **Step 2: Verify build/unit tests; commit**

Run `npm test`, `npm run compile`, `npm run build && npm run verify:manifest`; expect all pass. Commit `git add entrypoints/popup && git commit -m "feat: wire popup to extraction, jobs, presets, and reconcile"`.

---

### Task 13: Documentation, full verification, and manual smoke handoff

**Files:**
- Modify: `README.md`, `AGENTS.md`, `docs/product-brief.md` (status if needed), `docs/decisions.md` (verification notes if any), `docs/superpowers/specs/2026-12-31-prygif-design.md` (status already Approved; no functional edits)
- Test: full automated suite + manual checklist recording

**Interfaces:**
- Produces final repo docs with real commands/layout; no product API changes.

- [ ] **Step 1: Update agent/human docs**

Replace the planning notes in `AGENTS.md` with actual project layout/commands: package manager npm, scripts (`dev`, `build`, `build:e2e`, `compile`, `test`, `fixtures:e2e`, `test:e2e`, `verify:manifest`, `prepare:assets`), key directories (`entrypoints/`, `lib/`, `components/popup/`, `tests/unit/`, `tests/e2e/`, `scripts/`), and the constraint that generated `public/ffmpeg/` and `public/gifsicle-worker.js` are build outputs. Update `README.md` status from planning to implementation-ready/complete as appropriate and add the plan link. Do not change decided behavior.

- [ ] **Step 2: Run the full automated verification**

Run in order:
```powershell
npm run compile
npm test
npm run build
npm run verify:manifest
npm run fixtures:e2e
npm run test:e2e
```
Expected: compile clean; all Vitest tests pass; production manifest guard passes and excludes `127.0.0.1`/bridge; e2e build + extraction, pipeline, and job-flow Playwright tests pass. If any e2e fails, fix product/test code and rerun before claiming success.

- [ ] **Step 3: Manual smoke in real logged-in Brave (coordinate with the user)**

Rebuild the production bundle with `npm run build && npm run verify:manifest` (the e2e run above leaves the e2e build in `.output/chrome-mv3`), then load `.output/chrome-mv3` unpacked in Brave and check: example X GIF post (true GIF), regular short video (highest-bitrate variant), multi-video/X GIF post picker, photos-only post (no media), feed/profile/search popup scope notice, >60 s clip warning + Grab anyway, each preset with persisted memory, close popup mid-job and reopen, Cancel running job then start another, Show in folder, dismiss terminal job. Record outcomes in the task report; if any fails, fix and rerun affected automated checks.

- [ ] **Step 4: Final commit**

`git add -A && git commit -m "docs: update project docs and verify PryGif v1"`. If the working tree has only generated outputs, confirm they are ignored and no build artifacts are committed (`git status`).
