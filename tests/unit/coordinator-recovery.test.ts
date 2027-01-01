import { describe, expect, it, vi } from 'vitest';
import { JobCoordinator, type BadgeState, type CoordinatorDeps } from '../../lib/jobs/coordinator';
import {
  OFFSCREEN_BUSY_ERROR,
  type OffscreenProbe,
  type OffscreenRunResponse,
  type PipelineResult,
} from '../../lib/messages';
import { createDefaultState } from '../../lib/jobs/state';
import { DEFAULT_SETTINGS } from '../../lib/settings';
import type { ConversionSettings, JobRecord, JobState, MediaItem, PersistedState } from '../../lib/types';

const FIXED_NOW = new Date(2026, 11, 31, 14, 5, 32).getTime();
const FIXED_FILENAME = 'prygif-2026-12-31_14-05-32.gif';

const MEDIA: MediaItem = {
  id: 'media-1',
  kind: 'video',
  durationMs: 4500,
  width: 704,
  height: 1248,
  thumbnailUrl: 'https://pbs.twimg.com/ext_tw_video_thumb/1/pu/img/thumb.jpg',
  variants: [
    {
      url: 'https://video.twimg.com/ext_tw_video/1/pu/vid/avc1/704x1248/high.mp4',
      bitrate: 2_176_000,
      width: 704,
      height: 1248,
      contentType: 'video/mp4',
    },
  ],
};

const RESULT: PipelineResult = {
  blobUrl: 'blob:chrome-extension://prygif/result-1',
  bytes: 574_667,
  rawGifBytes: 900_000,
  outputWidth: 480,
  outputHeight: 851,
  durationSec: 4.5,
};

const RESULT_METADATA = {
  bytes: 574_667,
  outputWidth: 480,
  outputHeight: 851,
  rawGifBytes: 900_000,
  durationSec: 4.5,
};

const CANCELLABLE_STATES: JobState[] = ['queued', 'fetching', 'converting', 'optimizing'];
const TERMINAL_STATES: JobState[] = ['done', 'error', 'cancelled'];

function jobAt(state: JobState, overrides: Partial<JobRecord> = {}): JobRecord {
  return {
    id: `job-${state}`,
    schemaVersion: 1,
    statusId: '1234567890',
    preset: 'match-source',
    media: MEDIA,
    state,
    createdAt: 1_000,
    updatedAt: 1_000,
    filename: FIXED_FILENAME,
    ...overrides,
  };
}

function stateWith(jobs: JobRecord[]): PersistedState {
  return { ...createDefaultState(), jobs };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

async function until(predicate: () => boolean): Promise<void> {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    if (predicate()) return;
    await Promise.resolve();
  }
  throw new Error('Condition was not met');
}

function createHarness(initial: PersistedState = createDefaultState()) {
  let stored: PersistedState = structuredClone(initial);
  const saved: PersistedState[] = [];
  let settings: ConversionSettings = structuredClone(DEFAULT_SETTINGS);
  let clock = FIXED_NOW;
  let idCounter = 0;

  const mocks = {
    loadState: vi.fn(async () => structuredClone(stored)),
    saveState: vi.fn(async (state: PersistedState) => {
      saved.push(state);
      stored = state;
    }),
    loadSettings: vi.fn(async () => structuredClone(settings)),
    saveSettings: vi.fn(async (next: ConversionSettings) => {
      settings = structuredClone(next);
    }),
    now: vi.fn(() => clock),
    newId: vi.fn(() => `job-${(idCounter += 1)}`),
    ensureOffscreen: vi.fn(async () => {}),
    closeOffscreen: vi.fn(async () => {}),
    getOffscreenStatus: vi.fn(async (): Promise<OffscreenProbe | null> => null),
    runOffscreen: vi.fn(async (_job: JobRecord): Promise<OffscreenRunResponse> => ({ ok: true })),
    startDownload: vi.fn(async (_blobUrl: string, _filename: string): Promise<number> => 77),
    waitForDownload: vi.fn(
      async (_downloadId: number): Promise<{ savedName?: string }> => ({ savedName: 'prygif-x.gif' }),
    ),
    showDownload: vi.fn(async (_downloadId: number) => {}),
    setBadge: vi.fn(async (_state: BadgeState) => {}),
  };

  const coordinator = new JobCoordinator(mocks satisfies CoordinatorDeps);

  return {
    coordinator,
    mocks,
    saved,
    lastSaved: () => saved.at(-1)!,
    get stored() {
      return stored;
    },
    setStored(next: PersistedState) {
      stored = structuredClone(next);
    },
    setNow(value: number) {
      clock = value;
    },
    advanceNow(ms: number) {
      clock += ms;
    },
    badgeCalls: () => mocks.setBadge.mock.calls.map(([state]) => state),
    lastBadge: () => mocks.setBadge.mock.calls.at(-1)?.[0],
  };
}

describe('reconcile: live and result-ready offscreen jobs', () => {
  it('reattaches to a live running offscreen job without failing or closing it', async () => {
    const job = jobAt('optimizing', { id: 'job-1', startedAt: 1_500, updatedAt: 2_000 });
    const h = createHarness(stateWith([job]));
    h.mocks.getOffscreenStatus.mockResolvedValueOnce({
      state: 'running',
      jobId: 'job-1',
      phase: 'optimizing',
    });

    await h.coordinator.reconcile();

    expect(h.stored.jobs).toEqual([job]);
    expect(h.saved).toHaveLength(0);
    expect(h.badgeCalls()).toEqual(['busy']);
    expect(h.mocks.closeOffscreen).not.toHaveBeenCalled();
    expect(h.mocks.ensureOffscreen).not.toHaveBeenCalled();
    expect(h.mocks.runOffscreen).not.toHaveBeenCalled();
    expect(h.mocks.startDownload).not.toHaveBeenCalled();
    expect(h.mocks.waitForDownload).not.toHaveBeenCalled();
  });

  it('keeps a fetching job alive when the offscreen document is running it', async () => {
    const job = jobAt('fetching', { id: 'job-1' });
    const h = createHarness(stateWith([job]));
    h.mocks.getOffscreenStatus.mockResolvedValueOnce({
      state: 'running',
      jobId: 'job-1',
      phase: 'fetching',
    });

    await h.coordinator.reconcile();

    expect(h.stored.jobs).toEqual([job]);
    expect(h.saved).toHaveLength(0);
    expect(h.badgeCalls()).toEqual(['busy']);
    expect(h.mocks.closeOffscreen).not.toHaveBeenCalled();
  });

  it('enters the idempotent save flow for a result-ready matching job', async () => {
    const job = jobAt('optimizing', { id: 'job-1', startedAt: 1_500 });
    const h = createHarness(stateWith([job]));
    let atDownload: JobRecord | undefined;
    h.mocks.getOffscreenStatus.mockResolvedValueOnce({
      state: 'result-ready',
      jobId: 'job-1',
      result: RESULT,
    });
    h.mocks.startDownload.mockImplementationOnce(async () => {
      atDownload = h.stored.jobs[0];
      return 77;
    });

    await h.coordinator.reconcile();

    expect(atDownload).toMatchObject({
      id: 'job-1',
      state: 'saving',
      result: RESULT_METADATA,
    });
    expect(atDownload).not.toHaveProperty('downloadId');
    expect(h.mocks.startDownload).toHaveBeenCalledTimes(1);
    expect(h.mocks.startDownload).toHaveBeenCalledWith(RESULT.blobUrl, FIXED_FILENAME);
    expect(h.mocks.waitForDownload).toHaveBeenCalledTimes(1);
    expect(h.mocks.waitForDownload).toHaveBeenCalledWith(77);
    expect(h.mocks.ensureOffscreen).not.toHaveBeenCalled();
    expect(h.mocks.runOffscreen).not.toHaveBeenCalled();
    expect(h.mocks.closeOffscreen).toHaveBeenCalledTimes(1);
    expect(h.stored.jobs[0]).toMatchObject({
      id: 'job-1',
      state: 'done',
      downloadId: 77,
      savedName: 'prygif-x.gif',
      result: RESULT_METADATA,
      startedAt: 1_500,
      finishedAt: FIXED_NOW,
      updatedAt: FIXED_NOW,
    });
    expect(h.stored.jobs[0]).not.toHaveProperty('error');
    expect(h.lastBadge()).toBe('done');
  });

  it('does not download again for a result-ready job that already has a downloadId', async () => {
    const saving = jobAt('saving', {
      id: 'job-1',
      downloadId: 55,
      result: RESULT_METADATA,
    });
    const h = createHarness(stateWith([saving]));
    h.mocks.getOffscreenStatus.mockResolvedValueOnce({
      state: 'result-ready',
      jobId: 'job-1',
      result: RESULT,
    });

    await h.coordinator.reconcile();

    expect(h.mocks.startDownload).not.toHaveBeenCalled();
    expect(h.mocks.waitForDownload).toHaveBeenCalledTimes(1);
    expect(h.mocks.waitForDownload).toHaveBeenCalledWith(55);
    expect(h.mocks.closeOffscreen).toHaveBeenCalledTimes(1);
    expect(h.stored.jobs[0]).toMatchObject({
      id: 'job-1',
      state: 'done',
      downloadId: 55,
      savedName: 'prygif-x.gif',
      finishedAt: FIXED_NOW,
    });
    expect(h.lastBadge()).toBe('done');
  });

  it('never downloads for a result-ready job that is already saving without a downloadId', async () => {
    const saving = jobAt('saving', { id: 'job-1', result: RESULT_METADATA });
    const h = createHarness(stateWith([saving]));
    h.mocks.getOffscreenStatus.mockResolvedValueOnce({
      state: 'result-ready',
      jobId: 'job-1',
      result: RESULT,
    });

    await h.coordinator.reconcile();

    expect(h.mocks.startDownload).not.toHaveBeenCalled();
    expect(h.mocks.waitForDownload).not.toHaveBeenCalled();
    expect(h.mocks.closeOffscreen).toHaveBeenCalledTimes(1);
    expect(h.stored.jobs[0]).toMatchObject({
      id: 'job-1',
      state: 'error',
      error: { code: 'save-interrupted', message: 'Save was interrupted; try again' },
      finishedAt: FIXED_NOW,
    });
    expect(h.stored.jobs[0]).not.toHaveProperty('downloadId');
    expect(h.lastBadge()).toBe('error');
  });

  it('ignores a result-ready status for a terminal job and closes the stale offscreen document', async () => {
    const cancelled = jobAt('cancelled', { id: 'job-1', finishedAt: 1_100 });
    const h = createHarness(stateWith([cancelled]));
    h.mocks.getOffscreenStatus.mockResolvedValueOnce({
      state: 'result-ready',
      jobId: 'job-1',
      result: RESULT,
    });

    await h.coordinator.reconcile();

    expect(h.mocks.startDownload).not.toHaveBeenCalled();
    expect(h.mocks.waitForDownload).not.toHaveBeenCalled();
    expect(h.mocks.closeOffscreen).toHaveBeenCalledTimes(1);
    expect(h.stored.jobs).toEqual([cancelled]);
    expect(h.badgeCalls()).toEqual(['idle']);
  });

  it('records save-failed and closes the offscreen document when the reconcile save fails', async () => {
    const job = jobAt('optimizing', { id: 'job-1' });
    const h = createHarness(stateWith([job]));
    h.mocks.getOffscreenStatus.mockResolvedValueOnce({
      state: 'result-ready',
      jobId: 'job-1',
      result: RESULT,
    });
    h.mocks.startDownload.mockRejectedValueOnce(new Error('disk full'));

    await h.coordinator.reconcile();

    expect(h.mocks.startDownload).toHaveBeenCalledTimes(1);
    expect(h.mocks.waitForDownload).not.toHaveBeenCalled();
    expect(h.mocks.closeOffscreen).toHaveBeenCalledTimes(1);
    expect(h.stored.jobs[0]).toMatchObject({
      id: 'job-1',
      state: 'error',
      error: { code: 'save-failed', message: 'disk full' },
      result: RESULT_METADATA,
      finishedAt: FIXED_NOW,
    });
    expect(h.stored.jobs[0]).not.toHaveProperty('downloadId');
    expect(h.badgeCalls()).toEqual(['error']);
  });

  it('records save-failed when waiting for the download fails during reconcile', async () => {
    const job = jobAt('optimizing', { id: 'job-1' });
    const h = createHarness(stateWith([job]));
    h.mocks.getOffscreenStatus.mockResolvedValueOnce({
      state: 'result-ready',
      jobId: 'job-1',
      result: RESULT,
    });
    h.mocks.waitForDownload.mockRejectedValueOnce(new Error('download interrupted'));

    await h.coordinator.reconcile();

    expect(h.mocks.startDownload).toHaveBeenCalledTimes(1);
    expect(h.mocks.waitForDownload).toHaveBeenCalledWith(77);
    expect(h.mocks.closeOffscreen).toHaveBeenCalledTimes(1);
    expect(h.stored.jobs[0]).toMatchObject({
      id: 'job-1',
      state: 'error',
      error: { code: 'save-failed', message: 'download interrupted' },
      downloadId: 77,
    });
    expect(h.badgeCalls()).toEqual(['error']);
  });
});

describe('reconcile: saving recovery', () => {
  it('resumes waiting on a persisted downloadId without calling startDownload', async () => {
    const saving = jobAt('saving', {
      id: 'job-1',
      downloadId: 55,
      result: RESULT_METADATA,
      startedAt: 1_500,
    });
    const h = createHarness(stateWith([saving]));

    await h.coordinator.reconcile();

    expect(h.mocks.startDownload).not.toHaveBeenCalled();
    expect(h.mocks.waitForDownload).toHaveBeenCalledTimes(1);
    expect(h.mocks.waitForDownload).toHaveBeenCalledWith(55);
    expect(h.mocks.closeOffscreen).toHaveBeenCalledTimes(1);
    expect(h.stored.jobs[0]).toMatchObject({
      id: 'job-1',
      state: 'done',
      downloadId: 55,
      savedName: 'prygif-x.gif',
      result: RESULT_METADATA,
      startedAt: 1_500,
      finishedAt: FIXED_NOW,
      updatedAt: FIXED_NOW,
    });
    expect(h.lastBadge()).toBe('done');
  });

  it('marks save-failed when resuming a persisted downloadId fails', async () => {
    const saving = jobAt('saving', { id: 'job-1', downloadId: 55, result: RESULT_METADATA });
    const h = createHarness(stateWith([saving]));
    h.mocks.waitForDownload.mockRejectedValueOnce(new Error('browser lost the download'));

    await h.coordinator.reconcile();

    expect(h.mocks.startDownload).not.toHaveBeenCalled();
    expect(h.mocks.waitForDownload).toHaveBeenCalledWith(55);
    expect(h.stored.jobs[0]).toMatchObject({
      id: 'job-1',
      state: 'error',
      downloadId: 55,
      error: { code: 'save-failed', message: 'browser lost the download' },
      finishedAt: FIXED_NOW,
    });
    expect(h.lastBadge()).toBe('error');
  });

  it('marks saving without downloadId as save-interrupted without touching Downloads', async () => {
    const saving = jobAt('saving', { id: 'job-1', result: RESULT_METADATA, startedAt: 1_500 });
    const h = createHarness(stateWith([saving]));

    await h.coordinator.reconcile();

    expect(h.mocks.startDownload).not.toHaveBeenCalled();
    expect(h.mocks.waitForDownload).not.toHaveBeenCalled();
    expect(h.stored.jobs[0]).toMatchObject({
      id: 'job-1',
      state: 'error',
      error: { code: 'save-interrupted', message: 'Save was interrupted; try again' },
      startedAt: 1_500,
      finishedAt: FIXED_NOW,
      updatedAt: FIXED_NOW,
    });
    expect(h.stored.jobs[0]).not.toHaveProperty('downloadId');
    expect(h.badgeCalls()).toEqual(['error']);
  });
});

describe('reconcile: orphan recovery and cleanup', () => {
  it('marks a processing job interrupted when there is no offscreen document', async () => {
    for (const state of ['fetching', 'converting', 'optimizing'] as const) {
      const job = jobAt(state, { id: 'job-1', startedAt: 1_500, updatedAt: 2_000 });
      const h = createHarness(stateWith([job]));
      h.mocks.getOffscreenStatus.mockResolvedValueOnce(null);

      await h.coordinator.reconcile();

      expect(h.stored.jobs[0], state).toMatchObject({
        id: 'job-1',
        state: 'error',
        error: { code: 'interrupted', message: 'The GIF was interrupted. Please try again.' },
        startedAt: 1_500,
        finishedAt: FIXED_NOW,
        updatedAt: FIXED_NOW,
      });
      expect(h.badgeCalls(), state).toEqual(['error']);
      expect(h.mocks.closeOffscreen, state).not.toHaveBeenCalled();
      expect(h.mocks.startDownload, state).not.toHaveBeenCalled();
      expect(h.mocks.runOffscreen, state).not.toHaveBeenCalled();
    }
  });

  it('marks orphan jobs interrupted and closes a stale idle offscreen document', async () => {
    for (const state of ['fetching', 'converting', 'optimizing'] as const) {
      const job = jobAt(state, { id: 'job-1' });
      const h = createHarness(stateWith([job]));
      h.mocks.getOffscreenStatus.mockResolvedValueOnce({ state: 'idle' });

      await h.coordinator.reconcile();

      expect(h.stored.jobs[0], state).toMatchObject({
        id: 'job-1',
        state: 'error',
        error: { code: 'interrupted', message: 'The GIF was interrupted. Please try again.' },
      });
      expect(h.mocks.closeOffscreen, state).toHaveBeenCalledTimes(1);
      expect(h.badgeCalls(), state).toEqual(['error']);
      expect(h.mocks.runOffscreen, state).not.toHaveBeenCalled();
    }
  });

  it('marks an orphan interrupted when the offscreen document is running a different job', async () => {
    const job = jobAt('optimizing', { id: 'job-1' });
    const h = createHarness(stateWith([job]));
    h.mocks.getOffscreenStatus.mockResolvedValueOnce({
      state: 'running',
      jobId: 'other-job',
      phase: 'converting',
    });

    await h.coordinator.reconcile();

    expect(h.stored.jobs[0]).toMatchObject({
      id: 'job-1',
      state: 'error',
      error: { code: 'interrupted', message: 'The GIF was interrupted. Please try again.' },
      finishedAt: FIXED_NOW,
    });
    expect(h.mocks.closeOffscreen).toHaveBeenCalledTimes(1);
    expect(h.mocks.runOffscreen).not.toHaveBeenCalled();
    expect(h.badgeCalls()).toEqual(['error']);
  });

  it('marks an orphan interrupted when result-ready names a different job and closes the stale doc', async () => {
    const job = jobAt('converting', { id: 'job-1' });
    const h = createHarness(stateWith([job]));
    h.mocks.getOffscreenStatus.mockResolvedValueOnce({
      state: 'result-ready',
      jobId: 'other-job',
      result: RESULT,
    });

    await h.coordinator.reconcile();

    expect(h.mocks.startDownload).not.toHaveBeenCalled();
    expect(h.mocks.closeOffscreen).toHaveBeenCalledTimes(1);
    expect(h.stored.jobs[0]).toMatchObject({
      id: 'job-1',
      state: 'error',
      error: { code: 'interrupted', message: 'The GIF was interrupted. Please try again.' },
    });
    expect(h.badgeCalls()).toEqual(['error']);
  });

  it('leaves terminal jobs untouched and computes the badge from the newest job', async () => {
    const done = jobAt('done', { id: 'done-1', downloadId: 42, savedName: 'prygif-x.gif' });
    const error = jobAt('error', {
      id: 'error-1',
      error: { code: 'conversion-failed', message: 'boom' },
    });
    const cancelled = jobAt('cancelled', { id: 'cancelled-1' });
    const initial = stateWith([done, error, cancelled]);
    const h = createHarness(initial);

    await h.coordinator.reconcile();

    expect(h.stored).toEqual(initial);
    expect(h.saved).toHaveLength(0);
    expect(h.mocks.closeOffscreen).not.toHaveBeenCalled();
    expect(h.mocks.ensureOffscreen).not.toHaveBeenCalled();
    expect(h.mocks.runOffscreen).not.toHaveBeenCalled();
    expect(h.mocks.startDownload).not.toHaveBeenCalled();
    expect(h.mocks.waitForDownload).not.toHaveBeenCalled();
    expect(h.badgeCalls()).toEqual(['idle']);
  });

  it('shows the error badge after reconcile when the newest job is an error', async () => {
    const done = jobAt('done', { id: 'done-1' });
    const error = jobAt('error', {
      id: 'error-1',
      error: { code: 'conversion-failed', message: 'boom' },
    });
    const h = createHarness(stateWith([error, done]));

    await h.coordinator.reconcile();

    expect(h.saved).toHaveLength(0);
    expect(h.mocks.closeOffscreen).not.toHaveBeenCalled();
    expect(h.badgeCalls()).toEqual(['error']);
  });

  it('closes an idle stale offscreen document even when only terminal jobs exist', async () => {
    const done = jobAt('done', { id: 'done-1' });
    const h = createHarness(stateWith([done]));
    h.mocks.getOffscreenStatus.mockResolvedValueOnce({ state: 'idle' });

    await h.coordinator.reconcile();

    expect(h.mocks.closeOffscreen).toHaveBeenCalledTimes(1);
    expect(h.stored.jobs).toEqual([done]);
    expect(h.badgeCalls()).toEqual(['idle']);
  });

  it('keeps the job cancelled when the stale offscreen document reports its old result', async () => {
    const cancelled = jobAt('cancelled', { id: 'job-1', finishedAt: 1_100 });
    const h = createHarness(stateWith([cancelled]));
    h.mocks.getOffscreenStatus.mockResolvedValueOnce({
      state: 'result-ready',
      jobId: 'job-1',
      result: RESULT,
    });

    await h.coordinator.reconcile();

    expect(h.mocks.startDownload).not.toHaveBeenCalled();
    expect(h.mocks.closeOffscreen).toHaveBeenCalledTimes(1);
    expect(h.stored.jobs[0]).toEqual(cancelled);
    expect(h.badgeCalls()).toEqual(['idle']);
  });

  it('applies a retained offscreen error to its job instead of marking it interrupted', async () => {
    const job = jobAt('optimizing', { id: 'job-1', startedAt: 1_500 });
    const specific = { code: 'probe-failed', message: 'Could not read video metadata.' };
    const h = createHarness(stateWith([job]));
    h.mocks.getOffscreenStatus.mockResolvedValueOnce({
      state: 'error',
      jobId: 'job-1',
      error: specific,
    });

    await h.coordinator.init();

    expect(h.stored.jobs[0]).toMatchObject({
      id: 'job-1',
      state: 'error',
      error: specific,
      finishedAt: FIXED_NOW,
      updatedAt: FIXED_NOW,
    });
    expect(h.mocks.closeOffscreen).toHaveBeenCalledTimes(1);
    expect(h.badgeCalls()).toEqual(['error']);

    // A late/direct error notification must not rewrite the already-specific failure.
    await h.coordinator.handleError('job-1', {
      code: 'conversion-failed',
      message: 'Could not convert this video.',
    });
    expect(h.stored.jobs[0]).toMatchObject({ state: 'error', error: specific });
    expect(h.badgeCalls()).toEqual(['error']);

    // Once reconcile has closed the error-holding document the next grab can start.
    h.mocks.newId.mockReturnValueOnce('job-2');
    const started = await h.coordinator.startJob({
      statusId: '999',
      preset: 'compact',
      media: MEDIA,
    });
    expect(started.ok).toBe(true);
    if (!started.ok) throw new Error('Expected ok response');
    expect(started.job).toMatchObject({ id: 'job-2', state: 'fetching' });
    expect(h.mocks.runOffscreen).toHaveBeenCalledTimes(1);
    expect(h.stored.jobs.map(item => [item.id, item.state])).toEqual([
      ['job-2', 'fetching'],
      ['job-1', 'error'],
    ]);
    expect(h.lastBadge()).toBe('busy');
  });

  it('closes a retained error document for a terminal job without rewriting it', async () => {
    const cancelled = jobAt('cancelled', { id: 'job-1', finishedAt: 1_100 });
    const h = createHarness(stateWith([cancelled]));
    h.mocks.getOffscreenStatus.mockResolvedValueOnce({
      state: 'error',
      jobId: 'job-1',
      error: { code: 'conversion-failed', message: 'late error' },
    });

    await h.coordinator.reconcile();

    expect(h.stored.jobs).toEqual([cancelled]);
    expect(h.mocks.closeOffscreen).toHaveBeenCalledTimes(1);
    expect(h.badgeCalls()).toEqual(['idle']);
  });

  it('treats an unresponsive offscreen document as orphaned and closes it', async () => {
    const job = jobAt('optimizing', { id: 'job-1' });
    const h = createHarness(stateWith([job]));
    h.mocks.getOffscreenStatus.mockResolvedValueOnce({ state: 'unresponsive' });

    await h.coordinator.reconcile();

    expect(h.stored.jobs[0]).toMatchObject({
      state: 'error',
      error: { code: 'interrupted', message: 'The GIF was interrupted. Please try again.' },
    });
    expect(h.mocks.closeOffscreen).toHaveBeenCalledTimes(1);
    expect(h.badgeCalls()).toEqual(['error']);
  });

  it('treats a status query failure as no live offscreen document', async () => {
    const job = jobAt('optimizing', { id: 'job-1' });
    const h = createHarness(stateWith([job]));
    h.mocks.getOffscreenStatus.mockRejectedValueOnce(new Error('no receiving end'));

    await h.coordinator.reconcile();

    expect(h.stored.jobs[0]).toMatchObject({
      state: 'error',
      error: { code: 'interrupted', message: 'The GIF was interrupted. Please try again.' },
    });
    expect(h.badgeCalls()).toEqual(['error']);
  });
});

describe('reconcile: queued dispatch', () => {
  it('dispatches the oldest queued job when nothing is active and offscreen is absent', async () => {
    const newer = jobAt('queued', { id: 'queued-newer', createdAt: 2_000, updatedAt: 2_000 });
    const older = jobAt('queued', { id: 'queued-older', createdAt: 1_000, updatedAt: 1_000 });
    const h = createHarness(stateWith([newer, older]));

    await h.coordinator.reconcile();

    expect(h.mocks.ensureOffscreen).toHaveBeenCalledTimes(1);
    expect(h.mocks.runOffscreen).toHaveBeenCalledTimes(1);
    const dispatched = h.mocks.runOffscreen.mock.calls[0]?.[0];
    expect(dispatched).toMatchObject({
      id: 'queued-older',
      state: 'fetching',
      startedAt: FIXED_NOW,
      updatedAt: FIXED_NOW,
    });
    expect(h.mocks.ensureOffscreen.mock.invocationCallOrder[0]).toBeLessThan(
      h.mocks.runOffscreen.mock.invocationCallOrder[0]!,
    );
    expect(h.stored.jobs.find(job => job.id === 'queued-older')).toEqual(dispatched);
    expect(h.stored.jobs.find(job => job.id === 'queued-newer')?.state).toBe('queued');
    expect(h.mocks.closeOffscreen).not.toHaveBeenCalled();
    expect(h.mocks.startDownload).not.toHaveBeenCalled();
    expect(h.badgeCalls()).toEqual(['busy']);
  });

  it('dispatches a lone queued job when the offscreen document is idle', async () => {
    const queued = jobAt('queued', { id: 'queued-1' });
    const h = createHarness(stateWith([queued]));
    h.mocks.getOffscreenStatus.mockResolvedValueOnce({ state: 'idle' });

    await h.coordinator.reconcile();

    expect(h.mocks.runOffscreen).toHaveBeenCalledTimes(1);
    expect(h.stored.jobs[0]).toMatchObject({ id: 'queued-1', state: 'fetching' });
    expect(h.mocks.closeOffscreen).not.toHaveBeenCalled();
    expect(h.lastBadge()).toBe('busy');
  });

  it('dispatches a queued job left behind after an orphaned active job failed', async () => {
    const queued = jobAt('queued', { id: 'queued-1', createdAt: 1_000 });
    const orphan = jobAt('optimizing', { id: 'orphan-1', createdAt: 2_000 });
    const h = createHarness(stateWith([orphan, queued]));

    await h.coordinator.reconcile();

    expect(h.stored.jobs.find(job => job.id === 'orphan-1')).toMatchObject({
      state: 'error',
      error: { code: 'interrupted', message: 'The GIF was interrupted. Please try again.' },
    });
    expect(h.stored.jobs.find(job => job.id === 'queued-1')).toMatchObject({
      state: 'fetching',
      startedAt: FIXED_NOW,
    });
    expect(h.mocks.runOffscreen).toHaveBeenCalledTimes(1);
    expect(h.mocks.runOffscreen.mock.calls[0]?.[0].id).toBe('queued-1');
    expect(h.lastBadge()).toBe('busy');
  });

  it('marks a queued job interrupted when a stale offscreen document is running another job', async () => {
    const queued = jobAt('queued', { id: 'queued-1' });
    const h = createHarness(stateWith([queued]));
    h.mocks.getOffscreenStatus.mockResolvedValueOnce({
      state: 'running',
      jobId: 'stale-job',
      phase: 'optimizing',
    });

    await h.coordinator.reconcile();

    expect(h.stored.jobs[0]).toMatchObject({
      id: 'queued-1',
      state: 'error',
      error: { code: 'interrupted', message: 'The GIF was interrupted. Please try again.' },
    });
    expect(h.mocks.runOffscreen).not.toHaveBeenCalled();
    expect(h.mocks.ensureOffscreen).not.toHaveBeenCalled();
    expect(h.mocks.closeOffscreen).toHaveBeenCalledTimes(1);
    expect(h.badgeCalls()).toEqual(['error']);
  });

  it('reports a failed dispatch when ensureOffscreen rejects and closes only once', async () => {
    const queued = jobAt('queued', { id: 'queued-1' });
    const h = createHarness(stateWith([queued]));
    h.mocks.ensureOffscreen.mockRejectedValueOnce(new Error('offscreen unavailable'));

    await h.coordinator.reconcile();

    expect(h.stored.jobs[0]).toMatchObject({
      id: 'queued-1',
      state: 'error',
      error: { code: 'start-failed', message: 'offscreen unavailable' },
      startedAt: FIXED_NOW,
      finishedAt: FIXED_NOW,
    });
    expect(h.mocks.runOffscreen).not.toHaveBeenCalled();
    expect(h.mocks.closeOffscreen).toHaveBeenCalledTimes(1);
    expect(h.lastBadge()).toBe('error');
  });

  it('does not dispatch a queued job while a live non-queued job is attached', async () => {
    const live = jobAt('optimizing', { id: 'live-1', createdAt: 2_000 });
    const queued = jobAt('queued', { id: 'queued-1', createdAt: 1_000 });
    const h = createHarness(stateWith([live, queued]));
    h.mocks.getOffscreenStatus.mockResolvedValueOnce({
      state: 'running',
      jobId: 'live-1',
      phase: 'optimizing',
    });

    await h.coordinator.reconcile();

    expect(h.stored.jobs.find(job => job.id === 'live-1')).toEqual(live);
    expect(h.stored.jobs.find(job => job.id === 'queued-1')).toMatchObject({
      state: 'error',
      error: { code: 'interrupted', message: 'The GIF was interrupted. Please try again.' },
    });
    expect(h.mocks.runOffscreen).not.toHaveBeenCalled();
    expect(h.mocks.closeOffscreen).not.toHaveBeenCalled();
    expect(h.lastBadge()).toBe('busy');
  });
});

describe('reconcile: saving race protection', () => {
  it('does not overwrite a job whose save begins while reconcile is failing it', async () => {
    const h = createHarness(stateWith([jobAt('optimizing', { id: 'job-1' })]));
    const baseLoad = h.mocks.loadState.getMockImplementation()!;
    let triggered = false;
    let resultPromise: Promise<void> | undefined;
    h.mocks.loadState.mockImplementation(async () => {
      // Reconcile reads state twice before failJob's guarded load (third call).
      if (!triggered && h.mocks.loadState.mock.calls.length === 3) {
        triggered = true;
        resultPromise = h.coordinator.handleResult('job-1', RESULT);
      }
      return baseLoad();
    });

    await h.coordinator.reconcile();
    expect(triggered).toBe(true);
    await resultPromise;

    expect(h.stored.jobs[0]).toMatchObject({
      id: 'job-1',
      state: 'done',
      downloadId: 77,
      savedName: 'prygif-x.gif',
    });
    expect(h.stored.jobs[0]).not.toHaveProperty('error');
    expect(h.mocks.startDownload).toHaveBeenCalledTimes(1);
    expect(h.badgeCalls()).not.toContain('error');
  });

  it('refuses to fail a job that is already saving inside the state gate', async () => {
    const h = createHarness(stateWith([jobAt('optimizing', { id: 'job-1' })]));
    const baseLoad = h.mocks.loadState.getMockImplementation()!;
    let triggered = false;
    h.mocks.loadState.mockImplementation(async () => {
      if (!triggered && h.mocks.loadState.mock.calls.length === 3) {
        triggered = true;
        const next = structuredClone(h.stored);
        next.jobs[0] = {
          ...next.jobs[0]!,
          state: 'saving',
          downloadId: 55,
          result: RESULT_METADATA,
        };
        h.setStored(next);
      }
      return baseLoad();
    });

    await h.coordinator.reconcile();

    expect(triggered).toBe(true);
    expect(h.stored.jobs[0]).toMatchObject({
      id: 'job-1',
      state: 'saving',
      downloadId: 55,
    });
    expect(h.stored.jobs[0]).not.toHaveProperty('error');
    expect(h.lastBadge()).toBe('busy');
  });
});

describe('dispatch: stale offscreen busy retry', () => {
  it('closes a busy offscreen document and retries the run once', async () => {
    const h = createHarness();
    const order: string[] = [];
    let runs = 0;
    h.mocks.ensureOffscreen.mockImplementation(async () => {
      order.push('ensure');
    });
    h.mocks.closeOffscreen.mockImplementation(async () => {
      order.push('close');
    });
    h.mocks.runOffscreen.mockImplementation(async () => {
      runs += 1;
      order.push(`run-${runs}`);
      return runs === 1 ? { ok: false, error: 'Offscreen is busy' } : { ok: true };
    });

    const started = await h.coordinator.startJob({
      statusId: '123',
      preset: 'match-source',
      media: MEDIA,
    });

    expect(started.ok).toBe(true);
    if (!started.ok) throw new Error('Expected ok response');
    expect(order).toEqual(['ensure', 'run-1', 'close', 'ensure', 'run-2']);
    expect(h.stored.jobs[0]).toMatchObject({ id: 'job-1', state: 'fetching' });
    expect(h.stored.jobs[0]).not.toHaveProperty('error');
    expect(h.lastBadge()).toBe('busy');
  });

  it('fails the start with the busy error after one retry', async () => {
    const h = createHarness();
    h.mocks.runOffscreen.mockResolvedValue({ ok: false, error: 'Offscreen is busy' });

    const started = await h.coordinator.startJob({
      statusId: '123',
      preset: 'match-source',
      media: MEDIA,
    });

    expect(started.ok).toBe(false);
    if (started.ok) throw new Error('Expected failure');
    expect(started.code).toBe('failed');
    expect(started.error).toBe('Offscreen is busy');
    expect(h.mocks.ensureOffscreen).toHaveBeenCalledTimes(2);
    expect(h.mocks.runOffscreen).toHaveBeenCalledTimes(2);
    expect(h.mocks.closeOffscreen).toHaveBeenCalledTimes(2);
    expect(h.stored.jobs[0]).toMatchObject({
      state: 'error',
      error: { code: 'start-failed', message: 'Offscreen is busy' },
    });
    expect(h.lastBadge()).toBe('error');
  });
});

describe('cancelJob', () => {
  it('cancels an active optimizing job, closes offscreen, sets badge idle, and allows a new start', async () => {
    const job = jobAt('optimizing', { id: 'job-1', startedAt: 1_500 });
    const h = createHarness(stateWith([job]));
    h.setNow(3_000);

    const response = await h.coordinator.cancelJob('job-1');

    expect(response).toEqual({ ok: true });
    expect(h.mocks.closeOffscreen).toHaveBeenCalledTimes(1);
    expect(h.badgeCalls()).toEqual(['idle']);
    expect(h.stored.jobs[0]).toMatchObject({
      id: 'job-1',
      state: 'cancelled',
      startedAt: 1_500,
      finishedAt: 3_000,
      updatedAt: 3_000,
    });
    expect(h.stored.jobs[0]).not.toHaveProperty('error');
    expect(h.stored.jobs[0]).not.toHaveProperty('downloadId');
    expect(h.saved.at(-1)?.jobs[0]?.state).toBe('cancelled');

    h.advanceNow(1_000);
    h.mocks.newId.mockReturnValueOnce('job-2');
    const start = await h.coordinator.startJob({
      statusId: '999',
      preset: 'compact',
      media: MEDIA,
    });

    expect(start.ok).toBe(true);
    if (!start.ok) throw new Error('Expected ok response');
    expect(start.job).toMatchObject({ id: 'job-2', state: 'fetching', startedAt: 4_000 });
    expect(h.stored.jobs.map(job => [job.id, job.state])).toEqual([
      ['job-2', 'fetching'],
      ['job-1', 'cancelled'],
    ]);
    expect(h.mocks.runOffscreen).toHaveBeenCalledTimes(1);
  });

  it('cancels every cancellable state with finishedAt and badge idle', async () => {
    for (const state of CANCELLABLE_STATES) {
      const job = jobAt(state, { id: 'job-1' });
      const h = createHarness(stateWith([job]));
      h.setNow(2_500);

      const response = await h.coordinator.cancelJob('job-1');

      expect(response, state).toEqual({ ok: true });
      expect(h.mocks.closeOffscreen, state).toHaveBeenCalledTimes(1);
      expect(h.stored.jobs[0], state).toMatchObject({
        id: 'job-1',
        state: 'cancelled',
        finishedAt: 2_500,
        updatedAt: 2_500,
      });
      expect(h.badgeCalls(), state).toEqual(['idle']);
    }
  });

  it('refuses to cancel a saving job with the exact message and leaves state untouched', async () => {
    const saving = jobAt('saving', {
      id: 'job-1',
      downloadId: 55,
      result: RESULT_METADATA,
    });
    const initial = stateWith([saving]);
    const h = createHarness(initial);

    const response = await h.coordinator.cancelJob('job-1');

    expect(response).toEqual({ ok: false, error: 'The GIF is already being saved.' });
    expect(h.stored).toEqual(initial);
    expect(h.saved).toHaveLength(0);
    expect(h.mocks.closeOffscreen).not.toHaveBeenCalled();
    expect(h.mocks.setBadge).not.toHaveBeenCalled();
    expect(h.mocks.startDownload).not.toHaveBeenCalled();
    expect(h.mocks.waitForDownload).not.toHaveBeenCalled();
  });

  it('refuses unknown and terminal jobs without side effects', async () => {
    const jobs = TERMINAL_STATES.map((state, index) =>
      jobAt(state, {
        id: `job-${state}`,
        finishedAt: 2_000 + index,
        ...(state === 'done' ? { downloadId: 9, savedName: 'prygif-x.gif' } : {}),
        ...(state === 'error'
          ? { error: { code: 'conversion-failed', message: 'boom' } }
          : {}),
      }),
    );
    const initial = stateWith(jobs);
    const h = createHarness(initial);

    for (const jobId of ['missing-job', 'job-done', 'job-error', 'job-cancelled']) {
      const response = await h.coordinator.cancelJob(jobId);

      expect(response.ok, jobId).toBe(false);
      if (!response.ok) expect(response.error.length, jobId).toBeGreaterThan(0);
    }

    expect(h.stored).toEqual(initial);
    expect(h.saved).toHaveLength(0);
    expect(h.mocks.closeOffscreen).not.toHaveBeenCalled();
    expect(h.mocks.setBadge).not.toHaveBeenCalled();
  });

  it('still cancels and returns ok when closeOffscreen rejects', async () => {
    const job = jobAt('converting', { id: 'job-1' });
    const h = createHarness(stateWith([job]));
    h.mocks.closeOffscreen.mockRejectedValueOnce(new Error('already gone'));

    const response = await h.coordinator.cancelJob('job-1');

    expect(response).toEqual({ ok: true });
    expect(h.mocks.closeOffscreen).toHaveBeenCalledTimes(1);
    expect(h.stored.jobs[0]).toMatchObject({
      id: 'job-1',
      state: 'cancelled',
      finishedAt: FIXED_NOW,
    });
    expect(h.badgeCalls()).toEqual(['idle']);
  });

  it('persists cancellation before closing the offscreen document', async () => {
    const job = jobAt('optimizing', { id: 'job-1' });
    const h = createHarness(stateWith([job]));
    let stateAtClose: PersistedState | undefined;
    h.mocks.closeOffscreen.mockImplementationOnce(async () => {
      stateAtClose = structuredClone(h.stored);
    });

    await h.coordinator.cancelJob('job-1');

    expect(stateAtClose?.jobs[0]).toMatchObject({ state: 'cancelled' });
  });

  it('ignores late progress, result, and error messages for a cancelled job', async () => {
    const job = jobAt('optimizing', { id: 'job-1' });
    const h = createHarness(stateWith([job]));

    await h.coordinator.cancelJob('job-1');
    const afterCancel = structuredClone(h.stored);
    const savesAfterCancel = h.saved.length;

    await h.coordinator.handleProgress('job-1', 'optimizing');
    await h.coordinator.handleProgress('job-1', 'converting');
    await h.coordinator.handleResult('job-1', RESULT);
    await h.coordinator.handleError('job-1', { code: 'conversion-failed', message: 'late' });

    expect(h.stored).toEqual(afterCancel);
    expect(h.saved).toHaveLength(savesAfterCancel);
    expect(h.stored.jobs[0]).toMatchObject({ state: 'cancelled' });
    expect(h.stored.jobs[0]).not.toHaveProperty('result');
    expect(h.stored.jobs[0]).not.toHaveProperty('downloadId');
    expect(h.stored.jobs[0]).not.toHaveProperty('error');
    expect(h.mocks.startDownload).not.toHaveBeenCalled();
    expect(h.mocks.waitForDownload).not.toHaveBeenCalled();
    expect(h.mocks.closeOffscreen).toHaveBeenCalledTimes(1);
    expect(h.badgeCalls()).toEqual(['idle']);
  });

  it('keeps a job cancelled when runOffscreen rejects after the cancel', async () => {
    const h = createHarness();
    const run = deferred<OffscreenRunResponse>();
    let started!: () => void;
    const runStarted = new Promise<void>(resolve => {
      started = resolve;
    });
    h.mocks.runOffscreen.mockImplementationOnce(() => {
      started();
      return run.promise;
    });

    const startPromise = h.coordinator.startJob({
      statusId: '123',
      preset: 'match-source',
      media: MEDIA,
    });
    await runStarted;
    expect(h.stored.jobs[0]).toMatchObject({ id: 'job-1', state: 'fetching' });

    const cancelResponse = await h.coordinator.cancelJob('job-1');
    expect(cancelResponse).toEqual({ ok: true });
    const cancelledJob = structuredClone(h.stored.jobs[0]!);
    expect(cancelledJob).toMatchObject({ state: 'cancelled', finishedAt: FIXED_NOW });

    run.reject(new Error('offscreen was closed'));
    const response = await startPromise;

    expect(response.ok).toBe(false);
    expect(h.stored.jobs).toEqual([cancelledJob]);
    expect(h.stored.jobs[0]).not.toHaveProperty('error');
    expect(h.stored.jobs[0]).not.toHaveProperty('result');
    expect(h.badgeCalls()).toEqual(['busy', 'idle']);
    expect(h.mocks.closeOffscreen).toHaveBeenCalledTimes(1);
    expect(h.mocks.startDownload).not.toHaveBeenCalled();
    expect(h.mocks.waitForDownload).not.toHaveBeenCalled();
  });

  it('keeps a job cancelled when runOffscreen resolves ok after the cancel', async () => {
    const h = createHarness();
    const run = deferred<OffscreenRunResponse>();
    let started!: () => void;
    const runStarted = new Promise<void>(resolve => {
      started = resolve;
    });
    h.mocks.runOffscreen.mockImplementationOnce(() => {
      started();
      return run.promise;
    });

    const startPromise = h.coordinator.startJob({
      statusId: '123',
      preset: 'match-source',
      media: MEDIA,
    });
    await runStarted;

    await h.coordinator.cancelJob('job-1');
    const cancelledJob = structuredClone(h.stored.jobs[0]!);

    run.resolve({ ok: true });
    const response = await startPromise;

    expect(response.ok).toBe(false);
    expect(h.stored.jobs).toEqual([cancelledJob]);
    expect(h.stored.jobs[0]).toMatchObject({ state: 'cancelled' });
    expect(h.stored.jobs[0]).not.toHaveProperty('downloadId');
    expect(h.badgeCalls()).toEqual(['busy', 'idle']);
    expect(h.mocks.closeOffscreen).toHaveBeenCalledTimes(1);
    expect(h.mocks.startDownload).not.toHaveBeenCalled();
  });

  it('keeps a job cancelled when runOffscreen returns ok:false after the cancel', async () => {
    const h = createHarness();
    const run = deferred<OffscreenRunResponse>();
    let started!: () => void;
    const runStarted = new Promise<void>(resolve => {
      started = resolve;
    });
    h.mocks.runOffscreen.mockImplementationOnce(() => {
      started();
      return run.promise;
    });

    const startPromise = h.coordinator.startJob({
      statusId: '123',
      preset: 'match-source',
      media: MEDIA,
    });
    await runStarted;

    await h.coordinator.cancelJob('job-1');
    const cancelledJob = structuredClone(h.stored.jobs[0]!);

    run.resolve({ ok: false, error: 'worker terminated' });
    const response = await startPromise;

    expect(response.ok).toBe(false);
    expect(h.stored.jobs).toEqual([cancelledJob]);
    expect(h.stored.jobs[0]).not.toHaveProperty('error');
    expect(h.badgeCalls()).toEqual(['busy', 'idle']);
    expect(h.mocks.closeOffscreen).toHaveBeenCalledTimes(1);
    expect(h.mocks.startDownload).not.toHaveBeenCalled();
  });

  it('refuses to cancel while a save is in flight and lets the save finish', async () => {
    const h = createHarness(stateWith([jobAt('optimizing', { id: 'job-1' })]));
    const wait = deferred<{ savedName?: string }>();
    h.mocks.waitForDownload.mockReturnValueOnce(wait.promise);

    const resultPromise = h.coordinator.handleResult('job-1', RESULT);
    await until(() => h.mocks.waitForDownload.mock.calls.length === 1);

    const cancel = await h.coordinator.cancelJob('job-1');

    expect(cancel).toEqual({ ok: false, error: 'The GIF is already being saved.' });
    expect(h.mocks.closeOffscreen).not.toHaveBeenCalled();
    expect(h.stored.jobs[0]).toMatchObject({ state: 'saving', downloadId: 77 });

    wait.resolve({ savedName: 'prygif-x.gif' });
    await resultPromise;

    expect(h.stored.jobs[0]).toMatchObject({
      state: 'done',
      downloadId: 77,
      savedName: 'prygif-x.gif',
    });
    expect(h.mocks.startDownload).toHaveBeenCalledTimes(1);
  });
});

describe('reconcile: in-flight handler protection', () => {
  it('does not fail an in-flight save when reconcile polls and offscreen is absent', async () => {
    const h = createHarness(stateWith([jobAt('optimizing', { id: 'job-1' })]));
    const wait = deferred<{ savedName?: string }>();
    h.mocks.waitForDownload.mockReturnValueOnce(wait.promise);

    const resultPromise = h.coordinator.handleResult('job-1', RESULT);
    await until(() => h.mocks.waitForDownload.mock.calls.length === 1);

    await h.coordinator.reconcile();

    expect(h.stored.jobs[0]).toMatchObject({ state: 'saving', downloadId: 77 });
    expect(h.stored.jobs[0]).not.toHaveProperty('error');
    expect(h.lastBadge()).toBe('busy');
    expect(h.mocks.closeOffscreen).not.toHaveBeenCalled();

    wait.resolve({ savedName: 'prygif-x.gif' });
    await resultPromise;

    expect(h.stored.jobs[0]).toMatchObject({
      state: 'done',
      downloadId: 77,
      savedName: 'prygif-x.gif',
    });
    expect(h.mocks.startDownload).toHaveBeenCalledTimes(1);
  });

  it('does not start a duplicate download when a result-ready poll lands during a save', async () => {
    const h = createHarness(stateWith([jobAt('optimizing', { id: 'job-1' })]));
    const wait = deferred<{ savedName?: string }>();
    h.mocks.waitForDownload.mockReturnValueOnce(wait.promise);
    h.mocks.getOffscreenStatus.mockResolvedValueOnce({
      state: 'result-ready',
      jobId: 'job-1',
      result: RESULT,
    });

    const resultPromise = h.coordinator.handleResult('job-1', RESULT);
    await until(() => h.mocks.waitForDownload.mock.calls.length === 1);

    await h.coordinator.reconcile();

    expect(h.mocks.startDownload).toHaveBeenCalledTimes(1);
    expect(h.mocks.waitForDownload).toHaveBeenCalledTimes(1);
    expect(h.stored.jobs[0]).toMatchObject({ state: 'saving', downloadId: 77 });
    expect(h.lastBadge()).toBe('busy');
    expect(h.mocks.closeOffscreen).not.toHaveBeenCalled();

    wait.resolve({ savedName: 'prygif-x.gif' });
    await resultPromise;

    expect(h.stored.jobs[0]).toMatchObject({
      state: 'done',
      downloadId: 77,
      savedName: 'prygif-x.gif',
    });
    expect(h.mocks.startDownload).toHaveBeenCalledTimes(1);
    expect(h.mocks.closeOffscreen).toHaveBeenCalledTimes(1);
  });

  it('does not fail a healthy job while its start dispatch is still in flight', async () => {
    const h = createHarness();
    const run = deferred<OffscreenRunResponse>();
    let started!: () => void;
    const runStarted = new Promise<void>(resolve => {
      started = resolve;
    });
    h.mocks.runOffscreen.mockImplementationOnce(() => {
      started();
      return run.promise;
    });

    const startPromise = h.coordinator.startJob({
      statusId: '123',
      preset: 'match-source',
      media: MEDIA,
    });
    await runStarted;

    await h.coordinator.reconcile();

    expect(h.stored.jobs[0]).toMatchObject({ id: 'job-1', state: 'fetching' });
    expect(h.stored.jobs[0]).not.toHaveProperty('error');
    expect(h.lastBadge()).toBe('busy');
    expect(h.mocks.closeOffscreen).not.toHaveBeenCalled();
    expect(h.mocks.ensureOffscreen).toHaveBeenCalledTimes(1);
    expect(h.mocks.runOffscreen).toHaveBeenCalledTimes(1);

    run.resolve({ ok: true });
    const response = await startPromise;

    expect(response.ok).toBe(true);
    expect(h.stored.jobs[0]).toMatchObject({ id: 'job-1', state: 'fetching' });
    expect(h.mocks.closeOffscreen).not.toHaveBeenCalled();
  });
});

describe('reconcile: stale offscreen cleanup', () => {
  it('does not close an idle offscreen document while a start dispatch is in flight', async () => {
    const h = createHarness();
    const run = deferred<OffscreenRunResponse>();
    let started!: () => void;
    const runStarted = new Promise<void>(resolve => {
      started = resolve;
    });
    h.mocks.runOffscreen.mockImplementationOnce(() => {
      started();
      return run.promise;
    });
    h.mocks.getOffscreenStatus.mockResolvedValueOnce({ state: 'idle' });

    const startPromise = h.coordinator.startJob({
      statusId: '123',
      preset: 'match-source',
      media: MEDIA,
    });
    await runStarted;

    await h.coordinator.reconcile();

    expect(h.stored.jobs[0]).toMatchObject({ id: 'job-1', state: 'fetching' });
    expect(h.stored.jobs[0]).not.toHaveProperty('error');
    expect(h.mocks.closeOffscreen).not.toHaveBeenCalled();
    expect(h.lastBadge()).toBe('busy');

    run.resolve({ ok: true });
    const response = await startPromise;

    expect(response.ok).toBe(true);
    expect(h.stored.jobs[0]).toMatchObject({ id: 'job-1', state: 'fetching' });
    expect(h.stored.jobs[0]).not.toHaveProperty('error');
    expect(h.mocks.ensureOffscreen).toHaveBeenCalledTimes(1);
    expect(h.mocks.runOffscreen).toHaveBeenCalledTimes(1);
    expect(h.mocks.closeOffscreen).not.toHaveBeenCalled();
  });

  it('does not close an idle offscreen document while a save is in flight', async () => {
    const h = createHarness(stateWith([jobAt('optimizing', { id: 'job-1' })]));
    const wait = deferred<{ savedName?: string }>();
    h.mocks.waitForDownload.mockReturnValueOnce(wait.promise);
    h.mocks.getOffscreenStatus.mockResolvedValueOnce({ state: 'idle' });

    const resultPromise = h.coordinator.handleResult('job-1', RESULT);
    await until(() => h.mocks.waitForDownload.mock.calls.length === 1);

    await h.coordinator.reconcile();

    expect(h.stored.jobs[0]).toMatchObject({ state: 'saving', downloadId: 77 });
    expect(h.stored.jobs[0]).not.toHaveProperty('error');
    expect(h.mocks.startDownload).toHaveBeenCalledTimes(1);
    expect(h.mocks.closeOffscreen).not.toHaveBeenCalled();
    expect(h.lastBadge()).toBe('busy');

    wait.resolve({ savedName: 'prygif-x.gif' });
    await resultPromise;

    expect(h.stored.jobs[0]).toMatchObject({
      state: 'done',
      downloadId: 77,
      savedName: 'prygif-x.gif',
    });
    expect(h.mocks.closeOffscreen).toHaveBeenCalledTimes(1);
    expect(h.badgeCalls()).toEqual(['busy', 'done']);
  });

  it('does not close a stale idle document after a concurrent start dispatched a new job', async () => {
    const h = createHarness(stateWith([jobAt('done', { id: 'done-1' })]));
    const baseSave = h.mocks.saveState.getMockImplementation()!;
    const queuedSaved = deferred<void>();
    const releaseQueuedSave = deferred<void>();
    h.mocks.saveState.mockImplementation(async state => {
      await baseSave(state);
      if (state.jobs[0]?.state === 'queued') {
        queuedSaved.resolve();
        await releaseQueuedSave.promise;
      }
    });
    h.mocks.getOffscreenStatus.mockResolvedValue({ state: 'idle' });

    const startPromise = h.coordinator.startJob({
      statusId: '123',
      preset: 'match-source',
      media: MEDIA,
    });
    await queuedSaved.promise;

    const reconcilePromise = h.coordinator.reconcile();
    // Let reconcile reach the start-gate wait while startJob still holds it.
    for (let i = 0; i < 50; i += 1) await Promise.resolve();
    releaseQueuedSave.resolve();

    const [start] = await Promise.all([startPromise, reconcilePromise]);

    expect(start.ok).toBe(true);
    expect(h.stored.jobs.map(job => [job.id, job.state])).toEqual([
      ['job-1', 'fetching'],
      ['done-1', 'done'],
    ]);
    expect(h.mocks.runOffscreen).toHaveBeenCalledTimes(1);
    expect(h.mocks.ensureOffscreen).toHaveBeenCalledTimes(1);
    expect(h.mocks.closeOffscreen).not.toHaveBeenCalled();
    expect(h.lastBadge()).toBe('busy');
  });

  it('still closes an idle stale document when only terminal jobs remain and nothing is in flight', async () => {
    const done = jobAt('done', { id: 'done-1' });
    const h = createHarness(stateWith([done]));
    h.mocks.getOffscreenStatus.mockResolvedValueOnce({ state: 'idle' });

    await h.coordinator.reconcile();

    expect(h.mocks.closeOffscreen).toHaveBeenCalledTimes(1);
    expect(h.mocks.runOffscreen).not.toHaveBeenCalled();
    expect(h.badgeCalls()).toEqual(['idle']);
  });
});

describe('start and cancel interleaving', () => {
  it('reports success when the job finishes before the dispatch response returns', async () => {
    const h = createHarness();
    const run = deferred<OffscreenRunResponse>();
    h.mocks.runOffscreen.mockReturnValueOnce(run.promise);

    const startPromise = h.coordinator.startJob({
      statusId: '123',
      preset: 'match-source',
      media: MEDIA,
    });
    await until(() => h.mocks.runOffscreen.mock.calls.length === 1);

    // The offscreen result and save complete while runOffscreen is still pending.
    await h.coordinator.handleResult('job-1', RESULT);
    expect(h.stored.jobs[0]).toMatchObject({ state: 'done', downloadId: 77 });

    run.resolve({ ok: true });
    const response = await startPromise;

    expect(response.ok).toBe(true);
    if (!response.ok) throw new Error('Expected ok response');
    expect(response.job).toMatchObject({
      id: 'job-1',
      state: 'done',
      downloadId: 77,
      savedName: 'prygif-x.gif',
    });
    expect(h.mocks.startDownload).toHaveBeenCalledTimes(1);
    expect(h.mocks.closeOffscreen).toHaveBeenCalledTimes(1);
    expect(h.badgeCalls()).toEqual(['busy', 'done']);
  });

  it('does not dispatch a queued job that was cancelled before dispatch began', async () => {
    const h = createHarness();
    const baseSave = h.mocks.saveState.getMockImplementation()!;
    let cancelPromise: Promise<{ ok: boolean }> | undefined;
    h.mocks.saveState.mockImplementation(async state => {
      await baseSave(state);
      if (!cancelPromise && state.jobs[0]?.state === 'queued') {
        cancelPromise = h.coordinator.cancelJob(state.jobs[0].id);
      }
    });

    const start = await h.coordinator.startJob({
      statusId: '123',
      preset: 'match-source',
      media: MEDIA,
    });
    await cancelPromise;

    expect(start.ok).toBe(false);
    expect(h.stored.jobs[0]).toMatchObject({ id: 'job-1', state: 'cancelled' });
    expect(h.stored.jobs[0]).not.toHaveProperty('startedAt');
    expect(h.mocks.ensureOffscreen).not.toHaveBeenCalled();
    expect(h.mocks.runOffscreen).not.toHaveBeenCalled();
    expect(h.mocks.closeOffscreen).toHaveBeenCalledTimes(1);
    expect(h.badgeCalls()).toEqual(['busy', 'idle']);
  });
});

describe('dismissJob', () => {
  it('removes a terminal job, persists, and returns the badge to idle when none remain', async () => {
    for (const state of TERMINAL_STATES) {
      const job = jobAt(state, { id: `job-${state}` });
      const h = createHarness(stateWith([job]));

      const response = await h.coordinator.dismissJob(job.id);

      expect(response, state).toEqual({ ok: true });
      expect(h.saved, state).toHaveLength(1);
      expect(h.lastSaved().jobs, state).toEqual([]);
      expect(h.stored.jobs, state).toEqual([]);
      expect(h.badgeCalls(), state).toEqual(['idle']);
      expect(h.mocks.closeOffscreen, state).not.toHaveBeenCalled();
      expect(h.mocks.showDownload, state).not.toHaveBeenCalled();
      expect(h.mocks.startDownload, state).not.toHaveBeenCalled();
    }
  });

  it('does not resurrect an older job after the newer result is dismissed', async () => {
    const olderDone = jobAt('done', { id: 'older-done', createdAt: 1_000, downloadId: 11 });
    const h = createHarness(stateWith([olderDone]));

    const start = await h.coordinator.startJob({
      statusId: '123',
      preset: 'match-source',
      media: MEDIA,
    });
    expect(start.ok).toBe(true);
    if (!start.ok) throw new Error('Expected start to succeed');

    await h.coordinator.handleResult(start.job.id, RESULT);
    expect(h.stored.jobs.map(job => job.id)).toEqual([start.job.id]);

    const dismiss = await h.coordinator.dismissJob(start.job.id);
    expect(dismiss).toEqual({ ok: true });
    expect(h.stored.jobs).toEqual([]);
    expect(h.lastBadge()).toBe('idle');
  });

  it('recomputes the badge from the newest remaining job', async () => {
    const done = jobAt('done', { id: 'done-1', createdAt: 2_000 });
    const error = jobAt('error', {
      id: 'error-1',
      createdAt: 1_000,
      error: { code: 'conversion-failed', message: 'boom' },
    });
    const h = createHarness(stateWith([done, error]));

    const dismissDone = await h.coordinator.dismissJob('done-1');

    expect(dismissDone).toEqual({ ok: true });
    expect(h.stored.jobs.map(job => job.id)).toEqual(['error-1']);
    expect(h.lastBadge()).toBe('error');

    const h2 = createHarness(
      stateWith([
        jobAt('error', {
          id: 'error-1',
          createdAt: 2_000,
          error: { code: 'conversion-failed', message: 'boom' },
        }),
        jobAt('done', { id: 'done-1', createdAt: 1_000 }),
      ]),
    );

    const dismissError = await h2.coordinator.dismissJob('error-1');

    expect(dismissError).toEqual({ ok: true });
    expect(h2.stored.jobs.map(job => job.id)).toEqual(['done-1']);
    expect(h2.lastBadge()).toBe('idle');
  });

  it('refuses active, saving, and unknown jobs without side effects', async () => {
    const jobs = [
      jobAt('queued', { id: 'job-queued' }),
      jobAt('fetching', { id: 'job-fetching' }),
      jobAt('converting', { id: 'job-converting' }),
      jobAt('optimizing', { id: 'job-optimizing' }),
      jobAt('saving', { id: 'job-saving', downloadId: 55 }),
    ];
    const initial = stateWith(jobs);
    const h = createHarness(initial);

    for (const jobId of ['missing', ...jobs.map(job => job.id)]) {
      const response = await h.coordinator.dismissJob(jobId);

      expect(response.ok, jobId).toBe(false);
      if (!response.ok) expect(response.error.length, jobId).toBeGreaterThan(0);
    }

    expect(h.stored).toEqual(initial);
    expect(h.saved).toHaveLength(0);
    expect(h.mocks.setBadge).not.toHaveBeenCalled();
    expect(h.mocks.showDownload).not.toHaveBeenCalled();
  });
});

describe('showInFolder', () => {
  it('calls showDownload with the persisted downloadId', async () => {
    const done = jobAt('done', {
      id: 'done-1',
      downloadId: 55,
      savedName: 'prygif-x.gif',
    });
    const h = createHarness(stateWith([done]));

    const response = await h.coordinator.showInFolder('done-1');

    expect(response).toEqual({ ok: true });
    expect(h.mocks.showDownload).toHaveBeenCalledTimes(1);
    expect(h.mocks.showDownload).toHaveBeenCalledWith(55);
    expect(h.stored.jobs).toEqual([done]);
    expect(h.saved).toHaveLength(0);
  });

  it('fails for missing jobs and jobs without a downloadId', async () => {
    const h = createHarness(
      stateWith([
        jobAt('error', { id: 'error-1', error: { code: 'save-failed', message: 'disk full' } }),
        jobAt('cancelled', { id: 'cancelled-1' }),
        jobAt('saving', { id: 'saving-1' }),
        jobAt('done', { id: 'done-no-id' }),
      ]),
    );

    for (const jobId of ['missing', 'error-1', 'cancelled-1', 'saving-1', 'done-no-id']) {
      const response = await h.coordinator.showInFolder(jobId);

      expect(response.ok, jobId).toBe(false);
      if (!response.ok) expect(response.error.length, jobId).toBeGreaterThan(0);
    }

    expect(h.mocks.showDownload).not.toHaveBeenCalled();
    expect(h.saved).toHaveLength(0);
  });

  it('returns a plain error when showDownload rejects', async () => {
    const done = jobAt('done', { id: 'done-1', downloadId: 55, savedName: 'prygif-x.gif' });
    const h = createHarness(stateWith([done]));
    h.mocks.showDownload.mockRejectedValueOnce(new Error('download no longer exists'));

    const response = await h.coordinator.showInFolder('done-1');

    expect(response).toEqual({ ok: false, error: 'download no longer exists' });
  });
});

describe('dispatch and terminal cleanup races', () => {
  const START_INPUT = { statusId: '123', preset: 'match-source' as const, media: MEDIA };

  it('does not dispatch a job cancelled while ensureOffscreen is pending', async () => {
    const h = createHarness();
    const ensure = deferred<void>();
    let ensureStarted!: () => void;
    const ensureStartedPromise = new Promise<void>(resolve => {
      ensureStarted = resolve;
    });
    h.mocks.ensureOffscreen.mockImplementationOnce(() => {
      ensureStarted();
      return ensure.promise;
    });

    const startPromise = h.coordinator.startJob(START_INPUT);
    await ensureStartedPromise;
    expect(h.stored.jobs[0]).toMatchObject({ id: 'job-1', state: 'fetching' });

    const cancel = await h.coordinator.cancelJob('job-1');
    expect(cancel).toEqual({ ok: true });

    ensure.resolve();
    const response = await startPromise;

    expect(response.ok).toBe(false);
    expect(h.mocks.runOffscreen).not.toHaveBeenCalled();
    expect(h.stored.jobs[0]).toMatchObject({ id: 'job-1', state: 'cancelled' });
    expect(h.stored.jobs[0]).not.toHaveProperty('error');
    expect(h.mocks.closeOffscreen).toHaveBeenCalledTimes(2);
    expect(h.badgeCalls()).toEqual(['busy', 'idle']);
  });

  it('does not retry RUN for a job cancelled while replacing a busy offscreen document', async () => {
    const h = createHarness();
    const retryEnsure = deferred<void>();
    let retryEnsureStarted!: () => void;
    const retryEnsureStartedPromise = new Promise<void>(resolve => {
      retryEnsureStarted = resolve;
    });
    h.mocks.runOffscreen.mockResolvedValueOnce({ ok: false, error: OFFSCREEN_BUSY_ERROR });
    h.mocks.ensureOffscreen
      .mockResolvedValueOnce(undefined)
      .mockImplementationOnce(() => {
        retryEnsureStarted();
        return retryEnsure.promise;
      });

    const startPromise = h.coordinator.startJob(START_INPUT);
    await retryEnsureStartedPromise;
    expect(h.mocks.runOffscreen).toHaveBeenCalledTimes(1);

    const cancel = await h.coordinator.cancelJob('job-1');
    expect(cancel).toEqual({ ok: true });

    retryEnsure.resolve();
    const response = await startPromise;

    expect(response.ok).toBe(false);
    expect(h.mocks.runOffscreen).toHaveBeenCalledTimes(1);
    expect(h.stored.jobs[0]).toMatchObject({ id: 'job-1', state: 'cancelled' });
    expect(h.stored.jobs[0]).not.toHaveProperty('error');
    expect(h.mocks.closeOffscreen).toHaveBeenCalledTimes(3);
    expect(h.badgeCalls()).toEqual(['busy', 'idle']);
  });

  it('waits for cancel cleanup before dispatching a new job', async () => {
    const h = createHarness(stateWith([jobAt('optimizing', { id: 'old-job' })]));
    const closing = deferred<void>();
    let closeStarted!: () => void;
    const closeStartedPromise = new Promise<void>(resolve => {
      closeStarted = resolve;
    });
    h.mocks.closeOffscreen.mockImplementationOnce(() => {
      closeStarted();
      return closing.promise;
    });

    const cancelPromise = h.coordinator.cancelJob('old-job');
    await closeStartedPromise;
    const startPromise = h.coordinator.startJob(START_INPUT);
    await new Promise<void>(resolve => setTimeout(resolve, 0));

    expect(h.mocks.runOffscreen).not.toHaveBeenCalled();
    expect(h.stored.jobs.map(job => job.id)).toEqual(['old-job']);

    closing.resolve();
    await cancelPromise;
    const response = await startPromise;

    expect(response.ok).toBe(true);
    expect(h.mocks.runOffscreen).toHaveBeenCalledTimes(1);
    expect(h.stored.jobs[0]).toMatchObject({ id: 'job-1', state: 'fetching' });
    expect(h.lastBadge()).toBe('busy');
  });

  it('waits for error cleanup before dispatching a new job', async () => {
    const h = createHarness(stateWith([jobAt('optimizing', { id: 'old-job' })]));
    const closing = deferred<void>();
    let closeStarted!: () => void;
    const closeStartedPromise = new Promise<void>(resolve => {
      closeStarted = resolve;
    });
    h.mocks.closeOffscreen.mockImplementationOnce(() => {
      closeStarted();
      return closing.promise;
    });

    const errorPromise = h.coordinator.handleError('old-job', {
      code: 'conversion-failed',
      message: 'Conversion failed.',
    });
    await closeStartedPromise;
    const startPromise = h.coordinator.startJob(START_INPUT);
    await new Promise<void>(resolve => setTimeout(resolve, 0));

    expect(h.mocks.runOffscreen).not.toHaveBeenCalled();
    expect(h.stored.jobs.map(job => job.id)).toEqual(['old-job']);

    closing.resolve();
    await errorPromise;
    const response = await startPromise;

    expect(response.ok).toBe(true);
    expect(h.mocks.runOffscreen).toHaveBeenCalledTimes(1);
    expect(h.stored.jobs[0]).toMatchObject({ id: 'job-1', state: 'fetching' });
    expect(h.lastBadge()).toBe('busy');
  });

  it('waits for save-completion cleanup before dispatching a new job', async () => {
    const h = createHarness(stateWith([jobAt('optimizing', { id: 'old-job' })]));
    const closing = deferred<void>();
    let closeStarted!: () => void;
    const closeStartedPromise = new Promise<void>(resolve => {
      closeStarted = resolve;
    });
    h.mocks.closeOffscreen.mockImplementationOnce(() => {
      closeStarted();
      return closing.promise;
    });

    const resultPromise = h.coordinator.handleResult('old-job', RESULT);
    await closeStartedPromise;
    expect(h.stored.jobs[0]).toMatchObject({ id: 'old-job', state: 'done' });

    const startPromise = h.coordinator.startJob(START_INPUT);
    await new Promise<void>(resolve => setTimeout(resolve, 0));

    expect(h.mocks.runOffscreen).not.toHaveBeenCalled();
    expect(h.stored.jobs.map(job => job.id)).toEqual(['old-job']);

    closing.resolve();
    await resultPromise;
    const response = await startPromise;

    expect(response.ok).toBe(true);
    expect(h.mocks.runOffscreen).toHaveBeenCalledTimes(1);
    expect(h.stored.jobs[0]).toMatchObject({ id: 'job-1', state: 'fetching' });
    expect(h.lastBadge()).toBe('busy');
  });

  it('does not restore a stale error badge when the job is dismissed during cleanup', async () => {
    const h = createHarness(stateWith([jobAt('optimizing', { id: 'old-job' })]));
    const closing = deferred<void>();
    let closeStarted!: () => void;
    const closeStartedPromise = new Promise<void>(resolve => {
      closeStarted = resolve;
    });
    h.mocks.closeOffscreen.mockImplementationOnce(() => {
      closeStarted();
      return closing.promise;
    });

    const errorPromise = h.coordinator.handleError('old-job', {
      code: 'conversion-failed',
      message: 'Conversion failed.',
    });
    await closeStartedPromise;

    const dismiss = await h.coordinator.dismissJob('old-job');
    expect(dismiss).toEqual({ ok: true });
    expect(h.stored.jobs).toEqual([]);

    closing.resolve();
    await errorPromise;

    expect(h.stored.jobs).toEqual([]);
    expect(h.badgeCalls()).toEqual(['idle', 'idle']);
  });

  it('runs guarded cleanup when the saving state cannot be persisted', async () => {
    const h = createHarness(stateWith([jobAt('optimizing', { id: 'job-1' })]));
    h.mocks.startDownload.mockImplementationOnce(async () => {
      h.setStored(stateWith([jobAt('cancelled', { id: 'job-1' })]));
      return 77;
    });

    await h.coordinator.handleResult('job-1', RESULT);

    expect(h.stored.jobs[0]).toMatchObject({ id: 'job-1', state: 'cancelled' });
    expect(h.mocks.closeOffscreen).toHaveBeenCalledTimes(1);
    expect(h.badgeCalls()).toEqual(['idle']);
  });
});

describe('init recovery', () => {
  it('reconciles persisted state when the worker starts', async () => {
    const orphan = jobAt('optimizing', { id: 'orphan-1' });
    const h = createHarness(stateWith([orphan]));
    h.mocks.getOffscreenStatus.mockResolvedValueOnce(null);

    await h.coordinator.init();

    expect(h.mocks.getOffscreenStatus).toHaveBeenCalledTimes(1);
    expect(h.stored.jobs[0]).toMatchObject({
      id: 'orphan-1',
      state: 'error',
      error: { code: 'interrupted', message: 'The GIF was interrupted. Please try again.' },
    });
    expect(h.badgeCalls()).toEqual(['error']);
  });
});
