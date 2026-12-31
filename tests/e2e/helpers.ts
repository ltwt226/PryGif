import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, test } from '@playwright/test';
import type { BrowserContext, Worker } from '@playwright/test';

export const BRAVE_PATH =
  process.env.BRAVE_PATH ?? 'C:/Program Files/BraveSoftware/Brave-Browser/Application/brave.exe';

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
export const EXTENSION_DIST = path.resolve(TEST_DIR, '..', '..', '.output', 'chrome-mv3');

export interface LaunchedExtension {
  context: BrowserContext;
  extensionId: string;
  serviceWorker: Worker;
}

/**
 * Launches the installed Brave with the built unpacked extension loaded from
 * `.output/chrome-mv3` and returns the persistent context plus its background
 * service worker. Skips the calling test if Brave is not installed.
 */
export async function launchWithExtension(userDataDir: string): Promise<LaunchedExtension> {
  test.skip(
    !existsSync(BRAVE_PATH),
    `Brave was not found at ${BRAVE_PATH}. Set BRAVE_PATH to run the e2e tests.`,
  );
  const manifestPath = path.join(EXTENSION_DIST, 'manifest.json');
  if (!existsSync(manifestPath)) {
    throw new Error(`Extension build not found at ${manifestPath}. Run "npm run build" first.`);
  }

  const context = await chromium.launchPersistentContext(userDataDir, {
    executablePath: BRAVE_PATH,
    headless: true,
    args: [
      `--disable-extensions-except=${EXTENSION_DIST}`,
      `--load-extension=${EXTENSION_DIST}`,
      '--no-first-run',
      '--no-default-browser-check',
    ],
  });

  try {
    let serviceWorker = context.serviceWorkers()[0];
    if (!serviceWorker) {
      serviceWorker = await context.waitForEvent('serviceworker', { timeout: 20_000 });
    }
    const extensionId = new URL(serviceWorker.url()).host;
    return { context, extensionId, serviceWorker };
  } catch (error) {
    await context.close().catch(() => {});
    throw error;
  }
}
