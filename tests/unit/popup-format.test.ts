import { describe, expect, it } from 'vitest';
import {
  LONG_CLIP_WARNING_MS,
  formatBytes,
  formatDuration,
  isGrabDisabled,
  shouldNudgeReconcile,
  type ExtractionViewState,
  type PopupPage,
  type PopupViewModel,
} from '../../lib/popup/view';
import { DEFAULT_SETTINGS } from '../../lib/settings';
import type { JobRecord, JobState, MediaItem } from '../../lib/types';

const STATUS_ID = '2137645386617749792';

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

function jobAt(state: JobState, overrides: Partial<JobRecord> = {}): JobRecord {
  return {
    id: 'job-1',
    schemaVersion: 1,
    statusId: STATUS_ID,
    preset: 'match-source',
    media: MEDIA,
    state,
    createdAt: 1000,
    updatedAt: 2000,
    filename: 'prygif-2026-12-31_14-05-32.gif',
    ...overrides,
  };
}

const PAGE: PopupPage = { supported: true, handle: 'liyohehe', statusId: STATUS_ID };

function ready(
  status: 'found' | 'no-media' | 'not-found' | 'hook-missing',
  media: MediaItem[] = [],
): ExtractionViewState {
  return { phase: 'ready', response: { ok: true, statusId: STATUS_ID, status, media } };
}

function foundView(overrides: Partial<PopupViewModel> = {}): PopupViewModel {
  return {
    page: PAGE,
    extraction: ready('found', [MEDIA]),
    selectedMediaIndex: 0,
    preset: 'match-source',
    settings: DEFAULT_SETTINGS,
    settingsOpen: false,
    settingsError: null,
    job: null,
    version: '1.2.3',
    actionError: null,
    starting: false,
    ...overrides,
  };
}

describe('formatBytes', () => {
  it('formats 1024-based sizes with the pinned precision', () => {
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(574_667)).toBe('561.2 KB');
    expect(formatBytes(31_129_902)).toBe('29.69 MB');
  });

  it('handles zero and unit boundaries', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(1023)).toBe('1023 B');
    expect(formatBytes(1024)).toBe('1.0 KB');
    expect(formatBytes(1024 * 1024)).toBe('1.00 MB');
    expect(formatBytes(609 * 1024 * 1024)).toBe('609.00 MB');
  });

  it('returns an em dash for negative or non-finite sizes', () => {
    expect(formatBytes(-1)).toBe('—');
    expect(formatBytes(Number.NaN)).toBe('—');
    expect(formatBytes(Number.POSITIVE_INFINITY)).toBe('—');
    expect(formatBytes(Number.NEGATIVE_INFINITY)).toBe('—');
  });
});

describe('formatDuration', () => {
  it('formats milliseconds as seconds with one decimal', () => {
    expect(formatDuration(4500)).toBe('4.5 s');
    expect(formatDuration(3500)).toBe('3.5 s');
    expect(formatDuration(60_000)).toBe('60.0 s');
    expect(formatDuration(60_001)).toBe('60.0 s');
    expect(formatDuration(125_000)).toBe('125.0 s');
  });

  it('returns null when the duration is unknown or invalid', () => {
    expect(formatDuration(undefined)).toBeNull();
    expect(formatDuration(Number.NaN)).toBeNull();
    expect(formatDuration(-1)).toBeNull();
    expect(formatDuration(Number.POSITIVE_INFINITY)).toBeNull();
  });
});

describe('LONG_CLIP_WARNING_MS', () => {
  it('is 60 seconds', () => {
    expect(LONG_CLIP_WARNING_MS).toBe(60_000);
  });
});

describe('shouldNudgeReconcile', () => {
  it('is true for every non-terminal job state', () => {
    expect(shouldNudgeReconcile(jobAt('queued'))).toBe(true);
    expect(shouldNudgeReconcile(jobAt('fetching'))).toBe(true);
    expect(shouldNudgeReconcile(jobAt('converting'))).toBe(true);
    expect(shouldNudgeReconcile(jobAt('optimizing'))).toBe(true);
    expect(shouldNudgeReconcile(jobAt('saving'))).toBe(true);
  });

  it('is false for terminal jobs and when there is no job', () => {
    expect(shouldNudgeReconcile(jobAt('done'))).toBe(false);
    expect(shouldNudgeReconcile(jobAt('error'))).toBe(false);
    expect(shouldNudgeReconcile(jobAt('cancelled'))).toBe(false);
    expect(shouldNudgeReconcile(null)).toBe(false);
  });
});

describe('isGrabDisabled', () => {
  it('allows a grab on a supported found post with a valid selection', () => {
    expect(isGrabDisabled(foundView())).toBe(false);
  });

  it('allows a grab while the latest job is terminal', () => {
    expect(isGrabDisabled(foundView({ job: jobAt('done') }))).toBe(false);
    expect(isGrabDisabled(foundView({ job: jobAt('error') }))).toBe(false);
    expect(isGrabDisabled(foundView({ job: jobAt('cancelled') }))).toBe(false);
  });

  it('disables a grab on unsupported pages and unready or unusable extraction results', () => {
    expect(isGrabDisabled(foundView({ page: { supported: false } }))).toBe(true);
    expect(isGrabDisabled(foundView({ extraction: { phase: 'loading' } }))).toBe(true);
    expect(isGrabDisabled(foundView({ extraction: { phase: 'error', message: 'boom' } }))).toBe(true);
    expect(isGrabDisabled(foundView({ extraction: { phase: 'ready', response: { ok: false, error: 'relay failed' } } }))).toBe(true);
    expect(isGrabDisabled(foundView({ extraction: ready('no-media') }))).toBe(true);
    expect(isGrabDisabled(foundView({ extraction: ready('not-found') }))).toBe(true);
    expect(isGrabDisabled(foundView({ extraction: ready('hook-missing') }))).toBe(true);
    expect(isGrabDisabled(foundView({ extraction: ready('found', []) }))).toBe(true);
  });

  it('disables a grab when the selected media index is missing or invalid', () => {
    expect(isGrabDisabled(foundView({ selectedMediaIndex: -1 }))).toBe(true);
    expect(isGrabDisabled(foundView({ selectedMediaIndex: 1 }))).toBe(true);
    expect(isGrabDisabled(foundView({ selectedMediaIndex: 0.5 }))).toBe(true);
    expect(isGrabDisabled(foundView({ selectedMediaIndex: Number.NaN }))).toBe(true);
    const twoItems = ready('found', [MEDIA, MEDIA]);
    expect(isGrabDisabled(foundView({ extraction: twoItems, selectedMediaIndex: 1 }))).toBe(false);
    expect(isGrabDisabled(foundView({ extraction: twoItems, selectedMediaIndex: 2 }))).toBe(true);
  });

  it('disables a grab while starting or while any non-terminal job is active', () => {
    expect(isGrabDisabled(foundView({ starting: true }))).toBe(true);
    expect(isGrabDisabled(foundView({ job: jobAt('queued') }))).toBe(true);
    expect(isGrabDisabled(foundView({ job: jobAt('fetching') }))).toBe(true);
    expect(isGrabDisabled(foundView({ job: jobAt('converting') }))).toBe(true);
    expect(isGrabDisabled(foundView({ job: jobAt('optimizing') }))).toBe(true);
    expect(isGrabDisabled(foundView({ job: jobAt('saving') }))).toBe(true);
  });
});
