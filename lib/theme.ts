import { useEffect, useState } from 'react';

export const THEME_PREFERENCES = ['browser', 'light', 'dark'] as const;

export type ThemePreference = (typeof THEME_PREFERENCES)[number];
export type EffectiveThemeMode = 'light' | 'dark';

export const THEME_STORAGE_KEY = 'prygif.theme.v1';
export const THEME_ROOT_ATTRIBUTE = 'data-prygif-theme';

export const THEME_PALETTES = [
  'oled',
  'aubergine-neutral',
  'legacy-slate',
  'teal-slate',
] as const;
export type ThemePalette = (typeof THEME_PALETTES)[number];
export const THEME_PALETTE_LABELS: Record<ThemePalette, string> = {
  oled: 'OLED',
  'aubergine-neutral': 'Aubergine Neutral',
  'legacy-slate': 'Legacy Slate',
  'teal-slate': 'Teal Slate',
};
export const DEFAULT_THEME_PALETTE: ThemePalette = 'aubergine-neutral';
export const PALETTE_STORAGE_KEY = 'prygif.palette.v1';
export const PALETTE_ROOT_ATTRIBUTE = 'data-prygif-palette';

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

export function themePalettesForMode(mode: EffectiveThemeMode): readonly ThemePalette[] {
  return mode === 'dark'
    ? ['oled', 'aubergine-neutral', 'legacy-slate', 'teal-slate']
    : ['aubergine-neutral', 'legacy-slate', 'teal-slate'];
}

export function resolveThemePaletteForMode(
  palette: ThemePalette,
  mode: EffectiveThemeMode,
): ThemePalette {
  return mode === 'light' && palette === 'oled' ? 'aubergine-neutral' : palette;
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
  root.setAttribute(PALETTE_ROOT_ATTRIBUTE, palette);
}

export function prefersDarkColorScheme(): boolean {
  try {
    return (
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches
    );
  } catch {
    return false;
  }
}

export function readEffectiveThemeMode(root: HTMLElement | null = getRootElement()): EffectiveThemeMode {
  try {
    const applied = root?.getAttribute(THEME_ROOT_ATTRIBUTE);
    if (applied === 'light' || applied === 'dark') return applied;
  } catch {
    // Fall through to the browser color-scheme preference.
  }
  return prefersDarkColorScheme() ? 'dark' : 'light';
}

export function useEffectiveThemeMode(): EffectiveThemeMode {
  const [mode, setMode] = useState<EffectiveThemeMode>(() => readEffectiveThemeMode());

  useEffect(() => {
    const update = () => setMode(readEffectiveThemeMode());
    let media: MediaQueryList | null = null;
    try {
      media =
        typeof window !== 'undefined' && typeof window.matchMedia === 'function'
          ? window.matchMedia('(prefers-color-scheme: dark)')
          : null;
    } catch {
      media = null;
    }

    let observer: MutationObserver | null = null;
    try {
      if (
        typeof MutationObserver !== 'undefined' &&
        typeof document !== 'undefined' &&
        document.documentElement
      ) {
        observer = new MutationObserver(update);
        observer.observe(document.documentElement, {
          attributes: true,
          attributeFilter: [THEME_ROOT_ATTRIBUTE],
        });
      }
    } catch {
      observer = null;
    }

    const onChange = () => update();
    if (media) {
      if (typeof media.addEventListener === 'function') {
        media.addEventListener('change', onChange);
      } else if (typeof media.addListener === 'function') {
        media.addListener(onChange);
      }
    }

    update();
    return () => {
      observer?.disconnect();
      if (media) {
        if (typeof media.removeEventListener === 'function') {
          media.removeEventListener('change', onChange);
        } else if (typeof media.removeListener === 'function') {
          media.removeListener(onChange);
        }
      }
    };
  }, []);

  return mode;
}

export function initializeTheme(): ThemePreference {
  const preference = readThemePreference();
  applyThemePreference(preference);
  applyThemePalette(readThemePalette());
  return preference;
}
