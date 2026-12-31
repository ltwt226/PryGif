import { mkdirSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { launchWithExtension } from './helpers';

const THEME_STORAGE_KEY = 'prygif.theme.v1';
const LIGHT_BG = 'rgb(246, 243, 250)';
const DARK_BG = 'rgb(11, 11, 12)';

type AppearanceName = 'Browser' | 'Light' | 'Dark';

function profileDir(): string {
  const dir = test.info().outputPath('brave-profile');
  mkdirSync(dir, { recursive: true });
  return dir;
}

function appearanceGroup(page: Page) {
  return page.getByRole('radiogroup', { name: 'Appearance' });
}

function appearanceRadio(page: Page, name: AppearanceName) {
  return appearanceGroup(page).getByRole('radio', { name });
}

function appearanceLabel(page: Page, name: AppearanceName) {
  return appearanceGroup(page).locator(`label[title="${name}"]`);
}

function background(page: Page): Promise<string> {
  return page.evaluate(() => getComputedStyle(document.body).backgroundColor);
}

test('popup appearance follows Brave, remembers overrides, and fits the header', async () => {
  const { context, extensionId } = await launchWithExtension(profileDir());
  try {
    const page = await context.newPage();
    await page.setViewportSize({ width: 380, height: 720 });
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.goto(`chrome-extension://${extensionId}/popup.html`);

    const group = appearanceGroup(page);
    await expect(group).toBeVisible();
    await expect(appearanceRadio(page, 'Browser')).toBeChecked();
    await expect.poll(() => background(page)).toBe(DARK_BG);
    expect(
      await page.evaluate(async () => {
        const script = document.querySelector('script[src="/theme-boot.js"]');
        if (!(script instanceof HTMLScriptElement)) return false;
        return (await fetch(script.src)).ok;
      }),
    ).toBe(true);

    const layout = await page.evaluate(() => {
      const rect = (selector: string) => {
        const box = document.querySelector(selector)?.getBoundingClientRect();
        return box
          ? {
              left: box.left,
              right: box.right,
              top: box.top,
              bottom: box.bottom,
              width: box.width,
              height: box.height,
            }
          : null;
      };
      const options = Array.from(document.querySelectorAll('.prygif-theme-option'), element => {
        const box = element.getBoundingClientRect();
        return {
          text: element.textContent?.trim() ?? '',
          iconCount: element.querySelectorAll('svg[aria-hidden="true"]').length,
          width: box.width,
          height: box.height,
        };
      });
      return {
        documentWidth: document.documentElement.scrollWidth,
        optionCount: options.length,
        furthestOptionRight: Math.max(
          ...Array.from(
            document.querySelectorAll('.prygif-theme-option, .prygif-settings-button'),
            element => element.getBoundingClientRect().right,
          ),
        ),
        options,
        header: rect('.prygif-header'),
        heading: rect('.prygif-heading'),
        titleRow: rect('.prygif-title-row'),
        logo: rect('.prygif-logo'),
        logoLoaded: (() => {
          const image = document.querySelector('.prygif-logo');
          return image instanceof HTMLImageElement && image.complete && image.naturalWidth > 0;
        })(),
        title: rect('.prygif-title'),
        titleText: document.querySelector('.prygif-title')?.textContent?.trim() ?? '',
        badge: rect('.prygif-badge'),
        theme: rect('.prygif-theme'),
        gear: rect('.prygif-settings-button'),
      };
    });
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

    expect(layout.header).not.toBeNull();
    expect(layout.heading).not.toBeNull();
    expect(layout.titleRow).not.toBeNull();
    expect(layout.badge).not.toBeNull();
    expect(layout.theme).not.toBeNull();
    expect(layout.gear).not.toBeNull();
    const header = layout.header!;
    const heading = layout.heading!;
    const titleRow = layout.titleRow!;
    const badge = layout.badge!;
    const theme = layout.theme!;
    const gear = layout.gear!;
    const headerCenter = header.left + header.width / 2;
    const badgeCenter = badge.left + badge.width / 2;

    // The title/version row and badge form one left-aligned group; the controls
    // stay anchored to the right with clear space between the two groups.
    expect(Math.abs(titleRow.left - heading.left)).toBeLessThanOrEqual(0.5);
    expect(Math.abs(titleRow.left - header.left)).toBeLessThanOrEqual(0.5);
    expect(titleRow.right).toBeLessThan(badge.left);
    expect(badge.right).toBeLessThanOrEqual(heading.right + 0.5);
    expect(headerCenter - badgeCenter).toBeGreaterThan(20);
    expect(theme.left - heading.right).toBeGreaterThanOrEqual(24);
    expect(theme.right).toBeLessThanOrEqual(gear.left);
    expect(Math.abs(gear.right - header.right)).toBeLessThanOrEqual(1);
    expect(gear.right).toBeLessThanOrEqual(380);
    expect(gear.width).toBeGreaterThanOrEqual(24);
    expect(gear.height).toBeGreaterThanOrEqual(24);

    // Logo + "ryGif": the logo's P is the first letter of the visible wordmark;
    // the heading keeps the full accessible name "PryGif".
    expect(layout.logo).not.toBeNull();
    expect(layout.title).not.toBeNull();
    const logo = layout.logo!;
    const title = layout.title!;
    expect(layout.logoLoaded).toBe(true);
    expect(layout.titleText).toBe('ryGif');
    await expect(page.getByRole('heading', { name: 'PryGif' })).toHaveText('ryGif');
    expect(Math.abs(logo.left - titleRow.left)).toBeLessThanOrEqual(0.5);
    expect(logo.right).toBeLessThanOrEqual(title.left);
    expect(title.left - logo.right).toBeLessThanOrEqual(3);
    expect(logo.width).toBeGreaterThanOrEqual(18);
    expect(logo.height).toBeGreaterThanOrEqual(18);
    expect(
      Math.abs(logo.top + logo.height / 2 - (title.top + title.height / 2)),
    ).toBeLessThanOrEqual(1.5);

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
    await expect(appearanceRadio(page, 'Browser')).toBeChecked();

    await appearanceLabel(page, 'Dark').click();
    await expect(appearanceRadio(page, 'Dark')).toBeChecked();
    await expect
      .poll(() => page.evaluate(key => localStorage.getItem(key), THEME_STORAGE_KEY))
      .toBe('dark');
    await expect.poll(() => background(page)).toBe(DARK_BG);
    await page.emulateMedia({ colorScheme: 'light' });
    await expect.poll(() => background(page)).toBe(DARK_BG);

    await page.reload();
    await expect(group).toBeVisible();
    await expect(appearanceRadio(page, 'Dark')).toBeChecked();
    await expect.poll(() => background(page)).toBe(DARK_BG);

    await appearanceLabel(page, 'Light').click();
    await expect(appearanceRadio(page, 'Light')).toBeChecked();
    await expect
      .poll(() => page.evaluate(key => localStorage.getItem(key), THEME_STORAGE_KEY))
      .toBe('light');
    await page.emulateMedia({ colorScheme: 'dark' });
    await expect.poll(() => background(page)).toBe(LIGHT_BG);

    await page.reload();
    await expect(group).toBeVisible();
    await expect(appearanceRadio(page, 'Light')).toBeChecked();
    await expect.poll(() => background(page)).toBe(LIGHT_BG);

    await appearanceLabel(page, 'Browser').click();
    await expect(appearanceRadio(page, 'Browser')).toBeChecked();
    await expect.poll(() => page.evaluate(key => localStorage.getItem(key), THEME_STORAGE_KEY)).toBeNull();
    await page.emulateMedia({ colorScheme: 'dark' });
    await expect.poll(() => background(page)).toBe(DARK_BG);
    await page.emulateMedia({ colorScheme: 'light' });
    await expect.poll(() => background(page)).toBe(LIGHT_BG);

    await page.emulateMedia({ colorScheme: 'dark' });
    await page.reload();
    await expect(group).toBeVisible();
    await expect(appearanceRadio(page, 'Browser')).toBeChecked();
    await expect.poll(() => background(page)).toBe(DARK_BG);
  } finally {
    await context.close();
  }
});
