import { browser } from 'wxt/browser';
import {
  JobCoordinator,
  type BadgeState,
  type CoordinatorDeps,
} from '../lib/jobs/coordinator';
import { loadState, saveState } from '../lib/jobs/state';
import type {
  OffscreenRunResponse,
  OffscreenStatus,
  OffscreenToBackground,
  PopupToBackground,
} from '../lib/messages';
import type { JobRecord } from '../lib/types';

const OFFSCREEN_PATH = 'offscreen.html';
const OFFSCREEN_READY_POLL_MS = 50;
const OFFSCREEN_READY_TIMEOUT_MS = 2_000;
const OFFSCREEN_STATUS_ATTEMPTS = 4;
const DOWNLOAD_POLL_MS = 250;
const DOWNLOAD_TIMEOUT_MS = 120_000;
const BADGE_DONE_CLEAR_MS = 15_000;

const BADGE_TEXT: Record<Exclude<BadgeState, 'idle'>, string> = {
  busy: '…',
  done: '✓',
  error: '!',
};

const BADGE_COLOR: Record<Exclude<BadgeState, 'idle'>, string> = {
  busy: '#1d9bf0',
  done: '#1a8f4c',
  error: '#cc3333',
};

const HANDLED_MESSAGE_TYPES: ReadonlySet<string> = new Set([
  'XGIF_START_JOB',
  'XGIF_SET_PRESET',
  'XGIF_CANCEL_JOB',
  'XGIF_DISMISS_JOB',
  'XGIF_SHOW_IN_FOLDER',
  'XGIF_RECONCILE',
  'XGIF_JOB_PROGRESS',
  'XGIF_JOB_RESULT',
  'XGIF_JOB_ERROR',
]);

const DEFAULT_BACKGROUND_ERROR = 'Something went wrong. Please try again.';
const DEFAULT_START_ERROR = 'Could not start the conversion. Please try again.';
const DEFAULT_DOWNLOAD_ERROR = 'Could not save the GIF to Downloads.';

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message.trim().length > 0) return error.message;
  if (typeof error === 'string' && error.trim().length > 0) return error;
  return fallback;
}

function isOffscreenStatus(value: unknown): value is OffscreenStatus {
  if (!isRecord(value)) return false;
  if (value.state === 'idle') return true;
  if (typeof value.jobId !== 'string') return false;
  if (value.state === 'running') {
    return value.phase === 'fetching' || value.phase === 'converting' || value.phase === 'optimizing';
  }
  if (value.state === 'result-ready') {
    return (
      isRecord(value.result) &&
      typeof value.result.blobUrl === 'string' &&
      typeof value.result.bytes === 'number'
    );
  }
  return false;
}

function isOffscreenRunResponse(value: unknown): value is OffscreenRunResponse {
  if (!isRecord(value)) return false;
  if (value.ok === true) return true;
  return value.ok === false && typeof value.error === 'string';
}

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
    const response: unknown = await browser.runtime.sendMessage({ type: 'XGIF_OFFSCREEN_STATUS' });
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

function isMissingOffscreenError(error: unknown): boolean {
  const text = errorMessage(error, '').toLowerCase();
  return (
    text.includes('no current offscreen document') ||
    text.includes('no offscreen document') ||
    text.includes('offscreen document does not exist') ||
    text.includes('offscreen document not found')
  );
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

async function getOffscreenStatus(): Promise<OffscreenStatus | null> {
  let exists = false;
  try {
    exists = await hasOffscreenDocument();
  } catch {
    return null;
  }
  if (!exists) return null;

  for (let attempt = 0; attempt < OFFSCREEN_STATUS_ATTEMPTS; attempt += 1) {
    const status = await queryOffscreenStatus();
    if (status !== null) return status;
    if (attempt + 1 < OFFSCREEN_STATUS_ATTEMPTS) {
      await delay(OFFSCREEN_READY_POLL_MS);
      try {
        if (!(await hasOffscreenDocument())) return null;
      } catch {
        return null;
      }
    }
  }
  // A document exists but never answered: treat it as unusable rather than
  // reporting a synthetic idle status.
  return null;
}

async function runOffscreen(job: JobRecord): Promise<OffscreenRunResponse> {
  try {
    const response: unknown = await browser.runtime.sendMessage({
      type: 'XGIF_OFFSCREEN_RUN',
      jobId: job.id,
      media: job.media,
      preset: job.preset,
    });
    if (isOffscreenRunResponse(response)) return response;
    return { ok: false, error: DEFAULT_START_ERROR };
  } catch (error) {
    console.error('XGif: failed to send the job to the offscreen document', error);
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
    throw new Error(DEFAULT_DOWNLOAD_ERROR);
  }
  return downloadId;
}

function basename(filePath: string): string {
  const normalized = filePath.replace(/\\/g, '/');
  const separator = normalized.lastIndexOf('/');
  return separator === -1 ? normalized : normalized.slice(separator + 1);
}

async function waitForDownload(downloadId: number): Promise<{ savedName?: string }> {
  const deadline = Date.now() + DOWNLOAD_TIMEOUT_MS;
  for (;;) {
    const items = await browser.downloads.search({ id: downloadId });
    const item = items.find((candidate) => candidate.id === downloadId) ?? items[0];
    if (item?.state === 'complete') {
      const savedName = basename(item.filename ?? '');
      return savedName.length > 0 ? { savedName } : {};
    }
    if (item?.state === 'interrupted') {
      const reason = typeof item.error === 'string' && item.error.length > 0 ? item.error : '';
      throw new Error(
        reason ? `The download was interrupted (${reason}).` : 'The download was interrupted.',
      );
    }
    // A missing item or an in-progress item is still being saved; keep polling
    // until the item completes, fails, or the timeout expires.
    if (Date.now() >= deadline) {
      throw new Error('Timed out waiting for the GIF to finish saving.');
    }
    await delay(DOWNLOAD_POLL_MS);
  }
}

async function showDownload(downloadId: number): Promise<void> {
  await browser.downloads.show(downloadId);
}

let badgeSequence = 0;
let badgeClearTimer: ReturnType<typeof setTimeout> | undefined;

async function setBadge(state: BadgeState): Promise<void> {
  const badgeToken = ++badgeSequence;
  if (badgeClearTimer !== undefined) {
    clearTimeout(badgeClearTimer);
    badgeClearTimer = undefined;
  }
  try {
    if (state === 'idle') {
      await browser.action.setBadgeText({ text: '' });
      return;
    }
    try {
      await browser.action.setBadgeBackgroundColor({ color: BADGE_COLOR[state] });
    } catch {
      // Color is cosmetic; the text still conveys the state.
    }
    await browser.action.setBadgeText({ text: BADGE_TEXT[state] });
    if (state === 'done') {
      badgeClearTimer = setTimeout(() => {
        badgeClearTimer = undefined;
        // Only clear the checkmark if no newer badge state replaced it.
        if (badgeToken !== badgeSequence) return;
        try {
          void Promise.resolve(browser.action.setBadgeText({ text: '' })).catch(() => {});
        } catch {
          // Badge updates are best effort.
        }
      }, BADGE_DONE_CLEAR_MS);
    }
  } catch {
    // Badge updates are cosmetic and must never break a job.
  }
}

export default defineBackground(() => {
  const deps: CoordinatorDeps = {
    loadState,
    saveState,
    now: () => Date.now(),
    newId: () => crypto.randomUUID(),
    ensureOffscreen,
    closeOffscreen,
    getOffscreenStatus,
    runOffscreen,
    startDownload,
    waitForDownload,
    showDownload,
    setBadge,
  };

  const coordinator = new JobCoordinator(deps);

  // Startup reconciliation runs before any incoming message is handled so it
  // cannot race a fresh start job (for example clearing its busy badge).
  const initialized = coordinator.init().catch((error: unknown) => {
    console.error('XGif: startup reconciliation failed', error);
  });

  async function handleMessage(message: Record<string, unknown> & { type: string }): Promise<unknown> {
    switch (message.type) {
      case 'XGIF_START_JOB': {
        const request = message as unknown as Extract<PopupToBackground, { type: 'XGIF_START_JOB' }>;
        return await coordinator.startJob({
          statusId: request.statusId,
          preset: request.preset,
          media: request.media,
        });
      }
      case 'XGIF_SET_PRESET': {
        const request = message as unknown as Extract<PopupToBackground, { type: 'XGIF_SET_PRESET' }>;
        return await coordinator.setPreset(request.preset);
      }
      case 'XGIF_CANCEL_JOB': {
        const request = message as unknown as Extract<PopupToBackground, { type: 'XGIF_CANCEL_JOB' }>;
        return await coordinator.cancelJob(request.jobId);
      }
      case 'XGIF_DISMISS_JOB': {
        const request = message as unknown as Extract<PopupToBackground, { type: 'XGIF_DISMISS_JOB' }>;
        return await coordinator.dismissJob(request.jobId);
      }
      case 'XGIF_SHOW_IN_FOLDER': {
        const request = message as unknown as Extract<PopupToBackground, { type: 'XGIF_SHOW_IN_FOLDER' }>;
        return await coordinator.showInFolder(request.jobId);
      }
      case 'XGIF_RECONCILE': {
        await coordinator.reconcile();
        return { ok: true };
      }
      case 'XGIF_JOB_PROGRESS': {
        const request = message as unknown as Extract<OffscreenToBackground, { type: 'XGIF_JOB_PROGRESS' }>;
        await coordinator.handleProgress(request.jobId, request.phase);
        return { ok: true };
      }
      case 'XGIF_JOB_RESULT': {
        const request = message as unknown as Extract<OffscreenToBackground, { type: 'XGIF_JOB_RESULT' }>;
        await coordinator.handleResult(request.jobId, request.result);
        return { ok: true };
      }
      case 'XGIF_JOB_ERROR': {
        const request = message as unknown as Extract<OffscreenToBackground, { type: 'XGIF_JOB_ERROR' }>;
        await coordinator.handleError(request.jobId, request.error);
        return { ok: true };
      }
      default:
        return undefined;
    }
  }

  browser.runtime.onMessage.addListener((message: unknown, _sender, sendResponse) => {
    if (
      !isRecord(message) ||
      typeof message.type !== 'string' ||
      !HANDLED_MESSAGE_TYPES.has(message.type)
    ) {
      // Ignore offscreen protocol requests/status messages and any traffic
      // that is not addressed to the coordinator.
      return undefined;
    }
    const request = message as Record<string, unknown> & { type: string };

    void initialized
      .then(() => handleMessage(request))
      .then(
        (response) => {
          try {
            sendResponse(response);
          } catch {
            // The sender closed its message channel before we replied.
          }
        },
        (error: unknown) => {
          try {
            sendResponse({
              ok: false,
              error: errorMessage(error, DEFAULT_BACKGROUND_ERROR),
            });
          } catch {
            // The sender closed its message channel before we replied.
          }
        },
      );
    return true;
  });
});
