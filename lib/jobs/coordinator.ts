import { formatGifFilename } from '../filename';
import type {
  OffscreenPhase,
  OffscreenRunResponse,
  OffscreenStatus,
  PipelineResult,
  SimpleResponse,
  StartJobResponse,
} from '../messages';
import { isPresetId } from '../presets';
import { isAllowedSourceUrl } from '../site';
import type {
  JobError,
  JobRecord,
  JobResult,
  MediaItem,
  PersistedState,
  PresetId,
} from '../types';
import {
  createJobRecord,
  getActiveJob,
  isTerminalState,
  pickNextQueuedJob,
  pruneJobs,
} from './state';

export type BadgeState = 'idle' | 'busy' | 'done' | 'error';

export interface CoordinatorDeps {
  loadState(): Promise<PersistedState>;
  saveState(state: PersistedState): Promise<void>;
  now(): number;
  newId(): string;
  ensureOffscreen(): Promise<void>;
  closeOffscreen(): Promise<void>;
  getOffscreenStatus(): Promise<OffscreenStatus | null>;
  runOffscreen(job: JobRecord): Promise<OffscreenRunResponse>;
  startDownload(blobUrl: string, filename: string): Promise<number>;
  waitForDownload(downloadId: number): Promise<{ savedName?: string }>;
  showDownload(downloadId: number): Promise<void>;
  setBadge(state: BadgeState): Promise<void>;
}

const STATUS_ID_PATTERN = /^\d+$/;
const OFFSCREEN_PHASES: ReadonlySet<string> = new Set(['fetching', 'converting', 'optimizing']);
const BUSY_MESSAGE = 'XGif is still working on the previous GIF.';
const DEFAULT_START_ERROR = 'Could not start the conversion.';
const DEFAULT_SAVE_ERROR = 'Could not save the GIF to Downloads.';
const NOT_IMPLEMENTED = 'Not implemented';

function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message.trim().length > 0) return error.message;
  if (typeof error === 'string' && error.trim().length > 0) return error;
  return fallback;
}

function nonEmptyMessage(value: unknown): string | null {
  if (typeof value !== 'string' || value.trim().length === 0) return null;
  return value;
}

function normalizeJobError(error: JobError): JobError {
  const candidate = (error as Partial<JobError> | null | undefined) ?? {};
  const code =
    typeof candidate.code === 'string' && candidate.code.trim().length > 0
      ? candidate.code
      : 'conversion-failed';
  const message =
    typeof candidate.message === 'string' && candidate.message.trim().length > 0
      ? candidate.message
      : 'Conversion failed.';
  return { code, message };
}

function toJobResult(result: PipelineResult): JobResult {
  return {
    bytes: result.bytes,
    outputWidth: result.outputWidth,
    outputHeight: result.outputHeight,
    rawGifBytes: result.rawGifBytes,
    durationSec: result.durationSec,
  };
}

function validateStartInput(input: { statusId: string; preset: PresetId; media: MediaItem }): string | null {
  if (!input || typeof input.statusId !== 'string' || !STATUS_ID_PATTERN.test(input.statusId)) {
    return 'The post status ID is invalid.';
  }
  if (!isPresetId(input.preset)) {
    return 'The selected quality preset is invalid.';
  }
  const media = input.media as MediaItem | null | undefined;
  if (!media || typeof media !== 'object') {
    return 'The selected media item is missing.';
  }
  if (media.kind !== 'video' && media.kind !== 'animated_gif') {
    return 'The selected media type is not supported.';
  }
  if (!Array.isArray(media.variants) || media.variants.length === 0) {
    return 'The selected media has no video variants.';
  }
  for (const variant of media.variants as unknown[]) {
    if (!variant || typeof variant !== 'object') {
      return 'The selected media has an invalid video variant.';
    }
    const url = (variant as { url?: unknown }).url;
    if (typeof url !== 'string' || !isAllowedSourceUrl(url)) {
      return 'The selected media has a video variant with an unsupported URL.';
    }
  }
  return null;
}

export class JobCoordinator {
  private readonly deps: CoordinatorDeps;
  private readonly savesInFlight = new Set<string>();
  private startGate: Promise<void> = Promise.resolve();

  constructor(deps: CoordinatorDeps) {
    this.deps = deps;
  }

  async init(): Promise<void> {
    await this.reconcile();
  }

  async reconcile(): Promise<void> {
    // Task 8 implements reconciliation after worker restart and popup nudges.
  }

  async setPreset(preset: PresetId): Promise<SimpleResponse> {
    if (!isPresetId(preset)) {
      return { ok: false, error: 'The selected quality preset is invalid.' };
    }
    const state = await this.deps.loadState();
    await this.deps.saveState({ ...state, lastPreset: preset });
    return { ok: true };
  }

  async startJob(input: {
    statusId: string;
    preset: PresetId;
    media: MediaItem;
  }): Promise<StartJobResponse> {
    const validationError = validateStartInput(input);
    if (validationError !== null) {
      return { ok: false, code: 'invalid', error: validationError };
    }

    // Serialize the whole start operation (state check, creation, dispatch) so
    // concurrent start messages cannot both observe an idle queue and create
    // two non-terminal jobs. Later callers wait, then observe the active job.
    const previous = this.startGate;
    let release!: () => void;
    this.startGate = new Promise<void>(resolve => {
      release = resolve;
    });
    try {
      await previous;

      const state = await this.deps.loadState();
      const active = getActiveJob(state.jobs);
      if (active) {
        return { ok: false, code: 'busy', job: active, error: BUSY_MESSAGE };
      }

      const now = this.deps.now();
      const job = createJobRecord({
        id: this.deps.newId(),
        statusId: input.statusId,
        preset: input.preset,
        media: input.media,
        filename: formatGifFilename(new Date(now)),
        now,
      });
      const createdState: PersistedState = { ...state, jobs: pruneJobs([job, ...state.jobs]) };
      await this.deps.saveState(createdState);
      await this.deps.setBadge('busy');

      const next = pickNextQueuedJob(createdState.jobs);
      if (!next) {
        return { ok: false, code: 'failed', error: 'No queued job was found to start.' };
      }
      return await this.dispatchJob(next.id);
    } finally {
      release();
    }
  }

  async handleProgress(jobId: string, phase: OffscreenPhase): Promise<void> {
    if (!OFFSCREEN_PHASES.has(phase)) return;
    if (this.savesInFlight.has(jobId)) return;

    const state = await this.deps.loadState();
    const index = state.jobs.findIndex(job => job.id === jobId);
    const current = index === -1 ? undefined : state.jobs[index];
    if (!current) return;
    if (isTerminalState(current.state) || current.state === 'saving') return;

    const updated: JobRecord = { ...current, state: phase, updatedAt: this.deps.now() };
    const jobs = state.jobs.slice();
    jobs[index] = updated;
    await this.deps.saveState({ ...state, jobs });
  }

  async handleResult(jobId: string, result: PipelineResult): Promise<void> {
    if (this.savesInFlight.has(jobId)) return;
    this.savesInFlight.add(jobId);
    try {
      const initialState = await this.deps.loadState();
      const initialJob = initialState.jobs.find(job => job.id === jobId);
      if (!initialJob || isTerminalState(initialJob.state)) return;

      let downloadId: number;
      if (initialJob.downloadId === undefined) {
        const now = this.deps.now();
        const savingJob: JobRecord = {
          ...initialJob,
          state: 'saving',
          result: toJobResult(result),
          updatedAt: now,
        };
        await this.deps.saveState({
          ...initialState,
          jobs: initialState.jobs.map(job => (job.id === jobId ? savingJob : job)),
        });

        let returnedId: number;
        try {
          returnedId = await this.deps.startDownload(result.blobUrl, initialJob.filename);
        } catch (error) {
          await this.failSave(jobId, errorMessage(error, DEFAULT_SAVE_ERROR));
          return;
        }

        const persisted = await this.mutateJob(jobId, job => ({
          ...job,
          downloadId: returnedId,
          updatedAt: this.deps.now(),
        }));
        if (!persisted) {
          await this.closeOffscreenBestEffort();
          return;
        }
        downloadId = returnedId;
      } else {
        downloadId = initialJob.downloadId;
      }

      try {
        const download = await this.deps.waitForDownload(downloadId);
        const now = this.deps.now();
        await this.mutateJob(jobId, job => ({
          ...job,
          state: 'done',
          ...(download.savedName !== undefined ? { savedName: download.savedName } : {}),
          finishedAt: now,
          updatedAt: now,
        }));
      } catch (error) {
        await this.failSave(jobId, errorMessage(error, DEFAULT_SAVE_ERROR));
        return;
      }

      await this.deps.setBadge('done');
      await this.closeOffscreenBestEffort();
    } finally {
      this.savesInFlight.delete(jobId);
    }
  }

  async handleError(jobId: string, error: JobError): Promise<void> {
    if (this.savesInFlight.has(jobId)) return;

    const state = await this.deps.loadState();
    const index = state.jobs.findIndex(job => job.id === jobId);
    const current = index === -1 ? undefined : state.jobs[index];
    if (!current) return;
    if (isTerminalState(current.state) || current.state === 'saving') return;

    const now = this.deps.now();
    const updated: JobRecord = {
      ...current,
      state: 'error',
      error: normalizeJobError(error),
      finishedAt: now,
      updatedAt: now,
    };
    const jobs = state.jobs.slice();
    jobs[index] = updated;
    await this.deps.saveState({ ...state, jobs: pruneJobs(jobs) });
    await this.deps.setBadge('error');
    await this.closeOffscreenBestEffort();
  }

  async cancelJob(_jobId: string): Promise<SimpleResponse> {
    return { ok: false, error: NOT_IMPLEMENTED };
  }

  async dismissJob(_jobId: string): Promise<SimpleResponse> {
    return { ok: false, error: NOT_IMPLEMENTED };
  }

  async showInFolder(_jobId: string): Promise<SimpleResponse> {
    return { ok: false, error: NOT_IMPLEMENTED };
  }

  private async dispatchJob(jobId: string): Promise<StartJobResponse> {
    const state = await this.deps.loadState();
    const index = state.jobs.findIndex(job => job.id === jobId);
    const current = index === -1 ? undefined : state.jobs[index];
    if (!current) {
      return { ok: false, code: 'failed', error: 'The queued job could not be found.' };
    }

    const now = this.deps.now();
    const fetchingJob: JobRecord = {
      ...current,
      state: 'fetching',
      startedAt: now,
      updatedAt: now,
    };
    const jobs = state.jobs.slice();
    jobs[index] = fetchingJob;
    await this.deps.saveState({ ...state, jobs: pruneJobs(jobs) });

    let response: OffscreenRunResponse;
    try {
      await this.deps.ensureOffscreen();
      response = await this.deps.runOffscreen(fetchingJob);
    } catch (error) {
      return this.failStart(jobId, errorMessage(error, DEFAULT_START_ERROR));
    }
    if (!response.ok) {
      return this.failStart(jobId, nonEmptyMessage(response.error) ?? DEFAULT_START_ERROR);
    }
    return { ok: true, job: fetchingJob };
  }

  private async failStart(jobId: string, message: string): Promise<StartJobResponse> {
    const now = this.deps.now();
    const failed = await this.mutateJob(jobId, job => ({
      ...job,
      state: 'error',
      error: { code: 'start-failed', message },
      finishedAt: now,
      updatedAt: now,
    }));
    await this.deps.setBadge('error');
    await this.closeOffscreenBestEffort();
    if (!failed) return { ok: false, code: 'failed', error: message };
    return { ok: false, code: 'failed', error: message, job: failed };
  }

  private async failSave(jobId: string, message: string): Promise<void> {
    const now = this.deps.now();
    await this.mutateJob(jobId, job => ({
      ...job,
      state: 'error',
      error: { code: 'save-failed', message },
      finishedAt: now,
      updatedAt: now,
    }));
    await this.deps.setBadge('error');
    await this.closeOffscreenBestEffort();
  }

  private async mutateJob(
    jobId: string,
    mutate: (job: JobRecord) => JobRecord,
  ): Promise<JobRecord | null> {
    const state = await this.deps.loadState();
    const index = state.jobs.findIndex(job => job.id === jobId);
    const current = index === -1 ? undefined : state.jobs[index];
    if (!current) return null;
    const updated = mutate(current);
    const jobs = state.jobs.slice();
    jobs[index] = updated;
    await this.deps.saveState({ ...state, jobs: pruneJobs(jobs) });
    return updated;
  }

  private async closeOffscreenBestEffort(): Promise<void> {
    try {
      await this.deps.closeOffscreen();
    } catch {
      // Closing is best-effort cleanup; the job result is already persisted.
    }
  }
}
