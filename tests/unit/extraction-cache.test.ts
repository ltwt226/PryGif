import { describe, expect, it } from 'vitest';
import { createExtractionCache } from '../../lib/extraction/cache';

const mp4 = (bitrate: number, url: string) => ({ content_type: 'video/mp4', bitrate, url });

const mediaTweet = (id: string, variants: unknown[]) => ({
  rest_id: id,
  legacy: { full_text: 'hello' },
  extended_entities: {
    media: [{
      type: 'video',
      id_str: 'm-' + id,
      video_info: { duration_millis: 5200, variants },
      original_info: { width: 1920, height: 1080 },
    }],
  },
});

const singleMediaTweet = (id: string) => ({
  rest_id: id,
  legacy: {
    full_text: 'tweet ' + id,
    extended_entities: {
      media: [{
        type: 'video',
        id_str: 'm-' + id,
        video_info: { variants: [mp4(832000, `https://video.twimg.com/v/640x360/${id}.mp4`)] },
      }],
    },
  },
});

describe('legacy payloads', () => {
  it('normalizes extended_entities media, filters hostile variants, and sorts by bitrate', () => {
    const cache = createExtractionCache();
    expect(cache.ingest({
      a: mediaTweet('100', [
        { content_type: 'application/x-mpegURL', url: 'https://video.twimg.com/pl/x.m3u8' },
        { content_type: 'video/mp4', bitrate: 832000, url: 'https://video.twimg.com/v/640x360/low.mp4?tag=12' },
        { content_type: 'video/mp4', bitrate: 2176000, url: 'https://video.twimg.com/v/1280x720/high.mp4?tag=12' },
        { content_type: 'video/mp4', bitrate: 9999999, url: 'https://video.twimg.com.evil.example/x.mp4' },
        { content_type: 'video/mp4', bitrate: 9999999, url: 'https://video.twimg.com@evil.example/x.mp4' },
        { content_type: 'video/mp4', bitrate: 500000, url: 'http://video.twimg.com/insecure.mp4' },
      ]),
    }, 'graphql')).toEqual(['100']);
    const hit = cache.lookup('100');
    expect(hit.seen).toBe(true);
    expect(hit.media).toHaveLength(1);
    expect(hit.media[0]).toMatchObject({
      id: 'm-100',
      kind: 'video',
      durationMs: 5200,
      width: 1920,
      height: 1080,
    });
    const item = hit.media[0]!;
    expect(item.variants.map(v => [v.bitrate, v.width, v.height])).toEqual([
      [2176000, 1280, 720],
      [832000, 640, 360],
    ]);
    expect(item.variants.every(v => v.contentType === 'video/mp4')).toBe(true);
    expect(cache.seenCount).toBe(1);
    expect(cache.mediaCount).toBe(1);
    expect(cache.keys()).toEqual(['100']);
  });

  it('breaks bitrate ties by URL pixel area, then original variant order', () => {
    const cache = createExtractionCache();
    cache.ingest(mediaTweet('101', [
      mp4(1000000, 'https://video.twimg.com/v/640x360/a.mp4'),
      mp4(1000000, 'https://video.twimg.com/v/1280x720/b.mp4'),
      mp4(1000000, 'https://video.twimg.com/v/no-dims-c.mp4'),
      mp4(1000000, 'https://video.twimg.com/v/no-dims-d.mp4'),
    ]));

    const variants = cache.lookup('101').media[0]!.variants;
    expect(variants.map(v => v.url)).toEqual([
      'https://video.twimg.com/v/1280x720/b.mp4',
      'https://video.twimg.com/v/640x360/a.mp4',
      'https://video.twimg.com/v/no-dims-c.mp4',
      'https://video.twimg.com/v/no-dims-d.mp4',
    ]);
    expect(variants[2]!.width).toBeUndefined();
    expect(variants[2]!.height).toBeUndefined();
  });

  it('keeps only allowed HTTPS thumbnails and omits invalid metadata', () => {
    const cache = createExtractionCache();
    cache.ingest({
      rest_id: '102',
      legacy: { full_text: 'thumbs' },
      extended_entities: {
        media: [
          {
            type: 'video',
            id_str: 'm102',
            media_url_https: 'https://pbs.twimg.com/ext_tw_video_thumb/1/pu/img/a.jpg',
            video_info: { duration_millis: 1200, variants: [mp4(100, 'https://video.twimg.com/a.mp4')] },
            original_info: { width: 1280, height: 720 },
          },
          {
            type: 'animated_gif',
            id_str: 'm103',
            media_url_https: 'https://pbs.twimg.com.evil.example/a.jpg',
            video_info: { duration_millis: 'soon', variants: [mp4(0, 'https://video.twimg.com/b.mp4')] },
            original_info: { width: 'wide', height: 0 },
          },
        ],
      },
    });

    const media = cache.lookup('102').media;
    expect(media).toHaveLength(2);
    expect(media[0]).toMatchObject({
      thumbnailUrl: 'https://pbs.twimg.com/ext_tw_video_thumb/1/pu/img/a.jpg',
      durationMs: 1200,
      width: 1280,
      height: 720,
    });
    expect(media[1]!.kind).toBe('animated_gif');
    expect(media[1]!.thumbnailUrl).toBeUndefined();
    expect(media[1]!.durationMs).toBeUndefined();
    expect(media[1]!.width).toBeUndefined();
    expect(media[1]!.height).toBeUndefined();
    expect(media[1]!.variants).toEqual([
      { url: 'https://video.twimg.com/b.mp4', bitrate: 0, contentType: 'video/mp4' },
    ]);
  });
});

describe('new-shape payloads and id resolution', () => {
  it('resolves base64 Tweet:<id> ids and reads media_entities2', () => {
    const cache = createExtractionCache();
    const payload = {
      id: btoa('Tweet:200'),
      details: { full_text: 'x' },
      media_entities2: [{
        type: 'animated_gif',
        id_str: 'g1',
        video_info: {
          variants: [
            mp4(0, 'https://video.twimg.com/tweet_video/a.mp4'),
            mp4(500000, 'https://video.twimg.com/tweet_video/a-hd.mp4'),
          ],
        },
      }],
    };

    expect(cache.ingest(payload)).toEqual(['200']);
    const hit = cache.lookup('200');
    expect(hit.seen).toBe(true);
    expect(hit.media).toHaveLength(1);
    expect(hit.media[0]).toMatchObject({ id: 'g1', kind: 'animated_gif' });
    expect(hit.media[0]!.variants.map(v => v.bitrate)).toEqual([500000, 0]);
    expect(hit.media[0]!.variants[1]).toEqual({
      url: 'https://video.twimg.com/tweet_video/a.mp4',
      bitrate: 0,
      contentType: 'video/mp4',
    });
  });

  it('reads media from legacy.entities.media when no other media source exists', () => {
    const cache = createExtractionCache();
    expect(cache.ingest({
      rest_id: '206',
      legacy: {
        full_text: 'entities',
        entities: {
          media: [{
            type: 'video',
            id_str: 'm206',
            video_info: { variants: [mp4(100, 'https://video.twimg.com/entities.mp4')] },
          }],
        },
      },
    })).toEqual(['206']);

    expect(cache.lookup('206').media).toHaveLength(1);
    expect(cache.lookup('206').media[0]!.variants.map(v => v.url)).toEqual(['https://video.twimg.com/entities.mp4']);
  });

  it('resolves ids from rest_id, id_str, legacy.id_str, legacy.id, and id digits', () => {
    const cache = createExtractionCache();
    const seen = cache.ingest([
      { rest_id: '201', legacy: { full_text: 'a' } },
      { id_str: '202', legacy: { full_text: 'b' } },
      { legacy: { id_str: '203', full_text: 'c' } },
      { legacy: { id: '204', full_text: 'd' } },
      { id: '205', legacy: { full_text: 'e' } },
    ]);
    expect(seen).toEqual(['201', '202', '203', '204', '205']);
    for (const id of seen) expect(cache.lookup(id).seen).toBe(true);
  });
});

describe('isolation and seen tracking', () => {
  it('keys media by status id so focal, quoted, and reply tweets never merge', () => {
    const cache = createExtractionCache();
    const seenIds = cache.ingest({
      rest_id: '300',
      legacy: {
        full_text: 'focal',
        extended_entities: {
          media: [{
            type: 'video',
            id_str: 'focal-v',
            video_info: { variants: [mp4(800000, 'https://video.twimg.com/focal.mp4')] },
          }],
        },
      },
      quoted_tweet_results: {
        result: {
          rest_id: '301',
          legacy: { full_text: 'quoted' },
          extended_entities: {
            media: [{
              type: 'animated_gif',
              id_str: 'quoted-g',
              video_info: { variants: [mp4(0, 'https://video.twimg.com/quoted.mp4')] },
            }],
          },
        },
      },
      replies: [{ rest_id: '302', legacy: { full_text: 'reply' } }],
    });

    expect(new Set(seenIds)).toEqual(new Set(['300', '301', '302']));

    const focal = cache.lookup('300');
    expect(focal.seen).toBe(true);
    expect(focal.media).toHaveLength(1);
    expect(focal.media[0]!.variants.map(v => v.url)).toEqual(['https://video.twimg.com/focal.mp4']);

    const quoted = cache.lookup('301');
    expect(quoted.seen).toBe(true);
    expect(quoted.media).toHaveLength(1);
    expect(quoted.media[0]!.kind).toBe('animated_gif');
    expect(quoted.media[0]!.variants.map(v => v.url)).toEqual(['https://video.twimg.com/quoted.mp4']);

    expect(cache.lookup('302')).toEqual({ seen: true, media: [] });
  });

  it('records seen statuses without usable media and ignores user-like objects', () => {
    const cache = createExtractionCache();
    expect(cache.ingest({
      photos: {
        rest_id: '400',
        legacy: { full_text: 'pic', extended_entities: { media: [{ type: 'photo' }] } },
      },
      text: { rest_id: '401', legacy: { full_text: 'txt' } },
      hlsOnly: {
        rest_id: '402',
        legacy: {
          full_text: 'hls',
          extended_entities: {
            media: [{
              type: 'video',
              id_str: 'm402',
              video_info: {
                variants: [{ content_type: 'application/x-mpegURL', url: 'https://video.twimg.com/pl/x.m3u8' }],
              },
            }],
          },
        },
      },
      user: { rest_id: '500', legacy: { screen_name: 'someone' } },
    })).toEqual(['400', '401', '402']);

    expect(cache.lookup('400')).toEqual({ seen: true, media: [] });
    expect(cache.lookup('401')).toEqual({ seen: true, media: [] });
    expect(cache.lookup('402')).toEqual({ seen: true, media: [] });
    expect(cache.lookup('500')).toEqual({ seen: false, media: [] });
    expect(cache.keys()).toEqual(['400', '401', '402']);
    expect(cache.seenCount).toBe(3);
    expect(cache.mediaCount).toBe(0);
  });
});

describe('duplicate sightings and multiple media', () => {
  it('merges variants into one media item and does not report the id as newly seen again', () => {
    const cache = createExtractionCache();
    const low = mp4(832000, 'https://video.twimg.com/v/640x360/low.mp4');
    const high = mp4(2176000, 'https://video.twimg.com/v/1280x720/high.mp4');

    expect(cache.ingest({ tweet: mediaTweet('600', [low]) })).toEqual(['600']);
    expect(cache.lookup('600').media[0]!.variants.map(v => v.bitrate)).toEqual([832000]);

    expect(cache.ingest({ tweet: mediaTweet('600', [low, high]) })).toEqual([]);
    const hit = cache.lookup('600');
    expect(hit.seen).toBe(true);
    expect(hit.media).toHaveLength(1);
    expect(hit.media[0]!.variants.map(v => v.url)).toEqual([high.url, low.url]);
    expect(cache.mediaCount).toBe(1);

    expect(cache.ingest({ tweet: mediaTweet('600', [low, high]) })).toEqual([]);
    expect(cache.lookup('600').media[0]!.variants).toHaveLength(2);
  });

  it('keeps multiple focal media items in order and skips photos', () => {
    const cache = createExtractionCache();
    cache.ingest({
      rest_id: '601',
      legacy: {
        full_text: 'multi',
        extended_entities: {
          media: [
            { type: 'video', id_str: 'first', video_info: { variants: [mp4(1000, 'https://video.twimg.com/first.mp4')] } },
            { type: 'photo', id_str: 'photo' },
            { type: 'animated_gif', id_str: 'second', video_info: { variants: [mp4(0, 'https://video.twimg.com/second.mp4')] } },
          ],
        },
      },
    });

    const items = cache.lookup('601').media;
    expect(items.map(i => i.id)).toEqual(['first', 'second']);
    expect(items.map(i => i.kind)).toEqual(['video', 'animated_gif']);
  });
});

describe('bounds', () => {
  it('caps media entries at 250 by default and evicts the oldest', () => {
    const cache = createExtractionCache();
    for (let i = 1; i <= 251; i += 1) expect(cache.ingest(singleMediaTweet(String(i)))).toEqual([String(i)]);

    expect(cache.mediaCount).toBe(250);
    expect(cache.seenCount).toBe(251);
    expect(cache.lookup('1').media).toEqual([]);
    expect(cache.lookup('1').seen).toBe(true);
    expect(cache.lookup('2').media).toHaveLength(1);
    expect(cache.lookup('251').media).toHaveLength(1);
    expect(cache.lookup('251').seen).toBe(true);
    expect(cache.keys()).toHaveLength(251);
  });

  it('caps media at a custom maxMedia with FIFO eviction and does not refresh order on re-sighting', () => {
    const cache = createExtractionCache({ maxMedia: 2 });
    cache.ingest(singleMediaTweet('1'));
    cache.ingest(singleMediaTweet('2'));
    cache.ingest(singleMediaTweet('1'));
    cache.ingest(singleMediaTweet('3'));

    expect(cache.mediaCount).toBe(2);
    expect(cache.lookup('1').media).toEqual([]);
    expect(cache.lookup('2').media).toHaveLength(1);
    expect(cache.lookup('3').media).toHaveLength(1);
  });

  it('caps seen statuses at maxSeen and 500 by default with FIFO eviction', () => {
    const small = createExtractionCache({ maxSeen: 3 });
    for (let i = 1; i <= 5; i += 1) small.ingest({ rest_id: String(i), legacy: { full_text: `t${i}` } });
    expect(small.seenCount).toBe(3);
    expect(small.keys()).toEqual(['3', '4', '5']);
    expect(small.lookup('1').seen).toBe(false);
    expect(small.lookup('2').seen).toBe(false);
    expect(small.lookup('5').seen).toBe(true);

    const defaults = createExtractionCache();
    for (let i = 1; i <= 501; i += 1) defaults.ingest({ rest_id: String(i), legacy: { full_text: 'x' } });
    expect(defaults.seenCount).toBe(500);
    expect(defaults.lookup('1').seen).toBe(false);
    expect(defaults.lookup('2').seen).toBe(true);
    expect(defaults.lookup('501').seen).toBe(true);
  });
});

describe('variant caps', () => {
  it('keeps only the 16 highest-ranked variants per media item', () => {
    const cache = createExtractionCache();
    const variants = Array.from({ length: 20 }, (_, index) =>
      mp4((index + 1) * 1000, `https://video.twimg.com/v/${index + 1}.mp4`),
    );
    cache.ingest(mediaTweet('900', variants));

    const items = cache.lookup('900').media;
    expect(items).toHaveLength(1);
    expect(items[0]!.variants).toHaveLength(16);
    expect(items[0]!.variants.map(variant => variant.bitrate)).toEqual([
      20000, 19000, 18000, 17000, 16000, 15000, 14000, 13000,
      12000, 11000, 10000, 9000, 8000, 7000, 6000, 5000,
    ]);
  });
});

describe('safety', () => {
  it('survives cyclic payloads', () => {
    const cache = createExtractionCache();
    const payload: Record<string, unknown> = mediaTweet('700', [mp4(100, 'https://video.twimg.com/cycle.mp4')]);
    payload.self = payload;
    (payload.legacy as Record<string, unknown>).parent = payload;

    expect(cache.ingest(payload)).toEqual(['700']);
    expect(cache.lookup('700').media).toHaveLength(1);
    expect(cache.ingest(payload)).toEqual([]);
  });

  it('stops traversing after the node budget without throwing', () => {
    const cache = createExtractionCache();
    const junk = Array.from({ length: 90_000 }, (_, i) => ({
      rest_id: String(10_000 + i),
      legacy: { full_text: 'junk' },
    }));
    const payload = [...junk, mediaTweet('710', [mp4(100, 'https://video.twimg.com/big.mp4')])];

    expect(() => cache.ingest(payload)).not.toThrow();
    expect(cache.lookup('710').media).toHaveLength(1);
    expect(cache.seenCount).toBeGreaterThan(0);
    expect(cache.seenCount).toBeLessThan(80_000);
  });

  it('ignores invalid and malformed payloads and objects', () => {
    const cache = createExtractionCache();
    for (const bad of [null, undefined, 'text', 42, true, [], [null, 1, 'x'], { a: null }]) {
      expect(cache.ingest(bad)).toEqual([]);
    }
    expect(cache.seenCount).toBe(0);
    expect(cache.mediaCount).toBe(0);

    const invalidMediaTweet = {
      rest_id: '800',
      legacy: {
        full_text: 'bad media',
        extended_entities: {
          media: [
            null,
            { type: 'video' },
            { type: 'video', id_str: 'no-variants', video_info: { variants: 'nope' } },
            {
              type: 'video',
              id_str: 'bad-variants',
              video_info: {
                variants: [
                  null,
                  { content_type: 'video/mp4' },
                  { content_type: 'video/mp4', url: 42 },
                  { content_type: 'video/mp4', url: 'https://evil.example/a.mp4' },
                  { content_type: 'video/mp4', url: 'not a url' },
                ],
              },
            },
            { type: 'photo' },
          ],
        },
      },
    };
    expect(cache.ingest({ invalidMediaTweet })).toEqual(['800']);
    expect(cache.lookup('800')).toEqual({ seen: true, media: [] });

    expect(cache.ingest({ rest_id: '801', legacy: null, extended_entities: 'x' })).toEqual([]);
    expect(cache.lookup('801').seen).toBe(false);

    const hostile = { rest_id: '802', get legacy(): never { throw new Error('boom'); } };
    const valid = mediaTweet('803', [mp4(100, 'https://video.twimg.com/ok.mp4')]);
    expect(() => cache.ingest([hostile, valid])).not.toThrow();
    expect(cache.lookup('802').seen).toBe(false);
    expect(cache.lookup('803').media).toHaveLength(1);
  });
});
