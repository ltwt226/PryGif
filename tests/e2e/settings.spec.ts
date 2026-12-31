import { mkdirSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { launchWithExtension } from './helpers';

const PALETTE_STORAGE_KEY = 'prygif.palette.v1';
const THEME_STORAGE_KEY = 'prygif.theme.v1';
const SETTINGS_STORAGE_KEY = 'prygif.settings.v1';

const OLED_DARK_BG = 'rgb(0, 0, 0)';
const NEUTRAL_DARK_BG = 'rgb(11, 11, 12)';
const NEUTRAL_LIGHT_BG = 'rgb(246, 243, 250)';
const LEGACY_DARK_BG = 'rgb(15, 20, 25)';
const LEGACY_LIGHT_BG = 'rgb(246, 247, 248)';
const TEAL_DARK_ACCENT = 'rgb(79, 209, 197)';
const TEAL_LIGHT_ACCENT = 'rgb(15, 118, 110)';
const TEAL_DARK_SOFT = 'rgb(18, 59, 57)';
const TEAL_LIGHT_SOFT = 'rgb(224, 242, 239)';
const OLED_LIGHT_NOTE = 'OLED is available in dark mode.';

function profileDir(): string {
  const dir = test.info().outputPath('brave-profile');
  mkdirSync(dir, { recursive: true });
  return dir;
}

function background(page: Page): Promise<string> {
  return page.evaluate(() => getComputedStyle(document.body).backgroundColor);
}

function selectedPaletteStyle(page: Page): Promise<{ background: string | null; accent: string | null }> {
  return page.evaluate(() => {
    const option = document.querySelector('.prygif-palette-option.is-selected');
    const input = option?.querySelector<HTMLInputElement>('input[type="radio"]');
    return {
      background: option ? getComputedStyle(option).backgroundColor : null,
      accent: input ? getComputedStyle(input).accentColor : null,
    };
  });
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

async function expectPopupToFit(page: Page): Promise<void> {
  expect(
    await page.evaluate(() => ({
      documentWidth: document.documentElement.scrollWidth,
      documentHeight: document.documentElement.scrollHeight,
      popupWidth: document.querySelector('.prygif-popup')?.getBoundingClientRect().width ?? 0,
    })),
  ).toEqual({ documentWidth: 380, documentHeight: 600, popupWidth: 380 });
}

test('settings manage all palettes, the Neutral default, lossy level, and fps caps', async () => {
  const { context, extensionId } = await launchWithExtension(profileDir());
  try {
    const page = await context.newPage();
    await page.setViewportSize({ width: 380, height: 600 });
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.goto(`chrome-extension://${extensionId}/popup.html`);

    const gear = page.getByRole('button', { name: 'Settings' });
    await expect(gear).toBeVisible();
    await expect(gear).toHaveAttribute('aria-pressed', 'false');
    await expect.poll(() => background(page)).toBe(NEUTRAL_DARK_BG);
    expect(await rootAttribute(page, 'data-prygif-palette')).toBe('aubergine-neutral');
    expect(await rootAttribute(page, 'data-prygif-theme')).toBeNull();

    await gear.click();
    await expect(page.getByRole('heading', { level: 2, name: 'Settings' })).toBeVisible();
    await expect(gear).toHaveAttribute('aria-pressed', 'true');

    // Back stays anchored left; the Settings title is anchored to the content's right edge.
    const settingsTopLayout = await page.evaluate(() => {
      const header = document.querySelector('.prygif-header')?.getBoundingClientRect();
      const back = document.querySelector('.prygif-back-button')?.getBoundingClientRect();
      const title = document.querySelector('.prygif-settings-title')?.getBoundingClientRect();
      return {
        headerLeft: header?.left ?? 0,
        headerRight: header?.right ?? 0,
        backLeft: back?.left ?? 0,
        titleRight: title?.right ?? 0,
      };
    });
    expect(Math.abs(settingsTopLayout.backLeft - settingsTopLayout.headerLeft)).toBeLessThanOrEqual(1);
    expect(Math.abs(settingsTopLayout.titleRight - settingsTopLayout.headerRight)).toBeLessThanOrEqual(1);

    const themeGroup = page.getByRole('radiogroup', { name: 'Theme' });
    const oledRadio = themeGroup.getByRole('radio', { name: 'OLED', exact: true });
    const neutralRadio = themeGroup.getByRole('radio', { name: 'Aubergine Neutral' });
    const legacyRadio = themeGroup.getByRole('radio', { name: 'Legacy Slate' });
    const tealRadio = themeGroup.getByRole('radio', { name: 'Teal Slate' });
    const slider = page.getByRole('slider', { name: 'Lossy compression' });
    const matchFps = page.getByRole('combobox', { name: 'Match source' });
    const balancedFps = page.getByRole('combobox', { name: 'Balanced' });
    const compactFps = page.getByRole('combobox', { name: 'Compact' });
    const appearance = page.getByRole('radiogroup', { name: 'Appearance' });

    // Dark default: all four palettes with Aubergine Neutral selected everywhere.
    await expect(themeGroup.getByRole('radio')).toHaveCount(4);
    await expect(neutralRadio).toBeChecked();
    await expect(oledRadio).not.toBeChecked();
    await expect(legacyRadio).not.toBeChecked();
    await expect(tealRadio).not.toBeChecked();
    await expect.poll(() => background(page)).toBe(NEUTRAL_DARK_BG);
    await expect(page.getByText(OLED_LIGHT_NOTE)).toHaveCount(0);
    await expect(slider).toHaveValue('30');
    await expect(matchFps).toHaveValue('source');
    await expect(balancedFps).toHaveValue('15');
    await expect(compactFps).toHaveValue('12');
    await expectPopupToFit(page);

    // OLED is selectable in dark and turns the canvas pure black; swatches stay scoped.
    await oledRadio.check();
    await expect(oledRadio).toBeChecked();
    await expect.poll(() => popupStorage(page, PALETTE_STORAGE_KEY)).toBe('oled');
    expect(await rootAttribute(page, 'data-prygif-palette')).toBe('oled');
    await expect.poll(() => background(page)).toBe(OLED_DARK_BG);
    expect(
      await page.evaluate(() =>
        Object.fromEntries(
          Array.from(document.querySelectorAll('.prygif-palette-option'), option => {
            const name = option.querySelector('.prygif-palette-name')?.textContent ?? '';
            const backgroundSwatch = option.querySelector('.prygif-swatch-bg');
            const accentSwatch = option.querySelector('.prygif-swatch-accent');
            return [
              name,
              {
                background: backgroundSwatch
                  ? getComputedStyle(backgroundSwatch).backgroundColor
                  : null,
                accent: accentSwatch ? getComputedStyle(accentSwatch).backgroundColor : null,
              },
            ];
          }),
        ),
      ),
    ).toEqual({
      OLED: { background: OLED_DARK_BG, accent: 'rgb(166, 124, 192)' },
      'Aubergine Neutral': { background: NEUTRAL_DARK_BG, accent: 'rgb(166, 124, 192)' },
      'Legacy Slate': { background: LEGACY_DARK_BG, accent: 'rgb(108, 182, 255)' },
      'Teal Slate': { background: LEGACY_DARK_BG, accent: TEAL_DARK_ACCENT },
    });

    // Pinning Light hides OLED, checks Neutral, and shows Neutral's light colors.
    await page.emulateMedia({ colorScheme: 'light' });
    await appearance.locator('label[title="Light"]').click();
    await expect(appearance.getByRole('radio', { name: 'Light' })).toBeChecked();
    await expect.poll(() => popupStorage(page, THEME_STORAGE_KEY)).toBe('light');
    await expect(themeGroup.getByRole('radio')).toHaveCount(3);
    await expect(oledRadio).toHaveCount(0);
    await expect(neutralRadio).toBeChecked();
    await expect(legacyRadio).not.toBeChecked();
    await expect(tealRadio).not.toBeChecked();
    await expect(page.getByText(OLED_LIGHT_NOTE)).toBeVisible();
    expect(await rootAttribute(page, 'data-prygif-palette')).toBe('oled');
    expect(await popupStorage(page, PALETTE_STORAGE_KEY)).toBe('oled');
    await expect.poll(() => background(page)).toBe(NEUTRAL_LIGHT_BG);
    await expectPopupToFit(page);

    // Back to Dark: OLED returns as the stored selection.
    await appearance.locator('label[title="Dark"]').click();
    await expect(appearance.getByRole('radio', { name: 'Dark' })).toBeChecked();
    await expect(themeGroup.getByRole('radio')).toHaveCount(4);
    await expect(oledRadio).toBeChecked();
    await expect(neutralRadio).not.toBeChecked();
    await expect(page.getByText(OLED_LIGHT_NOTE)).toHaveCount(0);
    await expect.poll(() => background(page)).toBe(OLED_DARK_BG);

    // Reload with OLED stored + Dark pinned; boot applies both.
    await page.reload();
    await expect.poll(() => background(page)).toBe(OLED_DARK_BG);
    expect(await rootAttribute(page, 'data-prygif-palette')).toBe('oled');
    expect(await rootAttribute(page, 'data-prygif-theme')).toBe('dark');
    await gear.click();
    await expect(themeGroup.getByRole('radio')).toHaveCount(4);
    await expect(oledRadio).toBeChecked();

    // Legacy Slate is shared across modes.
    await legacyRadio.check();
    await expect(legacyRadio).toBeChecked();
    await expect.poll(() => popupStorage(page, PALETTE_STORAGE_KEY)).toBe('legacy-slate');
    expect(await rootAttribute(page, 'data-prygif-palette')).toBe('legacy-slate');
    await expect.poll(() => background(page)).toBe(LEGACY_DARK_BG);

    await appearance.locator('label[title="Light"]').click();
    await expect(themeGroup.getByRole('radio')).toHaveCount(3);
    await expect(legacyRadio).toBeChecked();
    await expect(neutralRadio).not.toBeChecked();
    await expect.poll(() => background(page)).toBe(LEGACY_LIGHT_BG);

    await appearance.locator('label[title="Dark"]').click();
    await expect(themeGroup.getByRole('radio')).toHaveCount(4);
    await expect(legacyRadio).toBeChecked();
    await expect.poll(() => background(page)).toBe(LEGACY_DARK_BG);

    // Teal Slate shares Legacy Slate's neutrals in both modes and swaps only the accent pair.
    await tealRadio.check();
    await expect(tealRadio).toBeChecked();
    await expect.poll(() => popupStorage(page, PALETTE_STORAGE_KEY)).toBe('teal-slate');
    expect(await rootAttribute(page, 'data-prygif-palette')).toBe('teal-slate');
    await expect.poll(() => background(page)).toBe(LEGACY_DARK_BG);
    expect(await selectedPaletteStyle(page)).toEqual({
      background: TEAL_DARK_SOFT,
      accent: TEAL_DARK_ACCENT,
    });

    await appearance.locator('label[title="Light"]').click();
    await expect(themeGroup.getByRole('radio')).toHaveCount(3);
    await expect(tealRadio).toBeChecked();
    await expect(legacyRadio).not.toBeChecked();
    await expect.poll(() => background(page)).toBe(LEGACY_LIGHT_BG);
    expect(await selectedPaletteStyle(page)).toEqual({
      background: TEAL_LIGHT_SOFT,
      accent: TEAL_LIGHT_ACCENT,
    });

    // Reload with Teal Slate stored and Light pinned; boot keeps the teal palette.
    await page.reload();
    await expect.poll(() => background(page)).toBe(LEGACY_LIGHT_BG);
    expect(await rootAttribute(page, 'data-prygif-palette')).toBe('teal-slate');
    expect(await rootAttribute(page, 'data-prygif-theme')).toBe('light');
    await gear.click();
    await expect(themeGroup.getByRole('radio')).toHaveCount(3);
    await expect(tealRadio).toBeChecked();
    expect(await selectedPaletteStyle(page)).toEqual({
      background: TEAL_LIGHT_SOFT,
      accent: TEAL_LIGHT_ACCENT,
    });

    await appearance.locator('label[title="Dark"]').click();
    await expect(themeGroup.getByRole('radio')).toHaveCount(4);
    await expect(tealRadio).toBeChecked();
    await expect.poll(() => background(page)).toBe(LEGACY_DARK_BG);
    expect(await selectedPaletteStyle(page)).toEqual({
      background: TEAL_DARK_SOFT,
      accent: TEAL_DARK_ACCENT,
    });

    // Selecting the default Neutral clears the palette key and uses the Neutral dark background.
    await neutralRadio.check();
    await expect(neutralRadio).toBeChecked();
    await expect.poll(() => popupStorage(page, PALETTE_STORAGE_KEY)).toBeNull();
    expect(await rootAttribute(page, 'data-prygif-palette')).toBe('aubergine-neutral');
    await expect.poll(() => background(page)).toBe(NEUTRAL_DARK_BG);

    // Lossy slider: Home => 15, then seven ArrowRight steps => 22.
    await slider.focus();
    await page.keyboard.press('Home');
    for (let step = 0; step < 7; step += 1) {
      await page.keyboard.press('ArrowRight');
    }
    await expect(slider).toHaveValue('22');
    await expect(page.locator('.prygif-setting-value')).toHaveText('22');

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

    // Reload preserves every setting and still leaves the popup in pinned Dark mode.
    await page.reload();
    await expect.poll(() => background(page)).toBe(NEUTRAL_DARK_BG);
    await expect.poll(() => storedSettings(page)).toEqual(expectedCustom);
    expect(await rootAttribute(page, 'data-prygif-palette')).toBe('aubergine-neutral');
    expect(await rootAttribute(page, 'data-prygif-theme')).toBe('dark');
    expect(await popupStorage(page, PALETTE_STORAGE_KEY)).toBeNull();

    await gear.click();
    await expect(themeGroup.getByRole('radio')).toHaveCount(4);
    await expect(neutralRadio).toBeChecked();
    await expect(oledRadio).not.toBeChecked();
    await expect(slider).toHaveValue('22');
    await expect(matchFps).toHaveValue('30');
    await expect(balancedFps).toHaveValue('12');
    await expect(compactFps).toHaveValue('source');

    // Restore defaults resets a non-default palette to Neutral and conversion settings,
    // without changing the pinned Appearance mode.
    await legacyRadio.check();
    await expect.poll(() => popupStorage(page, PALETTE_STORAGE_KEY)).toBe('legacy-slate');
    await expect.poll(() => background(page)).toBe(LEGACY_DARK_BG);

    await page.getByRole('button', { name: 'Restore defaults' }).click();
    await expect(neutralRadio).toBeChecked();
    await expect(oledRadio).not.toBeChecked();
    await expect(legacyRadio).not.toBeChecked();
    await expect(slider).toHaveValue('30');
    await expect(matchFps).toHaveValue('source');
    await expect(balancedFps).toHaveValue('15');
    await expect(compactFps).toHaveValue('12');
    await expect.poll(() => popupStorage(page, PALETTE_STORAGE_KEY)).toBeNull();
    await expect.poll(() => background(page)).toBe(NEUTRAL_DARK_BG);
    expect(await rootAttribute(page, 'data-prygif-palette')).toBe('aubergine-neutral');
    expect(await rootAttribute(page, 'data-prygif-theme')).toBe('dark');
    await expect.poll(() => popupStorage(page, THEME_STORAGE_KEY)).toBe('dark');
    await expect.poll(() => storedSettings(page)).toEqual({
      version: 1,
      lossy: 30,
      fpsCaps: { 'match-source': null, balanced: 15, compact: 12 },
    });

    await page.getByRole('button', { name: 'Back' }).click();
    await expect(page.getByText('Open a focused X post first.')).toBeVisible();
    await expect(page.getByRole('heading', { level: 2, name: 'Settings' })).toHaveCount(0);
    await expect(gear).toHaveAttribute('aria-pressed', 'false');

    await page.reload();
    await expect.poll(() => background(page)).toBe(NEUTRAL_DARK_BG);
    expect(await rootAttribute(page, 'data-prygif-palette')).toBe('aubergine-neutral');
    expect(await rootAttribute(page, 'data-prygif-theme')).toBe('dark');
    expect(await popupStorage(page, PALETTE_STORAGE_KEY)).toBeNull();
    await expect.poll(() => storedSettings(page)).toEqual({
      version: 1,
      lossy: 30,
      fpsCaps: { 'match-source': null, balanced: 15, compact: 12 },
    });
  } finally {
    await context.close();
  }
});
