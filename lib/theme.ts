export const THEME_PREFERENCES = ['browser', 'light', 'dark'] as const;

export type ThemePreference = (typeof THEME_PREFERENCES)[number];

export const THEME_STORAGE_KEY = 'xgif.theme.v1';
export const THEME_ROOT_ATTRIBUTE = 'data-xgif-theme';

type ReadStorage = Pick<Storage, 'getItem'>;
type WriteStorage = Pick<Storage, 'setItem' | 'removeItem'>;

function isThemePreference(value: unknown): value is ThemePreference {
  return value === 'browser' || value === 'light' || value === 'dark';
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

export function initializeTheme(): ThemePreference {
  const preference = readThemePreference();
  applyThemePreference(preference);
  return preference;
}
