import type {
  ConversionSettings,
  ConversionSnapshot,
  JobError,
  JobRecord,
  MediaItem,
  PresetId,
} from './types';

export interface PipelineResult {
  blobUrl: string;
  bytes: number;
  rawGifBytes: number;
  outputWidth: number;
  outputHeight: number;
  durationSec: number;
}

export type OffscreenPhase = 'fetching' | 'converting' | 'optimizing';

export type OffscreenStatus =
  | { state: 'idle' }
  | { state: 'running'; jobId: string; phase: OffscreenPhase }
  | { state: 'result-ready'; jobId: string; result: PipelineResult }
  | { state: 'error'; jobId: string; error: JobError };

/** Returned by the background when an offscreen document exists but does not answer. */
export type OffscreenProbe = OffscreenStatus | { state: 'unresponsive' };

export const OFFSCREEN_BUSY_ERROR = 'Offscreen is busy';

export type StartJobResponse =
  | { ok: true; job: JobRecord }
  | { ok: false; code: 'busy'; job: JobRecord; error: string }
  | { ok: false; code: 'invalid' | 'failed'; error: string; job?: JobRecord };

export type SimpleResponse = { ok: true } | { ok: false; error: string };

export type PopupToBackground =
  | { type: 'XGIF_START_JOB'; statusId: string; preset: PresetId; media: MediaItem }
  | { type: 'XGIF_SET_PRESET'; preset: PresetId }
  | { type: 'XGIF_SET_SETTINGS'; settings: ConversionSettings }
  | { type: 'XGIF_CANCEL_JOB'; jobId: string }
  | { type: 'XGIF_DISMISS_JOB'; jobId: string }
  | { type: 'XGIF_SHOW_IN_FOLDER'; jobId: string }
  | { type: 'XGIF_RECONCILE' };

export type OffscreenToBackground =
  | { type: 'XGIF_JOB_PROGRESS'; jobId: string; phase: OffscreenPhase }
  | { type: 'XGIF_JOB_RESULT'; jobId: string; result: PipelineResult }
  | { type: 'XGIF_JOB_ERROR'; jobId: string; error: JobError };

export type BackgroundToOffscreen =
  | { type: 'XGIF_OFFSCREEN_RUN'; jobId: string; media: MediaItem; conversion: ConversionSnapshot }
  | { type: 'XGIF_OFFSCREEN_STATUS' };

export type OffscreenRunResponse = { ok: true } | { ok: false; error: string };
