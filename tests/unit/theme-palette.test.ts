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

const PALETTE_IDS = ['oled', 'aubergine-neutral', 'legacy-slate', 'teal-slate'] as const;

type TokenName = (typeof EXPECTED_TOKENS)[number];
type PaletteId = (typeof PALETTE_IDS)[number];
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

const UI_BORDER_PAIRS: ReadonlyArray<readonly [TokenName, TokenName]> = [
  ['line-strong', 'surface'],
  ['line-strong', 'bg'],
];

const rawCss = readFileSync(resolve(process.cwd(), 'entrypoints/popup/style.css'), 'utf8');
const css = rawCss.replace(/\/\*[\s\S]*?\*\//g, '');

function paletteForSelector(selector: string): PaletteId {
  if (selector.includes("[data-prygif-palette='oled']")) return 'oled';
  if (selector.includes("[data-prygif-palette='legacy-slate']")) return 'legacy-slate';
  if (selector.includes("[data-prygif-palette='teal-slate']")) return 'teal-slate';
  if (
    selector === ":root, [data-prygif-palette='aubergine-neutral']" ||
    selector === "[data-prygif-palette='aubergine-neutral'], :root"
  ) {
    return 'aubergine-neutral';
  }
  throw new Error(`Unrecognized token block selector: ${selector}`);
}

function parsePalettes(source: string): Map<PaletteId, Palette> {
  const palettes = new Map<PaletteId, Palette>();
  const tokenPattern =
    /--prygif-([a-z0-9-]+):\s*light-dark\(\s*(#[0-9a-fA-F]{6})\s*,\s*(#[0-9a-fA-F]{6})\s*\)\s*;/g;
  for (const block of source.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selector = (block[1] ?? '').replace(/\s+/g, ' ').replace(/\s*,\s*/g, ', ').trim();
    const body = block[2] ?? '';
    const entries = [...body.matchAll(tokenPattern)];
    if (entries.length === 0) continue;

    const paletteId = paletteForSelector(selector);
    expect(palettes.has(paletteId), `duplicate palette block ${paletteId}`).toBe(false);
    const tokens: Partial<Record<TokenName, readonly [string, string]>> = {};
    for (const [, name, light, dark] of entries) {
      if (!name || !light || !dark) continue;
      expect(Object.hasOwn(tokens, name), `duplicate token ${name} in ${paletteId}`).toBe(false);
      tokens[name as TokenName] = [light, dark];
    }
    palettes.set(paletteId, tokens as Palette);
  }
  return palettes;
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

function pair(
  palette: Palette,
  foreground: TokenName,
  background: TokenName,
  themeIndex: 0 | 1,
) {
  return [palette[foreground][themeIndex], palette[background][themeIndex]] as const;
}

const palettes = parsePalettes(css);

describe('popup theme palettes', () => {
  it('declares exactly the semantic light/dark tokens for all four palettes', () => {
    expect([...palettes.keys()].sort()).toEqual([...PALETTE_IDS].sort());
    const tokenDeclarations = css.match(/--prygif-[a-z0-9-]+:\s*light-dark\(/g) ?? [];
    expect(tokenDeclarations).toHaveLength(EXPECTED_TOKENS.length * PALETTE_IDS.length);

    for (const paletteId of PALETTE_IDS) {
      const palette = palettes.get(paletteId);
      expect(palette, paletteId).toBeDefined();
      expect(Object.keys(palette!).sort()).toEqual([...EXPECTED_TOKENS].sort());
      for (const token of EXPECTED_TOKENS) {
        expect(palette![token], `${paletteId} ${token}`).toHaveLength(2);
        expect(palette![token][0], `${paletteId} ${token} light`).toMatch(/^#[0-9a-f]{6}$/i);
        expect(palette![token][1], `${paletteId} ${token} dark`).toMatch(/^#[0-9a-f]{6}$/i);
      }
    }
  });

  it('scopes palette blocks so nested previews can apply a complete palette', () => {
    for (const paletteId of PALETTE_IDS) {
      expect(css).toContain(`[data-prygif-palette='${paletteId}']`);
    }
    expect(css).toMatch(/:root\s*,\s*\[data-prygif-palette='aubergine-neutral'\]\s*\{/);
    expect(css).not.toMatch(/\[data-prygif-palette='aubergine'\]/);
  });

  it('uses pure black OLED dark tokens and mirrors Neutral light tokens', () => {
    const oled = palettes.get('oled')!;
    const neutral = palettes.get('aubergine-neutral')!;

    expect(oled.bg[1]).toBe('#000000');
    expect(oled.surface[1]).toBe('#0d0b12');
    for (const token of EXPECTED_TOKENS) {
      expect(oled[token][0], `oled light ${token}`).toBe(neutral[token][0]);
    }
    expect(oled.bg[1]).not.toBe(neutral.bg[1]);
    expect(oled.surface[1]).not.toBe(neutral.surface[1]);
  });

  it('switches color-scheme for browser, light, and dark modes', () => {
    expect(css).toMatch(/:root\s*\{\s*color-scheme:\s*light dark;\s*\}/);
    expect(css).toMatch(/:root\[data-prygif-theme='light'\]\s*\{\s*color-scheme:\s*light;\s*\}/);
    expect(css).toMatch(/:root\[data-prygif-theme='dark'\]\s*\{\s*color-scheme:\s*dark;\s*\}/);
  });

  it.each(PALETTE_IDS.flatMap(paletteId => TEXT_PAIRS.map(pairTokens => [paletteId, ...pairTokens] as const)))(
    '%s keeps %s readable on %s in both modes',
    (paletteId, foreground, background) => {
      const palette = palettes.get(paletteId)!;
      for (const [themeIndex, theme] of [
        [0, 'light'],
        [1, 'dark'],
      ] as const) {
        const [fg, bg] = pair(palette, foreground, background, themeIndex);
        expect(
          contrast(fg, bg),
          `${paletteId} ${theme}: ${foreground} (${fg}) on ${background} (${bg})`,
        ).toBeGreaterThanOrEqual(4.5);
      }
    },
  );

  it.each(PALETTE_IDS.flatMap(paletteId => ACCENT_UI_PAIRS.map(pairTokens => [paletteId, ...pairTokens] as const)))(
    '%s keeps %s distinct on %s in both modes',
    (paletteId, foreground, background) => {
      const palette = palettes.get(paletteId)!;
      for (const [themeIndex, theme] of [
        [0, 'light'],
        [1, 'dark'],
      ] as const) {
        const [fg, bg] = pair(palette, foreground, background, themeIndex);
        expect(
          contrast(fg, bg),
          `${paletteId} ${theme}: ${foreground} (${fg}) on ${background} (${bg})`,
        ).toBeGreaterThanOrEqual(3);
      }
    },
  );

  it.each(PALETTE_IDS.flatMap(paletteId => UI_BORDER_PAIRS.map(pairTokens => [paletteId, ...pairTokens] as const)))(
    '%s keeps %s visible on %s in both modes',
    (paletteId, foreground, background) => {
      const palette = palettes.get(paletteId)!;
      for (const [themeIndex, theme] of [
        [0, 'light'],
        [1, 'dark'],
      ] as const) {
        const [fg, bg] = pair(palette, foreground, background, themeIndex);
        expect(
          contrast(fg, bg),
          `${paletteId} ${theme}: ${foreground} (${fg}) on ${background} (${bg})`,
        ).toBeGreaterThanOrEqual(3);
      }
    },
  );

  it('restores the Legacy Slate blue accent pair from v0.2.0', () => {
    const palette = palettes.get('legacy-slate')!;
    expect(palette.accent).toEqual(['#0b63ce', '#6cb6ff']);
    expect(palette['accent-soft']).toEqual(['#e8f1fd', '#15283d']);
  });

  it('builds Teal Slate from Legacy Slate with only the accent pair swapped to teal', () => {
    const legacy = palettes.get('legacy-slate')!;
    const teal = palettes.get('teal-slate')!;

    expect(teal.accent).toEqual(['#0f766e', '#4fd1c5']);
    expect(teal['accent-soft']).toEqual(['#e0f2ef', '#123b39']);

    for (const token of EXPECTED_TOKENS) {
      if (token === 'accent' || token === 'accent-soft') continue;
      expect(teal[token], `teal-slate ${token}`).toEqual(legacy[token]);
    }
  });

  const accentHueGuards: Record<
    PaletteId,
    { minHue: number; maxHue: number; minSaturation: number }
  > = {
    oled: { minHue: 270, maxHue: 340, minSaturation: 0.3 },
    'aubergine-neutral': { minHue: 270, maxHue: 340, minSaturation: 0.3 },
    'legacy-slate': { minHue: 195, maxHue: 225, minSaturation: 0.5 },
    'teal-slate': { minHue: 165, maxHue: 190, minSaturation: 0.5 },
  };

  it.each(PALETTE_IDS)('%s keeps its accent within its documented hue family', paletteId => {
    const palette = palettes.get(paletteId)!;
    const guard = accentHueGuards[paletteId];
    for (const [themeIndex, theme] of [
      [0, 'light'],
      [1, 'dark'],
    ] as const) {
      const accent = palette.accent[themeIndex];
      const { hue, saturation } = hueSaturation(accent);
      expect(hue, `${paletteId} ${theme} accent (${accent}) hue`).toBeGreaterThanOrEqual(
        guard.minHue,
      );
      expect(hue, `${paletteId} ${theme} accent (${accent}) hue`).toBeLessThanOrEqual(
        guard.maxHue,
      );
      expect(
        saturation,
        `${paletteId} ${theme} accent (${accent}) saturation`,
      ).toBeGreaterThanOrEqual(guard.minSaturation);
    }
  });
});
