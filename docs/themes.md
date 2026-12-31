# XGif popup theme catalog

> **Status:** source reference for the three palettes shipped in the popup's **Settings** screen since v0.3.0: **Aubergine** (default), **Aubergine Neutral**, and **Legacy Slate**. The token values below are the ones in `entrypoints/popup/style.css`.
>
> **Last updated:** 2026-12-31 · applies to popup **v0.3.1**

## How themes work

- A theme is one complete set of the 25 `--xgif-*` tokens declared as
  `light-dark(light, dark)` pairs in `entrypoints/popup/style.css`. Aubergine is
  defined on `:root, [data-xgif-palette='aubergine']`; the other two are
  `[data-xgif-palette='aubergine-neutral']` and
  `[data-xgif-palette='legacy-slate']`.
- The **Browser / Light / Dark** control in the popup header chooses the
  *Appearance mode* (it sets `color-scheme`; Browser follows Brave via
  `prefers-color-scheme`). The **Theme** radios in Settings choose the palette.
  The two are independent, so every theme defines **both** a light and a dark
  value for every token.
- The selected palette is stored in popup-local Web Storage under
  `xgif.palette.v1`; the root attribute `data-xgif-palette` is set only for
  non-default palettes. Selecting Aubergine clears both. `theme-boot.js` reads
  the mode and palette keys before first paint.
- Each palette's swatch preview is a nested element with its own
  `data-xgif-palette`, so it renders that palette's real tokens in the current
  mode even while another palette is active.
- Entries below are dark-first because that is where the themes are judged most
  often, but the light companion is included so each entry is complete.
- Dark mode is where the theme identity shows most: background, surface tint,
  accent, selection fill, and warning are what make one theme feel different
  from another.
- Theme IDs are stable kebab-case names used by `xgif.palette.v1` and the
  `THEME_PALETTES`/`THEME_PALETTE_LABELS` constants in `lib/theme.ts`.

### Contrast and validation rules

Every palette in this catalog keeps the popup contrast floors (and
`tests/unit/theme-palette.test.ts` enforces them for all three palettes):

| Pair type | Minimum |
|---|---|
| Normal text on its background (ink, muted, placeholder/hint, warning, error, success, primary button normal/hover/active, disabled) | 4.5:1 |
| Accent against background, surface, and accent-soft (selection border/bar, radio accent, focus ring) | 3:1 |
| Dark `line-strong` against dark surface and background | 3:1 |
| Accent hue family for purple/plum themes | hue 270–340°, saturation ≥ 0.30 |

`error-*` and `success-ink` are status tokens and are normally shared across
themes; `warning-*` is theme-specific (Aubergine uses Berry, Legacy Slate keeps
yellow).

## Token reference

| Token | What it styles |
|---|---|
| `--xgif-bg` | Popup base background, behind cards and the header |
| `--xgif-surface` | Cards, option rows, theme-switch container, job cards |
| `--xgif-ink` | Primary text |
| `--xgif-muted` | Secondary text, hints, version, badge, inactive theme icons |
| `--xgif-line` | Dividers and regular card/option borders |
| `--xgif-line-strong` | Badge border, secondary button border; dark-mode strong borders are contrast-guarded |
| `--xgif-accent` | Selected option border/bar, radio accent, focus rings |
| `--xgif-accent-soft` | Selected option background fill |
| `--xgif-warning-bg` | Long-clip warning panel fill |
| `--xgif-warning-line` | Long-clip warning panel border/left bar |
| `--xgif-warning-ink` | Long-clip warning text |
| `--xgif-error-ink` | Error message and failed-job status text |
| `--xgif-error-bg` | Error panel fill |
| `--xgif-error-line` | Error panel border |
| `--xgif-success-ink` | “Saved to Downloads” status text |
| `--xgif-disabled-bg` | Disabled primary button fill |
| `--xgif-disabled-ink` | Disabled primary button text |
| `--xgif-primary-bg` | Primary Grab button fill (inverse of the neutral ink/bg) |
| `--xgif-primary-ink` | Primary Grab button text |
| `--xgif-primary-hover-bg` | Primary button hover fill |
| `--xgif-primary-active-bg` | Primary button active fill |
| `--xgif-secondary-hover-bg` | Secondary button hover and unselected theme-option hover fill |
| `--xgif-thumb-bg` | Media thumbnail placeholder base |
| `--xgif-thumb-top` | Thumbnail placeholder gradient start |
| `--xgif-thumb-bottom` | Thumbnail placeholder gradient end |

## Quick comparison (dark mode)

| Theme | Dark background | Dark surface | Dark accent | Dark selection fill | Dark warning fill / border / text |
|---|---|---|---|---|---|
| Aubergine | `#100d16` | `#181420` | `#a67cc0` | `#2a1d3a` | `#2e172a` / `#b2639a` / `#f3c8e3` (Berry) |
| Aubergine Neutral | `#0b0b0c` | `#181420` | `#a67cc0` | `#2a1d3a` | `#2e172a` / `#b2639a` / `#f3c8e3` (Berry) |
| Legacy Slate | `#0f1419` | `#171e25` | `#6cb6ff` | `#15283d` | `#30260f` / `#c08a22` / `#ffd88a` (yellow) |

---

## 1. Aubergine — current default

- **Theme ID:** `aubergine`
- **Display name:** Aubergine
- **Status:** Current default and selectable in Settings since v0.3.0 (palette unchanged since v0.2.2; v0.2.3–0.2.4 only changed the header controls/layout)
- **Mood:** violet-tinted charcoal and plum. Every neutral (background, cards, borders, disabled fills, thumbnails) shares the same purple undertone as the muted purple accent.
- **Dark mode:** deep violet-black background `#100d16`, violet-tinted surface `#181420`, soft lavender text `#ece8f5`, muted `#a79fb9`, plum accent `#a67cc0`, deep plum selection fill `#2a1d3a`, Berry warning `#2e172a` / `#b2639a` / `#f3c8e3`.
- **Light mode:** violet-tinted paper background `#f6f3fa`, white surface, ink `#1a1524`, muted `#5d5470`, plum accent `#74358f`, pale plum selection fill `#f1e8f8`, pale Berry warning `#fbe9f3` / `#b85e99` / `#5a2148`.

### Token pairs (copy-paste ready)

```css
/* Theme: aubergine — current default (v0.2.2 through v0.2.4) */
--xgif-bg: light-dark(#f6f3fa, #100d16);
--xgif-surface: light-dark(#ffffff, #181420);
--xgif-ink: light-dark(#1a1524, #ece8f5);
--xgif-muted: light-dark(#5d5470, #a79fb9);
--xgif-line: light-dark(#ded7ea, #2f283c);
--xgif-line-strong: light-dark(#b9afcf, #6a5d83);
--xgif-accent: light-dark(#74358f, #a67cc0);
--xgif-accent-soft: light-dark(#f1e8f8, #2a1d3a);
--xgif-warning-bg: light-dark(#fbe9f3, #2e172a);
--xgif-warning-line: light-dark(#b85e99, #b2639a);
--xgif-warning-ink: light-dark(#5a2148, #f3c8e3);
--xgif-error-ink: light-dark(#a1261b, #ffb4ab);
--xgif-error-bg: light-dark(#fdecea, #351c1c);
--xgif-error-line: light-dark(#e3a29a, #97483f);
--xgif-success-ink: light-dark(#0a6b38, #6fdc9d);
--xgif-disabled-bg: light-dark(#e3dced, #241f2f);
--xgif-disabled-ink: light-dark(#5d5470, #958da7);
--xgif-primary-bg: light-dark(#1a1524, #ece8f5);
--xgif-primary-ink: light-dark(#ffffff, #100d16);
--xgif-primary-hover-bg: light-dark(#2b2239, #d5cfe2);
--xgif-primary-active-bg: light-dark(#100b18, #beb7ce);
--xgif-secondary-hover-bg: light-dark(#efebf5, #211c2b);
--xgif-thumb-bg: light-dark(#e6e0ef, #241e30);
--xgif-thumb-top: light-dark(#ede8f4, #2b2438);
--xgif-thumb-bottom: light-dark(#ddd6e8, #1f1929);
```

### Verified metrics (current palette test)

- Dark text pairs: minimum **5.07:1**; light: minimum **5.30:1**
- Accent UI pairs: minimum **4.69:1** dark / **6.66:1** light
- Dark `line-strong`: **3.02:1** on surface, **3.21:1** on background
- Accent hue: **277.1°** dark / **282.0°** light; saturation 0.35 / 0.46 (purple family)

---

## 2. Aubergine Neutral — neutral-black carbon copy

- **Theme ID:** `aubergine-neutral`
- **Display name:** Aubergine Neutral
- **Status:** Shipped and selectable in Settings since v0.3.0
- **Relationship to Aubergine:** exact carbon copy of the Aubergine token set with **one dark token changed**:
  - Dark `--xgif-bg`: `#0b0b0c` (near-neutral black) instead of `#100d16` (violet-black)
  - Everything else is identical — including light mode, dark surface `#181420`, accent `#a67cc0`, selection `#2a1d3a`, Berry warning, error/success, controls, and thumbnails.
- **Mood:** the same Aubergine cards and plum accent sitting on a neutral near-black canvas instead of a violet-tinted one. The violet tint is still visible in the surfaces and borders; the page background itself is neutral.
- **When to use it:** for users who want the Aubergine accents but a more neutral/less purple-dark backdrop.

### Token pairs (copy-paste ready)

```css
/* Theme: aubergine-neutral — Aubergine with neutral-black dark background */
--xgif-bg: light-dark(#f6f3fa, #0b0b0c);
--xgif-surface: light-dark(#ffffff, #181420);
--xgif-ink: light-dark(#1a1524, #ece8f5);
--xgif-muted: light-dark(#5d5470, #a79fb9);
--xgif-line: light-dark(#ded7ea, #2f283c);
--xgif-line-strong: light-dark(#b9afcf, #6a5d83);
--xgif-accent: light-dark(#74358f, #a67cc0);
--xgif-accent-soft: light-dark(#f1e8f8, #2a1d3a);
--xgif-warning-bg: light-dark(#fbe9f3, #2e172a);
--xgif-warning-line: light-dark(#b85e99, #b2639a);
--xgif-warning-ink: light-dark(#5a2148, #f3c8e3);
--xgif-error-ink: light-dark(#a1261b, #ffb4ab);
--xgif-error-bg: light-dark(#fdecea, #351c1c);
--xgif-error-line: light-dark(#e3a29a, #97483f);
--xgif-success-ink: light-dark(#0a6b38, #6fdc9d);
--xgif-disabled-bg: light-dark(#e3dced, #241f2f);
--xgif-disabled-ink: light-dark(#5d5470, #958da7);
--xgif-primary-bg: light-dark(#1a1524, #ece8f5);
--xgif-primary-ink: light-dark(#ffffff, #100d16);
--xgif-primary-hover-bg: light-dark(#2b2239, #d5cfe2);
--xgif-primary-active-bg: light-dark(#100b18, #beb7ce);
--xgif-secondary-hover-bg: light-dark(#efebf5, #211c2b);
--xgif-thumb-bg: light-dark(#e6e0ef, #241e30);
--xgif-thumb-top: light-dark(#ede8f4, #2b2438);
--xgif-thumb-bottom: light-dark(#ddd6e8, #1f1929);
```

### Contrast check for the neutral background

Changing only the dark background keeps every contrast pair valid and slightly
improves the background-based ratios (2026-12-31 calculation; now covered by
the multi-palette `theme-palette.test.ts` suite):

| Pair | Aubergine dark | Aubergine Neutral dark |
|---|---|---|
| ink / bg | 15.97:1 | 16.33:1 |
| muted / bg | 7.61:1 | 7.78:1 |
| accent / bg | 5.74:1 | 5.87:1 |
| line-strong / bg | 3.21:1 | 3.28:1 |
| line-strong / surface | 3.02:1 | 3.02:1 (unchanged) |

If a later theme needs neutral **surfaces** as well as a neutral background, that
would be a separate theme; this entry intentionally keeps Aubergine's surfaces
and accents untouched.

---

## 3. Legacy Slate — original blue (v0.2.0)

- **Theme ID:** `legacy-slate`
- **Display name:** Legacy Slate
- **Status:** Shipped and selectable in Settings since v0.3.0; accent color restored to the original v0.2.0 blue in v0.3.1
- **What it is:** the original **v0.2.0** popup palette, before v0.2.1 swapped
  the accent to orchid-plum and v0.2.2 overhauled the theme to Aubergine + Berry.
  It keeps the cool blue-grey neutrals, the original blue accent and pale-blue
  selection fill, and the original yellow warning.
- **Dark mode:** blue-grey background `#0f1419`, slate surface `#171e25`, cool
  light text `#e8eef3`, muted `#a2b0bc`, light blue accent `#6cb6ff`, deep blue
  selection fill `#15283d`, yellow warning `#30260f` / `#c08a22` / `#ffd88a`,
  error fill `#351c1a` / border `#9a4a40` / text `#ffb4ab`.
- **Light mode:** cool light grey background `#f6f7f8`, white surface, ink
  `#0f1419`, muted `#536471`, blue accent `#0b63ce`, pale-blue selection
  `#e8f1fd`, pale yellow warning `#fff6db` / `#d99a00` / `#5c3d00`.
- **Blue accent and yellow warning are intentional here:** swapping the blue for
  purple or the warning for Berry would make it a different theme rather than
  Legacy Slate.

### Token pairs (copy-paste ready)

```css
/* Theme: legacy-slate — original v0.2.0 palette (blue accent restored in v0.3.1) */
--xgif-bg: light-dark(#f6f7f8, #0f1419);
--xgif-surface: light-dark(#ffffff, #171e25);
--xgif-ink: light-dark(#0f1419, #e8eef3);
--xgif-muted: light-dark(#536471, #a2b0bc);
--xgif-line: light-dark(#d5dde2, #2f3b46);
--xgif-line-strong: light-dark(#b9c4cc, #5a6c7c);
--xgif-accent: light-dark(#0b63ce, #6cb6ff);
--xgif-accent-soft: light-dark(#e8f1fd, #15283d);
--xgif-warning-bg: light-dark(#fff6db, #30260f);
--xgif-warning-line: light-dark(#d99a00, #c08a22);
--xgif-warning-ink: light-dark(#5c3d00, #ffd88a);
--xgif-error-ink: light-dark(#a1261b, #ffb4ab);
--xgif-error-bg: light-dark(#fdecea, #351c1a);
--xgif-error-line: light-dark(#e3a29a, #9a4a40);
--xgif-success-ink: light-dark(#0a6b38, #6fdc9d);
--xgif-disabled-bg: light-dark(#dde3e7, #252e37);
--xgif-disabled-ink: light-dark(#536471, #9aa8b5);
--xgif-primary-bg: light-dark(#0f1419, #e8eef3);
--xgif-primary-ink: light-dark(#ffffff, #0f1419);
--xgif-primary-hover-bg: light-dark(#232c35, #d3dde6);
--xgif-primary-active-bg: light-dark(#000000, #bcc9d4);
--xgif-secondary-hover-bg: light-dark(#eef1f3, #212c36);
--xgif-thumb-bg: light-dark(#e3e8ec, #232e38);
--xgif-thumb-top: light-dark(#e8ecef, #2a343d);
--xgif-thumb-bottom: light-dark(#dbe1e6, #222b33);
```

### History and metrics

- **v0.2.0 (first popup theme):** this exact palette, including the blue accent
  `--xgif-accent: light-dark(#0b63ce, #6cb6ff)` and
  `--xgif-accent-soft: light-dark(#e8f1fd, #15283d)`.
- **v0.2.1:** swapped only those two accent tokens to orchid-plum
  (`#872e78` / `#e39cd3` and `#faebf6` / `#351d30`). That orchid version was the
  last pre-overhaul look and was catalogued as Legacy Slate through v0.3.0.
- **v0.2.2 (overhaul):** replaced the full palette with Aubergine and the yellow
  warning with Berry. Compared with Aubergine, 23 of the 25 tokens differ;
  `--xgif-error-ink` and `--xgif-success-ink` are the same.
- **v0.3.1:** restored Legacy Slate's blue accent and pale-blue selection fill to
  the v0.2.0 values; the other 23 tokens are unchanged.
- **Metrics (v0.3.1 palette tests):** minimum text contrast **5.67:1** dark /
  **4.73:1** light; accent UI minimum **6.97:1** dark / **4.99:1** light; dark
  `line-strong` **3.10:1** on surface and **3.41:1** on background; accent hue
  **209.8°** dark / **212.9°** light, saturation 1.00 / 0.90. These meet the same
  contrast floors and the explicit blue accent guard (195–225°, saturation
  ≥ 0.50).

---

## Theme picker behavior (implemented in v0.3.0)

Settings offers the palettes above as native radios with live swatches. Keep
these rules when touching palettes or adding another one:

1. Keep the Appearance mode (Browser / Light / Dark) and the palette choice
   independent: mode controls `color-scheme`, palette controls the token pairs.
   Also keep the UI names distinct: **Appearance** in the header, **Theme** in
   Settings.
2. Give each theme a stable ID and a complete light/dark pair for all 25 tokens;
   do not leave missing tokens to silently fall back to another theme. Preview
   swatches work because each palette block is selected by
   `[data-xgif-palette='<id>']` and can be applied to a nested element.
3. `tests/unit/theme-palette.test.ts` parses every palette block and enforces
   token completeness plus contrast floors (text ≥ 4.5:1, accent UI ≥ 3:1, dark
   `line-strong` ≥ 3:1). `tests/unit/theme.test.ts` executes
   `public/theme-boot.js` against the shared storage keys/attributes.
4. Accent hue guards are per palette: Aubergine and Aubergine Neutral stay in the
   purple/plum family (270–340°, saturation ≥ 0.30); Legacy Slate stays blue
   (195–225°, saturation ≥ 0.50). A future theme with a different accent hue
   needs its own explicit guard rather than weakening another theme's rule.
5. To add a palette: add its ID and label to `THEME_PALETTES` /
   `THEME_PALETTE_LABELS` in `lib/theme.ts`, add a full 25-token block in
   `entrypoints/popup/style.css`, allow the ID for pre-paint application in
   `public/theme-boot.js`, and extend the palette tests. The Settings picker
   renders `THEME_PALETTES` automatically.
