import type { ExtractResponse } from '../extraction/protocol';
import { isNonTerminal } from '../jobs/state';
import type { ConversionSettings, JobRecord, MediaItem, PresetId } from '../types';

/** Selected clips longer than this (strictly) get the long-clip warning. */
export const LONG_CLIP_WARNING_MS = 60_000;

const DASH = '—';

/** Formats a byte count using 1024-based units: B, KB (1 decimal), MB (2 decimals). */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return DASH;
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/** Formats a media duration in milliseconds as seconds with one decimal, or null when unknown. */
export function formatDuration(durationMs: number | undefined): string | null {
  if (typeof durationMs !== 'number' || !Number.isFinite(durationMs) || durationMs < 0) return null;
  return `${(durationMs / 1000).toFixed(1)} s`;
}

export type ExtractionViewState =
  | { phase: 'loading' }
  | { phase: 'ready'; response: ExtractResponse }
  | { phase: 'error'; message: string };

export type PopupPage = { supported: false } | { supported: true; handle: string; statusId: string };

export interface PopupViewModel {
  page: PopupPage | null;
  extraction: ExtractionViewState;
  selectedMediaIndex: number;
  preset: PresetId;
  /** Current conversion defaults shown in Settings and the Quality hints. */
  settings: ConversionSettings;
  /** Whether the Settings screen replaces the normal popup body. */
  settingsOpen: boolean;
  /** Error from the latest failed settings save, shown inside Settings. */
  settingsError?: string | null;
  /** Current active job if any, else the latest job. */
  job: JobRecord | null;
  /** Extension manifest version shown in the popup header. */
  version: string;
  actionError?: string | null;
  starting?: boolean;
}

export interface PopupActions {
  onSelectMedia(index: number): void;
  onSelectPreset(preset: PresetId): void;
  onOpenSettings(): void;
  onCloseSettings(): void;
  onChangeSettings(settings: ConversionSettings): void;
  onGrab(): void;
  onCancel(jobId: string): void;
  onDismiss(jobId: string): void;
  onShowInFolder(jobId: string): void;
}

/** Usable media for a found extraction result; empty for every other extraction state. */
export function getFoundMedia(extraction: ExtractionViewState): readonly MediaItem[] {
  if (extraction.phase !== 'ready') return [];
  const { response } = extraction;
  if (!response.ok || response.status !== 'found') return [];
  return response.media;
}

/** Safely resolves the selected media item, tolerating missing or out-of-range indices. */
export function getSelectedMedia(media: readonly MediaItem[], index: number): MediaItem | null {
  if (!Number.isInteger(index) || index < 0 || index >= media.length) return null;
  return media[index] ?? null;
}

export function isGrabDisabled(view: PopupViewModel): boolean {
  if (view.page === null || !view.page.supported) return true;
  if (view.starting === true) return true;
  if (view.job !== null && isNonTerminal(view.job.state)) return true;
  const media = getFoundMedia(view.extraction);
  return getSelectedMedia(media, view.selectedMediaIndex) === null;
}

export function shouldNudgeReconcile(job: JobRecord | null): boolean {
  return job !== null && isNonTerminal(job.state);
}

/** Visible post-handle label; generic /i/web/status URLs have no real handle. */
export function formatPostHandle(handle: string): string {
  return handle === 'i/web' ? 'Post' : `@${handle}`;
}

function announcedFilename(job: JobRecord): string {
  if (typeof job.savedName === 'string') {
    const name = job.savedName.trim().split(/[\\/]/).pop() ?? '';
    if (name.length > 0) return name;
  }
  return job.filename;
}

/** Text announced by the popup's persistent polite status region for the current job. */
export function jobStatusAnnouncement(job: JobRecord | null): string {
  if (job === null) return '';
  switch (job.state) {
    case 'queued':
    case 'fetching':
    case 'converting':
      return 'Job status: Converting…';
    case 'optimizing':
    case 'saving':
      return 'Job status: Optimizing…';
    case 'done':
      return `Job status: Saved to Downloads. ${announcedFilename(job)}`;
    case 'error': {
      const message = typeof job.error?.message === 'string' ? job.error.message.trim() : '';
      return message.length > 0
        ? `Job status: Couldn't create this GIF. ${message}`
        : "Job status: Couldn't create this GIF";
    }
    case 'cancelled':
      return 'Job status: Stopped. No file was saved.';
  }
}
