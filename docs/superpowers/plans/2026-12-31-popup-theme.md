# Popup Theme Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a dark popup theme that follows Brave's theme by default and remembers an explicit Browser, Light, or Dark choice from a header control.

**Architecture:** Theme preference (`browser | light | dark`) lives in popup-local Web Storage so it can be read synchronously, with a blocking `public/theme-boot.js` applying an explicit override before first paint. `lib/theme.ts` owns the constants and helpers; a self-contained `ThemeToggle` radio group sits in the popup header. CSS tokens use `light-dark()` and `color-scheme`, so Browser mode follows `prefers-color-scheme` live and explicit overrides win without a second palette copy.

**Tech Stack:** TypeScript, React 19, WXT 0.21, CSS custom properties (`light-dark()`, `color-scheme`, `:has()`), Vitest/Testing Library, Playwright against installed Brave.

**Spec:** `docs/superpowers/specs/2026-12-31-popup-theme-design.md`

## Global Constraints

- No new permissions, host permissions, CSP changes, or background/offscreen/job/preset schema changes. The popup writes only its own theme key; job state remains background-owned in `prygif.state.v1`.
- Theme values are exactly `'browser' | 'light' | 'dark'`; missing, invalid, or unreadable preference resolves to `'browser'`. Key: `prygif.theme.v1`; root override attribute: `data-prygif-theme`.
- Theme control: header radio group labeled `Theme` with options `Browser`, `Light`, `Dark`, one click each.
- Light appearance stays unchanged; dark is a semantic token remap. Preserve `380px` popup width with no horizontal overflow.
- Contrast floors: normal text ≥ 4.5:1, focus/accent UI ≥ 3:1, both themes.
- Version bumps minor to `0.2.0`; `package.json` is the only version source. Finish with a production build in `.output/chrome-mv3` and a passing `verify:manifest`.
- Node on Windows: prepend `C:\Program Files\nodejs` to `PATH`; use `npm.cmd`.

## Review Focus

These are the uncovered input/failure classes most likely to bite users. Each has a test in the task that owns the code:

1. **Existing install or corrupt value:** no theme key, `'system'`, invalid string, or storage shape garbage → behaves as Browser, never throws.
2. **Storage unavailable:** `localStorage.getItem`/`setItem`/`removeItem` throws → popup still works and an in-session selection applies without persisting.
3. **Browser theme changes while open:** Browser mode follows live; explicit Light/Dark ignores it, including after reload.
4. **Pre-paint boot drift:** the blocking boot script's key/attribute must match `lib/theme.ts` constants, or explicit overrides flash the wrong palette.
5. **Header crowding / keyboard focus at 380px:** all three options stay visible, radios remain keyboard-focusable despite visually hidden inputs, and the focus outline is visible.

---

### Task 1: Theme preference helpers and pre-paint boot

**Files:**
- Create: `lib/theme.ts`
- Create: `public/theme-boot.js`
- Create: `tests/unit/theme.test.ts`
- Modify: `entrypoints/popup/main.tsx`
- Modify: `entrypoints/popup/index.html`

**Interfaces:**
- Consumes: none.
- Produces (from `lib/theme.ts`):
  - `export const THEME_PREFERENCES = ['browser', 'light', 'dark'] as const;`
  - `export type ThemePreference = (typeof THEME_PREFERENCES)[number];`
  - `export const THEME_STORAGE_KEY = 'prygif.theme.v1';`
  - `export const THEME_ROOT_ATTRIBUTE = 'data-prygif-theme';`
  - `export function normalizeThemePreference(value: unknown): ThemePreference;`
  - `export function readThemePreference(storage?: Pick<Storage, 'getItem'> | null): ThemePreference;`
  - `export function saveThemePreference(preference: ThemePreference, storage?: Pick<Storage, 'setItem' | 'removeItem'> | null): void;`
  - `export function applyThemePreference(preference: ThemePreference, root?: HTMLElement | null): void;`
  - `export function initializeTheme(): ThemePreference;` (reads, applies, returns).

- [ ] **Step 1: Install dependencies in the worktree**

Run: `npm.cmd install` from the worktree root. Expected: exits 0 and creates `node_modules/`.

- [ ] **Step 2: Write the failing tests in `tests/unit/theme.test.ts`**

Import the helpers above. Use jsdom `window.localStorage` and `document.documentElement`; in `afterEach`, `cleanup()`, `localStorage.clear()`, and `document.documentElement.removeAttribute(THEME_ROOT_ATTRIBUTE)`. Tests:

```ts
it('normalizes valid preferences and falls back to browser for anything else', () => {
  expect(normalizeThemePreference('browser')).toBe('browser');
  expect(normalizeThemePreference('light')).toBe('light');
  expect(normalizeThemePreference('dark')).toBe('dark');
  for (const bad of [undefined, null, '', 'system', 'DARK', 1, {}, []]) {
    expect(normalizeThemePreference(bad)).toBe('browser');
  }
});

it('reads browser when missing, invalid, unavailable, or throwing', () => {
  // missing -> browser; valid saved light/dark -> same; invalid 'sepia' -> browser
  // storage null -> browser; storage.getItem throwing -> browser
});

it('saves light/dark under the key, removes it for browser, and swallows storage errors', () => {
  // saveThemePreference('dark') -> getItem(THEME_STORAGE_KEY) === 'dark'
  // saveThemePreference('light') -> 'light'
  // saveThemePreference('browser') -> getItem === null
  // null storage and throwing storage do not throw
});

it('applies explicit overrides and clears the attribute for browser', () => {
  // apply 'dark' -> getAttribute(THEME_ROOT_ATTRIBUTE) === 'dark'
  // apply 'light' -> 'light'
  // apply 'browser' -> getAttribute === null; null root does not throw
});

it('initializeTheme applies the stored preference before returning it', () => {
  // empty -> returns 'browser', no attribute; stored 'light' -> returns 'light', attribute light
});

it('keeps the pre-paint boot script aligned with the shared constants', () => {
  const source = readFileSync(new URL('../../public/theme-boot.js', import.meta.url), 'utf8');
  // Execute new Function('window', 'document', source) with a fake window.localStorage
  // whose getItem only returns a value when called with THEME_STORAGE_KEY.
  // 'dark' -> documentElement.setAttribute called once with (THEME_ROOT_ATTRIBUTE, 'dark');
  // 'light' -> same with 'light'; 'browser', 'sepia', null -> neither setAttribute nor removeAttribute;
  // throwing getItem -> no throw and no setAttribute.
});
```

- [ ] **Step 3: Run the tests to verify they fail**

Run: `npm.cmd test -- tests/unit/theme.test.ts`
Expected: FAIL because `lib/theme.ts` does not exist.

- [ ] **Step 4: Implement `lib/theme.ts`**

Default storage/root resolution is evaluated per call inside `try/catch` (`window.localStorage`, `document.documentElement`) so missing globals or blocked storage fall back safely. `readThemePreference`: `storage == null` → `browser`; `getItem(THEME_STORAGE_KEY)` → `normalizeThemePreference`; any exception → `browser`. `saveThemePreference`: `browser` calls `removeItem(THEME_STORAGE_KEY)`, otherwise `setItem(THEME_STORAGE_KEY, preference)`; all storage exceptions swallowed. `applyThemePreference`: `browser` removes `THEME_ROOT_ATTRIBUTE`; `light`/`dark` sets it; `root == null` is a no-op. `initializeTheme` calls read then apply and returns the preference.

- [ ] **Step 5: Add the boot script and wire startup**

- `public/theme-boot.js`: classic-script IIFE. Inside `try`, read `window.localStorage.getItem('prygif.theme.v1')`; if the value is `'light'` or `'dark'`, call `document.documentElement.setAttribute('data-prygif-theme', value)`. Empty `catch` — do nothing on unavailable storage. No removing needed (fresh document has no attribute).
- `entrypoints/popup/index.html`: in `<head>`, before `<title>`, add `<script src="/theme-boot.js"></script>` (blocking, no `defer`/`async`).
- `entrypoints/popup/main.tsx`: import `initializeTheme` from `../../lib/theme` and call `initializeTheme()` once before `createRoot(root).render(...)`.

- [ ] **Step 6: Run the tests to verify they pass**

Run: `npm.cmd test -- tests/unit/theme.test.ts`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add lib/theme.ts public/theme-boot.js tests/unit/theme.test.ts entrypoints/popup/main.tsx entrypoints/popup/index.html
git commit -m "feat: add popup theme preference boot"
```

---

### Task 2: Header ThemeToggle control

**Files:**
- Create: `components/popup/ThemeToggle.tsx`
- Create: `tests/unit/theme-toggle.test.tsx`
- Modify: `components/popup/PopupView.tsx`
- Modify: `tests/unit/popup-view.test.tsx`

**Interfaces:**
- Consumes: `ThemePreference`, `readThemePreference`, `saveThemePreference`, `applyThemePreference`, `THEME_STORAGE_KEY`, `THEME_ROOT_ATTRIBUTE` from `lib/theme.ts`.
- Produces: `export function ThemeToggle(): ReactElement` (no props). It owns the preference state for the header and uses a `useId()`-scoped radio `name`.

- [ ] **Step 1: Write failing tests**

`tests/unit/theme-toggle.test.tsx` — clear `localStorage` and remove `THEME_ROOT_ATTRIBUTE` in `beforeEach`/`afterEach`; call `cleanup()`. Cases:

```tsx
it('defaults to Browser with no stored preference', () => {
  render(<ThemeToggle />);
  const group = screen.getByRole('radiogroup', { name: 'Theme' });
  expect(within(group).getAllByRole('radio').map(r => r.getAttribute('value'))).toEqual(['browser', 'light', 'dark']);
  expect(within(group).getByRole('radio', { name: 'Browser' })).toBeChecked();
  expect(within(group).getByRole('radio', { name: 'Light' })).not.toBeChecked();
  expect(within(group).getByRole('radio', { name: 'Dark' })).not.toBeChecked();
  expect(localStorage.getItem(THEME_STORAGE_KEY)).toBeNull();
  expect(document.documentElement.getAttribute(THEME_ROOT_ATTRIBUTE)).toBeNull();
});

it('reflects a stored explicit theme on mount', () => {
  // localStorage.setItem(THEME_STORAGE_KEY, 'dark'); render;
  // Dark checked; documentElement attribute === 'dark'
});

it('switches theme, persists light/dark, and clears the key for browser', () => {
  // render default; click Dark -> checked, saved 'dark', root attr 'dark'
  // click Light -> checked, saved 'light', root attr 'light'
  // click Browser -> checked, key null, root attr null
});

it('applies an in-session choice when storage writes fail', () => {
  // vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
  // render; click Dark; Dark checked and root attr 'dark' (no thrown error)
});
```

Click the radio via `fireEvent.click(screen.getByRole('radio', { name: 'Dark' }))`. In `tests/unit/popup-view.test.tsx`, extend the existing header test to assert `screen.getByRole('radiogroup', { name: 'Theme' })` exists.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm.cmd test -- tests/unit/theme-toggle.test.tsx tests/unit/popup-view.test.tsx`
Expected: FAIL because `ThemeToggle` does not exist and the header has no theme group.

- [ ] **Step 3: Implement `ThemeToggle` and header placement**

`ThemeToggle` initializes `useState<ThemePreference>(readThemePreference)`, applies the preference in `useEffect` whenever it changes, and on radio change does `setPreference(next)` then `saveThemePreference(next)`. Options (value, visible label, `title`): `browser` → `Browser` / `Follow browser theme`; `light` → `Light` / `Always use light theme`; `dark` → `Dark` / `Always use dark theme`. Markup:

```tsx
<div className="prygif-theme" role="radiogroup" aria-label="Theme">
  {OPTIONS.map(option => {
    const selected = preference === option.id;
    return (
      <label key={option.id} className={`prygif-theme-option${selected ? ' is-selected' : ''}`} title={option.title}>
        <input
          type="radio"
          name={groupName}
          value={option.id}
          checked={selected}
          onChange={() => handleChange(option.id)}
        />
        <span>{option.label}</span>
      </label>
    );
  })}
</div>
```

In `PopupView`, wrap the heading and badge in `<div className="prygif-header-main">` and place `<ThemeToggle />` after it inside `<header className="prygif-header">`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm.cmd test -- tests/unit/theme-toggle.test.tsx tests/unit/popup-view.test.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add components/popup/ThemeToggle.tsx components/popup/PopupView.tsx tests/unit/theme-toggle.test.tsx tests/unit/popup-view.test.tsx
git commit -m "feat: add header theme toggle"
```

---

### Task 3: Theme tokens, dark palette, and control styling

**Files:**
- Create: `tests/unit/theme-palette.test.ts`
- Modify: `entrypoints/popup/style.css`
- Modify: `components/popup/popup.css`

**Interfaces:**
- Consumes: DOM hooks `data-prygif-theme="light" | "dark"` and class names from `ThemeToggle`.
- Produces: tokenized CSS consumed by all popup components; no TypeScript API.

- [ ] **Step 1: Write the failing palette test**

`tests/unit/theme-palette.test.ts` reads `entrypoints/popup/style.css`. Parse the first `:root { ... }` block for lines matching `--prygif-<name>: light-dark(#rrggbb, #rrggbb);`. Assert the token set equals exactly:

`bg, surface, ink, muted, line, line-strong, accent, accent-soft, warning-bg, warning-line, warning-ink, error-ink, error-bg, error-line, success-ink, disabled-bg, disabled-ink, primary-bg, primary-ink, primary-hover-bg, primary-active-bg, secondary-hover-bg, thumb-bg, thumb-top, thumb-bottom`.

Also assert the CSS contains `color-scheme: light dark` on `:root`, `color-scheme: light` on `:root[data-prygif-theme='light']`, and `color-scheme: dark` on `:root[data-prygif-theme='dark']`. Compute WCAG contrast from the parsed values for both themes (index 0 = light, 1 = dark):

- Text pairs (≥ 4.5 in both): `ink/bg`, `ink/surface`, `ink/accent-soft`, `ink/secondary-hover-bg`, `muted/bg`, `muted/surface`, `muted/accent-soft`, `warning-ink/warning-bg`, `error-ink/error-bg`, `error-ink/surface`, `success-ink/surface`, `success-ink/bg`, `primary-ink/primary-bg`, `primary-ink/primary-hover-bg`, `primary-ink/primary-active-bg`, `disabled-ink/disabled-bg`.
- Accent UI pairs (≥ 3 in both): `accent/bg`, `accent/surface`, `accent/accent-soft`.
- Dark-only UI pairs (≥ 3 in dark): `line-strong/surface`, `line-strong/bg`. (Light `line-strong` stays as before.)

- [ ] **Step 2: Run the test to verify it fails**

Run: `npm.cmd test -- tests/unit/theme-palette.test.ts`
Expected: FAIL because `style.css` has no `light-dark()` tokens.

- [ ] **Step 3: Move tokens to `style.css` with the exact palette**

```css
:root {
  color-scheme: light dark;

  --prygif-bg: light-dark(#f6f7f8, #0f1419);
  --prygif-surface: light-dark(#ffffff, #171e25);
  --prygif-ink: light-dark(#0f1419, #e8eef3);
  --prygif-muted: light-dark(#536471, #a2b0bc);
  --prygif-line: light-dark(#d5dde2, #2f3b46);
  --prygif-line-strong: light-dark(#b9c4cc, #5a6c7c);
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
}

:root[data-prygif-theme='light'] { color-scheme: light; }
:root[data-prygif-theme='dark'] { color-scheme: dark; }

html,
body {
  background: var(--prygif-bg);
  color: var(--prygif-ink);
}
```

Keep the existing `body { width: 380px; margin: 0; overflow-x: hidden; font-family: ... }` and `button { font: inherit; }`.

- [ ] **Step 4: Update `popup.css` and style the header control**

- Remove the `--prygif-*` token declarations from `.prygif-popup`; keep its box-sizing, width, padding, background, color, font, line-height, text-align.
- Replace hardcoded colors: thumb background → `var(--prygif-thumb-bg)`; placeholder gradient stops → `var(--prygif-thumb-top)` / `var(--prygif-thumb-bottom)`; primary button text/border/background/hover/active → `var(--prygif-primary-ink)` and the primary tokens (including `:disabled` keeping disabled tokens); secondary hover background → `var(--prygif-secondary-hover-bg)`.
- Header layout: `.prygif-header` becomes `display: flex; align-items: center; justify-content: space-between; gap: 10px; padding-bottom: 10px; border-bottom: 1px solid var(--prygif-line);`. Add `.prygif-header-main { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; min-width: 0; }`. Keep `.prygif-heading` unchanged.
- Add:

```css
.prygif-theme {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 2px;
  padding: 2px;
  border: 1px solid var(--prygif-line);
  border-radius: 7px;
  background: var(--prygif-surface);
}

.prygif-theme-option {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 24px;
  padding: 3px 6px;
  border-radius: 5px;
  color: var(--prygif-muted);
  font-size: 11px;
  font-weight: 600;
  line-height: 1.2;
  white-space: nowrap;
  cursor: pointer;
  user-select: none;
}

.prygif-theme-option input[type='radio'] {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: 0;
  opacity: 0;
  pointer-events: none;
}

@media (hover: hover) {
  .prygif-theme-option:not(.is-selected):hover {
    background: var(--prygif-secondary-hover-bg);
    color: var(--prygif-ink);
  }
}

.prygif-theme-option.is-selected {
  background: var(--prygif-primary-bg);
  color: var(--prygif-primary-ink);
}

.prygif-theme-option:has(input:focus-visible) {
  z-index: 1;
  outline: 2px solid var(--prygif-accent);
  outline-offset: 2px;
}
```

- [ ] **Step 5: Run the palette test and full unit suite**

Run: `npm.cmd test -- tests/unit/theme-palette.test.ts` → PASS.
Run: `npm.cmd test` → all PASS.

- [ ] **Step 6: Commit**

```bash
git add entrypoints/popup/style.css components/popup/popup.css tests/unit/theme-palette.test.ts
git commit -m "feat: add dark popup palette and theme styles"
```

---

### Task 4: Brave e2e coverage, version bump, docs, and final verification

**Files:**
- Create: `tests/e2e/theme.spec.ts`
- Modify: `package.json`, `package-lock.json` (via `npm.cmd version minor --no-git-tag-version`)
- Modify: `docs/decisions.md`
- Modify: `docs/agent.md`
- Modify: `AGENTS.md`
- Modify: `README.md`

**Interfaces:**
- Consumes: all prior task deliverables.
- Produces: release `0.2.0`, production build, updated docs.

- [ ] **Step 1: Add `tests/e2e/theme.spec.ts`**

Use `launchWithExtension(profileDir())` (copy the `profileDir`/`test.info().outputPath('brave-profile')` helper from other e2e specs). One test, always closing the context in `finally`:

1. Open a new page; set `await page.emulateMedia({ colorScheme: 'dark' })`; `await page.goto(\`chrome-extension://\${extensionId}/popup.html\`)`.
2. Theme group is visible, Browser is checked, and `getComputedStyle(document.body).backgroundColor` is `rgb(15, 20, 25)`. All three labels fit inside the 380px viewport (`document.documentElement.scrollWidth <= 380` and every `.prygif-theme-option` has `getBoundingClientRect().right <= 380`).
3. Keyboard focus check: click empty popup body, press `Tab`; the first radio (Browser) receives focus, its wrapping label matches `:has(input:focus-visible)`, and its computed `outlineStyle` is `solid` with `outlineWidth` `2px`.
4. `emulateMedia({ colorScheme: 'light' })` → background becomes `rgb(246, 247, 248)` while Browser stays checked (live follow).
5. Click the `Dark` label (`page.getByRole('radiogroup', { name: 'Theme' }).locator('label').filter({ hasText: 'Dark' }).click()` because the native input is visually hidden). Assert Dark checked, `localStorage.getItem('prygif.theme.v1') === 'dark'`, background dark; emulate light → background stays dark.
6. Reload → Dark checked and background dark; click `Light`; emulate dark → background stays light; reload → Light checked and background light.
7. Click `Browser`; assert localStorage key is `null`; emulate dark → background dark, then light → background light; reload with light emulation → Browser checked and background light.

Use `expect.poll` around computed background reads after emulation/click/reload. Set emulation explicitly before each navigation so the expected scheme does not rely on Playwright preserving it across reloads.

- [ ] **Step 2: Run e2e**

If `tests/fixtures/.cache/sample-360.mp4` is missing, run `npm.cmd run fixtures:e2e`. Then run `npm.cmd run test:e2e`.
Expected: 10 Playwright tests pass (extraction 3, pipeline 2, job-flow 4, theme 1), including the new theme test. If Chromium rejects `light-dark()` or the boot script path, fix CSS/boot path now before continuing.

- [ ] **Step 3: Bump the version**

Run: `npm.cmd version minor --no-git-tag-version`
Expected: `package.json` and `package-lock.json` show `0.2.0`.

- [ ] **Step 4: Update docs**

- `docs/decisions.md`: add a newest-first entry dated 2026-12-31 titled with the popup theme decision. Record: Browser default and live follow via `prefers-color-scheme`; header `Browser / Light / Dark` radio group; explicit Light/Dark override; preference key `prygif.theme.v1` in popup-local Web Storage as a deliberate narrow exception to background-owned storage (synchronous pre-paint read, popup-only UI preference, no permissions); CSS `light-dark()` + `color-scheme` with dark semantic token remap and measured contrast; no job/preset/background changes; version 0.2.0.
- `docs/agent.md`: update last-updated/current version to `0.2.0`; add theme row to §2; mention `lib/theme.ts`, `ThemeToggle`, `public/theme-boot.js`, and the theme CSS contract in §3/§4 or §5 as fits; update §7 e2e counts to 10 with theme 1; update unit test file/test counts to actual output; add a theme recipe row to §10; note the popup-only storage exception.
- `AGENTS.md`: update "Current version: 0.2.0"; mention theme module/control in layout; add popup theme bullets (Browser default, remembered explicit choice, no new permissions) under "What we're building".
- `README.md`: add a theme bullet to "The idea in one breath" (follows Brave's theme by default; Browser/Light/Dark choice remembered); update the version text from `0.1.1` to `0.2.0`; optionally link the theme design/plan under Docs.

Do not claim manual real-Brave smoke for the theme; report automated coverage and what remains manual.

- [ ] **Step 5: Final verification**

Run from the worktree, in order:

```powershell
npm.cmd run compile
npm.cmd test
npm.cmd run build
npm.cmd run verify:manifest
npm.cmd run test:e2e
npm.cmd run build
npm.cmd run verify:manifest
```

Expected: compile clean; all unit tests pass; production build succeeds; `manifest OK`; e2e 10/10; final `manifest OK` with `.output/chrome-mv3` holding the production build. Confirm `.output/chrome-mv3/popup.html` references the existing `theme-boot.js` and `.output/chrome-mv3/theme-boot.js` exists.

- [ ] **Step 6: Commit**

```bash
git add tests/e2e/theme.spec.ts package.json package-lock.json docs/decisions.md docs/agent.md AGENTS.md README.md
git commit -m "feat: remember popup theme and add dark mode"
```
