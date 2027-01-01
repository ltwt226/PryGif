import { isAllowedSourceUrl, isAllowedThumbnailUrl } from './site';
import type { MediaItem, MediaVariant } from './types';

/** Upper bound on variants kept per media item from untrusted page data. */
export const MAX_VARIANTS_PER_MEDIA = 16;

function variantPixelArea(variant: MediaVariant): number {
  const width = typeof variant.width === 'number' && Number.isFinite(variant.width) && variant.width > 0
    ? variant.width
    : 0;
  const height = typeof variant.height === 'number' && Number.isFinite(variant.height) && variant.height > 0
    ? variant.height
    : 0;
  return width * height;
}

/** Best-first variant order: bitrate descending, then pixel area descending (stable otherwise). */
export function compareMediaVariants(a: MediaVariant, b: MediaVariant): number {
  return b.bitrate - a.bitrate || variantPixelArea(b) - variantPixelArea(a);
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

export function sanitizeMediaVariant(raw: unknown): MediaVariant | null {
  const variant = asRecord(raw);
  if (!variant) return null;
  if (
    typeof variant.url !== 'string' ||
    !isAllowedSourceUrl(variant.url) ||
    !isFiniteNumber(variant.bitrate) ||
    variant.bitrate < 0 ||
    (variant.contentType !== undefined && variant.contentType !== 'video/mp4')
  ) {
    return null;
  }
  const width = variant.width;
  const height = variant.height;
  if (width !== undefined && (!isFiniteNumber(width) || width <= 0)) return null;
  if (height !== undefined && (!isFiniteNumber(height) || height <= 0)) return null;

  const sanitized: MediaVariant = {
    url: variant.url,
    bitrate: variant.bitrate,
    contentType: 'video/mp4',
  };
  if (width !== undefined) sanitized.width = width;
  if (height !== undefined) sanitized.height = height;
  return sanitized;
}

/**
 * Validates an untrusted media item (from page data or the relay response) and
 * returns a copy containing only known, safe fields. Malformed items return
 * null so callers can drop them instead of handing them to the UI or jobs.
 */
export function sanitizeMediaItem(raw: unknown): MediaItem | null {
  const media = asRecord(raw);
  if (!media) return null;
  if (media.kind !== 'video' && media.kind !== 'animated_gif') return null;
  if (!Array.isArray(media.variants) || media.variants.length === 0) return null;

  const variants: MediaVariant[] = [];
  const seenUrls = new Set<string>();
  for (const rawVariant of media.variants) {
    const variant = sanitizeMediaVariant(rawVariant);
    if (!variant || seenUrls.has(variant.url)) continue;
    seenUrls.add(variant.url);
    variants.push(variant);
  }
  if (variants.length === 0) return null;
  variants.sort(compareMediaVariants);
  if (variants.length > MAX_VARIANTS_PER_MEDIA) {
    variants.length = MAX_VARIANTS_PER_MEDIA;
  }

  const item: MediaItem = { kind: media.kind, variants };
  if (media.id !== undefined) {
    if (typeof media.id !== 'string') return null;
    item.id = media.id;
  }
  if (media.durationMs !== undefined) {
    if (!isFiniteNumber(media.durationMs) || media.durationMs < 0) return null;
    item.durationMs = media.durationMs;
  }
  if (media.width !== undefined) {
    if (!isFiniteNumber(media.width) || media.width <= 0) return null;
    item.width = media.width;
  }
  if (media.height !== undefined) {
    if (!isFiniteNumber(media.height) || media.height <= 0) return null;
    item.height = media.height;
  }
  if (media.thumbnailUrl !== undefined) {
    if (typeof media.thumbnailUrl !== 'string' || !isAllowedThumbnailUrl(media.thumbnailUrl)) {
      return null;
    }
    item.thumbnailUrl = media.thumbnailUrl;
  }
  return item;
}

export function sanitizeMediaList(raw: unknown): MediaItem[] {
  if (!Array.isArray(raw)) return [];
  const items: MediaItem[] = [];
  for (const entry of raw) {
    const item = sanitizeMediaItem(entry);
    if (item) items.push(item);
  }
  return items;
}
