import { describe, expect, it } from 'vitest';
import {
  X_URL_MATCHES,
  isAllowedSourceUrl,
  isAllowedSourceUrlWithMode,
  isAllowedThumbnailUrl,
  parsePostUrl,
} from '../../lib/site';

describe('parsePostUrl', () => {
  it('accepts focused post URLs on x.com and twitter.com', () => {
    expect(parsePostUrl('https://x.com/liyohehe/status/2137645386617749792')).toEqual({ statusId: '2137645386617749792', handle: 'liyohehe' });
    expect(parsePostUrl('https://www.twitter.com/a/status/42/?s=20')).toEqual({ statusId: '42', handle: 'a' });
    expect(parsePostUrl('https://x.com/i/web/status/99')).toEqual({ statusId: '99', handle: 'i/web' });
    expect(parsePostUrl('https://x.com/a/status/42/video/1')).toEqual({ statusId: '42', handle: 'a' });
    expect(parsePostUrl('https://x.com/a/status/42/photo/2')).toEqual({ statusId: '42', handle: 'a' });
  });

  it('rejects non-post URLs and malformed values', () => {
    for (const bad of ['https://x.com/home', 'https://x.com/a/status/42/analytics', 'https://mobile.twitter.com/a/status/42', 'https://example.com/a/status/42', 'https://x.com/a/status/abc', undefined])
      expect(parsePostUrl(bad)).toBeNull();
  });

  it('is case-insensitive on host and rejects insecure or credentialed URLs', () => {
    expect(parsePostUrl('https://X.COM/a/status/42')).toEqual({ statusId: '42', handle: 'a' });
    expect(parsePostUrl('https://WWW.Twitter.com/a/status/42#frag')).toEqual({ statusId: '42', handle: 'a' });
    expect(parsePostUrl('http://x.com/a/status/42')).toBeNull();
    expect(parsePostUrl('https://user:pw@x.com/a/status/42')).toBeNull();
    expect(parsePostUrl('https://x.com/a/status/42//')).toBeNull();
    expect(parsePostUrl('https://x.com/a/status/42/video/1/extra')).toBeNull();
    expect(parsePostUrl('')).toBeNull();
  });
});

describe('X_URL_MATCHES', () => {
  it('lists the four X origins', () => {
    expect(X_URL_MATCHES).toEqual(['https://x.com/*', 'https://www.x.com/*', 'https://twitter.com/*', 'https://www.twitter.com/*']);
  });
});

describe('isAllowedSourceUrlWithMode', () => {
  const ok = 'https://video.twimg.com/amplify_video/1/vid/avc1/1280x720/x.mp4?tag=29';

  it('allows HTTPS MP4 sources on video.twimg.com', () => {
    expect(isAllowedSourceUrlWithMode(ok, false)).toBe(true);
    expect(isAllowedSourceUrlWithMode('https://cdn.video.twimg.com/a.mp4', false)).toBe(true);
    expect(isAllowedSourceUrlWithMode('http://video.twimg.com/a.mp4', false)).toBe(false);
  });

  it('rejects lookalike hosts, credentials, other hosts, and non-MP4 paths', () => {
    for (const bad of ['https://video.twimg.com.evil.example/a.mp4', 'https://video.twimg.com@evil.example/a.mp4', 'https://user:pw@video.twimg.com/a.mp4', 'https://evil.example/a.mp4', 'https://video.twimg.com/a.m3u8'])
      expect(isAllowedSourceUrlWithMode(bad, false)).toBe(false);
    expect(isAllowedSourceUrlWithMode('https://evilvideo.twimg.com/a.mp4', false)).toBe(false);
    expect(isAllowedSourceUrlWithMode('not a url', false)).toBe(false);
  });

  it('allows local HTTP MP4 sources only in E2E mode', () => {
    expect(isAllowedSourceUrlWithMode('http://127.0.0.1:4321/sample.mp4', true)).toBe(true);
    expect(isAllowedSourceUrlWithMode('http://127.0.0.1:4321/sample.mp4', false)).toBe(false);
    expect(isAllowedSourceUrlWithMode('http://localhost:4321/sample.mp4', true)).toBe(false);
    expect(isAllowedSourceUrlWithMode('http://127.0.0.1:4321/sample.m3u8', true)).toBe(false);
  });

  it('production mode does not accept local URLs', () => {
    expect(isAllowedSourceUrl(ok)).toBe(true);
    expect(isAllowedSourceUrl('http://127.0.0.1:4321/sample.mp4')).toBe(false);
  });
});

describe('isAllowedThumbnailUrl', () => {
  it('allows only HTTPS pbs.twimg.com without credentials', () => {
    expect(isAllowedThumbnailUrl('https://pbs.twimg.com/tweet_video_thumb/x.jpg')).toBe(true);
    expect(isAllowedThumbnailUrl('https://pbs.twimg.com.evil.example/x.jpg')).toBe(false);
    expect(isAllowedThumbnailUrl('http://pbs.twimg.com/tweet_video_thumb/x.jpg')).toBe(false);
    expect(isAllowedThumbnailUrl('https://user:pw@pbs.twimg.com/x.jpg')).toBe(false);
    expect(isAllowedThumbnailUrl('https://evil.example/x.jpg')).toBe(false);
  });
});
