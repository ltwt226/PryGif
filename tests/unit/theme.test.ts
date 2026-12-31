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
  saveThemePalette,
  saveThemePreference,
} from '../../lib/theme';

afterEach(() => {
  localStorage.clear();
  document.documentElement.removeAttribute(THEME_ROOT_ATTRIBUTE);
  document.documentElement.removeAttribute(PALETTE_ROOT_ATTRIBUTE);
});

describe('theme preference helpers', () => {
  it('keeps the supported preference values', () => {
    expect(THEME_PREFERENCES).toEqual(['browser', 'light', 'dark']);
    expect(THEME_STORAGE_KEY).toBe('xgif.theme.v1');
    expect(THEME_ROOT_ATTRIBUTE).toBe('data-xgif-theme');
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

  it('initializes the root from the stored preference', () => {
    expect(initializeTheme()).toBe('browser');
    expect(document.documentElement.getAttribute(THEME_ROOT_ATTRIBUTE)).toBeNull();

    localStorage.setItem(THEME_STORAGE_KEY, 'light');
    document.documentElement.setAttribute(THEME_ROOT_ATTRIBUTE, 'dark');
    expect(initializeTheme()).toBe('light');
    expect(document.documentElement.getAttribute(THEME_ROOT_ATTRIBUTE)).toBe('light');

    localStorage.setItem(THEME_STORAGE_KEY, 'browser');
    document.documentElement.setAttribute(THEME_ROOT_ATTRIBUTE, 'dark');
    expect(initializeTheme()).toBe('browser');
    expect(document.documentElement.getAttribute(THEME_ROOT_ATTRIBUTE)).toBeNull();
  });
});

describe('theme palette helpers', () => {
  it('keeps the three catalogued palettes and their labels', () => {
    expect(THEME_PALETTES).toEqual(['aubergine', 'aubergine-neutral', 'legacy-slate']);
    expect(THEME_PALETTE_LABELS).toEqual({
      aubergine: 'Aubergine',
      'aubergine-neutral': 'Aubergine Neutral',
      'legacy-slate': 'Legacy Slate',
    });
    expect(DEFAULT_THEME_PALETTE).toBe('aubergine');
    expect(PALETTE_STORAGE_KEY).toBe('xgif.palette.v1');
    expect(PALETTE_ROOT_ATTRIBUTE).toBe('data-xgif-palette');
  });

  it('normalizes valid palettes and falls back to aubergine for anything else', () => {
    for (const palette of THEME_PALETTES) {
      expect(normalizeThemePalette(palette)).toBe(palette);
    }
    for (const bad of [undefined, null, '', 'AUBERGINE', 'legacy', 'sepia', 1, {}, []]) {
      expect(normalizeThemePalette(bad)).toBe('aubergine');
    }
  });

  it('reads aubergine when missing, invalid, unavailable, or throwing', () => {
    expect(readThemePalette()).toBe('aubergine');

    localStorage.setItem(PALETTE_STORAGE_KEY, 'legacy-slate');
    expect(readThemePalette()).toBe('legacy-slate');
    expect(readThemePalette(localStorage)).toBe('legacy-slate');

    localStorage.setItem(PALETTE_STORAGE_KEY, 'aubergine-neutral');
    expect(readThemePalette()).toBe('aubergine-neutral');

    for (const invalid of ['sepia', 'Legacy-Slate', '']) {
      localStorage.setItem(PALETTE_STORAGE_KEY, invalid);
      expect(readThemePalette()).toBe('aubergine');
    }

    expect(readThemePalette(null)).toBe('aubergine');
    const throwingStorage = {
      getItem: vi.fn(() => {
        throw new Error('storage blocked');
      }),
    };
    expect(readThemePalette(throwingStorage)).toBe('aubergine');
  });

  it('saves non-default palettes, clears the key for aubergine, and swallows storage errors', () => {
    saveThemePalette('aubergine-neutral');
    expect(localStorage.getItem(PALETTE_STORAGE_KEY)).toBe('aubergine-neutral');

    saveThemePalette('legacy-slate', localStorage);
    expect(localStorage.getItem(PALETTE_STORAGE_KEY)).toBe('legacy-slate');

    saveThemePalette('aubergine');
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
    expect(() => saveThemePalette('aubergine', throwingStorage)).not.toThrow();
    expect(throwingStorage.setItem).toHaveBeenCalledWith(PALETTE_STORAGE_KEY, 'legacy-slate');
    expect(throwingStorage.removeItem).toHaveBeenCalledWith(PALETTE_STORAGE_KEY);
  });

  it('applies non-default palettes and clears the attribute for aubergine', () => {
    applyThemePalette('legacy-slate');
    expect(document.documentElement.getAttribute(PALETTE_ROOT_ATTRIBUTE)).toBe('legacy-slate');

    applyThemePalette('aubergine-neutral');
    expect(document.documentElement.getAttribute(PALETTE_ROOT_ATTRIBUTE)).toBe('aubergine-neutral');

    applyThemePalette('aubergine');
    expect(document.documentElement.getAttribute(PALETTE_ROOT_ATTRIBUTE)).toBeNull();

    const root = document.createElement('div');
    applyThemePalette('legacy-slate', root);
    expect(root.getAttribute(PALETTE_ROOT_ATTRIBUTE)).toBe('legacy-slate');
    expect(() => applyThemePalette('aubergine-neutral', null)).not.toThrow();
  });

  it('initializes mode and palette independently', () => {
    localStorage.setItem(THEME_STORAGE_KEY, 'dark');
    localStorage.setItem(PALETTE_STORAGE_KEY, 'legacy-slate');

    expect(initializeTheme()).toBe('dark');
    expect(document.documentElement.getAttribute(THEME_ROOT_ATTRIBUTE)).toBe('dark');
    expect(document.documentElement.getAttribute(PALETTE_ROOT_ATTRIBUTE)).toBe('legacy-slate');

    localStorage.setItem(THEME_STORAGE_KEY, 'browser');
    document.documentElement.removeAttribute(PALETTE_ROOT_ATTRIBUTE);
    localStorage.removeItem(PALETTE_STORAGE_KEY);

    expect(initializeTheme()).toBe('browser');
    expect(document.documentElement.getAttribute(THEME_ROOT_ATTRIBUTE)).toBeNull();
    expect(document.documentElement.getAttribute(PALETTE_ROOT_ATTRIBUTE)).toBeNull();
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
    [{ [THEME_STORAGE_KEY]: 'dark' }, THEME_ROOT_ATTRIBUTE, 'dark'],
    [{ [THEME_STORAGE_KEY]: 'light' }, THEME_ROOT_ATTRIBUTE, 'light'],
    [{ [PALETTE_STORAGE_KEY]: 'aubergine-neutral' }, PALETTE_ROOT_ATTRIBUTE, 'aubergine-neutral'],
    [{ [PALETTE_STORAGE_KEY]: 'legacy-slate' }, PALETTE_ROOT_ATTRIBUTE, 'legacy-slate'],
  ] as Array<[Record<string, unknown>, string, string]>)(
    'applies %j before the popup boots',
    (values, attribute, expected) => {
      const calls = runBoot(values);

      expect(calls.getItem).toHaveBeenCalledWith(THEME_STORAGE_KEY);
      expect(calls.getItem).toHaveBeenCalledWith(PALETTE_STORAGE_KEY);
      expect(calls.setAttribute).toHaveBeenCalledTimes(1);
      expect(calls.setAttribute).toHaveBeenCalledWith(attribute, expected);
      expect(calls.removeAttribute).not.toHaveBeenCalled();
    },
  );

  it('applies stored mode and palette together', () => {
    const calls = runBoot({
      [THEME_STORAGE_KEY]: 'dark',
      [PALETTE_STORAGE_KEY]: 'legacy-slate',
    });

    expect(calls.getItem).toHaveBeenCalledWith(THEME_STORAGE_KEY);
    expect(calls.getItem).toHaveBeenCalledWith(PALETTE_STORAGE_KEY);
    expect(calls.setAttribute).toHaveBeenCalledTimes(2);
    expect(calls.setAttribute).toHaveBeenCalledWith(THEME_ROOT_ATTRIBUTE, 'dark');
    expect(calls.setAttribute).toHaveBeenCalledWith(PALETTE_ROOT_ATTRIBUTE, 'legacy-slate');
    expect(calls.removeAttribute).not.toHaveBeenCalled();
  });

  it.each([
    {},
    { [THEME_STORAGE_KEY]: 'browser' },
    { [THEME_STORAGE_KEY]: 'sepia' },
    { [PALETTE_STORAGE_KEY]: 'aubergine' },
    { [PALETTE_STORAGE_KEY]: 'sepia' },
    { [THEME_STORAGE_KEY]: 'DARK', [PALETTE_STORAGE_KEY]: 'Legacy-Slate' },
  ])('leaves the root alone for stored values %j', (values) => {
    const calls = runBoot(values);

    expect(calls.getItem).toHaveBeenCalledWith(THEME_STORAGE_KEY);
    expect(calls.getItem).toHaveBeenCalledWith(PALETTE_STORAGE_KEY);
    expect(calls.setAttribute).not.toHaveBeenCalled();
    expect(calls.removeAttribute).not.toHaveBeenCalled();
  });

  it('does not throw or apply anything when storage is unavailable', () => {
    const calls = runBoot({ [THEME_STORAGE_KEY]: 'dark' }, true);

    expect(calls.getItem).toHaveBeenCalledWith(THEME_STORAGE_KEY);
    expect(calls.setAttribute).not.toHaveBeenCalled();
    expect(calls.removeAttribute).not.toHaveBeenCalled();
  });
});
