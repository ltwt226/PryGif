import { mkdirSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { launchWithExtension } from './helpers';

const THEME_STORAGE_KEY = 'xgif.theme.v1';
const LIGHT_BG = 'rgb(246, 243, 250)';
const DARK_BG = 'rgb(16, 13, 22)';

type ThemeName = 'Browser theme' | 'Light theme' | 'Dark theme';

function profileDir(): string {
  const dir = test.info().outputPath('brave-profile');
  mkdirSync(dir, { recursive: true });
  return dir;
}

function themeGroup(page: Page) {
  return page.getByRole('radiogroup', { name: 'Theme' });
}

function themeRadio(page: Page, name: ThemeName) {
  return themeGroup(page).getByRole('radio', { name });
}

function themeLabel(page: Page, name: ThemeName) {
  return themeGroup(page).locator(`label[title="${name}"]`);
}

function background(page: Page): Promise<string> {
  return page.evaluate(() => getComputedStyle(document.body).backgroundColor);
}

test('popup theme follows Brave, remembers overrides, and fits the header', async () => {
  const { context, extensionId } = await launchWithExtension(profileDir());
  try {
    const page = await context.newPage();
    await page.setViewportSize({ width: 380, height: 720 });
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.goto(`chrome-extension://${extensionId}/popup.html`);

    const group = themeGroup(page);
    await expect(group).toBeVisible();
    await expect(themeRadio(page, 'Browser theme')).toBeChecked();
    await expect.poll(() => background(page)).toBe(DARK_BG);
    expect(
      await page.evaluate(async () => {
        const script = document.querySelector('script[src="/theme-boot.js"]');
        if (!(script instanceof HTMLScriptElement)) return false;
        return (await fetch(script.src)).ok;
      }),
    ).toBe(true);

    const layout = await page.evaluate(() => ({
      documentWidth: document.documentElement.scrollWidth,
      optionCount: document.querySelectorAll('.xgif-theme-option').length,
      furthestOptionRight: Math.max(
        ...Array.from(
          document.querySelectorAll('.xgif-theme-option'),
          element => element.getBoundingClientRect().right,
        ),
      ),
      options: Array.from(document.querySelectorAll('.xgif-theme-option'), element => {
        const rect = element.getBoundingClientRect();
        return {
          text: element.textContent?.trim() ?? '',
          iconCount: element.querySelectorAll('svg[aria-hidden="true"]').length,
          width: rect.width,
          height: rect.height,
        };
      }),
      header: (() => {
        const header = document.querySelector('.xgif-header')?.getBoundingClientRect();
        const heading = document.querySelector('.xgif-heading')?.getBoundingClientRect();
        const badge = document.querySelector('.xgif-badge')?.getBoundingClientRect();
        const theme = document.querySelector('.xgif-theme')?.getBoundingClientRect();
        return {
          centerX: header ? header.left + header.width / 2 : 0,
          headingRight: heading?.right ?? 0,
          badgeCenterX: badge ? badge.left + badge.width / 2 : 0,
          badgeLeft: badge?.left ?? 0,
          badgeRight: badge?.right ?? 0,
          themeLeft: theme?.left ?? 0,
        };
      })(),
    }));
    expect(layout.optionCount).toBe(3);
    expect(layout.documentWidth).toBeLessThanOrEqual(380);
    expect(layout.furthestOptionRight).toBeLessThanOrEqual(380);
    expect(layout.options).toHaveLength(3);
    for (const option of layout.options) {
      expect(option.text).toBe('');
      expect(option.iconCount).toBe(1);
      expect(option.width).toBeGreaterThanOrEqual(24);
      expect(option.height).toBeGreaterThanOrEqual(24);
    }
    expect(layout.header.centerX).toBeGreaterThan(0);
    expect(layout.header.badgeCenterX).toBeGreaterThan(0);
    expect(Math.abs(layout.header.badgeCenterX - layout.header.centerX)).toBeLessThanOrEqual(1);
    expect(layout.header.headingRight).toBeLessThan(layout.header.badgeLeft);
    expect(layout.header.badgeRight).toBeLessThan(layout.header.themeLeft);

    await page.evaluate(() => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    });
    await page.keyboard.press('Tab');
    const focus = await page.evaluate(() => {
      const active = document.activeElement;
      const label = active?.closest('label');
      const style = label ? getComputedStyle(label) : null;
      return {
        type: active?.getAttribute('type'),
        value: active?.getAttribute('value'),
        labelMatches: label?.matches(':has(input:focus-visible)') ?? false,
        outlineStyle: style?.outlineStyle ?? '',
        outlineWidth: style?.outlineWidth ?? '',
      };
    });
    expect(focus).toEqual({
      type: 'radio',
      value: 'browser',
      labelMatches: true,
      outlineStyle: 'solid',
      outlineWidth: '2px',
    });

    await page.emulateMedia({ colorScheme: 'light' });
    await expect.poll(() => background(page)).toBe(LIGHT_BG);
    await expect(themeRadio(page, 'Browser theme')).toBeChecked();

    await themeLabel(page, 'Dark theme').click();
    await expect(themeRadio(page, 'Dark theme')).toBeChecked();
    await expect
      .poll(() => page.evaluate(key => localStorage.getItem(key), THEME_STORAGE_KEY))
      .toBe('dark');
    await expect.poll(() => background(page)).toBe(DARK_BG);
    await page.emulateMedia({ colorScheme: 'light' });
    await expect.poll(() => background(page)).toBe(DARK_BG);

    await page.reload();
    await expect(group).toBeVisible();
    await expect(themeRadio(page, 'Dark theme')).toBeChecked();
    await expect.poll(() => background(page)).toBe(DARK_BG);

    await themeLabel(page, 'Light theme').click();
    await expect(themeRadio(page, 'Light theme')).toBeChecked();
    await expect
      .poll(() => page.evaluate(key => localStorage.getItem(key), THEME_STORAGE_KEY))
      .toBe('light');
    await page.emulateMedia({ colorScheme: 'dark' });
    await expect.poll(() => background(page)).toBe(LIGHT_BG);

    await page.reload();
    await expect(group).toBeVisible();
    await expect(themeRadio(page, 'Light theme')).toBeChecked();
    await expect.poll(() => background(page)).toBe(LIGHT_BG);

    await themeLabel(page, 'Browser theme').click();
    await expect(themeRadio(page, 'Browser theme')).toBeChecked();
    await expect.poll(() => page.evaluate(key => localStorage.getItem(key), THEME_STORAGE_KEY)).toBeNull();
    await page.emulateMedia({ colorScheme: 'dark' });
    await expect.poll(() => background(page)).toBe(DARK_BG);
    await page.emulateMedia({ colorScheme: 'light' });
    await expect.poll(() => background(page)).toBe(LIGHT_BG);

    await page.emulateMedia({ colorScheme: 'dark' });
    await page.reload();
    await expect(group).toBeVisible();
    await expect(themeRadio(page, 'Browser theme')).toBeChecked();
    await expect.poll(() => background(page)).toBe(DARK_BG);
  } finally {
    await context.close();
  }
});
