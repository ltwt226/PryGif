import { browser } from 'wxt/browser';
import { PRESETS, isPresetId } from './presets';
import {
  PRESET_IDS,
  type ConversionSettings,
  type ConversionSnapshot,
  type JobRecord,
  type PresetId,
} from './types';

export const SETTINGS_STORAGE_KEY = 'prygif.settings.v1';
export const LOSSY_MIN = 15;
export const LOSSY_MAX = 30;
export const DEFAULT_LOSSY = 30;

/** Allowed numeric frame-rate caps, in the order shown in Settings. `null` means Source (uncapped). */
export const FPS_CAP_VALUES = [30, 24, 20, 15, 12, 10, 8] as const;

type UnknownRecord = Record<string, unknown>;

const DEFAULT_FPS_CAPS: Record<PresetId, number | null> = {
  'match-source': null,
  balanced: 15,
  compact: 12,
};

export function createDefaultSettings(): ConversionSettings {
  return { lossy: DEFAULT_LOSSY, fpsCaps: { ...DEFAULT_FPS_CAPS } };
}

export const DEFAULT_SETTINGS: ConversionSettings = createDefaultSettings();

function asRecord(value: unknown): UnknownRecord | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as UnknownRecord)
    : null;
}

function isAllowedLossy(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= LOSSY_MIN &&
    value <= LOSSY_MAX
  );
}

function isAllowedFpsCap(value: unknown): value is number | null {
  return (
    value === null ||
    (typeof value === 'number' && (FPS_CAP_VALUES as readonly number[]).includes(value))
  );
}

/** Tolerant read/display normalizer: each invalid field falls back independently. */
export function normalizeSettings(value: unknown): ConversionSettings {
  const fallback = createDefaultSettings();
  const record = asRecord(value);
  if (!record) return fallback;

  const lossy = isAllowedLossy(record.lossy) ? record.lossy : fallback.lossy;
  const rawCaps = asRecord(record.fpsCaps);
  const fpsCaps = { ...fallback.fpsCaps };
  if (rawCaps) {
    for (const presetId of PRESET_IDS) {
      const cap = rawCaps[presetId];
      if (isAllowedFpsCap(cap)) fpsCaps[presetId] = cap;
    }
  }
  return { lossy, fpsCaps };
}

/** Stored envelope normalizer: wrong/missing version resets everything; v1 normalizes per field. */
export function normalizeStoredSettings(value: unknown): ConversionSettings {
  const record = asRecord(value);
  if (!record || record.version !== 1) return createDefaultSettings();
  return normalizeSettings(record);
}

export function toStoredSettings(settings: ConversionSettings): {
  version: 1;
  lossy: number;
  fpsCaps: Record<PresetId, number | null>;
} {
  return {
    version: 1,
    lossy: settings.lossy,
    fpsCaps: { ...settings.fpsCaps },
  };
}

/** Strict validator for settings writes coming from the popup. */
export function isValidConversionSettings(value: unknown): value is ConversionSettings {
  const record = asRecord(value);
  if (!record || !isAllowedLossy(record.lossy)) return false;
  const caps = asRecord(record.fpsCaps);
  if (!caps) return false;
  for (const presetId of PRESET_IDS) {
    if (!isAllowedFpsCap(caps[presetId])) return false;
  }
  return true;
}

/** Strict validator for job/offscreen conversion snapshots. */
export function isConversionSnapshot(value: unknown): value is ConversionSnapshot {
  const record = asRecord(value);
  if (!record) return false;
  return (
    typeof record.maxShortSide === 'number' &&
    Number.isInteger(record.maxShortSide) &&
    record.maxShortSide > 0 &&
    isAllowedFpsCap(record.maxFps) &&
    isAllowedLossy(record.lossy)
  );
}

export function createConversionSnapshot(
  preset: PresetId,
  settings: ConversionSettings,
): ConversionSnapshot {
  if (!isPresetId(preset)) throw new Error(`Unknown preset: ${String(preset)}`);
  const normalized = normalizeSettings(settings);
  return {
    maxShortSide: PRESETS[preset].maxShortSide,
    maxFps: normalized.fpsCaps[preset],
    lossy: normalized.lossy,
  };
}

/** Returns the job's captured conversion, or default values for a legacy record without one. */
export function resolveJobConversion(
  job: Pick<JobRecord, 'preset' | 'conversion'>,
): ConversionSnapshot {
  if (isConversionSnapshot(job.conversion)) {
    return {
      maxShortSide: job.conversion.maxShortSide,
      maxFps: job.conversion.maxFps,
      lossy: job.conversion.lossy,
    };
  }
  return createConversionSnapshot(job.preset, DEFAULT_SETTINGS);
}

export async function loadSettings(): Promise<ConversionSettings> {
  const stored = await browser.storage.local.get(SETTINGS_STORAGE_KEY);
  return normalizeStoredSettings(stored?.[SETTINGS_STORAGE_KEY]);
}

export async function saveSettings(settings: ConversionSettings): Promise<void> {
  await browser.storage.local.set({ [SETTINGS_STORAGE_KEY]: toStoredSettings(settings) });
}
