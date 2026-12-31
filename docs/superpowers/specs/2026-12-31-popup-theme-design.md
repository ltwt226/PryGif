# PryGif popup theme — design

Status: **approved** (2026-12-31). Short design for a small change.

## Intent and why

The PryGif popup currently has only a light appearance (`--prygif-*` tokens in
`components/popup/popup.css`). The user asked for a dark theme and for the popup
to follow the browser's theme by default until they choose another theme.

## Goals

- A dark popup theme with the same layout and information as the light theme.
- A first-run default of **Browser**, which follows Brave's light/dark UI theme
  live (including while the popup is open).
- A visible **Browser / Light / Dark** choice in the popup header. Selecting
  Light or Dark pins that theme; selecting Browser returns to following Brave.
- The chosen preference is remembered across popup opens, browser restarts, and
  extension reloads.
- The correct theme is applied before the first painted frame, with no flash of
  the wrong palette.
- Both themes keep readable contrast for text, controls, focus rings, and
  status colors; native controls (radio buttons, scrollbars) follow the chosen
  theme.

## Non-goals / anti-goals

- No new presets, job behavior, storage schema, permissions, or background
  changes.
- No custom accent color picker or automatic theme by time of day.
- No redesign of the popup layout beyond making room for the theme control.
- No per-site theming or changes to X pages; PryGif's content scripts stay
  untouched.
- Do not change the light palette's existing appearance (other than tokens
  needed for the new control).

## Constraints

- Pure Brave MV3 extension; no remote code or services.
- The popup currently owns no persisted state: job state and the last preset live
  in `browser.storage.local`, owned by the background worker.
- Chromium extension pages resolve `prefers-color-scheme` from Brave's UI theme,
  which is the browser-theme signal available without extra APIs.
- Popup width is 380px with 16px horizontal padding.

## Approaches considered

1. **Header segmented control (chosen).** A compact three-option
   `Browser / Light / Dark` radio group sits in the popup header beside the
   existing `LOCAL ONLY` badge. It takes one click to switch, adds no row, and
   keeps the setting visible in every popup state. The header becomes slightly
   taller and the badge groups with the title on the left.
2. **Footer dropdown.** A labeled native `<select>` at the bottom of the popup.
   More room for descriptive option text, but adds a row to every popup state
   and requires two interactions to change. Not chosen.

Both approaches keep the theme as a popup-only preference. For persistence, a
dedicated popup-local Web Storage key is used instead of `browser.storage.local`:
it is synchronous, so the right palette can be applied during popup startup
without an asynchronous read and flash; the theme is not needed by the
background worker or offscreen document. This is a deliberate, narrow exception
to "background owns persisted state" for a popup-only UI preference.

## Design

### Theme preference

- Three values: `browser`, `light`, `dark`. Missing, unreadable, or invalid
  stored values resolve to `browser`.
- A small framework-free helper in `lib/theme.ts` owns the preference type,
  validation, reading/writing the popup-local preference key, and applying the
  explicit override to the document root.
- `browser` is represented by the absence of an override attribute on `<html>`;
  `light` and `dark` set an explicit `data-prygif-theme` value.
- The theme control lives in the header. On mount the popup reads the saved
  preference. Changing it updates the document root and saves immediately; if
  storage is unavailable the theme still changes for the current popup session.

### CSS and palette

- Theme tokens move to `:root` so `html`/`body` can share the popup background
  and `color-scheme` with the React tree. Each semantic token is declared once
  with `light-dark(lightValue, darkValue)`; `:root` sets `color-scheme: light
  dark`, so Browser mode follows Brave's `prefers-color-scheme` live without
  JavaScript.
- Explicit `data-prygif-theme="dark"` / `"light"` rules set `color-scheme: dark` /
  `light`, overriding the browser preference in either direction without a
  second copy of the palette. `color-scheme` also applies to native controls.
- The dark theme remaps the existing semantic tokens (`--prygif-bg`, surface,
  ink, muted, lines, accent, accent-soft, warning, error, success, disabled,
  thumb, and button states). Hardcoded light-only colors in `popup.css` become
  tokens so every component is themed through the same names.
- `entrypoints/popup/main.tsx` applies the saved preference before rendering
  React; the popup header's theme control is the only new UI.
- The primary button uses explicit primary-background/ink/hover/active tokens so
  it can invert cleanly in dark mode instead of assuming dark ink means a dark
  button. Secondary hover and disabled states are tokenized too.

### Accessibility

- The control uses native radio inputs inside a labeled group
  (`aria-label="Theme"`), so arrow-key navigation and single-choice semantics
  come from the platform. Each option has a visible text label and title.
- Focus is shown on the option wrapper with a 2px accent outline and 2px offset;
  selected and unselected states are distinguishable without color alone.
- Selected state remains high-contrast in both themes (inverse of background
  and ink). All text/background, control boundary, and focus-ring pairs must meet
  WCAG contrast targets in both palettes; verify with a contrast script rather
  than by eye.

### Testing

- Unit tests for theme normalization, storage fallback/invalid values, applying
  and clearing the root override, and the theme control's initial value, change
  behavior, and persistence.
- Component tests for light/dark control states and accessibility labels.
- Contrast computation check for both palettes during verification.
- Existing unit/e2e suites, compile, production build, and manifest guard must
  still pass. Production `.output/chrome-mv3` must hold the production build at
  the end.
- Version bumps minor (new feature) and the decision is recorded in
  `docs/decisions.md`; handbook/README notes are updated where relevant.

## Left to the builder

Exact dark palette values, exact token names for new button/thumbnail states,
and how the header lays out the segmented control at 380px are builder calls,
provided contrast and the 380px boundary hold.
