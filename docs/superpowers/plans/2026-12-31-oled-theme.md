# OLED Theme Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Retire the Aubergine theme, add a dark-only OLED theme, and make Aubergine Neutral the default for both modes.

**Architecture:** Palette/mode preferences remain popup-local Web Storage, read pre-paint by `theme-boot.js`. `Aubergine Neutral` becomes the default palette and the root CSS default; `OLED` is a palette block whose light column mirrors Neutral so Light mode falls back to Neutral automatically while effective presence of the OLED option is controlled by `themePalettesForMode(effectiveMode)`. Settings observes effective mode via root `data-prygif-theme` mutations and `matchMedia` for Browser mode.

**Tech Stack:** TypeScript, React 19, CSS `light-dark()` tokens, Vitest/Testing Library, Playwright against installed Brave.

**Spec:** `docs/superpowers/specs/2026-12-31-oled-theme-design.md`

## Global Constraints

- Palette IDs/order: `['oled', 'aubergine-neutral', 'legacy-slate']`; labels `OLED`, `Aubergine Neutral`, `Legacy Slate`; default `aubergine-neutral` for both modes.
- OLED is visible only when effective mode is dark. Light list is `['aubergine-neutral', 'legacy-slate']`. Single shared palette preference; OLED in light resolves to `aubergine-neutral`.
- OLED dark tokens: bg `#000000`, surface `#0d0b12`, ink `#ece8f5`, muted `#a79fb9`, line `#2f283c`, line-strong `#6a5d83`, accent `#a67cc0`, accent-soft `#241732`, warning `#2e172a`/`#b2639a`/`#f3c8e3`, error `#ffb4ab`/`#351c1c`/`#97483f`, success `#6fdc9d`, disabled `#1b1723`/`#958da7`, primary `#ece8f5`/`#000000`, primary hover/active `#d5cfe2`/`#beb7ce`, secondary hover `#15121c`, thumb `#14111b`/`#191521`/`#0f0d15`. OLED light column = Aubergine Neutral light tokens.
- Aubergine Neutral and Legacy Slate tokens are unchanged (Legacy Slate keeps v0.3.1 blue accent). Remove the Aubergine palette block and ID.
- `prygif.palette.v1` stores only non-default palettes (`oled`, `legacy-slate`); missing/invalid/legacy `'aubergine'` → `aubergine-neutral`. `data-prygif-palette` is always set after boot/init, including default. `theme-boot.js` always writes it.
- No changes to Appearance mode semantics, conversion settings, jobs, permissions, or CSP. Version bump minor `0.3.1` → `0.4.0`. Finish with compile, unit, e2e, production build + manifest guard.

## Review Focus

1. **Stored OLED in Light mode:** Settings must hide OLED, show Neutral checked, and render Neutral's light colors; switching back to Dark restores OLED.
2. **Browser mode live scheme flips:** `themePalettesForMode`/checked state must update when `prefers-color-scheme` changes, while storage preference remains OLED.
3. **Storage write failure on returning to the default:** remounting Settings after selecting default Neutral with `removeItem` throwing must still show Neutral checked (root attr is authoritative because `data-prygif-palette` is always set).
4. **Legacy stored values:** `'aubergine'` falls back to Neutral; `'aubergine-neutral'`/`'legacy-slate'` remain valid; boot script sets palette attr before paint for missing/invalid too.
5. **Popup fit and header:** extra light-mode OLED note must not overflow 380×600; header geometry and mode controls stay intact.

---

### Task 1: Theme model, helpers, and boot script

**Files:**
- Modify: `lib/theme.ts`
- Modify: `public/theme-boot.js`
- Modify: `tests/unit/theme.test.ts`

**Interfaces:**
- `THEME_PALETTES = ['oled', 'aubergine-neutral', 'legacy-slate'] as const`; labels include `oled: 'OLED'`; `DEFAULT_THEME_PALETTE = 'aubergine-neutral'`.
- `type EffectiveThemeMode = 'light' | 'dark'`.
- `themePalettesForMode(mode: EffectiveThemeMode): readonly ThemePalette[]` → dark: all three in order; light: `['aubergine-neutral', 'legacy-slate']`.
- `resolveThemePaletteForMode(palette: ThemePalette, mode: EffectiveThemeMode): ThemePalette` → light + `oled` → `aubergine-neutral`, else palette.
- `applyThemePalette(palette, root?)` always `setAttribute(PALETTE_ROOT_ATTRIBUTE, palette)`; `saveThemePalette` removes key only for `aubergine-neutral`.
- `public/theme-boot.js`: always sets `data-prygif-palette` (`oled`/`legacy-slate` if stored, else `aubergine-neutral`); sets `data-prygif-theme` only for light/dark.

- [ ] **Step 1: Update failing tests in `tests/unit/theme.test.ts`.** Palettes/labels/default = Neutral; `'aubergine'`/invalid normalize to Neutral; read/save default removes key, oled/legacy save; apply always sets attr (neutral too, and nonexistent root no-op); palette-by-mode and resolve helpers (including oled→neutral in light, oled→oled in dark, legacy/neutral unchanged); `initializeTheme` always applies theme if pinned and palette attr; boot table: missing palette → set palette attr neutral, stored oled/legacy → those, invalid `'aubergine'` → neutral; mode attr only when stored light/dark; combined sets both; throwing storage sets nothing. Run `npm.cmd test -- tests/unit/theme.test.ts`; fail.
- [ ] **Step 2: Implement `lib/theme.ts` and `public/theme-boot.js`.** Keep palette helpers named as in Interfaces; `normalizeThemePalette` returns default for anything else.
- [ ] **Step 3: Run `npm.cmd test -- tests/unit/theme.test.ts`; pass.**

### Task 2: CSS palette blocks

**Files:**
- Modify: `entrypoints/popup/style.css`
- Modify: `tests/unit/theme-palette.test.ts`

**Interfaces:**
- CSS blocks: `:root, [data-prygif-palette='aubergine-neutral']` (25 Neutral tokens), `[data-prygif-palette='oled']` (25 OLED tokens, light col = Neutral light), `[data-prygif-palette='legacy-slate']` (unchanged). No `[data-prygif-palette='aubergine']`.
- `theme-palette.test.ts` palette IDs `['oled', 'aubergine-neutral', 'legacy-slate']`; selector parser maps the root/neutral combined selector to `aubergine-neutral`.

- [ ] **Step 1: Update `theme-palette.test.ts` first.** Parser accepts `:root, [data-prygif-palette='aubergine-neutral']` → neutral, rejects unknown blocks; asserts no Aubergine selector; 3×25 tokens; OLED dark bg `#000000`, surface `#0d0b12`; every OLED light token equals Neutral light token for all 25 tokens; contrast tests all three (≥4.5 text, ≥3 accent UI/dark line-strong); hue guards: OLED & Neutral purple/plum 270–340° sat ≥0.30, Legacy blue 195–225° sat ≥0.50. Run; fail.
- [ ] **Step 2: Rewrite palette blocks in `style.css`.** Replace the `:root, [data-prygif-palette='aubergine']` block with `:root, [data-prygif-palette='aubergine-neutral']` (Neutral tokens from the existing neutral block), add the OLED block with the pinned dark tokens and Neutral light tokens, keep Legacy Slate. Ensure `:root` color-scheme rules remain separate.
- [ ] **Step 3: Run `npm.cmd test -- tests/unit/theme-palette.test.ts`; pass.**

### Task 3: SettingsView mode-aware theme list

**Files:**
- Modify: `lib/theme.ts` (add hook if not in Task 1)
- Modify: `components/popup/SettingsView.tsx`
- Modify: `tests/unit/settings-view.test.tsx`

**Interfaces:**
- Hook `useEffectiveThemeMode(): EffectiveThemeMode` in `lib/theme.ts` (imports `useEffect`, `useState` from React). Reads `data-prygif-theme` on `documentElement` (`light`/`dark` pinned), else `window.matchMedia('(prefers-color-scheme: dark)')`; subscribes to `matchMedia` change and a `MutationObserver` on `documentElement` attribute `data-prygif-theme`; falls back to `'light'` when matchMedia is unavailable/throws.
- SettingsView: `effectiveMode = useEffectiveThemeMode()`; available = `themePalettesForMode(effectiveMode)`; selected = `resolveThemePaletteForMode(palette, effectiveMode)`; render radios/swatches only for available; in light mode render an extra `<p className="prygif-settings-note">OLED is available in dark mode.</p>` after the existing note. `restoreDefaults` selects default `aubergine-neutral`.
- `readInitialPalette()` keeps reading root `data-prygif-palette` first, storage fallback.

- [ ] **Step 1: Update failing `tests/unit/settings-view.test.tsx`.**
  - Dark mode (set root `data-prygif-theme='dark'`): radios `OLED`, `Aubergine Neutral`, `Legacy Slate`; Neutral checked by default; 3 previews; no OLED note.
  - Light mode (root `light`): radios only `Aubergine Neutral`, `Legacy Slate`; Neutral checked; 2 previews; `OLED is available in dark mode.` note; existing `Light/dark mode stays in the header.` note.
  - OLED stored + dark root: OLED checked; stored + light root: OLED absent, Neutral checked, note shown.
  - Browser mode live: stub `window.matchMedia` with mutable matches/listeners and no root mode attr; render in light → 2 radios; flip to dark and invoke change listener inside `act` → 3 radios with OLED; flip back → 2 radios.
  - Selection/storage: in dark, choosing OLED stores `oled` + attr `oled`; choosing Legacy stores/attr legacy; choosing Neutral removes key + attr neutral. In light from a stored Legacy, choosing Neutral removes key + attr neutral.
  - Storage failures + remount: picking Legacy with setItem throwing keeps attr legacy and re-mount shows Legacy checked; picking Neutral from Legacy with removeItem throwing keeps attr neutral and re-mount shows Neutral checked (not stale legacy).
  - Restore defaults: in dark from Legacy + custom settings, resets palette to Neutral checked, attr neutral, key null, mode untouched, `onChangeSettings(DEFAULT_SETTINGS)`; run existing lossy/FPS/Back/error assertions against the dark or light list as appropriate.
- [ ] **Step 2: Run `npm.cmd test -- tests/unit/settings-view.test.tsx`; fail.**
- [ ] **Step 3: Implement `useEffectiveThemeMode` and SettingsView updates.** Ensure `applyThemePalette` always sets root attr on selection; `saveThemePalette` normalizes default.
- [ ] **Step 4: Run `settings-view.test.tsx`, then compile; pass.**

### Task 4: E2E and existing test updates

**Files:**
- Modify: `tests/e2e/theme.spec.ts`
- Modify: `tests/e2e/settings.spec.ts`
- Modify: `tests/unit/popup-view.test.tsx` / `tests/unit/popup-app.test.tsx` only if expectations break
- Modify: `tests/unit/theme-toggle.test.tsx` only if needed

- [ ] **Step 1: `theme.spec.ts` defaults.** Dark default background becomes Neutral `rgb(11, 11, 12)`; light stays `rgb(246, 243, 250)`. Keep Browser/Dark/Light persistence, header geometry, focus and boot checks.
- [ ] **Step 2: Rewrite `settings.spec.ts` flow.**
  - Dark Browser default: Settings lists OLED, Aubergine Neutral, Legacy Slate; Neutral checked; body bg `rgb(11, 11, 12)`; 380×600 fit (doc height 600, no overflow).
  - Choose OLED: attr `oled`, key `oled`, body bg `rgb(0, 0, 0)`; swatches: OLED bg `rgb(0, 0, 0)`, Neutral bg `rgb(11, 11, 12)`, Legacy bg `rgb(15, 20, 25)`; accents `rgb(166, 124, 192)`, same, `rgb(108, 182, 255)` in dark.
  - Pin Appearance Light while Settings open: radios become Neutral + Legacy only, Neutral checked (stored OLED), body bg `rgb(246, 243, 250)` (Neutral light), OLED note visible; storage key still `oled`.
  - Switch back to Dark: three radios, OLED checked, body black.
  - Choose Legacy Slate: persist key/attr legacy, bg `rgb(15, 20, 25)` dark; emulate light Browser style checks as needed; reload keeps palette + pinned mode.
  - Set lossy/FPS via existing steps; reload preserves; choose Neutral in dark → key null (default), attr `aubergine-neutral`, bg `rgb(11, 11, 12)`; Restore defaults from a non-default palette/settings leaves Neutral, clears key, attribute neutral, mode untouched, body Neutral dark; Back + reload still Neutral. (Keep coverage of persisted custom lossy/FPS and mode independence.)
- [ ] **Step 3: Run targeted Playwright on `theme.spec.ts` and `settings.spec.ts`; fix until pass.**

### Task 5: Docs, version, and full verification

**Files:**
- Modify: `docs/themes.md` (remove Aubergine section; add OLED; Neutral becomes default; mode filtering/fallback/attribute notes; metrics)
- Modify: `docs/decisions.md` (new v0.4.0 entry)
- Modify: `docs/agent.md`, `AGENTS.md`, `README.md`, `docs/product-brief.md` note
- Modify: `package.json`, `package-lock.json` (npm version minor → 0.4.0)

- [ ] **Step 1: Bump version** `npm.cmd version minor --no-git-tag-version` → `0.4.0`.
- [ ] **Step 2: Update docs** with OLED tokens, Neutral default both modes, dark-only availability, fallback note, always-set palette attribute, version, counts after verification, e2e descriptions.
- [ ] **Step 3: Full verification.**
  - `npm.cmd run compile` — clean
  - `npm.cmd test` — all unit files pass
  - `npm.cmd run test:e2e` — all e2e pass against installed Brave
  - `npm.cmd run build && npm.cmd run verify:manifest` — `manifest OK`, production build in `.output/chrome-mv3`
- [ ] **Step 4: Screenshot check** of dark/light Settings, OLED selected in dark, OLED fallback in light, and normal popup header; adjust only if visual bug.
- [ ] **Step 5: Commit, push, open PR, merge once checks are green per AGENTS.md.**

## Self-Review Notes

- Spec coverage: palette list/default/order (1–3, 4), OLED tokens/fallback (2, 4), effective mode + Browser live (3, 4), always-set root attr/boot/legacy values/storage failures (1, 3, 4), light note + 600 fit (3, 4, 5), docs/version/verification (5).
- Review Focus mapping: 1 → Task 3 + 4; 2 → Task 3 Browser live test + 4 optional; 3 → Task 3 storage failure default; 4 → Task 1/2; 5 → Task 4 fit + theme header test.
