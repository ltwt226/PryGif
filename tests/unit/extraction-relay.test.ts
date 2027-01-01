import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MediaItem } from '../../lib/types';
import {
  EXTRACT_WAIT_MS,
  HOOK_CHANNEL,
  HOOK_PING_TIMEOUT_MS,
} from '../../lib/extraction/protocol';
import { createExtractionRelay, type WindowBus } from '../../lib/extraction/relay';

type MessageListener = (event: MessageEvent) => void;

class FakeWindow implements WindowBus {
  readonly listeners = new Set<MessageListener>();
  readonly posted: Array<{ data: unknown; targetOrigin: string }> = [];

  postMessage(data: unknown, targetOrigin: string): void {
    this.posted.push({ data, targetOrigin });
  }

  addEventListener(_type: 'message', cb: MessageListener): void {
    this.listeners.add(cb);
  }

  removeEventListener(_type: 'message', cb: MessageListener): void {
    this.listeners.delete(cb);
  }

  /** Delivers a message event to every current listener, as the browser would. */
  emit(data: unknown, source: unknown = this): void {
    const event = { type: 'message', data, source } as MessageEvent;
    for (const listener of [...this.listeners]) listener(event);
  }

  postedOfKind(kind: string): Array<Record<string, unknown>> {
    return this.posted
      .map((entry) => entry.data)
      .filter(
        (data): data is Record<string, unknown> =>
          data !== null &&
          typeof data === 'object' &&
          (data as Record<string, unknown>).channel === HOOK_CHANNEL &&
          (data as Record<string, unknown>).kind === kind,
      );
  }

  lastRequestId(kind = 'ping'): string {
    const messages = this.postedOfKind(kind);
    const last = messages[messages.length - 1];
    if (!last || typeof last.requestId !== 'string') {
      throw new Error(`no ${kind} message posted`);
    }
    return last.requestId;
  }
}

const sampleItem: MediaItem = {
  id: 'm-1',
  kind: 'video',
  durationMs: 4200,
  width: 1280,
  height: 720,
  thumbnailUrl: 'https://pbs.twimg.com/media/thumb.jpg',
  variants: [
    {
      url: 'https://video.twimg.com/v/1280x720/a.mp4',
      bitrate: 2176000,
      width: 1280,
      height: 720,
      contentType: 'video/mp4',
    },
  ],
};

const sampleGif: MediaItem = {
  id: 'm-2',
  kind: 'animated_gif',
  width: 480,
  height: 382,
  variants: [
    {
      url: 'https://video.twimg.com/tweet_video/b.mp4',
      bitrate: 0,
      width: 480,
      height: 382,
      contentType: 'video/mp4',
    },
  ],
};

const diagnostics = { captureCount: 2, cacheKeys: ['100', '200'] };

function resultMessage(
  requestId: string,
  statusId: string,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    channel: HOOK_CHANNEL,
    kind: 'result',
    requestId,
    statusId,
    ...overrides,
  };
}

/** Drives ping -> pong -> query, returning the requestId in use. */
function answerPing(win: FakeWindow): string {
  const requestId = win.lastRequestId('ping');
  win.emit({ channel: HOOK_CHANNEL, kind: 'pong', requestId });
  return requestId;
}

function track<T>(promise: Promise<T>): { settled: () => boolean; promise: Promise<T> } {
  let settled = false;
  const tracked = promise.then((value) => {
    settled = true;
    return value;
  });
  return { settled: () => settled, promise: tracked };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('extraction relay defaults', () => {
  it('uses the agreed protocol constants', () => {
    expect(EXTRACT_WAIT_MS).toBe(5000);
    expect(HOOK_PING_TIMEOUT_MS).toBe(500);
    expect(HOOK_CHANNEL).toBe('prygif-page-hook');
  });
});

describe('createExtractionRelay', () => {
  it('reports hook-missing after the ping timeout without waiting for the query window', async () => {
    vi.useFakeTimers();
    const win = new FakeWindow();
    const relay = createExtractionRelay(win);

    const tracked = track(relay.query('1'));
    expect(win.posted).toHaveLength(1);
    expect(win.posted[0]!.data).toMatchObject({
      channel: HOOK_CHANNEL,
      kind: 'ping',
      requestId: expect.any(String),
    });

    await vi.advanceTimersByTimeAsync(HOOK_PING_TIMEOUT_MS - 1);
    expect(tracked.settled()).toBe(false);

    await vi.advanceTimersByTimeAsync(1);
    await expect(tracked.promise).resolves.toEqual({
      ok: true,
      statusId: '1',
      status: 'hook-missing',
      media: [],
    });
    expect(win.postedOfKind('query')).toHaveLength(0);
    expect(win.listeners.size).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('returns seen media immediately after a pong and forwards diagnostics', async () => {
    const win = new FakeWindow();
    const relay = createExtractionRelay(win);

    const pending = relay.query('100');
    const requestId = answerPing(win);

    const queries = win.postedOfKind('query');
    expect(queries).toHaveLength(1);
    expect(queries[0]).toMatchObject({
      channel: HOOK_CHANNEL,
      kind: 'query',
      requestId,
      statusId: '100',
    });

    win.emit(resultMessage(requestId, '100', {
      seen: true,
      media: [sampleItem],
      diagnostics,
    }));

    await expect(pending).resolves.toEqual({
      ok: true,
      statusId: '100',
      status: 'found',
      media: [sampleItem],
      diagnostics,
    });
    expect(win.listeners.size).toBe(0);
    expect(win.postedOfKind('cancel')).toHaveLength(0);
  });

  it('resolves a pending query when a late result arrives at 1200ms, well before the 5000ms wait', async () => {
    vi.useFakeTimers();
    const win = new FakeWindow();
    const relay = createExtractionRelay(win);

    const tracked = track(relay.query('150'));
    const requestId = answerPing(win);
    expect(win.postedOfKind('query')).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(1200);
    expect(tracked.settled()).toBe(false);

    win.emit(resultMessage(requestId, '150', {
      seen: true,
      media: [sampleItem, sampleGif],
      diagnostics,
    }));

    await expect(tracked.promise).resolves.toEqual({
      ok: true,
      statusId: '150',
      status: 'found',
      media: [sampleItem, sampleGif],
      diagnostics,
    });
    expect(win.postedOfKind('cancel')).toHaveLength(0);
    expect(win.listeners.size).toBe(0);
    expect(vi.getTimerCount()).toBe(0);

    // Further timer advancement must not produce a cancel after resolution.
    await vi.advanceTimersByTimeAsync(EXTRACT_WAIT_MS);
    expect(win.postedOfKind('cancel')).toHaveLength(0);
  });

  it('times out at waitMs with not-found and posts a cancel for the requestId', async () => {
    vi.useFakeTimers();
    const win = new FakeWindow();
    const relay = createExtractionRelay(win);

    const tracked = track(relay.query('200'));
    const requestId = answerPing(win);

    await vi.advanceTimersByTimeAsync(EXTRACT_WAIT_MS - 1);
    expect(tracked.settled()).toBe(false);

    await vi.advanceTimersByTimeAsync(1);
    await expect(tracked.promise).resolves.toEqual({
      ok: true,
      statusId: '200',
      status: 'not-found',
      media: [],
    });

    const cancels = win.postedOfKind('cancel');
    expect(cancels).toHaveLength(1);
    expect(cancels[0]).toMatchObject({
      channel: HOOK_CHANNEL,
      kind: 'cancel',
      requestId,
      statusId: '200',
    });
    expect(win.listeners.size).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('distinguishes a seen status with no usable media from not-found', async () => {
    const win = new FakeWindow();
    const relay = createExtractionRelay(win);

    const noMedia = relay.query('303');
    const noMediaRequest = answerPing(win);
    win.emit(resultMessage(noMediaRequest, '303', {
      seen: true,
      media: [],
      diagnostics,
    }));
    await expect(noMedia).resolves.toEqual({
      ok: true,
      statusId: '303',
      status: 'no-media',
      media: [],
      diagnostics,
    });

    const missing = relay.query('999');
    const missingRequest = answerPing(win);
    win.emit(resultMessage(missingRequest, '999', { seen: false, media: [] }));
    await expect(missing).resolves.toEqual({
      ok: true,
      statusId: '999',
      status: 'not-found',
      media: [],
    });
  });

  it('returns no media when a result says seen:false even if media was attached', async () => {
    const win = new FakeWindow();
    const relay = createExtractionRelay(win);

    const pending = relay.query('998');
    const requestId = answerPing(win);
    win.emit(resultMessage(requestId, '998', { seen: false, media: [sampleItem] }));

    await expect(pending).resolves.toEqual({
      ok: true,
      statusId: '998',
      status: 'not-found',
      media: [],
    });
  });

  it('drops malformed media items from untrusted result payloads', async () => {
    const win = new FakeWindow();
    const relay = createExtractionRelay(win);

    const pending = relay.query('350');
    const requestId = answerPing(win);
    const mixedVariantItem = {
      kind: 'video',
      variants: [
        { url: 'https://evil.example/evil.mp4', bitrate: 999, contentType: 'video/mp4' },
        { url: 'https://video.twimg.com/v/ok.mp4', bitrate: 12, contentType: 'video/mp4' },
      ],
    };
    win.emit(resultMessage(requestId, '350', {
      seen: true,
      media: [
        null,
        'nope',
        { kind: 'photo', variants: [{ url: 'https://video.twimg.com/v/a.mp4', bitrate: 1, contentType: 'video/mp4' }] },
        { kind: 'video', variants: [] },
        { kind: 'video', variants: 'nope' },
        { kind: 'video', variants: [{ url: 'https://evil.example/a.mp4', bitrate: 1, contentType: 'video/mp4' }] },
        { kind: 'video', variants: [{ url: 'https://video.twimg.com/v/a.mp4', bitrate: -1, contentType: 'video/mp4' }] },
        { kind: 'video', variants: [{ url: 'https://video.twimg.com/v/a.mp4', bitrate: 1, contentType: 'video/webm' }] },
        { kind: 'video', variants: [{ url: 'https://video.twimg.com/v/a.mp4', bitrate: 1, contentType: 'video/mp4' }], width: 0 },
        { kind: 'video', variants: [{ url: 'https://video.twimg.com/v/a.mp4', bitrate: 1, contentType: 'video/mp4' }], durationMs: Number.NaN },
        { kind: 'video', variants: [{ url: 'https://video.twimg.com/v/a.mp4', bitrate: 1, contentType: 'video/mp4' }], thumbnailUrl: 'https://evil.example/t.jpg' },
        { kind: 'video', variants: [{ url: 'https://video.twimg.com/v/a.mp4', bitrate: 1, contentType: 'video/mp4' }], id: 7 },
        mixedVariantItem,
        sampleItem,
      ],
    }));

    await expect(pending).resolves.toEqual({
      ok: true,
      statusId: '350',
      status: 'found',
      media: [
        { kind: 'video', variants: [{ url: 'https://video.twimg.com/v/ok.mp4', bitrate: 12, contentType: 'video/mp4' }] },
        sampleItem,
      ],
    });
  });

  it('reports no-media when a seen status has only malformed media items', async () => {
    const win = new FakeWindow();
    const relay = createExtractionRelay(win);

    const pending = relay.query('351');
    const requestId = answerPing(win);
    win.emit(resultMessage(requestId, '351', {
      seen: true,
      media: [{ kind: 'video', variants: [] }, null, { kind: 'animated_gif' }],
    }));

    await expect(pending).resolves.toEqual({
      ok: true,
      statusId: '351',
      status: 'no-media',
      media: [],
    });
  });

  it('ignores malformed and foreign messages', async () => {
    vi.useFakeTimers();
    const win = new FakeWindow();
    const relay = createExtractionRelay(win);

    const tracked = track(relay.query('400'));
    const requestId = win.lastRequestId('ping');

    // Wrong source, wrong channel, wrong requestId, wrong kinds, garbage payloads.
    win.emit({ channel: HOOK_CHANNEL, kind: 'pong', requestId }, {});
    win.emit({ channel: HOOK_CHANNEL, kind: 'pong', requestId }, null);
    win.emit({ channel: 'other-channel', kind: 'pong', requestId });
    win.emit({ channel: HOOK_CHANNEL, kind: 'pong', requestId: 'other' });
    win.emit({ channel: HOOK_CHANNEL, kind: 'result', requestId, statusId: '400', seen: true, media: [sampleItem] });
    win.emit({ channel: HOOK_CHANNEL, kind: 'query', requestId });
    win.emit({ channel: HOOK_CHANNEL, kind: 'cancel', requestId });
    win.emit(null);
    win.emit(undefined);
    win.emit('pong');
    win.emit(42);
    win.emit([]);
    win.emit({});
    win.emit({ channel: HOOK_CHANNEL, kind: 'pong', requestId: 7 });

    await vi.advanceTimersByTimeAsync(HOOK_PING_TIMEOUT_MS - 1);
    expect(tracked.settled()).toBe(false);
    expect(win.postedOfKind('query')).toHaveLength(0);

    // The real pong arrives just before the ping timeout and advances to the
    // query phase.
    win.emit({ channel: HOOK_CHANNEL, kind: 'pong', requestId });
    const query = win.postedOfKind('query');
    expect(query).toHaveLength(1);
    expect(query[0]).toMatchObject({ requestId, statusId: '400' });

    // Foreign-source and wrong-request results are ignored in the query phase.
    win.emit(resultMessage(requestId, '400', { seen: true, media: [sampleItem] }), {});
    win.emit(resultMessage('someone-else', '400', { seen: true, media: [sampleItem] }));
    win.emit({ channel: HOOK_CHANNEL, kind: 'pong', requestId });
    win.emit(null);
    win.emit({ channel: HOOK_CHANNEL, kind: 'result', requestId, seen: true, media: 'nope' });
    win.emit({ channel: HOOK_CHANNEL, kind: 'result', requestId, seen: 'yes', media: [] });
    win.emit({ channel: HOOK_CHANNEL, kind: 'result', requestId, statusId: '400', seen: true });
    await vi.advanceTimersByTimeAsync(EXTRACT_WAIT_MS - 1);
    expect(tracked.settled()).toBe(false);

    win.emit(resultMessage(requestId, '400', { seen: true, media: [sampleItem] }));
    await expect(tracked.promise).resolves.toMatchObject({
      ok: true,
      statusId: '400',
      status: 'found',
      media: [sampleItem],
    });
  });

  it('tracks concurrent queries with distinct request IDs', async () => {
    const win = new FakeWindow();
    const relay = createExtractionRelay(win);

    const first = relay.query('501');
    const second = relay.query('502');
    const pings = win.postedOfKind('ping');
    expect(pings).toHaveLength(2);
    const firstId = pings[0]!.requestId as string;
    const secondId = pings[1]!.requestId as string;
    expect(firstId).not.toBe(secondId);

    win.emit({ channel: HOOK_CHANNEL, kind: 'pong', requestId: firstId });
    win.emit({ channel: HOOK_CHANNEL, kind: 'pong', requestId: secondId });
    const queries = win.postedOfKind('query');
    expect(queries).toHaveLength(2);
    expect(queries.map((q) => [q.requestId, q.statusId])).toEqual([
      [firstId, '501'],
      [secondId, '502'],
    ]);

    win.emit(resultMessage(secondId, '502', { seen: true, media: [sampleGif] }));
    await expect(second).resolves.toMatchObject({ status: 'found', statusId: '502', media: [sampleGif] });

    const firstTracked = track(first);
    await Promise.resolve();
    expect(firstTracked.settled()).toBe(false);
    win.emit(resultMessage(firstId, '501', { seen: true, media: [] }));
    await expect(firstTracked.promise).resolves.toMatchObject({ status: 'no-media', statusId: '501', media: [] });
  });

  it('honors custom waitMs and pingMs options', async () => {
    vi.useFakeTimers();
    const win = new FakeWindow();
    const relay = createExtractionRelay(win, { waitMs: 100, pingMs: 20 });

    const tracked = track(relay.query('600'));
    await vi.advanceTimersByTimeAsync(20);
    await expect(tracked.promise).resolves.toMatchObject({ status: 'hook-missing' });

    const win2 = new FakeWindow();
    const relay2 = createExtractionRelay(win2, { waitMs: 100, pingMs: 20 });
    const tracked2 = track(relay2.query('601'));
    answerPing(win2);
    await vi.advanceTimersByTimeAsync(99);
    expect(tracked2.settled()).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await expect(tracked2.promise).resolves.toMatchObject({ status: 'not-found' });
    expect(win2.postedOfKind('cancel')).toHaveLength(1);
  });

  it('rejects an empty status id without touching the bus', async () => {
    const win = new FakeWindow();
    const relay = createExtractionRelay(win);
    const response = await relay.query('');
    expect(response.ok).toBe(false);
    expect(win.posted).toHaveLength(0);
    expect(win.listeners.size).toBe(0);
  });
});
