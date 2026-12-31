// Renders the extension icon master (assets/icon.svg) to the PNG sizes WXT
// auto-discovers in public/icon/. Uses the installed Brave via Playwright (no
// browser download); set BRAVE_PATH to override the default Windows path.
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = path.join(root, 'assets', 'icon.svg');
const outDir = path.join(root, 'public', 'icon');
const SIZES = [16, 32, 48, 96, 128];
const BRAVE_PATH =
  process.env.BRAVE_PATH ?? 'C:/Program Files/BraveSoftware/Brave-Browser/Application/brave.exe';

if (!existsSync(BRAVE_PATH)) {
  console.error(`icons: Brave was not found at ${BRAVE_PATH}. Set BRAVE_PATH to render the icons.`);
  process.exit(1);
}

// Inline the SVG as a data URL so the page has no file:// subresource access.
const svgDataUrl = `data:image/svg+xml;base64,${readFileSync(source).toString('base64')}`;

mkdirSync(outDir, { recursive: true });
const browser = await chromium.launch({ executablePath: BRAVE_PATH, headless: true });
try {
  for (const size of SIZES) {
    const page = await browser.newPage({
      viewport: { width: size, height: size },
      deviceScaleFactor: 1,
    });
    await page.setContent(
      `<!doctype html><html><body style="margin:0;background:transparent">` +
        `<img src="${svgDataUrl}" width="${size}" height="${size}" style="display:block">` +
        `</body></html>`,
    );
    await page.waitForFunction(() => {
      const img = document.querySelector('img');
      return Boolean(img && img.complete);
    });
    const loaded = await page.evaluate(() => {
      const img = document.querySelector('img');
      return Boolean(img && img.complete && img.naturalWidth > 0);
    });
    if (!loaded) {
      throw new Error(`assets/icon.svg failed to load (invalid XML or unsupported SVG?) for ${size}px`);
    }
    const out = path.join(outDir, `${size}.png`);
    await page.screenshot({
      path: out,
      omitBackground: true,
      clip: { x: 0, y: 0, width: size, height: size },
    });
    await page.close();
    if (statSync(out).size === 0) {
      throw new Error(`rendered icon is empty: ${out}`);
    }
    console.log(`icons: wrote ${path.relative(root, out)}`);
  }
} finally {
  await browser.close();
}
