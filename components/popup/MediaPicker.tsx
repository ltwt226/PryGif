import { useState } from 'react';
import { formatDuration } from '../../lib/popup/view';
import { isAllowedThumbnailUrl } from '../../lib/site';
import type { MediaItem } from '../../lib/types';

export interface MediaPickerProps {
  media: readonly MediaItem[];
  selectedIndex: number;
  onSelect(index: number): void;
}

function formatDimensions(width: number | undefined, height: number | undefined): string | null {
  if (typeof width !== 'number' || typeof height !== 'number') return null;
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return null;
  return `${width}×${height}`;
}

function describeMediaItem(item: MediaItem): string {
  const parts = [item.kind === 'animated_gif' ? 'GIF' : 'Video'];
  const duration = formatDuration(item.durationMs);
  if (duration !== null) parts.push(duration);
  const dimensions = formatDimensions(item.width, item.height);
  if (dimensions !== null) parts.push(dimensions);
  return parts.join(' · ');
}

function describeBestVariant(item: MediaItem): string | null {
  const variant = item.variants[0];
  if (!variant) return null;
  const parts = ['MP4'];
  const dimensions = formatDimensions(variant.width, variant.height);
  if (dimensions !== null) parts.push(dimensions);
  parts.push('highest quality selected');
  return parts.join(' · ');
}

function allowedThumbnailUrl(item: MediaItem): string | null {
  const raw = item.thumbnailUrl;
  if (typeof raw !== 'string' || raw.length === 0) return null;
  return isAllowedThumbnailUrl(raw) ? raw : null;
}

function MediaThumbnail({ url }: { url: string | null }) {
  const [failed, setFailed] = useState(false);

  if (url === null || failed) {
    return <span className="prygif-thumb prygif-thumb-placeholder" aria-hidden="true" />;
  }

  return (
    <img
      className="prygif-thumb"
      src={url}
      alt=""
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
    />
  );
}

export function MediaPicker({ media, selectedIndex, onSelect }: MediaPickerProps) {
  const first = media[0];
  if (first === undefined) return null;

  if (media.length === 1) {
    const variantSummary = describeBestVariant(first);
    return (
      <div className="prygif-media">
        <p className="prygif-section-label">Found 1 video/GIF item</p>
        <div className="prygif-media-summary">
          <p className="prygif-media-title">{describeMediaItem(first)}</p>
          {variantSummary !== null ? <p className="prygif-media-meta">{variantSummary}</p> : null}
        </div>
      </div>
    );
  }

  return (
    <div className="prygif-media">
      <p className="prygif-section-label">Found {media.length} video/GIF items</p>
      <div className="prygif-media-options" role="radiogroup" aria-label="Media">
        {media.map((item, index) => {
          const selected = index === selectedIndex;
          const thumbnailUrl = allowedThumbnailUrl(item);
          return (
            <label key={`${index}-${item.id ?? ''}`} className={`prygif-option${selected ? ' is-selected' : ''}`}>
              <input
                type="radio"
                name="prygif-media-choice"
                value={index}
                checked={selected}
                onChange={() => onSelect(index)}
              />
              <MediaThumbnail key={thumbnailUrl ?? 'placeholder'} url={thumbnailUrl} />
              <span className="prygif-media-label">{describeMediaItem(item)}</span>
            </label>
          );
        })}
      </div>
    </div>
  );
}
