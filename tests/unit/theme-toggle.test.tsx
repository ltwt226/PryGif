import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ThemeToggle } from '../../components/popup/ThemeToggle';
import { THEME_ROOT_ATTRIBUTE, THEME_STORAGE_KEY } from '../../lib/theme';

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

function themeGroup() {
  return screen.getByRole('radiogroup', { name: 'Theme' });
}

describe('ThemeToggle', () => {
  it('defaults to Browser with no stored preference', () => {
    render(<ThemeToggle />);

    const group = themeGroup();
    expect(within(group).getAllByRole('radio').map(radio => radio.getAttribute('value'))).toEqual([
      'browser',
      'light',
      'dark',
    ]);
    expect(within(group).getByRole('radio', { name: 'Browser' })).toBeChecked();
    expect(within(group).getByRole('radio', { name: 'Light' })).not.toBeChecked();
    expect(within(group).getByRole('radio', { name: 'Dark' })).not.toBeChecked();
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBeNull();
    expect(document.documentElement.getAttribute(THEME_ROOT_ATTRIBUTE)).toBeNull();
  });

  it('reflects a stored explicit theme on mount', () => {
    localStorage.setItem(THEME_STORAGE_KEY, 'dark');
    render(<ThemeToggle />);

    const group = themeGroup();
    expect(within(group).getByRole('radio', { name: 'Dark' })).toBeChecked();
    expect(within(group).getByRole('radio', { name: 'Browser' })).not.toBeChecked();
    expect(document.documentElement.getAttribute(THEME_ROOT_ATTRIBUTE)).toBe('dark');
  });

  it('switches theme, persists light and dark, and clears the key for browser', () => {
    render(<ThemeToggle />);
    const group = themeGroup();

    fireEvent.click(within(group).getByRole('radio', { name: 'Dark' }));
    expect(within(group).getByRole('radio', { name: 'Dark' })).toBeChecked();
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
    expect(document.documentElement.getAttribute(THEME_ROOT_ATTRIBUTE)).toBe('dark');

    fireEvent.click(within(group).getByRole('radio', { name: 'Light' }));
    expect(within(group).getByRole('radio', { name: 'Light' })).toBeChecked();
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');
    expect(document.documentElement.getAttribute(THEME_ROOT_ATTRIBUTE)).toBe('light');

    fireEvent.click(within(group).getByRole('radio', { name: 'Browser' }));
    expect(within(group).getByRole('radio', { name: 'Browser' })).toBeChecked();
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBeNull();
    expect(document.documentElement.getAttribute(THEME_ROOT_ATTRIBUTE)).toBeNull();
  });

  it('applies an in-session choice when storage writes fail', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    render(<ThemeToggle />);
    const group = themeGroup();

    fireEvent.click(within(group).getByRole('radio', { name: 'Dark' }));

    expect(within(group).getByRole('radio', { name: 'Dark' })).toBeChecked();
    expect(document.documentElement.getAttribute(THEME_ROOT_ATTRIBUTE)).toBe('dark');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBeNull();
  });

  it('shows the hint for each option as its title', () => {
    render(<ThemeToggle />);

    expect(screen.getByTitle('Follow browser theme')).toHaveTextContent('Browser');
    expect(screen.getByTitle('Always use light theme')).toHaveTextContent('Light');
    expect(screen.getByTitle('Always use dark theme')).toHaveTextContent('Dark');
  });
});
