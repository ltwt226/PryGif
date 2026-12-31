import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import {
  MAX_TERMINAL_JOBS,
  STATE_STORAGE_KEY,
  canCancel,
  createDefaultState,
  createJobRecord,
  getActiveJob,
  getDisplayJob,
  isNonTerminal,
  isTerminalState,
  loadState,
  normalizeState,
  pickNextQueuedJob,
  pruneJobs,
  saveState,
} from '../../lib/jobs/state';
import type { JobRecord, JobState, MediaItem, PersistedState } from '../../lib/types';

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
      bitrate: 2176000,
      width: 704,
      height: 1248,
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

const ALL_STATES: JobState[] = [
  'queued',
  'fetching',
  'converting',
  'optimizing',
  'saving',
  'done',
  'error',
  'cancelled',
];

function jobAt(state: JobState, overrides: Partial<JobRecord> = {}): JobRecord {
  return {
    id: `job-${state}`,
    schemaVersion: 1,
    statusId: '123456789',
    preset: 'match-source',
    media: MEDIA,
    state,
    createdAt: 1_000,
    updatedAt: 1_000,
    filename: 'prygif-2026-12-31_14-05-32.gif',
    ...overrides,
  };
}

describe('constants and default state', () => {
  it('exposes the storage key and terminal job cap', () => {
    expect(STATE_STORAGE_KEY).toBe('prygif.state.v1');
    expect(MAX_TERMINAL_JOBS).toBe(1);
  });

  it('creates an empty default state', () => {
    expect(createDefaultState()).toEqual({ version: 1, lastPreset: 'match-source', jobs: [] });
  });

  it('returns fresh state objects', () => {
    const first = createDefaultState();
    first.jobs.push(jobAt('done'));
    first.lastPreset = 'compact';
    expect(createDefaultState()).toEqual({ version: 1, lastPreset: 'match-source', jobs: [] });
  });
});

describe('normalizeState', () => {
  it('falls back to defaults for non-object and wrong-version values', () => {
    for (const raw of [null, undefined, 'nope', 42, true, [], [{ version: 1 }]]) {
      expect(normalizeState(raw)).toEqual(createDefaultState());
    }
    expect(normalizeState({ version: 99, lastPreset: 'compact', jobs: [] })).toEqual(createDefaultState());
    expect(normalizeState({ version: '1', lastPreset: 'compact', jobs: [] })).toEqual(createDefaultState());
  });

  it('falls back to the default preset for an invalid lastPreset', () => {
    expect(normalizeState({ version: 1, lastPreset: 'turbo', jobs: [] }).lastPreset).toBe('match-source');
    expect(normalizeState({ version: 1, jobs: [] }).lastPreset).toBe('match-source');
    expect(normalizeState({ version: 1, lastPreset: 'compact', jobs: [] }).lastPreset).toBe('compact');
    expect(normalizeState({ version: 1, lastPreset: 'balanced', jobs: [] }).lastPreset).toBe('balanced');
  });

  it('treats a malformed jobs collection as empty while keeping valid fields', () => {
    expect(normalizeState({ version: 1, lastPreset: 'compact', jobs: 'nope' })).toEqual({
      version: 1,
      lastPreset: 'compact',
      jobs: [],
    });
    expect(normalizeState({ version: 1, lastPreset: 'compact', jobs: [{ garbage: true }] })).toEqual({
      version: 1,
      lastPreset: 'compact',
      jobs: [],
    });
  });

  it('keeps valid records including optional fields and states, keeping only the newest terminal job', () => {
    const done = jobAt('done', {
      id: 'done-job',
      preset: 'compact',
      startedAt: 1_000,
      finishedAt: 2_000,
      downloadId: 77,
      savedName: 'prygif-2026-12-31_14-05-32.gif',
      result: {
        bytes: 574667,
        outputWidth: 480,
        outputHeight: 851,
        rawGifBytes: 900000,
        durationSec: 4.5,
      },
    });
    const errored = jobAt('error', {
      id: 'error-job',
      error: { code: 'conversion-failed', message: 'boom' },
    });
    const gif = jobAt('saving', {
      id: 'gif-job',
      media: GIF_MEDIA,
      downloadId: 12,
      conversion: { maxShortSide: 480, maxFps: 15, lossy: 22 },
    });
    const raw = { version: 1, lastPreset: 'balanced', jobs: [done, errored, gif] };
    expect(normalizeState(raw)).toEqual({ version: 1, lastPreset: 'balanced', jobs: [done, gif] });
    expect(normalizeState({ version: 1, lastPreset: 'balanced', jobs: [errored] })).toEqual({
      version: 1,
      lastPreset: 'balanced',
      jobs: [errored],
    });
  });

  it('accepts legacy jobs without a conversion snapshot and keeps valid snapshots', () => {
    const legacy = jobAt('queued', { id: 'legacy' });
    const converted = jobAt('optimizing', {
      id: 'converted',
      conversion: { maxShortSide: 720, maxFps: 12, lossy: 22 },
    });
    expect(normalizeState({ version: 1, lastPreset: 'match-source', jobs: [legacy, converted] }).jobs).toEqual([
      legacy,
      converted,
    ]);
  });

  it('drops older terminal notifications on load instead of stacking them', () => {
    const newestDone = jobAt('done', { id: 'done-newest', createdAt: 3_000 });
    const olderError = jobAt('error', {
      id: 'error-older',
      createdAt: 2_000,
      error: { code: 'conversion-failed', message: 'boom' },
    });
    const active = jobAt('optimizing', { id: 'active' });
    const oldestCancelled = jobAt('cancelled', { id: 'cancelled-oldest', createdAt: 1_000 });
    const normalized = normalizeState({
      version: 1,
      lastPreset: 'balanced',
      jobs: [newestDone, olderError, active, oldestCancelled],
    });
    expect(normalized).toEqual({
      version: 1,
      lastPreset: 'balanced',
      jobs: [newestDone, active],
    });
  });

  it('drops invalid job records', () => {
    const valid = jobAt('done', { id: 'valid' });
    const invalid: unknown[] = [
      null,
      'job',
      {},
      { ...valid, id: '' },
      { ...valid, id: 7 },
      { ...valid, schemaVersion: 2 },
      { ...valid, schemaVersion: undefined },
      { ...valid, statusId: '' },
      { ...valid, statusId: 123456789 },
      { ...valid, preset: 'turbo' },
      { ...valid, state: 'paused' },
      { ...valid, filename: '' },
      { ...valid, createdAt: 'yesterday' },
      { ...valid, updatedAt: Number.NaN },
      { ...valid, startedAt: 'later' },
      { ...valid, finishedAt: Number.POSITIVE_INFINITY },
      { ...valid, downloadId: '77' },
      { ...valid, savedName: 7 },
      { ...valid, conversion: null },
      { ...valid, conversion: 'fast' },
      { ...valid, conversion: [] },
      { ...valid, conversion: { maxShortSide: 0, maxFps: null, lossy: 30 } },
      { ...valid, conversion: { maxShortSide: 480, maxFps: 17, lossy: 30 } },
      { ...valid, conversion: { maxShortSide: 480, maxFps: 15, lossy: 14 } },
      { ...valid, conversion: { maxShortSide: 480, maxFps: 15 } },
      { ...valid, error: { code: 'save-failed' } },
      { ...valid, error: 'boom' },
      { ...valid, result: { bytes: 'big' } },
      { ...valid, result: { bytes: -1 } },
      { ...valid, result: { bytes: 10, outputWidth: 0 } },
      { ...valid, media: null },
      { ...valid, media: { ...MEDIA, kind: 'photo' } },
      { ...valid, media: { ...MEDIA, variants: 'none' } },
      { ...valid, media: { ...MEDIA, variants: [] } },
      { ...valid, media: { ...MEDIA, variants: [null] } },
      { ...valid, media: { ...MEDIA, variants: [{ ...MEDIA.variants[0], contentType: 'video/webm' }] } },
      { ...valid, media: { ...MEDIA, variants: [{ ...MEDIA.variants[0], url: '' }] } },
      { ...valid, media: { ...MEDIA, variants: [{ ...MEDIA.variants[0], bitrate: -1 }] } },
      { ...valid, media: { ...MEDIA, variants: [{ ...MEDIA.variants[0], width: 0 }] } },
      { ...valid, media: { ...MEDIA, durationMs: -1 } },
      { ...valid, media: { ...MEDIA, width: 0 } },
      { ...valid, media: { ...MEDIA, thumbnailUrl: 5 } },
    ];
    for (const [index, bad] of invalid.entries()) {
      expect(
        normalizeState({ version: 1, lastPreset: 'compact', jobs: [bad, valid] }),
        `invalid job entry #${index}`,
      ).toEqual({ version: 1, lastPreset: 'compact', jobs: [valid] });
    }
  });

  it('keeps only the newest terminal job while keeping active jobs in order', () => {
    const active = jobAt('optimizing', { id: 'active' });
    const terminals = Array.from({ length: 12 }, (_, index) =>
      jobAt('done', { id: `done-${index}`, createdAt: 1_000 - index }),
    );
    const normalized = normalizeState({
      version: 1,
      lastPreset: 'match-source',
      jobs: [...terminals.slice(0, 5), active, ...terminals.slice(5)],
    });
    expect(normalized.jobs.map(job => job.id)).toEqual([terminals[0]!.id, 'active']);
  });
});

describe('pruneJobs', () => {
  it('keeps all non-terminal jobs and only the newest terminal job in order', () => {
    const terminals = Array.from({ length: 12 }, (_, index) =>
      jobAt(index % 3 === 0 ? 'error' : index % 3 === 1 ? 'cancelled' : 'done', {
        id: `terminal-${index}`,
        createdAt: 2_000 - index,
      }),
    );
    const optimizing = jobAt('optimizing', { id: 'active-optimizing' });
    const jobs = [...terminals.slice(0, 6), optimizing, ...terminals.slice(6)];
    const pruned = pruneJobs(jobs);
    expect(pruned.map(job => job.id)).toEqual([terminals[0]!.id, 'active-optimizing']);
    expect(pruned.filter(job => isNonTerminal(job.state))).toEqual([optimizing]);
    expect(jobs).toHaveLength(13);
  });

  it('keeps every non-terminal job regardless of count', () => {
    const active = [
      jobAt('queued', { id: 'queued' }),
      jobAt('fetching', { id: 'fetching' }),
      jobAt('converting', { id: 'converting' }),
      jobAt('optimizing', { id: 'optimizing' }),
      jobAt('saving', { id: 'saving' }),
    ];
    const terminals = Array.from({ length: 11 }, (_, index) => jobAt('done', { id: `done-${index}` }));
    const pruned = pruneJobs([...terminals.slice(0, 3), ...active, ...terminals.slice(3)]);
    expect(pruned).toHaveLength(6);
    expect(pruned.map(job => job.id)).toEqual(['done-0', ...active.map(job => job.id)]);
    expect(pruned.filter(job => isNonTerminal(job.state)).map(job => job.id)).toEqual(
      active.map(job => job.id),
    );
    expect(pruned.filter(job => isTerminalState(job.state))).toHaveLength(1);
  });

  it('leaves empty and single-terminal lists unchanged, and drops older terminal jobs', () => {
    const ten = Array.from({ length: 10 }, (_, index) => jobAt('done', { id: `done-${index}` }));
    expect(pruneJobs([])).toEqual([]);
    expect(pruneJobs([ten[0]!])).toEqual([ten[0]!]);
    expect(pruneJobs(ten)).toEqual([ten[0]!]);
  });
});

describe('state predicates', () => {
  it('classifies terminal and non-terminal states', () => {
    const terminal = new Set<JobState>(['done', 'error', 'cancelled']);
    for (const state of ALL_STATES) {
      expect(isTerminalState(state)).toBe(terminal.has(state));
      expect(isNonTerminal(state)).toBe(!terminal.has(state));
    }
    expect(isTerminalState('done')).toBe(true);
    expect(isTerminalState('optimizing')).toBe(false);
  });

  it('allows cancel only before saving starts', () => {
    const cancellable = new Set<JobState>(['queued', 'fetching', 'converting', 'optimizing']);
    for (const state of ALL_STATES) {
      expect(canCancel(jobAt(state))).toBe(cancellable.has(state));
    }
    expect(canCancel(jobAt('queued'))).toBe(true);
    expect(canCancel(jobAt('optimizing'))).toBe(true);
    expect(canCancel(jobAt('saving'))).toBe(false);
    expect(canCancel(jobAt('cancelled'))).toBe(false);
  });
});

describe('createJobRecord', () => {
  it('creates a queued record with copied inputs and no result fields', () => {
    const now = 1_700_000_000_000;
    const conversion = { maxShortSide: 480, maxFps: 15, lossy: 22 };
    const created = createJobRecord({
      id: 'job-42',
      statusId: '123456789',
      preset: 'compact',
      conversion,
      media: MEDIA,
      filename: 'prygif-2026-12-31_14-05-32.gif',
      now,
    });
    expect(created).toEqual({
      id: 'job-42',
      schemaVersion: 1,
      statusId: '123456789',
      preset: 'compact',
      conversion,
      media: MEDIA,
      state: 'queued',
      createdAt: now,
      updatedAt: now,
      filename: 'prygif-2026-12-31_14-05-32.gif',
    });
    expect(created.conversion).toEqual(conversion);
    expect(created.conversion).not.toBe(conversion);
    for (const absent of ['startedAt', 'finishedAt', 'downloadId', 'savedName', 'result', 'error']) {
      expect(created).not.toHaveProperty(absent);
    }
    expect(created.media).toEqual(MEDIA);
    expect(normalizeState({ version: 1, lastPreset: 'compact', jobs: [created] }).jobs).toEqual([created]);
  });
});

describe('job selectors', () => {
  it('finds the active non-terminal job', () => {
    const done = jobAt('done', { id: 'done' });
    const optimizing = jobAt('optimizing', { id: 'optimizing' });
    const queued = jobAt('queued', { id: 'queued' });
    expect(getActiveJob([])).toBeNull();
    expect(getActiveJob([done, jobAt('error'), jobAt('cancelled')])).toBeNull();
    expect(getActiveJob([done, optimizing, queued])).toBe(optimizing);
    expect(getActiveJob([queued])).toBe(queued);
  });

  it('prefers the executing job over a queued job regardless of record order', () => {
    const executing = jobAt('optimizing', { id: 'executing' });
    const queuedNewer = jobAt('queued', { id: 'queued-newer' });
    const queuedOlder = jobAt('queued', { id: 'queued-older' });
    expect(getActiveJob([queuedNewer, executing, queuedOlder])).toBe(executing);
    expect(getActiveJob([executing, queuedNewer])).toBe(executing);
    expect(getActiveJob([queuedNewer, queuedOlder])).toBe(queuedNewer);
  });

  it('shows the active job if any, otherwise the newest job', () => {
    const doneNewest = jobAt('done', { id: 'done-newest' });
    const errorOlder = jobAt('error', { id: 'error-older' });
    const optimizing = jobAt('optimizing', { id: 'optimizing' });
    expect(getDisplayJob([])).toBeNull();
    expect(getDisplayJob([doneNewest, errorOlder])).toBe(doneNewest);
    expect(getDisplayJob([optimizing, doneNewest])).toBe(optimizing);
    expect(getDisplayJob([doneNewest, optimizing])).toBe(optimizing);
  });

  it('shows the executing job rather than a queued job when both exist', () => {
    const executing = jobAt('saving', { id: 'executing' });
    const queuedNewer = jobAt('queued', { id: 'queued-newer' });
    const done = jobAt('done', { id: 'done' });
    expect(getDisplayJob([queuedNewer, executing, done])).toBe(executing);
    expect(getDisplayJob([queuedNewer, executing])).toBe(executing);
  });

  it('picks the oldest queued job', () => {
    const queuedNewest = jobAt('queued', { id: 'queued-newest' });
    const queuedOldest = jobAt('queued', { id: 'queued-oldest' });
    const done = jobAt('done', { id: 'done' });
    const optimizing = jobAt('optimizing', { id: 'optimizing' });
    expect(pickNextQueuedJob([])).toBeNull();
    expect(pickNextQueuedJob([done, optimizing, jobAt('saving')])).toBeNull();
    expect(pickNextQueuedJob([queuedNewest, queuedOldest])).toBe(queuedOldest);
    expect(pickNextQueuedJob([optimizing, queuedOldest])).toBe(queuedOldest);
    expect(pickNextQueuedJob([queuedNewest, done, queuedOldest, optimizing])).toBe(queuedOldest);
  });
});

describe('persisted storage', () => {
  beforeEach(() => {
    fakeBrowser.reset();
  });

  afterEach(() => {
    fakeBrowser.reset();
  });

  it('loads defaults when nothing is stored', async () => {
    await expect(loadState()).resolves.toEqual(createDefaultState());
  });

  it('loads a valid stored state', async () => {
    await fakeBrowser.storage.local.set({
      [STATE_STORAGE_KEY]: { version: 1, lastPreset: 'balanced', jobs: [] },
    });
    expect(await loadState()).toEqual({ version: 1, lastPreset: 'balanced', jobs: [] });
  });

  it('normalizes corrupt stored state', async () => {
    const valid = jobAt('done', { id: 'valid' });
    await fakeBrowser.storage.local.set({
      [STATE_STORAGE_KEY]: {
        version: 1,
        lastPreset: 'turbo',
        jobs: [{ garbage: true }, valid],
      },
    });
    expect(await loadState()).toEqual({ version: 1, lastPreset: 'match-source', jobs: [valid] });
  });

  it('saves and round-trips state under the single storage key', async () => {
    const saved: PersistedState = {
      version: 1,
      lastPreset: 'compact',
      jobs: [
        jobAt('saving', {
          id: 'job-1',
          preset: 'compact',
          downloadId: 77,
          startedAt: 1_000,
        }),
        jobAt('done', {
          id: 'job-2',
          finishedAt: 2_000,
          savedName: 'prygif-2026-12-31_14-05-32.gif',
          result: { bytes: 1234 },
        }),
      ],
    };
    await saveState(saved);
    expect(await fakeBrowser.storage.local.get(null)).toEqual({ [STATE_STORAGE_KEY]: saved });
    expect(await loadState()).toEqual(saved);
  });
});
