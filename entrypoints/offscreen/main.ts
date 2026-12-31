import { browser } from 'wxt/browser';
import {
  OFFSCREEN_BUSY_ERROR,
  type BackgroundToOffscreen,
  type OffscreenPhase,
  type OffscreenRunResponse,
  type OffscreenStatus,
  type OffscreenToBackground,
  type PipelineResult,
} from '../../lib/messages';
import { isConversionSnapshot } from '../../lib/settings';
import type { ConversionSnapshot, JobError, MediaItem } from '../../lib/types';
import { runConversionJob, toJobError } from './run-job';

type RunMessage = Extract<BackgroundToOffscreen, { type: 'PRYGIF_OFFSCREEN_RUN' }>;

type ActiveState =
  | { state: 'running'; jobId: string; phase: OffscreenPhase }
  | { state: 'result-ready'; jobId: string; result: PipelineResult }
  | { state: 'error'; jobId: string; error: JobError };

let active: ActiveState | null = null;

function currentStatus(): OffscreenStatus {
  if (active === null) return { state: 'idle' };
  if (active.state === 'running') {
    return { state: 'running', jobId: active.jobId, phase: active.phase };
  }
  if (active.state === 'error') {
    return { state: 'error', jobId: active.jobId, error: active.error };
  }
  return { state: 'result-ready', jobId: active.jobId, result: active.result };
}

function notify(message: OffscreenToBackground): void {
  // Fire-and-forget: a missing or closing receiver must never break the job.
  try {
    const pending = browser.runtime.sendMessage(message) as unknown;
    if (pending && typeof (pending as Promise<unknown>).then === 'function') {
      void (pending as Promise<unknown>).then(undefined, () => {});
    }
  } catch {
    // No receiver is listening; notifications are best-effort.
  }
}

function notifyProgress(jobId: string, phase: OffscreenPhase): void {
  notify({ type: 'PRYGIF_JOB_PROGRESS', jobId, phase });
}

function setPhase(jobId: string, phase: OffscreenPhase): void {
  if (active?.state !== 'running' || active.jobId !== jobId) return;
  active = { state: 'running', jobId, phase };
  notifyProgress(jobId, phase);
}

async function runJob(jobId: string, media: MediaItem, conversion: ConversionSnapshot): Promise<void> {
  try {
    notifyProgress(jobId, 'fetching');
    const result = await runConversionJob(media, conversion, (phase) => setPhase(jobId, phase));
    active = { state: 'result-ready', jobId, result };
    notify({ type: 'PRYGIF_JOB_RESULT', jobId, result });
  } catch (error) {
    // Retain the failure status until the background consumes it and closes
    // this document, so a restarted worker reconciling before the error
    // message is delivered applies the real reason instead of "interrupted".
    const jobError = toJobError(error);
    active = { state: 'error', jobId, error: jobError };
    notify({ type: 'PRYGIF_JOB_ERROR', jobId, error: jobError });
  }
}

function isMediaItemLike(value: unknown): value is MediaItem {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  return Array.isArray((value as { variants?: unknown }).variants);
}

browser.runtime.onMessage.addListener((message: unknown, _sender, sendResponse) => {
  if (message === null || typeof message !== 'object') return;
  const type = (message as { type?: unknown }).type;

  if (type === 'PRYGIF_OFFSCREEN_STATUS') {
    sendResponse(currentStatus());
    return;
  }
  if (type !== 'PRYGIF_OFFSCREEN_RUN') return;

  if (active !== null) {
    sendResponse({ ok: false, error: OFFSCREEN_BUSY_ERROR } satisfies OffscreenRunResponse);
    return;
  }

  const request = message as Partial<RunMessage>;
  if (
    typeof request.jobId !== 'string' ||
    request.jobId.length === 0 ||
    !isConversionSnapshot(request.conversion) ||
    !isMediaItemLike(request.media)
  ) {
    sendResponse({ ok: false, error: 'Invalid run request.' } satisfies OffscreenRunResponse);
    return;
  }

  const { jobId, media, conversion } = request as RunMessage;
  active = { state: 'running', jobId, phase: 'fetching' };
  sendResponse({ ok: true } satisfies OffscreenRunResponse);
  void runJob(jobId, media, conversion);
});
