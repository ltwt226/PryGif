import { mkdirSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { launchWithExtension } from './helpers';

const PALETTE_STORAGE_KEY = 'xgif.palette.v1';
const THEME_STORAGE_KEY = 'xgif.theme.v1';
const SETTINGS_STORAGE_KEY = 'xgif.settings.v1';

const AUBERGINE_DARK_BG = 'rgb(16, 13, 22)';
const NEUTRAL_DARK_BG = 'rgb(11, 11, 12)';
const LEGACY_DARK_BG = 'rgb(15, 20, 25)';
const LEGACY_LIGHT_BG = 'rgb(246, 247, 248)';

function profileDir(): string {
  const dir = test.info().outputPath('brave-profile');
  mkdirSync(dir, { recursive: true });
  return dir;
}

function background(page: Page): Promise<string> {
  return page.evaluate(() => getComputedStyle(document.body).backgroundColor);
}

function rootAttribute(page: Page, attribute: string): Promise<string | null> {
  return page.evaluate(name => document.documentElement.getAttribute(name), attribute);
}

function popupStorage(page: Page, key: string): Promise<string | null> {
  return page.evaluate(storageKey => localStorage.getItem(storageKey), key);
}

function storedSettings(page: Page): Promise<unknown> {
  return page.evaluate(async (key) => {
    const stored = await chrome.storage.local.get(key);
    return stored[key] ?? null;
  }, SETTINGS_STORAGE_KEY);
}

test('settings change theme palette, lossy level, and fps caps and persist', async () => {
  const { context, extensionId } = await launchWithExtension(profileDir());
  try {
    const page = await context.newPage();
    await page.setViewportSize({ width: 380, height: 600 });
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.goto(`chrome-extension://${extensionId}/popup.html`);

    const gear = page.getByRole('button', { name: 'Settings' });
    await expect(gear).toBeVisible();
    await expect(gear).toHaveAttribute('aria-pressed', 'false');
    await expect.poll(() => background(page)).toBe(AUBERGINE_DARK_BG);

    await gear.click();
    await expect(page.getByRole('heading', { level: 2, name: 'Settings' })).toBeVisible();
    await expect(gear).toHaveAttribute('aria-pressed', 'true');

    const themeGroup = page.getByRole('radiogroup', { name: 'Theme' });
    const slider = page.getByRole('slider', { name: 'Lossy compression' });
    const matchFps = page.getByRole('combobox', { name: 'Match source' });
    const balancedFps = page.getByRole('combobox', { name: 'Balanced' });
    const compactFps = page.getByRole('combobox', { name: 'Compact' });
    const appearance = page.getByRole('radiogroup', { name: 'Appearance' });

    await expect(themeGroup.getByRole('radio', { name: 'Aubergine', exact: true })).toBeChecked();
    await expect(slider).toHaveValue('30');
    await expect(matchFps).toHaveValue('source');
    await expect(balancedFps).toHaveValue('15');
    await expect(compactFps).toHaveValue('15');
    expect(
      await page.evaluate(() => ({
        documentWidth: document.documentElement.scrollWidth,
        documentHeight: document.documentElement.scrollHeight,
        popupWidth: document.querySelector('.xgif-popup')?.getBoundingClientRect().width ?? 0,
      })),
    ).toEqual({ documentWidth: 380, documentHeight: 600, popupWidth: 380 });

    // Palette applies live and is independent from the header Appearance mode.
    await themeGroup.getByRole('radio', { name: 'Legacy Slate' }).check();
    await expect(themeGroup.getByRole('radio', { name: 'Legacy Slate' })).toBeChecked();
    await expect.poll(() => popupStorage(page, PALETTE_STORAGE_KEY)).toBe('legacy-slate');
    expect(await rootAttribute(page, 'data-xgif-palette')).toBe('legacy-slate');
    await expect.poll(() => background(page)).toBe(LEGACY_DARK_BG);

    await page.emulateMedia({ colorScheme: 'light' });
    await expect.poll(() => background(page)).toBe(LEGACY_LIGHT_BG);
    expect(await rootAttribute(page, 'data-xgif-palette')).toBe('legacy-slate');

    await appearance.locator('label[title="Dark"]').click();
    await expect(appearance.getByRole('radio', { name: 'Dark' })).toBeChecked();
    await expect.poll(() => popupStorage(page, THEME_STORAGE_KEY)).toBe('dark');
    await expect.poll(() => background(page)).toBe(LEGACY_DARK_BG);
    await page.emulateMedia({ colorScheme: 'light' });
    await expect.poll(() => background(page)).toBe(LEGACY_DARK_BG);

    // Reload keeps palette and mode, and previews stay scoped to their own palette.
    await page.reload();
    await expect.poll(() => background(page)).toBe(LEGACY_DARK_BG);
    expect(await rootAttribute(page, 'data-xgif-palette')).toBe('legacy-slate');
    expect(await rootAttribute(page, 'data-xgif-theme')).toBe('dark');

    await page.getByRole('button', { name: 'Settings' }).click();
    await expect(themeGroup.getByRole('radio', { name: 'Legacy Slate' })).toBeChecked();
    expect(
      await page.evaluate(() =>
        Object.fromEntries(
          Array.from(document.querySelectorAll('.xgif-palette-option'), option => {
            const name = option.querySelector('.xgif-palette-name')?.textContent ?? '';
            const background = option.querySelector('.xgif-swatch-bg');
            const accent = option.querySelector('.xgif-swatch-accent');
            return [
              name,
              {
                background: background ? getComputedStyle(background).backgroundColor : null,
                accent: accent ? getComputedStyle(accent).backgroundColor : null,
              },
            ];
          }),
        ),
      ),
    ).toEqual({
      Aubergine: { background: AUBERGINE_DARK_BG, accent: 'rgb(166, 124, 192)' },
      'Aubergine Neutral': { background: NEUTRAL_DARK_BG, accent: 'rgb(166, 124, 192)' },
      'Legacy Slate': { background: LEGACY_DARK_BG, accent: 'rgb(108, 182, 255)' },
    });

    await themeGroup.getByRole('radio', { name: 'Aubergine Neutral' }).check();
    await expect.poll(() => popupStorage(page, PALETTE_STORAGE_KEY)).toBe('aubergine-neutral');
    await expect.poll(() => background(page)).toBe(NEUTRAL_DARK_BG);

    // Lossy slider: Home => 15, then seven ArrowRight steps => 22.
    await slider.focus();
    await page.keyboard.press('Home');
    for (let step = 0; step < 7; step += 1) {
      await page.keyboard.press('ArrowRight');
    }
    await expect(slider).toHaveValue('22');
    await expect(page.locator('.xgif-setting-value')).toHaveText('22');

    await matchFps.selectOption('30');
    await balancedFps.selectOption('12');
    await compactFps.selectOption('source');
    await expect(matchFps).toHaveValue('30');
    await expect(balancedFps).toHaveValue('12');
    await expect(compactFps).toHaveValue('source');

    const expectedCustom = {
      version: 1,
      lossy: 22,
      fpsCaps: { 'match-source': 30, balanced: 12, compact: null },
    };
    await expect.poll(() => storedSettings(page)).toEqual(expectedCustom);

    // Reload preserves every setting and still leaves the popup in the pinned dark mode.
    await page.reload();
    await expect.poll(() => background(page)).toBe(NEUTRAL_DARK_BG);
    await expect.poll(() => storedSettings(page)).toEqual(expectedCustom);
    expect(await rootAttribute(page, 'data-xgif-palette')).toBe('aubergine-neutral');
    expect(await rootAttribute(page, 'data-xgif-theme')).toBe('dark');

    await page.getByRole('button', { name: 'Settings' }).click();
    await expect(themeGroup.getByRole('radio', { name: 'Aubergine Neutral' })).toBeChecked();
    await expect(slider).toHaveValue('22');
    await expect(matchFps).toHaveValue('30');
    await expect(balancedFps).toHaveValue('12');
    await expect(compactFps).toHaveValue('source');

    // Restore defaults resets palette and conversion settings but not Appearance mode.
    await page.getByRole('button', { name: 'Restore defaults' }).click();
    await expect(themeGroup.getByRole('radio', { name: 'Aubergine', exact: true })).toBeChecked();
    await expect(slider).toHaveValue('30');
    await expect(matchFps).toHaveValue('source');
    await expect(balancedFps).toHaveValue('15');
    await expect(compactFps).toHaveValue('15');
    await expect.poll(() => popupStorage(page, PALETTE_STORAGE_KEY)).toBeNull();
    await expect.poll(() => background(page)).toBe(AUBERGINE_DARK_BG);
    expect(await rootAttribute(page, 'data-xgif-palette')).toBeNull();
    expect(await rootAttribute(page, 'data-xgif-theme')).toBe('dark');
    await expect.poll(() => popupStorage(page, THEME_STORAGE_KEY)).toBe('dark');
    await expect.poll(() => storedSettings(page)).toEqual({
      version: 1,
      lossy: 30,
      fpsCaps: { 'match-source': null, balanced: 15, compact: 15 },
    });

    await page.getByRole('button', { name: 'Back' }).click();
    await expect(page.getByText('Open a focused X post first.')).toBeVisible();
    await expect(page.getByRole('heading', { level: 2, name: 'Settings' })).toHaveCount(0);
    await expect(gear).toHaveAttribute('aria-pressed', 'false');

    await page.reload();
    await expect.poll(() => background(page)).toBe(AUBERGINE_DARK_BG);
    expect(await rootAttribute(page, 'data-xgif-palette')).toBeNull();
    expect(await rootAttribute(page, 'data-xgif-theme')).toBe('dark');
    expect(await popupStorage(page, PALETTE_STORAGE_KEY)).toBeNull();
    await expect.poll(() => storedSettings(page)).toEqual({
      version: 1,
      lossy: 30,
      fpsCaps: { 'match-source': null, balanced: 15, compact: 15 },
    });
  } finally {
    await context.close();
  }
});
