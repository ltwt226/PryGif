import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ThemeToggle } from '../../components/popup/ThemeToggle';
import { THEME_ROOT_ATTRIBUTE, THEME_STORAGE_KEY } from '../../lib/theme';

const BROWSER_APPEARANCE = 'Browser';
const LIGHT_APPEARANCE = 'Light';
const DARK_APPEARANCE = 'Dark';

beforeEach(() => {
  localStorage.clear();
  document.documentElement.removeAttribute(THEME_ROOT_ATTRIBUTE);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
  document.documentElement.removeAttribute(THEME_ROOT_ATTRIBUTE);
});

function appearanceGroup() {
  return screen.getByRole('radiogroup', { name: 'Appearance' });
}

describe('ThemeToggle', () => {
  it('defaults to the browser-theme option with no stored preference', () => {
    render(<ThemeToggle />);

    const group = appearanceGroup();
    expect(within(group).getAllByRole('radio').map(radio => radio.getAttribute('value'))).toEqual([
      'browser',
      'light',
      'dark',
    ]);
    expect(within(group).getByRole('radio', { name: BROWSER_APPEARANCE })).toBeChecked();
    expect(within(group).getByRole('radio', { name: LIGHT_APPEARANCE })).not.toBeChecked();
    expect(within(group).getByRole('radio', { name: DARK_APPEARANCE })).not.toBeChecked();
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBeNull();
    expect(document.documentElement.getAttribute(THEME_ROOT_ATTRIBUTE)).toBeNull();
  });

  it('reflects a stored explicit theme on mount', () => {
    localStorage.setItem(THEME_STORAGE_KEY, 'dark');
    render(<ThemeToggle />);

    const group = appearanceGroup();
    expect(within(group).getByRole('radio', { name: DARK_APPEARANCE })).toBeChecked();
    expect(within(group).getByRole('radio', { name: BROWSER_APPEARANCE })).not.toBeChecked();
    expect(document.documentElement.getAttribute(THEME_ROOT_ATTRIBUTE)).toBe('dark');
  });

  it('switches theme, persists light and dark, and clears the key for browser', () => {
    render(<ThemeToggle />);
    const group = appearanceGroup();

    fireEvent.click(within(group).getByRole('radio', { name: DARK_APPEARANCE }));
    expect(within(group).getByRole('radio', { name: DARK_APPEARANCE })).toBeChecked();
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
    expect(document.documentElement.getAttribute(THEME_ROOT_ATTRIBUTE)).toBe('dark');

    fireEvent.click(within(group).getByRole('radio', { name: LIGHT_APPEARANCE }));
    expect(within(group).getByRole('radio', { name: LIGHT_APPEARANCE })).toBeChecked();
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');
    expect(document.documentElement.getAttribute(THEME_ROOT_ATTRIBUTE)).toBe('light');

    fireEvent.click(within(group).getByRole('radio', { name: BROWSER_APPEARANCE }));
    expect(within(group).getByRole('radio', { name: BROWSER_APPEARANCE })).toBeChecked();
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBeNull();
    expect(document.documentElement.getAttribute(THEME_ROOT_ATTRIBUTE)).toBeNull();
  });

  it('applies an in-session choice when storage writes fail', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    render(<ThemeToggle />);
    const group = appearanceGroup();

    fireEvent.click(within(group).getByRole('radio', { name: DARK_APPEARANCE }));

    expect(within(group).getByRole('radio', { name: DARK_APPEARANCE })).toBeChecked();
    expect(document.documentElement.getAttribute(THEME_ROOT_ATTRIBUTE)).toBe('dark');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBeNull();
  });

  it('shows icon-only options with accessible names and tooltips', () => {
    render(<ThemeToggle />);
    const group = appearanceGroup();

    for (const label of [BROWSER_APPEARANCE, LIGHT_APPEARANCE, DARK_APPEARANCE]) {
      const radio = within(group).getByRole('radio', { name: label });
      const option = radio.closest('label');
      expect(option).not.toBeNull();
      expect(option).toHaveAttribute('title', label);
      expect(option).toHaveAttribute('data-label', label);
      expect(option?.textContent).toBe('');
      const icons = option?.querySelectorAll('svg') ?? [];
      expect(icons).toHaveLength(1);
      expect(icons[0]).toHaveAttribute('aria-hidden', 'true');
    }
  });
});
