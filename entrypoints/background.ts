import { browser } from 'wxt/browser';
import {
  OFFSCREEN_PATH,
  createBadgeController,
  isOffscreenRunResponse,
  waitForDownloadWith,
} from '../lib/background/chrome';
import { createChromeOffscreenDocuments } from '../lib/background/chrome-host';
import { createBackgroundController } from '../lib/background/controller';
import { createOffscreenLifecycle, createQueryOffscreenStatus } from '../lib/background/offscreen';
import {
  JobCoordinator,
  type CoordinatorDeps,
} from '../lib/jobs/coordinator';
import { loadState, saveState } from '../lib/jobs/state';
import { loadSettings, resolveJobConversion, saveSettings } from '../lib/settings';
import type { OffscreenRunResponse } from '../lib/messages';
import type { JobRecord } from '../lib/types';

const DEFAULT_START_ERROR = 'Could not start the conversion. Please try again.';

const offscreenUrl = browser.runtime.getURL(`/${OFFSCREEN_PATH}`);
const documents = createChromeOffscreenDocuments({
  getDocumentUrl: () => offscreenUrl,
  getContexts: (filter) => chrome.runtime.getContexts(filter),
  createDocument: (options) => chrome.offscreen.createDocument(options),
  closeDocument: () => chrome.offscreen.closeDocument(),
});
const queryStatus = createQueryOffscreenStatus((message) => browser.runtime.sendMessage(message));
const offscreen = createOffscreenLifecycle({ documents, queryStatus });

async function runOffscreen(job: JobRecord): Promise<OffscreenRunResponse> {
  try {
    const response: unknown = await browser.runtime.sendMessage({
      type: 'PRYGIF_OFFSCREEN_RUN',
      jobId: job.id,
      media: job.media,
      conversion: resolveJobConversion(job),
    });
    if (isOffscreenRunResponse(response)) return response;
    return { ok: false, error: DEFAULT_START_ERROR };
  } catch (error) {
    console.error('PryGif: failed to send the job to the offscreen document', error);
    return { ok: false, error: DEFAULT_START_ERROR };
  }
}

async function startDownload(blobUrl: string, filename: string): Promise<number> {
  const downloadId: unknown = await browser.downloads.download({
    url: blobUrl,
    filename,
    saveAs: false,
    conflictAction: 'uniquify',
  });
  if (typeof downloadId !== 'number' || !Number.isFinite(downloadId)) {
    throw new Error('Could not save the GIF to Downloads.');
  }
  return downloadId;
}

function waitForDownload(downloadId: number): Promise<{ savedName?: string }> {
  return waitForDownloadWith({
    downloadId,
    search: (query) => browser.downloads.search(query),
  });
}

async function showDownload(downloadId: number): Promise<void> {
  await browser.downloads.show(downloadId);
}

export default defineBackground({
  persistent: { firefox: true },
  main: () => {
    const badge = createBadgeController({
      setBadgeText: (details) => browser.action.setBadgeText(details),
      setBadgeBackgroundColor: (details) => browser.action.setBadgeBackgroundColor(details),
    });

    const deps: CoordinatorDeps = {
      loadState,
      saveState,
      loadSettings,
      saveSettings,
      now: () => Date.now(),
      newId: () => crypto.randomUUID(),
      ensureOffscreen: offscreen.ensureOffscreen,
      closeOffscreen: offscreen.closeOffscreen,
      getOffscreenStatus: offscreen.getOffscreenStatus,
      runOffscreen,
      startDownload,
      waitForDownload,
      showDownload,
      setBadge: badge.setBadge,
    };

    const coordinator = new JobCoordinator(deps);
    const controller = createBackgroundController(coordinator, { offscreenUrl });

    browser.runtime.onMessage.addListener((message, sender, sendResponse) =>
      controller.handleRuntimeMessage(message, sender, sendResponse),
    );
  },
});
