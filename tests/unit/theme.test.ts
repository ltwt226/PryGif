import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  THEME_PREFERENCES,
  THEME_ROOT_ATTRIBUTE,
  THEME_STORAGE_KEY,
  applyThemePreference,
  initializeTheme,
  normalizeThemePreference,
  readThemePreference,
  saveThemePreference,
} from '../../lib/theme';

afterEach(() => {
  localStorage.clear();
  document.documentElement.removeAttribute(THEME_ROOT_ATTRIBUTE);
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

describe('pre-paint theme boot script', () => {
  const source = readFileSync(resolve(process.cwd(), 'public/theme-boot.js'), 'utf8');

  function runBoot(stored: unknown, throws = false) {
    const setAttribute = vi.fn();
    const removeAttribute = vi.fn();
    const getItem = vi.fn((key: string) => {
      if (throws) throw new Error('storage blocked');
      return key === THEME_STORAGE_KEY ? stored : null;
    });
    const fakeWindow = { localStorage: { getItem } };
    const fakeDocument = { documentElement: { setAttribute, removeAttribute } };
    const execute = new Function('window', 'document', source);
    expect(() => execute(fakeWindow, fakeDocument)).not.toThrow();
    return { getItem, setAttribute, removeAttribute };
  }

  it.each([
    ['dark', 'dark'],
    ['light', 'light'],
  ])('applies the stored %s override before the popup boots', (stored, expected) => {
    const calls = runBoot(stored);

    expect(calls.getItem).toHaveBeenCalledWith(THEME_STORAGE_KEY);
    expect(calls.setAttribute).toHaveBeenCalledTimes(1);
    expect(calls.setAttribute).toHaveBeenCalledWith(THEME_ROOT_ATTRIBUTE, expected);
    expect(calls.removeAttribute).not.toHaveBeenCalled();
  });

  it.each(['browser', 'sepia', null, undefined])(
    'leaves the root alone for stored value %s',
    stored => {
      const calls = runBoot(stored);

      expect(calls.getItem).toHaveBeenCalledWith(THEME_STORAGE_KEY);
      expect(calls.setAttribute).not.toHaveBeenCalled();
      expect(calls.removeAttribute).not.toHaveBeenCalled();
    },
  );

  it('does not throw or apply anything when storage is unavailable', () => {
    const calls = runBoot('dark', true);

    expect(calls.getItem).toHaveBeenCalledWith(THEME_STORAGE_KEY);
    expect(calls.setAttribute).not.toHaveBeenCalled();
    expect(calls.removeAttribute).not.toHaveBeenCalled();
  });
});
