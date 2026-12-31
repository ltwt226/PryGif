import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import {
  DEFAULT_LOSSY,
  DEFAULT_SETTINGS,
  FPS_CAP_VALUES,
  LOSSY_MAX,
  LOSSY_MIN,
  SETTINGS_STORAGE_KEY,
  createConversionSnapshot,
  createDefaultSettings,
  isConversionSnapshot,
  isValidConversionSettings,
  loadSettings,
  normalizeSettings,
  normalizeStoredSettings,
  resolveJobConversion,
  saveSettings,
  toStoredSettings,
} from '../../lib/settings';
import type { ConversionSettings, ConversionSnapshot } from '../../lib/types';

const CUSTOM_SETTINGS: ConversionSettings = {
  lossy: 22,
  fpsCaps: { 'match-source': 24, balanced: 12, compact: 8 },
};

describe('conversion settings defaults and constants', () => {
  it('keeps the documented storage key, ranges, options, and defaults', () => {
    expect(SETTINGS_STORAGE_KEY).toBe('prygif.settings.v1');
    expect([LOSSY_MIN, LOSSY_MAX, DEFAULT_LOSSY]).toEqual([15, 30, 30]);
    expect(FPS_CAP_VALUES).toEqual([30, 24, 20, 15, 12, 10, 8]);
    expect(DEFAULT_SETTINGS).toEqual({
      lossy: 30,
      fpsCaps: { 'match-source': null, balanced: 15, compact: 12 },
    });
  });

  it('returns fresh default settings objects', () => {
    const first = createDefaultSettings();
    first.lossy = 15;
    first.fpsCaps.compact = 8;
    expect(createDefaultSettings()).toEqual(DEFAULT_SETTINGS);
  });
});

describe('normalizeSettings', () => {
  it('keeps valid values and canonicalizes the shape', () => {
    expect(normalizeSettings({ ...CUSTOM_SETTINGS, extra: true })).toEqual(CUSTOM_SETTINGS);
    expect(normalizeSettings(DEFAULT_SETTINGS)).toEqual(DEFAULT_SETTINGS);
  });

  it('falls back to defaults for non-record inputs', () => {
    for (const bad of [null, undefined, 'settings', 42, true, []]) {
      expect(normalizeSettings(bad)).toEqual(DEFAULT_SETTINGS);
    }
  });

  it('falls back per field instead of discarding the whole object', () => {
    expect(
      normalizeSettings({
        lossy: 14,
        fpsCaps: { 'match-source': 24, balanced: 17, compact: null },
      }),
    ).toEqual({
      lossy: 30,
      fpsCaps: { 'match-source': 24, balanced: 15, compact: null },
    });

    expect(
      normalizeSettings({
        lossy: 22.5,
        fpsCaps: { 'match-source': '24', balanced: 12, compact: 99 },
      }),
    ).toEqual({
      lossy: 30,
      fpsCaps: { 'match-source': null, balanced: 12, compact: 12 },
    });

    expect(normalizeSettings({ lossy: 31, fpsCaps: null })).toEqual({
      lossy: 30,
      fpsCaps: { 'match-source': null, balanced: 15, compact: 12 },
    });
  });

  it('accepts every allowed fps choice, including Source (null)', () => {
    for (const cap of [null, ...FPS_CAP_VALUES]) {
      const next = normalizeSettings({
        lossy: 15,
        fpsCaps: { 'match-source': cap, balanced: cap, compact: cap },
      });
      expect(next).toEqual({
        lossy: 15,
        fpsCaps: { 'match-source': cap, balanced: cap, compact: cap },
      });
    }
  });
});

describe('normalizeStoredSettings', () => {
  it('normalizes a version 1 envelope', () => {
    expect(normalizeStoredSettings(toStoredSettings(CUSTOM_SETTINGS))).toEqual(CUSTOM_SETTINGS);
    expect(
      normalizeStoredSettings({
        version: 1,
        lossy: 99,
        fpsCaps: { 'match-source': 24, balanced: 'bad', compact: 8 },
      }),
    ).toEqual({
      lossy: 30,
      fpsCaps: { 'match-source': 24, balanced: 15, compact: 8 },
    });
  });

  it('falls back to defaults for wrong or missing versions and non-records', () => {
    for (const bad of [
      null,
      undefined,
      [],
      'settings',
      { ...CUSTOM_SETTINGS },
      { ...CUSTOM_SETTINGS, version: 2 },
      { ...CUSTOM_SETTINGS, version: '1' },
      { version: 1, lossy: 'bad', fpsCaps: null },
    ]) {
      const expected =
        bad !== null && typeof bad === 'object' && !Array.isArray(bad) && (bad as { version?: unknown }).version === 1
          ? { lossy: 30, fpsCaps: { 'match-source': null, balanced: 15, compact: 12 } }
          : DEFAULT_SETTINGS;
      expect(normalizeStoredSettings(bad)).toEqual(expected);
    }
  });
});

describe('isValidConversionSettings', () => {
  it('accepts the defaults and valid custom settings', () => {
    expect(isValidConversionSettings(DEFAULT_SETTINGS)).toBe(true);
    expect(isValidConversionSettings(CUSTOM_SETTINGS)).toBe(true);
    expect(
      isValidConversionSettings({
        lossy: 15,
        fpsCaps: { 'match-source': null, balanced: null, compact: 30 },
      }),
    ).toBe(true);
  });

  it.each([
    null,
    undefined,
    'settings',
    42,
    [],
    {},
    { lossy: 30 },
    { lossy: 30, fpsCaps: null },
    { lossy: 30, fpsCaps: [] },
    { ...DEFAULT_SETTINGS, lossy: 14 },
    { ...DEFAULT_SETTINGS, lossy: 31 },
    { ...DEFAULT_SETTINGS, lossy: 22.5 },
    { ...DEFAULT_SETTINGS, lossy: Number.NaN },
    { ...DEFAULT_SETTINGS, lossy: '30' },
    { lossy: 30, fpsCaps: { 'match-source': null, balanced: 15 } },
    { lossy: 30, fpsCaps: { 'match-source': null, balanced: 15, compact: 17 } },
    { lossy: 30, fpsCaps: { 'match-source': 0, balanced: 15, compact: 15 } },
    { lossy: 30, fpsCaps: { 'match-source': '24', balanced: 15, compact: 15 } },
    { lossy: 30, fpsCaps: { 'match-source': null, balanced: 2.5, compact: 15 } },
    { lossy: 30, fpsCaps: { 'match-source': undefined, balanced: 15, compact: 15 } },
  ])('rejects invalid settings payload %j', payload => {
    expect(isValidConversionSettings(payload)).toBe(false);
  });
});

describe('conversion snapshots', () => {
  it('creates resolved snapshots for each preset from defaults', () => {
    expect(createConversionSnapshot('match-source', DEFAULT_SETTINGS)).toEqual({
      maxShortSide: 1080,
      maxFps: null,
      lossy: 30,
    });
    expect(createConversionSnapshot('balanced', DEFAULT_SETTINGS)).toEqual({
      maxShortSide: 720,
      maxFps: 15,
      lossy: 30,
    });
    expect(createConversionSnapshot('compact', DEFAULT_SETTINGS)).toEqual({
      maxShortSide: 480,
      maxFps: 12,
      lossy: 30,
    });
  });

  it('uses the chosen fps cap and lossy level', () => {
    expect(createConversionSnapshot('match-source', CUSTOM_SETTINGS)).toEqual({
      maxShortSide: 1080,
      maxFps: 24,
      lossy: 22,
    });
    expect(createConversionSnapshot('balanced', CUSTOM_SETTINGS)).toEqual({
      maxShortSide: 720,
      maxFps: 12,
      lossy: 22,
    });
  });

  it('rejects an unknown preset at runtime', () => {
    expect(() => createConversionSnapshot('turbo' as never, DEFAULT_SETTINGS)).toThrow();
  });

  it('validates snapshots strictly', () => {
    const valid: ConversionSnapshot[] = [
      createConversionSnapshot('match-source', DEFAULT_SETTINGS),
      createConversionSnapshot('compact', CUSTOM_SETTINGS),
      { maxShortSide: 720, maxFps: null, lossy: 15 },
    ];
    for (const snapshot of valid) expect(isConversionSnapshot(snapshot)).toBe(true);

    for (const bad of [
      null,
      undefined,
      [],
      {},
      { maxShortSide: 0, maxFps: null, lossy: 30 },
      { maxShortSide: -1, maxFps: null, lossy: 30 },
      { maxShortSide: 480.5, maxFps: null, lossy: 30 },
      { maxShortSide: '480', maxFps: null, lossy: 30 },
      { maxShortSide: 480, maxFps: 17, lossy: 30 },
      { maxShortSide: 480, maxFps: '15', lossy: 30 },
      { maxShortSide: 480, maxFps: undefined, lossy: 30 },
      { maxShortSide: 480, maxFps: 15, lossy: 14 },
      { maxShortSide: 480, maxFps: 15, lossy: 31 },
      { maxShortSide: 480, maxFps: 15, lossy: 22.5 },
      { maxShortSide: 480, maxFps: 15 },
    ]) {
      expect(isConversionSnapshot(bad)).toBe(false);
    }
  });
});

describe('resolveJobConversion', () => {
  const custom: ConversionSnapshot = { maxShortSide: 720, maxFps: 12, lossy: 22 };

  it('uses a valid stored snapshot so running and queued jobs keep their values', () => {
    expect(resolveJobConversion({ preset: 'balanced', conversion: custom })).toEqual(custom);
    expect(resolveJobConversion({ preset: 'compact', conversion: custom })).toEqual(custom);
  });

  it('falls back to defaults derived from the preset for legacy jobs without a snapshot', () => {
    expect(resolveJobConversion({ preset: 'match-source' })).toEqual({
      maxShortSide: 1080,
      maxFps: null,
      lossy: 30,
    });
    expect(resolveJobConversion({ preset: 'balanced' })).toEqual({
      maxShortSide: 720,
      maxFps: 15,
      lossy: 30,
    });
    expect(resolveJobConversion({ preset: 'compact' })).toEqual({
      maxShortSide: 480,
      maxFps: 12,
      lossy: 30,
    });
  });

  it('ignores a malformed stored snapshot and falls back safely', () => {
    expect(
      resolveJobConversion({ preset: 'compact', conversion: { maxShortSide: 480, lossy: 99 } as never }),
    ).toEqual({ maxShortSide: 480, maxFps: 12, lossy: 30 });
  });
});

describe('persisted conversion settings', () => {
  beforeEach(() => {
    fakeBrowser.reset();
  });

  afterEach(() => {
    fakeBrowser.reset();
  });

  it('loads defaults when nothing is stored', async () => {
    await expect(loadSettings()).resolves.toEqual(DEFAULT_SETTINGS);
  });

  it('loads a valid stored envelope', async () => {
    await fakeBrowser.storage.local.set({
      [SETTINGS_STORAGE_KEY]: { version: 1, ...CUSTOM_SETTINGS },
    });
    await expect(loadSettings()).resolves.toEqual(CUSTOM_SETTINGS);
  });

  it('normalizes corrupt stored settings', async () => {
    await fakeBrowser.storage.local.set({
      [SETTINGS_STORAGE_KEY]: {
        version: 1,
        lossy: 99,
        fpsCaps: { 'match-source': 24, balanced: 'bad', compact: 8 },
      },
    });
    await expect(loadSettings()).resolves.toEqual({
      lossy: 30,
      fpsCaps: { 'match-source': 24, balanced: 15, compact: 8 },
    });
  });

  it('saves under the versioned key in a canonical envelope', async () => {
    await saveSettings(CUSTOM_SETTINGS);
    expect(await fakeBrowser.storage.local.get(null)).toEqual({
      [SETTINGS_STORAGE_KEY]: {
        version: 1,
        lossy: 22,
        fpsCaps: { 'match-source': 24, balanced: 12, compact: 8 },
      },
    });
    await expect(loadSettings()).resolves.toEqual(CUSTOM_SETTINGS);
  });
});
