# PryGif popup theme catalog

> **Status:** source reference for the four palettes shipped in the popup's **Settings** screen as of v0.4.9: **OLED** (dark only), **Aubergine Neutral** (default for both modes), **Legacy Slate**, and **Teal Slate**. The token values below are the ones in `entrypoints/popup/style.css`.
>
> **Last updated:** 2027-01-01 · applies to popup **v0.4.9**

## How themes work

- A theme is one complete set of the 25 `--prygif-*` tokens declared as
  `light-dark(light, dark)` pairs in `entrypoints/popup/style.css`.
  - `:root, [data-prygif-palette='aubergine-neutral']` — Aubergine Neutral (default)
  - `[data-prygif-palette='oled']` — OLED
  - `[data-prygif-palette='legacy-slate']` — Legacy Slate
  - `[data-prygif-palette='teal-slate']` — Teal Slate
- The **Browser / Light / Dark** control in the popup header chooses the
  *Appearance mode* (it sets `color-scheme`; Browser follows Brave via
  `prefers-color-scheme`). The **Theme** radios in Settings choose the palette.
  The two are independent except that OLED is only offered in dark mode.
- **Default: Aubergine Neutral in both modes.** The palette preference is one
  shared value stored in popup-local Web Storage under `prygif.palette.v1`; only
  non-default palettes (`oled`, `legacy-slate`, `teal-slate`) are stored. Missing,
  invalid, or retired values (including the old `aubergine` ID) resolve to
  `aubergine-neutral`. `data-prygif-palette` is always set on the root after boot
  and initialization, including for the default, and `theme-boot.js` applies the
  stored mode/palette before first paint.
- **OLED is dark-only.** It appears in Theme only when the effective mode is
  dark (Dark pinned, or Browser while `prefers-color-scheme: dark` matches).
  - Light mode offers only **Aubergine Neutral**, **Legacy Slate**, and **Teal Slate**.
  - If OLED is the stored preference and light mode is effective, it resolves to
    Aubergine Neutral: the picker shows Neutral checked, OLED hidden, the note
    `OLED is available in dark mode.`, and Neutral's light colors. Switching
    back to dark restores OLED.
  - OLED's CSS light column mirrors Aubergine Neutral's light tokens so this
    fallback is automatic in CSS.
- The old **Aubergine** theme (dark violet-black background) was retired in
  v0.4.0 and replaced by OLED. Aubergine Neutral's dark background is `#0b0b0c`
  and its light palette is the same violet-tinted paper it has always had.
- Each palette's swatch preview is a nested element with its own
  `data-prygif-palette`, so it renders that palette's real tokens in the current
  mode even while another palette is active.
- Entries below are dark-first; each includes the light companion. Theme IDs
  are stable kebab-case names used by `prygif.palette.v1` and the
  `THEME_PALETTES`/`THEME_PALETTE_LABELS` constants in `lib/theme.ts`.

### Contrast and validation rules

Every palette in this catalog keeps the popup contrast floors (and
`tests/unit/theme-palette.test.ts` enforces them for all four palettes):

| Pair type | Minimum |
|---|---|
| Normal text on its background (ink, muted, placeholder/hint, warning, error, success, primary button normal/hover/active, disabled) | 4.5:1 |
| Accent against background, surface, and accent-soft (selection border/bar, radio accent, focus ring) | 3:1 |
| `line-strong` against surface and background (light and dark modes) | 3:1 |
| Accent hue for purple/plum themes | hue 270–340°, saturation ≥ 0.30 |
| Accent hue for Legacy Slate | hue 195–225°, saturation ≥ 0.50 |
| Accent hue for Teal Slate | hue 165–190°, saturation ≥ 0.50 |

`error-*` and `success-ink` are normally shared across themes; `warning-*` is
theme-specific (Aubergine Neutral and OLED use Berry; Legacy Slate and Teal Slate
keep Legacy Slate's yellow warning).

## Token reference

| Token | What it styles |
|---|---|
| `--prygif-bg` | Popup base background, behind cards and the header |
| `--prygif-surface` | Cards, option rows, theme-switch container, job cards |
| `--prygif-ink` | Primary text |
| `--prygif-muted` | Secondary text, hints, version, badge, inactive theme icons |
| `--prygif-line` | Dividers and regular card/option borders |
| `--prygif-line-strong` | Interactive strong borders: badge, secondary buttons, selects, Back, gear, Appearance container; contrast-guarded in both modes |
| `--prygif-accent` | Selected option border/bar, radio accent, focus rings |
| `--prygif-accent-soft` | Selected option background fill |
| `--prygif-warning-bg` | Long-clip warning panel fill |
| `--prygif-warning-line` | Long-clip warning panel border/left bar |
| `--prygif-warning-ink` | Long-clip warning text |
| `--prygif-error-ink` | Error message and failed-job status text |
| `--prygif-error-bg` | Error panel fill |
| `--prygif-error-line` | Error panel border |
| `--prygif-success-ink` | “Saved to Downloads” status text |
| `--prygif-disabled-bg` | Disabled primary button fill |
| `--prygif-disabled-ink` | Disabled primary button text |
| `--prygif-primary-bg` | Primary Grab button fill (inverse of the neutral ink/bg) |
| `--prygif-primary-ink` | Primary Grab button text |
| `--prygif-primary-hover-bg` | Primary button hover fill |
| `--prygif-primary-active-bg` | Primary button active fill |
| `--prygif-secondary-hover-bg` | Secondary button hover and unselected theme-option hover fill |
| `--prygif-thumb-bg` | Media thumbnail placeholder base |
| `--prygif-thumb-top` | Thumbnail placeholder gradient start |
| `--prygif-thumb-bottom` | Thumbnail placeholder gradient end |

## Quick comparison (dark mode)

| Theme | Dark background | Dark surface | Dark accent | Dark selection fill | Dark warning fill / border / text |
|---|---|---|---|---|---|
| OLED | `#000000` | `#0d0b12` | `#a67cc0` | `#241732` | `#2e172a` / `#b2639a` / `#f3c8e3` (Berry) |
| Aubergine Neutral (default) | `#0b0b0c` | `#181420` | `#a67cc0` | `#2a1d3a` | `#2e172a` / `#b2639a` / `#f3c8e3` (Berry) |
| Legacy Slate | `#0f1419` | `#171e25` | `#6cb6ff` | `#15283d` | `#30260f` / `#c08a22` / `#ffd88a` (yellow) |
| Teal Slate | `#0f1419` | `#171e25` | `#4fd1c5` | `#123b39` | `#30260f` / `#c08a22` / `#ffd88a` (yellow) |

---

## 1. OLED — dark only

- **Theme ID:** `oled`
- **Display name:** OLED
- **Status:** Shipped and selectable in dark mode since v0.4.0; replaces the retired Aubergine theme. Not listed in light mode.
- **Mood:** true-black canvas for OLED panels, with near-black violet cards and Aubergine's plum accent. Minimizes lit pixels while keeping the violet family.
- **Dark mode:** pure black background `#000000`, near-black violet surface `#0d0b12`, ink `#ece8f5`, muted `#a79fb9`, lines `#2f283c` / `#6a5d83`, plum accent `#a67cc0`, deeper selection fill `#241732`, Berry warning `#2e172a` / `#b2639a` / `#f3c8e3`, darker disabled/secondary-hover/thumbnail fills.
- **Light mode:** not offered. The CSS light column mirrors Aubergine Neutral's light tokens so that if OLED is stored while light mode is effectively active, the popup falls back to Aubergine Neutral automatically.

### Token pairs (copy-paste ready)

```css
/* Theme: oled — dark-only; light column mirrors Aubergine Neutral for fallback */
--prygif-bg: light-dark(#f6f3fa, #000000);
--prygif-surface: light-dark(#ffffff, #0d0b12);
--prygif-ink: light-dark(#1a1524, #ece8f5);
--prygif-muted: light-dark(#5d5470, #a79fb9);
--prygif-line: light-dark(#ded7ea, #2f283c);
--prygif-line-strong: light-dark(#8a77a8, #6a5d83);
--prygif-accent: light-dark(#74358f, #a67cc0);
--prygif-accent-soft: light-dark(#f1e8f8, #241732);
--prygif-warning-bg: light-dark(#fbe9f3, #2e172a);
--prygif-warning-line: light-dark(#b85e99, #b2639a);
--prygif-warning-ink: light-dark(#5a2148, #f3c8e3);
--prygif-error-ink: light-dark(#a1261b, #ffb4ab);
--prygif-error-bg: light-dark(#fdecea, #351c1c);
--prygif-error-line: light-dark(#e3a29a, #97483f);
--prygif-success-ink: light-dark(#0a6b38, #6fdc9d);
--prygif-disabled-bg: light-dark(#e3dced, #1b1723);
--prygif-disabled-ink: light-dark(#5d5470, #958da7);
--prygif-primary-bg: light-dark(#1a1524, #ece8f5);
--prygif-primary-ink: light-dark(#ffffff, #000000);
--prygif-primary-hover-bg: light-dark(#2b2239, #d5cfe2);
--prygif-primary-active-bg: light-dark(#100b18, #beb7ce);
--prygif-secondary-hover-bg: light-dark(#efebf5, #15121c);
--prygif-thumb-bg: light-dark(#e6e0ef, #14111b);
--prygif-thumb-top: light-dark(#ede8f4, #191521);
--prygif-thumb-bottom: light-dark(#ddd6e8, #0f0d15);
```

### Verified metrics

- Dark text pairs: minimum **5.57:1** (disabled text); light fallback minimum **5.30:1**
- Dark accent UI pairs: minimum **5.04:1** (accent on accent-soft); light fallback **6.66:1**
- `line-strong`: dark **3.27:1** on surface, **3.51:1** on background; light fallback **3.97:1** on surface, **3.62:1** on background
- Dark accent hue: **277.1°** / saturation **0.35**; light fallback **282.0°** / **0.46** (purple/plum family)

---

## 2. Aubergine Neutral — default for both modes

- **Theme ID:** `aubergine-neutral`
- **Display name:** Aubergine Neutral
- **Status:** Default palette for both modes since v0.4.0; selectable in Settings in both modes. Shipped as a selectable variant since v0.3.0.
- **Mood:** violet-tinted cards and plum accents. The dark background is near-neutral near-black `#0b0b0c`, so the violet tint lives in the surfaces, borders, and controls rather than the canvas. Light mode is violet-tinted paper with white cards.
- **Dark mode:** near-neutral near-black background `#0b0b0c`, violet-tinted surface `#181420`, soft lavender text `#ece8f5`, muted `#a79fb9`, plum accent `#a67cc0`, deep plum selection fill `#2a1d3a`, Berry warning `#2e172a` / `#b2639a` / `#f3c8e3`.
- **Light mode:** violet-tinted paper background `#f6f3fa`, white surface, ink `#1a1524`, muted `#5d5470`, plum accent `#74358f`, pale plum selection fill `#f1e8f8`, pale Berry warning `#fbe9f3` / `#b85e99` / `#5a2148`.

### Token pairs (copy-paste ready)

```css
/* Theme: aubergine-neutral — default palette for both modes */
--prygif-bg: light-dark(#f6f3fa, #0b0b0c);
--prygif-surface: light-dark(#ffffff, #181420);
--prygif-ink: light-dark(#1a1524, #ece8f5);
--prygif-muted: light-dark(#5d5470, #a79fb9);
--prygif-line: light-dark(#ded7ea, #2f283c);
--prygif-line-strong: light-dark(#8a77a8, #6a5d83);
--prygif-accent: light-dark(#74358f, #a67cc0);
--prygif-accent-soft: light-dark(#f1e8f8, #2a1d3a);
--prygif-warning-bg: light-dark(#fbe9f3, #2e172a);
--prygif-warning-line: light-dark(#b85e99, #b2639a);
--prygif-warning-ink: light-dark(#5a2148, #f3c8e3);
--prygif-error-ink: light-dark(#a1261b, #ffb4ab);
--prygif-error-bg: light-dark(#fdecea, #351c1c);
--prygif-error-line: light-dark(#e3a29a, #97483f);
--prygif-success-ink: light-dark(#0a6b38, #6fdc9d);
--prygif-disabled-bg: light-dark(#e3dced, #241f2f);
--prygif-disabled-ink: light-dark(#5d5470, #958da7);
--prygif-primary-bg: light-dark(#1a1524, #ece8f5);
--prygif-primary-ink: light-dark(#ffffff, #100d16);
--prygif-primary-hover-bg: light-dark(#2b2239, #d5cfe2);
--prygif-primary-active-bg: light-dark(#100b18, #beb7ce);
--prygif-secondary-hover-bg: light-dark(#efebf5, #211c2b);
--prygif-thumb-bg: light-dark(#e6e0ef, #241e30);
--prygif-thumb-top: light-dark(#ede8f4, #2b2438);
--prygif-thumb-bottom: light-dark(#ddd6e8, #1f1929);
```

### Verified metrics

- Text pairs: minimum **5.07:1** dark / **5.30:1** light
- Accent UI pairs: minimum **4.69:1** dark / **6.66:1** light
- `line-strong`: dark **3.02:1** on surface, **3.28:1** on background; light **3.97:1** on surface, **3.62:1** on background
- Accent hue: **277.1°** dark / **282.0°** light; saturation 0.35 / 0.46 (purple/plum family)

---

## 3. Legacy Slate — original blue (v0.2.0)

- **Theme ID:** `legacy-slate`
- **Display name:** Legacy Slate
- **Status:** Shipped and selectable in Settings since v0.3.0; accent restored to the original v0.2.0 blue in v0.3.1
- **What it is:** the original **v0.2.0** popup palette, before v0.2.1 swapped the accent to orchid-plum and v0.2.2 overhauled the theme to Aubergine + Berry. It keeps the cool blue-grey neutrals, the original blue accent and pale-blue selection fill, and the original yellow warning.
- **Dark mode:** blue-grey background `#0f1419`, slate surface `#171e25`, cool light text `#e8eef3`, muted `#a2b0bc`, light blue accent `#6cb6ff`, deep blue selection fill `#15283d`, yellow warning `#30260f` / `#c08a22` / `#ffd88a`, error fill `#351c1a` / border `#9a4a40` / text `#ffb4ab`.
- **Light mode:** cool light grey background `#f6f7f8`, white surface, ink `#0f1419`, muted `#536471`, blue accent `#0b63ce`, pale-blue selection `#e8f1fd`, pale yellow warning `#fff6db` / `#d99a00` / `#5c3d00`.
- **Blue accent and yellow warning are intentional here:** swapping the blue for purple or the warning for Berry would make it a different theme rather than Legacy Slate. For the teal-accented sibling that keeps every other token identical, see **Teal Slate** below.

### Token pairs (copy-paste ready)

```css
/* Theme: legacy-slate — original v0.2.0 palette (blue accent restored in v0.3.1) */
--prygif-bg: light-dark(#f6f7f8, #0f1419);
--prygif-surface: light-dark(#ffffff, #171e25);
--prygif-ink: light-dark(#0f1419, #e8eef3);
--prygif-muted: light-dark(#536471, #a2b0bc);
--prygif-line: light-dark(#d5dde2, #2f3b46);
--prygif-line-strong: light-dark(#7b8b96, #5a6c7c);
--prygif-accent: light-dark(#0b63ce, #6cb6ff);
--prygif-accent-soft: light-dark(#e8f1fd, #15283d);
--prygif-warning-bg: light-dark(#fff6db, #30260f);
--prygif-warning-line: light-dark(#d99a00, #c08a22);
--prygif-warning-ink: light-dark(#5c3d00, #ffd88a);
--prygif-error-ink: light-dark(#a1261b, #ffb4ab);
--prygif-error-bg: light-dark(#fdecea, #351c1a);
--prygif-error-line: light-dark(#e3a29a, #9a4a40);
--prygif-success-ink: light-dark(#0a6b38, #6fdc9d);
--prygif-disabled-bg: light-dark(#dde3e7, #252e37);
--prygif-disabled-ink: light-dark(#536471, #9aa8b5);
--prygif-primary-bg: light-dark(#0f1419, #e8eef3);
--prygif-primary-ink: light-dark(#ffffff, #0f1419);
--prygif-primary-hover-bg: light-dark(#232c35, #d3dde6);
--prygif-primary-active-bg: light-dark(#000000, #bcc9d4);
--prygif-secondary-hover-bg: light-dark(#eef1f3, #212c36);
--prygif-thumb-bg: light-dark(#e3e8ec, #232e38);
--prygif-thumb-top: light-dark(#e8ecef, #2a343d);
--prygif-thumb-bottom: light-dark(#dbe1e6, #222b33);
```

### History and metrics

- **v0.2.0 (first popup theme):** this exact palette, including the blue accent
  `--prygif-accent: light-dark(#0b63ce, #6cb6ff)` and
  `--prygif-accent-soft: light-dark(#e8f1fd, #15283d)`.
- **v0.2.1:** swapped only those two accent tokens to orchid-plum
  (`#872e78` / `#e39cd3` and `#faebf6` / `#351d30`). That orchid version was the
  last pre-overhaul look and was catalogued as Legacy Slate through v0.3.0.
- **v0.2.2 (overhaul):** introduced Aubergine and Berry; Legacy Slate was not
  shipped again until optional palettes arrived in v0.3.0.
- **v0.3.1:** restored Legacy Slate's blue accent and pale-blue selection fill to
  the v0.2.0 values; the other 23 tokens are unchanged.
- **Metrics (v0.3.1+ palette tests):** minimum text contrast **5.67:1** dark /
  **4.73:1** light; accent UI minimum **6.97:1** dark / **4.99:1** light;
  `line-strong` dark **3.10:1** on surface and **3.41:1** on background, light
  **3.51:1** on surface and **3.28:1** on background (light value updated from
  `#b9c4cc` in the pre-release review to clear 3:1 non-text contrast); accent hue
  **209.8°** dark / **212.9°** light, saturation 1.00 / 0.90. These meet the same
  contrast floors and the explicit blue accent guard (195–225°, saturation
  ≥ 0.50).

---

## 4. Teal Slate — Legacy Slate with teal accents (v0.4.9)

- **Theme ID:** `teal-slate`
- **Display name:** Teal Slate
- **Status:** Shipped and selectable in Settings in both modes since v0.4.9
- **What it is:** Legacy Slate's 25-token palette with only the accent pair
  swapped from blue to teal. All 23 other tokens — slate backgrounds and
  surfaces, cool text, lines, yellow warning, error, success, buttons, and
  thumbnails — are byte-for-byte identical to Legacy Slate, so it is the same
  theme with teal selection borders/bars, radio accents, focus rings, and
  selection fills.
- **Dark mode:** same slate neutrals as Legacy Slate; teal accent `#4fd1c5`,
  deep teal selection fill `#123b39`.
- **Light mode:** same cool light neutrals as Legacy Slate; deep teal accent
  `#0f766e`, pale teal selection fill `#e0f2ef`.
- **Yellow warning stays:** Teal Slate is not a Berry theme; only the two accent
  tokens differ from Legacy Slate.

### Token pairs (copy-paste ready)

```css
/* Theme: teal-slate — Legacy Slate neutrals with a teal accent pair (v0.4.9) */
--prygif-bg: light-dark(#f6f7f8, #0f1419);
--prygif-surface: light-dark(#ffffff, #171e25);
--prygif-ink: light-dark(#0f1419, #e8eef3);
--prygif-muted: light-dark(#536471, #a2b0bc);
--prygif-line: light-dark(#d5dde2, #2f3b46);
--prygif-line-strong: light-dark(#7b8b96, #5a6c7c);
--prygif-accent: light-dark(#0f766e, #4fd1c5);
--prygif-accent-soft: light-dark(#e0f2ef, #123b39);
--prygif-warning-bg: light-dark(#fff6db, #30260f);
--prygif-warning-line: light-dark(#d99a00, #c08a22);
--prygif-warning-ink: light-dark(#5c3d00, #ffd88a);
--prygif-error-ink: light-dark(#a1261b, #ffb4ab);
--prygif-error-bg: light-dark(#fdecea, #351c1a);
--prygif-error-line: light-dark(#e3a29a, #9a4a40);
--prygif-success-ink: light-dark(#0a6b38, #6fdc9d);
--prygif-disabled-bg: light-dark(#dde3e7, #252e37);
--prygif-disabled-ink: light-dark(#536471, #9aa8b5);
--prygif-primary-bg: light-dark(#0f1419, #e8eef3);
--prygif-primary-ink: light-dark(#ffffff, #0f1419);
--prygif-primary-hover-bg: light-dark(#232c35, #d3dde6);
--prygif-primary-active-bg: light-dark(#000000, #bcc9d4);
--prygif-secondary-hover-bg: light-dark(#eef1f3, #212c36);
--prygif-thumb-bg: light-dark(#e3e8ec, #232e38);
--prygif-thumb-top: light-dark(#e8ecef, #2a343d);
--prygif-thumb-bottom: light-dark(#dbe1e6, #222b33);
```

### Verified metrics

- Text pairs: minimum **5.54:1** dark / **4.73:1** light
- Accent UI pairs: minimum **6.58:1** dark / **4.72:1** light
- `line-strong`: dark **3.10:1** on surface, **3.41:1** on background; light **3.51:1** on surface, **3.28:1** on background
- Accent hue: **174.5°** dark / **175.3°** light; saturation 0.59 / 0.77
  (teal family guard: 165–190°, saturation ≥ 0.50)

---

## Theme picker behavior (implemented v0.3.0; OLED and mode filtering v0.4.0; Teal Slate v0.4.9)

Settings offers the available palettes as native radios with live swatches.
Keep these rules when touching palettes or adding another one:

1. Keep the Appearance mode (Browser / Light / Dark) and the palette choice
   independent: mode controls `color-scheme`, palette controls the token pairs.
   Also keep the UI names distinct: **Appearance** in the header, **Theme** in
   Settings.
2. The palette list follows the effective mode:
   - **dark** → OLED, Aubergine Neutral, Legacy Slate, Teal Slate
   - **light** → Aubergine Neutral, Legacy Slate, Teal Slate
   OLED is never rendered in light mode. Browser mode updates the list live from
   `prefers-color-scheme`; switching the header Appearance control updates it via
   the root `data-prygif-theme` attribute.
3. There is one shared palette preference. `lib/theme.ts` exposes
   `themePalettesForMode` and `resolveThemePaletteForMode`: light-mode OLED
   resolves to `aubergine-neutral`, while Neutral, Legacy Slate, and Teal Slate
   apply in both modes. In light mode, Settings shows
   `OLED is available in dark mode.` below the existing mode note.
4. Give each theme a stable ID and a complete light/dark pair for all 25 tokens;
   do not leave missing tokens to silently fall back to another theme. Preview
   swatches work because each palette block is selected by
   `[data-prygif-palette='<id>']` and can be applied to a nested element. OLED's
   light column mirrors Aubergine Neutral so light fallback works in CSS alone.
5. `data-prygif-palette` is always set after boot/init, including for the default
   `aubergine-neutral`; only non-default palettes are stored in
   `prygif.palette.v1`. `public/theme-boot.js` duplicates the keys/attributes and
   default fallback on purpose; `tests/unit/theme.test.ts` executes it against
   the TypeScript constants.
6. `tests/unit/theme-palette.test.ts` parses every palette block and enforces
   token completeness plus contrast floors (text ≥ 4.5:1, accent UI ≥ 3:1,
   `line-strong` ≥ 3:1 in both modes), OLED's pure-black dark bg and Neutral-light mirroring,
   and per-palette accent hue guards (OLED/Aubergine Neutral purple/plum
   270–340° saturation ≥ 0.30; Legacy Slate blue 195–225° saturation ≥ 0.50;
   Teal Slate teal 165–190° saturation ≥ 0.50). It also checks that Teal Slate
   equals Legacy Slate on all 23 non-accent tokens.
7. To add a palette: add its ID and label to `THEME_PALETTES` /
   `THEME_PALETTE_LABELS` in `lib/theme.ts`, add a full 25-token block in
   `entrypoints/popup/style.css`, update the mode lists/default/fallback and the
   `public/theme-boot.js` allowlist, and extend palette/Settings tests. The
   Settings picker renders the mode-filtered list automatically. Settings is
   spaced to fit all four dark-mode cards (three in light) within 380×600.
