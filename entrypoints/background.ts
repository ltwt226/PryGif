import { browser } from 'wxt/browser';
import {
  OFFSCREEN_PATH,
  OFFSCREEN_READY_POLL_MS,
  OFFSCREEN_READY_TIMEOUT_MS,
  createBadgeController,
  delay,
  getOffscreenProbe,
  isMissingOffscreenError,
  isOffscreenRunResponse,
  isOffscreenStatus,
  waitForDownloadWith,
} from '../lib/background/chrome';
import { createBackgroundController } from '../lib/background/controller';
import {
  JobCoordinator,
  type CoordinatorDeps,
} from '../lib/jobs/coordinator';
import { loadState, saveState } from '../lib/jobs/state';
import { loadSettings, resolveJobConversion, saveSettings } from '../lib/settings';
import type { OffscreenProbe, OffscreenRunResponse, OffscreenStatus } from '../lib/messages';
import type { JobRecord } from '../lib/types';

const DEFAULT_START_ERROR = 'Could not start the conversion. Please try again.';

async function hasOffscreenDocument(): Promise<boolean> {
  const documentUrl = chrome.runtime.getURL(OFFSCREEN_PATH);
  const contexts = await chrome.runtime.getContexts({
    contextTypes: ['OFFSCREEN_DOCUMENT'],
    documentUrls: [documentUrl],
  });
  return contexts.length > 0;
}

async function queryOffscreenStatus(): Promise<OffscreenStatus | null> {
  try {
    const response: unknown = await browser.runtime.sendMessage({ type: 'PRYGIF_OFFSCREEN_STATUS' });
    return isOffscreenStatus(response) ? response : null;
  } catch {
    return null;
  }
}

async function ensureOffscreen(): Promise<void> {
  if (!(await hasOffscreenDocument())) {
    try {
      await chrome.offscreen.createDocument({
        url: OFFSCREEN_PATH,
        reasons: ['WORKERS', 'BLOBS'],
        justification: 'Convert media to GIF locally',
      });
    } catch (error) {
      // A concurrent caller may have created the single allowed document
      // between the context check and createDocument(). Continue only when an
      // offscreen document now exists; otherwise surface the failure.
      let exists = false;
      try {
        exists = await hasOffscreenDocument();
      } catch {
        exists = false;
      }
      if (!exists) throw error;
    }
  }

  // Wait until the new document answers a status query so the RUN message
  // cannot race its message listener.
  const deadline = Date.now() + OFFSCREEN_READY_TIMEOUT_MS;
  for (;;) {
    const status = await queryOffscreenStatus();
    if (status !== null) return;
    if (Date.now() >= deadline) {
      throw new Error('The conversion engine did not start in time. Please try again.');
    }
    await delay(OFFSCREEN_READY_POLL_MS);
  }
}

async function closeOffscreen(): Promise<void> {
  let exists = true;
  try {
    exists = await hasOffscreenDocument();
  } catch {
    // If contexts cannot be queried, fall through and let closeDocument decide.
  }
  if (!exists) return;

  try {
    await chrome.offscreen.closeDocument();
  } catch (error) {
    // Closing is idempotent: a document may already have closed between the
    // context check and closeDocument().
    if (isMissingOffscreenError(error)) return;
    let stillExists = true;
    try {
      stillExists = await hasOffscreenDocument();
    } catch {
      stillExists = true;
    }
    if (!stillExists) return;
    throw error;
  }
}

async function getOffscreenStatus(): Promise<OffscreenProbe | null> {
  return await getOffscreenProbe({
    hasDocument: hasOffscreenDocument,
    queryStatus: queryOffscreenStatus,
  });
}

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

export default defineBackground(() => {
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
    ensureOffscreen,
    closeOffscreen,
    getOffscreenStatus,
    runOffscreen,
    startDownload,
    waitForDownload,
    showDownload,
    setBadge: badge.setBadge,
  };

  const coordinator = new JobCoordinator(deps);
  const controller = createBackgroundController(coordinator, {
    offscreenUrl: chrome.runtime.getURL(OFFSCREEN_PATH),
  });

  browser.runtime.onMessage.addListener((message, sender, sendResponse) =>
    controller.handleRuntimeMessage(message, sender, sendResponse),
  );
});
