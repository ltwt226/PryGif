import { describe, expect, it } from 'vitest';
import { sanitizeMediaItem } from '../../lib/media';

describe('sanitizeMediaItem variants', () => {
  it('sorts by bitrate then pixel area, dedupes URLs, and drops invalid variants', () => {
    const result = sanitizeMediaItem({
      kind: 'video',
      variants: [
        { url: 'https://video.twimg.com/v/low.mp4', bitrate: 100, width: 1280, height: 720 },
        { url: 'https://video.twimg.com/v/a.mp4', bitrate: 200, width: 640, height: 360 },
        { url: 'https://video.twimg.com/v/big.mp4', bitrate: 200, width: 1280, height: 720 },
        { url: 'https://video.twimg.com/v/a.mp4', bitrate: 999, width: 1920, height: 1080 },
        { url: 'https://video.twimg.com/v/bad-width.mp4', bitrate: 500, width: 0, height: 360 },
        { url: 'https://video.twimg.com/v/zero.mp4', bitrate: 0, contentType: 'video/mp4' },
      ],
    });

    expect(result).not.toBeNull();
    expect(result!.variants.map(variant => variant.url)).toEqual([
      'https://video.twimg.com/v/big.mp4',
      'https://video.twimg.com/v/a.mp4',
      'https://video.twimg.com/v/low.mp4',
      'https://video.twimg.com/v/zero.mp4',
    ]);
    expect(result!.variants.map(variant => variant.bitrate)).toEqual([200, 200, 100, 0]);
    expect(result!.variants.every(variant => variant.contentType === 'video/mp4')).toBe(true);
  });

  it('keeps only the 16 highest-ranked variants', () => {
    const rawVariants = Array.from({ length: 20 }, (_, index) => ({
      url: `https://video.twimg.com/v/${index + 1}.mp4`,
      bitrate: index + 1,
      width: 640,
      height: 360,
    }));

    const result = sanitizeMediaItem({ kind: 'video', variants: rawVariants });

    expect(result).not.toBeNull();
    expect(result!.variants).toHaveLength(16);
    expect(result!.variants.map(variant => variant.bitrate)).toEqual([
      20, 19, 18, 17, 16, 15, 14, 13, 12, 11, 10, 9, 8, 7, 6, 5,
    ]);
  });
});
