import { mkdirSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import type { BrowserContext, Page, Worker } from '@playwright/test';
import type { ExtractResponse } from '../../lib/extraction/protocol';
import { launchWithExtension } from './helpers';

const FOCAL_ID = '300';
const QUOTED_ID = '301';
const REPLY_ID = '302';
const PHOTO_ID = '303';

const GRAPHQL_URL = 'https://x.com/i/api/graphql/test/TweetDetail';
const FOCAL_HIGH = 'https://video.twimg.com/v/1280x720/focal-high.mp4';
const FOCAL_LOW = 'https://video.twimg.com/v/640x360/focal-low.mp4';
const FOCAL_HLS = 'https://video.twimg.com/pl/focal.m3u8';
const QUOTED_MP4 = 'https://video.twimg.com/tweet_video/quoted.mp4';
const QUOTED_HLS = 'https://video.twimg.com/pl/quoted.m3u8';
const REPLY_MP4 = 'https://video.twimg.com/v/640x360/reply.mp4';
const INLINE_MP4 = 'https://video.twimg.com/v/640x360/inline.mp4';

const DEFAULT_PAGE_HTML =
  '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>X</title></head>' +
  '<body><main id="app">Fake X post</main></body></html>';

function quotedTweet() {
  return {
    rest_id: QUOTED_ID,
    legacy: {
      full_text: 'Quoted gif post',
      extended_entities: {
        media: [
          {
            type: 'animated_gif',
            id_str: 'm-quoted',
            media_url_https: 'https://pbs.twimg.com/tweet_video_thumb/quoted.jpg',
            video_info: {
              variants: [
                { content_type: 'application/x-mpegURL', url: QUOTED_HLS },
                { content_type: 'video/mp4', bitrate: 0, url: QUOTED_MP4 },
              ],
            },
            original_info: { width: 480, height: 382 },
          },
        ],
      },
    },
  };
}

function focalTweet() {
  return {
    rest_id: FOCAL_ID,
    legacy: {
      full_text: 'Focal post with a video and a quoted gif',
      extended_entities: {
        media: [
          {
            type: 'video',
            id_str: 'm-focal',
            media_url_https: 'https://pbs.twimg.com/media/focal.jpg',
            video_info: {
              duration_millis: 5200,
              variants: [
                { content_type: 'application/x-mpegURL', url: FOCAL_HLS },
                { content_type: 'video/mp4', bitrate: 832000, url: FOCAL_LOW },
                { content_type: 'video/mp4', bitrate: 2176000, url: FOCAL_HIGH },
              ],
            },
            original_info: { width: 1280, height: 720 },
          },
        ],
      },
    },
    quoted_status_result: { result: quotedTweet() },
  };
}

function replyTweet() {
  return {
    rest_id: REPLY_ID,
    legacy: {
      full_text: 'Reply with its own video',
      extended_entities: {
        media: [
          {
            type: 'video',
            id_str: 'm-reply',
            video_info: {
              duration_millis: 2500,
              variants: [{ content_type: 'video/mp4', bitrate: 632000, url: REPLY_MP4 }],
            },
            original_info: { width: 640, height: 360 },
          },
        ],
      },
    },
  };
}

function photoTweet() {
  return {
    rest_id: PHOTO_ID,
    legacy: {
      full_text: 'Photo-only post',
      extended_entities: {
        media: [
          {
            type: 'photo',
            id_str: 'm-photo',
            media_url_https: 'https://pbs.twimg.com/media/photo.jpg',
          },
        ],
      },
    },
  };
}

function buildGraphqlPayload() {
  return {
    data: {
      threaded_conversation_with_injections_v2: {
        instructions: [
          {
            type: 'TimelineAddEntries',
            entries: [
              {
                entryId: `tweet-${FOCAL_ID}`,
                content: { itemContent: { tweet_results: { result: focalTweet() } } },
              },
              {
                entryId: `tweet-${REPLY_ID}`,
                content: { itemContent: { tweet_results: { result: replyTweet() } } },
              },
              {
                entryId: `tweet-${PHOTO_ID}`,
                content: { itemContent: { tweet_results: { result: photoTweet() } } },
              },
            ],
          },
        ],
      },
    },
  };
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function profileDir(): string {
  const dir = test.info().outputPath('brave-profile');
  mkdirSync(dir, { recursive: true });
  return dir;
}

async function openFakePost(
  context: BrowserContext,
  options: {
    graphqlDelayMs?: number;
    pageHtml?: string;
    onGraphqlRequest?: () => void;
  } = {},
): Promise<Page> {
  const payload = buildGraphqlPayload();
  await context.route('https://x.com/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname.startsWith('/i/api/graphql/')) {
      options.onGraphqlRequest?.();
      if (options.graphqlDelayMs) await delay(options.graphqlDelayMs);
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(payload),
      });
      return;
    }
    if (request.resourceType() === 'document') {
      await route.fulfill({
        status: 200,
        contentType: 'text/html',
        body: options.pageHtml ?? DEFAULT_PAGE_HTML,
      });
      return;
    }
    await route.fulfill({ status: 204, body: '' });
  });

  const page = await context.newPage();
  await page.goto(`https://x.com/fake/status/${FOCAL_ID}`, { waitUntil: 'domcontentloaded' });
  return page;
}

/** Asks the extension's relay content script for a status, via the worker. */
function queryFromWorker(serviceWorker: Worker, statusId: string): Promise<ExtractResponse> {
  return serviceWorker.evaluate(async (id: string) => {
    const tabs = await chrome.tabs.query({ url: 'https://x.com/*' });
    const tab = tabs.find((candidate) => typeof candidate.id === 'number');
    if (!tab || tab.id === undefined) {
      throw new Error('No x.com tab found for extraction query');
    }
    return chrome.tabs.sendMessage(tab.id, { type: 'PRYGIF_EXTRACT', statusId: id });
  }, statusId) as Promise<ExtractResponse>;
}

test('captures focal, quoted, reply, and photo-only statuses from a GraphQL response', async () => {
  const { context, serviceWorker } = await launchWithExtension(profileDir());
  try {
    const page = await openFakePost(context);

    const fetchStatus = await page.evaluate(async (url) => {
      const response = await fetch(url, { method: 'POST' });
      return response.status;
    }, GRAPHQL_URL);
    expect(fetchStatus).toBe(200);

    const focal = await queryFromWorker(serviceWorker, FOCAL_ID);
    expect(focal).toMatchObject({ ok: true, statusId: FOCAL_ID, status: 'found' });
    if (!focal.ok) throw new Error('expected ok response');
    expect(focal.media).toHaveLength(1);
    expect(focal.media[0]).toMatchObject({
      id: 'm-focal',
      kind: 'video',
      durationMs: 5200,
      width: 1280,
      height: 720,
      thumbnailUrl: 'https://pbs.twimg.com/media/focal.jpg',
    });
    expect(focal.media[0]!.variants.map((variant) => variant.url)).toEqual([FOCAL_HIGH, FOCAL_LOW]);
    expect(focal.media[0]!.variants.map((variant) => variant.bitrate)).toEqual([2176000, 832000]);
    expect(focal.media[0]!.variants.some((variant) => variant.url === FOCAL_HLS)).toBe(false);
    expect(focal.diagnostics?.captureCount).toBeGreaterThanOrEqual(1);
    expect(focal.diagnostics?.cacheKeys).toEqual(
      expect.arrayContaining([FOCAL_ID, QUOTED_ID, REPLY_ID, PHOTO_ID]),
    );

    const quoted = await queryFromWorker(serviceWorker, QUOTED_ID);
    expect(quoted).toMatchObject({ ok: true, statusId: QUOTED_ID, status: 'found' });
    if (!quoted.ok) throw new Error('expected ok response');
    expect(quoted.media).toHaveLength(1);
    expect(quoted.media[0]).toMatchObject({
      id: 'm-quoted',
      kind: 'animated_gif',
      width: 480,
      height: 382,
    });
    expect(quoted.media[0]!.variants.map((variant) => variant.url)).toEqual([QUOTED_MP4]);
    expect(quoted.media[0]!.variants[0]!.bitrate).toBe(0);

    const reply = await queryFromWorker(serviceWorker, REPLY_ID);
    expect(reply).toMatchObject({ ok: true, statusId: REPLY_ID, status: 'found' });
    if (!reply.ok) throw new Error('expected ok response');
    expect(reply.media.map((item) => item.id)).toEqual(['m-reply']);
    expect(reply.media[0]!.variants.map((variant) => variant.url)).toEqual([REPLY_MP4]);

    const photo = await queryFromWorker(serviceWorker, PHOTO_ID);
    expect(photo).toMatchObject({ ok: true, statusId: PHOTO_ID, status: 'no-media', media: [] });

    const unknown = await queryFromWorker(serviceWorker, '999');
    expect(unknown).toMatchObject({ ok: true, statusId: '999', status: 'not-found', media: [] });
  } finally {
    await context.close();
  }
});

test('waits for a delayed GraphQL response and resolves via late arrival', async () => {
  const { context, serviceWorker } = await launchWithExtension(profileDir());
  try {
    let markRequested!: () => void;
    const graphqlRequested = new Promise<void>((resolve) => {
      markRequested = resolve;
    });
    const page = await openFakePost(context, {
      graphqlDelayMs: 400,
      onGraphqlRequest: markRequested,
    });
    // Warm up the worker evaluation channel before timing the relay query.
    await serviceWorker.evaluate(() => true);

    // Start the page's fake GraphQL request; the route holds the response for
    // 400 ms, so the query below lands while the status is still unseen.
    const pageFetch = page.evaluate(async (url) => {
      const response = await fetch(url, { method: 'POST' });
      return response.status;
    }, GRAPHQL_URL);
    await graphqlRequested;

    const startedAt = Date.now();
    const response = await queryFromWorker(serviceWorker, FOCAL_ID);
    const elapsedMs = Date.now() - startedAt;

    expect(response).toMatchObject({ ok: true, statusId: FOCAL_ID, status: 'found' });
    if (!response.ok) throw new Error('expected ok response');
    expect(response.media).toHaveLength(1);
    expect(response.media[0]!.id).toBe('m-focal');
    expect(response.media[0]!.variants[0]!.url).toBe(FOCAL_HIGH);
    expect(await pageFetch).toBe(200);
    // Resolved after the delayed response arrived, not via the 5 s timeout.
    expect(elapsedMs).toBeGreaterThanOrEqual(200);
    expect(elapsedMs).toBeLessThan(4500);
  } finally {
    await context.close();
  }
});

test('scans inline application/json page state at document ready', async () => {
  const inlineTweet = {
    rest_id: '304',
    legacy: {
      full_text: 'Inline state video',
      extended_entities: {
        media: [
          {
            type: 'video',
            id_str: 'm-inline',
            video_info: {
              duration_millis: 1500,
              variants: [{ content_type: 'video/mp4', bitrate: 500000, url: INLINE_MP4 }],
            },
            original_info: { width: 640, height: 360 },
          },
        ],
      },
    },
  };
  const html =
    '<!doctype html><html><head><title>X</title></head><body>' +
    `<script type="application/json" id="__NEXT_DATA__">${JSON.stringify({
      props: { pageProps: { tweet: inlineTweet } },
    })}</script></body></html>`;

  const { context, serviceWorker } = await launchWithExtension(profileDir());
  try {
    await openFakePost(context, { pageHtml: html });

    const response = await queryFromWorker(serviceWorker, '304');
    expect(response).toMatchObject({ ok: true, statusId: '304', status: 'found' });
    if (!response.ok) throw new Error('expected ok response');
    expect(response.media).toHaveLength(1);
    expect(response.media[0]).toMatchObject({ id: 'm-inline', kind: 'video', durationMs: 1500 });
    expect(response.media[0]!.variants.map((variant) => variant.url)).toEqual([INLINE_MP4]);
  } finally {
    await context.close();
  }
});
