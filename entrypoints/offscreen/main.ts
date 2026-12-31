import { browser } from 'wxt/browser';
import type {
  BackgroundToOffscreen,
  OffscreenPhase,
  OffscreenRunResponse,
  OffscreenStatus,
  OffscreenToBackground,
  PipelineResult,
} from '../../lib/messages';
import { isPresetId } from '../../lib/presets';
import type { MediaItem, PresetId } from '../../lib/types';
import { runConversionJob, toJobError } from './run-job';

type RunMessage = Extract<BackgroundToOffscreen, { type: 'XGIF_OFFSCREEN_RUN' }>;

type ActiveState =
  | { state: 'running'; jobId: string; phase: OffscreenPhase }
  | { state: 'result-ready'; jobId: string; result: PipelineResult };

let active: ActiveState | null = null;

function currentStatus(): OffscreenStatus {
  if (active === null) return { state: 'idle' };
  if (active.state === 'running') {
    return { state: 'running', jobId: active.jobId, phase: active.phase };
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
  notify({ type: 'XGIF_JOB_PROGRESS', jobId, phase });
}

function setPhase(jobId: string, phase: OffscreenPhase): void {
  if (active?.state !== 'running' || active.jobId !== jobId) return;
  active = { state: 'running', jobId, phase };
  notifyProgress(jobId, phase);
}

async function runJob(jobId: string, media: MediaItem, preset: PresetId): Promise<void> {
  try {
    notifyProgress(jobId, 'fetching');
    const result = await runConversionJob(media, preset, (phase) => setPhase(jobId, phase));
    active = { state: 'result-ready', jobId, result };
    notify({ type: 'XGIF_JOB_RESULT', jobId, result });
  } catch (error) {
    // Return to idle before reporting the error so a status query right after
    // the error message never sees a stale running job.
    active = null;
    notify({ type: 'XGIF_JOB_ERROR', jobId, error: toJobError(error) });
  }
}

function isMediaItemLike(value: unknown): value is MediaItem {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  return Array.isArray((value as { variants?: unknown }).variants);
}

browser.runtime.onMessage.addListener((message: unknown, _sender, sendResponse) => {
  if (message === null || typeof message !== 'object') return;
  const type = (message as { type?: unknown }).type;

  if (type === 'XGIF_OFFSCREEN_STATUS') {
    sendResponse(currentStatus());
    return;
  }
  if (type !== 'XGIF_OFFSCREEN_RUN') return;

  if (active !== null) {
    sendResponse({ ok: false, error: 'Offscreen is busy' } satisfies OffscreenRunResponse);
    return;
  }

  const request = message as Partial<RunMessage>;
  if (
    typeof request.jobId !== 'string' ||
    request.jobId.length === 0 ||
    !isPresetId(request.preset) ||
    !isMediaItemLike(request.media)
  ) {
    sendResponse({ ok: false, error: 'Invalid run request.' } satisfies OffscreenRunResponse);
    return;
  }

  const { jobId, media, preset } = request as RunMessage;
  active = { state: 'running', jobId, phase: 'fetching' };
  sendResponse({ ok: true } satisfies OffscreenRunResponse);
  void runJob(jobId, media, preset);
});
