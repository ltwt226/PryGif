import { useId, useState, type ChangeEvent } from 'react';
import { PRESET_LIST } from '../../lib/presets';
import {
  DEFAULT_SETTINGS,
  FPS_CAP_VALUES,
  LOSSY_MAX,
  LOSSY_MIN,
} from '../../lib/settings';
import {
  DEFAULT_THEME_PALETTE,
  PALETTE_ROOT_ATTRIBUTE,
  THEME_PALETTE_LABELS,
  applyThemePalette,
  normalizeThemePalette,
  readThemePalette,
  resolveThemePaletteForMode,
  saveThemePalette,
  themePalettesForMode,
  useEffectiveThemeMode,
  type ThemePalette,
} from '../../lib/theme';
import type { ConversionSettings, PresetId } from '../../lib/types';

export interface SettingsViewProps {
  settings: ConversionSettings;
  error?: string | null;
  onChangeSettings(settings: ConversionSettings): void;
  onBack(): void;
}

function fpsSelectValue(cap: number | null): string {
  return cap === null ? 'source' : String(cap);
}

function parseFpsSelectValue(value: string): number | null {
  if (value === 'source') return null;
  const parsed = Number(value);
  return (FPS_CAP_VALUES as readonly number[]).includes(parsed) ? parsed : null;
}

function readInitialPalette(): ThemePalette {
  try {
    if (typeof document !== 'undefined') {
      const applied = document.documentElement.getAttribute(PALETTE_ROOT_ATTRIBUTE);
      if (applied !== null) return normalizeThemePalette(applied);
    }
  } catch {
    // Fall through to the stored preference if the root is unavailable.
  }
  return readThemePalette();
}

export function SettingsView({
  settings,
  error,
  onChangeSettings,
  onBack,
}: SettingsViewProps) {
  const baseId = useId();
  const effectiveMode = useEffectiveThemeMode();
  const [palette, setPalette] = useState<ThemePalette>(() => readInitialPalette());
  const availablePalettes = themePalettesForMode(effectiveMode);
  const selectedPalette = resolveThemePaletteForMode(palette, effectiveMode);

  const titleId = `${baseId}-title`;
  const themeLabelId = `${baseId}-theme`;
  const optimizationLabelId = `${baseId}-optimization`;
  const fpsLabelId = `${baseId}-fps`;
  const lossyId = `${baseId}-lossy`;
  const lossyHintId = `${baseId}-lossy-hint`;

  const selectPalette = (next: ThemePalette) => {
    setPalette(next);
    applyThemePalette(next);
    saveThemePalette(next);
  };

  const updateLossy = (event: ChangeEvent<HTMLInputElement>) => {
    const lossy = Number(event.target.value);
    if (!Number.isInteger(lossy)) return;
    onChangeSettings({ lossy, fpsCaps: { ...settings.fpsCaps } });
  };

  const updateFpsCap = (preset: PresetId, value: string) => {
    onChangeSettings({
      lossy: settings.lossy,
      fpsCaps: { ...settings.fpsCaps, [preset]: parseFpsSelectValue(value) },
    });
  };

  const restoreDefaults = () => {
    selectPalette(DEFAULT_THEME_PALETTE);
    onChangeSettings({
      lossy: DEFAULT_SETTINGS.lossy,
      fpsCaps: { ...DEFAULT_SETTINGS.fpsCaps },
    });
  };

  return (
    <section className="xgif-settings" aria-labelledby={titleId}>
      <div className="xgif-settings-top">
        <button type="button" className="xgif-back-button" onClick={onBack}>
          <svg
            className="xgif-back-icon"
            viewBox="0 0 24 24"
            width="14"
            height="14"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            focusable="false"
          >
            <path d="m12 19-7-7 7-7" />
            <path d="M19 12H5" />
          </svg>
          Back
        </button>
        <h2 id={titleId} className="xgif-settings-title">
          Settings
        </h2>
      </div>

      {error ? (
        <p className="xgif-settings-error" role="alert">
          {error}
        </p>
      ) : null}

      <section className="xgif-settings-section" aria-labelledby={themeLabelId}>
        <h3 id={themeLabelId} className="xgif-section-label">
          Theme
        </h3>
        <div className="xgif-palette-options" role="radiogroup" aria-labelledby={themeLabelId}>
          {availablePalettes.map(id => {
            const selected = selectedPalette === id;
            return (
              <label key={id} className={`xgif-palette-option${selected ? ' is-selected' : ''}`}>
                <input
                  type="radio"
                  name={`${baseId}-palette`}
                  value={id}
                  checked={selected}
                  onChange={() => selectPalette(id)}
                />
                <span className="xgif-palette-name">{THEME_PALETTE_LABELS[id]}</span>
                <span
                  className="xgif-palette-swatches"
                  data-xgif-palette={id}
                  aria-hidden="true"
                >
                  <span className="xgif-swatch xgif-swatch-bg" />
                  <span className="xgif-swatch xgif-swatch-surface" />
                  <span className="xgif-swatch xgif-swatch-accent" />
                  <span className="xgif-swatch xgif-swatch-warning" />
                </span>
              </label>
            );
          })}
        </div>
        <p className="xgif-settings-note">Light/dark mode stays in the header.</p>
        {effectiveMode === 'light' ? (
          <p className="xgif-settings-note">OLED is available in dark mode.</p>
        ) : null}
      </section>

      <section className="xgif-settings-section" aria-labelledby={optimizationLabelId}>
        <h3 id={optimizationLabelId} className="xgif-section-label">
          Optimization
        </h3>
        <div className="xgif-setting-row">
          <label htmlFor={lossyId} className="xgif-setting-label">
            Lossy compression
          </label>
          <output htmlFor={lossyId} className="xgif-setting-value">
            {settings.lossy}
          </output>
        </div>
        <input
          id={lossyId}
          className="xgif-range"
          type="range"
          min={LOSSY_MIN}
          max={LOSSY_MAX}
          step={1}
          value={settings.lossy}
          aria-describedby={lossyHintId}
          onChange={updateLossy}
        />
        <div className="xgif-range-scale" aria-hidden="true">
          <span>Cleaner</span>
          <span>Smaller</span>
        </div>
        <p id={lossyHintId} className="xgif-settings-note">
          Higher values make smaller files with more visible compression.
        </p>
      </section>

      <section className="xgif-settings-section" aria-labelledby={fpsLabelId}>
        <h3 id={fpsLabelId} className="xgif-section-label">
          Frame-rate caps
        </h3>
        {PRESET_LIST.map(def => {
          const selectId = `${baseId}-fps-${def.id}`;
          return (
            <div className="xgif-fps-row" key={def.id}>
              <label htmlFor={selectId} className="xgif-setting-label">
                {def.label}
              </label>
              <select
                id={selectId}
                className="xgif-select"
                value={fpsSelectValue(settings.fpsCaps[def.id])}
                onChange={event => updateFpsCap(def.id, event.target.value)}
              >
                <option value="source">Source</option>
                {FPS_CAP_VALUES.map(fps => (
                  <option key={fps} value={String(fps)}>
                    {fps} fps
                  </option>
                ))}
              </select>
            </div>
          );
        })}
        <p className="xgif-settings-note">Caps only lower the frame rate.</p>
      </section>

      <button
        type="button"
        className="xgif-button xgif-button-secondary xgif-settings-reset"
        onClick={restoreDefaults}
      >
        Restore defaults
      </button>
    </section>
  );
}
