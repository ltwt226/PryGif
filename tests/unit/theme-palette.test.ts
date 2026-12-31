import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const EXPECTED_TOKENS = [
  'bg',
  'surface',
  'ink',
  'muted',
  'line',
  'line-strong',
  'accent',
  'accent-soft',
  'warning-bg',
  'warning-line',
  'warning-ink',
  'error-ink',
  'error-bg',
  'error-line',
  'success-ink',
  'disabled-bg',
  'disabled-ink',
  'primary-bg',
  'primary-ink',
  'primary-hover-bg',
  'primary-active-bg',
  'secondary-hover-bg',
  'thumb-bg',
  'thumb-top',
  'thumb-bottom',
] as const;

type TokenName = (typeof EXPECTED_TOKENS)[number];
type Palette = Record<TokenName, readonly [string, string]>;

const TEXT_PAIRS: ReadonlyArray<readonly [TokenName, TokenName]> = [
  ['ink', 'bg'],
  ['ink', 'surface'],
  ['ink', 'accent-soft'],
  ['ink', 'secondary-hover-bg'],
  ['muted', 'bg'],
  ['muted', 'surface'],
  ['muted', 'accent-soft'],
  ['warning-ink', 'warning-bg'],
  ['error-ink', 'error-bg'],
  ['error-ink', 'surface'],
  ['success-ink', 'surface'],
  ['success-ink', 'bg'],
  ['primary-ink', 'primary-bg'],
  ['primary-ink', 'primary-hover-bg'],
  ['primary-ink', 'primary-active-bg'],
  ['disabled-ink', 'disabled-bg'],
];

const ACCENT_UI_PAIRS: ReadonlyArray<readonly [TokenName, TokenName]> = [
  ['accent', 'bg'],
  ['accent', 'surface'],
  ['accent', 'accent-soft'],
];

const DARK_UI_PAIRS: ReadonlyArray<readonly [TokenName, TokenName]> = [
  ['line-strong', 'surface'],
  ['line-strong', 'bg'],
];

const css = readFileSync(resolve(process.cwd(), 'entrypoints/popup/style.css'), 'utf8');

function parsePalette(source: string): Palette {
  const rootBlock = source.match(/:root\s*\{([^}]*)\}/)?.[1] ?? '';
  const tokens: Partial<Record<TokenName, readonly [string, string]>> = {};
  const pattern =
    /--xgif-([a-z0-9-]+):\s*light-dark\(\s*(#[0-9a-fA-F]{6})\s*,\s*(#[0-9a-fA-F]{6})\s*\)\s*;/g;
  for (const match of rootBlock.matchAll(pattern)) {
    const [, name, light, dark] = match;
    if (name && light && dark) {
      tokens[name as TokenName] = [light, dark];
    }
  }
  return tokens as Palette;
}

function luminance(hex: string): number {
  const channels = hex
    .replace('#', '')
    .match(/../g)
    ?.map(part => parseInt(part, 16) / 255)
    .map(value => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4));
  if (!channels || channels.length !== 3) throw new Error(`Invalid color: ${hex}`);
  const [red, green, blue] = channels as [number, number, number];
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

function contrast(foreground: string, background: string): number {
  const lighter = Math.max(luminance(foreground), luminance(background));
  const darker = Math.min(luminance(foreground), luminance(background));
  return (lighter + 0.05) / (darker + 0.05);
}

function hueSaturation(hex: string): { hue: number; saturation: number } {
  const channels = hex.replace('#', '').match(/../g)?.map(part => parseInt(part, 16) / 255);
  if (!channels || channels.length !== 3) throw new Error(`Invalid color: ${hex}`);
  const [red, green, blue] = channels as [number, number, number];
  const max = Math.max(red, green, blue);
  const min = Math.min(red, green, blue);
  const delta = max - min;
  if (delta === 0) return { hue: 0, saturation: 0 };

  let hue: number;
  if (max === red) hue = 60 * (((green - blue) / delta) % 6);
  else if (max === green) hue = 60 * ((blue - red) / delta + 2);
  else hue = 60 * ((red - green) / delta + 4);
  if (hue < 0) hue += 360;

  const lightness = (max + min) / 2;
  return { hue, saturation: delta / (1 - Math.abs(2 * lightness - 1)) };
}

function pair(palette: Palette, foreground: TokenName, background: TokenName, themeIndex: 0 | 1) {
  return [palette[foreground][themeIndex], palette[background][themeIndex]] as const;
}

const palette = parsePalette(css);

describe('popup theme palette', () => {
  it('declares exactly the semantic light/dark tokens', () => {
    const matches = css.match(/--xgif-[a-z0-9-]+:\s*light-dark\(/g) ?? [];
    expect(matches).toHaveLength(EXPECTED_TOKENS.length);
    expect(Object.keys(palette).sort()).toEqual([...EXPECTED_TOKENS].sort());
    for (const token of EXPECTED_TOKENS) {
      expect(palette[token], token).toHaveLength(2);
      expect(palette[token][0], `${token} light`).toMatch(/^#[0-9a-f]{6}$/i);
      expect(palette[token][1], `${token} dark`).toMatch(/^#[0-9a-f]{6}$/i);
    }
  });

  it('switches color-scheme for browser, light, and dark modes', () => {
    expect(css).toMatch(/:root\s*\{[^}]*color-scheme:\s*light dark\s*;/s);
    expect(css).toMatch(/:root\[data-xgif-theme='light'\]\s*\{\s*color-scheme:\s*light\s*;\s*\}/);
    expect(css).toMatch(/:root\[data-xgif-theme='dark'\]\s*\{\s*color-scheme:\s*dark\s*;\s*\}/);
  });

  it.each(TEXT_PAIRS)('keeps %s readable on %s in both themes', (foreground, background) => {
    for (const [themeIndex, theme] of [
      [0, 'light'],
      [1, 'dark'],
    ] as const) {
      const [fg, bg] = pair(palette, foreground, background, themeIndex);
      expect(contrast(fg, bg), `${theme}: ${foreground} (${fg}) on ${background} (${bg})`).toBeGreaterThanOrEqual(
        4.5,
      );
    }
  });

  it.each(ACCENT_UI_PAIRS)('keeps %s distinct on %s in both themes', (foreground, background) => {
    for (const [themeIndex, theme] of [
      [0, 'light'],
      [1, 'dark'],
    ] as const) {
      const [fg, bg] = pair(palette, foreground, background, themeIndex);
      expect(contrast(fg, bg), `${theme}: ${foreground} (${fg}) on ${background} (${bg})`).toBeGreaterThanOrEqual(
        3,
      );
    }
  });

  it.each(DARK_UI_PAIRS)('keeps dark %s visible on %s', (foreground, background) => {
    const [fg, bg] = pair(palette, foreground, background, 1);
    expect(contrast(fg, bg), `dark: ${foreground} (${fg}) on ${background} (${bg})`).toBeGreaterThanOrEqual(3);
  });

  it('keeps the accent in the purple/plum hue family', () => {
    for (const [themeIndex, theme] of [
      [0, 'light'],
      [1, 'dark'],
    ] as const) {
      const accent = palette.accent[themeIndex];
      const { hue, saturation } = hueSaturation(accent);
      expect(hue, `${theme} accent (${accent}) hue`).toBeGreaterThanOrEqual(290);
      expect(hue, `${theme} accent (${accent}) hue`).toBeLessThanOrEqual(340);
      expect(saturation, `${theme} accent (${accent}) saturation`).toBeGreaterThanOrEqual(0.35);
    }
  });
});
