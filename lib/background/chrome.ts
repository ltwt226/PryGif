import type { OffscreenProbe, OffscreenRunResponse, OffscreenStatus } from '../messages';
import type { BadgeState } from '../jobs/coordinator';

export const OFFSCREEN_PATH = 'offscreen.html';
export const OFFSCREEN_READY_POLL_MS = 50;
export const OFFSCREEN_READY_TIMEOUT_MS = 2_000;
export const OFFSCREEN_STATUS_POLL_MS = 50;
export const OFFSCREEN_STATUS_TIMEOUT_MS = 1_500;
export const DOWNLOAD_POLL_MS = 250;
export const DOWNLOAD_TIMEOUT_MS = 120_000;
export const BADGE_DONE_CLEAR_MS = 15_000;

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

export function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message.trim().length > 0) return error.message;
  if (typeof error === 'string' && error.trim().length > 0) return error;
  return fallback;
}

export function isOffscreenStatus(value: unknown): value is OffscreenStatus {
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
  if (value.state === 'error') {
    return (
      isRecord(value.error) &&
      typeof value.error.code === 'string' &&
      typeof value.error.message === 'string'
    );
  }
  return false;
}

export function isOffscreenRunResponse(value: unknown): value is OffscreenRunResponse {
  if (!isRecord(value)) return false;
  if (value.ok === true) return true;
  return value.ok === false && typeof value.error === 'string';
}

export function isMissingOffscreenError(error: unknown): boolean {
  const text = errorMessage(error, '').toLowerCase();
  return (
    text.includes('no current offscreen document') ||
    text.includes('no offscreen document') ||
    text.includes('offscreen document does not exist') ||
    text.includes('offscreen document not found')
  );
}

export function basename(filePath: string): string {
  const normalized = filePath.replace(/\\/g, '/');
  const separator = normalized.lastIndexOf('/');
  return separator === -1 ? normalized : normalized.slice(separator + 1);
}

export interface OffscreenProbeOptions {
  hasDocument(): Promise<boolean>;
  queryStatus(): Promise<OffscreenStatus | null>;
  timeoutMs?: number;
  pollMs?: number;
  now?(): number;
  wait?(ms: number): Promise<void>;
}

/**
 * Queries the offscreen document status, retrying while the document exists so
 * a booting/slow document is not mistaken for an absent one. Returns null when
 * no document exists and `{state:'unresponsive'}` when a document exists but
 * never answers; it never fabricates an idle status.
 */
export async function getOffscreenProbe(options: OffscreenProbeOptions): Promise<OffscreenProbe | null> {
  const timeoutMs = options.timeoutMs ?? OFFSCREEN_STATUS_TIMEOUT_MS;
  const pollMs = options.pollMs ?? OFFSCREEN_STATUS_POLL_MS;
  const now = options.now ?? Date.now;
  const wait = options.wait ?? delay;

  const deadline = now() + timeoutMs;
  for (;;) {
    let exists: boolean | null;
    try {
      exists = await options.hasDocument();
    } catch {
      // A transient context-query failure is not proof that no document exists;
      // retry within the probe deadline instead of returning null (no document).
      exists = null;
    }
    if (exists === false) return null;

    if (exists === true) {
      let status: OffscreenStatus | null = null;
      try {
        status = await options.queryStatus();
      } catch {
        status = null;
      }
      if (status !== null) return status;
    }

    if (now() >= deadline) break;
    await wait(pollMs);
  }
  return { state: 'unresponsive' };
}

export interface DownloadSearchItem {
  id?: number;
  state?: string;
  filename?: string;
  error?: string;
}

export interface WaitForDownloadOptions {
  search(query: { id: number }): Promise<DownloadSearchItem[]>;
  downloadId: number;
  timeoutMs?: number;
  pollMs?: number;
  now?(): number;
  wait?(ms: number): Promise<void>;
}

export async function waitForDownloadWith(options: WaitForDownloadOptions): Promise<{ savedName?: string }> {
  const timeoutMs = options.timeoutMs ?? DOWNLOAD_TIMEOUT_MS;
  const pollMs = options.pollMs ?? DOWNLOAD_POLL_MS;
  const now = options.now ?? Date.now;
  const wait = options.wait ?? delay;
  const deadline = now() + timeoutMs;
  for (;;) {
    const items = await options.search({ id: options.downloadId });
    const item = items.find((candidate) => candidate.id === options.downloadId) ?? items[0];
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
    if (now() >= deadline) {
      throw new Error('Timed out waiting for the GIF to finish saving.');
    }
    await wait(pollMs);
  }
}

export interface BadgeApi {
  setBadgeText(details: { text: string }): Promise<void> | void;
  setBadgeBackgroundColor?(details: { color: string }): Promise<void> | void;
}

export interface BadgeControllerOptions {
  doneClearMs?: number;
  schedule?(callback: () => void, ms: number): ReturnType<typeof setTimeout>;
  cancelSchedule?(handle: ReturnType<typeof setTimeout>): void;
}

export interface BadgeController {
  setBadge(state: BadgeState): Promise<void>;
}

export function createBadgeController(
  api: BadgeApi,
  options: BadgeControllerOptions = {},
): BadgeController {
  const doneClearMs = options.doneClearMs ?? BADGE_DONE_CLEAR_MS;
  const schedule = options.schedule ?? ((callback, ms) => setTimeout(callback, ms));
  const cancelSchedule = options.cancelSchedule ?? ((handle) => clearTimeout(handle));
  let sequence = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  async function setBadge(state: BadgeState): Promise<void> {
    const token = ++sequence;
    if (timer !== undefined) {
      cancelSchedule(timer);
      timer = undefined;
    }
    try {
      if (state === 'idle') {
        await api.setBadgeText({ text: '' });
        return;
      }
      try {
        await api.setBadgeBackgroundColor?.({ color: BADGE_COLOR[state] });
      } catch {
        // Color is cosmetic; the text still conveys the state.
      }
      await api.setBadgeText({ text: BADGE_TEXT[state] });
      if (state === 'done') {
        timer = schedule(() => {
          timer = undefined;
          // Only clear the checkmark if no newer badge state replaced it.
          if (token !== sequence) return;
          try {
            void Promise.resolve(api.setBadgeText({ text: '' })).catch(() => {});
          } catch {
            // Badge updates are best effort.
          }
        }, doneClearMs);
      }
    } catch {
      // Badge updates are cosmetic and must never break a job.
    }
  }

  return { setBadge };
}
