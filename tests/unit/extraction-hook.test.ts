import { createRequire } from 'node:module';
import { describe, expect, it, vi } from 'vitest';
import { installPageHook } from '../../lib/extraction/page-hook';
import { HOOK_CHANNEL, type HookMessage } from '../../lib/extraction/protocol';

const require = createRequire(import.meta.url);
const { JSDOM } = require('jsdom') as {
  JSDOM: new (html?: string, options?: { url?: string }) => { window: Window & typeof globalThis };
};

type PageWindow = Window & typeof globalThis;

function createPage(
  html = '<!doctype html><html><body></body></html>',
  url = 'https://x.com/fake/status/300',
): PageWindow {
  return new JSDOM(html, { url }).window;
}

function flush(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

/** Captures everything the hook posts to its own window via win.postMessage. */
function capturePosted(win: PageWindow): HookMessage[] {
  const messages: HookMessage[] = [];
  win.postMessage = ((data: unknown, _targetOrigin: string) => {
    if (data && typeof data === 'object' && (data as HookMessage).channel === HOOK_CHANNEL) {
      messages.push(data as HookMessage);
    }
  }) as typeof win.postMessage;
  return messages;
}

function sendToHook(win: PageWindow, data: unknown, source: unknown = win): void {
  const Ctor = (win as unknown as { MessageEvent: typeof MessageEvent }).MessageEvent;
  win.dispatchEvent(new Ctor('message', { data, source: source as MessageEventSource }));
}

function resultsFor(messages: HookMessage[], requestId: string): HookMessage[] {
  return messages.filter((m) => m.kind === 'result' && m.requestId === requestId);
}

function videoTweet(id: string) {
  return {
    rest_id: id,
    legacy: {
      full_text: `tweet ${id}`,
      extended_entities: {
        media: [
          {
            type: 'video',
            id_str: `m-${id}`,
            video_info: {
              duration_millis: 4000,
              variants: [
                { content_type: 'video/mp4', bitrate: 832000, url: `https://video.twimg.com/v/640x360/${id}.mp4` },
                { content_type: 'video/mp4', bitrate: 2176000, url: `https://video.twimg.com/v/1280x720/${id}.mp4` },
              ],
            },
            original_info: { width: 1280, height: 720 },
          },
        ],
      },
    },
  };
}

function photoTweet(id: string) {
  return {
    rest_id: id,
    legacy: {
      full_text: `photo ${id}`,
      extended_entities: {
        media: [{ type: 'photo', media_url_https: 'https://pbs.twimg.com/media/p.jpg' }],
      },
    },
  };
}

function jsonResponse(payload: unknown): Response {
  return {
    ok: true,
    status: 200,
    headers: { get: (name: string) => (name.toLowerCase() === 'content-type' ? 'application/json' : null) },
    clone: () => ({ json: () => Promise.resolve(payload) }),
  } as unknown as Response;
}

describe('installPageHook', () => {
  it('is idempotent and answers ping with a single pong', async () => {
    const win = createPage();
    const fetchMock = vi.fn(() => Promise.resolve(jsonResponse({})));
    win.fetch = fetchMock as unknown as typeof fetch;
    installPageHook(win);
    installPageHook(win);
    const posted = capturePosted(win);

    sendToHook(win, { channel: HOOK_CHANNEL, kind: 'ping', requestId: 'p-1' });
    await flush();

    expect(posted).toEqual([{ channel: HOOK_CHANNEL, kind: 'pong', requestId: 'p-1' }]);

    await win.fetch('https://x.com/i/api/graphql/test/TweetDetail');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('wraps fetch without altering its returned promise, response, or errors', async () => {
    const win = createPage();
    const originalResponse = jsonResponse({ data: { tweet: videoTweet('300') } });
    let resolveFetch!: (value: Response) => void;
    const pending = new Promise<Response>((resolve) => {
      resolveFetch = resolve;
    });
    const fetchMock = vi.fn(() => pending);
    win.fetch = fetchMock as unknown as typeof fetch;
    installPageHook(win);

    const returned = win.fetch('https://x.com/i/api/graphql/test/TweetDetail', { method: 'POST' });
    expect(returned).toBe(pending);
    expect(fetchMock).toHaveBeenCalledWith('https://x.com/i/api/graphql/test/TweetDetail', { method: 'POST' });

    resolveFetch(originalResponse);
    expect(await returned).toBe(originalResponse);

    const networkError = new Error('network down');
    const rejected = Promise.reject(networkError);
    fetchMock.mockReturnValueOnce(rejected);
    const returnedRejected = win.fetch('https://x.com/i/api/graphql/test/TweetDetail');
    expect(returnedRejected).toBe(rejected);
    await expect(returnedRejected).rejects.toBe(networkError);

    const syncError = new Error('sync boom');
    fetchMock.mockImplementationOnce(() => {
      throw syncError;
    });
    expect(() => win.fetch('https://x.com/i/api/graphql/test/TweetDetail')).toThrow(syncError);
  });

  it('ingests matching GraphQL fetch JSON and ignores unrelated or foreign URLs', async () => {
    const win = createPage();
    win.fetch = vi.fn(() => Promise.resolve(jsonResponse({ data: { tweet: videoTweet('300') } }))) as unknown as typeof fetch;
    const posted = capturePosted(win);
    installPageHook(win);

    // Non-matching path and cross-origin URL are not observed.
    await win.fetch('https://x.com/home');
    await win.fetch('https://evil.example/i/api/graphql/test/TweetDetail');
    await flush();

    sendToHook(win, { channel: HOOK_CHANNEL, kind: 'query', requestId: 'q-early', statusId: '300' });
    expect(resultsFor(posted, 'q-early')).toHaveLength(0);

    await win.fetch('https://x.com/i/api/graphql/test/TweetDetail');
    await flush();

    // The pending q-early query resolves when the status is finally ingested.
    const late = resultsFor(posted, 'q-early');
    expect(late).toHaveLength(1);
    expect(late[0]).toMatchObject({
      kind: 'result',
      requestId: 'q-early',
      statusId: '300',
      seen: true,
    });
    expect(late[0]!.media).toHaveLength(1);
    expect(late[0]!.media?.[0]?.variants.map((v) => v.bitrate)).toEqual([2176000, 832000]);
    expect(late[0]!.diagnostics?.captureCount).toBe(1);
    expect(late[0]!.diagnostics?.cacheKeys).toEqual(['300']);

    // A new query for the now-seen status replies immediately.
    sendToHook(win, { channel: HOOK_CHANNEL, kind: 'query', requestId: 'q-now', statusId: '300' });
    const now = resultsFor(posted, 'q-now');
    expect(now).toHaveLength(1);
    expect(now[0]).toMatchObject({ statusId: '300', seen: true });
    expect(now[0]!.media).toHaveLength(1);
  });

  it('observes X GraphQL fetches on api.x.com and rejects lookalike or non-X origins', async () => {
    const win = createPage();
    win.fetch = vi
      .fn(() => Promise.resolve(jsonResponse({ data: { tweet: videoTweet('321') } })))
      .mockName('fetch') as unknown as typeof fetch;
    const posted = capturePosted(win);
    installPageHook(win);

    sendToHook(win, { channel: HOOK_CHANNEL, kind: 'query', requestId: 'q-api', statusId: '321' });

    await win.fetch('https://api.x.com.evil.example/graphql/test/TweetDetail');
    await flush();
    expect(resultsFor(posted, 'q-api')).toHaveLength(0);

    await win.fetch('https://api.x.com/graphql/test/TweetDetail');
    await flush();
    const result = resultsFor(posted, 'q-api')[0];
    expect(result).toMatchObject({ statusId: '321', seen: true });
    expect(result?.media).toHaveLength(1);
  });

  it('does not observe api.x.com requests from a non-X page', async () => {
    const win = createPage(undefined, 'https://evil.example/');
    win.fetch = vi
      .fn(() => Promise.resolve(jsonResponse({ data: { tweet: videoTweet('654') } })))
      .mockName('fetch') as unknown as typeof fetch;
    const posted = capturePosted(win);
    installPageHook(win);

    await win.fetch('https://api.x.com/graphql/test/TweetDetail');
    await flush();
    sendToHook(win, { channel: HOOK_CHANNEL, kind: 'query', requestId: 'q-nonx', statusId: '654' });
    expect(resultsFor(posted, 'q-nonx')).toHaveLength(0);
  });

  it('distinguishes a seen photo-only status from an unseen status', async () => {
    const win = createPage();
    let payload: unknown = { data: { tweet: photoTweet('303') } };
    win.fetch = vi.fn(() => Promise.resolve(jsonResponse(payload))) as unknown as typeof fetch;
    const posted = capturePosted(win);
    installPageHook(win);

    sendToHook(win, { channel: HOOK_CHANNEL, kind: 'query', requestId: 'q-unseen', statusId: '303' });
    expect(resultsFor(posted, 'q-unseen')).toHaveLength(0);

    await win.fetch('https://x.com/i/api/graphql/test/TweetDetail');
    await flush();

    const seen = resultsFor(posted, 'q-unseen');
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ statusId: '303', seen: true, media: [] });

    sendToHook(win, { channel: HOOK_CHANNEL, kind: 'query', requestId: 'q-seen', statusId: '303' });
    expect(resultsFor(posted, 'q-seen')[0]).toMatchObject({ statusId: '303', seen: true, media: [] });

    // Unseen statuses must not produce an immediate "no media" result.
    sendToHook(win, { channel: HOOK_CHANNEL, kind: 'query', requestId: 'q-404', statusId: '999' });
    expect(resultsFor(posted, 'q-404')).toHaveLength(0);
  });

  it('drops a pending query on cancel and never replies for it later', async () => {
    const win = createPage();
    win.fetch = vi
      .fn(() => Promise.resolve(jsonResponse({ data: { tweet: videoTweet('777') } })))
      .mockName('fetch') as unknown as typeof fetch;
    const posted = capturePosted(win);
    installPageHook(win);

    sendToHook(win, { channel: HOOK_CHANNEL, kind: 'query', requestId: 'q-cancel', statusId: '777' });
    sendToHook(win, { channel: HOOK_CHANNEL, kind: 'cancel', requestId: 'q-cancel', statusId: '777' });

    await win.fetch('https://x.com/i/api/graphql/test/TweetDetail');
    await flush();

    expect(resultsFor(posted, 'q-cancel')).toHaveLength(0);
  });

  it('ignores malformed messages and messages from a foreign source', async () => {
    const win = createPage();
    win.fetch = vi.fn(() => Promise.resolve(jsonResponse({}))) as unknown as typeof fetch;
    const posted = capturePosted(win);
    installPageHook(win);

    sendToHook(win, null);
    sendToHook(win, 'ping');
    sendToHook(win, 42);
    sendToHook(win, { channel: 'other', kind: 'ping', requestId: 'p-bad' });
    sendToHook(win, { channel: HOOK_CHANNEL, kind: 'ping' });
    sendToHook(win, { channel: HOOK_CHANNEL, kind: 'ping', requestId: '' });
    sendToHook(win, { channel: HOOK_CHANNEL, kind: 'nope', requestId: 'p-bad' });
    sendToHook(win, { channel: HOOK_CHANNEL, kind: 'ping', requestId: 'p-foreign' }, null);
    sendToHook(win, { channel: HOOK_CHANNEL, kind: 'ping', requestId: 'p-foreign-2' }, {});
    sendToHook(win, { channel: HOOK_CHANNEL, kind: 'query', requestId: 'q-foreign', statusId: '1' }, {});
    await flush();
    expect(posted).toHaveLength(0);

    sendToHook(win, { channel: HOOK_CHANNEL, kind: 'ping', requestId: 'p-ok' });
    expect(posted).toEqual([{ channel: HOOK_CHANNEL, kind: 'pong', requestId: 'p-ok' }]);
  });

  it('scans inline application/json scripts and __INITIAL_STATE__ at load', () => {
    const html = `<!doctype html><html><body>
      <script type="application/json">${JSON.stringify({ data: { tweet: videoTweet('300') } })}</script>
    </body></html>`;
    const win = createPage(html);
    (win as unknown as Record<string, unknown>).__INITIAL_STATE__ = { data: { tweet: photoTweet('303') } };
    const posted = capturePosted(win);
    installPageHook(win);

    sendToHook(win, { channel: HOOK_CHANNEL, kind: 'query', requestId: 'q-inline', statusId: '300' });
    const video = resultsFor(posted, 'q-inline')[0];
    expect(video).toMatchObject({ statusId: '300', seen: true });
    expect(video?.media).toHaveLength(1);

    sendToHook(win, { channel: HOOK_CHANNEL, kind: 'query', requestId: 'q-state', statusId: '303' });
    expect(resultsFor(posted, 'q-state')[0]).toMatchObject({ statusId: '303', seen: true, media: [] });
  });

  it('observes XHR JSON responses without altering open/send', async () => {
    const win = createPage();
    const log: unknown[][] = [];
    class FakeXHR extends EventTarget {
      status = 200;
      responseType = '';
      responseText = '';
      response: unknown = null;
      open(...args: unknown[]): void {
        log.push(['open', ...args]);
      }
      send(...args: unknown[]): void {
        log.push(['send', ...args]);
        this.responseText = JSON.stringify({ data: { tweet: videoTweet('500') } });
        this.dispatchEvent(new Event('load'));
      }
    }
    Object.defineProperty(win, 'XMLHttpRequest', { value: FakeXHR, configurable: true });
    const posted = capturePosted(win);
    installPageHook(win);

    const xhr = new win.XMLHttpRequest() as unknown as {
      open(method: string, url: string): void;
      send(body?: unknown): void;
    };
    xhr.open('GET', '/i/api/graphql/test/TweetDetail');
    xhr.send();
    await flush();

    expect(log).toEqual([
      ['open', 'GET', '/i/api/graphql/test/TweetDetail'],
      ['send'],
    ]);

    sendToHook(win, { channel: HOOK_CHANNEL, kind: 'query', requestId: 'q-xhr', statusId: '500' });
    const result = resultsFor(posted, 'q-xhr')[0];
    expect(result).toMatchObject({ requestId: 'q-xhr', statusId: '500', seen: true });
    expect(result?.media).toHaveLength(1);
  });

  it('does not accumulate XHR load listeners when a reused request has no load event', async () => {
    const win = createPage();
    let sendCount = 0;
    class FakeXHR extends EventTarget {
      status = 200;
      responseType = '';
      responseText = '';
      response: unknown = null;
      open(): void {}
      send(): void {
        sendCount += 1;
        this.responseText = JSON.stringify({ data: { tweet: videoTweet('600') } });
        if (sendCount === 2) this.dispatchEvent(new Event('load'));
      }
    }
    Object.defineProperty(win, 'XMLHttpRequest', { value: FakeXHR, configurable: true });
    const posted = capturePosted(win);
    installPageHook(win);

    const xhr = new win.XMLHttpRequest() as unknown as {
      open(method: string, url: string): void;
      send(body?: unknown): void;
    };
    // First request is abandoned before load; the same object is reused.
    xhr.open('GET', '/i/api/graphql/test/TweetDetail');
    xhr.send();
    await flush();
    xhr.open('GET', '/i/api/graphql/test/TweetDetail');
    xhr.send();
    await flush();

    sendToHook(win, { channel: HOOK_CHANNEL, kind: 'query', requestId: 'q-reused', statusId: '600' });
    const result = resultsFor(posted, 'q-reused')[0];
    expect(result).toMatchObject({ seen: true });
    expect(result?.diagnostics?.captureCount).toBe(1);
  });

  it('resolves a pending query even when the status is evicted later in the same ingest', async () => {
    const win = createPage();
    const focal = videoTweet('1000');
    const others = Array.from({ length: 500 }, (_, index) => photoTweet(String(1001 + index)));
    win.fetch = vi
      .fn(() => Promise.resolve(jsonResponse({ data: { tweets: [focal, ...others] } })))
      .mockName('fetch') as unknown as typeof fetch;
    const posted = capturePosted(win);
    installPageHook(win);

    sendToHook(win, { channel: HOOK_CHANNEL, kind: 'query', requestId: 'q-evicted', statusId: '1000' });
    expect(resultsFor(posted, 'q-evicted')).toHaveLength(0);

    await win.fetch('https://x.com/i/api/graphql/test/TweetDetail');
    await flush();

    const result = resultsFor(posted, 'q-evicted')[0];
    expect(result).toMatchObject({ statusId: '1000', seen: true });
    expect(result?.media).toHaveLength(1);
  });
});
