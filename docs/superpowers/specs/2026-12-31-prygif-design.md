# PryGif design

- **Date:** 2026-12-31
- **Status:** Approved (2026-12-31)
- **Name:** PryGif
- **Target:** Brave on desktop (Windows), Manifest V3 Chromium extension

## 1. Intent

PryGif replaces a manual multi-site workflow for saving media from an X post. Instead of opening a third-party downloader, choosing a quality there, uploading the file to Ezgif, downloading a GIF, and sometimes running a separate optimizer, the user opens a post in X, clicks the PryGif icon in Brave's toolbar, confirms, and gets a ready-to-share `.gif` in Downloads.

The project exists to remove site hopping, manual uploads, and dependence on third-party services. Everything happens locally in the browser. PryGif uses mature media engines—FFmpeg and gifsicle—rather than a hand-written GIF encoder, and does not upload anything to a server.

## 2. Goals, non-goals, anti-goals

### Goals

- One obvious action on a focused X post: click the toolbar icon, confirm in the popup, receive a GIF.
- Let the user cancel an active conversion so a slow, unwanted, or stuck job never traps PryGif.
- Produce a true `.gif` for both regular video posts and X "GIF" posts (which X serves as silent looping MP4s).
- Download the highest-quality MP4 variant X offers for the selected media.
- Offer three zero-config quality presets: **Match source** (default, capped at 1080p), **Balanced** (≤720p short side, ≤15 fps), and **Compact** (≤480p short side, ≤15 fps).
- Apply exactly one light optimization pass per finished GIF: gifsicle `-O2 --lossy=30`.
- Save automatically to Brave's Downloads folder as `prygif-YYYY-MM-DD_HH-MM-SS.gif` (local time); save only the GIF.
- Show clear progress and a result with filename, actual size, and "Show in folder"; the job continues if the popup closes.
- Work one job at a time, with job records modeled so a queue can be added later without redesign.
- Keep all processing local, with no login flow, no remote code, and no paid or hosted services.

### Non-goals for v1

- Other sites, other browsers, or non-desktop platforms.
- Downloading only the original MP4 or saving both the source video and the GIF.
- Custom resolution, frame-rate, palette, or encoder settings.
- Pre-conversion size estimates or a pre-set size target.
- A hard ~8 MB cap, repeated recompression, or a target-size search.
- History browser, gallery, library manager, batch mode, queue UI, or keyboard shortcuts.
- Per-post buttons or any other UI injected into X.
- Login flows, credential storage, or bypassing X's access controls.
- Long-video trimming/cropping. PryGif converts the full clip or fails with a clear message.
- System notifications.

### Anti-goals

- Do not silently truncate a long video or silently change the chosen preset.
- Do not fake progress with percentages or make up file-size estimates.
- Do not require a companion app/helper or any server-side processing.
- Do not ship remote-loaded scripts, WASM, or workers; the extension must work offline once the page and media are available.
- Do not make the user choose among encoder micro-settings to get a good GIF.

## 3. Constraints and assumptions

- **Delivery shape:** a pure Brave extension; local, in-browser conversion. No helper, desktop app, or remote service (recorded in `decisions.md`).
- **User/session:** the user is logged in to X in Brave. PryGif uses whatever the active page/session can see and play. Public, logged-in-only, age-restricted, and follower-only/protected posts are treated the same: if the post's media is visible/playable, it can be grabbed; otherwise the popup reports that no media could be found or accessed. No bypassing.
- **Media scope:** the focal post only, identified by the status ID in the page URL. Photos, replies, and quoted posts are excluded. If the focal post itself contains multiple videos/X GIFs, the popup offers a picker.
- **Size/time expectations:** clips are usually a few seconds and the user accepts waiting. A 4.5 s, 704×1248 video produced a 31.1 MB GIF in ~30.5 s during the spike; a 10 s 1080p60 stress clip produced 609 MB in ~6 m 43 s. Match source can therefore produce very large files; this is accepted for now. Balanced/Compact are intended for smaller/faster results.
- **Runtime:** Chromium Manifest V3 as supported by the installed Brave (159+ observed). WXT 0.21 requires Node 22+ for development; Node is installed on the user's machine for future implementation work.
- **Spike facts the design builds on:**
  - Focal-post extraction from captured page data worked on real logged-in X pages (an X "GIF" post and a video post) while ignoring quoted/recommended media.
  - The one-pass `split` + `palettegen` + `paletteuse` filter graph ran out of memory on a 10 s 1080p source. A two-pass palette workflow succeeded.
  - gifsicle `-O2 --lossy=30` was ~3× faster than `-O3` for ~0.9% larger output on the same test.
  - The downloads API must be called from the background service worker; the offscreen document creates the final GIF and hands over a Blob URL.

## 4. Approaches considered

| Approach | What it is | Trade-offs | Decision |
|---|---|---|---|
| **A. Pure extension, WASM engines** | WXT + TypeScript + React; FFmpeg.wasm converts in two passes; gifsicle.wasm optimizes; heavy work runs in an offscreen document. | Easiest to install and share; no helper. Slower than native tools and memory-bound. Validated on the user's Brave for short real posts. | **Chosen.** |
| B. Extension + local helper | Same popup; native FFmpeg/gifsicle run in a local process. | Faster and better for long/large clips, but requires installing and running a second component and complicates sharing. Not needed for the user's few-second clips. | Rejected for v1; still a possible future upgrade if browser limits become painful. |
| C. Hybrid browser pipeline | Browser-native decode (WebCodecs) → gifski.wasm encode → gifsicle.wasm optimize. | Potentially faster/smaller engine payload than FFmpeg.wasm with excellent colors, but needs custom frame/timing code and gifski's browser build is less proven. | Rejected for v1; keep gifski as an optional future encoder upgrade. |
| D. Remote conversion service | Upload media to a server that converts it. | Best raw performance, but recreates the privacy, reliability, and dependency problems the project removes. | Rejected. |

Approach A also includes the extension shell: **TypeScript, WXT, and a React popup** (recorded in `decisions.md`), with the extension's own UI only—no UI injected into X. The feasibility spike validated Approach A on the user's machine and drove the two-pass and `-O2` refinements recorded in `decisions.md`.

## 5. User experience

### 5.1 Supported page and activation

PryGif does nothing until the user clicks its toolbar icon. There are no injected buttons, no right-click menu items, and no page-level modifications.

A URL is an eligible focused post when:

- the hostname, ignoring a leading `www.` and case, is `x.com` or `twitter.com`; and
- the path matches a single-post route: `/<first>/status/<digits>` or `/i/web/status/<digits>`, optionally followed by a single trailing slash or an expanded-media suffix `/video/<n>` or `/photo/<n>`. Query and hash are ignored.

All other pages (home feed, profiles, search, notifications, `/status/<id>/analytics`, etc.) are unsupported. The toolbar popup still opens there and shows **"Open a focused X post first."** It does not extract media or offer Grab. If a job is active or a last job exists, the compact job card is still shown there so the user can monitor progress or see the outcome; no media action is available.

### 5.2 Popup flow on an eligible post

1. **Reading the post.** The popup validates the active tab URL, derives the status ID, and asks the page relay for media belonging to that exact status ID. The popup shows **"Reading the post…"** while it waits. The relay checks whether the focal status has actually been seen in the page's loaded data:
   - If the status was seen and has usable video/X GIF media, it returns that immediately.
   - If the status was seen but has no usable video/X GIF (for example, a photos-only post), it returns "seen, no usable media" immediately.
   - If the status has not been seen yet (for example, the user clicked the icon while X was still loading the post), the relay waits for a late-arrival notification from the hook for a bounded time (initial 5 s, tunable). It stops waiting as soon as the status arrives.
2. **No media / extraction problems.**
   - If the status was seen and has no usable video/X GIF: **"No video or GIF found in this post."** No Grab button.
   - If the wait times out before the status is seen: **"PryGif couldn't read this post yet. Wait for the post to finish loading, then open PryGif again."** No Grab button. This is distinct from a confirmed no-media post.
   - If the relay cannot be reached (for example, the extension was just installed/reloaded and the tab has not been reloaded): explain that PryGif could not read the page and tell the user to reload the post once and try again. Show no Grab button.
   - If the MAIN-world capture hook did not initialize, use the same reload guidance.
3. **Media selection.**
   - **One video/X GIF:** show a one-line summary (type, duration if known, dimensions, and the selected highest-quality variant) with no picker.
   - **More than one:** show a radio list of only the focal post's video/X GIF items, each with a small thumbnail (when available), type, duration, and dimensions. The first item is selected initially. Thumbnail failure must not block selection; show a neutral placeholder.
   - Photos are never shown. When no duration is available from metadata, omit it rather than inventing one.
4. **Quality preset selector.** Three choices, with short labels:
   - **Match source** (default): source frame rate; scale down only to stay within 1080p ("shorter side ≤1080 px").
   - **Balanced:** shorter side ≤720 px; frame rate ≤15 fps.
   - **Compact:** shorter side ≤480 px; frame rate ≤15 fps.

   All presets scale down only and never upscale. No custom fields and no size estimates. The chosen preset is saved locally immediately and restored the next time the popup opens.
5. **Long-clip warning.** If the selected item's known duration exceeds a tunable threshold (initial 60 s), show the duration and warn that the GIF will be very large and that conversion may be slow or fail. The primary button changes from **"Grab as GIF"** to **"Grab anyway"**. There is no automatic trim and no hard duration cap. If duration is unknown, do not warn.
6. **Busy state.** If a job is already active, the primary action is disabled and the popup explains: **"PryGif is still working on the previous GIF."** The job progress card is shown; the preset selector may still display the remembered choice. One grab at a time in v1.
7. **Start.** Pressing the button sends the selected media item and preset to the background worker. The popup switches to the job progress card.
8. **Progress.** The card shows plain stages without fake percentages: **"Converting…"** (covers fetching + conversion), then **"Optimizing…"**, plus a note that closing the popup will not cancel the job. The toolbar icon shows a busy badge. While the job is fetching, converting, or optimizing, the card also shows a small **Cancel** button. Clicking it immediately stops the job (terminating the conversion workers), marks it cancelled (shown as "Stopped"), clears the busy state, and saves no file. Cancel is not offered once the download has started.
9. **Completion.** The card shows **"Saved to Downloads"**, the saved filename, the actual file size, and a **"Show in folder"** button. It stays visible until the user dismisses it (or starts another job, which replaces it) and is restored if the popup is reopened later. Older result cards are not kept or stacked. No timing diagnostics appear in the product UI (those were spike-only).
10. **Failure.** The card shows **"Couldn't create this GIF"** with a plain reason and suggestion (for example, try a smaller preset, or try again). A terminal job can be dismissed. The Grab button remains available for a new attempt; there are no automatic retries in v1.
11. **Cancelled.** After Cancel, the card shows **"Stopped"** with a Dismiss action. No file was saved, and the Grab button is available again immediately.

### 5.3 Last job behavior

- Jobs are stored newest-first. The popup shows the active job if one exists, otherwise the most recent job (done, failed, or cancelled) as a compact card.
- Dismissing a terminal job removes it from the stored list and clears the badge if it belonged to that job; it never deletes any downloaded file.
- There is no job history list, search, or gallery. Storage retains all non-terminal job records plus only the newest terminal job: a new job/result replaces the previous terminal notification instead of stacking it, and dismissing the latest result never resurfaces an older one.

### 5.4 Popup wireframe (text)

```text
PryGif  v<version>                          [local only]
──────────────────────────────────────────────────────
@handle                             status 1234567890

Found 1 video/GIF item                  [from page data]
┌──────────────────────────────────────────────────┐
│ (•) X GIF · 3.5 s · 480×382                      │
│     MP4 · 480×382 · highest quality selected     │
└──────────────────────────────────────────────────┘

Quality
(•) Match source   source fps · ≤1080p short side
( ) Balanced       ≤720p · ≤15 fps
( ) Compact        ≤480p · ≤15 fps

[ Grab as GIF ]   (or "Grab anyway" after a long-clip warning)

CURRENT JOB
Converting… / Optimizing…            [ Cancel ]        (active)
Saved to Downloads · filename · size [ Show in folder ]
Dismiss
```

The exact visual styling is left to the builder; the states, labels, and one-primary-action structure above are the design. The header shows the extension version (`v<version>`, read from the built manifest) next to PryGif so the loaded build is easy to identify.

## 6. Architecture

### 6.1 Contexts

```text
X page (x.com / twitter.com)
  ├─ MAIN-world hook (document_start): captures X GraphQL/API responses,
  │    extracts media by status ID into a page-memory cache
  └─ ISOLATED-world relay (document_start): answers popup queries,
       forwards window.postMessage to/from the MAIN hook

Extension
  ├─ Popup (React): validates active tab, selects media + preset, starts jobs,
  │    renders progress/result; no heavy work, no conversion
  ├─ Background service worker: owns job records, preset preference, queue
  │    dispatch, one-active enforcement, badge, downloads, reconcile, Show in folder
  └─ Offscreen document (created per job): runs FFmpeg.wasm (two passes) and
       gifsicle WASM, fetches source media, produces the final GIF Blob URL
```

### 6.2 Page-side extraction

**MAIN-world hook** (`document_start`, matched on the `x.com` and `twitter.com` origins including `www.`):

- Wraps `window.fetch` and `XMLHttpRequest` to observe responses for X GraphQL/API JSON endpoints. It also scans same-page JSON state (`script[type="application/json"]`, `__INITIAL_STATE__`) at DOM ready as a secondary source.
- Recursively walks response JSON with a visited-object guard and node limit. For any tweet-like object with media, it resolves the tweet's numeric status ID from `rest_id`, `legacy.id_str`/`id`, or the newer base64 `id` encoding of `Tweet:<id>`; reads media from `media_entities2`, `legacy.extended_entities.media`, `extended_entities.media`, or `legacy.entities.media`; and normalizes only `video` and `animated_gif` media.
- Each media item keeps: media ID, kind (`video`/`animated_gif`), duration (ms), original width/height, thumbnail URL, and MP4 variants. Only `content_type === "video/mp4"` variants are kept; HLS/other entries are ignored. Variant URLs must be HTTPS on `video.twimg.com` (or a subdomain); anything else is discarded. Variants are sorted by bitrate descending (bitrate 0 allowed for X GIFs), then pixel area descending, then original order. Thumbnail URLs must be HTTPS on `pbs.twimg.com`.
- The cache is keyed by status ID, so quoted tweets and replies are captured only under their own IDs and never merged into the focal tweet. Duplicate sightings merge variants without duplicating items. The cache is bounded (suggested 250 entries, oldest evicted).
- The hook also records when it has ingested a tweet object for a status even if that tweet has no usable video/X GIF, and emits a late-arrival notification whenever a previously unseen status appears. This lets the relay distinguish "seen, no usable media" from "not loaded/captured yet."
- Responds to a relay query by posting the cached entry for the requested status ID, including whether the status was seen and whether it has usable media. It does not guess from "first video on the page."

**ISOLATED-world relay** (content script, `document_start`):

- Receives an extraction request from the popup for a status ID and queries the MAIN hook over `window.postMessage`. If the status is not yet seen, it waits for a late-arrival notification from the hook up to the bounded wait (initial 5 s), then responds with one of: media found; status seen with no usable media; status not seen before timeout; hook missing/unavailable. It also returns capture count/cache keys for diagnostics only.
- No UI is injected and no extension APIs are exposed to the page. The DOM fallback used during the spike is diagnostics-only and not a product extraction path.

### 6.3 Popup

- React UI rendered in a ~380 px wide popup. State: active tab/post, extraction phase/result, selected media index, remembered preset, latest job record(s), transient error messages.
- Reads the remembered preset from storage; changing the selector sends a typed preference message to the background, which persists it; starts jobs via a typed message to the background; listens to `storage.onChanged` (or receives pushed state updates) so progress and completion render live.
- While an active job is displayed and the popup is open, it sends a lightweight reconcile nudge every ~3 s so a crashed offscreen document cannot leave a stale progress card.
- While the active job is fetching/converting/optimizing, the popup shows a small **Cancel** button that sends `CANCEL_JOB(jobId)`; it is hidden during saving and for terminal jobs.
- Does no media fetching or conversion. Closing the popup does not send any cancel signal.
- Uses accessible semantic controls (`role="radiogroup"`/native radios, real buttons, visible focus states, text labels, an `aria-live="polite"` status region for progress/completion/failure).

### 6.4 Background service worker

Responsibilities:

- **Storage ownership:** preset preference, job records, active job pointer/queue dispatch. All writes go through the background worker.
- **Job creation:** validates a grab request (no current non-terminal job in v1, non-empty media with MP4 variants, known preset, valid status ID), creates a job record in `queued`, and calls `dispatchNextJob()`.
- **Dispatch:** selects the next `queued` job only when no job is active; ensures the offscreen document exists, marks the job `fetching`, and sends it the run command. (In v1 this is always the only job.)
- **Progress/result handling:** updates the job record when the offscreen document reports `converting`, `optimizing`, result-ready, or failure; updates the toolbar badge. Messages are correlated by job ID and must be safe to receive more than once.
- **Offscreen status queries:** the background can ask the offscreen document for its status (`idle`, or active job ID + phase `running`/`result-ready` + result data). The offscreen document keeps a result-ready job and its Blob URL until the worker confirms save completion/failure or explicitly releases it.
- **Download/save flow (idempotent):** on a result, the worker sets state `saving` and persists it before calling `chrome.downloads.download({url: blobUrl, filename, conflictAction: "uniquify", saveAs: false})`. It persists the returned `downloadId` immediately, before waiting for completion. It then waits for completion, records the saved name/size, marks `done`, updates the badge, releases the Blob URL, and closes the offscreen document. If a result is re-delivered (or found by reconciliation) for a job that already has a `downloadId`, the worker never calls `downloads.download` again; it only resumes waiting on that download ID.
- **Show in folder / dismiss:** `chrome.downloads.show(downloadId)`; dismiss removes a terminal job from storage.
- **Cancel active job:** on `CANCEL_JOB(jobId)` for the active job while it is `queued`, `fetching`, `converting`, or `optimizing`, the worker closes the offscreen document (terminating its workers), ignores any late messages for that job ID, marks the job `cancelled` with `finishedAt`, clears the badge, and persists. No download is issued. Cancel is refused while `saving` (the download has already started). If the offscreen document is already gone, the job is still marked cancelled. Cancellation leaves the worker idle and able to accept a new grab immediately.
- **Reconciliation after worker restart, popup open, or popup poll:** the worker queries the offscreen status and reconciles every non-terminal record:
  - **Matching live offscreen job** (`running` or `result-ready`): reattach; never fail a healthy job just because the worker restarted. If `result-ready`, enter the idempotent save flow.
  - **Record is `saving` with a persisted `downloadId`:** do not save again; check `downloads.search({id})`. If complete, mark `done` and clean up; if in progress, resume waiting; if interrupted, mark a save error and clean up.
  - **Record is `saving` without a persisted `downloadId`:** the worker died during or just before the download call. Mark a save error ("Save was interrupted; try again") rather than risk a duplicate download.
  - **No matching live offscreen job** (document absent, idle, or running a different job): mark the record failed as interrupted, release/close the stale offscreen document only if it is not running the matched job, and set the error badge.
  - **Record is `queued` with nothing active:** call `dispatchNextJob()`.
- **Crash detection:** while the popup is open with an active job, it triggers a lightweight background reconcile roughly every few seconds; the background queries the offscreen document and applies the rules above. If the offscreen document has died or disappeared, the job is marked failed as interrupted and the busy state/badge are cleared. If the popup is closed, the next popup open or worker startup performs the same reconciliation.
- **One-active enforcement:** `startJob` refuses when any non-terminal job exists and returns a "busy" response with the active job so the popup can show its progress.

The service worker must not host conversion, long fetches, or Blob-retention logic; it remains a thin coordinator that can be suspended and restarted without losing job state.

### 6.5 Offscreen document and conversion pipeline

- Created on demand by the background worker (permitted reasons: workers + blobs) for the active job, and closed after the job finishes (download complete, failure, or cancellation) so memory is released between jobs. Closing the offscreen document terminates its workers. One job runs at a time, so a fresh offscreen document per job is the simplest memory hygiene model and gives a clean start/stop boundary for a future queue. The document answers a status query from the worker (`idle`, or active job ID + phase `running`/`result-ready` + result data) and keeps its result/Blob URL until the worker confirms the download finished or failed, or explicitly releases it.
- Loads locally bundled FFmpeg.wasm single-thread core and the locally bundled gifsicle worker. No CDN, no remote scripts, no remote WASM. Extension CSP: `script-src 'self' 'wasm-unsafe-eval'; object-src 'self'; worker-src 'self'`. Workers are loaded from extension-packaged files rather than Blob URLs.
- Runs the stages below and reports stage/result/error messages to the background worker. All stage work is wrapped so errors become a failed job rather than silence.

#### Source selection and fetch

1. Choose the best MP4 variant from the selected media item: highest bitrate first; tie-break by pixel area (from variant dimensions or URL path dimensions), then original order. For X GIFs there is typically a single MP4 variant with bitrate 0.
2. Fetch that URL in the offscreen document (`fetch` with extension host permission for `video.twimg.com`). Validate response `ok`, non-empty body, and URL/protocol/host again before fetching. Save the bytes as the job's input.
3. No retries are required in v1; a failed fetch is reported as a source download failure.

#### Probe metadata

Before applying preset limits, determine source width, height, duration, and frame rate. Preferred method: run a metadata-only FFmpeg input probe (for example `ffmpeg -i input.mp4` with no output) and parse the input stream log; the spike showed FFmpeg reports dimensions, duration, and fps reliably even for an X GIF MP4 whose HTMLVideoElement duration came back 0. X page metadata and HTMLVideoElement probing are fallbacks. If a preset needs a frame-rate cap and the rate truly cannot be determined, fail with a clear error rather than guessing wrong or duplicating frames.

#### Presets and scaling

| Preset | Short-side cap | FPS cap | Default |
|---|---|---|---|
| Match source | 1080 px | none (source fps) | yes |
| Balanced | 720 px | 15 fps | no |
| Compact | 480 px | 15 fps | no |

- Short side = `min(width, height)`. If the source short side exceeds the cap, scale proportionally so the short side equals the cap; preserve aspect ratio, never upscale. If it is already at or below the cap, do not add a scale filter.
- Apply an fps filter only when the source fps exceeds the preset's cap (Balanced/Compact); otherwise preserve the source timing. Match source never adds an fps cap. The 1080p ceiling applies to every preset.
- No size targets or iterative passes; the preset output is deterministic for a given source and preset.

#### Two-pass GIF conversion (FFmpeg.wasm)

Use the two-pass workflow that passed the 1080p stress test:

1. **Palette pass:** write the source into FFmpeg's virtual FS; generate a single palette PNG:
   `ffmpeg -y -i input.mp4 -vf "<fps?>,<scale?>,palettegen=stats_mode=diff" -frames:v 1 -update 1 palette.png`
   (optional filters are omitted when not applicable; builder verifies the palette muxer flags produce a clean single image without warnings).
2. **GIF pass:**
   `ffmpeg -y -i input.mp4 -i palette.png -lavfi "[0:v]<fps?>,<scale?>[x];[x][1:v]paletteuse=dither=sierra2_4a" -loop 0 -an out-raw.gif`
   Use a `null` filter when neither fps nor scale applies. Output loops forever and has no audio.
3. Read `out-raw.gif`; delete the input, palette, and intermediate GIF from the FFmpeg FS when done (including on failure where possible).

The single-pass `split`/`palettegen`/`paletteuse` graph is prohibited: it OOMed at 1080p in the spike.

#### Optimization (gifsicle WASM)

- Run exactly one pass: `gifsicle -O2 --lossy=30 in.gif -o out.gif`.
- Do not use `-O3` (much slower for negligible gain) and do not re-run optimization to chase a size. `--lossy=30` is the settled value within the recorded 15–30 range.
- Pass the GIF bytes to the gifsicle wrapper as an `ArrayBuffer` (the spike found the wrapper silently hangs on a typed-array view).
- Wrap the final bytes in a `Blob` (`image/gif`) and create a `blob:` URL for the background worker to download. Keep the offscreen document alive until the background confirms the download finished (or failed), then revoke the URL and close the document.

#### Pipeline outputs

The result message to the background carries: job ID, Blob URL, final byte count, output width/height, source/raw sizes, media kind, duration, and any stage timings/log tail for diagnostics. Product UI shows only the filename and actual byte size from this data; timings and logs stay out of the main UI.

### 6.6 Job model and storage

Use `chrome.storage.local` (suggested keys, builder may refine names):

- `prygif.lastPreset`: `PresetId` (default `match-source`).
- `prygif.jobs`: array of `JobRecord`, newest first, all non-terminal jobs plus only the newest terminal job (the latest result notification).
- A short schema version on stored data for future migrations.

```ts
type PresetId = "match-source" | "balanced" | "compact";
type JobState =
  | "queued" | "fetching" | "converting" | "optimizing" | "saving" // non-terminal
  | "done" | "error" | "cancelled";                                  // terminal

interface MediaVariant {
  url: string;                 // https://video.twimg.com/... .mp4
  bitrate: number;             // 0 allowed (X GIFs)
  width?: number; height?: number;
  contentType: "video/mp4";
}

interface MediaItem {
  id?: string;
  kind: "video" | "animated_gif";
  durationMs?: number;
  width?: number; height?: number;
  thumbnailUrl?: string;       // https://pbs.twimg.com/...
  variants: MediaVariant[];    // normalized, best-first
}

interface JobRecord {
  id: string;                  // crypto.randomUUID()
  schemaVersion: 1;
  statusId: string;
  preset: PresetId;
  media: MediaItem;            // the selected item/job input
  state: JobState;
  createdAt: number; updatedAt: number;
  startedAt?: number; finishedAt?: number;
  filename: string;            // timestamp name, generated at creation
  downloadId?: number;         // persisted immediately after downloads.download starts
  savedName?: string;
  result?: {
    bytes: number;             // final GIF bytes
    outputWidth?: number; outputHeight?: number;
    rawGifBytes?: number; durationSec?: number;
  };
  error?: { code: string; message: string };
}
```

**State machine:**

```text
queued → fetching → converting → optimizing → saving → done
   └────────── any non-terminal state ──────────→ error
   └── queued | fetching | converting | optimizing ──→ cancelled   (not saving)
```

- "Converting…" in the popup covers `fetching` and `converting`; "Optimizing…" covers `optimizing`; `saving` is normally too short to need its own label.
- **One active job v1:** the background starts a job only when no non-terminal job exists. `dispatchNextJob()` is written generically (pick the oldest `queued` job when idle) so a future queue only needs to allow creating jobs while another is active and adding queue UI. The offscreen document still executes one job at a time.
- **Reconcile:** on worker startup, popup open, and the popup's periodic nudge while a job is active, run the ownership/reattach protocol in §6.4: matched live offscreen jobs are reattached; matched `result-ready` jobs enter the idempotent save flow; `saving` jobs with a persisted `downloadId` resume waiting without saving again; `saving` jobs without one fail as interrupted; non-terminal jobs without a matching owner fail as interrupted. Badge and busy state are corrected.
- **Preset memory:** changing the selector persists immediately in `prygif.lastPreset`; starting a job snapshots the preset into the job record. A future queue uses the snapshot, not the current selector.
- **Dismiss:** removes a terminal job from `prygif.jobs`; if it was the last job, the badge returns to idle. Download files are untouched.
- **Cancel:** allowed while the job is `queued`, `fetching`, `converting`, or `optimizing`; not while `saving` (a download has already started). Cancelling closes the offscreen document (terminating its workers), marks the job `cancelled`, ignores late offscreen messages for that job ID, clears the busy state/badge, and returns the worker to idle. Cancelled jobs are terminal and dismissable like errors; no file is saved.
- **Failure cleanup:** mark job `error`, set badge `!`, close the offscreen document if it exists, leave prior jobs/privacy intact.

### 6.7 Saving

- Filename is generated when the job is created using local time: `prygif-YYYY-MM-DD_HH-MM-SS.gif` (24-hour clock, zero-padded, e.g. `prygif-2026-12-31_14-05-32.gif`).
- Saving uses the browser downloads API from the background worker with `filename`, `saveAs: false`, and `conflictAction: "uniquify"`; if a filename conflict occurs (for example two jobs finishing in the same second via a future queue), the browser appends its usual suffix. If Brave is configured to prompt for a save location, that browser behavior still applies.
- Only the finished `.gif` is saved: no source video, no sidecar/metadata files, no subfolder, no library database.
- "Show in folder" invokes the downloads API's show action for the saved download ID; if the browser no longer knows that download, show a plain message/dismiss action rather than failing silently.

### 6.8 Badge behavior

- Active job: `…` badge with an accent color.
- Done: `✓` badge in green, clearing after a short time (suggested ~15 s) or when a new job starts/dismisses.
- Error: `!` badge in red, persisting until the job is dismissed or a new job starts.
- Cancelled: badge cleared (idle); the popup's last-job card shows "Stopped".
- Badge state is global because v1 allows only one active job. Popup/badge state are derived from the same job storage; the popup remains the source of truth for details.

## 7. Errors, edge cases, and failure behavior

- **Unsupported URL:** scope notice only; no extraction, no Grab.
- **Content script unreachable / hook not installed:** explain the reload-once requirement; do not silently retry indefinitely.
- **No media for status (status seen):** clear "No video or GIF found in this post" state; no Grab. (If the post has only photos, this is the same state.)
- **Status not captured yet (popup clicked before X loaded the post):** the relay waits up to its bounded time while the popup shows "Reading the post…"; if the status still hasn't appeared, show the "couldn't read this post yet" message rather than claiming there is no media. A photos-only post reports no media only once its status has actually been seen.
- **HLS-only or non-MP4 media:** treated as no usable media (the product requires downloadable MP4 variants). If a tweet has multiple video/GIF items and only some have MP4 variants, list only the usable ones.
- **Missing media metadata:** omit unknown duration/dimensions in labels; metadata probe fills what it can. Long-video warning only applies when duration is known.
- **Source fetch failure:** job fails with a download-error message; source untouched; no auto-retry in v1.
- **FFmpeg decode/convert failure (unsupported codec, OOM, exit code):** job fails with a plain message suggesting a smaller preset/retry; offscreen resources cleaned up.
- **Gifsicle failure / empty output:** job fails as an optimization error; no partial download is saved.
- **Download/save failure:** job fails as a save error; no file is claimed as saved; the popup shows the failure and keeps Grab available.
- **Popup closed/tab switched:** job continues; reopening the popup or revisiting later shows the live or final job card. (The offscreen document and persisted job records are independent of the popup.)
- **Service worker suspended/restarted mid-job:** job state is in storage; the worker re-queries the offscreen document and follows the reattach/result-ready/save rules in §6.4. A healthy job keeps running; only records without a matching live owner fail as interrupted.
- **Offscreen document crashes or disappears:** the popup's periodic reconcile (or the next popup open/worker startup) detects the missing owner, marks the job failed as interrupted, clears the busy state, and sets the error badge.
- **Active job is slow, unwanted, or hangs without error:** the user presses **Cancel** on the active job card. The worker closes the offscreen document (terminating FFmpeg/gifsicle), marks the job `cancelled`, ignores any late messages, clears busy/badge, and saves no file. Grab is immediately available again. Cancel is not offered once saving has started.
- **Multiple media / X GIF:** picker lists only focal post videos/X GIFs; animated_gif outputs are true GIFs through the same pipeline.
- **Long videos:** warn over the tunable 60 s threshold; proceed only on explicit "Grab anyway"; never truncate.
- **Browser memory limits:** two-pass palette + one offscreen document per job reduce risk and release memory; very large inputs can still fail, which is reported as a failed job rather than hanging the UI.

## 8. Security, privacy, permissions, licensing

### Permissions and host access

- `permissions`: `storage`, `downloads`, `offscreen`.
- `host_permissions`: `https://x.com/*`, `https://www.x.com/*`, `https://twitter.com/*`, `https://www.twitter.com/*`, `https://video.twimg.com/*`, `https://pbs.twimg.com/*`.
- Content scripts match those four X origins (apex plus explicit `www.`) at `document_start` (MAIN hook + isolated relay). The explicit `www.` entries are required because the accepted URL rule includes `www.`; do not widen to all `*.x.com`/`*.twitter.com` subdomains.
- No `tabs`, `webRequest`, `cookies`, `scripting`, `notifications`, `<all_urls>`, clipboard, or history permissions. Host permissions already let `tabs.query({active, currentWindow})` expose the URL on supported X tabs; unsupported tabs lack a usable URL and render the scope notice.
- Extension pages CSP: `script-src 'self' 'wasm-unsafe-eval'; object-src 'self'; worker-src 'self'`. All JS/WASM/workers are packaged locally and version-pinned; no CDN or remotely hosted code. (If thumbnails need an explicit `img-src`, allow only `https://pbs.twimg.com`.)

### Privacy and safety

- No analytics, telemetry, accounts, remote backend, or uploads to third parties. The only network requests are X pages (already loaded by the user), media/thumbnails from X's `video.twimg.com`/`pbs.twimg.com`, and none else.
- No X passwords/cookies are read through extension APIs; extraction uses page data visible to the logged-in session. Local storage holds job metadata, preset preference, and download references only; media blobs are held in memory only for the active job.
- Treat X page data as untrusted: validate URLs against the exact X CDN hosts and HTTPS; render text/URLs via React/escaped text (no HTML injection); ignore malformed/oversized page structures gracefully; limit recursive traversal and cache size.
- No token/key/secret is needed or stored.

### Licensing note (before any public distribution)

- The FFmpeg core package is GPL-2.0-or-later; gifsicle is GPL-2.0 (the browser wrapper is MIT). Personal local use is unproblematic, but sharing the built extension publicly requires a licensing/source-availability review (likely making the extension source available and including notices). This is deferred until sharing is actually planned and is not a v1 functional blocker.

## 9. Testing and acceptance

### Automated tests (on implementation)

- **Unit tests (Vitest, jsdom or node environment):**
  - URL eligibility/normalization (`x.com`/`twitter.com`, `www.`, `/i/web/status/`, trailing slash, `/video/1` and `/photo/1` suffixes; rejects feed/profile/search/analytics/other hosts). A manifest test must assert content-script matches and host permissions cover every accepted origin, including `www.x.com` and `www.twitter.com`.
  - Extraction normalization: legacy `extended_entities` and newer `media_entities2` + base64 `Tweet:<id>` IDs; quote/reply isolation by status ID; animated_gif vs video; HLS filtering; domain validation; variant sorting/tie-breaks; multiple media; duplicate merging; cache bounds; the seen-status set for no-media tweets; late-arrival notifications; relay classification into media found / seen-no-media / not-seen-before-timeout / hook-missing.
  - Preset math: short-side cap, aspect-preserving dimensions, never upscaling, source-below-cap behavior, fps cap logic, 1080p ceiling for all presets.
  - Filename generation (local 24h timestamp, seconds, zero padding).
  - FFmpeg argument builder: two-pass palette commands, optional fps/scale filters, `palettegen=stats_mode=diff`, `paletteuse=dither=sierra2_4a`, `-loop 0`, `-an`; gifsicle `-O2 --lossy=30`; no single-pass graph.
  - Job state/reducer + dispatch: one active at a time, busy response, queue ordering function, dismiss, badge state, preset persistence.
  - Cancel rules: allowed for `queued`/`fetching`/`converting`/`optimizing`, refused for `saving`; cancellation closes the offscreen document, marks the job `cancelled`, ignores late progress/result messages for that job, clears busy/badge, and allows a new grab immediately; cancelling an already-gone offscreen document still succeeds.
  - Reconcile protocol: live matching offscreen job is reattached (not failed); `result-ready` enters the save flow; `saving` with a persisted `downloadId` resumes waiting without calling `downloads.download` again; `saving` without a `downloadId` fails as interrupted; missing/idle/different offscreen owner fails as interrupted and cleans up; `queued` with nothing active dispatches; crash/disappearing offscreen document is detected by the popup nudge/next open and clears busy state.
- **Browser/integration tests (Playwright, Chromium/Brave with unpacked extension):**
  - Page hook/relay extraction against synthetic X-like GraphQL fixture routes on `x.com` (including quoted and reply tweets), checking only the focal ID is returned. Real X is not used in automated CI.
  - Offscreen pipeline end-to-end on small local sample clips (short 360p/portrait clips to keep runs fast): job reaches done, a GIF is saved, output is GIF89a with expected dimensions/loop count and more than one frame; job messaging, badge, and file naming work. A slower 1080p smoke path can be run manually or in a longer job to guard the two-pass memory fix.
  - Cancellation end-to-end: start a slower sample conversion, press Cancel, verify the job becomes `cancelled`, the offscreen document closes, no file is saved, the busy state and badge clear, and a subsequent grab can start and finish.
  - Popup rendering/state tests with mocked browser APIs (all states: unsupported page, reload error, no media, not-loaded-yet timeout, single/multi picker, presets, long warning, busy, progress with Cancel, success, failure, cancelled).

### Manual smoke checklist (real logged-in Brave)

Run on X before calling the feature done: example X GIF post; a regular video post; a multi-video/GIF post; a no-media post; an unsupported feed/profile/search tab; a >60 s clip warning; each preset; closing the popup mid-job and reopening later; cancelling a running job and starting another; show in folder; failure handling (e.g., offline/source blocked). These require a real session and are not automated.

### Acceptance criteria

- On a supported focused post page in Brave, clicking the PryGif icon and confirming produces a valid infinitely looping `.gif` saved to Downloads as `prygif-YYYY-MM-DD_HH-MM-SS.gif`; the popup shows Saved to Downloads, the filename, actual size, and Show in folder.
- X "GIF" posts produce true GIFs; regular video posts pick the highest-bitrate MP4 variant; focal-post filtering ignores replies/quotes/photos.
- Presets implement the documented caps and defaults; Match source is default; preset choice persists; no estimates/custom controls exist.
- Long clips warn and remain untruncated unless the user proceeds; one job runs at a time; closing the popup does not cancel it; failures are reported and clear busy state.
- An active job can be cancelled before saving starts: it stops immediately, no file is saved, the busy state clears, and a new grab can begin. If the job is left alone and the offscreen document crashes or the worker restarts, the job either reattaches/resumes correctly or is reported as interrupted without leaving PryGif stuck.
- No extraction, media action, or injected UI on unsupported pages; no remote code/backends; permissions match the list above.
- Automated unit/integration tests pass; the manual smoke checklist passes for the core cases (X GIF, regular video, presets, popup close, no-media/unsupported).

## 10. What is left to the builder

Decided (do not change without a new decision): delivery shape, stack, extension context split, page-data extraction approach, focal-ID targeting, presets/caps, two-pass FFmpeg palette workflow with `stats_mode=diff` + `sierra2_4a` dithering + infinite loop + no audio, gifsicle `-O2 --lossy=30`, 1080p ceiling, filename/naming, Downloads-only output, feedback surfaces, one-job v1 with queue-ready dispatch, cancel active job (not during saving), worker-restart reattach protocol, extraction wait/late-arrival handling, no hard duration cap, permission set (including explicit `www.` hosts) and no remote code.

Left to the builder:

- Repository scaffolding and tooling (WXT config, TypeScript, React entrypoints, asset copy/generation for FFmpeg core/worker and gifsicle worker, scripts for dev/build/compile/test/e2e, lockfile, Node engine range, README/AGENTS command updates).
- Exact internal module APIs/file layout and storage key names/migration details (the schemas above are the contract to preserve).
- Reliable WXT wiring for MAIN-world vs isolated content scripts at `document_start`.
- Implementation of the metadata probe and log parsing (including FFmpeg palette muxer cleanup flags), error-code mapping and user-facing copy.
- Visual design/polish and accessibility details within the popup flow described above.
- Test fixtures, browser launch setup for integration tests, CI, and the manual real-X smoke pass.
- Implementation of the cancellation path end-to-end (popup button, `CANCEL_JOB` handling, offscreen closure, ignoring late messages, cancelled-job card) and the worker/offscreen status-query + reconcile plumbing.
- Validating Balanced/Compact behavior on real clips (their caps are fixed by decision; only bugs/edge cases found in validation are open).
- Any future work explicitly deferred: queue UI, gifski encoder, 8 MB size target, public-sharing license/packaging review, helper/desktop path.

## 11. Deferred / future

- Queue UI and batch grabs (job model already supports multiple records; `dispatchNextJob()` is the seam).
- gifski encoding if quality or speed goals change.
- Optional local helper if browser limits become unacceptable for the user's clips.
- Revisiting a size target (hard or best-effort) and size estimates only if sharing needs them; currently explicitly excluded.
- Public distribution/licensing review (FFmpeg core GPL-2.0-or-later; gifsicle GPL-2.0).
- Additional sites, browsers, editing (trim/crop), WebP/APNG, or metadata sidecars.
