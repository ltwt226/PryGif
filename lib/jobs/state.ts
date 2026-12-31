import { browser } from 'wxt/browser';
import { DEFAULT_PRESET, isPresetId } from '../presets';
import { isConversionSnapshot } from '../settings';
import type {
  ConversionSnapshot,
  JobError,
  JobRecord,
  JobResult,
  JobState,
  MediaItem,
  MediaVariant,
  PersistedState,
  PresetId,
} from '../types';

export const STATE_STORAGE_KEY = 'prygif.state.v1';
// Keep only the latest terminal notification: a new job/result replaces the previous one.
export const MAX_TERMINAL_JOBS = 1;

const TERMINAL_STATES: ReadonlySet<JobState> = new Set(['done', 'error', 'cancelled']);
const NON_TERMINAL_STATES: ReadonlySet<JobState> = new Set([
  'queued',
  'fetching',
  'converting',
  'optimizing',
  'saving',
]);
const JOB_STATES: ReadonlySet<string> = new Set<string>([...TERMINAL_STATES, ...NON_TERMINAL_STATES]);
const CANCELLABLE_STATES: ReadonlySet<JobState> = new Set(['queued', 'fetching', 'converting', 'optimizing']);

type UnknownRecord = Record<string, unknown>;

function asRecord(value: unknown): UnknownRecord | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as UnknownRecord)
    : null;
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isOptionalNumber(value: unknown, predicate: (value: number) => boolean = () => true): boolean {
  return value === undefined || (isFiniteNumber(value) && predicate(value));
}

function isOptionalString(value: unknown): boolean {
  return value === undefined || typeof value === 'string';
}

function isJobState(value: unknown): value is JobState {
  return typeof value === 'string' && JOB_STATES.has(value);
}

function isMediaVariant(value: unknown): value is MediaVariant {
  const variant = asRecord(value);
  if (!variant) return false;
  return (
    isNonEmptyString(variant.url) &&
    isFiniteNumber(variant.bitrate) &&
    variant.bitrate >= 0 &&
    variant.contentType === 'video/mp4' &&
    isOptionalNumber(variant.width, width => width > 0) &&
    isOptionalNumber(variant.height, height => height > 0)
  );
}

function isMediaItem(value: unknown): value is MediaItem {
  const media = asRecord(value);
  if (!media) return false;
  return (
    isOptionalString(media.id) &&
    (media.kind === 'video' || media.kind === 'animated_gif') &&
    isOptionalNumber(media.durationMs, durationMs => durationMs >= 0) &&
    isOptionalNumber(media.width, width => width > 0) &&
    isOptionalNumber(media.height, height => height > 0) &&
    isOptionalString(media.thumbnailUrl) &&
    Array.isArray(media.variants) &&
    media.variants.length > 0 &&
    media.variants.every(isMediaVariant)
  );
}

function isJobResult(value: unknown): value is JobResult {
  const result = asRecord(value);
  if (!result) return false;
  return (
    isFiniteNumber(result.bytes) &&
    result.bytes >= 0 &&
    isOptionalNumber(result.outputWidth, width => width > 0) &&
    isOptionalNumber(result.outputHeight, height => height > 0) &&
    isOptionalNumber(result.rawGifBytes, rawGifBytes => rawGifBytes >= 0) &&
    isOptionalNumber(result.durationSec, durationSec => durationSec >= 0)
  );
}

function isJobError(value: unknown): value is JobError {
  const error = asRecord(value);
  return error !== null && typeof error.code === 'string' && typeof error.message === 'string';
}

function isJobRecord(value: unknown): value is JobRecord {
  const job = asRecord(value);
  if (!job) return false;
  return (
    isNonEmptyString(job.id) &&
    job.schemaVersion === 1 &&
    isNonEmptyString(job.statusId) &&
    isPresetId(job.preset) &&
    (job.conversion === undefined || isConversionSnapshot(job.conversion)) &&
    isMediaItem(job.media) &&
    isJobState(job.state) &&
    isFiniteNumber(job.createdAt) &&
    isFiniteNumber(job.updatedAt) &&
    isOptionalNumber(job.startedAt) &&
    isOptionalNumber(job.finishedAt) &&
    isNonEmptyString(job.filename) &&
    isOptionalNumber(job.downloadId) &&
    isOptionalString(job.savedName) &&
    (job.result === undefined || isJobResult(job.result)) &&
    (job.error === undefined || isJobError(job.error))
  );
}

export function createDefaultState(): PersistedState {
  return { version: 1, lastPreset: DEFAULT_PRESET, jobs: [] };
}

export function normalizeState(raw: unknown): PersistedState {
  const record = asRecord(raw);
  if (!record || record.version !== 1) return createDefaultState();

  const rawPreset = record.lastPreset;
  const lastPreset: PresetId = isPresetId(rawPreset) ? rawPreset : DEFAULT_PRESET;
  const rawJobs: unknown[] = Array.isArray(record.jobs) ? record.jobs : [];
  const jobs = rawJobs.filter(isJobRecord);
  return { version: 1, lastPreset, jobs: pruneJobs(jobs) };
}

export function pruneJobs(jobs: JobRecord[]): JobRecord[] {
  let terminalCount = 0;
  const kept: JobRecord[] = [];
  for (const job of jobs) {
    if (isTerminalState(job.state)) {
      if (terminalCount >= MAX_TERMINAL_JOBS) continue;
      terminalCount += 1;
    }
    kept.push(job);
  }
  return kept;
}

export async function loadState(): Promise<PersistedState> {
  const stored = await browser.storage.local.get(STATE_STORAGE_KEY);
  return normalizeState(stored?.[STATE_STORAGE_KEY]);
}

export async function saveState(state: PersistedState): Promise<void> {
  await browser.storage.local.set({ [STATE_STORAGE_KEY]: state });
}

export function createJobRecord(input: {
  id: string;
  statusId: string;
  preset: PresetId;
  conversion: ConversionSnapshot;
  media: MediaItem;
  filename: string;
  now: number;
}): JobRecord {
  return {
    id: input.id,
    schemaVersion: 1,
    statusId: input.statusId,
    preset: input.preset,
    conversion: { ...input.conversion },
    media: input.media,
    state: 'queued',
    createdAt: input.now,
    updatedAt: input.now,
    filename: input.filename,
  };
}

export function isTerminalState(state: JobState): boolean {
  return TERMINAL_STATES.has(state);
}

export function isNonTerminal(state: JobState): boolean {
  return NON_TERMINAL_STATES.has(state);
}

export function canCancel(job: JobRecord): boolean {
  return CANCELLABLE_STATES.has(job.state);
}

export function getActiveJob(jobs: JobRecord[]): JobRecord | null {
  // Queue-friendly: prefer the executing (non-queued) job over a waiting one
  // when both exist; with only queued jobs the first queued job is active.
  return (
    jobs.find(job => isNonTerminal(job.state) && job.state !== 'queued') ??
    jobs.find(job => job.state === 'queued') ??
    null
  );
}

export function getDisplayJob(jobs: JobRecord[]): JobRecord | null {
  return getActiveJob(jobs) ?? jobs[0] ?? null;
}

export function pickNextQueuedJob(jobs: JobRecord[]): JobRecord | null {
  for (let index = jobs.length - 1; index >= 0; index -= 1) {
    const job = jobs[index];
    if (job?.state === 'queued') return job;
  }
  return null;
}
