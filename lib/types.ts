export const PRESET_IDS = ['match-source', 'balanced', 'compact'] as const;

export type PresetId = (typeof PRESET_IDS)[number];

export interface PresetDef {
  id: PresetId;
  label: string;
  maxShortSide: number;
  maxFps: number | null;
}

export interface ConversionSettings {
  lossy: number;
  fpsCaps: Record<PresetId, number | null>;
}

export interface ConversionSnapshot {
  maxShortSide: number;
  maxFps: number | null;
  lossy: number;
}

export interface MediaVariant {
  url: string;
  bitrate: number;
  width?: number;
  height?: number;
  contentType: 'video/mp4';
}

export interface MediaItem {
  id?: string;
  kind: 'video' | 'animated_gif';
  durationMs?: number;
  width?: number;
  height?: number;
  thumbnailUrl?: string;
  variants: MediaVariant[];
}

export type JobState =
  | 'queued'
  | 'fetching'
  | 'converting'
  | 'optimizing'
  | 'saving'
  | 'done'
  | 'error'
  | 'cancelled';

export interface JobError {
  code: string;
  message: string;
}

export interface JobResult {
  bytes: number;
  outputWidth?: number;
  outputHeight?: number;
  rawGifBytes?: number;
  durationSec?: number;
}

export interface JobRecord {
  id: string;
  schemaVersion: 1;
  statusId: string;
  preset: PresetId;
  /** Resolved conversion values captured when the job is created; absent on legacy records. */
  conversion?: ConversionSnapshot;
  media: MediaItem;
  state: JobState;
  createdAt: number;
  updatedAt: number;
  startedAt?: number;
  finishedAt?: number;
  filename: string;
  downloadId?: number;
  savedName?: string;
  result?: JobResult;
  error?: JobError;
}

export interface PersistedState {
  version: 1;
  lastPreset: PresetId;
  jobs: JobRecord[];
}

export interface OutputPlan {
  width: number;
  height: number;
  fps: number;
  scaleFilter?: string;
  fpsFilter?: string;
}

export interface SourceProbe {
  width: number;
  height: number;
  durationSec: number;
  fps: number;
}
