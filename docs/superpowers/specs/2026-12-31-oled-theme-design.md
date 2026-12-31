# OLED Theme Design

> **Status:** Approved by the user on 2026-12-31 (palette/behavior proposed; amendment: default for both modes is **Aubergine Neutral**).
> **Applies to:** v0.4.0.
> **Supersedes:** the v0.3.0/v0.3.1 theme set and default (Aubergine default, Aubergine Neutral variant, Legacy Slate). The settings screen placement, shared palette preference, dark/light mode model, conversion settings, job snapshots, and Legacy Slate blue accent remain unchanged.

## Intent

Retire the Aubergine palette theme and replace it with a dark-only **OLED** theme optimized around a true-black background. **Aubergine Neutral** becomes the default palette for both light and dark modes. In light mode only Aubergine Neutral and Legacy Slate are offered; OLED is only visible when the effective appearance is dark.

The user approved the palette and single-shared-preference behavior, with the default amended to Aubergine Neutral for both modes.

## Behavior

### Theme set and defaults

- `THEME_PALETTES` order: `oled`, `aubergine-neutral`, `legacy-slate`; labels: `OLED`, `Aubergine Neutral`, `Legacy Slate`.
- `DEFAULT_THEME_PALETTE = 'aubergine-neutral'`.
- Missing, invalid, or legacy `'aubergine'` stored palette values normalize to `aubergine-neutral`.
- Palette options by effective mode:
  - dark: `[oled, aubergine-neutral, legacy-slate]`
  - light: `[aubergine-neutral, legacy-slate]`
- Default checked theme:
  - dark: Aubergine Neutral (default palette); OLED is available in the list.
  - light: Aubergine Neutral.
- **One shared palette preference** (no separate dark/light slots). Neutral and Legacy Slate apply in both modes. OLED applies only in dark; in light, an OLED preference resolves to Aubergine Neutral (`resolveThemePaletteForMode`).
- **Effective mode** = the pinned Appearance mode when Light/Dark is selected; in Browser mode it follows `matchMedia('(prefers-color-scheme: dark)')` live.
- When OLED is stored and effective mode becomes light, Settings hides OLED, shows Aubergine Neutral checked, and shows the note `OLED is available in dark mode.` Switching back to dark restores OLED. Explicitly choosing Neutral or Legacy in light mode stores that shared palette.
- `Restore defaults` resets palette to Aubergine Neutral (removes the palette key) and conversion settings to defaults, leaving Appearance mode untouched.

### Storage and root attribute

- `PALETTE_STORAGE_KEY = 'prygif.palette.v1'` remains popup-local Web Storage. Only non-default palettes are stored (`oled`, `legacy-slate`); missing/`aubergine-neutral` means the default. Legacy stored `aubergine-neutral` and `legacy-slate` values remain valid.
- `data-prygif-palette` is **always set on the document root** after initialization/boot, including for the default (`aubergine-neutral`). This makes the applied palette authoritative in the DOM, so reopening Settings after a blocked Web Storage write still shows the applied palette, including when returning to the default.
- `public/theme-boot.js` reads mode and palette before first paint: sets `data-prygif-theme` only for `light`/`dark`; always sets `data-prygif-palette` to `oled`/`legacy-slate` if stored, otherwise `aubergine-neutral`.
- `applyThemePalette` always sets the attribute; `saveThemePalette` removes the storage key for the default.

### CSS palette blocks

- `:root, [data-prygif-palette='aubergine-neutral']` holds the default Aubergine Neutral tokens (dark bg `#0b0b0c`, violet-tinted surface `#181420`, Aubergine accent/warning; light tokens unchanged).
- `[data-prygif-palette='oled']`:
  - dark column: pure black `#000000` background with near-black violet surfaces and darker controls/selected fills; dark tokens below.
  - light column: identical to Aubergine Neutral's light tokens. This makes OLED's light fallback automatic and CSS-only even before React updates the picker (Browser mode live switches included).
- `[data-prygif-palette='legacy-slate']`: unchanged from v0.3.1 (blue accent `#0b63ce`/`#6cb6ff`, yellow warning).
- Remove the `:root, [data-prygif-palette='aubergine']` block entirely.

### OLED dark tokens

| Token | Dark value |
|---|---|
| `bg` | `#000000` |
| `surface` | `#0d0b12` |
| `ink` | `#ece8f5` |
| `muted` | `#a79fb9` |
| `line` | `#2f283c` |
| `line-strong` | `#6a5d83` |
| `accent` | `#a67cc0` |
| `accent-soft` | `#241732` |
| `warning-bg` | `#2e172a` |
| `warning-line` | `#b2639a` |
| `warning-ink` | `#f3c8e3` |
| `error-ink` | `#ffb4ab` |
| `error-bg` | `#351c1c` |
| `error-line` | `#97483f` |
| `success-ink` | `#6fdc9d` |
| `disabled-bg` | `#1b1723` |
| `disabled-ink` | `#958da7` |
| `primary-bg` | `#ece8f5` |
| `primary-ink` | `#000000` |
| `primary-hover-bg` | `#d5cfe2` |
| `primary-active-bg` | `#beb7ce` |
| `secondary-hover-bg` | `#15121c` |
| `thumb-bg` | `#14111b` |
| `thumb-top` | `#191521` |
| `thumb-bottom` | `#0f0d15` |

Light column = Aubergine Neutral light tokens for every token. All contrast floors (text ≥ 4.5:1, accent UI ≥ 3:1, dark `line-strong` ≥ 3:1) pass; OLED and Neutral share the purple/plum accent hue guard (270–340°, saturation ≥ 0.30); Legacy Slate keeps its blue guard (195–225°, saturation ≥ 0.50).

## UI details

- Settings Theme section renders only the palettes available for the effective mode, using the checked state from `resolveThemePaletteForMode(palette, effectiveMode)`.
- Existing note `Light/dark mode stays in the header.` stays. In effective light mode, an additional note reads `OLED is available in dark mode.` (light mode has one fewer theme card, so Settings still fits 380×600).
- Swatches render only for the visible palettes. OLED swatch strip uses its own tokens; the background swatch is pure black.
- Settings listens for effective mode changes: root `data-prygif-theme` attribute mutations (header toggle) and `matchMedia` change events (Browser mode/system changes).

## Implementation notes

- `lib/theme.ts`: palette list/labels/default updates; `themePalettesForMode(mode)`, `resolveThemePaletteForMode(palette, mode)`; `applyThemePalette` always set attr; `initializeTheme` still applies both; add hook `useEffectiveThemeMode()` (React) or equivalent local helper, tested with mocked `matchMedia` and root mutations.
- `components/popup/SettingsView.tsx`: compute effective mode, filter theme options, resolve checked palette, render light-mode OLED note, keep palette state reading root attr/storage on mount.
- `public/theme-boot.js`: always set `data-prygif-palette` (stored non-default or `aubergine-neutral`).
- `entrypoints/popup/style.css`: replace Aubergine root block with Neutral default; add OLED block; keep Legacy Slate block.
- Existing theme/card CSS uses tokens, so OLED dark look needs no component CSS changes beyond token remapping. Header/metrics unchanged.

## Tests

- `tests/unit/theme.test.ts`: new constants/default; `'aubergine'`/invalid → Neutral; storage default removal vs non-default save; apply always sets attr; palette-by-mode/resolve helpers; boot script always sets palette attr (including default) with theme optional; storage failure no-op.
- `tests/unit/theme-palette.test.ts`: palettes OLED/Neutral/Legacy; no Aubergine block; default root selector = Neutral; OLED light column equals Neutral light for all 25 tokens; OLED dark bg `#000000`; contrast across all three; hue guards per palette. All 25 tokens × 3.
- `tests/unit/settings-view.test.tsx`: dark list (OLED/Neutral/Legacy, Neutral default checked), light list (Neutral/Legacy only, OLED hidden, note shown), stored OLED fallback in light, Browser mode live matchMedia list switching, selection storage/attr for all palettes, storage-failure remount for non-default and return-to-default, restore defaults, existing lossy/FPS/Back/error tests updated for default Neutral.
- `tests/unit/popup-view.test.tsx` / `popup-app.test.tsx`: update any theme expectations if touched; keep mode controls unchanged.
- `tests/e2e/theme.spec.ts`: default dark background now Neutral `rgb(11, 11, 12)`; light default `rgb(246, 243, 250)`; header geometry unchanged.
- `tests/e2e/settings.spec.ts`: dark mode shows 3 theme radios default Neutral checked at `rgb(11, 11, 12)`; `OLED` selectable only in dark with `rgb(0, 0, 0)`; selecting Legacy Slate persists across light/dark; Browser-mode light hides OLED; stored OLED in pinned Light shows only Neutral/Legacy with Neutral checked, Neutral-light background, and the OLED note; switching back to Dark restores OLED and black; swatch previews (OLED bg black, Neutral bg `rgb(11,11,12)`, Legacy bg `rgb(15,20,25)`; accents purple/purple/blue); reload persistence; Restore defaults resets to Neutral in dark (bg `rgb(11,11,12)`, palette attr/canonical neutral, key null) while keeping Appearance mode; settings fit 380×600 throughout.
- Full verification: compile, full unit suite, 11+ Brave e2e tests, production build + manifest guard. Version bump minor 0.3.1 → 0.4.0.

## Non-goals

- Separate dark/light theme selections or per-mode palette memory.
- Keeping Aubergine as a hidden/extra option.
- Changing conversion settings, job snapshots, layout, or appearance mode behavior.
