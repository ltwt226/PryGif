import { MAX_VARIANTS_PER_MEDIA, compareMediaVariants } from '../media';
import { isAllowedSourceUrl, isAllowedThumbnailUrl } from '../site';
import type { MediaItem, MediaVariant } from '../types';

export interface ExtractionCache {
  ingest(payload: unknown, source?: string): string[];
  lookup(statusId: string, forceSeen?: boolean): { seen: boolean; media: MediaItem[] };
  keys(): string[];
  readonly mediaCount: number;
  readonly seenCount: number;
}

interface ExtractionCacheOptions {
  maxMedia?: number;
  maxSeen?: number;
}

type UnknownRecord = Record<string, unknown>;

const DEFAULT_MAX_MEDIA = 250;
const DEFAULT_MAX_SEEN = 500;
const MAX_NODES_PER_INGEST = 80_000;
const MAX_ENCODED_ID_LENGTH = 128;
const DIGITS_PATTERN = /^\d+$/;
const ENCODED_TWEET_ID_PATTERN = /^Tweet:(\d+)$/;
const URL_DIMENSIONS_PATTERN = /(\d+)x(\d+)/;

function asRecord(value: unknown): UnknownRecord | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as UnknownRecord)
    : null;
}

function normalizeLimit(value: number | undefined, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(0, Math.floor(value));
}

function positiveNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : undefined;
}

function decodeTweetId(value: unknown): string | null {
  if (typeof value === 'number') {
    return Number.isSafeInteger(value) && value >= 0 ? String(value) : null;
  }
  if (typeof value !== 'string' || value.length === 0) return null;
  if (DIGITS_PATTERN.test(value)) return value;
  if (value.length > MAX_ENCODED_ID_LENGTH) return null;
  try {
    const match = ENCODED_TWEET_ID_PATTERN.exec(atob(value));
    return match?.[1] ?? null;
  } catch {
    return null;
  }
}

function resolveStatusId(record: UnknownRecord): string | null {
  const legacy = asRecord(record.legacy);
  const candidates = [
    record.rest_id,
    record.id_str,
    legacy?.id_str,
    legacy?.id,
    record.id,
  ];
  for (const candidate of candidates) {
    const id = decodeTweetId(candidate);
    if (id !== null) return id;
  }
  return null;
}

function hasTweetContent(record: UnknownRecord): boolean {
  const legacy = asRecord(record.legacy);
  const details = asRecord(record.details);
  if (typeof legacy?.full_text === 'string') return true;
  if (typeof details?.full_text === 'string') return true;
  if (Array.isArray(record.media_entities2)) return true;
  if (Array.isArray(asRecord(legacy?.extended_entities)?.media)) return true;
  if (Array.isArray(asRecord(record.extended_entities)?.media)) return true;
  if (Array.isArray(asRecord(legacy?.entities)?.media)) return true;
  return false;
}

function mediaListFor(record: UnknownRecord): unknown[] {
  if (Array.isArray(record.media_entities2) && record.media_entities2.length > 0) {
    return record.media_entities2;
  }
  const legacy = asRecord(record.legacy);
  const candidates = [
    asRecord(legacy?.extended_entities)?.media,
    asRecord(record.extended_entities)?.media,
    asRecord(legacy?.entities)?.media,
  ];
  for (const candidate of candidates) {
    if (Array.isArray(candidate) && candidate.length > 0) return candidate;
  }
  return [];
}

function dimensionsFromUrl(raw: string): { width: number; height: number } | null {
  let pathname: string;
  try {
    pathname = new URL(raw).pathname;
  } catch {
    return null;
  }
  const match = URL_DIMENSIONS_PATTERN.exec(pathname);
  if (!match) return null;
  const width = Number(match[1]);
  const height = Number(match[2]);
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width <= 0 || height <= 0) {
    return null;
  }
  return { width, height };
}

function trimVariants(variants: MediaVariant[]): void {
  // Array.prototype.sort is stable, so equal bitrate and area keep original order.
  variants.sort(compareMediaVariants);
  if (variants.length > MAX_VARIANTS_PER_MEDIA) {
    variants.length = MAX_VARIANTS_PER_MEDIA;
  }
}

function normalizeVariant(raw: unknown): MediaVariant | null {
  const variant = asRecord(raw);
  if (!variant || variant.content_type !== 'video/mp4') return null;
  const url = variant.url;
  if (typeof url !== 'string' || !isAllowedSourceUrl(url)) return null;
  const bitrateValue = variant.bitrate;
  const bitrate = typeof bitrateValue === 'number' && Number.isFinite(bitrateValue) && bitrateValue > 0
    ? bitrateValue
    : 0;

  const normalized: MediaVariant = { url, bitrate, contentType: 'video/mp4' };
  const dimensions = dimensionsFromUrl(url);
  if (dimensions) {
    normalized.width = dimensions.width;
    normalized.height = dimensions.height;
  }
  return normalized;
}

function normalizeMedia(raw: unknown): MediaItem | null {
  const media = asRecord(raw);
  if (!media) return null;
  const kind = media.type;
  if (kind !== 'video' && kind !== 'animated_gif') return null;

  const videoInfo = asRecord(media.video_info);
  const rawVariantsValue = videoInfo?.variants;
  const rawVariants: unknown[] = Array.isArray(rawVariantsValue) ? rawVariantsValue : [];
  const variants: MediaVariant[] = [];
  const seenUrls = new Set<string>();
  for (const rawVariant of rawVariants) {
    const variant = normalizeVariant(rawVariant);
    if (!variant || seenUrls.has(variant.url)) continue;
    seenUrls.add(variant.url);
    variants.push(variant);
  }
  if (variants.length === 0) return null;
  trimVariants(variants);

  const item: MediaItem = { kind, variants };
  if (typeof media.id_str === 'string' && media.id_str.length > 0) item.id = media.id_str;
  const duration = videoInfo?.duration_millis;
  if (typeof duration === 'number' && Number.isFinite(duration) && duration >= 0) item.durationMs = duration;
  const originalInfo = asRecord(media.original_info);
  const width = positiveNumber(originalInfo?.width);
  const height = positiveNumber(originalInfo?.height);
  if (width !== undefined) item.width = width;
  if (height !== undefined) item.height = height;
  if (typeof media.media_url_https === 'string' && isAllowedThumbnailUrl(media.media_url_https)) {
    item.thumbnailUrl = media.media_url_https;
  }
  return item;
}

function mergeOptionalFields(target: MediaItem, incoming: MediaItem): void {
  if (target.durationMs === undefined && incoming.durationMs !== undefined) target.durationMs = incoming.durationMs;
  if (target.width === undefined && incoming.width !== undefined) target.width = incoming.width;
  if (target.height === undefined && incoming.height !== undefined) target.height = incoming.height;
  if (target.thumbnailUrl === undefined && incoming.thumbnailUrl !== undefined) target.thumbnailUrl = incoming.thumbnailUrl;
}

function mergeMediaItems(existing: MediaItem[], incoming: MediaItem[]): void {
  const indexById = new Map<string, number>();
  existing.forEach((item, index) => {
    if (item.id !== undefined) indexById.set(item.id, index);
  });

  incoming.forEach((item, index) => {
    let target: MediaItem | undefined;
    if (item.id !== undefined) {
      const foundIndex = indexById.get(item.id);
      target = foundIndex === undefined ? undefined : existing[foundIndex];
    } else if (existing[index]?.id === undefined) {
      target = existing[index];
    }

    if (!target) {
      existing.push(item);
      if (item.id !== undefined) indexById.set(item.id, existing.length - 1);
      return;
    }

    mergeOptionalFields(target, item);
    const urls = new Set(target.variants.map(variant => variant.url));
    let added = false;
    for (const variant of item.variants) {
      if (urls.has(variant.url)) continue;
      urls.add(variant.url);
      target.variants.push(variant);
      added = true;
    }
    if (added) trimVariants(target.variants);
  });
}

function cloneMediaItem(item: MediaItem): MediaItem {
  return { ...item, variants: item.variants.map(variant => ({ ...variant })) };
}

export function createExtractionCache(options: ExtractionCacheOptions = {}): ExtractionCache {
  const maxMedia = normalizeLimit(options.maxMedia, DEFAULT_MAX_MEDIA);
  const maxSeen = normalizeLimit(options.maxSeen, DEFAULT_MAX_SEEN);
  const seen = new Set<string>();
  const media = new Map<string, MediaItem[]>();

  function markSeen(statusId: string, newlySeen: string[]): void {
    if (seen.has(statusId)) return;
    seen.add(statusId);
    newlySeen.push(statusId);
    while (seen.size > maxSeen) {
      const oldest = seen.values().next().value;
      if (oldest === undefined) break;
      seen.delete(oldest);
    }
  }

  function storeMedia(statusId: string, items: MediaItem[]): void {
    const existing = media.get(statusId);
    if (existing) {
      mergeMediaItems(existing, items);
      return;
    }
    media.set(statusId, items);
    while (media.size > maxMedia) {
      const oldest = media.keys().next().value;
      if (oldest === undefined) break;
      media.delete(oldest);
    }
  }

  function processNode(node: object, newlySeen: string[]): void {
    if (Array.isArray(node)) return;
    const record = node as UnknownRecord;
    const statusId = resolveStatusId(record);
    if (statusId === null || !hasTweetContent(record)) return;

    const items: MediaItem[] = [];
    for (const rawItem of mediaListFor(record)) {
      const item = normalizeMedia(rawItem);
      if (item) items.push(item);
    }
    markSeen(statusId, newlySeen);
    if (items.length > 0) storeMedia(statusId, items);
  }

  function pushChildren(node: object, stack: object[], budget: number): void {
    if (Array.isArray(node)) {
      for (let index = node.length - 1; index >= 0 && stack.length < budget; index -= 1) {
        const child: unknown = node[index];
        if (child !== null && typeof child === 'object') stack.push(child);
      }
      return;
    }
    const record = node as UnknownRecord;
    const keys = Object.keys(record);
    for (let index = keys.length - 1; index >= 0 && stack.length < budget; index -= 1) {
      const key = keys[index];
      if (key === undefined) continue;
      const child: unknown = record[key];
      if (child !== null && typeof child === 'object') stack.push(child);
    }
  }

  function ingest(payload: unknown, _source?: string): string[] {
    const newlySeen: string[] = [];
    try {
      const visited = new WeakSet<object>();
      const stack: object[] = [];
      if (payload !== null && typeof payload === 'object') stack.push(payload);
      let budget = MAX_NODES_PER_INGEST;

      while (stack.length > 0 && budget > 0) {
        const node = stack.pop();
        if (!node || visited.has(node)) continue;
        visited.add(node);
        budget -= 1;
        try {
          processNode(node, newlySeen);
          pushChildren(node, stack, budget);
        } catch {
          // Ignore malformed objects; keep scanning the rest of the payload.
        }
      }
    } catch {
      // Extraction must never throw into the host page.
    }
    return newlySeen;
  }

  function lookup(statusId: string, forceSeen = false): { seen: boolean; media: MediaItem[] } {
    if (!seen.has(statusId) && !forceSeen) return { seen: false, media: [] };
    const hit = media.get(statusId);
    return { seen: true, media: hit ? hit.map(cloneMediaItem) : [] };
  }

  return {
    ingest,
    lookup,
    keys: () => Array.from(seen),
    get mediaCount() {
      return media.size;
    },
    get seenCount() {
      return seen.size;
    },
  };
}
