export const THEME_PREFERENCES = ['browser', 'light', 'dark'] as const;

export type ThemePreference = (typeof THEME_PREFERENCES)[number];

export const THEME_STORAGE_KEY = 'xgif.theme.v1';
export const THEME_ROOT_ATTRIBUTE = 'data-xgif-theme';

export const THEME_PALETTES = ['aubergine', 'aubergine-neutral', 'legacy-slate'] as const;
export type ThemePalette = (typeof THEME_PALETTES)[number];
export const THEME_PALETTE_LABELS: Record<ThemePalette, string> = {
  aubergine: 'Aubergine',
  'aubergine-neutral': 'Aubergine Neutral',
  'legacy-slate': 'Legacy Slate',
};
export const DEFAULT_THEME_PALETTE: ThemePalette = 'aubergine';
export const PALETTE_STORAGE_KEY = 'xgif.palette.v1';
export const PALETTE_ROOT_ATTRIBUTE = 'data-xgif-palette';

type ReadStorage = Pick<Storage, 'getItem'>;
type WriteStorage = Pick<Storage, 'setItem' | 'removeItem'>;

function isThemePreference(value: unknown): value is ThemePreference {
  return value === 'browser' || value === 'light' || value === 'dark';
}

function isThemePalette(value: unknown): value is ThemePalette {
  return typeof value === 'string' && (THEME_PALETTES as readonly string[]).includes(value);
}

function getPopupStorage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

function getRootElement(): HTMLElement | null {
  try {
    return typeof document === 'undefined' ? null : document.documentElement;
  } catch {
    return null;
  }
}

export function normalizeThemePreference(value: unknown): ThemePreference {
  return isThemePreference(value) ? value : 'browser';
}

export function readThemePreference(
  storage: ReadStorage | null = getPopupStorage(),
): ThemePreference {
  if (storage === null) return 'browser';
  try {
    return normalizeThemePreference(storage.getItem(THEME_STORAGE_KEY));
  } catch {
    return 'browser';
  }
}

export function saveThemePreference(
  preference: ThemePreference,
  storage: WriteStorage | null = getPopupStorage(),
): void {
  if (storage === null) return;
  try {
    if (preference === 'browser') {
      storage.removeItem(THEME_STORAGE_KEY);
    } else {
      storage.setItem(THEME_STORAGE_KEY, preference);
    }
  } catch {
    // Storage can be unavailable or read-only; the in-session theme still applies.
  }
}

export function applyThemePreference(
  preference: ThemePreference,
  root: HTMLElement | null = getRootElement(),
): void {
  if (root === null) return;
  if (preference === 'browser') {
    root.removeAttribute(THEME_ROOT_ATTRIBUTE);
  } else {
    root.setAttribute(THEME_ROOT_ATTRIBUTE, preference);
  }
}

export function normalizeThemePalette(value: unknown): ThemePalette {
  return isThemePalette(value) ? value : DEFAULT_THEME_PALETTE;
}

export function readThemePalette(
  storage: ReadStorage | null = getPopupStorage(),
): ThemePalette {
  if (storage === null) return DEFAULT_THEME_PALETTE;
  try {
    return normalizeThemePalette(storage.getItem(PALETTE_STORAGE_KEY));
  } catch {
    return DEFAULT_THEME_PALETTE;
  }
}

export function saveThemePalette(
  palette: ThemePalette,
  storage: WriteStorage | null = getPopupStorage(),
): void {
  if (storage === null) return;
  try {
    if (palette === DEFAULT_THEME_PALETTE) {
      storage.removeItem(PALETTE_STORAGE_KEY);
    } else {
      storage.setItem(PALETTE_STORAGE_KEY, palette);
    }
  } catch {
    // Storage can be unavailable or read-only; the in-session palette still applies.
  }
}

export function applyThemePalette(
  palette: ThemePalette,
  root: HTMLElement | null = getRootElement(),
): void {
  if (root === null) return;
  if (palette === DEFAULT_THEME_PALETTE) {
    root.removeAttribute(PALETTE_ROOT_ATTRIBUTE);
  } else {
    root.setAttribute(PALETTE_ROOT_ATTRIBUTE, palette);
  }
}

export function initializeTheme(): ThemePreference {
  const preference = readThemePreference();
  applyThemePreference(preference);
  applyThemePalette(readThemePalette());
  return preference;
}
