import type { MediaItem, MediaVariant, SourceProbe } from '../types';
import { parseFfmpegProbe } from './probe';

const URL_DIMENSIONS_RE = /\/(\d+)x(\d+)/;
const DURATION_RE = /Duration:\s*(\d+):(\d{2}):(\d{2}(?:\.\d+)?)/;
const SIZE_RE = /\b(\d{2,5})x(\d{2,5})\b/;
const FPS_RE = /(\d+(?:\.\d+)?)\s+fps\b/;

function positiveNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null;
}

function variantBitrate(variant: MediaVariant): number {
  return typeof variant.bitrate === 'number' && Number.isFinite(variant.bitrate)
    ? variant.bitrate
    : 0;
}

/**
 * Pixel area used as the variant tie-break: variant dimensions when present,
 * otherwise dimensions embedded in the URL path (for example `/640x360/`).
 */
export function variantPixelArea(variant: MediaVariant): number {
  const width = positiveNumber(variant.width);
  const height = positiveNumber(variant.height);
  if (width !== null && height !== null) return width * height;

  if (typeof variant.url === 'string') {
    try {
      const match = URL_DIMENSIONS_RE.exec(new URL(variant.url).pathname);
      if (match) {
        const urlWidth = positiveNumber(Number(match[1]));
        const urlHeight = positiveNumber(Number(match[2]));
        if (urlWidth !== null && urlHeight !== null) return urlWidth * urlHeight;
      }
    } catch {
      // Unparseable URLs contribute no area; URL validation rejects them later.
    }
  }
  return 0;
}

/**
 * Picks the best MP4 variant: bitrate descending, then pixel area descending,
 * then original order. The chosen URL is validated by the caller before fetch.
 */
export function pickBestVariant(
  media: Pick<MediaItem, 'variants'> | null | undefined,
): MediaVariant | null {
  const variants = Array.isArray(media?.variants) ? media.variants : [];
  const candidates = variants
    .map((variant, index) => ({ variant, index }))
    .filter(
      (candidate): candidate is { variant: MediaVariant; index: number } =>
        candidate.variant !== null && typeof candidate.variant === 'object',
    );
  if (candidates.length === 0) return null;

  let best = candidates[0]!;
  let bestBitrate = variantBitrate(best.variant);
  let bestArea = variantPixelArea(best.variant);
  for (let i = 1; i < candidates.length; i += 1) {
    const candidate = candidates[i]!;
    const bitrate = variantBitrate(candidate.variant);
    const area = variantPixelArea(candidate.variant);
    if (bitrate > bestBitrate || (bitrate === bestBitrate && area > bestArea)) {
      best = candidate;
      bestBitrate = bitrate;
      bestArea = area;
    }
  }
  return best.variant;
}

/**
 * Resolves the source probe from FFmpeg's metadata-only log, falling back to
 * the media item's dimensions/duration when the probe log is incomplete.
 * Frame rate is always required and only comes from FFmpeg.
 */
export function resolveSourceProbe(
  logLines: readonly string[],
  media: Pick<MediaItem, 'width' | 'height' | 'durationMs'> | null | undefined,
): SourceProbe | null {
  const parsed = parseFfmpegProbe([...logLines]);
  if (parsed) return parsed;

  const videoLine = logLines.find((line) => line.includes('Video:'));
  const fpsMatch = videoLine ? FPS_RE.exec(videoLine) : null;
  const fps = fpsMatch ? positiveNumber(Number(fpsMatch[1])) : null;
  if (fps === null) return null;

  const sizeMatch = videoLine ? SIZE_RE.exec(videoLine) : null;
  const width =
    positiveNumber(sizeMatch ? Number(sizeMatch[1]) : undefined) ?? positiveNumber(media?.width);
  const height =
    positiveNumber(sizeMatch ? Number(sizeMatch[2]) : undefined) ?? positiveNumber(media?.height);

  let durationSec: number | null = null;
  for (const line of logLines) {
    const match = DURATION_RE.exec(line);
    if (!match) continue;
    const minutes = Number(match[2]);
    const seconds = Number(match[3]);
    const hours = Number(match[1]);
    if (Number.isFinite(hours) && Number.isFinite(minutes) && Number.isFinite(seconds)) {
      const total = hours * 3600 + minutes * 60 + seconds;
      if (total > 0) durationSec = total;
      break;
    }
  }
  if (durationSec === null) {
    const durationMs = positiveNumber(media?.durationMs);
    if (durationMs !== null) durationSec = durationMs / 1000;
  }

  if (width === null || height === null || durationSec === null) return null;
  return { width, height, durationSec, fps };
}
