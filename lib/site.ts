export const X_URL_MATCHES: readonly string[] = [
  'https://x.com/*',
  'https://www.x.com/*',
  'https://twitter.com/*',
  'https://www.twitter.com/*',
];

export interface PostRef {
  statusId: string;
  handle: string;
}

// /<handle>/status/<digits> or /i/web/status/<digits>, optionally followed by a
// single trailing slash or a /video/<n> or /photo/<n> media suffix.
const POST_PATH_PATTERN = /^\/(?:i\/web|([A-Za-z0-9_]+))\/status\/(\d+)(?:\/(?:video|photo)\/\d+|\/)?$/;

function parseUrl(raw: string): URL | null {
  try {
    return new URL(raw);
  } catch {
    return null;
  }
}

export function parsePostUrl(raw: string | undefined): PostRef | null {
  if (typeof raw !== 'string') return null;
  const url = parseUrl(raw);
  if (!url) return null;
  if (url.protocol !== 'https:' || url.username !== '' || url.password !== '') return null;

  const host = url.hostname.toLowerCase();
  const bareHost = host.startsWith('www.') ? host.slice(4) : host;
  if (bareHost !== 'x.com' && bareHost !== 'twitter.com') return null;

  const match = POST_PATH_PATTERN.exec(url.pathname);
  const statusId = match?.[2];
  if (!match || !statusId) return null;

  return { statusId, handle: match[1] ?? 'i/web' };
}

export function isAllowedSourceUrlWithMode(raw: string, allowLocalE2E: boolean): boolean {
  const url = parseUrl(raw);
  if (!url) return false;
  if (url.username !== '' || url.password !== '') return false;
  if (!url.pathname.endsWith('.mp4')) return false;

  if (url.protocol === 'https:') {
    const host = url.hostname.toLowerCase();
    return host === 'video.twimg.com' || host.endsWith('.video.twimg.com');
  }

  if (allowLocalE2E && url.protocol === 'http:') {
    return url.hostname === '127.0.0.1' && url.port !== '';
  }

  return false;
}

export function isAllowedSourceUrl(raw: string): boolean {
  return isAllowedSourceUrlWithMode(raw, typeof __PRYGIF_E2E__ !== 'undefined' && __PRYGIF_E2E__);
}

export function isAllowedThumbnailUrl(raw: string): boolean {
  const url = parseUrl(raw);
  if (!url) return false;
  if (url.protocol !== 'https:' || url.username !== '' || url.password !== '') return false;
  return url.hostname.toLowerCase() === 'pbs.twimg.com';
}
