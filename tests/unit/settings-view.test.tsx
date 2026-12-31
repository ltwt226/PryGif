import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SettingsView } from '../../components/popup/SettingsView';
import { DEFAULT_SETTINGS, FPS_CAP_VALUES, LOSSY_MAX, LOSSY_MIN } from '../../lib/settings';
import {
  PALETTE_ROOT_ATTRIBUTE,
  PALETTE_STORAGE_KEY,
  THEME_PALETTES,
  THEME_PALETTE_LABELS,
  THEME_ROOT_ATTRIBUTE,
  THEME_STORAGE_KEY,
  applyThemePalette,
  saveThemePalette,
} from '../../lib/theme';
import type { ConversionSettings } from '../../lib/types';

const CUSTOM_SETTINGS: ConversionSettings = {
  lossy: 22,
  fpsCaps: { 'match-source': 24, balanced: 12, compact: 8 },
};

const SAVE_ERROR = 'Could not save settings. Please try again.';

function renderSettings(
  overrides: Partial<{
    settings: ConversionSettings;
    error: string | null;
    onChangeSettings: (settings: ConversionSettings) => void;
    onBack: () => void;
  }> = {},
) {
  const onChangeSettings = overrides.onChangeSettings ?? vi.fn<(settings: ConversionSettings) => void>();
  const onBack = overrides.onBack ?? vi.fn<() => void>();
  const props = {
    settings: overrides.settings ?? DEFAULT_SETTINGS,
    error: overrides.error ?? null,
    onChangeSettings,
    onBack,
  };
  return { ...render(<SettingsView {...props} />), onChangeSettings, onBack, props };
}

function themeGroup() {
  return screen.getByRole('radiogroup', { name: 'Theme' });
}

beforeEach(() => {
  localStorage.clear();
  document.documentElement.removeAttribute(THEME_ROOT_ATTRIBUTE);
  document.documentElement.removeAttribute(PALETTE_ROOT_ATTRIBUTE);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
  document.documentElement.removeAttribute(THEME_ROOT_ATTRIBUTE);
  document.documentElement.removeAttribute(PALETTE_ROOT_ATTRIBUTE);
});

describe('SettingsView structure and navigation', () => {
  it('shows the Settings heading with a working Back button and no error by default', () => {
    const { onBack } = renderSettings();

    expect(screen.getByRole('heading', { level: 2, name: 'Settings' })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('shows a settings save error as an alert', () => {
    renderSettings({ error: SAVE_ERROR });

    expect(screen.getByRole('alert')).toHaveTextContent(SAVE_ERROR);
  });
});

describe('SettingsView theme palette', () => {
  it('lists all palettes as radios with decorative four-swatch previews', () => {
    const { container } = renderSettings();
    const group = themeGroup();
    const radios = within(group).getAllByRole('radio');

    expect(radios.map(radio => radio.getAttribute('value'))).toEqual([...THEME_PALETTES]);
    expect(within(group).getByRole('radio', { name: 'Aubergine' })).toBeChecked();
    expect(within(group).getByRole('radio', { name: 'Aubergine Neutral' })).not.toBeChecked();
    expect(within(group).getByRole('radio', { name: 'Legacy Slate' })).not.toBeChecked();

    const previews = Array.from(container.querySelectorAll<HTMLElement>('.xgif-palette-swatches'));
    expect(previews.map(preview => preview.getAttribute('data-xgif-palette'))).toEqual([...THEME_PALETTES]);
    for (const preview of previews) {
      expect(preview).toHaveAttribute('aria-hidden', 'true');
      expect(preview.querySelectorAll('.xgif-swatch')).toHaveLength(4);
    }
    expect(screen.getByText('Light/dark mode stays in the header.')).toBeInTheDocument();
  });

  it('reflects a stored palette on mount', () => {
    saveThemePalette('legacy-slate');
    renderSettings();

    expect(within(themeGroup()).getByRole('radio', { name: 'Legacy Slate' })).toBeChecked();
    expect(within(themeGroup()).getByRole('radio', { name: 'Aubergine' })).not.toBeChecked();
  });

  it('keeps the applied palette checked after reopening when Web Storage writes fail', () => {
    const first = renderSettings();
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });

    fireEvent.click(within(themeGroup()).getByRole('radio', { name: 'Legacy Slate' }));

    expect(setItem).toHaveBeenCalledWith(PALETTE_STORAGE_KEY, 'legacy-slate');
    expect(within(themeGroup()).getByRole('radio', { name: 'Legacy Slate' })).toBeChecked();
    expect(localStorage.getItem(PALETTE_STORAGE_KEY)).toBeNull();
    expect(document.documentElement.getAttribute(PALETTE_ROOT_ATTRIBUTE)).toBe('legacy-slate');

    first.unmount();
    renderSettings();

    expect(within(themeGroup()).getByRole('radio', { name: 'Legacy Slate' })).toBeChecked();
    expect(within(themeGroup()).getByRole('radio', { name: 'Aubergine' })).not.toBeChecked();
  });

  it('applies and persists palette changes without touching the header mode preference', () => {
    localStorage.setItem(THEME_STORAGE_KEY, 'dark');
    document.documentElement.setAttribute(THEME_ROOT_ATTRIBUTE, 'dark');
    renderSettings();

    fireEvent.click(within(themeGroup()).getByRole('radio', { name: 'Legacy Slate' }));

    expect(within(themeGroup()).getByRole('radio', { name: 'Legacy Slate' })).toBeChecked();
    expect(localStorage.getItem(PALETTE_STORAGE_KEY)).toBe('legacy-slate');
    expect(document.documentElement.getAttribute(PALETTE_ROOT_ATTRIBUTE)).toBe('legacy-slate');
    expect(document.documentElement.getAttribute(THEME_ROOT_ATTRIBUTE)).toBe('dark');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');

    fireEvent.click(within(themeGroup()).getByRole('radio', { name: 'Aubergine Neutral' }));
    expect(within(themeGroup()).getByRole('radio', { name: 'Aubergine Neutral' })).toBeChecked();
    expect(localStorage.getItem(PALETTE_STORAGE_KEY)).toBe('aubergine-neutral');
    expect(document.documentElement.getAttribute(PALETTE_ROOT_ATTRIBUTE)).toBe('aubergine-neutral');

    fireEvent.click(within(themeGroup()).getByRole('radio', { name: 'Aubergine' }));
    expect(within(themeGroup()).getByRole('radio', { name: 'Aubergine' })).toBeChecked();
    expect(localStorage.getItem(PALETTE_STORAGE_KEY)).toBeNull();
    expect(document.documentElement.getAttribute(PALETTE_ROOT_ATTRIBUTE)).toBeNull();
    expect(document.documentElement.getAttribute(THEME_ROOT_ATTRIBUTE)).toBe('dark');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
  });
});

describe('SettingsView lossy compression', () => {
  it('renders the bounded slider, visible value, and explanation', () => {
    const { container } = renderSettings();
    const slider = screen.getByRole('slider', { name: 'Lossy compression' });

    expect(slider).toHaveAttribute('min', String(LOSSY_MIN));
    expect(slider).toHaveAttribute('max', String(LOSSY_MAX));
    expect(slider).toHaveAttribute('step', '1');
    expect(slider).toHaveValue('30');
    expect(slider).toHaveAccessibleDescription(
      'Higher values make smaller files with more visible compression.',
    );
    expect(container.querySelector('output')?.textContent).toBe('30');
    expect(screen.getByText('Cleaner')).toBeInTheDocument();
    expect(screen.getByText('Smaller')).toBeInTheDocument();
  });

  it('reports the new lossy level while preserving FPS caps', () => {
    const { onChangeSettings } = renderSettings({ settings: CUSTOM_SETTINGS });
    const slider = screen.getByRole('slider', { name: 'Lossy compression' });

    expect(slider).toHaveValue('22');
    fireEvent.change(slider, { target: { value: '25' } });

    expect(onChangeSettings).toHaveBeenCalledTimes(1);
    expect(onChangeSettings).toHaveBeenCalledWith({
      lossy: 25,
      fpsCaps: CUSTOM_SETTINGS.fpsCaps,
    });
  });
});

describe('SettingsView frame-rate caps', () => {
  it('offers Source and the allowed numeric caps for each preset with default values', () => {
    renderSettings();

    const match = screen.getByRole('combobox', { name: 'Match source' });
    const balanced = screen.getByRole('combobox', { name: 'Balanced' });
    const compact = screen.getByRole('combobox', { name: 'Compact' });

    expect(match).toHaveValue('source');
    expect(balanced).toHaveValue('15');
    expect(compact).toHaveValue('15');
    expect(within(match).getAllByRole('option').map(option => [option.getAttribute('value'), option.textContent])).toEqual([
      ['source', 'Source'],
      ...FPS_CAP_VALUES.map(value => [String(value), `${value} fps`]),
    ]);
    expect(screen.getByText('Caps only lower the frame rate.')).toBeInTheDocument();
  });

  it('updates one preset cap while preserving the other caps and lossy level', () => {
    const { onChangeSettings, rerender, props } = renderSettings({ settings: CUSTOM_SETTINGS });

    expect(screen.getByRole('combobox', { name: 'Match source' })).toHaveValue('24');
    expect(screen.getByRole('combobox', { name: 'Balanced' })).toHaveValue('12');
    expect(screen.getByRole('combobox', { name: 'Compact' })).toHaveValue('8');

    fireEvent.change(screen.getByRole('combobox', { name: 'Match source' }), {
      target: { value: 'source' },
    });
    expect(onChangeSettings).toHaveBeenLastCalledWith({
      lossy: 22,
      fpsCaps: { 'match-source': null, balanced: 12, compact: 8 },
    });

    const afterMatch: ConversionSettings = {
      lossy: 22,
      fpsCaps: { 'match-source': null, balanced: 12, compact: 8 },
    };
    rerender(<SettingsView {...props} settings={afterMatch} />);

    fireEvent.change(screen.getByRole('combobox', { name: 'Compact' }), {
      target: { value: '10' },
    });
    expect(onChangeSettings).toHaveBeenLastCalledWith({
      lossy: 22,
      fpsCaps: { 'match-source': null, balanced: 12, compact: 10 },
    });
  });
});

describe('SettingsView restore defaults', () => {
  it('resets palette and conversion settings while leaving header mode untouched', () => {
    localStorage.setItem(THEME_STORAGE_KEY, 'dark');
    document.documentElement.setAttribute(THEME_ROOT_ATTRIBUTE, 'dark');
    applyThemePalette('aubergine-neutral');
    saveThemePalette('aubergine-neutral');
    const { onChangeSettings } = renderSettings({ settings: CUSTOM_SETTINGS });

    fireEvent.click(screen.getByRole('button', { name: 'Restore defaults' }));

    expect(onChangeSettings).toHaveBeenCalledTimes(1);
    expect(onChangeSettings).toHaveBeenCalledWith(DEFAULT_SETTINGS);
    expect(within(themeGroup()).getByRole('radio', { name: 'Aubergine' })).toBeChecked();
    expect(localStorage.getItem(PALETTE_STORAGE_KEY)).toBeNull();
    expect(document.documentElement.getAttribute(PALETTE_ROOT_ATTRIBUTE)).toBeNull();
    expect(document.documentElement.getAttribute(THEME_ROOT_ATTRIBUTE)).toBe('dark');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
    expect(THEME_PALETTE_LABELS[THEME_PALETTES[0]]).toBe('Aubergine');
  });
});
