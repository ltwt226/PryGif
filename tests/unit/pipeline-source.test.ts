import { describe, expect, it } from 'vitest';
import { pickBestVariant, resolveSourceProbe, variantPixelArea } from '../../lib/pipeline/source';
import type { MediaItem, MediaVariant } from '../../lib/types';

function variant(overrides: Partial<MediaVariant> & { url: string }): MediaVariant {
  return { bitrate: 0, contentType: 'video/mp4', ...overrides };
}

describe('variantPixelArea', () => {
  it('prefers variant dimensions and falls back to dimensions in the URL path', () => {
    expect(variantPixelArea(variant({ url: 'https://video.twimg.com/a.mp4', width: 320, height: 180 }))).toBe(57600);
    expect(variantPixelArea(variant({ url: 'https://video.twimg.com/v/1280x720/a.mp4' }))).toBe(921600);
    expect(variantPixelArea(variant({ url: 'https://video.twimg.com/v/not-a-size/a.mp4' }))).toBe(0);
  });

  it('ignores zero, non-finite, and non-positive dimensions', () => {
    expect(variantPixelArea(variant({ url: 'https://video.twimg.com/a.mp4', width: 0, height: 720 }))).toBe(0);
    expect(variantPixelArea(variant({ url: 'https://video.twimg.com/a.mp4', width: Number.NaN, height: 720 }))).toBe(0);
    expect(variantPixelArea(variant({ url: 'not a url' }))).toBe(0);
  });
});

describe('pickBestVariant', () => {
  it('returns the highest bitrate variant', () => {
    const best = pickBestVariant({
      variants: [
        variant({ url: 'https://video.twimg.com/low.mp4', bitrate: 832000 }),
        variant({ url: 'https://video.twimg.com/high.mp4', bitrate: 2176000 }),
        variant({ url: 'https://video.twimg.com/mid.mp4', bitrate: 1000000 }),
      ],
    });
    expect(best?.url).toBe('https://video.twimg.com/high.mp4');
  });

  it('breaks bitrate ties by pixel area (variant dims, then URL dims), then order', () => {
    const byDims = pickBestVariant({
      variants: [
        variant({ url: 'https://video.twimg.com/v/1280x720/a.mp4', bitrate: 500000, width: 640, height: 360 }),
        variant({ url: 'https://video.twimg.com/b.mp4', bitrate: 500000, width: 1280, height: 720 }),
      ],
    });
    expect(byDims?.url).toBe('https://video.twimg.com/b.mp4');

    const byUrl = pickBestVariant({
      variants: [
        variant({ url: 'https://video.twimg.com/v/640x360/a.mp4', bitrate: 0 }),
        variant({ url: 'https://video.twimg.com/v/1280x720/b.mp4', bitrate: 0 }),
      ],
    });
    expect(byUrl?.url).toBe('https://video.twimg.com/v/1280x720/b.mp4');

    const byOrder = pickBestVariant({
      variants: [
        variant({ url: 'https://video.twimg.com/first.mp4', bitrate: 0 }),
        variant({ url: 'https://video.twimg.com/second.mp4', bitrate: 0 }),
      ],
    });
    expect(byOrder?.url).toBe('https://video.twimg.com/first.mp4');
  });

  it('returns null when there are no variants', () => {
    expect(pickBestVariant({ variants: [] })).toBeNull();
    expect(pickBestVariant(null)).toBeNull();
  });
});

describe('resolveSourceProbe', () => {
  const media: Pick<MediaItem, 'width' | 'height' | 'durationMs'> = {
    width: 640,
    height: 360,
    durationMs: 5200,
  };
  const fullLogs = [
    'Input #0, mov,mp4,m4a,3gp,3g2,mj2, from \'input.mp4\':',
    '  Duration: 00:00:10.00, start: 0.000000, bitrate: 800 kb/s',
    '  Stream #0:0[0x1](und): Video: h264 (Main), yuv420p(progressive), 640x360, 30 fps, 30 tbr, 15360 tbn',
  ];

  it('uses the FFmpeg probe when complete', () => {
    expect(resolveSourceProbe(fullLogs, undefined)).toEqual({
      width: 640,
      height: 360,
      durationSec: 10,
      fps: 30,
    });
  });

  it('falls back to media dimensions and duration when the log lacks them, keeping ffmpeg fps', () => {
    const partialLogs = [
      'Input #0, mov,mp4, from \'input.mp4\':',
      '  Stream #0:0: Video: h264, yuv420p, 1280x720, 29.97 fps, 29.97 tbr',
    ];
    expect(resolveSourceProbe(partialLogs, media)).toEqual({
      width: 1280,
      height: 720,
      durationSec: 5.2,
      fps: 29.97,
    });
  });

  it('fails when fps or usable dimensions/duration are unavailable', () => {
    expect(resolveSourceProbe(['  Duration: 00:00:05.00'], media)).toBeNull();
    // Complete FFmpeg logs win even when page metadata is missing or zero.
    expect(resolveSourceProbe(fullLogs, { width: 0, height: 0, durationMs: 0 })).toEqual({
      width: 640,
      height: 360,
      durationSec: 10,
      fps: 30,
    });
    // Logs lack Duration: media duration fills in, log fps and size are kept.
    expect(
      resolveSourceProbe(['  Stream #0:0: Video: h264, yuv420p, 640x360, 30 fps'], {
        width: 0,
        height: 360,
        durationMs: 1000,
      }),
    ).toEqual({ width: 640, height: 360, durationSec: 1, fps: 30 });
    // Zero-size log dimensions fall back to media, but zero media dims fail.
    expect(
      resolveSourceProbe(['  Stream #0:0: Video: h264, 00x00, 30 fps'], {
        width: 0,
        height: 0,
        durationMs: 1000,
      }),
    ).toBeNull();
    // Missing duration in both log and media fails.
    expect(
      resolveSourceProbe(['  Stream #0:0: Video: h264, 640x360, 30 fps'], {
        width: 640,
        height: 360,
        durationMs: 0,
      }),
    ).toBeNull();
  });
});
