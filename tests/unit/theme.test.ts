import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_THEME_PALETTE,
  PALETTE_ROOT_ATTRIBUTE,
  PALETTE_STORAGE_KEY,
  THEME_PALETTES,
  THEME_PALETTE_LABELS,
  THEME_PREFERENCES,
  THEME_ROOT_ATTRIBUTE,
  THEME_STORAGE_KEY,
  applyThemePalette,
  applyThemePreference,
  initializeTheme,
  normalizeThemePalette,
  normalizeThemePreference,
  readThemePalette,
  readThemePreference,
  resolveThemePaletteForMode,
  saveThemePalette,
  saveThemePreference,
  themePalettesForMode,
} from '../../lib/theme';

afterEach(() => {
  localStorage.clear();
  document.documentElement.removeAttribute(THEME_ROOT_ATTRIBUTE);
  document.documentElement.removeAttribute(PALETTE_ROOT_ATTRIBUTE);
});

describe('theme preference helpers', () => {
  it('keeps the supported preference values', () => {
    expect(THEME_PREFERENCES).toEqual(['browser', 'light', 'dark']);
    expect(THEME_STORAGE_KEY).toBe('prygif.theme.v1');
    expect(THEME_ROOT_ATTRIBUTE).toBe('data-prygif-theme');
  });

  it('normalizes valid preferences and falls back to browser for anything else', () => {
    expect(normalizeThemePreference('browser')).toBe('browser');
    expect(normalizeThemePreference('light')).toBe('light');
    expect(normalizeThemePreference('dark')).toBe('dark');
    for (const bad of [undefined, null, '', 'system', 'DARK', 1, {}, []]) {
      expect(normalizeThemePreference(bad)).toBe('browser');
    }
  });

  it('reads browser when missing, invalid, unavailable, or throwing', () => {
    expect(readThemePreference()).toBe('browser');

    localStorage.setItem(THEME_STORAGE_KEY, 'light');
    expect(readThemePreference()).toBe('light');
    expect(readThemePreference(localStorage)).toBe('light');

    localStorage.setItem(THEME_STORAGE_KEY, 'dark');
    expect(readThemePreference()).toBe('dark');

    for (const invalid of ['sepia', 'system', 'DARK', '']) {
      localStorage.setItem(THEME_STORAGE_KEY, invalid);
      expect(readThemePreference()).toBe('browser');
    }

    expect(readThemePreference(null)).toBe('browser');
    const throwingStorage = {
      getItem: vi.fn(() => {
        throw new Error('storage blocked');
      }),
    };
    expect(readThemePreference(throwingStorage)).toBe('browser');
  });

  it('saves light and dark, clears the key for browser, and swallows storage errors', () => {
    saveThemePreference('dark');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');

    saveThemePreference('light', localStorage);
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');

    saveThemePreference('browser');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBeNull();

    expect(() => saveThemePreference('dark', null)).not.toThrow();

    const throwingStorage = {
      setItem: vi.fn(() => {
        throw new Error('set blocked');
      }),
      removeItem: vi.fn(() => {
        throw new Error('remove blocked');
      }),
    };
    expect(() => saveThemePreference('dark', throwingStorage)).not.toThrow();
    expect(() => saveThemePreference('browser', throwingStorage)).not.toThrow();
    expect(throwingStorage.setItem).toHaveBeenCalledWith(THEME_STORAGE_KEY, 'dark');
    expect(throwingStorage.removeItem).toHaveBeenCalledWith(THEME_STORAGE_KEY);
  });

  it('applies explicit overrides and clears the attribute for browser', () => {
    applyThemePreference('dark');
    expect(document.documentElement.getAttribute(THEME_ROOT_ATTRIBUTE)).toBe('dark');

    applyThemePreference('light');
    expect(document.documentElement.getAttribute(THEME_ROOT_ATTRIBUTE)).toBe('light');

    applyThemePreference('browser');
    expect(document.documentElement.getAttribute(THEME_ROOT_ATTRIBUTE)).toBeNull();

    const root = document.createElement('div');
    applyThemePreference('dark', root);
    expect(root.getAttribute(THEME_ROOT_ATTRIBUTE)).toBe('dark');
    expect(() => applyThemePreference('light', null)).not.toThrow();
  });
});

describe('theme palette helpers', () => {
  it('keeps OLED, Aubergine Neutral (default), Legacy Slate, and Teal Slate', () => {
    expect(THEME_PALETTES).toEqual(['oled', 'aubergine-neutral', 'legacy-slate', 'teal-slate']);
    expect(THEME_PALETTE_LABELS).toEqual({
      oled: 'OLED',
      'aubergine-neutral': 'Aubergine Neutral',
      'legacy-slate': 'Legacy Slate',
      'teal-slate': 'Teal Slate',
    });
    expect(DEFAULT_THEME_PALETTE).toBe('aubergine-neutral');
    expect(PALETTE_STORAGE_KEY).toBe('prygif.palette.v1');
    expect(PALETTE_ROOT_ATTRIBUTE).toBe('data-prygif-palette');
  });

  it('exposes OLED only in dark mode and resolves light-mode OLED to Aubergine Neutral', () => {
    expect(themePalettesForMode('dark')).toEqual([
      'oled',
      'aubergine-neutral',
      'legacy-slate',
      'teal-slate',
    ]);
    expect(themePalettesForMode('light')).toEqual([
      'aubergine-neutral',
      'legacy-slate',
      'teal-slate',
    ]);

    expect(resolveThemePaletteForMode('oled', 'dark')).toBe('oled');
    expect(resolveThemePaletteForMode('aubergine-neutral', 'dark')).toBe('aubergine-neutral');
    expect(resolveThemePaletteForMode('legacy-slate', 'dark')).toBe('legacy-slate');
    expect(resolveThemePaletteForMode('teal-slate', 'dark')).toBe('teal-slate');
    expect(resolveThemePaletteForMode('oled', 'light')).toBe('aubergine-neutral');
    expect(resolveThemePaletteForMode('aubergine-neutral', 'light')).toBe('aubergine-neutral');
    expect(resolveThemePaletteForMode('legacy-slate', 'light')).toBe('legacy-slate');
    expect(resolveThemePaletteForMode('teal-slate', 'light')).toBe('teal-slate');
  });

  it('normalizes valid palettes and falls back to Aubergine Neutral for anything else', () => {
    for (const palette of THEME_PALETTES) {
      expect(normalizeThemePalette(palette)).toBe(palette);
    }
    for (const bad of [undefined, null, '', 'aubergine', 'AUBERGINE', 'OLED', 'legacy', 'teal', 'TEAL-SLATE', 'sepia', 1, {}, []]) {
      expect(normalizeThemePalette(bad)).toBe('aubergine-neutral');
    }
  });

  it('reads Aubergine Neutral when missing, invalid, unavailable, or throwing', () => {
    expect(readThemePalette()).toBe('aubergine-neutral');

    localStorage.setItem(PALETTE_STORAGE_KEY, 'oled');
    expect(readThemePalette()).toBe('oled');
    expect(readThemePalette(localStorage)).toBe('oled');

    localStorage.setItem(PALETTE_STORAGE_KEY, 'legacy-slate');
    expect(readThemePalette()).toBe('legacy-slate');
    expect(readThemePalette(localStorage)).toBe('legacy-slate');

    localStorage.setItem(PALETTE_STORAGE_KEY, 'teal-slate');
    expect(readThemePalette()).toBe('teal-slate');
    expect(readThemePalette(localStorage)).toBe('teal-slate');

    localStorage.setItem(PALETTE_STORAGE_KEY, 'aubergine-neutral');
    expect(readThemePalette()).toBe('aubergine-neutral');

    for (const invalid of ['aubergine', 'sepia', 'OLED', '']) {
      localStorage.setItem(PALETTE_STORAGE_KEY, invalid);
      expect(readThemePalette()).toBe('aubergine-neutral');
    }

    expect(readThemePalette(null)).toBe('aubergine-neutral');
    const throwingStorage = {
      getItem: vi.fn(() => {
        throw new Error('storage blocked');
      }),
    };
    expect(readThemePalette(throwingStorage)).toBe('aubergine-neutral');
  });

  it('saves non-default palettes, clears the key for Aubergine Neutral, and swallows storage errors', () => {
    saveThemePalette('oled');
    expect(localStorage.getItem(PALETTE_STORAGE_KEY)).toBe('oled');

    saveThemePalette('legacy-slate', localStorage);
    expect(localStorage.getItem(PALETTE_STORAGE_KEY)).toBe('legacy-slate');

    saveThemePalette('teal-slate');
    expect(localStorage.getItem(PALETTE_STORAGE_KEY)).toBe('teal-slate');

    saveThemePalette('aubergine-neutral');
    expect(localStorage.getItem(PALETTE_STORAGE_KEY)).toBeNull();

    expect(() => saveThemePalette('legacy-slate', null)).not.toThrow();

    const throwingStorage = {
      setItem: vi.fn(() => {
        throw new Error('set blocked');
      }),
      removeItem: vi.fn(() => {
        throw new Error('remove blocked');
      }),
    };
    expect(() => saveThemePalette('legacy-slate', throwingStorage)).not.toThrow();
    expect(() => saveThemePalette('aubergine-neutral', throwingStorage)).not.toThrow();
    expect(throwingStorage.setItem).toHaveBeenCalledWith(PALETTE_STORAGE_KEY, 'legacy-slate');
    expect(throwingStorage.removeItem).toHaveBeenCalledWith(PALETTE_STORAGE_KEY);
  });

  it('always sets the applied palette attribute, including the default', () => {
    applyThemePalette('legacy-slate');
    expect(document.documentElement.getAttribute(PALETTE_ROOT_ATTRIBUTE)).toBe('legacy-slate');

    applyThemePalette('teal-slate');
    expect(document.documentElement.getAttribute(PALETTE_ROOT_ATTRIBUTE)).toBe('teal-slate');

    applyThemePalette('oled');
    expect(document.documentElement.getAttribute(PALETTE_ROOT_ATTRIBUTE)).toBe('oled');

    applyThemePalette('aubergine-neutral');
    expect(document.documentElement.getAttribute(PALETTE_ROOT_ATTRIBUTE)).toBe('aubergine-neutral');

    applyThemePalette('aubergine-neutral');
    expect(document.documentElement.getAttribute(PALETTE_ROOT_ATTRIBUTE)).toBe('aubergine-neutral');

    const root = document.createElement('div');
    applyThemePalette('oled', root);
    expect(root.getAttribute(PALETTE_ROOT_ATTRIBUTE)).toBe('oled');
    expect(() => applyThemePalette('aubergine-neutral', null)).not.toThrow();
  });

  it('initializes the root from stored mode and palette independently', () => {
    expect(initializeTheme()).toBe('browser');
    expect(document.documentElement.getAttribute(THEME_ROOT_ATTRIBUTE)).toBeNull();
    expect(document.documentElement.getAttribute(PALETTE_ROOT_ATTRIBUTE)).toBe('aubergine-neutral');

    localStorage.setItem(THEME_STORAGE_KEY, 'dark');
    localStorage.setItem(PALETTE_STORAGE_KEY, 'scripts');
    document.documentElement.setAttribute(THEME_ROOT_ATTRIBUTE, 'light');
    document.documentElement.setAttribute(PALETTE_ROOT_ATTRIBUTE, 'oled');
    expect(initializeTheme()).toBe('dark');
    expect(document.documentElement.getAttribute(THEME_ROOT_ATTRIBUTE)).toBe('dark');
    expect(document.documentElement.getAttribute(PALETTE_ROOT_ATTRIBUTE)).toBe('aubergine-neutral');

    localStorage.setItem(THEME_STORAGE_KEY, 'browser');
    localStorage.setItem(PALETTE_STORAGE_KEY, 'legacy-slate');
    document.documentElement.setAttribute(THEME_ROOT_ATTRIBUTE, 'dark');
    expect(initializeTheme()).toBe('browser');
    expect(document.documentElement.getAttribute(THEME_ROOT_ATTRIBUTE)).toBeNull();
    expect(document.documentElement.getAttribute(PALETTE_ROOT_ATTRIBUTE)).toBe('legacy-slate');

    localStorage.setItem(PALETTE_STORAGE_KEY, 'teal-slate');
    expect(initializeTheme()).toBe('browser');
    expect(document.documentElement.getAttribute(PALETTE_ROOT_ATTRIBUTE)).toBe('teal-slate');
  });
});

describe('pre-paint theme boot script', () => {
  const source = readFileSync(resolve(process.cwd(), 'public/theme-boot.js'), 'utf8');

  function runBoot(values: Record<string, unknown> = {}, throws = false) {
    const setAttribute = vi.fn();
    const removeAttribute = vi.fn();
    const getItem = vi.fn((key: string) => {
      if (throws) throw new Error('storage blocked');
      return Object.prototype.hasOwnProperty.call(values, key) ? values[key] : null;
    });
    const fakeWindow = { localStorage: { getItem } };
    const fakeDocument = { documentElement: { setAttribute, removeAttribute } };
    const execute = new Function('window', 'document', source);
    expect(() => execute(fakeWindow, fakeDocument)).not.toThrow();
    return { getItem, setAttribute, removeAttribute };
  }

  it.each([
    [{}, [[PALETTE_ROOT_ATTRIBUTE, 'aubergine-neutral']]],
    [{ [THEME_STORAGE_KEY]: 'dark' }, [[THEME_ROOT_ATTRIBUTE, 'dark'], [PALETTE_ROOT_ATTRIBUTE, 'aubergine-neutral']]],
    [{ [THEME_STORAGE_KEY]: 'light' }, [[THEME_ROOT_ATTRIBUTE, 'light'], [PALETTE_ROOT_ATTRIBUTE, 'aubergine-neutral']]],
    [{ [PALETTE_STORAGE_KEY]: 'oled' }, [[PALETTE_ROOT_ATTRIBUTE, 'oled']]],
    [{ [PALETTE_STORAGE_KEY]: 'legacy-slate' }, [[PALETTE_ROOT_ATTRIBUTE, 'legacy-slate']]],
    [{ [PALETTE_STORAGE_KEY]: 'teal-slate' }, [[PALETTE_ROOT_ATTRIBUTE, 'teal-slate']]],
    [{ [PALETTE_STORAGE_KEY]: 'aubergine-neutral' }, [[PALETTE_ROOT_ATTRIBUTE, 'aubergine-neutral']]],
    [
      { [THEME_STORAGE_KEY]: 'dark', [PALETTE_STORAGE_KEY]: 'oled' },
      [[THEME_ROOT_ATTRIBUTE, 'dark'], [PALETTE_ROOT_ATTRIBUTE, 'oled']],
    ],
  ] as Array<[Record<string, unknown>, Array<[string, string]>]>)(
    'applies stored values %j before the popup boots',
    (values, expectedCalls) => {
      const calls = runBoot(values);

      expect(calls.getItem).toHaveBeenCalledWith(THEME_STORAGE_KEY);
      expect(calls.getItem).toHaveBeenCalledWith(PALETTE_STORAGE_KEY);
      expect(calls.setAttribute.mock.calls).toEqual(expectedCalls);
      expect(calls.removeAttribute).not.toHaveBeenCalled();
    },
  );

  it.each([
    { [THEME_STORAGE_KEY]: 'browser' },
    { [THEME_STORAGE_KEY]: 'sepia' },
    { [THEME_STORAGE_KEY]: 'DARK' },
    { [PALETTE_STORAGE_KEY]: 'aubergine' },
    { [PALETTE_STORAGE_KEY]: 'sepia' },
    { [PALETTE_STORAGE_KEY]: 'OLED' },
    { [PALETTE_STORAGE_KEY]: 'Teal-Slate' },
    { [THEME_STORAGE_KEY]: 'DARK', [PALETTE_STORAGE_KEY]: 'Legacy-Slate' },
  ])('falls back to Aubergine Neutral for invalid stored values %j', (values) => {
    const calls = runBoot(values);

    expect(calls.getItem).toHaveBeenCalledWith(THEME_STORAGE_KEY);
    expect(calls.getItem).toHaveBeenCalledWith(PALETTE_STORAGE_KEY);
    expect(calls.setAttribute.mock.calls).toEqual([[PALETTE_ROOT_ATTRIBUTE, 'aubergine-neutral']]);
    expect(calls.removeAttribute).not.toHaveBeenCalled();
  });

  it('does not throw or apply anything when storage is unavailable', () => {
    const calls = runBoot({ [THEME_STORAGE_KEY]: 'dark' }, true);

    expect(calls.getItem).toHaveBeenCalledWith(THEME_STORAGE_KEY);
    expect(calls.setAttribute).not.toHaveBeenCalled();
    expect(calls.removeAttribute).not.toHaveBeenCalled();
  });
});
