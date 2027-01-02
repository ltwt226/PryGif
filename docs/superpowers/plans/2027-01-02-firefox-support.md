# Firefox (Windows + Linux) Support Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship a Firefox 128+ desktop build (Windows and Linux) of PryGif from the same source and version, packaged as an unlisted AMO-signed `.xpi` next to the unchanged Brave/Chromium release zip.

**Architecture:** One codebase and version. Chrome stays MV3 with its `chrome.offscreen` document; Firefox builds MV2 with a persistent background page that hosts a single hidden same-extension `offscreen.html` iframe. The iframe reuses the existing offscreen protocol, job coordinator, sender-URL checks, reconciliation, and cancel-by-teardown behavior; only the offscreen document lifecycle and badge API selection are platform-specific.

**Tech Stack:** TypeScript, WXT 0.21, React 19, Vitest, Playwright (Brave only), FFmpeg.wasm, gifsicle.wasm, Node >= 22, npm.

**Spec:** `docs/superpowers/specs/2027-01-02-firefox-support-design.md`

## Global Constraints

- `package.json` is the only version source; bump `0.5.0` → `0.6.0`; both browser builds share that version. No separate Firefox version/fork.
- Chromium build stays MV3 (`.output/chrome-mv3`), runtime floor 123, permissions `storage`, `downloads`, `offscreen`, exact host set, CSP object, `minimum_chrome_version: '123'`; existing behavior and guards must not weaken.
- Firefox build is MV2 (`.output/firefox-mv2`), minimum Firefox 128.0, add-on ID `prygif@ltwt226.github.io`, data collection `none`, permissions `storage`, `downloads` plus the six host patterns, no `offscreen` permission, no `minimum_chrome_version`, no `update_url`, no auto-update.
- Firefox release artifacts: submission `release/prygif-<version>-firefox.zip`, signed `prygif-<version>-firefox.xpi`; Brave artifact stays `release/prygif-<version>.zip`. No AMO credentials or API keys in the repo or CI.
- No new runtime dependencies, no remote/CDN assets, no OS-specific runtime code, no product-UI/feature changes, no automated Firefox browser E2E.
- Node >= 22. On Windows PowerShell prepend `C:\Program Files\nodejs` to `PATH` and use `npm.cmd` if `npm.ps1` is blocked.
- Finish with production outputs in both `.output/chrome-mv3` and `.output/firefox-mv2`; never leave the E2E variant in `.output/chrome-mv3`.
- Keep all existing Chrome unit tests, manifest guard, packaging zip layout, and 12 Playwright E2E tests green.

## Review Focus

- **Firefox MV2 badge API:** `browser.action` is absent in Firefox MV2; the resolver must fall back to `browser.browserAction` and never leave badge calls throwing (Task 2 test; wired in Task 4).
- **Hidden iframe lifecycle:** repeated or concurrent `createDocument()` must produce one hidden iframe; `closeDocument()` must be idempotent, remove the frame, and allow a fresh frame after cancel/completion or external removal (Task 2 tests; used by Task 4).
- **Offscreen boot/close failures:** concurrent creation race tolerates an existing document; create failures with no document propagate; a never-answering document throws the exact start-timeout message; close tolerates missing/disappearing documents and rethrows unexpected failures while present (Task 1 tests).
- **Firefox manifest drift/leaks:** guard must fail on extra/missing top-level keys, `offscreen` permission, Chrome-only keys, missing icon map/gecko/persistent background, E2E artifacts, `127.0.0.1`, or `__PRYGIF_E2E__` (Task 3 verifier; Task 5 package check).
- **Real Firefox platform assumptions:** hidden-iframe `runtime.sendMessage` routing, blob URLs created in that iframe passed to `downloads.download`, and worker termination on Cancel are not unit-testable; the Task 7 manual smoke checklist must pass in real Firefox before claiming Firefox support verified, with the documented Worker/background-blob fallbacks if not.

---

### Task 1: Extract offscreen lifecycle and Chrome document controller

**Files:**
- Create: `lib/background/offscreen.ts`
- Create: `lib/background/chrome-host.ts`
- Create: `tests/unit/background-offscreen.test.ts`
- Modify: `entrypoints/background.ts`

**Interfaces:**
- Consumes: `OFFSCREEN_READY_POLL_MS`, `OFFSCREEN_READY_TIMEOUT_MS`, `delay`, `getOffscreenProbe`, `isOffscreenStatus`, `isMissingOffscreenError` from `lib/background/chrome.ts`; `OffscreenProbe`, `OffscreenRunResponse`, `OffscreenStatus` from `lib/messages.ts`.
- Produces:
  - `OffscreenDocuments { hasDocument(): Promise<boolean>; createDocument(): Promise<void>; closeDocument(): Promise<void> }`
  - `OffscreenLifecycleDeps { documents: OffscreenDocuments; queryStatus(): Promise<OffscreenStatus | null>; now?(): number; wait?(ms: number): Promise<void>; readyTimeoutMs?: number; readyPollMs?: number }`
  - `OffscreenLifecycle { ensureOffscreen(): Promise<void>; closeOffscreen(): Promise<void>; getOffscreenStatus(): Promise<OffscreenProbe | null> }`
  - `createOffscreenLifecycle(deps: OffscreenLifecycleDeps): OffscreenLifecycle`
  - `createQueryOffscreenStatus(sendMessage: (message: { type: 'PRYGIF_OFFSCREEN_STATUS' }) => Promise<unknown>): () => Promise<OffscreenStatus | null>`
  - `ChromeOffscreenDeps { getDocumentUrl(): string; getContexts(filter: { contextTypes: ['OFFSCREEN_DOCUMENT']; documentUrls: string[] }): Promise<unknown[]>; createDocument(options: { url: string; reasons: ['WORKERS', 'BLOBS']; justification: string }): Promise<void>; closeDocument(): Promise<void> }`
  - `createChromeOffscreenDocuments(deps: ChromeOffscreenDeps): OffscreenDocuments`

- [ ] **Step 1: Write the failing tests in `tests/unit/background-offscreen.test.ts`**

```ts
import { describe, expect, it, vi } from 'vitest';
import {
  createOffscreenLifecycle,
  createQueryOffscreenStatus,
  type OffscreenDocuments,
} from '../../lib/background/offscreen';
import { createChromeOffscreenDocuments } from '../../lib/background/chrome-host';

const RUNNING = { state: 'running', jobId: 'job-1', phase: 'converting' } as const;
const OFFSCREEN_URL = 'chrome-extension://abc/offscreen.html';

function createClock() {
  let current = 0;
  return { now: () => current, wait: async (ms: number) => { current += ms; } };
}

function makeDocuments(exists = false) {
  let present = exists;
  const api: OffscreenDocuments = {
    hasDocument: vi.fn(async () => present),
    createDocument: vi.fn(async () => { present = true; }),
    closeDocument: vi.fn(async () => { present = false; }),
  };
  return { api, setPresent(value: boolean) { present = value; } };
}

describe('createOffscreenLifecycle', () => {
  it('creates a missing document and resolves once status answers', async () => {
    const { api } = makeDocuments(false);
    let polls = 0;
    const queryStatus = vi.fn(async () => (++polls < 3 ? null : RUNNING));
    const lifecycle = createOffscreenLifecycle({
      documents: api,
      queryStatus,
      now: () => 0,
      wait: async () => {},
    });
    await lifecycle.ensureOffscreen();
    expect(api.createDocument).toHaveBeenCalledTimes(1);
    expect(queryStatus).toHaveBeenCalledTimes(3);
  });

  it('reuses an existing document without creating one', async () => {
    const { api } = makeDocuments(true);
    const lifecycle = createOffscreenLifecycle({
      documents: api,
      queryStatus: async () => RUNNING,
      now: () => 0,
    });
    await lifecycle.ensureOffscreen();
    expect(api.createDocument).not.toHaveBeenCalled();
  });

  it('continues when a competing creator already made the document', async () => {
    const { api, setPresent } = makeDocuments(false);
    api.createDocument = vi.fn(async () => {
      setPresent(true);
      throw new Error('already exists');
    });
    const lifecycle = createOffscreenLifecycle({
      documents: api,
      queryStatus: async () => RUNNING,
      now: () => 0,
    });
    await expect(lifecycle.ensureOffscreen()).resolves.toBeUndefined();
  });

  it('rethrows create failures when the document is still absent', async () => {
    const { api } = makeDocuments(false);
    api.createDocument = vi.fn(async () => {
      throw new Error('create failed');
    });
    const lifecycle = createOffscreenLifecycle({
      documents: api,
      queryStatus: async () => RUNNING,
      now: () => 0,
    });
    await expect(lifecycle.ensureOffscreen()).rejects.toThrow('create failed');
  });

  it('throws the start timeout error when the document never answers', async () => {
    const { api } = makeDocuments(true);
    const clock = createClock();
    const lifecycle = createOffscreenLifecycle({
      documents: api,
      queryStatus: async () => null,
      now: clock.now,
      wait: clock.wait,
      readyTimeoutMs: 100,
      readyPollMs: 30,
    });
    await expect(lifecycle.ensureOffscreen()).rejects.toThrow(
      'The conversion engine did not start in time. Please try again.',
    );
  });

  it('does not close when no document exists', async () => {
    const { api } = makeDocuments(false);
    const lifecycle = createOffscreenLifecycle({ documents: api, queryStatus: async () => null });
    await lifecycle.closeOffscreen();
    expect(api.closeDocument).not.toHaveBeenCalled();
  });

  it('tolerates missing-document errors and documents that disappear', async () => {
    const missing = makeDocuments(true);
    missing.api.closeDocument = vi.fn(async () => {
      throw new Error('No current offscreen document');
    });
    const first = createOffscreenLifecycle({ documents: missing.api, queryStatus: async () => null });
    await expect(first.closeOffscreen()).resolves.toBeUndefined();

    const gone = makeDocuments(true);
    gone.api.closeDocument = vi.fn(async () => {
      gone.setPresent(false);
      throw new Error('boom');
    });
    const second = createOffscreenLifecycle({ documents: gone.api, queryStatus: async () => null });
    await expect(second.closeOffscreen()).resolves.toBeUndefined();
  });

  it('rethrows unexpected close errors while the document remains', async () => {
    const { api } = makeDocuments(true);
    api.closeDocument = vi.fn(async () => {
      throw new Error('boom');
    });
    const lifecycle = createOffscreenLifecycle({ documents: api, queryStatus: async () => null });
    await expect(lifecycle.closeOffscreen()).rejects.toThrow('boom');
  });

  it('reports status from the probe when present and null when absent', async () => {
    const present = makeDocuments(true);
    const first = createOffscreenLifecycle({ documents: present.api, queryStatus: async () => RUNNING });
    await expect(first.getOffscreenStatus()).resolves.toEqual(RUNNING);

    const absent = makeDocuments(false);
    const second = createOffscreenLifecycle({ documents: absent.api, queryStatus: async () => RUNNING });
    await expect(second.getOffscreenStatus()).resolves.toBeNull();
  });
});

describe('createQueryOffscreenStatus', () => {
  it('validates responses and swallows rejected sends', async () => {
    const send = vi
      .fn<(message: unknown) => Promise<unknown>>()
      .mockResolvedValueOnce(RUNNING)
      .mockResolvedValueOnce({ bad: true })
      .mockRejectedValueOnce(new Error('no receiver'));
    const query = createQueryOffscreenStatus(send);
    await expect(query()).resolves.toEqual(RUNNING);
    await expect(query()).resolves.toBeNull();
    await expect(query()).resolves.toBeNull();
    expect(send).toHaveBeenCalledWith({ type: 'PRYGIF_OFFSCREEN_STATUS' });
  });
});

describe('createChromeOffscreenDocuments', () => {
  it('checks contexts for the exact offscreen URL', async () => {
    const deps = {
      getDocumentUrl: () => OFFSCREEN_URL,
      getContexts: vi.fn(async (): Promise<unknown[]> => []),
      createDocument: vi.fn(async () => {}),
      closeDocument: vi.fn(async () => {}),
    };
    const documents = createChromeOffscreenDocuments(deps);
    await expect(documents.hasDocument()).resolves.toBe(false);
    expect(deps.getContexts).toHaveBeenCalledWith({
      contextTypes: ['OFFSCREEN_DOCUMENT'],
      documentUrls: [OFFSCREEN_URL],
    });
    deps.getContexts.mockResolvedValueOnce([{ contextType: 'OFFSCREEN_DOCUMENT' }]);
    await expect(documents.hasDocument()).resolves.toBe(true);
  });

  it('creates with the exact offscreen config and closes', async () => {
    const deps = {
      getDocumentUrl: () => OFFSCREEN_URL,
      getContexts: vi.fn(async () => [] as unknown[]),
      createDocument: vi.fn(async (_options: unknown) => {}),
      closeDocument: vi.fn(async () => {}),
    };
    const documents = createChromeOffscreenDocuments(deps);
    await documents.createDocument();
    expect(deps.createDocument).toHaveBeenCalledWith({
      url: OFFSCREEN_URL,
      reasons: ['WORKERS', 'BLOBS'],
      justification: 'Convert media to GIF locally',
    });
    await documents.closeDocument();
    expect(deps.closeDocument).toHaveBeenCalledTimes(1);
  });
});
```

- [ ] **Step 2: Run the test and confirm it fails**

Run: `npx vitest run tests/unit/background-offscreen.test.ts`
Expected: FAIL — cannot resolve `../../lib/background/offscreen` and `../../lib/background/chrome-host`.

- [ ] **Step 3: Implement `lib/background/offscreen.ts`**

Implement the signatures from the Interfaces block with the current behavior from `entrypoints/background.ts`:

- `ensureOffscreen`: if `hasDocument()` is false, call `createDocument()`; if create throws, re-check `hasDocument()` (a failure to check counts as false) and rethrow the original error only when still absent. Then poll `queryStatus()` until non-null or `now() >= deadline`, using default `readyTimeoutMs = OFFSCREEN_READY_TIMEOUT_MS`, `readyPollMs = OFFSCREEN_READY_POLL_MS`, `now = Date.now`, `wait = delay`. On timeout throw `new Error('The conversion engine did not start in time. Please try again.')`.
- `closeOffscreen`: call `hasDocument()` (catching errors as "exists"); return if absent. Call `closeDocument()`; on error return if `isMissingOffscreenError(error)` or a re-check shows no document (check errors count as still existing), otherwise rethrow the original error.
- `getOffscreenStatus`: `getOffscreenProbe({ hasDocument: () => deps.documents.hasDocument(), queryStatus: () => deps.queryStatus() })`.
- `createQueryOffscreenStatus(sendMessage)`: catches send errors to `null`, returns `response` only when `isOffscreenStatus(response)`, otherwise `null`.

- [ ] **Step 4: Implement `lib/background/chrome-host.ts`**

`createChromeOffscreenDocuments(deps)` returns an `OffscreenDocuments`:
- `hasDocument`: `deps.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'], documentUrls: [deps.getDocumentUrl()] }).length > 0`.
- `createDocument`: `deps.createDocument({ url: deps.getDocumentUrl(), reasons: ['WORKERS', 'BLOBS'], justification: 'Convert media to GIF locally' })`.
- `closeDocument`: `deps.closeDocument()`.

- [ ] **Step 5: Rewire `entrypoints/background.ts` to use the helpers**

Replace the inline `hasOffscreenDocument`, `queryOffscreenStatus`, `ensureOffscreen`, `closeOffscreen`, and `getOffscreenStatus` functions with:

```ts
const offscreenUrl = browser.runtime.getURL(OFFSCREEN_PATH);
const documents = createChromeOffscreenDocuments({
  getDocumentUrl: () => offscreenUrl,
  getContexts: (filter) => chrome.runtime.getContexts(filter),
  createDocument: (options) => chrome.offscreen.createDocument(options),
  closeDocument: () => chrome.offscreen.closeDocument(),
});
const queryStatus = createQueryOffscreenStatus((message) => browser.runtime.sendMessage(message));
const offscreen = createOffscreenLifecycle({ documents, queryStatus });
```

Pass `ensureOffscreen: offscreen.ensureOffscreen`, `closeOffscreen: offscreen.closeOffscreen`, and `getOffscreenStatus: offscreen.getOffscreenStatus` to the coordinator deps, pass `{ offscreenUrl }` to `createBackgroundController`, and keep the existing `runOffscreen`, download, and badge wiring unchanged. Remove now-unused imports.

- [ ] **Step 6: Verify the refactor**

Run: `npm run compile && npx vitest run tests/unit/background-offscreen.test.ts && npm test && npm run build && npm run verify:manifest`
Expected: compile clean; new tests pass; full suite passes; build and Chrome manifest guard pass.

- [ ] **Step 7: Commit**

```bash
git add lib/background/offscreen.ts lib/background/chrome-host.ts tests/unit/background-offscreen.test.ts entrypoints/background.ts
git commit -m "refactor: extract offscreen document lifecycle"
```

---

### Task 2: Firefox hidden-iframe document host and badge API resolver

**Files:**
- Create: `lib/background/firefox-host.ts`
- Create: `lib/background/action.ts`
- Create: `tests/unit/background-firefox.test.ts`
- Create: `tests/unit/background-action.test.ts`

**Interfaces:**
- Consumes: `OffscreenDocuments` from `lib/background/offscreen.ts`; `BadgeApi` from `lib/background/chrome.ts`.
- Produces:
  - `createFirefoxOffscreenDocuments(doc: Document, offscreenUrl: string): OffscreenDocuments`
  - `resolveActionApi(action: BadgeApi | undefined, browserAction: BadgeApi | undefined): BadgeApi`

- [ ] **Step 1: Write failing tests in `tests/unit/background-firefox.test.ts`**

```ts
import { describe, expect, it } from 'vitest';
import { createFirefoxOffscreenDocuments } from '../../lib/background/firefox-host';

const URL = 'moz-extension://test/offscreen.html';

function backgroundDoc(): Document {
  return document.implementation.createHTMLDocument('background');
}

describe('createFirefoxOffscreenDocuments', () => {
  it('creates one hidden same-extension iframe and reports it present', async () => {
    const doc = backgroundDoc();
    const documents = createFirefoxOffscreenDocuments(doc, URL);
    await expect(documents.hasDocument()).resolves.toBe(false);

    await documents.createDocument();
    const frames = doc.querySelectorAll('iframe');
    expect(frames).toHaveLength(1);
    const frame = frames[0] as HTMLIFrameElement;
    expect(frame.getAttribute('src')).toBe(URL);
    expect(frame.style.display).toBe('none');
    expect(frame.getAttribute('aria-hidden')).toBe('true');
    expect(frame.tabIndex).toBe(-1);
    await expect(documents.hasDocument()).resolves.toBe(true);

    await documents.createDocument();
    expect(doc.querySelectorAll('iframe')).toHaveLength(1);
  });

  it('closes idempotently and creates a fresh iframe after close or removal', async () => {
    const doc = backgroundDoc();
    const documents = createFirefoxOffscreenDocuments(doc, URL);

    await documents.createDocument();
    await documents.closeDocument();
    expect(doc.querySelectorAll('iframe')).toHaveLength(0);
    await expect(documents.hasDocument()).resolves.toBe(false);
    await documents.closeDocument();

    await documents.createDocument();
    const first = doc.querySelector('iframe') as HTMLIFrameElement;
    first.remove();
    await expect(documents.hasDocument()).resolves.toBe(false);
    await documents.createDocument();
    expect(doc.querySelectorAll('iframe')).toHaveLength(1);
    expect(doc.querySelector('iframe')).not.toBe(first);
  });
});
```

- [ ] **Step 2: Write failing tests in `tests/unit/background-action.test.ts`**

```ts
import { describe, expect, it, vi } from 'vitest';
import { resolveActionApi } from '../../lib/background/action';
import type { BadgeApi } from '../../lib/background/chrome';

function api(): BadgeApi {
  return {
    setBadgeText: vi.fn(async () => {}),
    setBadgeBackgroundColor: vi.fn(async () => {}),
  };
}

describe('resolveActionApi', () => {
  it('prefers action when both APIs exist', () => {
    const action = api();
    const browserAction = api();
    expect(resolveActionApi(action, browserAction)).toBe(action);
  });

  it('falls back to browserAction for Firefox MV2', () => {
    const browserAction = api();
    expect(resolveActionApi(undefined, browserAction)).toBe(browserAction);
  });

  it('returns a no-op API when neither exists', () => {
    const resolved = resolveActionApi(undefined, undefined);
    expect(() => {
      void resolved.setBadgeText({ text: 'x' });
      void resolved.setBadgeBackgroundColor?.({ color: '#000000' });
    }).not.toThrow();
  });
});
```

- [ ] **Step 3: Run the tests and confirm they fail**

Run: `npx vitest run tests/unit/background-firefox.test.ts tests/unit/background-action.test.ts`
Expected: FAIL — modules do not exist.

- [ ] **Step 4: Implement `lib/background/firefox-host.ts`**

Keep one module-level `HTMLIFrameElement | null` per returned host.
- `connectedFrame`: returns the stored frame only when `frame.isConnected`; otherwise clears it and returns null.
- `hasDocument`: `connectedFrame() !== null`.
- `createDocument`: no-op when a connected frame exists. Otherwise create `doc.createElement('iframe')`, set `src = offscreenUrl`, `style.display = 'none'`, `setAttribute('aria-hidden', 'true')`, `tabIndex = -1`, append to `doc.body ?? doc.documentElement`, and store it.
- `closeDocument`: capture and clear the stored frame, then call `remove()` if it is connected; safe when already closed.

- [ ] **Step 5: Implement `lib/background/action.ts`**

`resolveActionApi` returns `action ?? browserAction`, or a module-level no-op `BadgeApi` whose `setBadgeText` is a no-op and whose `setBadgeBackgroundColor` is a no-op when both are undefined.

- [ ] **Step 6: Verify**

Run: `npm run compile && npx vitest run tests/unit/background-firefox.test.ts tests/unit/background-action.test.ts && npm test`
Expected: new tests pass; full suite passes.

- [ ] **Step 7: Commit**

```bash
git add lib/background/firefox-host.ts lib/background/action.ts tests/unit/background-firefox.test.ts tests/unit/background-action.test.ts
git commit -m "feat: add Firefox iframe host and badge resolver"
```

---

### Task 3: Firefox MV2 manifest branch, build target, and manifest guard

**Files:**
- Modify: `wxt.config.ts`
- Modify: `package.json`
- Modify: `scripts/verify-manifest.mjs`

**Interfaces:**
- Consumes: `defineConfig` WXT manifest function env `{ browser }`.
- Produces: `npm run build:firefox` → `.output/firefox-mv2`; `npm run verify:manifest:firefox` → `node scripts/verify-manifest.mjs --firefox`.

- [ ] **Step 1: Update `wxt.config.ts` to generate platform-specific manifests**

Use one manifest function and exact shared values:
- `ICONS = { 16: 'icon/16.png', 32: 'icon/32.png', 48: 'icon/48.png', 96: 'icon/96.png', 128: 'icon/128.png' }`.
- `HOSTS` = the six existing X/Twitter/video.twimg.com/pbs.twimg.com patterns plus `http://127.0.0.1/*` only when `e2e` is true.
- `CSP = "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'; worker-src 'self';"`.
- Shared fields: `name: 'PryGif'`, `description: 'Save an X post video or GIF as a ready-to-share GIF.'`, `content_security_policy: { extension_pages: CSP }`.
- Chrome branch (`browser !== 'firefox'`) adds `permissions: ['storage', 'downloads', 'offscreen']`, `host_permissions: HOSTS`, `minimum_chrome_version: '123'`, and `action: { default_title: 'PryGif', default_icon: ICONS }` — the same manifest as before.
- Firefox branch adds `permissions: ['storage', 'downloads']`, `host_permissions: HOSTS`, `browser_specific_settings: { gecko: { id: 'prygif@ltwt226.github.io', strict_min_version: '128.0', data_collection_permissions: { required: ['none'] } } }`, and `browser_action: { default_title: 'PryGif', default_icon: ICONS }`. Set `browser_action` explicitly (not `action`) so WXT's MV2 popup-entry merge keeps the title/icon map; WXT converts `host_permissions` into MV2 `permissions` and converts CSP to the MV2 string. Do not set `minimum_chrome_version` or `offscreen` for Firefox.

- [ ] **Step 2: Add the Firefox build script and build both targets**

Add `"build:firefox": "node scripts/prepare-assets.mjs && wxt build -b firefox"` to `package.json` scripts. Run `npm run build:firefox` and inspect `.output/firefox-mv2/manifest.json` (for example with a Node one-liner). Expected: exit 0; `manifest_version` 2; `browser_action.default_icon` has all five sizes and `default_popup` is `popup.html`; `background` has `scripts: ['background.js']` and `persistent: true`; `permissions` contains `storage`, `downloads`, and the six host patterns but not `offscreen`; `browser_specific_settings.gecko` matches the values above; `content_security_policy` is the CSP string; `content_scripts` includes hook `world: "MAIN"` and relay isolated; no `minimum_chrome_version`, `action`, or `host_permissions`.

- [ ] **Step 3: Extend `scripts/verify-manifest.mjs` for both targets and add the verify script**

Parse target with `const isFirefox = process.argv.includes('--firefox');`; use `.output/firefox-mv2` and `.output/chrome-mv3` respectively. Keep all existing Chrome assertions byte-for-byte in the Chrome branch (MV3 keys, action, service worker, minimum version, host permissions, CSP object). Share common helpers/checks: manifest parse, `name === 'PryGif'`, version equals `package.json`, icon maps, content-script checks (same two entries, matches, timing, MAIN hook, isolated relay, one JS file each, no CSS), required non-empty runtime files (`background.js`, `popup.html`, `offscreen.html`, `theme-boot.js`, `gifsicle-worker.js`, all six `ffmpeg/*` files), no `bridge.html`/`bridge.js`, no `__PRYGIF_E2E__` in JS/HTML, and no `127.0.0.1` in either `host_permissions` (Chrome) or `permissions` (Firefox).

Add Firefox assertions that fail closed:
- `manifest_version === 2`; exact top-level key set `manifest_version`, `name`, `description`, `version`, `icons`, `permissions`, `browser_specific_settings`, `browser_action`, `background`, `content_security_policy`, `content_scripts`.
- `browser_action.default_popup === 'popup.html'`, `browser_action.default_title === 'PryGif'`, and `checkIconMap('browser_action.default_icon', ...)`.
- `background.scripts` equals `['background.js']` with no other script entries, `background.persistent === true`, and no `background.service_worker`.
- `permissions` equals as a set `['storage', 'downloads', ...six host patterns]`; no `host_permissions` key.
- `browser_specific_settings.gecko.id === 'prygif@ltwt226.github.io'`, `strict_min_version === '128.0'`, `data_collection_permissions.required` equals `['none']`, and no `update_url`.
- `content_security_policy === "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'; worker-src 'self';"`.
- Missing manifest message names the target build command (`npm run build:firefox` for Firefox, `npm run build` for Chrome).

Add `"verify:manifest:firefox": "node scripts/verify-manifest.mjs --firefox"` to `package.json` scripts.

- [ ] **Step 4: Verify both manifests and units**

Run:
`npm run compile && npm test && npm run build && npm run verify:manifest && npm run verify:manifest:firefox`
Expected: compile and tests pass; Chrome `manifest OK`; Firefox `manifest OK`.

- [ ] **Step 5: Commit**

```bash
git add wxt.config.ts package.json scripts/verify-manifest.mjs
git commit -m "feat: add Firefox MV2 manifest target and guard"
```

---

### Task 4: Wire Firefox persistent background and host selection

**Files:**
- Modify: `entrypoints/background.ts`

**Interfaces:**
- Consumes: `createOffscreenLifecycle`, `createQueryOffscreenStatus` (Task 1), `createChromeOffscreenDocuments` (Task 1), `createFirefoxOffscreenDocuments`, `resolveActionApi` (Task 2), `OFFSCREEN_PATH`, `createBadgeController`, `waitForDownloadWith` from `lib/background/chrome.ts`.
- Produces: production Chrome and Firefox background entrypoints; Firefox manifest background stays persistent.

- [ ] **Step 1: Update `entrypoints/background.ts`**

Change the background definition to `defineBackground({ persistent: { firefox: true }, main() { ... } })`. Inside `main()`:
- Compute `offscreenUrl = browser.runtime.getURL(OFFSCREEN_PATH)`.
- Select documents with `import.meta.env.FIREFOX`: if true, `createFirefoxOffscreenDocuments(document, offscreenUrl)`; otherwise `createChromeOffscreenDocuments({ getDocumentUrl: () => offscreenUrl, getContexts: (filter) => chrome.runtime.getContexts(filter), createDocument: (options) => chrome.offscreen.createDocument(options), closeDocument: () => chrome.offscreen.closeDocument() })`.
- Create `queryStatus = createQueryOffscreenStatus((message) => browser.runtime.sendMessage(message))` and `offscreen = createOffscreenLifecycle({ documents, queryStatus })`.
- Replace badge wiring with `createBadgeController(resolveActionApi(browser.action, browser.browserAction))`; if TypeScript rejects raw API objects against `BadgeApi`, adapt at this call site without changing the helper signatures.
- Keep `runOffscreen` (message with job id, media, `resolveJobConversion(job)`), `startDownload`, `waitForDownload`, `showDownload`, coordinator construction, controller `{ offscreenUrl }`, and the runtime message listener unchanged.
- Firefox must never call `chrome.offscreen`/`chrome.runtime.getContexts`; Chrome must never call the Firefox DOM host.

- [ ] **Step 2: Verify both builds**

Run:
`npm run compile && npm test && npm run build && npm run verify:manifest && npm run build:firefox && npm run verify:manifest:firefox`
Expected: all pass; `.output/chrome-mv3/manifest.json` still has `background.service_worker`; `.output/firefox-mv2/manifest.json` has `background.persistent: true` and `background.scripts: ['background.js']`.

- [ ] **Step 3: Commit**

```bash
git add entrypoints/background.ts
git commit -m "feat: run Firefox conversion from persistent background"
```

---

### Task 5: Firefox release packaging, version 0.6.0, and CI

**Files:**
- Modify: `scripts/package-release.mjs`
- Modify: `package.json`
- Modify: `package-lock.json` (via `npm version`)
- Modify: `.github/workflows/ci.yml`

**Interfaces:**
- Consumes: existing `scripts/package-release.mjs` zip builder, `fflate`, both verified production outputs.
- Produces: `npm run package:firefox` → `release/prygif-<version>-firefox.zip`; `npm run package:all` → both release zips; CI runs both on Ubuntu.

- [ ] **Step 1: Parameterize `scripts/package-release.mjs`**

Read `const isFirefox = process.argv.includes('--firefox');`; set `buildDir` to `.output/firefox-mv2` for Firefox and `.output/chrome-mv3` otherwise. Output filename is `release/prygif-${version}.zip` for Chrome (unchanged) and `release/prygif-${version}-firefox.zip` for Firefox. Keep the existing version-match, `manifest.json` presence, E2E artifact checks, `BUNDLED_REPO_FILES`, sorted archive, fixed `ARCHIVE_MTIME`, and size/SHA-256 output. Extend the `127.0.0.1` rejection to scan `manifest.permissions` as well as `manifest.host_permissions` (string entries). Error messages should name the matching build command (`npm run build` vs `npm run build:firefox`).

- [ ] **Step 2: Add package scripts**

Add to `package.json` scripts:
- `"package:firefox": "npm run build:firefox && npm run verify:manifest:firefox && node scripts/package-release.mjs --firefox"`
- `"package:all": "npm run package && npm run package:firefox"`

Leave existing `package` and `verify:manifest` behavior unchanged.

- [ ] **Step 3: Bump the single version to 0.6.0**

Run: `npm version 0.6.0 --no-git-tag-version` (use `npm.cmd` in PowerShell if needed).
Expected: `package.json` and `package-lock.json` both show `0.6.0`; no git tag or commit is created.

- [ ] **Step 4: Update Ubuntu CI to exercise both targets**

In `.github/workflows/ci.yml`, replace the final `- run: npm run package` with `- run: npm run package:all`. Keep `npm ci`, `npm run compile`, and `npm test` as they are.

- [ ] **Step 5: Run both packages and inspect the Firefox zip**

Run: `npm run package:all`
Expected: compile/builds/guards pass; writes `release/prygif-0.6.0.zip` and `release/prygif-0.6.0-firefox.zip`; both `.output/chrome-mv3` and `.output/firefox-mv2` remain production builds.
Inspect `release/prygif-0.6.0-firefox.zip` (e.g. with `node -e` using `fflate.unzipSync`): root `manifest.json` has `version: "0.6.0"`, `manifest_version: 2`, no `offscreen` permission, no `127.0.0.1`; archive contains `background.js`, `popup.html`, `offscreen.html`, `theme-boot.js`, `gifsicle-worker.js`, all six `ffmpeg/*` files, icons, both content scripts, `INSTALL.md`, `LICENSE`, `THIRD_PARTY_NOTICES.md`, and `licenses/*.txt`; no `bridge.html`/`bridge.js`. Confirm the Chrome zip name/layout is unchanged.

- [ ] **Step 6: Commit**

```bash
git add scripts/package-release.mjs package.json package-lock.json .github/workflows/ci.yml
git commit -m "feat: package Firefox extension and bump to 0.6.0"
```

---

### Task 6: Docs, decisions, and handbook updates

**Files:**
- Modify: `docs/decisions.md`
- Modify: `README.md`
- Modify: `INSTALL.md`
- Modify: `CONTRIBUTING.md`
- Modify: `AGENTS.md`
- Modify: `docs/agent.md`

- [ ] **Step 1: Add the decision-log entry**

Prepend a `## 2027-01-02: Firefox desktop support (Windows + Linux), version 0.6.0` entry covering: Firefox 128+ from the same source/version; Firefox MV2 build with persistent background page + hidden `offscreen.html` iframe reusing the offscreen protocol and cancel-by-removal; Chrome MV3 offscreen path unchanged; single version 0.6.0; artifacts `prygif-<version>.zip`, `prygif-<version>-firefox.zip`, signed `prygif-<version>-firefox.xpi`; add-on ID `prygif@ltwt226.github.io`; manual unlisted AMO signing with source archive, no credentials in repo/CI, no `update_url`/auto-update; documented/tested Windows + Linux (macOS not claimed); Ubuntu CI builds/packages both; Windows+Linux Firefox manual smoke recorded honestly. State that this supersedes the prior Brave-only/Windows-only/other-browsers-deferred guardrails for Firefox while keeping no other sites/browsers, store listing, auto-update, remote service, or separate version. Do not edit historical entries.

- [ ] **Step 2: Update public docs**

- `README.md`: Install section explains both the Chromium/Brave unpacked zip (`prygif-<version>.zip`, Chromium 123+) and the signed Firefox `.xpi` (`prygif-<version>-firefox.xpi`, Firefox 128+ on Windows/Linux); remove "It does not run in Firefox"; keep Safari unsupported; link INSTALL and latest release. Update the privacy/permissions table/notes so Chromium's `offscreen` permission is described as Chromium-only and Firefox runs conversion in a hidden local document without that permission; keep host access rows.
- `INSTALL.md`: Requirements become Brave desktop (primary, Windows) or Chromium 123+, and Firefox desktop 128+ on Windows or Linux; Node not needed; Firefox supported, Safari not. Split install steps into **Brave / Chromium** (existing unpacked steps) and **Firefox** (download the signed `.xpi` from the latest release, open with Firefox / drag into Firefox, click **Add**, accept the permissions prompt, refresh open X tabs). Updating: Chromium steps unchanged; Firefox installs the next signed `.xpi` over the existing add-on, keeping settings (no auto-update). Uninstall: Firefox removes from `about:addons`. Keep troubleshooting, add a Firefox row for the signed XPI/update and note Show in folder opens the default file manager on Linux. Update More links.
- `CONTRIBUTING.md`: Mention Firefox 128+ (Windows/Linux) alongside Chromium 123+; add `npm run build:firefox`, `npm run verify:manifest:firefox`, `npm run package:firefox`, `npm run package:all` to the command block; describe loading `.output/firefox-mv2` temporarily via `about:debugging` → This Firefox → Load Temporary Add-on → `manifest.json`; note no automated Firefox E2E yet and point to the manual smoke checklist. Update release packaging: `npm run package:all`, artifacts, manual unlisted AMO signing steps (create free AMO account/API credentials; upload `release/prygif-<version>-firefox.zip` as an unlisted version; source archive via `git archive --format=zip --prefix=prygif-<version>-source/ -o release/prygif-<version>-firefox-source.zip HEAD` with build instructions `npm ci && npm run build:firefox`; download signed `prygif-<version>-firefox.xpi`; attach it with `release/prygif-<version>.zip` to the GitHub release). Note: if AMO rejects bundled docs in the upload, submit an extension-only zip and publish the docs alongside; never commit credentials.

- [ ] **Step 3: Update agent docs**

- `AGENTS.md`: Add Firefox desktop (Windows/Linux) to project state, target/scope wording (toolbar icon on X in the browser, Downloads folder), layout (`lib/background/offscreen.ts`, `chrome-host.ts`, `firefox-host.ts`, `action.ts`), commands (`build:firefox`, `verify:manifest:firefox`, `package:firefox`, `package:all`), release/packaging details (two artifacts, unlisted AMO signing, source archive, add-on ID, no credentials/auto-update), and guardrails: Firefox is MV2 128+ persistent background + hidden iframe reusing offscreen protocol (do not switch to an MV3 event-page host or change offscreen flow without a new decision); single version 0.6.0; Linux uses the same build/no OS-specific runtime code; Ubuntu CI builds both; manual Firefox smoke required before claiming support verified. Update docs list to include `docs/superpowers/specs/2027-01-02-firefox-support-design.md` and `docs/superpowers/plans/2027-01-02-firefox-support.md`.
- `docs/agent.md`: Update "Last updated", current state/version 0.6.0, automated-check counts from the actual `npm test`/`npm run test:e2e` output (currently 25 files/546 tests before new tests; add the new test files and counts), release/checks, browser support, architecture map (Chrome MV3 offscreen vs Firefox MV2 persistent background + hidden iframe), key files, decisions table rows (delivery shape, stack, runtime floor, trigger/session/saving browser wording, new Firefox row), commands/build matrix, known Linux verification limits, and a Firefox manual smoke checklist with the items in the spec. Record real-Firefox/Linux smoke status honestly as pending or passed (Task 7 updates after runs). Historical version notes stay; append 0.6.0.

- [ ] **Step 4: Verify docs and commit**

Check links/command references and `git diff --check`. Run `npm run compile && npm test` to capture final counts for `docs/agent.md` if changed. Commit:

```bash
git add docs/decisions.md README.md INSTALL.md CONTRIBUTING.md AGENTS.md docs/agent.md
git commit -m "docs: document Firefox and Linux support"
```

---

### Task 7: Final verification and real-Firefox smoke

**Files:**
- Modify: `docs/agent.md` only to record actual smoke/verification status (if needed).

- [ ] **Step 1: Run automated checks**

Run: `npm run compile && npm test`
Expected: compile clean; all Vitest tests pass.
Ensure the fixture is cached (run `npm run fixtures:e2e` if `tests/fixtures/.cache/sample-360.mp4` is missing), then run `npm run test:e2e`.
Expected: Playwright 12/12 against installed Brave.
Finish with `npm run package:all`.
Expected: both production builds and manifest guards pass; `release/prygif-0.6.0.zip` and `release/prygif-0.6.0-firefox.zip` regenerated; `.output/chrome-mv3` and `.output/firefox-mv2` are production builds (no E2E bridge/localhost).

- [ ] **Step 2: Real-Firefox manual smoke (required before claiming Firefox verified)**

With Firefox 128+ available (Windows first; repeat on Linux VM when ready), load `.output/firefox-mv2` temporarily via `about:debugging` → This Firefox → Load Temporary Add-on → `manifest.json` (or install the signed XPI when available):
- Open a logged-in X post; popup reads extraction; grab a regular video and an X "GIF" post; true GIF lands in Downloads as `prygif-YYYY-MM-DD_HH-MM-SS.gif`; Show in folder works.
- Multi-media picker; >60 s warning + Grab anyway; presets/settings snapshots; close popup mid-job and reopen (job continues); Cancel during converting and during optimizing (stops, nothing saved, new grab works); error copy; Dismiss; toolbar badge busy/done/error/idle; appearance/themes/settings/restore defaults.
- Confirm the hidden iframe in the persistent background answers status/run messages, no console errors, no duplicate/stale iframe after completion/cancel/failure, and removing it terminates the workers.
- If hidden-iframe messaging fails in real Firefox, stop and report: switch to the documented Worker-based conversion host fallback before shipping. If Firefox rejects iframe-created blob downloads, report and switch to returning bytes from the offscreen host to create the blob in the background. Do not mark the task complete on a failing smoke.
- If the owner's AMO credentials are available, upload `release/prygif-0.6.0-firefox.zip` as an unlisted version with the source archive and confirm the signed `.xpi` installs on regular Firefox and updates in place preserving settings. AMO validation is also the gate for the Firefox CSP and bundled docs: if it rejects `worker-src`, drop that directive from the Firefox-only CSP and update the Firefox guard (the spec's approved fallback); if it rejects bundled docs, use the extension-only upload described in `CONTRIBUTING.md`. Otherwise record AMO signing/install as a pending release step.

Record what actually ran in `docs/agent.md` (Windows/Linux, Firefox version, passed/failed/pending). If no Firefox or Linux VM is available, state the checklist is pending and do not claim Firefox/Linux browser verification; automated Ubuntu CI build/package still covers the Linux build path.

- [ ] **Step 3: Commit any status updates**

```bash
git add docs/agent.md
git commit -m "docs: record Firefox verification status"
```
