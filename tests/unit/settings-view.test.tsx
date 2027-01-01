import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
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
const OLED_LIGHT_NOTE = 'OLED is available in dark mode.';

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

function themeRadioValues(): Array<string | null> {
  return within(themeGroup()).getAllByRole('radio').map(radio => radio.getAttribute('value'));
}

function setPinnedMode(mode: 'light' | 'dark') {
  document.documentElement.setAttribute(THEME_ROOT_ATTRIBUTE, mode);
}

function stubMatchMedia(initialMatches: boolean) {
  let matches = initialMatches;
  const listeners = new Set<(event: MediaQueryListEvent) => void>();
  const mql = {
    get matches() {
      return matches;
    },
    media: '(prefers-color-scheme: dark)',
    onchange: null,
    addEventListener: vi.fn((type: string, listener: (event: MediaQueryListEvent) => void) => {
      if (type === 'change') listeners.add(listener);
    }),
    removeEventListener: vi.fn((type: string, listener: (event: MediaQueryListEvent) => void) => {
      if (type === 'change') listeners.delete(listener);
    }),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  };
  const matchMedia = vi.fn(() => mql as unknown as MediaQueryList);
  vi.stubGlobal('matchMedia', matchMedia);
  return {
    matchMedia,
    mql,
    set(next: boolean) {
      matches = next;
      for (const listener of [...listeners]) listener({ matches: next } as MediaQueryListEvent);
    },
  };
}

beforeEach(() => {
  localStorage.clear();
  document.documentElement.removeAttribute(THEME_ROOT_ATTRIBUTE);
  document.documentElement.removeAttribute(PALETTE_ROOT_ATTRIBUTE);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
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

describe('SettingsView theme palette in dark mode', () => {
  it('shows all four palettes with Aubergine Neutral selected by default', () => {
    setPinnedMode('dark');
    const { container } = renderSettings();
    const group = themeGroup();
    const radios = within(group).getAllByRole('radio');

    expect(radios.map(radio => radio.getAttribute('value'))).toEqual([
      'oled',
      'aubergine-neutral',
      'legacy-slate',
      'teal-slate',
    ]);
    expect(within(group).getByRole('radio', { name: 'Aubergine Neutral' })).toBeChecked();
    expect(within(group).getByRole('radio', { name: 'OLED' })).not.toBeChecked();
    expect(within(group).getByRole('radio', { name: 'Legacy Slate' })).not.toBeChecked();
    expect(within(group).getByRole('radio', { name: 'Teal Slate' })).not.toBeChecked();

    const previews = Array.from(container.querySelectorAll<HTMLElement>('.prygif-palette-swatches'));
    expect(previews.map(preview => preview.getAttribute('data-prygif-palette'))).toEqual([
      ...THEME_PALETTES,
    ]);
    for (const preview of previews) {
      expect(preview).toHaveAttribute('aria-hidden', 'true');
      expect(preview.querySelectorAll('.prygif-swatch')).toHaveLength(4);
    }
    expect(screen.getByText('Light/dark mode stays in the header.')).toBeInTheDocument();
    expect(screen.queryByText(OLED_LIGHT_NOTE)).not.toBeInTheDocument();
  });

  it('applies and persists palette changes without touching the header mode preference', () => {
    setPinnedMode('dark');
    localStorage.setItem(THEME_STORAGE_KEY, 'dark');
    renderSettings();

    fireEvent.click(within(themeGroup()).getByRole('radio', { name: 'OLED' }));
    expect(within(themeGroup()).getByRole('radio', { name: 'OLED' })).toBeChecked();
    expect(localStorage.getItem(PALETTE_STORAGE_KEY)).toBe('oled');
    expect(document.documentElement.getAttribute(PALETTE_ROOT_ATTRIBUTE)).toBe('oled');
    expect(document.documentElement.getAttribute(THEME_ROOT_ATTRIBUTE)).toBe('dark');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');

    fireEvent.click(within(themeGroup()).getByRole('radio', { name: 'Legacy Slate' }));
    expect(within(themeGroup()).getByRole('radio', { name: 'Legacy Slate' })).toBeChecked();
    expect(localStorage.getItem(PALETTE_STORAGE_KEY)).toBe('legacy-slate');
    expect(document.documentElement.getAttribute(PALETTE_ROOT_ATTRIBUTE)).toBe('legacy-slate');

    fireEvent.click(within(themeGroup()).getByRole('radio', { name: 'Teal Slate' }));
    expect(within(themeGroup()).getByRole('radio', { name: 'Teal Slate' })).toBeChecked();
    expect(localStorage.getItem(PALETTE_STORAGE_KEY)).toBe('teal-slate');
    expect(document.documentElement.getAttribute(PALETTE_ROOT_ATTRIBUTE)).toBe('teal-slate');
    expect(document.documentElement.getAttribute(THEME_ROOT_ATTRIBUTE)).toBe('dark');

    fireEvent.click(within(themeGroup()).getByRole('radio', { name: 'Aubergine Neutral' }));
    expect(within(themeGroup()).getByRole('radio', { name: 'Aubergine Neutral' })).toBeChecked();
    expect(localStorage.getItem(PALETTE_STORAGE_KEY)).toBeNull();
    expect(document.documentElement.getAttribute(PALETTE_ROOT_ATTRIBUTE)).toBe('aubergine-neutral');
    expect(document.documentElement.getAttribute(THEME_ROOT_ATTRIBUTE)).toBe('dark');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
  });

  it('keeps the applied palette checked after reopening when Web Storage writes fail', () => {
    setPinnedMode('dark');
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
    expect(within(themeGroup()).getByRole('radio', { name: 'Aubergine Neutral' })).not.toBeChecked();
  });

  it('keeps default Neutral checked after reopening when removing the stored key fails', () => {
    setPinnedMode('dark');
    saveThemePalette('legacy-slate');
    applyThemePalette('legacy-slate');
    const first = renderSettings();
    const removeItem = vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new Error('blocked');
    });

    expect(within(themeGroup()).getByRole('radio', { name: 'Legacy Slate' })).toBeChecked();
    fireEvent.click(within(themeGroup()).getByRole('radio', { name: 'Aubergine Neutral' }));

    expect(removeItem).toHaveBeenCalledWith(PALETTE_STORAGE_KEY);
    expect(within(themeGroup()).getByRole('radio', { name: 'Aubergine Neutral' })).toBeChecked();
    expect(document.documentElement.getAttribute(PALETTE_ROOT_ATTRIBUTE)).toBe('aubergine-neutral');
    expect(localStorage.getItem(PALETTE_STORAGE_KEY)).toBe('legacy-slate');

    first.unmount();
    renderSettings();

    expect(within(themeGroup()).getByRole('radio', { name: 'Aubergine Neutral' })).toBeChecked();
    expect(within(themeGroup()).getByRole('radio', { name: 'Legacy Slate' })).not.toBeChecked();
  });
});

describe('SettingsView theme palette in light mode and Browser mode', () => {
  it('hides OLED in light mode, shows Neutral, Legacy Slate, and Teal Slate, and adds the OLED note', () => {
    setPinnedMode('light');
    const { container } = renderSettings();
    const group = themeGroup();

    expect(themeRadioValues()).toEqual(['aubergine-neutral', 'legacy-slate', 'teal-slate']);
    expect(within(group).getByRole('radio', { name: 'Aubergine Neutral' })).toBeChecked();
    expect(within(group).getByRole('radio', { name: 'Legacy Slate' })).not.toBeChecked();
    expect(within(group).getByRole('radio', { name: 'Teal Slate' })).not.toBeChecked();
    expect(within(group).queryByRole('radio', { name: 'OLED' })).not.toBeInTheDocument();
    expect(
      Array.from(container.querySelectorAll<HTMLElement>('.prygif-palette-swatches')).map(preview =>
        preview.getAttribute('data-prygif-palette'),
      ),
    ).toEqual(['aubergine-neutral', 'legacy-slate', 'teal-slate']);
    expect(screen.getByText('Light/dark mode stays in the header.')).toBeInTheDocument();
    expect(screen.getByText(OLED_LIGHT_NOTE)).toBeInTheDocument();
  });

  it('resolves a stored OLED preference to Aubergine Neutral in light mode', () => {
    setPinnedMode('light');
    localStorage.setItem(PALETTE_STORAGE_KEY, 'oled');
    applyThemePalette('oled');
    renderSettings();

    expect(themeRadioValues()).toEqual(['aubergine-neutral', 'legacy-slate', 'teal-slate']);
    expect(within(themeGroup()).getByRole('radio', { name: 'Aubergine Neutral' })).toBeChecked();
    expect(within(themeGroup()).getByRole('radio', { name: 'Legacy Slate' })).not.toBeChecked();
    expect(within(themeGroup()).getByRole('radio', { name: 'Teal Slate' })).not.toBeChecked();
    expect(localStorage.getItem(PALETTE_STORAGE_KEY)).toBe('oled');
    expect(screen.getByText(OLED_LIGHT_NOTE)).toBeInTheDocument();
  });

  it('lets light mode choose Legacy Slate, Teal Slate, or return to the Neutral default', () => {
    setPinnedMode('light');
    saveThemePalette('legacy-slate');
    applyThemePalette('legacy-slate');
    renderSettings();

    expect(within(themeGroup()).getByRole('radio', { name: 'Legacy Slate' })).toBeChecked();

    fireEvent.click(within(themeGroup()).getByRole('radio', { name: 'Aubergine Neutral' }));
    expect(within(themeGroup()).getByRole('radio', { name: 'Aubergine Neutral' })).toBeChecked();
    expect(localStorage.getItem(PALETTE_STORAGE_KEY)).toBeNull();
    expect(document.documentElement.getAttribute(PALETTE_ROOT_ATTRIBUTE)).toBe('aubergine-neutral');

    fireEvent.click(within(themeGroup()).getByRole('radio', { name: 'Legacy Slate' }));
    expect(within(themeGroup()).getByRole('radio', { name: 'Legacy Slate' })).toBeChecked();
    expect(localStorage.getItem(PALETTE_STORAGE_KEY)).toBe('legacy-slate');
    expect(document.documentElement.getAttribute(PALETTE_ROOT_ATTRIBUTE)).toBe('legacy-slate');

    fireEvent.click(within(themeGroup()).getByRole('radio', { name: 'Teal Slate' }));
    expect(within(themeGroup()).getByRole('radio', { name: 'Teal Slate' })).toBeChecked();
    expect(localStorage.getItem(PALETTE_STORAGE_KEY)).toBe('teal-slate');
    expect(document.documentElement.getAttribute(PALETTE_ROOT_ATTRIBUTE)).toBe('teal-slate');
  });

  it('commits Neutral when clicking the resolved checked radio while OLED is stored in light mode', () => {
    setPinnedMode('light');
    localStorage.setItem(PALETTE_STORAGE_KEY, 'oled');
    applyThemePalette('oled');
    renderSettings();

    const neutral = within(themeGroup()).getByRole('radio', { name: 'Aubergine Neutral' });
    expect(neutral).toBeChecked();
    expect(localStorage.getItem(PALETTE_STORAGE_KEY)).toBe('oled');

    fireEvent.click(neutral);

    expect(neutral).toBeChecked();
    expect(localStorage.getItem(PALETTE_STORAGE_KEY)).toBeNull();
    expect(document.documentElement.getAttribute(PALETTE_ROOT_ATTRIBUTE)).toBe('aubergine-neutral');
  });

  it('follows Browser mode color-scheme changes live', () => {
    const media = stubMatchMedia(false);
    renderSettings();

    expect(themeRadioValues()).toEqual(['aubergine-neutral', 'legacy-slate', 'teal-slate']);
    expect(screen.getByText(OLED_LIGHT_NOTE)).toBeInTheDocument();
    expect(media.matchMedia).toHaveBeenCalledWith('(prefers-color-scheme: dark)');

    act(() => {
      media.set(true);
    });

    expect(themeRadioValues()).toEqual([
      'oled',
      'aubergine-neutral',
      'legacy-slate',
      'teal-slate',
    ]);
    expect(within(themeGroup()).getByRole('radio', { name: 'Aubergine Neutral' })).toBeChecked();
    expect(screen.queryByText(OLED_LIGHT_NOTE)).not.toBeInTheDocument();

    act(() => {
      media.set(false);
    });

    expect(themeRadioValues()).toEqual(['aubergine-neutral', 'legacy-slate', 'teal-slate']);
    expect(screen.getByText(OLED_LIGHT_NOTE)).toBeInTheDocument();
  });

  it('updates the visible palettes when the header mode attribute changes while open', async () => {
    setPinnedMode('light');
    renderSettings();
    expect(themeRadioValues()).toEqual(['aubergine-neutral', 'legacy-slate', 'teal-slate']);

    act(() => {
      setPinnedMode('dark');
    });
    await waitFor(() =>
      expect(themeRadioValues()).toEqual([
        'oled',
        'aubergine-neutral',
        'legacy-slate',
        'teal-slate',
      ]),
    );

    act(() => {
      setPinnedMode('light');
    });
    await waitFor(() =>
      expect(themeRadioValues()).toEqual(['aubergine-neutral', 'legacy-slate', 'teal-slate']),
    );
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
    expect(compact).toHaveValue('12');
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
  it('resets palette to the Neutral default and conversion settings while leaving header mode untouched', () => {
    setPinnedMode('dark');
    localStorage.setItem(THEME_STORAGE_KEY, 'dark');
    applyThemePalette('legacy-slate');
    saveThemePalette('legacy-slate');
    const { onChangeSettings } = renderSettings({ settings: CUSTOM_SETTINGS });

    expect(within(themeGroup()).getByRole('radio', { name: 'Legacy Slate' })).toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: 'Restore defaults' }));

    expect(onChangeSettings).toHaveBeenCalledTimes(1);
    expect(onChangeSettings).toHaveBeenCalledWith(DEFAULT_SETTINGS);
    expect(within(themeGroup()).getByRole('radio', { name: 'Aubergine Neutral' })).toBeChecked();
    expect(within(themeGroup()).getByRole('radio', { name: 'OLED' })).not.toBeChecked();
    expect(localStorage.getItem(PALETTE_STORAGE_KEY)).toBeNull();
    expect(document.documentElement.getAttribute(PALETTE_ROOT_ATTRIBUTE)).toBe('aubergine-neutral');
    expect(document.documentElement.getAttribute(THEME_ROOT_ATTRIBUTE)).toBe('dark');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
    expect(THEME_PALETTE_LABELS.oled).toBe('OLED');
  });
});
