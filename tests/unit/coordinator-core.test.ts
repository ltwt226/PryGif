import { describe, expect, it, vi } from 'vitest';
import { JobCoordinator, type BadgeState, type CoordinatorDeps } from '../../lib/jobs/coordinator';
import type {
  OffscreenRunResponse,
  OffscreenStatus,
  PipelineResult,
  StartJobResponse,
} from '../../lib/messages';
import { createDefaultState, normalizeState } from '../../lib/jobs/state';
import { DEFAULT_SETTINGS } from '../../lib/settings';
import type {
  ConversionSettings,
  ConversionSnapshot,
  JobRecord,
  JobState,
  MediaItem,
  PersistedState,
  PresetId,
} from '../../lib/types';

// Local-time date so the generated filename is identical in every timezone.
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
    {
      url: 'https://video.twimg.com/ext_tw_video/1/pu/vid/avc1/480x852/med.mp4',
      bitrate: 832_000,
      width: 480,
      height: 852,
      contentType: 'video/mp4',
    },
  ],
};

const GIF_MEDIA: MediaItem = {
  kind: 'animated_gif',
  variants: [
    {
      url: 'https://video.twimg.com/tweet_video/abc.mp4',
      bitrate: 0,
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

const NON_TERMINAL_STATES: JobState[] = ['queued', 'fetching', 'converting', 'optimizing', 'saving'];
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
  // Mirror real storage: loadState hands out fresh objects while saveState
  // keeps the exact object reference so later in-place mutation is observable.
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
    getOffscreenStatus: vi.fn(async (): Promise<OffscreenStatus | null> => null),
    runOffscreen: vi.fn(async (_job: JobRecord): Promise<OffscreenRunResponse> => ({ ok: true })),
    startDownload: vi.fn(async (_blobUrl: string, _filename: string): Promise<number> => 77),
    waitForDownload: vi.fn(
      async (_downloadId: number): Promise<{ savedName?: string }> => ({ savedName: 'prygif-x.gif' }),
    ),
    showDownload: vi.fn(async (_downloadId: number) => {}),
    setBadge: vi.fn(async (_state: BadgeState) => {}),
  };

  const deps: CoordinatorDeps = mocks;
  const coordinator = new JobCoordinator(deps);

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
    get settings() {
      return settings;
    },
    setSettings(next: ConversionSettings) {
      settings = structuredClone(next);
    },
    setNow(value: number) {
      clock = value;
    },
    advanceNow(ms: number) {
      clock += ms;
    },
    badgeCalls: () => mocks.setBadge.mock.calls.map(([state]) => state),
  };
}

function expectStartFailed(response: StartJobResponse) {
  expect(response.ok).toBe(false);
  if (response.ok || response.code !== 'failed') throw new Error('Expected a failed start response');
  return response;
}

describe('startJob', () => {
  it('starts a valid job: creates fetching record, persists, badges busy, and dispatches', async () => {
    const h = createHarness();

    const response = await h.coordinator.startJob({
      statusId: '1234567890',
      preset: 'balanced',
      media: MEDIA,
    });

    expect(response.ok).toBe(true);
    if (!response.ok) throw new Error('Expected ok response');
    expect(response.job).toMatchObject({
      id: 'job-1',
      schemaVersion: 1,
      statusId: '1234567890',
      preset: 'balanced',
      media: MEDIA,
      state: 'fetching',
      createdAt: FIXED_NOW,
      updatedAt: FIXED_NOW,
      startedAt: FIXED_NOW,
      filename: FIXED_FILENAME,
    });
    expect(response.job.filename).toMatch(/^prygif-\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}\.gif$/);
    expect(response.job).not.toHaveProperty('finishedAt');
    expect(response.job).not.toHaveProperty('downloadId');

    expect(h.mocks.ensureOffscreen).toHaveBeenCalledTimes(1);
    expect(h.mocks.runOffscreen).toHaveBeenCalledTimes(1);
    expect(h.mocks.runOffscreen.mock.calls[0]?.[0]).toEqual(response.job);
    expect(h.mocks.ensureOffscreen.mock.invocationCallOrder[0]).toBeLessThan(
      h.mocks.runOffscreen.mock.invocationCallOrder[0]!,
    );
    expect(h.badgeCalls()).toContain('busy');
    expect(h.mocks.closeOffscreen).not.toHaveBeenCalled();
    expect(h.mocks.getOffscreenStatus).not.toHaveBeenCalled();
    expect(h.mocks.startDownload).not.toHaveBeenCalled();

    // Two persisted snapshots: queued first, then fetching; the first snapshot
    // must not have been mutated in place by the dispatch update.
    expect(h.saved).toHaveLength(2);
    expect(h.saved[0]?.jobs[0]).toMatchObject({ id: 'job-1', state: 'queued' });
    expect(h.saved[0]?.jobs[0]).not.toHaveProperty('startedAt');
    expect(h.saved[1]?.jobs[0]).toMatchObject({ id: 'job-1', state: 'fetching', startedAt: FIXED_NOW });
    expect(h.lastSaved().jobs[0]?.id).toBe(response.job.id);
    expect(h.stored.jobs[0]).toEqual(response.job);
  });

  it('accepts animated_gif media and keeps only the newest previous terminal job while the new job runs', async () => {
    const terminals = Array.from({ length: 10 }, (_, index) =>
      jobAt('done', { id: `done-${index}`, createdAt: 500 - index }),
    );
    const h = createHarness({ version: 1, lastPreset: 'compact', jobs: terminals });

    const response = await h.coordinator.startJob({
      statusId: '42',
      preset: 'compact',
      media: GIF_MEDIA,
    });

    expect(response.ok).toBe(true);
    if (!response.ok) throw new Error('Expected ok response');
    expect(response.job).toMatchObject({
      id: 'job-1',
      preset: 'compact',
      media: GIF_MEDIA,
      state: 'fetching',
      filename: FIXED_FILENAME,
    });
    const finalJobs = h.lastSaved().jobs;
    expect(finalJobs.map(job => job.id)).toEqual(['job-1', 'done-0']);
    expect(h.lastSaved().lastPreset).toBe('compact');
  });

  it('refuses with busy while any non-terminal job exists, without side effects', async () => {
    for (const state of NON_TERMINAL_STATES) {
      const active = jobAt(state, { id: 'active-job' });
      const newerDone = jobAt('done', { id: 'newer-done' });
      const olderQueued = jobAt('queued', { id: 'older-queued' });
      const initial = stateWith([newerDone, active, olderQueued]);
      const h = createHarness(initial);

      const response = await h.coordinator.startJob({
        statusId: '1234567890',
        preset: 'match-source',
        media: MEDIA,
      });

      expect(response.ok, `state ${state}`).toBe(false);
      if (response.ok || response.code !== 'busy') throw new Error(`Expected busy for ${state}`);
      expect(response.job).toEqual(active);
      expect(response.error.length).toBeGreaterThan(0);
      expect(h.saved).toHaveLength(0);
      expect(h.stored).toEqual(initial);
      expect(h.mocks.newId).not.toHaveBeenCalled();
      expect(h.mocks.saveState).not.toHaveBeenCalled();
      expect(h.mocks.setBadge).not.toHaveBeenCalled();
      expect(h.mocks.ensureOffscreen).not.toHaveBeenCalled();
      expect(h.mocks.runOffscreen).not.toHaveBeenCalled();
      expect(h.mocks.closeOffscreen).not.toHaveBeenCalled();
    }
  });

  it('validates statusId, preset, media kind, variants, and every variant URL', async () => {
    const validVariant = MEDIA.variants[0]!;
    const invalidCases: Array<{ label: string; input: Parameters<JobCoordinator['startJob']>[0] }> = [
      {
        label: 'non-numeric statusId',
        input: { statusId: 'abc', preset: 'match-source', media: MEDIA },
      },
      {
        label: 'empty statusId',
        input: { statusId: '', preset: 'match-source', media: MEDIA },
      },
      {
        label: 'statusId with spaces',
        input: { statusId: '123 456', preset: 'match-source', media: MEDIA },
      },
      {
        label: 'unknown preset',
        input: { statusId: '123', preset: 'turbo' as never, media: MEDIA },
      },
      {
        label: 'unsupported media kind',
        input: {
          statusId: '123',
          preset: 'match-source',
          media: { ...MEDIA, kind: 'photo' } as unknown as MediaItem,
        },
      },
      {
        label: 'empty variants',
        input: { statusId: '123', preset: 'match-source', media: { ...MEDIA, variants: [] } },
      },
      {
        label: 'missing media',
        input: { statusId: '123', preset: 'match-source', media: null as unknown as MediaItem },
      },
      {
        label: 'non-array variants',
        input: {
          statusId: '123',
          preset: 'match-source',
          media: { ...MEDIA, variants: 'nope' } as unknown as MediaItem,
        },
      },
      {
        label: 'variant with empty url',
        input: {
          statusId: '123',
          preset: 'match-source',
          media: { ...MEDIA, variants: [{ ...validVariant, url: '' }] },
        },
      },
      {
        label: 'variant on untrusted host',
        input: {
          statusId: '123',
          preset: 'match-source',
          media: { ...MEDIA, variants: [{ ...validVariant, url: 'https://evil.example/video.mp4' }] },
        },
      },
      {
        label: 'variant over plain http',
        input: {
          statusId: '123',
          preset: 'match-source',
          media: {
            ...MEDIA,
            variants: [{ ...validVariant, url: 'http://video.twimg.com/ext_tw_video/1/high.mp4' }],
          },
        },
      },
      {
        label: 'localhost variant without E2E mode',
        input: {
          statusId: '123',
          preset: 'match-source',
          media: {
            ...MEDIA,
            variants: [{ ...validVariant, url: 'http://127.0.0.1:8080/sample.mp4' }],
          },
        },
      },
      {
        label: 'one disallowed variant among allowed ones',
        input: {
          statusId: '123',
          preset: 'match-source',
          media: {
            ...MEDIA,
            variants: [validVariant, { ...validVariant, url: 'https://video.twimg.com.evil.example/a.mp4' }],
          },
        },
      },
      {
        label: 'variant missing bitrate',
        input: {
          statusId: '123',
          preset: 'match-source',
          media: {
            ...MEDIA,
            variants: [{ url: validVariant.url, contentType: 'video/mp4' }] as unknown as MediaItem['variants'],
          },
        },
      },
      {
        label: 'variant with negative bitrate',
        input: {
          statusId: '123',
          preset: 'match-source',
          media: { ...MEDIA, variants: [{ ...validVariant, bitrate: -1 }] },
        },
      },
      {
        label: 'variant with zero width',
        input: {
          statusId: '123',
          preset: 'match-source',
          media: { ...MEDIA, variants: [{ ...validVariant, width: 0 }] },
        },
      },
      {
        label: 'media with negative duration',
        input: {
          statusId: '123',
          preset: 'match-source',
          media: { ...MEDIA, durationMs: -1 },
        },
      },
      {
        label: 'media with untrusted thumbnail URL',
        input: {
          statusId: '123',
          preset: 'match-source',
          media: { ...MEDIA, thumbnailUrl: 'https://evil.example/thumb.jpg' },
        },
      },
    ];

    for (const { label, input } of invalidCases) {
      const initial = stateWith([jobAt('done', { id: 'old-done' })]);
      const h = createHarness(initial);

      const response = await h.coordinator.startJob(input);

      expect(response, label).toMatchObject({ ok: false, code: 'invalid' });
      if (response.ok || response.code !== 'invalid') throw new Error(`Expected invalid for ${label}`);
      expect(typeof response.error, label).toBe('string');
      expect(response.error.length, label).toBeGreaterThan(0);
      expect(h.stored, label).toEqual(initial);
      expect(h.saved, label).toHaveLength(0);
      for (const mock of [
        h.mocks.saveState,
        h.mocks.newId,
        h.mocks.setBadge,
        h.mocks.ensureOffscreen,
        h.mocks.runOffscreen,
        h.mocks.closeOffscreen,
        h.mocks.startDownload,
      ]) {
        expect(mock, label).not.toHaveBeenCalled();
      }
    }
  });

  it('stores a sanitized media copy that survives persisted-state normalization', async () => {
    const h = createHarness();
    const rawMedia = {
      ...MEDIA,
      variants: [
        {
          url: 'https://video.twimg.com/ext_tw_video/1/pu/vid/avc1/704x1248/high.mp4',
          bitrate: 1_000_000,
        },
      ],
    } as unknown as MediaItem;

    const response = await h.coordinator.startJob({
      statusId: '123',
      preset: 'match-source',
      media: rawMedia,
    });

    expect(response.ok).toBe(true);
    const storedJob = h.stored.jobs[0]!;
    expect(storedJob.media.variants).toEqual([
      {
        url: 'https://video.twimg.com/ext_tw_video/1/pu/vid/avc1/704x1248/high.mp4',
        bitrate: 1_000_000,
        contentType: 'video/mp4',
      },
    ]);
    expect(normalizeState(h.stored)).toEqual(h.stored);
  });

  it('accepts valid duplicate and over-cap variants and stores the sanitized capped copy', async () => {
    const h = createHarness();
    const rawVariants = Array.from({ length: 20 }, (_, index) => ({
      url: `https://video.twimg.com/v/${index + 1}.mp4`,
      bitrate: (index + 1) * 1000,
    }));
    rawVariants.push({ ...rawVariants[19]! });
    const rawMedia = { ...MEDIA, variants: rawVariants } as unknown as MediaItem;

    const response = await h.coordinator.startJob({
      statusId: '123',
      preset: 'match-source',
      media: rawMedia,
    });

    expect(response.ok).toBe(true);
    const storedVariants = h.stored.jobs[0]!.media.variants;
    expect(storedVariants).toHaveLength(16);
    expect(storedVariants.map(variant => variant.bitrate)).toEqual([
      20000, 19000, 18000, 17000, 16000, 15000, 14000, 13000,
      12000, 11000, 10000, 9000, 8000, 7000, 6000, 5000,
    ]);
    expect(new Set(storedVariants.map(variant => variant.url)).size).toBe(16);
    expect(normalizeState(h.stored)).toEqual(h.stored);
  });

  it('marks the job failed when ensureOffscreen rejects and closes offscreen best-effort', async () => {
    const initialJob = jobAt('queued', { id: 'job-1' });
    const h = createHarness(stateWith([]));
    h.mocks.newId.mockReturnValue(initialJob.id);
    h.mocks.ensureOffscreen.mockRejectedValueOnce(new Error('offscreen unavailable'));

    const response = expectStartFailed(
      await h.coordinator.startJob({ statusId: '123', preset: 'match-source', media: MEDIA }),
    );

    expect(response.error).toBe('offscreen unavailable');
    expect(response.job).toMatchObject({
      id: 'job-1',
      state: 'error',
      startedAt: FIXED_NOW,
      finishedAt: FIXED_NOW,
      updatedAt: FIXED_NOW,
      error: { code: 'start-failed', message: 'offscreen unavailable' },
    });
    expect(h.mocks.runOffscreen).not.toHaveBeenCalled();
    expect(h.badgeCalls()).toEqual(['busy', 'error']);
    expect(h.mocks.closeOffscreen).toHaveBeenCalledTimes(1);
    expect(h.lastSaved().jobs[0]).toEqual(response.job);
    // Earlier snapshots stay untouched.
    expect(h.saved[0]?.jobs[0]?.state).toBe('queued');
    expect(h.saved[1]?.jobs[0]?.state).toBe('fetching');
  });

  it('marks the job failed when runOffscreen returns ok:false or rejects', async () => {
    const cases: Array<{
      label: string;
      setup: (h: ReturnType<typeof createHarness>) => void;
      message: string;
    }> = [
      {
        label: 'ok:false',
        setup: h => h.mocks.runOffscreen.mockResolvedValueOnce({ ok: false, error: 'spawn failed' }),
        message: 'spawn failed',
      },
      {
        label: 'rejection',
        setup: h => h.mocks.runOffscreen.mockRejectedValueOnce(new Error('worker crashed')),
        message: 'worker crashed',
      },
    ];

    for (const { label, setup, message } of cases) {
      const h = createHarness();
      setup(h);

      const response = expectStartFailed(
        await h.coordinator.startJob({ statusId: '123', preset: 'match-source', media: MEDIA }),
      );

      expect(response.error, label).toBe(message);
      expect(response.job, label).toMatchObject({
        id: 'job-1',
        state: 'error',
        error: { code: 'start-failed', message },
        finishedAt: FIXED_NOW,
        updatedAt: FIXED_NOW,
      });
      expect(h.badgeCalls(), label).toEqual(['busy', 'error']);
      expect(h.mocks.closeOffscreen, label).toHaveBeenCalledTimes(1);
      expect(h.lastSaved().jobs[0], label).toEqual(response.job);
    }
  });

  it('still reports a failed start when closeOffscreen also rejects', async () => {
    const h = createHarness();
    h.mocks.ensureOffscreen.mockRejectedValueOnce(new Error('ensure failed'));
    h.mocks.closeOffscreen.mockRejectedValueOnce(new Error('close failed'));

    const response = expectStartFailed(
      await h.coordinator.startJob({ statusId: '123', preset: 'match-source', media: MEDIA }),
    );

    expect(response.error).toBe('ensure failed');
    expect(response.job).toMatchObject({ state: 'error', error: { code: 'start-failed' } });
    expect(h.badgeCalls()).toEqual(['busy', 'error']);
    expect(h.lastSaved().jobs[0]?.state).toBe('error');
  });

  it('replaces older terminal jobs when a failed start becomes the newest terminal job', async () => {
    const terminals = Array.from({ length: 10 }, (_, index) =>
      jobAt('done', { id: `done-${index}`, createdAt: 500 - index }),
    );
    const h = createHarness(stateWith(terminals));
    h.mocks.runOffscreen.mockResolvedValueOnce({ ok: false, error: 'boom' });

    await h.coordinator.startJob({ statusId: '123', preset: 'match-source', media: MEDIA });

    const jobs = h.lastSaved().jobs;
    expect(jobs.map(job => job.id)).toEqual(['job-1']);
    expect(jobs[0]?.state).toBe('error');
  });

  it('allows another start after the previous job failed to start', async () => {
    const h = createHarness();
    h.mocks.runOffscreen.mockResolvedValueOnce({ ok: false, error: 'first attempt failed' });

    const first = expectStartFailed(
      await h.coordinator.startJob({ statusId: '123', preset: 'match-source', media: MEDIA }),
    );
    const second = await h.coordinator.startJob({ statusId: '456', preset: 'compact', media: GIF_MEDIA });

    expect(first.job?.id).toBe('job-1');
    expect(second.ok).toBe(true);
    if (!second.ok) throw new Error('Expected ok response');
    expect(second.job.id).toBe('job-2');
    expect(second.job.state).toBe('fetching');
    expect(h.lastSaved().jobs.map(job => [job.id, job.state])).toEqual([
      ['job-2', 'fetching'],
      ['job-1', 'error'],
    ]);
  });

  it('serializes concurrent same-tick start calls so only one job is created', async () => {
    const h = createHarness();
    const baseLoad = h.mocks.loadState.getMockImplementation()!;
    const baseSave = h.mocks.saveState.getMockImplementation()!;
    h.mocks.loadState.mockImplementation(async () => {
      await Promise.resolve();
      return baseLoad();
    });
    h.mocks.saveState.mockImplementation(async state => {
      await Promise.resolve();
      return baseSave(state);
    });

    const responses = await Promise.all([
      h.coordinator.startJob({ statusId: '111', preset: 'match-source', media: MEDIA }),
      h.coordinator.startJob({ statusId: '222', preset: 'compact', media: GIF_MEDIA }),
    ]);

    const okResponses = responses.filter(response => response.ok);
    const busyResponses = responses.filter(response => !response.ok && response.code === 'busy');
    expect(okResponses).toHaveLength(1);
    expect(busyResponses).toHaveLength(1);
    const okResponse = okResponses[0];
    const busyResponse = busyResponses[0];
    if (!okResponse?.ok) throw new Error('Expected one ok response');
    if (!busyResponse || busyResponse.ok || busyResponse.code !== 'busy') {
      throw new Error('Expected one busy response');
    }

    expect(busyResponse.job.id).toBe(okResponse.job.id);
    expect(busyResponse.job).toEqual(okResponse.job);
    expect(busyResponse.error.length).toBeGreaterThan(0);
    expect(h.mocks.newId).toHaveBeenCalledTimes(1);
    expect(h.mocks.ensureOffscreen).toHaveBeenCalledTimes(1);
    expect(h.mocks.runOffscreen).toHaveBeenCalledTimes(1);
    expect(h.mocks.startDownload).not.toHaveBeenCalled();
    expect(h.saved).toHaveLength(2);
    expect(h.saved[0]?.jobs).toHaveLength(1);
    expect(h.saved[1]?.jobs).toHaveLength(1);
    expect(h.lastSaved().jobs).toHaveLength(1);
    expect(h.lastSaved().jobs[0]).toEqual(okResponse.job);
    expect(h.stored.jobs).toHaveLength(1);
    expect(h.stored.jobs[0]).toMatchObject({ id: 'job-1', state: 'fetching' });
  });
});

describe('setPreset', () => {
  it('persists a valid preset while leaving jobs unchanged', async () => {
    const done = jobAt('done', { id: 'done-1' });
    const initial = { version: 1 as const, lastPreset: 'match-source' as const, jobs: [done] };
    const h = createHarness(initial);

    await expect(h.coordinator.setPreset('compact')).resolves.toEqual({ ok: true });

    expect(h.saved).toHaveLength(1);
    expect(h.lastSaved()).toEqual({ version: 1, lastPreset: 'compact', jobs: [done] });
    expect(h.stored.lastPreset).toBe('compact');
    expect(h.mocks.setBadge).not.toHaveBeenCalled();
    expect(h.mocks.saveState).toHaveBeenCalledTimes(1);
  });

  it('rejects an invalid preset without loading or saving state', async () => {
    const initial = stateWith([jobAt('done', { id: 'done-1' })]);
    const h = createHarness(initial);

    const response = await h.coordinator.setPreset('turbo' as never);

    expect(response.ok).toBe(false);
    if (!response.ok) {
      expect(typeof response.error).toBe('string');
      expect(response.error.length).toBeGreaterThan(0);
    }
    expect(h.mocks.loadState).not.toHaveBeenCalled();
    expect(h.saved).toHaveLength(0);
    expect(h.stored).toEqual(initial);
  });
});

describe('handleProgress', () => {
  it('updates a non-terminal job through converting and optimizing without mutating snapshots', async () => {
    const job = jobAt('fetching', { id: 'job-1', startedAt: 1_500, updatedAt: 1_500 });
    const h = createHarness(stateWith([job]));
    h.setNow(2_000);

    await h.coordinator.handleProgress('job-1', 'converting');

    expect(h.saved).toHaveLength(1);
    expect(h.lastSaved().jobs[0]).toMatchObject({
      id: 'job-1',
      state: 'converting',
      createdAt: 1_000,
      startedAt: 1_500,
      updatedAt: 2_000,
    });

    h.advanceNow(50);
    await h.coordinator.handleProgress('job-1', 'optimizing');

    expect(h.saved).toHaveLength(2);
    expect(h.lastSaved().jobs[0]).toMatchObject({ state: 'optimizing', updatedAt: 2_050 });
    expect(h.saved[0]?.jobs[0]).toMatchObject({ state: 'converting', updatedAt: 2_000 });
    expect(h.mocks.setBadge).not.toHaveBeenCalled();
    expect(h.mocks.closeOffscreen).not.toHaveBeenCalled();
    expect(h.mocks.runOffscreen).not.toHaveBeenCalled();
    expect(h.mocks.startDownload).not.toHaveBeenCalled();
  });

  it('ignores progress for missing, terminal, saving jobs and unknown phases', async () => {
    const jobs = [
      jobAt('done', { id: 'done-job' }),
      jobAt('error', { id: 'error-job' }),
      jobAt('cancelled', { id: 'cancelled-job' }),
      jobAt('saving', { id: 'saving-job', downloadId: 77 }),
      jobAt('converting', { id: 'active-job' }),
    ];
    const initial = stateWith(jobs);
    const h = createHarness(initial);

    for (const jobId of ['missing-job', 'done-job', 'error-job', 'cancelled-job', 'saving-job']) {
      await h.coordinator.handleProgress(jobId, 'optimizing');
    }
    await h.coordinator.handleProgress('active-job', 'bogus' as never);

    expect(h.saved).toHaveLength(0);
    expect(h.stored).toEqual(initial);
    expect(h.mocks.loadState).toHaveBeenCalled();
    expect(h.mocks.setBadge).not.toHaveBeenCalled();
    expect(h.mocks.closeOffscreen).not.toHaveBeenCalled();
  });
});

describe('handleResult', () => {
  it('persists saving before download, persists downloadId before waiting, and marks done', async () => {
    const job = jobAt('optimizing', { id: 'job-1', startedAt: 1_500 });
    const h = createHarness(stateWith([job]));
    h.setNow(5_000);

    let atDownload: PersistedState | undefined;
    let atWait: PersistedState | undefined;
    h.mocks.startDownload.mockImplementation(async (_blobUrl: string, _filename: string) => {
      atDownload = structuredClone(h.lastSaved());
      return 77;
    });
    h.mocks.waitForDownload.mockImplementation(async (_downloadId: number) => {
      atWait = structuredClone(h.lastSaved());
      return { savedName: 'prygif-x.gif' };
    });

    await h.coordinator.handleResult('job-1', RESULT);

    // Before downloads.download, the saving state and result metadata are persisted.
    expect(atDownload?.jobs[0]).toMatchObject({
      id: 'job-1',
      state: 'saving',
      result: RESULT_METADATA,
      updatedAt: 5_000,
    });
    expect(atDownload?.jobs[0]).not.toHaveProperty('downloadId');
    // Before waiting, the returned downloadId is already persisted.
    expect(atWait?.jobs[0]).toMatchObject({
      id: 'job-1',
      state: 'saving',
      downloadId: 77,
      result: RESULT_METADATA,
    });

    expect(h.saved).toHaveLength(3);
    expect(h.saved[0]?.jobs[0]?.state).toBe('saving');
    expect(h.saved[0]?.jobs[0]).not.toHaveProperty('downloadId');
    expect(h.saved[1]?.jobs[0]).toMatchObject({ state: 'saving', downloadId: 77 });
    expect(h.saved[1]?.jobs[0]?.state).not.toBe('done');

    expect(h.stored.jobs[0]).toMatchObject({
      id: 'job-1',
      state: 'done',
      downloadId: 77,
      savedName: 'prygif-x.gif',
      result: RESULT_METADATA,
      createdAt: 1_000,
      startedAt: 1_500,
      finishedAt: 5_000,
      updatedAt: 5_000,
      filename: FIXED_FILENAME,
    });
    expect(h.stored.jobs[0]).not.toHaveProperty('error');
    expect(h.mocks.startDownload).toHaveBeenCalledTimes(1);
    expect(h.mocks.startDownload).toHaveBeenCalledWith(RESULT.blobUrl, FIXED_FILENAME);
    expect(h.mocks.waitForDownload).toHaveBeenCalledTimes(1);
    expect(h.mocks.waitForDownload).toHaveBeenCalledWith(77);
    expect(h.mocks.startDownload.mock.invocationCallOrder[0]).toBeLessThan(
      h.mocks.waitForDownload.mock.invocationCallOrder[0]!,
    );
    expect(h.mocks.closeOffscreen).toHaveBeenCalledTimes(1);
    expect(h.badgeCalls()).toEqual(['done']);
    expect(h.mocks.ensureOffscreen).not.toHaveBeenCalled();
    expect(h.mocks.showDownload).not.toHaveBeenCalled();
  });

  it('ignores results for missing and terminal jobs', async () => {
    const jobs = [
      jobAt('done', { id: 'done-job' }),
      jobAt('error', { id: 'error-job' }),
      jobAt('cancelled', { id: 'cancelled-job' }),
    ];
    const initial = stateWith(jobs);
    const h = createHarness(initial);

    for (const jobId of ['missing-job', 'done-job', 'error-job', 'cancelled-job']) {
      await h.coordinator.handleResult(jobId, RESULT);
    }

    expect(h.saved).toHaveLength(0);
    expect(h.stored).toEqual(initial);
    expect(h.mocks.startDownload).not.toHaveBeenCalled();
    expect(h.mocks.waitForDownload).not.toHaveBeenCalled();
    expect(h.mocks.closeOffscreen).not.toHaveBeenCalled();
    expect(h.mocks.setBadge).not.toHaveBeenCalled();
  });

  it('calls startDownload only once when a duplicate result arrives while waiting', async () => {
    const h = createHarness(stateWith([jobAt('optimizing', { id: 'job-1' })]));
    const wait = deferred<{ savedName?: string }>();
    h.mocks.waitForDownload.mockReturnValueOnce(wait.promise);

    const first = h.coordinator.handleResult('job-1', RESULT);
    await until(() => h.mocks.waitForDownload.mock.calls.length === 1);
    const savesBeforeDuplicate = h.saved.length;

    await h.coordinator.handleResult('job-1', RESULT);

    expect(h.mocks.startDownload).toHaveBeenCalledTimes(1);
    expect(h.mocks.waitForDownload).toHaveBeenCalledTimes(1);
    expect(h.saved).toHaveLength(savesBeforeDuplicate);
    expect(h.stored.jobs[0]?.state).toBe('saving');

    wait.resolve({ savedName: 'prygif-x.gif' });
    await first;

    expect(h.stored.jobs[0]).toMatchObject({
      state: 'done',
      downloadId: 77,
      savedName: 'prygif-x.gif',
      finishedAt: FIXED_NOW,
    });
    expect(h.mocks.startDownload).toHaveBeenCalledTimes(1);
    expect(h.mocks.closeOffscreen).toHaveBeenCalledTimes(1);
    expect(h.badgeCalls()).toEqual(['done']);
  });

  it('calls startDownload only once for concurrent immediate duplicates and ignores repeats after done', async () => {
    const h = createHarness(stateWith([jobAt('optimizing', { id: 'job-1' })]));

    await Promise.all([
      h.coordinator.handleResult('job-1', RESULT),
      h.coordinator.handleResult('job-1', RESULT),
      h.coordinator.handleResult('job-1', RESULT),
    ]);

    expect(h.mocks.startDownload).toHaveBeenCalledTimes(1);
    expect(h.mocks.waitForDownload).toHaveBeenCalledTimes(1);
    expect(h.saved).toHaveLength(3);
    expect(h.stored.jobs[0]).toMatchObject({ state: 'done', downloadId: 77, savedName: 'prygif-x.gif' });
    expect(h.badgeCalls()).toEqual(['done']);

    await h.coordinator.handleResult('job-1', RESULT);

    expect(h.mocks.startDownload).toHaveBeenCalledTimes(1);
    expect(h.mocks.waitForDownload).toHaveBeenCalledTimes(1);
    expect(h.saved).toHaveLength(3);
    expect(h.mocks.closeOffscreen).toHaveBeenCalledTimes(1);
  });

  it('resumes waiting for an existing downloadId without calling startDownload again', async () => {
    const saving = jobAt('saving', {
      id: 'job-1',
      downloadId: 55,
      result: RESULT_METADATA,
      startedAt: 1_500,
    });
    const h = createHarness(stateWith([saving]));
    h.setNow(7_000);

    await h.coordinator.handleResult('job-1', RESULT);

    expect(h.mocks.startDownload).not.toHaveBeenCalled();
    expect(h.mocks.waitForDownload).toHaveBeenCalledTimes(1);
    expect(h.mocks.waitForDownload).toHaveBeenCalledWith(55);
    expect(h.saved).toHaveLength(1);
    expect(h.mocks.closeOffscreen).toHaveBeenCalledTimes(1);
    expect(h.badgeCalls()).toEqual(['done']);
    expect(h.stored.jobs[0]).toMatchObject({
      state: 'done',
      downloadId: 55,
      savedName: 'prygif-x.gif',
      result: RESULT_METADATA,
      finishedAt: 7_000,
      updatedAt: 7_000,
    });
  });

  it('marks save-failed when startDownload rejects and leaves the saved snapshot intact', async () => {
    const h = createHarness(stateWith([jobAt('optimizing', { id: 'job-1' })]));
    h.setNow(6_000);
    h.mocks.startDownload.mockRejectedValueOnce(new Error('disk full'));

    await h.coordinator.handleResult('job-1', RESULT);

    expect(h.mocks.waitForDownload).not.toHaveBeenCalled();
    expect(h.saved).toHaveLength(2);
    expect(h.saved[0]?.jobs[0]).toMatchObject({ state: 'saving', result: RESULT_METADATA });
    expect(h.saved[0]?.jobs[0]).not.toHaveProperty('downloadId');
    expect(h.saved[0]?.jobs[0]).not.toHaveProperty('error');

    const failed = h.stored.jobs[0];
    expect(failed).toMatchObject({
      id: 'job-1',
      state: 'error',
      error: { code: 'save-failed', message: 'disk full' },
      result: RESULT_METADATA,
      finishedAt: 6_000,
      updatedAt: 6_000,
    });
    expect(failed).not.toHaveProperty('downloadId');
    expect(h.mocks.closeOffscreen).toHaveBeenCalledTimes(1);
    expect(h.badgeCalls()).toEqual(['error']);

    await h.coordinator.handleResult('job-1', RESULT);
    expect(h.mocks.startDownload).toHaveBeenCalledTimes(1);
    expect(h.saved).toHaveLength(2);
  });

  it('marks save-failed when waitForDownload rejects and keeps download metadata', async () => {
    const h = createHarness(stateWith([jobAt('optimizing', { id: 'job-1' })]));
    h.setNow(8_000);
    h.mocks.waitForDownload.mockRejectedValueOnce(new Error('interrupted by browser'));

    await h.coordinator.handleResult('job-1', RESULT);

    expect(h.saved).toHaveLength(3);
    expect(h.saved[0]?.jobs[0]).toMatchObject({ state: 'saving' });
    expect(h.saved[0]?.jobs[0]).not.toHaveProperty('downloadId');
    expect(h.saved[1]?.jobs[0]).toMatchObject({ state: 'saving', downloadId: 77 });
    expect(h.saved[1]?.jobs[0]).not.toHaveProperty('error');

    expect(h.stored.jobs[0]).toMatchObject({
      id: 'job-1',
      state: 'error',
      downloadId: 77,
      result: RESULT_METADATA,
      error: { code: 'save-failed', message: 'interrupted by browser' },
      finishedAt: 8_000,
      updatedAt: 8_000,
    });
    expect(h.mocks.startDownload).toHaveBeenCalledTimes(1);
    expect(h.mocks.waitForDownload).toHaveBeenCalledWith(77);
    expect(h.mocks.closeOffscreen).toHaveBeenCalledTimes(1);
    expect(h.badgeCalls()).toEqual(['error']);

    await h.coordinator.handleResult('job-1', RESULT);
    expect(h.mocks.startDownload).toHaveBeenCalledTimes(1);
    expect(h.saved).toHaveLength(3);
  });

  it('uses a non-empty fallback message when a save rejection carries no message', async () => {
    const h = createHarness(stateWith([jobAt('optimizing', { id: 'job-1' })]));
    h.mocks.startDownload.mockRejectedValueOnce(new Error(''));

    await h.coordinator.handleResult('job-1', RESULT);

    const error = h.stored.jobs[0]?.error;
    expect(error?.code).toBe('save-failed');
    expect(typeof error?.message).toBe('string');
    expect(error?.message.length).toBeGreaterThan(0);
  });

  it('ignores closeOffscreen failures after a successful save', async () => {
    const h = createHarness(stateWith([jobAt('optimizing', { id: 'job-1' })]));
    h.mocks.closeOffscreen.mockRejectedValueOnce(new Error('already closed'));

    await expect(h.coordinator.handleResult('job-1', RESULT)).resolves.toBeUndefined();

    expect(h.stored.jobs[0]).toMatchObject({ state: 'done', downloadId: 77 });
    expect(h.badgeCalls()).toEqual(['done']);
  });

  it('starts the save flow from any non-terminal state other than saving', async () => {
    for (const state of ['queued', 'fetching', 'converting', 'optimizing'] as const) {
      const h = createHarness(stateWith([jobAt(state, { id: 'job-1' })]));

      await h.coordinator.handleResult('job-1', RESULT);

      expect(h.mocks.startDownload, state).toHaveBeenCalledTimes(1);
      expect(h.stored.jobs[0], state).toMatchObject({ state: 'done', downloadId: 77 });
    }
  });
});

describe('handleError', () => {
  it('records the provided error on a non-terminal job, badges error, and closes offscreen', async () => {
    const h = createHarness(stateWith([jobAt('optimizing', { id: 'job-1', startedAt: 1_500 })]));
    h.setNow(4_000);
    const error = { code: 'conversion-failed', message: 'boom' };

    await h.coordinator.handleError('job-1', error);

    expect(h.saved).toHaveLength(1);
    expect(h.stored.jobs[0]).toMatchObject({
      id: 'job-1',
      state: 'error',
      error: { code: 'conversion-failed', message: 'boom' },
      startedAt: 1_500,
      finishedAt: 4_000,
      updatedAt: 4_000,
    });
    expect(h.badgeCalls()).toEqual(['error']);
    expect(h.mocks.closeOffscreen).toHaveBeenCalledTimes(1);
    expect(h.mocks.startDownload).not.toHaveBeenCalled();
    expect(h.mocks.waitForDownload).not.toHaveBeenCalled();
    expect(h.mocks.runOffscreen).not.toHaveBeenCalled();
  });

  it('ignores errors for missing, terminal, and saving jobs', async () => {
    const jobs = [
      jobAt('done', { id: 'done-job' }),
      jobAt('error', { id: 'error-job', error: { code: 'old', message: 'old error' } }),
      jobAt('cancelled', { id: 'cancelled-job' }),
      jobAt('saving', { id: 'saving-job', downloadId: 77 }),
    ];
    const initial = stateWith(jobs);
    const h = createHarness(initial);
    const error = { code: 'conversion-failed', message: 'boom' };

    for (const jobId of ['missing-job', 'done-job', 'error-job', 'cancelled-job', 'saving-job']) {
      await h.coordinator.handleError(jobId, error);
    }

    expect(h.saved).toHaveLength(0);
    expect(h.stored).toEqual(initial);
    expect(h.mocks.setBadge).not.toHaveBeenCalled();
    expect(h.mocks.closeOffscreen).not.toHaveBeenCalled();

    // A late error for a job whose result is already being saved is ignored.
    const saving = createHarness(stateWith([jobAt('optimizing', { id: 'job-1' })]));
    const wait = deferred<{ savedName?: string }>();
    saving.mocks.waitForDownload.mockReturnValueOnce(wait.promise);
    const resultPromise = saving.coordinator.handleResult('job-1', RESULT);
    await until(() => saving.mocks.waitForDownload.mock.calls.length === 1);
    const savedBefore = saving.saved.length;

    await saving.coordinator.handleError('job-1', error);

    expect(saving.saved).toHaveLength(savedBefore);
    expect(saving.stored.jobs[0]?.state).toBe('saving');
    expect(saving.badgeCalls()).toEqual([]);

    wait.resolve({ savedName: 'prygif-x.gif' });
    await resultPromise;
    expect(saving.stored.jobs[0]).toMatchObject({
      state: 'done',
      savedName: 'prygif-x.gif',
      downloadId: 77,
    });
    expect(saving.badgeCalls()).toEqual(['done']);
    expect(saving.mocks.closeOffscreen).toHaveBeenCalledTimes(1);
  });

  it('ignores closeOffscreen failures when handling an error', async () => {
    const h = createHarness(stateWith([jobAt('fetching', { id: 'job-1' })]));
    h.mocks.closeOffscreen.mockRejectedValueOnce(new Error('already closed'));

    await expect(
      h.coordinator.handleError('job-1', { code: 'source-download-failed', message: 'fetch failed' }),
    ).resolves.toBeUndefined();

    expect(h.stored.jobs[0]).toMatchObject({
      state: 'error',
      error: { code: 'source-download-failed', message: 'fetch failed' },
    });
    expect(h.badgeCalls()).toEqual(['error']);
  });
});

describe('init', () => {
  it('delegates to reconcile', async () => {
    const h = createHarness();
    const reconcile = vi.spyOn(h.coordinator, 'reconcile').mockResolvedValue();

    await h.coordinator.init();

    expect(reconcile).toHaveBeenCalledTimes(1);
    expect(h.saved).toHaveLength(0);
    expect(h.mocks.setBadge).not.toHaveBeenCalled();
    expect(h.mocks.ensureOffscreen).not.toHaveBeenCalled();
  });
});

describe('conversion settings snapshots', () => {
  const cases: Array<[PresetId, ConversionSettings, ConversionSnapshot]> = [
    [
      'match-source',
      { lossy: 22, fpsCaps: { 'match-source': 24, balanced: 12, compact: 8 } },
      { maxShortSide: 1080, maxFps: 24, lossy: 22 },
    ],
    [
      'balanced',
      { lossy: 22, fpsCaps: { 'match-source': 24, balanced: 12, compact: 8 } },
      { maxShortSide: 720, maxFps: 12, lossy: 22 },
    ],
    [
      'compact',
      { lossy: 15, fpsCaps: { 'match-source': 30, balanced: 10, compact: null } },
      { maxShortSide: 480, maxFps: null, lossy: 15 },
    ],
  ];

  it.each(cases)(
    'startJob snapshots the current settings for %s',
    async (preset, settings, expected) => {
      const h = createHarness();
      h.setSettings(settings);

      const response = await h.coordinator.startJob({
        statusId: '1234567890',
        preset,
        media: MEDIA,
      });

      expect(response.ok).toBe(true);
      if (!response.ok) throw new Error('Expected ok response');
      expect(response.job.conversion).toEqual(expected);
      expect(h.mocks.runOffscreen.mock.calls[0]?.[0].conversion).toEqual(expected);
      expect(h.saved[0]?.jobs[0]?.conversion).toEqual(expected);
      expect(h.saved[1]?.jobs[0]?.conversion).toEqual(expected);
      expect(h.stored.jobs[0]?.conversion).toEqual(expected);
    },
  );

  it('saves valid settings and rejects invalid payloads without writing', async () => {
    const h = createHarness();
    const next: ConversionSettings = {
      lossy: 21,
      fpsCaps: { 'match-source': 30, balanced: null, compact: 10 },
    };

    await expect(h.coordinator.setSettings(next)).resolves.toEqual({ ok: true });
    expect(h.mocks.saveSettings).toHaveBeenCalledTimes(1);
    expect(h.mocks.saveSettings.mock.calls[0]?.[0]).toEqual(next);
    expect(h.mocks.saveSettings.mock.calls[0]?.[0]).not.toBe(next);
    expect(h.settings).toEqual(next);

    for (const bad of [
      null,
      undefined,
      { lossy: 14, fpsCaps: next.fpsCaps },
      { ...next, fpsCaps: { ...next.fpsCaps, compact: 17 } },
      { lossy: 30 },
    ]) {
      await expect(h.coordinator.setSettings(bad)).resolves.toEqual({
        ok: false,
        error: 'The settings are invalid.',
      });
    }
    expect(h.mocks.saveSettings).toHaveBeenCalledTimes(1);
    expect(h.settings).toEqual(next);
  });

  it('keeps an in-flight job snapshot when settings change and uses new values for the next job', async () => {
    const h = createHarness();
    h.setSettings({ lossy: 20, fpsCaps: { 'match-source': null, balanced: 12, compact: 10 } });

    const first = await h.coordinator.startJob({
      statusId: '1234567890',
      preset: 'balanced',
      media: MEDIA,
    });
    expect(first.ok).toBe(true);
    if (!first.ok) throw new Error('Expected ok response');
    const original = { maxShortSide: 720, maxFps: 12, lossy: 20 };
    expect(first.job.conversion).toEqual(original);

    const newer: ConversionSettings = {
      lossy: 27,
      fpsCaps: { 'match-source': 24, balanced: null, compact: 8 },
    };
    await expect(h.coordinator.setSettings(newer)).resolves.toEqual({ ok: true });

    expect(h.stored.jobs.find(job => job.id === first.job.id)?.conversion).toEqual(original);
    expect(h.mocks.runOffscreen.mock.calls[0]?.[0].conversion).toEqual(original);

    await expect(h.coordinator.cancelJob(first.job.id)).resolves.toEqual({ ok: true });
    const second = await h.coordinator.startJob({
      statusId: '1234567890',
      preset: 'balanced',
      media: GIF_MEDIA,
    });
    expect(second.ok).toBe(true);
    if (!second.ok) throw new Error('Expected ok response');
    expect(second.job.conversion).toEqual({ maxShortSide: 720, maxFps: null, lossy: 27 });
    expect(h.mocks.runOffscreen.mock.calls[1]?.[0].conversion).toEqual({
      maxShortSide: 720,
      maxFps: null,
      lossy: 27,
    });
  });

  it('serializes a pending settings save before snapshotting the next job', async () => {
    const h = createHarness();
    const gate = deferred<void>();
    const next: ConversionSettings = {
      lossy: 23,
      fpsCaps: { 'match-source': 30, balanced: 12, compact: 8 },
    };
    h.mocks.saveSettings.mockImplementationOnce(async (settings: ConversionSettings) => {
      await gate.promise;
      h.setSettings(settings);
    });

    const saving = h.coordinator.setSettings(next);
    const starting = h.coordinator.startJob({
      statusId: '1234567890',
      preset: 'compact',
      media: MEDIA,
    });
    await until(() => h.mocks.saveSettings.mock.calls.length === 1);
    await Promise.resolve();
    expect(h.mocks.runOffscreen).not.toHaveBeenCalled();

    gate.resolve();
    await expect(saving).resolves.toEqual({ ok: true });
    const started = await starting;
    expect(started.ok).toBe(true);
    if (!started.ok) throw new Error('Expected ok response');
    expect(started.job.conversion).toEqual({ maxShortSide: 480, maxFps: 8, lossy: 23 });
  });
});
