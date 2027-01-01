import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  BADGE_DONE_CLEAR_MS,
  createBadgeController,
  getOffscreenProbe,
  isOffscreenStatus,
  waitForDownloadWith,
} from '../../lib/background/chrome';
import type { OffscreenStatus } from '../../lib/messages';

interface FakeClock {
  now(): number;
  wait(ms: number): Promise<void>;
}

function createClock(): FakeClock {
  let current = 1_000;
  return {
    now: () => current,
    wait: async (ms: number) => {
      current += ms;
    },
  };
}

function statusAt(state: 'idle' | 'running' | 'result-ready' | 'error'): OffscreenStatus {
  if (state === 'idle') return { state: 'idle' };
  if (state === 'running') return { state: 'running', jobId: 'job-1', phase: 'optimizing' };
  if (state === 'result-ready') {
    return {
      state: 'result-ready',
      jobId: 'job-1',
      result: {
        blobUrl: 'blob:x',
        bytes: 10,
        rawGifBytes: 20,
        outputWidth: 10,
        outputHeight: 10,
        durationSec: 1,
      },
    };
  }
  return {
    state: 'error',
    jobId: 'job-1',
    error: { code: 'conversion-failed', message: 'Could not convert this video.' },
  };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('isOffscreenStatus', () => {
  it('accepts idle, running, result-ready, and retained error statuses', () => {
    for (const state of ['idle', 'running', 'result-ready', 'error'] as const) {
      expect(isOffscreenStatus(statusAt(state))).toBe(true);
    }
  });

  it('rejects malformed statuses and malformed error payloads', () => {
    expect(isOffscreenStatus(null)).toBe(false);
    expect(isOffscreenStatus({})).toBe(false);
    expect(isOffscreenStatus({ state: 'running', jobId: 'job-1', phase: 'paused' })).toBe(false);
    expect(isOffscreenStatus({ state: 'result-ready', jobId: 'job-1', result: {} })).toBe(false);
    expect(isOffscreenStatus({ state: 'error', jobId: 'job-1' })).toBe(false);
    expect(isOffscreenStatus({ state: 'error', jobId: 'job-1', error: { code: 1, message: 'x' } })).toBe(false);
    expect(isOffscreenStatus({ state: 'error', error: { code: 'x', message: 'y' } })).toBe(false);
    expect(isOffscreenStatus({ state: 'unresponsive' })).toBe(false);
  });
});

describe('getOffscreenProbe', () => {
  it('returns null without querying when no document exists', async () => {
    const queryStatus = vi.fn(async () => statusAt('idle'));
    const probe = await getOffscreenProbe({
      hasDocument: async () => false,
      queryStatus,
      wait: async () => {},
    });
    expect(probe).toBeNull();
    expect(queryStatus).not.toHaveBeenCalled();
  });

  it('keeps retrying past four attempts for a slow booting document', async () => {
    const clock = createClock();
    let calls = 0;
    const ready = statusAt('running');
    const probe = await getOffscreenProbe({
      hasDocument: async () => true,
      queryStatus: async () => {
        calls += 1;
        return calls >= 6 ? ready : null;
      },
      now: clock.now,
      wait: clock.wait,
    });
    expect(probe).toEqual(ready);
    expect(calls).toBe(6);
  });

  it('reports an existing document that never answers as unresponsive, not idle', async () => {
    const clock = createClock();
    const queryStatus = vi.fn(async (): Promise<OffscreenStatus | null> => null);
    const probe = await getOffscreenProbe({
      hasDocument: async () => true,
      queryStatus,
      now: clock.now,
      wait: clock.wait,
    });
    expect(probe).toEqual({ state: 'unresponsive' });
    expect(queryStatus.mock.calls.length).toBeGreaterThan(4);
  });

  it('returns null when the document disappears during retries', async () => {
    const clock = createClock();
    let checks = 0;
    const probe = await getOffscreenProbe({
      hasDocument: async () => {
        checks += 1;
        return checks === 1;
      },
      queryStatus: async () => null,
      now: clock.now,
      wait: clock.wait,
    });
    expect(probe).toBeNull();
    expect(checks).toBe(2);
  });

  it('treats context query and status query exceptions as transient failures', async () => {
    const clock = createClock();
    let calls = 0;
    const ready = statusAt('idle');
    const probe = await getOffscreenProbe({
      hasDocument: async () => true,
      queryStatus: async () => {
        calls += 1;
        if (calls === 1) throw new Error('transient');
        return ready;
      },
      now: clock.now,
      wait: clock.wait,
    });
    expect(probe).toEqual(ready);
    expect(calls).toBe(2);

    let contextCalls = 0;
    const retried = await getOffscreenProbe({
      hasDocument: async () => {
        contextCalls += 1;
        if (contextCalls === 1) throw new Error('no contexts');
        return true;
      },
      queryStatus: async () => ready,
      now: clock.now,
      wait: clock.wait,
    });
    expect(retried).toEqual(ready);
    expect(contextCalls).toBe(2);

    const stuckClock = createClock();
    const neverResolves = await getOffscreenProbe({
      hasDocument: async () => {
        throw new Error('no contexts');
      },
      queryStatus: async () => ready,
      now: stuckClock.now,
      wait: stuckClock.wait,
    });
    expect(neverResolves).toEqual({ state: 'unresponsive' });
  });
});

describe('waitForDownloadWith', () => {
  it('returns the basename of a completed download', async () => {
    const result = await waitForDownloadWith({
      search: async () => [{ id: 7, state: 'complete', filename: 'C:\\Users\\me\\Downloads\\prygif-x.gif' }],
      downloadId: 7,
    });
    expect(result).toEqual({ savedName: 'prygif-x.gif' });
  });

  it('returns no savedName when the completed download has no filename', async () => {
    const result = await waitForDownloadWith({
      search: async () => [{ id: 7, state: 'complete', filename: '' }],
      downloadId: 7,
    });
    expect(result).toEqual({});
  });

  it('throws a plain error for interrupted downloads with and without a reason', async () => {
    await expect(
      waitForDownloadWith({
        search: async () => [{ id: 7, state: 'interrupted', error: 'NETWORK_FAILED' }],
        downloadId: 7,
      }),
    ).rejects.toThrow('The download was interrupted (NETWORK_FAILED).');
    await expect(
      waitForDownloadWith({
        search: async () => [{ id: 7, state: 'interrupted' }],
        downloadId: 7,
      }),
    ).rejects.toThrow('The download was interrupted.');
  });

  it('keeps polling while the download is in progress and times out after the budget', async () => {
    const clock = createClock();
    let polls = 0;
    const result = await waitForDownloadWith({
      search: async () => {
        polls += 1;
        return polls < 3
          ? [{ id: 7, state: 'in_progress' }]
          : [{ id: 7, state: 'complete', filename: '/tmp/out.gif' }];
      },
      downloadId: 7,
      now: clock.now,
      wait: clock.wait,
    });
    expect(result).toEqual({ savedName: 'out.gif' });
    expect(polls).toBe(3);

    const timeoutClock = createClock();
    await expect(
      waitForDownloadWith({
        search: async () => [{ id: 7, state: 'in_progress' }],
        downloadId: 7,
        now: timeoutClock.now,
        wait: timeoutClock.wait,
      }),
    ).rejects.toThrow('Timed out waiting for the GIF to finish saving.');
  });
});

describe('badge controller', () => {
  it('sets a done checkmark and clears it after the ~15 s timeout', async () => {
    vi.useFakeTimers();
    const setBadgeText = vi.fn(async (_details: { text: string }) => {});
    const setBadgeBackgroundColor = vi.fn(async (_details: { color: string }) => {});
    const badge = createBadgeController({ setBadgeText, setBadgeBackgroundColor });

    await badge.setBadge('done');

    expect(setBadgeBackgroundColor).toHaveBeenCalledWith({ color: '#1a8f4c' });
    expect(setBadgeText).toHaveBeenLastCalledWith({ text: '✓' });

    await vi.advanceTimersByTimeAsync(BADGE_DONE_CLEAR_MS - 1);
    expect(setBadgeText).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(setBadgeText).toHaveBeenLastCalledWith({ text: '' });
    expect(setBadgeText).toHaveBeenCalledTimes(2);
  });

  it('cancels a pending done clear when another badge state replaces it', async () => {
    vi.useFakeTimers();
    const setBadgeText = vi.fn(async (_details: { text: string }) => {});
    const badge = createBadgeController({ setBadgeText });

    await badge.setBadge('done');
    await vi.advanceTimersByTimeAsync(10_000);
    await badge.setBadge('error');
    await vi.advanceTimersByTimeAsync(30_000);

    expect(setBadgeText.mock.calls.map(([details]) => details.text)).toEqual(['✓', '!']);
    expect(vi.getTimerCount()).toBe(0);

    await badge.setBadge('idle');
    expect(setBadgeText).toHaveBeenLastCalledWith({ text: '' });
  });

  it('still shows the text when the color API rejects or is unavailable', async () => {
    vi.useFakeTimers();
    const setBadgeText = vi.fn(async (_details: { text: string }) => {});
    const badge = createBadgeController({
      setBadgeText,
      setBadgeBackgroundColor: async () => {
        throw new Error('color unsupported');
      },
    });

    await badge.setBadge('busy');
    expect(setBadgeText).toHaveBeenLastCalledWith({ text: '…' });
  });
});
