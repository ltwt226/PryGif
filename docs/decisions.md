# Decisions

Lightweight decision log. Newest first. Add an entry whenever a real choice is made, with the reason and what it rules out.

## 2026-12-31: Popup header wordmark — logo tile replaces the "P" (0.4.8)

- **The header's icon tile is the "P" of "PryGif".** The popup header renders `/icon/48.png` at 20 px to the left of the visible title `ryGif`, with a 2 px gap so the tile's P and the text read as one word. The logo is vertically centered on the heading; the version and `LOCAL ONLY` badge keep their previous placement. Reason: carry the new logo into the popup as the brand mark instead of repeating a text "P" beside it.
- **Accessibility:** the logo is decorative (`alt=""`, `aria-hidden="true"`); the `h1` has `aria-label="PryGif"` and its visible `ryGif` span is `aria-hidden`, so assistive tech (and the existing tests) still see the heading name `PryGif`. `tests/unit/popup-view.test.tsx` and the e2e layout test in `tests/e2e/theme.spec.ts` assert visible `ryGif`, heading name `PryGif`, a loaded logo left of the text with a gap of at most 3 px, and vertical centering on the title.
- **Version bumped 0.4.7 → 0.4.8** (patch; popup header presentation only). No permission, CSP, or logic changes.

## 2026-12-31: Toolbar action icon wired explicitly; icon generator script (0.4.7)

- **The toolbar action needs `action.default_icon`.** After 0.4.6, Brave's toolbar showed Chromium's generated letter placeholder (a gray square with "P") even though WXT had populated the manifest `icons` map from `public/icon/`. `wxt.config.ts` now sets `action.default_icon` to the same five files (`icon/{16,32,48,96,128}.png`), so the toolbar action shows the peeled-P icon. `scripts/verify-manifest.mjs` now fails unless both `icons` and `action.default_icon` list all five sizes and every referenced file exists in the build.
- **Icon generator: `npm run icons`.** `scripts/build-icons.mjs` renders `assets/icon.svg` to `public/icon/{16,32,48,96,128}.png` using the installed Brave via Playwright (transparent background, exact pixel sizes; `BRAVE_PATH` overrides the default Brave path; no Playwright browser download, matching the e2e convention). It does not run during `npm run build`; the rendered PNGs stay committed.
- **Version bumped 0.4.6 → 0.4.7** (patch; manifest action icon + dev script). No permission, CSP, or logic changes.

## 2026-12-31: Extension icon — peeled "P" monogram (0.4.6)

- **Concept: a peeled "P".** The Aubergine Neutral plum tile (`#74358f`) carries a bold violet-paper "P" (`#f6f3fa`, Aubergine Neutral's light background token) with its top-right shoulder cut and folded open in ink (`#1a1524`, the light ink token) — a pried/dog-eared corner on the initial. Three palette colors total (plum, paper, ink); no gradients, shadows, or outlines. The tile is fixed-color and mode-independent, so it reads on both light and dark toolbars.
- **A play-button-in-a-frame draft was rejected** for resembling YouTube; no play triangle is used. Alternatives drafted: P + play monogram (read as a generic play button at 16 px), plain P (clear but no "pry"), peeled square/sticker ("note" app feel, no tie to the name), open-frame peel, fanned frames + peel, and a curled corner (vanished at 16 px). The peeled P keeps an unmistakable "P" at 16 px, while the folded corner carries the name's pun at 32 px and up.
- **Sizes and wiring:** `public/icon/16.png`, `32.png`, `48.png`, `96.png`, `128.png`; WXT auto-discovers them and writes the manifest `icons` map (no config change; `action` keeps no separate `default_icon`). `assets/icon.svg` is the single 128-unit master for every size; no 16 px hint variant is needed. The PNGs are committed and were rendered manually with the installed Brave via Playwright; there is no build-time icon generator.
- **Version bumped 0.4.5 → 0.4.6** (patch, visual asset only). No permission, CSP, or logic changes.

## 2026-12-31: Full rename to the PryGif namespace (0.4.5)

- **All remaining old-name identifiers now use `prygif`.** Storage keys are `prygif.state.v1`, `prygif.settings.v1`, `prygif.theme.v1`, and `prygif.palette.v1`; runtime message types are `PRYGIF_*` (including `PRYGIF_EXTRACT`); CSS classes/tokens and data attributes are `.prygif-*`, `--prygif-*`, `data-prygif-theme`, and `data-prygif-palette`; content scripts are `entrypoints/prygif-hook.content.ts` and `entrypoints/prygif-relay.content.ts`; the page-hook channel is `prygif-page-hook` and its install flag is `prygif.pageHook.installed`; relay request IDs use a `prygif-` prefix; E2E flags are `PRYGIF_E2E`/`__PRYGIF_E2E__`; the E2E bridge uses `window.prygifBridge`; and saved GIFs are named `prygif-YYYY-MM-DD_HH-MM-SS.gif`. Docs, specs, plans, and tests were renamed to match, including `2026-12-31-prygif-design.md` and `2026-12-31-prygif-implementation.md`.
- **Clean cut, no migration.** Existing state/settings in `browser.storage.local` and theme/palette preferences in popup-local Web Storage stored under the pre-0.4.5 keys are not read or migrated; installs start from defaults after updating. This supersedes the "what stays" carve-out in the 0.4.2 rename entry. Reason: remove every old-name identifier from the codebase; the project is not published yet, so preserving old local data was not worth keeping legacy names.
- **Version bumped 0.4.4 → 0.4.5** (patch, rename). No permission, CSP, conversion, or job-lifecycle logic changed beyond identifiers and the saved-filename prefix.

## 2026-12-31: Compact preset default FPS cap changed to 12 (0.4.4)

- **Compact now defaults to 12 fps instead of 15.** `DEFAULT_FPS_CAPS.compact = 12` and `PRESETS.compact.maxFps = 12`; Balanced remains 15 and Match source remains Source. Fresh/default settings and `Restore defaults` use Source / 15 / 12, and Quality hints show `≤480p · ≤12 fps` for a default Compact preset. `computeOutputPlan` uses 12 when no explicit cap is passed for Compact. **Only the default changes** — Compact still accepts every existing choice in Settings (`Source`, `30`, `24`, `20`, `15`, `12`, `10`, `8`).
- **Scope and compatibility:** existing saved `prygif.settings.v1` values are not migrated (a user with saved Compact = 15 keeps 15 until they change it or hit Restore defaults), job snapshots remain untouched, and no storage schema, permission, or pipeline command format changes. Unit tests updated for defaults, snapshot/fallback, plan/hint output, Settings selects, popup hints, and the App payload; e2e `settings.spec.ts` now asserts Compact defaults to 12 and Restore defaults returns to Source / 15 / 12.
- **Version bumped 0.4.3 → 0.4.4** (patch, default behavior tweak).

## 2026-12-31: Media picker label "X GIF" shortened to "GIF" (0.4.3)

- **GIF media items now read `GIF` instead of `X GIF`.** `describeMediaItem` in `components/popup/MediaPicker.tsx` emits `GIF` for `animated_gif` items, matching the plain `Video` label for regular videos; duration, dimensions, and the best-variant line are unchanged. Reason: the extension is now PryGif and is dropping X-specific ties, so the label describes the media, not the source platform. Only UI copy and unit-test expectations changed; no data, storage, permission, or pipeline changes.
- **Version bumped 0.4.2 → 0.4.3** (patch, UI copy).

## 2026-12-31: Renamed extension to PryGif (0.4.2)

- **Extension name is now PryGif.** Replaced the original placeholder working title so the name no longer ties the product to X. Chosen after a name search; a quick scan found no Chrome Web Store listing for "PryGif"/"Pry Gif", no registered `prygif.com`/`.app`/`.dev`/`.io`/`.co`/`.gg` domain, no npm/PyPI package, no GitHub user/repo, no `@prygif` YouTube or Bluesky handle, and no exact trademark (nearest marks were unrelated: PREGIS, PREGIO, PROGIS, PRYMID). Not a legal clearance.
- **What changed:** manifest `name` and `action.default_title`, popup `<title>` and header `h1`, offscreen page title, user-facing popup/coordinator messages and console prefixes, the `verify-manifest.mjs` name guard, `package.json`/lockfile package name, unit tests, README, AGENTS.md, `docs/agent.md`, `docs/product-brief.md`, `docs/themes.md`, and the E2E bridge title. Version bumped 0.4.1 → 0.4.2 (patch, rename).
- **Initial scope:** the 0.4.2 rename changed only the visible name and package; internal identifiers stayed on the old namespace and the download prefix was left for a separate decision (superseded by the 0.4.5 full-namespace rename).
- **Header fit:** PryGif fits the 380 px header with ~50 px between the heading and the right-hand controls (the previous name had ~65 px); the existing 380 px e2e layout checks still pass.

## 2026-12-31: Settings title anchored to the right (0.4.1)

- **Settings heading moves to the right edge of its row.** `.prygif-settings-top` now uses `justify-content: space-between`, so the `Back` button stays anchored to the content's left edge and the `Settings` heading sits at the right edge, aligned with the popup header/content column (364px in the 380px popup). DOM order stays Back → Settings for keyboard/reading order; no logic, palette, layout-height, or storage changes.
- **Guarded in Brave e2e.** `settings.spec.ts` now asserts the Back button's left edge matches the header's left edge within 1px and the Settings title's right edge matches the header's right edge within 1px, while continuing the full Settings flow and 380×600 fit check.
- **Version bumped 0.4.0 → 0.4.1** (patch, visual alignment).

## 2026-12-31: OLED replaces Aubergine; Aubergine Neutral is the default; OLED only in dark mode (0.4.0)

- **Aubergine palette theme retired; OLED theme added.** Palette IDs are now `oled`, `aubergine-neutral` (default), `legacy-slate`; labels `OLED`, `Aubergine Neutral`, `Legacy Slate`. The old Aubergine CSS block and ID are gone; stored `'aubergine'` values normalize to `aubergine-neutral`. OLED dark tokens: bg `#000000`, surface `#0d0b12`, ink `#ece8f5`, muted `#a79fb9`, line `#2f283c`, line-strong `#6a5d83`, accent `#a67cc0`, accent-soft `#241732`, Berry warning unchanged, disabled bg `#1b1723`, primary ink `#000000`, secondary hover `#15121c`, thumbnail fills `#14111b`/`#191521`/`#0f0d15`; remaining dark tokens match Aubergine Neutral. Reason: replace the violet-tinted black theme with a true-black OLED canvas and keep Aubergine's violet accent family.
- **Aubergine Neutral is the default for both modes.** `DEFAULT_THEME_PALETTE = 'aubergine-neutral'`; fresh installs and Restore defaults show Aubergine Neutral in dark and light. OLED is an opt-in dark theme. This amends the proposed OLED-default design at the user's request.
- **OLED is visible only when the effective Appearance mode is dark.** Dark-mode Theme options are `[OLED, Aubergine Neutral, Legacy Slate]`; light mode offers only `[Aubergine Neutral, Legacy Slate]`. Browser mode follows `prefers-color-scheme` live. There is still one shared palette preference: Neutral and Legacy Slate apply to both modes; an OLED preference is resolved to `aubergine-neutral` in light mode, and switching back to dark restores OLED. OLED's CSS light column mirrors Aubergine Neutral's light tokens so the fallback is automatic and mode changes need no palette rewrite in the DOM. Settings listens to root `data-prygif-theme` mutations and `matchMedia` changes, resolves the checked radio per mode, and shows `OLED is available in dark mode.` in light mode (light mode has two theme cards, so Settings still fits 380×600).
- **Authoritative palette attribute + boot.** `data-prygif-palette` is now always set on the root after initialization/boot, including the default `aubergine-neutral`; `prygif.palette.v1` still stores only non-default choices (`oled`, `legacy-slate`). `theme-boot.js` always writes the palette attribute (stored non-default or default) before first paint. This fixes the latent case where returning to the default palette with a failing `localStorage.removeItem` reopened Settings on the stale stored palette. CSS default block is `:root, [data-prygif-palette='aubergine-neutral']`; `[data-prygif-palette='oled']` and `[data-prygif-palette='legacy-slate']` hold the other two. Preview swatches still use nested palette attributes.
- **Tests/docs/version.** Unit coverage for constants/default, normalize/read/save/apply, mode list/resolve helpers, boot script defaults and invalid values, OLED token fallbacks, all-palette contrast + hue guards, Settings dark/light/Browser lists, live mode changes, storage-failure remount for non-default and default, restore defaults. E2E covers default Neutral backgrounds, OLED selection + pure black, pinned Light fallback with OLED note, reload with pinned Dark + OLED, Legacy Slate shared across modes, lossy/FPS persistence, and Restore defaults resetting to Neutral. Version bumped 0.3.1 → 0.4.0 (minor, new theme + mode-aware palette list). No permissions, CSP, job, or conversion changes.

## 2026-12-31: Legacy Slate blue accent and left-aligned LOCAL ONLY badge (0.3.1)

- **Legacy Slate accent restored to the original v0.2.0 blue pair.** `--prygif-accent: light-dark(#0b63ce, #6cb6ff)` and `--prygif-accent-soft: light-dark(#e8f1fd, #15283d)` replace the orchid-plum pair that v0.2.1 introduced and v0.3.0 shipped. The other 23 Legacy Slate tokens stay unchanged (cool blue-grey neutrals, yellow warning, slate surfaces). Reason: Legacy Slate is meant to be the pre-purple blueprint look, and the blue accent is what makes it distinct from the two Aubergine palettes. This supersedes the Legacy Slate accent tokens in `docs/themes.md` and the shared purple/plum hue test: accent hue guards are now per palette — Aubergine and Aubergine Neutral stay purple/plum (270–340°, saturation ≥ 0.30); Legacy Slate stays blue (195–225°, saturation ≥ 0.50). Contrast floors still pass (minimum text 5.67:1 dark / 4.73:1 light; accent UI 6.97:1 dark / 4.99:1 light; dark `line-strong` 3.10:1 / 3.41:1). Unit tests pin the exact token pairs; e2e checks Legacy Slate's dark accent swatch renders `rgb(108, 182, 255)`.
- **`LOCAL ONLY` badge moved from centered to the left title group.** The header changes from a three-column grid (title / centered badge / controls) to a flex `space-between` row: `.prygif-heading` on the left contains `.prygif-title-row` (`PryGif` + version) followed by the badge 8px later; `.prygif-header-actions` (Appearance switch + gear) stays flush right. Reason: with the gear added in 0.3.0 the centered badge sat only ~7.5px from the icons while the left side had unused space; centering the badge no longer looked balanced. At 380px the badge-to-controls gap is now ~65px, header height stays 43px, settings still fit 380×600 (~598px content), and the gear remains right-aligned. The badge is nudged 1px down (`position: relative; top: 1px`) for optical alignment with the title. This supersedes the centered-badge layout decision from 0.2.4. E2E geometry checks now assert title-row/badge grouping, badge left of the header center by a clear margin, at least 24px between left group and controls, and gear flush to the right edge with no overlap or overflow.
- **Version bumped 0.3.0 → 0.3.1** (patch, visual fixes). No data, storage, job, permission, or CSP changes.

## 2026-12-31: In-popup Settings: theme palettes, lossy level, and per-preset fps caps (0.3.0)

- **Settings lives inside the popup, opened by a header gear.** The three-icon mode switch is renamed **Appearance** with option names/tooltips `Browser`, `Light`, `Dark`; the gear sits at the far right with `aria-pressed` and toggles a Settings screen that replaces the post summary and grab/job body below the header. A Back button closes it; closing/reopening the popup returns to the normal view. The gear is available in every popup state, including unsupported pages and active jobs. No options tab/page. Header column gap is 6px and the actions cluster gap is 4px so the `LOCAL ONLY` badge stays centered and non-overlapping at 380px.
- **Palette picker uses the three catalogued themes, separate from Appearance mode.** `Aubergine` (default), `Aubergine Neutral`, `Legacy Slate` are selected with native radios and live four-swatch previews; selection is stored in popup-local Web Storage `prygif.palette.v1` and applied through root attribute `data-prygif-palette` (default removes both). Mode remains `prygif.theme.v1` / `data-prygif-theme`. `theme-boot.js` reads both keys before first paint. Each palette is a complete 25-token `light-dark()` block (`:root, [data-prygif-palette='aubergine']`, `[data-prygif-palette='aubergine-neutral']`, `[data-prygif-palette='legacy-slate']`), so preview swatches use a nested palette attribute and inherit the current mode. Contrast, accent-hue, and completeness tests cover all three palettes. "Theme" now names palettes only; the header switch is "Appearance".
- **One global lossy compression slider, 15–30, default 30.** This supersedes the single fixed `--lossy=30` value while retaining exactly one gifsicle `-O2` pass; `buildGifsicleCommand(input, output, lossy)` validates integer 15–30. No lossless/off mode and no per-preset lossy level.
- **Per-preset frame-rate caps for all three presets.** Defaults stay Match source = Source (uncapped), Balanced = 15 fps, Compact = 15 fps. Every preset, including Match source, can pick Source or 30/24/20/15/12/10/8 fps; caps only lower the source frame rate and Quality hints always show the effective cap (`source fps · ≤Np short side` or `≤Np · ≤cap fps`). Resolution caps stay fixed at 1080/720/480; no extra presets, resolution controls, size estimates, or pre-conversion estimates. This supersedes the earlier "no custom frame-rate fields" clause.
- **Persistence and protocol split.** Conversion settings live in background-owned `browser.storage.local` under `prygif.settings.v1` as `{ version: 1, lossy, fpsCaps }`; the popup reads them but writes only via `PRYGIF_SET_SETTINGS`, handled by `JobCoordinator.setSettings` (strict validation, serialized under `stateGate`). Theme/mode stay popup-local Web Storage for synchronous boot. No new permissions, host permissions, or CSP changes. `Restore defaults` resets palette + conversion values but leaves the header Appearance mode untouched.
- **Conversion is snapshotted onto every job.** New jobs store `conversion: { maxShortSide, maxFps, lossy }` (required on `createJobRecord`, optional additive `JobRecord.conversion` with `schemaVersion` still 1), captured with the job creation under the same state gate. The offscreen message `PRYGIF_OFFSCREEN_RUN` carries `conversion` instead of `preset`; running jobs never change when Settings change, and new grabs use the latest values. Legacy jobs without a snapshot fall back at dispatch to defaults derived from their preset. The offscreen runner consumes resolved limits directly instead of preset constants.
- **Optimistic saves with latest-request rollback.** App updates settings immediately, sends the full object, and follows storage-onChanged confirmations. Only the latest failed save reloads stored settings and shows `Could not save settings. Please try again.` inside Settings; older failures are ignored. Version bumped 0.2.4 → 0.3.0 (minor, new feature); fresh-install defaults reproduce v0.2.4 behavior.

## 2026-12-31: LOCAL ONLY badge centered in the header (0.2.4)

- **Header is now a three-column grid.** `title/version` sits on the left, the `LOCAL ONLY` badge is centered in the header, and the theme toggle sits on the right. CSS: `grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr)` with `column-gap: 8px`; the now-unneeded `prygif-header-main` wrapper was removed and `.prygif-theme` gets `justify-self: end`. With equal side columns the badge is centered relative to the header bar (measured 190px center in the 380px popup, within 1px).
- **Layout guarded in Brave e2e.** The theme e2e test now asserts the badge center equals the header center within 1px and that the badge does not overlap the title or theme toggle. No behavior, theme, storage, or permission changes. Version bumped 0.2.3 → 0.2.4 (patch, header layout polish).

## 2026-12-31: Theme toggle uses icon-only controls (0.2.3)

- **Browser / Light / Dark text is replaced by icons.** The header theme group is now icon-only: a monitor/display outline for Browser (follows the browser theme), a sun for Light, and a moon for Dark, drawn as 16px Lucide-style outline SVGs with `currentColor`. This supersedes the text labels of the 0.2.0 design; the radio group behavior, group label `Theme`, selected-state fill inversion, and focus outline are unchanged. Toggle width shrinks from ~135px to 94px (`28×26px` options inside the segmented frame).
- **Accessibility is carried by labels and tooltips.** Each visually hidden native radio keeps an explicit accessible name — `Browser theme`, `Light theme`, `Dark theme` — and its wrapping label carries the same text as a `title` tooltip. Icons are `aria-hidden`. The 28×26px targets clear the 24px minimum. A monitor icon was chosen over a browser-window icon because it reads as “follows browser/system theme” next to sun and moon and stays legible at 16px; no text/icon mixing.
- **Tests and version.** `theme-toggle.test.tsx` now asserts the icon-only options, accessible names, and tooltips; the Brave `theme.spec.ts` e2e checks the built popup has three empty-text icon options, 24px+ targets, keyboard focus, and persisted theme switching by tooltip label. Version bumped 0.2.2 → 0.2.3 (patch, UI polish). No behavior, storage, permission, or background changes.

## 2026-12-31: Aubergine palette with Berry warning (0.2.2)

- **Full palette replaced with Aubergine.** The user reviewed three dark-first palette families in a browser mockup (Plum Smoke, Aubergine, Black Cherry) and chose Aubergine: violet-tinted surfaces and neutrals from one family, with a muted purple-plum accent. Dark: background `#100d16`, surface `#181420`, ink `#ece8f5`, muted `#a79fb9`, lines `#2f283c` / `#6a5d83`, accent `#a67cc0`, selected fill `#2a1d3a`. Light mirrors the same violet-tinted family: background `#f6f3fa`, ink `#1a1524`, muted `#5d5470`, accent `#74358f`, selected fill `#f1e8f8`. This supersedes the blue-grey neutrals, orchid accent, and separately-tweaked plum accent from 0.2.0/0.2.1; all surfaces, lines, thumbnails, buttons, and controls derive from the Aubergine family.
- **Warning is Berry instead of yellow.** The yellow warning clashed with the purple palette, so warning tokens are now berry/mulberry: light fill `#fbe9f3`, border `#b85e99`, text `#5a2148`; dark fill `#2e172a`, border `#b2639a`, text `#f3c8e3`. Berry keeps warning text contrast above 10:1 in both themes, stays distinct from salmon-red error cards, and remains in the plum/berry family. The user chose Berry from three warning options shown on the real popup layout (Berry, Orchid, Frost Teal). Error and success stay unchanged.
- **Palette guard updated.** `theme-palette.test.ts` widens the accent hue-family check to 270–340° with saturation ≥ 0.30, covering violet Aubergine through plum/berry while still rejecting blue or grey accents; all WCAG text/accent/dark-border contrast assertions pass. Version bumped 0.2.1 → 0.2.2 (patch, visual overhaul). No behavior, permission, storage, or background changes.

## 2026-12-31: Popup accent switched from blue to plum (0.2.1)

- **Accent tokens are now plum instead of blue.** `--prygif-accent` moves from `#0b63ce` / `#6cb6ff` to `#872e78` (light) / `#e39cd3` (dark), with `--prygif-accent-soft` moving from `#e8f1fd` / `#15283d` to `#faebf6` / `#351d30`. Those tokens drive the selected quality preset, selected media item, radio controls, and focus rings, so selection and focus states change together rather than giving quality a one-off color. The selected theme pill still uses inverse ink, not the accent.
- **Hue pinned to purple/plum.** Both accent values sit around an OKLCH hue of 335° and pass the existing palette contrast tests. `theme-palette.test.ts` now also asserts the accent hue stays in 290–340° with saturation ≥ 0.35, so it cannot quietly drift back to blue or gray while still allowing future plum adjustments.
- **Version bumped 0.2.0 → 0.2.1** (patch, visual tweak). No behavior, permission, storage, or background changes.

## 2026-12-31: Popup theme — Browser default, remembered Light/Dark overrides (0.2.0)

- **Default: Browser.** With no stored theme preference (fresh install, existing installs, missing/invalid value), the popup uses Browser mode and follows Brave's UI light/dark theme live through `prefers-color-scheme` — not a one-time snapshot.
- **Header control: Browser / Light / Dark.** A compact segmented native radio group in the popup header sits beside the `LOCAL ONLY` badge. Light and Dark pin the palette; Browser returns to following Brave live. The label `Browser` names the browser-theme option directly.
- **Preference lives in popup-local Web Storage (`prygif.theme.v1`) as a deliberate narrow exception to background-owned storage.** Theme is a popup-only UI preference and must be read synchronously; a blocking local `public/theme-boot.js` plus `initializeTheme()` applies an explicit override before React renders so the wrong palette does not flash. If Web Storage is unavailable, the popup still follows Brave and changes theme for the current session; clearing Web Storage resets the choice to Browser. Job/preset state (`prygif.state.v1`), background, offscreen, permissions, and CSP are untouched.
- **Dark palette is a semantic token remap with measured contrast.** Tokens moved to `:root` in `entrypoints/popup/style.css`, each declared once as `light-dark(light, dark)`. `color-scheme: light dark` lets Browser mode follow the browser; explicit `data-prygif-theme="light" | "dark"` sets `color-scheme` to override it without duplicating the palette. Light values are unchanged; dark remaps surfaces, borders, inks, accent/focus, warning/error/success, disabled, thumbnails, and primary/secondary buttons. Unit tests enforce text contrast ≥ 4.5:1 and accent/focus contrast ≥ 3:1 in both themes (dark strong borders ≥ 3:1 as well). `components/popup/ThemeToggle.tsx` owns the header control.
- **Version bumped 0.1.1 → 0.2.0** (minor, new feature). Automated verification: compile clean; 21 unit files / 340 tests; 10 Playwright e2e tests against installed Brave (including a popup theme test covering live Browser following, Light/Dark persistence, reloads, 380px fit, and keyboard focus); production build + manifest guard pass. Manual smoke in the user's logged-in Brave of the new popup theme with full popup content is still pending.

## 2026-12-31: Version single source in package.json, shown in the popup (0.1.1)

- **Version lives only in `package.json`.** WXT derives the built manifest `version` from it; the hardcoded `version` in `wxt.config.ts` was removed so the two cannot drift. `npm run verify:manifest` fails if the built manifest version does not match `package.json`.
- **The popup header shows `v<version>` next to "PryGif"**, read from `browser.runtime.getManifest().version`, so the loaded build can be checked without opening `brave://extensions`.
- **Current version bumped 0.1.0 → 0.1.1** for the notification-overwrite fix. For future builds, bump the patch version for fixes (`npm version patch --no-git-tag-version`), or the minor version for new features, then rebuild and reload the extension. Reason: the user could not tell which build Brave had loaded because every build still reported 0.1.0.

## 2026-12-31: Dependabot enabled

- **Dependabot is enabled for the npm dependencies.** `.github/dependabot.yml` checks `package.json`/`package-lock.json` weekly, groups minor and patch version updates into one PR, leaves major updates separate, and uses `chore(deps):` / `chore(deps-dev):` commit and PR titles. GitHub Dependabot alerts and automated security updates are enabled in the repository settings. Reason: keep dependencies current with low PR noise. There is no CI workflow yet, so dependency PRs need local verification (`npm run compile`, `npm test`, `npm run build && npm run verify:manifest`) before merging; auto-merge is not configured.

## 2026-12-31: New job results replace the previous notification

- **Only the newest terminal job is kept; result notifications no longer stack.** Starting or finishing another grab replaces the previous "Saved to Downloads" / failure / cancelled card. Dismissing the latest result leaves no older notification to dismiss, and an older failure badge cannot resurface. `MAX_TERMINAL_JOBS` drops from 10 to 1: `pruneJobs` and `normalizeState` keep all non-terminal jobs plus only the newest terminal job, so legacy stacks collapse on the next load. Reason: the user reported that after downloading another GIF or video the older card stayed stacked underneath and had to be dismissed individually. No job history UI exists, so keeping older terminal records had no user-facing value. This supersedes the design's recommended "latest 10 terminal jobs" retention; non-terminal jobs are still retained unchanged for queue-readiness.

## 2026-12-31: Final review fix wave and user-reported manual smoke

- **Final whole-branch review completed and fixed in one fix wave.** The reviewer found one Important issue (specific offscreen conversion errors were lost across service-worker suspension/startup reconcile) and eight Minor hardening items. Commit `71f7e47` addressed them (offscreen retains its error until reconcile consumes it; reconcile-completed saves set the done badge; `saving` jobs are protected from reconcile failure writes; longer status retry budget; busy-offscreen retry; validated media sanitization; queue-safe active-job selection; sender validation; background helpers/tests extracted; small hardening cleanups). The scoped re-review found all findings addressed with no new Critical/Important breakage.
- **Follow-up automated verification:** TypeScript compile clean; Vitest 18 files / 294 tests passed; production `npm run build` + `npm run verify:manifest` passed; Playwright e2e 9/9 passed against installed Brave (3 extraction, 2 pipeline, 4 job-flow, including the offscreen-error/startup and START_JOB failure paths). The production build was rebuilt and verified afterward.
- **Manual real-Brave smoke (user-reported, informal):** the user loaded the production build in their logged-in Brave, tried it, and reported it working. This was a brief trial; the full checklist (multi-media picker, >60 s warning, every preset, cancel, Show in folder, dismiss, etc.) was not individually confirmed by hand. Automated tests cover the underlying logic and e2e flows.

## 2026-12-31: v1 implemented and automatically verified; manual real-Brave smoke pending

- **v1 implementation landed against the approved design.** The repo holds the WXT MV3 Brave extension with the decided permissions, host permissions, CSP, presets, and pipeline (see earlier entries). No product decision changed during implementation.
- **Automated verification passed on 2026-12-31:** `npm run compile` clean; `npm test` 16 files / 259 tests passed; production `npm run build` + `npm run verify:manifest` passed (`manifest OK`, no `127.0.0.1` host permission, no E2E bridge files or `__PRYGIF_E2E__` identifier); `npm run fixtures:e2e`; `npm run test:e2e` 8/8 Playwright tests passed against the installed Brave (3 extraction, 2 pipeline, 3 job-flow). The production build was rebuilt and re-verified afterward so `.output/chrome-mv3` holds the production variant.
- **Manual smoke in the user's logged-in real Brave is still pending.** It must confirm: an X GIF post produces a true GIF; a regular video uses the highest-quality variant; a multi-video/X GIF post lists only focal-post items and lets the user pick one; a photos-only post reports no media; feed/profile/search shows the scope notice; a >60 s clip warns and allows "Grab anyway"; each preset applies and the last one persists; closing the popup mid-job and reopening shows the outcome; Cancel stops a running job without saving and a new grab works afterward; Show in folder works; dismissing a terminal job works. Automated tests cover the logic and the unpacked-extension flow, not the live logged-in X page.

## 2026-12-31: Design approved; implementation plan written

- **Design approved.** The user approved `docs/superpowers/specs/2026-12-31-prygif-design.md` after the builder check and review decisions above. Product decisions are settled; implementation details left open in the design belong to the builder.
- **Implementation plan written.** The task-by-task plan lives at `docs/superpowers/plans/2026-12-31-prygif-implementation.md`. Implementation has not started; choosing an execution approach and reviewing the plan comes next.

## 2026-12-31: Design review decisions

- **An active job can be cancelled before saving starts.** The popup's active-job card offers Cancel while the job is fetching, converting, or optimizing. Cancel closes the offscreen document (terminating its workers), marks the job `cancelled` (shown as "Stopped"), ignores late messages for it, clears the busy state/badge, and saves no file. Cancel is not offered once saving has started. Reason: a silent engine hang would otherwise block every future grab until Brave restarts.
- **GIF rendering defaults settled.** Two-pass FFmpeg palette workflow with `palettegen=stats_mode=diff`, `paletteuse=dither=sierra2_4a`, infinite loop (`-loop 0`), and no audio; one gifsicle pass `-O2 --lossy=30` (lossy 30 is at the top of the recorded 15–30 range). The ~8 MB cap remains deferred.
- **Design gaps settled in review.** A restarted background worker reattaches to a live offscreen job and resumes saves idempotently from a persisted `downloadId`; extraction waits briefly for slow-loading posts and distinguishes "status seen, no usable media" from "not loaded yet"; host permissions and content-script matches explicitly include `www.x.com` and `www.twitter.com` (not all X subdomains).

## 2026-12-31: Feasibility spike results and pipeline refinements

- **Approach 1 is validated on the user's Brave.** The throwaway unpacked extension extracted the focal post's media on the logged-in X "GIF" example and on a regular video post, ignored quoted/recommended posts, selected the highest-bitrate MP4 variant, fetched it from `video.twimg.com`, converted and optimized it, and saved a valid looping GIF to Downloads.
- **Use a two-pass palette workflow, not the single-pass palette graph.** The single-pass `split`/`palettegen`/`paletteuse` graph ran out of memory on a 10 s 1080p source (`FFmpeg exited with code -48`). Two passes—`palettegen` to a PNG palette, then `paletteuse`—succeeded on the same source. The design uses two passes.
- **Optimizer setting: gifsicle `-O2 --lossy=30`, not `-O3`.** On a 10 s, 300-frame 360p test (42 MB raw GIF), `-O3` took 40.7 s and produced 32.22 MB; `-O2` took 13.3 s and produced 32.50 MB (~0.9% larger). The lossy level stays within the recorded 15–30 range.
- **Measured results (same Windows PC, Brave):**
  - X "GIF" post, 3.55 s, 480×382 → 575 KB, 53 frames, infinite loop; 1.3 s total.
  - Regular video, 4.5 s, 704×1248, 2176 kbps (highest of 3 MP4 variants) → 31.1 MB on disk (shown as 29.69 MB in the spike), 111 frames, infinite loop; 30.5 s total (fetch 0.9 s, convert 14.7 s, optimize 14.5 s, save 0.3 s).
  - 10 s 1080p 60 fps stress clip → 609 MB; 6 m 43 s total (convert 2 m 36 s, optimize 4 m 5 s). It works, but Match source can be very large and slow; Balanced/Compact were not measured in the spike.
- **Not covered by the spike—handle in design/implementation:** Balanced and Compact preset behavior, multi-item picker UI, long-video warning, popup-close persistence, failure/retry UX, and publishing/licensing review (the FFmpeg core is GPL-2.0-or-later; gifsicle is GPL-2.0).

## 2026-12-31: Implementation approach: FFmpeg.wasm + gifsicle.wasm, WXT + TypeScript + React

- **Conversion pipeline: Approach 1 — FFmpeg.wasm, then gifsicle.wasm.** FFmpeg.wasm performs palette-based video-to-GIF conversion; gifsicle.wasm applies the single light lossy optimization pass. gifski stays an optional fallback or upgrade if speed or quality later demands it. Reason: closest to the Ezgif engine family, least custom media code, and waiting for short clips is acceptable.
- **Extension stack: TypeScript, WXT, and a React popup.** WXT builds the MV3 extension and its popup, background service worker, and offscreen page; React handles the small popup UI.
- **Heavy work runs in an offscreen document.** The background worker coordinates queue-friendly job records, toolbar badge, and downloads; the offscreen document runs the WASM engines so closing the popup does not cancel a job. The downloads API call happens in the worker.
- **Validate with a throwaway spike first.** Before design approval, verify on the user's Brave: focal-post media extraction and highest-bitrate variant selection (logged-in video and X "GIF" posts), fetching the source in the extension, FFmpeg.wasm + gifsicle.wasm conversion in the offscreen document, and saving via the downloads API. If extraction or conversion proves unworkable or too slow, revisit this decision.

## 2026-12-31: Scope boundaries confirmed

- **X only:** PryGif is not a general-purpose downloader for other sites. It supports focused post pages on `x.com` and `twitter.com` only.
- **Not a media library:** no history browser, library manager, or gallery. PryGif saves the GIF and shows the current/last job in the popup.
- **No paid APIs or hosted backend:** all processing stays local in the extension; no servers or accounts.

## 2026-12-31: Supported domains: x.com and twitter.com

- **Accept focused post pages on both `x.com` and `twitter.com`**, with or without `www.`. The post URL shape remains `/<user>/status/<id>`. No other sites are supported.
- Reason: shared links use either domain and they redirect to each other, so accepting both costs nothing extra.

## 2026-12-31: Logged-in scope

- **Assumes the user is always logged in to X in Brave.** PryGif uses the active page and session; it adds no login flow, asks for no X credentials, and stores none. Reason: normal browsing is logged in, so a separate auth path adds cost without value.
- **Visibility is the boundary.** Public, logged-in-only, age-restricted, and follower-only/protected posts are treated the same way: if the logged-in session can view the post and play its video/GIF, the grab should work. PryGif does not bypass restrictions. If no playable media is available, the popup reports that it could not find or access the media.

## 2026-12-31: One grab at a time, with a queue-friendly job model

- **One active grab in v1.** No queue, batch, or keyboard shortcut. If the user opens another post while a job is running, the popup says PryGif is still working on the previous GIF instead of starting a second conversion. Reason: avoids competing conversions in the browser for memory and keeps feedback simple.
- **Keep job handling queue-friendly.** Each grab is modeled as its own job with a stable identity and state, and the popup reads job state rather than assuming one global “busy” flag. Adding a queue later should mean allowing multiple pending jobs and adding queue UI—not redesigning conversion or job tracking. No queue UI or queuing behavior ships in v1.

## 2026-12-31: Long videos warn; never silently cut

- **Warning threshold:** when the source is longer than roughly 60 seconds (an initial threshold, to be tuned after testing), the popup shows the duration and warns that the GIF will be very large and that conversion may be slow or fail. Under that, no warning appears.
- **Proceed is allowed.** The user can still press “Grab anyway.” There is no hard duration cap in v1.
- **No silent truncation.** PryGif never converts only the first N seconds on its own. If conversion fails—for example, from browser memory limits—the popup reports it plainly and the source video is untouched.

## 2026-12-31: Posts with multiple videos or GIFs

- **The picker only appears when needed.** If the focused post has exactly one video/GIF, the popup confirms that item directly. If the focused post itself contains more than one video/GIF, the popup lists only those items (small thumbnail + label) and the user picks one before choosing the preset and pressing “Grab as GIF.”
- **One item per grab.** Each confirmation grabs the single selected item. Photos in a mixed post, replies, and quoted posts are never listed or grabbed. Reason: avoids ambiguity about which media “the current video” means while keeping the single-action flow intact.

## 2026-12-31: Progress feedback and background jobs

- **Popup progress:** after “Grab as GIF,” the popup shows plain steps—“Converting…” then “Optimizing…”—without a fake percentage. The toolbar icon shows a busy state while the job runs.
- **Completion:** the popup shows “Saved to Downloads,” the filename, the actual file size, and a “Show in folder” button. It stays open until the user closes it. Failures surface with a clear message in the popup, and the toolbar icon indicates failure.
- **Jobs survive closing the popup.** Closing the popup or switching tabs does not cancel the job; reopening the popup or the toolbar icon later shows the outcome.
- **No system notifications in v1.** Popup and toolbar icon are the only feedback surfaces.

## 2026-12-31: Saving: Downloads folder, GIF only, timestamp filename

- **Auto-save to Brave's default Downloads folder.** When the GIF is ready, it is saved through the browser's normal download mechanism, with no subfolder and no forced save dialog. If Brave is configured to ask where to save each file, that browser setting still applies. No separate "Save" step is needed.
- **Save only the finished `.gif`.** The source video is not saved alongside it, and there are no sidecar files for v1.
- **Filename: `prygif-YYYY-MM-DD_HH-MM-SS.gif` in local 24-hour time**, e.g. `prygif-2026-12-31_14-05-32.gif`. No author, status ID, or post text in the name. Reason: simple, filesystem-safe, sorts chronologically, avoids sanitizing post text, and the `prygif-` prefix makes the files easy to find. This replaces the earlier proposed `<author>_<status-id>.gif` scheme.

## 2026-12-31: Three quality presets, 1080p ceiling, no size estimate

- **Popup offers three quality presets: Match source, Balanced, and Compact.** The selector lives in the confirmation popup; there are no custom resolution or frame-rate fields. The popup remembers the last preset used. All presets scale down only—never upscale. If the source is already below a preset's limits, it stays at its native size and frame rate.
  - **Match source (default):** source frame rate and source resolution, scaled down only as needed to stay within 1080p. "1080p" means the shorter side is at most 1080 px, so 1920×1080 landscape and 1080×1920 portrait are both within the ceiling.
  - **Balanced:** shorter side at most 720 px; frame rate at most 15 fps.
  - **Compact:** shorter side at most 480 px; frame rate at most 15 fps.
- **Hard 1080p resolution ceiling.** No preset outputs above 1080p. Reason: 4K GIFs are huge and risk overwhelming in-browser conversion. What to do with unusually long sources is still open.
- **No pre-conversion size estimate.** The popup shows preset names and their resolution/frame-rate limits, not predicted file sizes. Reason: GIF size depends heavily on motion and image detail, so a pre-conversion number would be unreliable and add noise.

## 2026-12-31: Toolbar popup trigger, focused post pages only

- **Trigger: Brave toolbar icon plus a confirmation popup; nothing injected into X.** Clicking the PryGif icon opens a popup that asks whether to grab the focused post's video/GIF. No in-post buttons, right-click menu items, or feed-level popups in v1. Reason: leaves X's interface untouched, reduces dependence on timeline markup, and makes the action explicit.
- **Activation scope: a focused post page only, such as `https://x.com/liyohehe/status/2137645386617749792`.** The URL must point at a single post (`x.com/<user>/status/<id>`). PryGif does not activate on the home feed, profiles, search, or other non-post views. Within a post page, it targets the post identified by the URL's status ID, not replies or quoted posts.
- **Post with no video/GIF: the popup says there is nothing to grab.** No dead "Grab" button and no error beyond that explanation.

## 2026-12-31: X "GIF" posts produce true GIFs

- **Both video posts and X "GIF" posts produce a true `.gif`.** X "GIFs" are served as silent looping videos. They go through the same GIF output and single light optimization pass as video posts; the original looping video is not returned. Reason: one consistent, shareable GIF result per post. Rules out for v1: saving only the original looping MP4 or saving both files. The small quality loss versus the source video is accepted.

## 2026-12-31: Delivery shape and GIF output scope

- **Delivery shape: pure Brave extension.** The Brave extension is the whole product for v1. The action lives on X, and downloading, conversion, and optimization happen locally in the browser. No local helper, separate desktop app, or remote conversion service is required. Reason: one install and nothing else to run, easiest to share, and typical targets are short X clips where waiting is acceptable. Rules out for v1: a helper as a required component, a desktop app, and any server-side processing. If browser conversion turns out to be too slow or unreliable on real clips, an optional local helper can be considered later, but adding one would be a new decision.
- **Mature conversion engines are required; working choice is FFmpeg plus gifsicle/lossygif.** The extension should run the same engine family the Ezgif workflow relies on, compiled to WebAssembly, rather than a hand-written GIF encoder. FFmpeg is the working choice for video-to-GIF conversion and gifsicle with lossygif for optimization; gifski is an option if quality tests call for it. This does not promise identical output to Ezgif, which also uses custom encoders (`ezgif-hq`/`ezgif-hybrid`). The exact pipeline is for the design stage.
- **Defer the ~8 MB size cap; run one light optimization pass per GIF.** For now, every finished GIF gets a single lossy optimization pass at compression level 15–30 (the exact default within that range is still to be chosen). There is no hard size target and no repeated recompression to reach one. Reason: size is not a concern right now, and a 15–30 compression pass is acceptable. This supersedes the earlier "roughly 8 MB or less" requirement; revisit if share-size limits matter later.
- **No fixed conversion-time target for now.** Typical source clips are only a few seconds and waiting is acceptable. Browser conversion speed is a risk to confirm with real clips, not a hard acceptance number.

## 2026-12-31: Project started

- **Working title: PryGif.** Folder is `C:\Dev\PryGif`. This is a placeholder and can be renamed before anything ships.
- **Docs first.** The project starts with documentation only. No implementation until the delivery shape is chosen and a first design is approved.
- **No stack or delivery shape chosen yet.** Open questions live in [product-brief.md](product-brief.md#open-questions).

## Template

- **YYYY-MM-DD: Decision title.** What was decided, why, and what it rules out or changes.
