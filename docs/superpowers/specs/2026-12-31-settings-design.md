# PryGif Settings Design

> **Status:** Approved by the user on 2026-12-31 ("Do it as you proposed").
> **Applies to:** v0.3.0.
> **Supersedes:** the fixed frame-rate and fixed lossy clauses of the 2026-12-31 "Three quality presets" and "Defer the ~8 MB size cap" decisions. The three preset buckets, fixed resolution caps, one optimization pass, and palette-vs-mode separation remain.

## Intent

Give PryGif one small Settings screen inside the popup for the choices that are safe and useful to change:

- which theme palette the popup uses;
- how strong the single gifsicle lossy pass is (15–30);
- the frame-rate cap applied by each of the three quality presets.

The product stays zero-config by default: a fresh install behaves exactly like v0.2.4.

## Goals

- Reach Settings from every popup state (supported post, unsupported page, loading, no media, active job) without adding a separate tab or extension options page.
- Keep light/dark mode (Appearance) independent from theme palette.
- Apply conversion changes to new grabs only; never alter an in-flight or completed job.
- Preserve existing defaults: Aubergine, lossy 30, fps caps Source / 15 / 15.
- Keep everything local. No new permissions, host permissions, CSP changes, or network calls.

## Non-goals

- Per-preset lossy values, resolution controls, custom preset names, extra presets, size targets, or pre-conversion size estimates.
- Editing a running job's settings.
- Download folder, filename, warning threshold, queue, batch, shortcut, or system-notification settings.
- New theme palettes. The picker uses the three palettes already catalogued in `docs/themes.md`.

## User-facing design

### Entry point and placement

- An icon-only **Settings** gear button sits at the far right of the popup header, after the existing three-option mode switch.
- The mode switch is renamed **Appearance** for accessibility and tooltips; its options are **Browser**, **Light**, and **Dark**. This reserves "Theme" for palettes.
- Header structure stays: title/version left, `LOCAL ONLY` badge centered, `[Appearance switch][Settings gear]` right. Column gap tightens and control widths are chosen so the badge stays centered and does not overlap either side at 380 px.
- Activating the gear opens a Settings screen inside the popup. The screen replaces the post summary and main grab/job content below the header. The header stays visible.
- While Settings is open the gear shows an active/toggled state (`aria-pressed="true"`) and closes Settings when activated again. A visible **Back** button at the top of Settings also closes it.
- Closing and reopening the popup always starts in the normal grab view, not Settings.
- Opening Settings never cancels or hides a running job permanently; Back reveals the current job card. Settings changes are allowed while a job is running.

### Settings screen layout

```text
[PryGif v0.3.0]    [LOCAL ONLY]    [🖥 ☀ ☾] [⚙]
──────────────────────────────────────────────
← Back   Settings

THEME
(•) Aubergine           ● ● ● ●
( ) Aubergine Neutral   ● ● ● ●
( ) Legacy Slate        ● ● ● ●
Light/dark mode stays in the header.

OPTIMIZATION
Lossy compression                         30
15 ─────────────────────────────────● 30
Cleaner ←──────────────────────────→ Smaller
Higher values make smaller files with more visible compression.

FRAME-RATE CAPS
Match source                     [ Source ▾ ]
Balanced                         [ 15 fps ▾ ]
Compact                          [ 15 fps ▾ ]
Caps only lower the frame rate.

[ Restore defaults ]
```

The screen should fit comfortably in the 380 px popup without horizontal overflow. Vertical scrolling is acceptable if needed.

### Theme palette picker

- Three native radio cards in order: **Aubergine** (`aubergine`, default), **Aubergine Neutral** (`aubergine-neutral`), **Legacy Slate** (`legacy-slate`).
- Each card shows the palette name and four decorative swatches (background, surface, accent, warning) rendered with that palette's real tokens and the current light/dark mode. Selecting a palette re-themes the whole popup immediately, including Settings itself.
- Selecting Aubergine Neutral or Legacy Slate stores `prygif.palette.v1` in popup-local Web Storage and sets `data-prygif-palette` on the root. Selecting Aubergine removes the key and attribute (default).
- Light/dark mode remains controlled only by the header Appearance switch (`prygif.theme.v1`, `data-prygif-theme`). The two axes compose independently: every palette supplies all 25 tokens as `light-dark(light, dark)` pairs.
- The pre-paint boot script reads both keys so the first paint uses the stored mode and palette.

### Conversion controls

- **Lossy compression:** one range input for all presets, min 15, max 30, step 1, default 30. The current value is visible, with Cleaner/Smaller end labels and a short hint explaining that higher is smaller with more visible compression.
- **Frame-rate caps:** one select per preset, defaulting to Match source = Source, Balanced = 15 fps, Compact = 15 fps. All three presets use the same choices, in this order: Source (no cap), 30 fps, 24 fps, 20 fps, 15 fps, 12 fps, 10 fps, 8 fps. Selecting Source means "use the source frame rate" (no fps filter). Caps only lower the frame rate; they never raise it.
- The main Quality selector reflects the saved caps immediately in its hints:
  - no cap: `source fps · ≤<N>p short side`
  - numeric cap: `≤<N>p · ≤<cap> fps`
  - Thus default hints are unchanged: `source fps · ≤1080p short side`, `≤720p · ≤15 fps`, `≤480p · ≤15 fps`. A Match source capped at 24 shows `≤1080p · ≤24 fps`.
- **Restore defaults** resets the theme palette and all conversion settings to defaults (Aubergine; lossy 30; caps Source / 15 / 15). It does not change the header Appearance mode. It is always enabled. If the conversion save fails, the normal save-failure behavior below applies; the palette part still resets in-session.

### Save behavior and errors

- Palette changes apply and save locally immediately; Web Storage failures keep the in-session result, matching the existing mode toggle.
- Conversion changes update the popup optimistically and are sent to the background as a full settings object.
- On success, storage-onChanged confirms the canonical value.
- On failure (message error, rejected send, or `{ok:false}`), only the latest settings request rolls the popup back to the last stored settings and shows `Could not save settings. Please try again.` inside Settings. Older failed requests are ignored so rapid slider changes cannot roll back a newer choice.
- Settings errors do not replace the main view's job/action error.

## Data model and persistence

### Conversion settings (`lib/settings.ts`)

```ts
interface ConversionSettings {
  lossy: number; // integer 15..30
  fpsCaps: Record<PresetId, number | null>; // null = source FPS; otherwise one of 30,24,20,15,12,10,8
}
```

- `SETTINGS_STORAGE_KEY = 'prygif.settings.v1'`.
- Stored shape: `{ version: 1, lossy, fpsCaps }`.
- Defaults: `{ lossy: 30, fpsCaps: { 'match-source': null, balanced: 15, compact: 15 } }`.
- `normalizeSettings` is tolerant per field for display/loading: invalid lossy → 30; invalid cap → that preset's default. `normalizeStoredSettings` first requires a record with `version: 1`, otherwise returns defaults.
- `isValidConversionSettings` is strict for writes: full object, integer lossy in range, and each preset cap is null or an allowed numeric option. The background rejects invalid writes with `The settings are invalid.`
- Background owns writes. `PRYGIF_SET_SETTINGS` carries the full `ConversionSettings`. The popup reads settings directly (like job state) but never writes `browser.storage.local`.
- `CoordinatorDeps` gains `loadSettings()` and `saveSettings(settings)`. `setSettings` validates, copies canonical values, and saves under the existing `stateGate`.
- `startJob` reads/normalizes the current settings and creates a conversion snapshot inside the same serialized `stateGate` section that creates the job. A concurrent settings write therefore lands either fully before or fully after the snapshot.

### Job conversion snapshot

```ts
interface ConversionSnapshot {
  maxShortSide: number; // 1080, 720, or 480 for new jobs
  maxFps: number | null; // resolved cap; null = source FPS
  lossy: number; // resolved 15..30
}
```

- `createConversionSnapshot(preset, settings)` resolves preset resolution limit + that preset's fps cap + lossy.
- `JobRecord` gains optional `conversion?: ConversionSnapshot` (schema version stays 1, additive). New jobs always carry it via a required `createJobRecord({ ..., conversion })` input.
- Persisted state validation accepts legacy jobs without `conversion` and rejects malformed values.
- Legacy/queued jobs without a snapshot fall back at dispatch to `createConversionSnapshot(job.preset, DEFAULT_SETTINGS)`; new jobs always use their snapshot.
- A job's snapshot never changes after creation. Changing settings during conversion affects only later jobs.

### Protocol and pipeline

- `PopupToBackground` gains `{ type: 'PRYGIF_SET_SETTINGS'; settings: ConversionSettings }`.
- `BackgroundToOffscreen` `PRYGIF_OFFSCREEN_RUN` replaces `preset` with `conversion: ConversionSnapshot`.
- Background `runOffscreen(job)` sends `job.conversion` or the legacy fallback snapshot.
- Offscreen validates the snapshot strictly and rejects invalid requests with `Invalid run request.` It no longer imports presets.
- `runConversionJob(media, conversion, onPhase)` and `optimizeGif(rawBytes, lossy)` use the snapshot directly.
- `lib/presets.ts` adds `computeOutputPlanForLimits(source, limits)` where `limits = { maxShortSide, maxFps }`; `computeOutputPlan(source, preset, fpsCap = default)` remains as a convenience wrapper. `formatPresetHint(preset, fpsCap)` is shared by the popup.
- `buildGifsicleCommand(input, output, lossy = 30)` emits `-O2 --lossy=<lossy> ...` and rejects values outside integer 15–30. Exactly one gifsicle pass remains.
- FFmpeg palette workflow, dithering, looping, downsample-only logic, and the 1080p ceiling are unchanged.

## Theme implementation

- Add palette metadata and storage helpers to `lib/theme.ts`: `THEME_PALETTES`, labels, `DEFAULT_THEME_PALETTE`, `PALETTE_STORAGE_KEY`, `PALETTE_ROOT_ATTRIBUTE`, normalize/read/save/apply helpers. `initializeTheme()` applies both mode and palette.
- `entrypoints/popup/style.css`:
  - Keep `:root` `color-scheme` and explicit mode overrides.
  - Define Aubergine tokens under `:root, [data-prygif-palette='aubergine']`, Aubergine Neutral under `[data-prygif-palette='aubergine-neutral']`, and Legacy Slate under `[data-prygif-palette='legacy-slate']`. Every block declares all 25 tokens.
  - The unscoped palette attribute selectors let each palette swatch strip apply a full token set as a nested element, while inheriting the current light/dark `color-scheme` from the root.
- `public/theme-boot.js` duplicates both storage reads and attributes for pre-paint application.
- `tests/unit/theme-palette.test.ts` parses all three complete palettes and enforces the existing contrast floors, hue guard, and token completeness per palette.

## Accessibility

- Settings gear and Back are real buttons with accessible names; minimum 24×24 targets.
- Palette choices are native radios inside a named group ("Theme"); focus ring uses the shared `:focus-visible` rules; swatches are `aria-hidden`.
- Lossy control is a labelled range input with visible output and description. FPS controls are native selects, each named by its preset label.
- Settings error is a `role="alert"`.
- All new surfaces use theme tokens from `entrypoints/popup/popup.css` (no hard-coded colors).

## Verification expectations

- Unit coverage for settings normalization/validation/defaults, snapshot creation, coordinator settings start/save/snapshot isolation, controller routing, preset limits/hints, lossy command, theme palette helpers/boot, all three palette token sets, SettingsView behavior, PopupView header/settings/dynamic hints, and App load/save/rollback/listening flows.
- Brave e2e: settings screen opens from the header on an unsupported page, palette selection + mode independence + persistence + restore defaults, no horizontal overflow, and header/badge geometry still holds with the gear. Pipeline e2e sends snapshots. Job-flow e2e sets custom settings, asserts the job snapshot, and confirms conversion succeeds.
- Full verification: compile, unit suite, E2E build + Playwright against installed Brave, then production build + manifest guard.

## Decisions recorded here

- All three presets, including Match source, accept an fps cap; defaults preserve old behavior.
- Source (uncapped) is available for every preset.
- Settings screen replaces popup body content; no options page or inline drawer.
- Restore defaults resets palette + conversion settings, leaving Appearance mode untouched.
- Settings writes go through the background owner; palette/mode stay in popup-local Web Storage.
- Conversion values are snapshotted onto each job; legacy jobs fall back to defaults.
