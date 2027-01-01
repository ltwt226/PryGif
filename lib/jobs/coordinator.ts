import { formatGifFilename } from '../filename';
import {
  OFFSCREEN_BUSY_ERROR,
  type OffscreenPhase,
  type OffscreenProbe,
  type OffscreenRunResponse,
  type PipelineResult,
  type SimpleResponse,
  type StartJobResponse,
} from '../messages';
import { sanitizeMediaItem, sanitizeMediaVariant } from '../media';
import { isPresetId } from '../presets';
import {
  createConversionSnapshot,
  isValidConversionSettings,
  normalizeSettings,
} from '../settings';
import type {
  ConversionSettings,
  JobError,
  JobRecord,
  JobResult,
  MediaItem,
  PersistedState,
  PresetId,
} from '../types';
import {
  canCancel,
  createJobRecord,
  getActiveJob,
  isTerminalState,
  pickNextQueuedJob,
  pruneJobs,
} from './state';

export type BadgeState = 'idle' | 'busy' | 'done' | 'error';

interface SaveFlowOutcome {
  ran: boolean;
  completed: boolean;
}

export interface CoordinatorDeps {
  loadState(): Promise<PersistedState>;
  saveState(state: PersistedState): Promise<void>;
  loadSettings(): Promise<ConversionSettings>;
  saveSettings(settings: ConversionSettings): Promise<void>;
  now(): number;
  newId(): string;
  ensureOffscreen(): Promise<void>;
  closeOffscreen(): Promise<void>;
  getOffscreenStatus(): Promise<OffscreenProbe | null>;
  runOffscreen(job: JobRecord): Promise<OffscreenRunResponse>;
  startDownload(blobUrl: string, filename: string): Promise<number>;
  waitForDownload(downloadId: number): Promise<{ savedName?: string }>;
  showDownload(downloadId: number): Promise<void>;
  setBadge(state: BadgeState): Promise<void>;
}

const STATUS_ID_PATTERN = /^\d+$/;
const OFFSCREEN_PHASES: ReadonlySet<string> = new Set(['fetching', 'converting', 'optimizing']);
const BUSY_MESSAGE = 'PryGif is still working on the previous GIF.';
const DEFAULT_START_ERROR = 'Could not start the conversion.';
const DEFAULT_SAVE_ERROR = 'Could not save the GIF to Downloads.';
const CANCEL_SAVING_ERROR = 'The GIF is already being saved.';
const CANCEL_FINISHED_ERROR = 'The job has already finished.';
const CANCEL_REFUSED_ERROR = 'This job cannot be cancelled.';
const JOB_NOT_FOUND_ERROR = 'The job could not be found.';
const DISMISS_NOT_TERMINAL_ERROR = 'Only finished jobs can be dismissed.';
const SAVE_INTERRUPTED_MESSAGE = 'Save was interrupted; try again';
const INTERRUPTED_MESSAGE = 'The GIF was interrupted. Please try again.';
const SHOW_NO_DOWNLOAD_ERROR = 'This GIF has no saved download to show.';
const SHOW_FAILED_ERROR = 'Could not show the GIF in its folder.';
const SETTINGS_INVALID_ERROR = 'The settings are invalid.';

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

function badgeForJobs(jobs: JobRecord[], completedSaveJobId: string | null = null): BadgeState {
  if (jobs.some(job => !isTerminalState(job.state))) return 'busy';
  if (jobs[0]?.state === 'error') return 'error';
  if (
    completedSaveJobId !== null &&
    jobs.some(job => job.id === completedSaveJobId && job.state === 'done')
  ) {
    return 'done';
  }
  return 'idle';
}

function terminalStartFailure(job: JobRecord): StartJobResponse {
  return {
    ok: false,
    code: 'failed',
    error:
      job.error?.message ??
      (job.state === 'cancelled'
        ? 'The job was cancelled.'
        : 'The job is no longer running.'),
    job,
  };
}

function cancelRefusal(job: JobRecord | undefined): string | null {
  if (!job) return JOB_NOT_FOUND_ERROR;
  if (job.state === 'saving') return CANCEL_SAVING_ERROR;
  if (isTerminalState(job.state)) return CANCEL_FINISHED_ERROR;
  if (!canCancel(job)) return CANCEL_REFUSED_ERROR;
  return null;
}

function isStaleOffscreen(status: OffscreenProbe | null, jobs: JobRecord[]): boolean {
  if (!status) return false;
  if (status.state === 'idle' || status.state === 'unresponsive') return true;
  const owner = jobs.find(job => job.id === status.jobId);
  return !owner || isTerminalState(owner.state);
}

function isOffscreenBusy(response: OffscreenRunResponse): boolean {
  return (
    !response.ok &&
    response.error.trim().toLowerCase() === OFFSCREEN_BUSY_ERROR.toLowerCase()
  );
}

function validateStartMedia(input: { media: MediaItem }): { media: MediaItem } | { error: string } {
  const rawMedia = input.media as MediaItem | null | undefined;
  if (!rawMedia || typeof rawMedia !== 'object') {
    return { error: 'The selected media item is missing.' };
  }
  if (rawMedia.kind !== 'video' && rawMedia.kind !== 'animated_gif') {
    return { error: 'The selected media type is not supported.' };
  }
  if (!Array.isArray(rawMedia.variants) || rawMedia.variants.length === 0) {
    return { error: 'The selected media has no video variants.' };
  }
  for (const rawVariant of rawMedia.variants as unknown[]) {
    if (!sanitizeMediaVariant(rawVariant)) {
      return { error: 'The selected media has an invalid video variant.' };
    }
  }
  const media = sanitizeMediaItem(rawMedia);
  if (!media) {
    return { error: 'The selected media item is invalid.' };
  }
  return { media };
}

function validateStartInput(input: {
  statusId: string;
  preset: PresetId;
  media: MediaItem;
}): { media: MediaItem } | { error: string } {
  if (!input || typeof input.statusId !== 'string' || !STATUS_ID_PATTERN.test(input.statusId)) {
    return { error: 'The post status ID is invalid.' };
  }
  if (!isPresetId(input.preset)) {
    return { error: 'The selected quality preset is invalid.' };
  }
  return validateStartMedia(input);
}

class SerialGate {
  private tail: Promise<void> = Promise.resolve();

  async run<T>(work: () => Promise<T>): Promise<T> {
    const previous = this.tail;
    let release!: () => void;
    this.tail = new Promise<void>(resolve => {
      release = resolve;
    });
    try {
      await previous;
      return await work();
    } finally {
      release();
    }
  }
}

export class JobCoordinator {
  private readonly deps: CoordinatorDeps;
  private readonly savesInFlight = new Set<string>();
  private readonly dispatching = new Set<string>();
  private readonly startGate = new SerialGate();
  private readonly stateGate = new SerialGate();
  private readonly reconcileGate = new SerialGate();
  private readonly cleanupGate = new SerialGate();

  constructor(deps: CoordinatorDeps) {
    this.deps = deps;
  }

  async init(): Promise<void> {
    await this.reconcile();
  }

  async reconcile(): Promise<void> {
    await this.reconcileGate.run(() => this.reconcileOnce());
  }

  private async reconcileOnce(): Promise<void> {
    let status: OffscreenProbe | null;
    try {
      status = await this.deps.getOffscreenStatus();
    } catch {
      status = null;
    }

    let dispatchedJobId: string | null = null;
    let saveFlowRan = false;
    let completedSaveJobId: string | null = null;
    const recordSave = (jobId: string, outcome: SaveFlowOutcome): void => {
      if (outcome.ran) saveFlowRan = true;
      if (outcome.completed) completedSaveJobId = jobId;
    };

    // A live result-ready offscreen job enters the idempotent save flow. A job
    // already saving with a downloadId only resumes waiting; one saving without
    // a downloadId fails as interrupted rather than risk a duplicate download.
    if (status !== null && status.state === 'result-ready') {
      recordSave(status.jobId, await this.runSaveFlow(status.jobId, status.result, false));
    }

    // Recover every non-queued job that has no healthy live offscreen owner.
    const snapshot = await this.deps.loadState();
    for (const snapshotJob of snapshot.jobs) {
      if (isTerminalState(snapshotJob.state) || snapshotJob.state === 'queued') continue;

      const fresh = await this.deps.loadState();
      const current = fresh.jobs.find(job => job.id === snapshotJob.id);
      if (!current || isTerminalState(current.state) || current.state === 'queued') continue;
      // Jobs owned by an in-flight handler in this worker instance are healthy
      // even if the offscreen status has not caught up yet.
      if (this.savesInFlight.has(current.id) || this.dispatching.has(current.id)) continue;

      if (
        status !== null &&
        status.state === 'running' &&
        status.jobId === current.id &&
        current.state !== 'saving'
      ) {
        // Reattach to the healthy live offscreen job; leave its record untouched.
        continue;
      }
      if (status !== null && status.state === 'result-ready' && status.jobId === current.id) {
        // Already handled above (or owned by an in-flight save); never fail it.
        continue;
      }

      if (current.state === 'saving') {
        if (current.downloadId !== undefined) {
          recordSave(current.id, await this.resumeSave(current.id, current.downloadId, false));
        } else {
          await this.failJob(
            current.id,
            { code: 'save-interrupted', message: SAVE_INTERRUPTED_MESSAGE },
            false,
            job => job.state === 'saving' && job.downloadId === undefined,
          );
        }
        continue;
      }

      if (status !== null && status.state === 'error' && status.jobId === current.id) {
        // The offscreen document retained the real failure reason; apply it
        // instead of inferring an interruption.
        await this.failJob(
          current.id,
          normalizeJobError(status.error),
          false,
          job => job.state !== 'saving' && !this.savesInFlight.has(job.id),
        );
        continue;
      }

      await this.failJob(
        current.id,
        { code: 'interrupted', message: INTERRUPTED_MESSAGE },
        false,
        job => job.state !== 'saving' && !this.savesInFlight.has(job.id),
      );
    }

    // Queued jobs: dispatch the oldest when nothing is active and offscreen is
    // idle or absent; otherwise a queued job with no live owner is interrupted.
    const beforeQueued = await this.deps.loadState();
    const queuedIds = beforeQueued.jobs
      .filter(job => job.state === 'queued')
      .map(job => job.id);
    if (queuedIds.length > 0) {
      const hasNonQueuedActive = beforeQueued.jobs.some(
        job => !isTerminalState(job.state) && job.state !== 'queued',
      );
      // A retained error status is stale for queue purposes: it has no live
      // owner, and dispatch's busy retry replaces the document if needed.
      const offscreenIdleOrAbsent =
        status === null || status.state === 'idle' || status.state === 'error';
      if (!hasNonQueuedActive && offscreenIdleOrAbsent) {
        await this.startGate.run(async () => {
          const latest = await this.deps.loadState();
          if (latest.jobs.some(job => !isTerminalState(job.state) && job.state !== 'queued')) {
            return;
          }
          const next = pickNextQueuedJob(latest.jobs);
          if (!next) return;
          dispatchedJobId = next.id;
          await this.dispatchJob(next.id);
        });
      } else {
        for (const jobId of queuedIds) {
          await this.failJob(
            jobId,
            { code: 'interrupted', message: INTERRUPTED_MESSAGE },
            false,
            job => job.state === 'queued' && !this.savesInFlight.has(job.id),
          );
        }
      }
    }

    await this.closeStaleOffscreenIfSafe(status, saveFlowRan, dispatchedJobId);
    const finalState = await this.deps.loadState();
    await this.deps.setBadge(badgeForJobs(finalState.jobs, completedSaveJobId));
  }

  // Stale-offscreen cleanup must never close a document that an in-flight
  // dispatch or save owns: the recovery loop deliberately skips those jobs, so
  // they remain non-terminal. Serialize the close against startJob and
  // re-check fresh state (and in-flight ownership) under the start gate.
  private async closeStaleOffscreenIfSafe(
    status: OffscreenProbe | null,
    saveFlowRan: boolean,
    dispatchedJobId: string | null,
  ): Promise<void> {
    if (dispatchedJobId !== null) return;
    if (this.dispatching.size > 0 || this.savesInFlight.size > 0) return;
    await this.startGate.run(async () => {
      if (this.dispatching.size > 0 || this.savesInFlight.size > 0) return;
      const latest = await this.deps.loadState();
      if (latest.jobs.some(job => !isTerminalState(job.state))) return;
      if (!saveFlowRan && !isStaleOffscreen(status, latest.jobs)) return;
      await this.closeOffscreenBestEffort();
    });
  }

  async setPreset(preset: PresetId): Promise<SimpleResponse> {
    if (!isPresetId(preset)) {
      return { ok: false, error: 'The selected quality preset is invalid.' };
    }
    await this.stateGate.run(async () => {
      const state = await this.deps.loadState();
      await this.deps.saveState({ ...state, lastPreset: preset });
    });
    return { ok: true };
  }

  async setSettings(settings: unknown): Promise<SimpleResponse> {
    if (!isValidConversionSettings(settings)) {
      return { ok: false, error: SETTINGS_INVALID_ERROR };
    }
    const canonical: ConversionSettings = {
      lossy: settings.lossy,
      fpsCaps: { ...settings.fpsCaps },
    };
    await this.stateGate.run(async () => {
      await this.deps.saveSettings({
        lossy: canonical.lossy,
        fpsCaps: { ...canonical.fpsCaps },
      });
    });
    return { ok: true };
  }

  async startJob(input: {
    statusId: string;
    preset: PresetId;
    media: MediaItem;
  }): Promise<StartJobResponse> {
    const validation = validateStartInput(input);
    if ('error' in validation) {
      return { ok: false, code: 'invalid', error: validation.error };
    }
    const media = validation.media;

    // Serialize the whole start operation (state check, creation, dispatch) so
    // concurrent start messages cannot both observe an idle queue and create
    // two non-terminal jobs. Later callers wait, then observe the active job.
    return await this.startGate.run<StartJobResponse>(async () => {
      // Hold cleanupGate across job creation so an older job's terminal
      // cleanup cannot close this job's offscreen document or overwrite its
      // badge. Cleanup only takes cleanupGate (never startGate/stateGate), so
      // this lock order cannot deadlock.
      const created = await this.cleanupGate.run(() =>
        this.stateGate.run<
          { busy: true; active: JobRecord } | { busy: false; nextId: string | null }
        >(async () => {
          const state = await this.deps.loadState();
          const active = getActiveJob(state.jobs);
          if (active) {
            return { busy: true, active };
          }

          const now = this.deps.now();
          const settings = normalizeSettings(await this.deps.loadSettings());
          const job = createJobRecord({
            id: this.deps.newId(),
            statusId: input.statusId,
            preset: input.preset,
            conversion: createConversionSnapshot(input.preset, settings),
            media,
            filename: formatGifFilename(new Date(now)),
            now,
          });
          const createdState: PersistedState = { ...state, jobs: pruneJobs([job, ...state.jobs]) };
          await this.deps.saveState(createdState);
          await this.deps.setBadge('busy');

          return { busy: false, nextId: pickNextQueuedJob(createdState.jobs)?.id ?? null };
        }),
      );

      if (created.busy) {
        return { ok: false, code: 'busy', job: created.active, error: BUSY_MESSAGE };
      }
      if (created.nextId === null) {
        return { ok: false, code: 'failed', error: 'No queued job was found to start.' };
      }
      return await this.dispatchJob(created.nextId);
    });
  }

  async handleProgress(jobId: string, phase: OffscreenPhase): Promise<void> {
    if (!OFFSCREEN_PHASES.has(phase)) return;
    if (this.savesInFlight.has(jobId)) return;

    await this.updateJob(jobId, job => {
      if (job.state === 'saving') return null;
      return { ...job, state: phase, updatedAt: this.deps.now() };
    });
  }

  async handleResult(jobId: string, result: PipelineResult): Promise<void> {
    await this.runSaveFlow(jobId, result, true);
  }

  async handleError(jobId: string, error: JobError): Promise<void> {
    if (this.savesInFlight.has(jobId)) return;

    const failed = await this.updateJob(jobId, job => {
      if (job.state === 'saving') return null;
      const now = this.deps.now();
      return {
        ...job,
        state: 'error',
        error: normalizeJobError(error),
        finishedAt: now,
        updatedAt: now,
      };
    });
    if (!failed) return;
    await this.finalizeTerminalState();
  }

  async cancelJob(jobId: string): Promise<SimpleResponse> {
    const state = await this.deps.loadState();
    const current = state.jobs.find(job => job.id === jobId);
    const refusal = cancelRefusal(current);
    if (refusal !== null) {
      return { ok: false, error: refusal };
    }

    // Persist the terminal state before closing the offscreen document so any
    // late progress/result/error messages that arrive during the close are
    // ignored and can never start a download.
    const cancelled = await this.updateJob(jobId, job => {
      if (!canCancel(job)) return null;
      const now = this.deps.now();
      return { ...job, state: 'cancelled', finishedAt: now, updatedAt: now };
    });
    if (!cancelled) {
      const fresh = (await this.deps.loadState()).jobs.find(job => job.id === jobId);
      return { ok: false, error: cancelRefusal(fresh) ?? CANCEL_REFUSED_ERROR };
    }

    await this.finalizeTerminalState();
    return { ok: true };
  }

  async dismissJob(jobId: string): Promise<SimpleResponse> {
    const state = await this.deps.loadState();
    const current = state.jobs.find(job => job.id === jobId);
    if (!current) {
      return { ok: false, error: JOB_NOT_FOUND_ERROR };
    }
    if (!isTerminalState(current.state)) {
      return { ok: false, error: DISMISS_NOT_TERMINAL_ERROR };
    }

    return await this.stateGate.run<SimpleResponse>(async () => {
      const latest = await this.deps.loadState();
      const index = latest.jobs.findIndex(job => job.id === jobId);
      const target = index === -1 ? undefined : latest.jobs[index];
      if (!target) {
        return { ok: false, error: JOB_NOT_FOUND_ERROR };
      }
      if (!isTerminalState(target.state)) {
        return { ok: false, error: DISMISS_NOT_TERMINAL_ERROR };
      }
      const jobs = latest.jobs.slice();
      jobs.splice(index, 1);
      const nextState: PersistedState = { ...latest, jobs: pruneJobs(jobs) };
      await this.deps.saveState(nextState);
      await this.deps.setBadge(badgeForJobs(nextState.jobs));
      return { ok: true };
    });
  }

  async showInFolder(jobId: string): Promise<SimpleResponse> {
    const state = await this.deps.loadState();
    const job = state.jobs.find(item => item.id === jobId);
    if (!job) {
      return { ok: false, error: JOB_NOT_FOUND_ERROR };
    }
    const downloadId = job.downloadId;
    if (typeof downloadId !== 'number' || !Number.isFinite(downloadId)) {
      return { ok: false, error: SHOW_NO_DOWNLOAD_ERROR };
    }
    try {
      await this.deps.showDownload(downloadId);
    } catch (error) {
      return { ok: false, error: errorMessage(error, SHOW_FAILED_ERROR) };
    }
    return { ok: true };
  }

  private async runSaveFlow(
    jobId: string,
    result: PipelineResult,
    finalize: boolean,
  ): Promise<SaveFlowOutcome> {
    if (this.savesInFlight.has(jobId)) return { ran: false, completed: false };
    this.savesInFlight.add(jobId);
    try {
      const completed = await this.processResult(jobId, result, finalize);
      return { ran: true, completed };
    } finally {
      this.savesInFlight.delete(jobId);
    }
  }

  private async resumeSave(
    jobId: string,
    downloadId: number,
    finalize: boolean,
  ): Promise<SaveFlowOutcome> {
    if (this.savesInFlight.has(jobId)) return { ran: false, completed: false };
    this.savesInFlight.add(jobId);
    try {
      const completed = await this.waitForSave(jobId, downloadId, finalize);
      return { ran: true, completed };
    } finally {
      this.savesInFlight.delete(jobId);
    }
  }

  private async processResult(
    jobId: string,
    result: PipelineResult,
    finalize: boolean,
  ): Promise<boolean> {
    const initialState = await this.deps.loadState();
    const initialJob = initialState.jobs.find(job => job.id === jobId);
    if (!initialJob || isTerminalState(initialJob.state)) return false;

    if (initialJob.state === 'saving') {
      if (initialJob.downloadId === undefined) {
        await this.failJob(
          jobId,
          { code: 'save-interrupted', message: SAVE_INTERRUPTED_MESSAGE },
          finalize,
          job => job.state === 'saving' && job.downloadId === undefined,
        );
        return false;
      }
      return await this.waitForSave(jobId, initialJob.downloadId, finalize);
    }

    if (initialJob.downloadId !== undefined) {
      return await this.waitForSave(jobId, initialJob.downloadId, finalize);
    }

    const savingJob = await this.updateJob(jobId, job => {
      if (job.state === 'saving') return null;
      return {
        ...job,
        state: 'saving',
        result: toJobResult(result),
        updatedAt: this.deps.now(),
      };
    });
    if (!savingJob) return false;

    let returnedId: number;
    try {
      returnedId = await this.deps.startDownload(result.blobUrl, savingJob.filename);
    } catch (error) {
      await this.failSave(jobId, errorMessage(error, DEFAULT_SAVE_ERROR), finalize);
      return false;
    }

    const persisted = await this.updateJob(jobId, job => ({
      ...job,
      downloadId: returnedId,
      updatedAt: this.deps.now(),
    }));
    if (!persisted) {
      if (finalize) await this.finalizeTerminalState();
      return false;
    }

    return await this.waitForSave(jobId, returnedId, finalize);
  }

  private async waitForSave(jobId: string, downloadId: number, finalize: boolean): Promise<boolean> {
    let completed: JobRecord | null;
    try {
      const download = await this.deps.waitForDownload(downloadId);
      const now = this.deps.now();
      completed = await this.updateJob(jobId, job => ({
        ...job,
        state: 'done',
        ...(download.savedName !== undefined ? { savedName: download.savedName } : {}),
        finishedAt: now,
        updatedAt: now,
      }));
    } catch (error) {
      await this.failSave(jobId, errorMessage(error, DEFAULT_SAVE_ERROR), finalize);
      return false;
    }
    if (!completed) return false;
    if (finalize) {
      await this.finalizeTerminalState(jobId);
    }
    return true;
  }

  private async failSave(jobId: string, message: string, finalize: boolean): Promise<void> {
    await this.failJob(jobId, { code: 'save-failed', message }, finalize);
  }

  private async failJob(
    jobId: string,
    error: JobError,
    finalize: boolean,
    canFail: (job: JobRecord) => boolean = () => true,
  ): Promise<JobRecord | null> {
    const now = this.deps.now();
    const failed = await this.updateJob(jobId, job => {
      if (!canFail(job)) return null;
      return {
        ...job,
        state: 'error',
        error,
        finishedAt: now,
        updatedAt: now,
      };
    });
    if (!failed) return null;
    if (finalize) {
      await this.finalizeTerminalState();
    }
    return failed;
  }

  private async dispatchJob(jobId: string): Promise<StartJobResponse> {
    // Mark the job as in-flight before the queued -> fetching write so a
    // concurrent reconcile can never observe the fetching record without
    // seeing its owner.
    this.dispatching.add(jobId);
    try {
      const transition = await this.stateGate.run<
        { error: string; job?: JobRecord } | { error: null; job: JobRecord }
      >(async () => {
        const state = await this.deps.loadState();
        const index = state.jobs.findIndex(job => job.id === jobId);
        const current = index === -1 ? undefined : state.jobs[index];
        if (!current) {
          return { error: 'The queued job could not be found.' };
        }
        if (current.state !== 'queued') {
          return { error: 'The job is no longer queued.', job: current };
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
        return { error: null, job: fetchingJob };
      });

      if (transition.error !== null) {
        return transition.job
          ? { ok: false, code: 'failed', error: transition.error, job: transition.job }
          : { ok: false, code: 'failed', error: transition.error };
      }
      const fetchingJob = transition.job;

      let response: OffscreenRunResponse;
      try {
        await this.deps.ensureOffscreen();
        const ready = await this.getDispatchableJob(jobId);
        if (!('job' in ready)) return ready.response;
        response = await this.deps.runOffscreen(ready.job);
        if (isOffscreenBusy(response)) {
          // A stale result-ready/error document that survived cleanup must not
          // fail the new job: close it, ensure a fresh document, and retry once.
          await this.closeOffscreenBestEffort();
          await this.deps.ensureOffscreen();
          const retryReady = await this.getDispatchableJob(jobId);
          if (!('job' in retryReady)) return retryReady.response;
          response = await this.deps.runOffscreen(retryReady.job);
        }
      } catch (error) {
        return this.failStart(jobId, errorMessage(error, DEFAULT_START_ERROR));
      }
      if (!response.ok) {
        return this.failStart(jobId, nonEmptyMessage(response.error) ?? DEFAULT_START_ERROR);
      }

      const latest = (await this.deps.loadState()).jobs.find(job => job.id === jobId);
      if (latest && latest.state === 'done') {
        return { ok: true, job: latest };
      }
      if (latest && isTerminalState(latest.state)) {
        return terminalStartFailure(latest);
      }
      return { ok: true, job: latest ?? fetchingJob };
    } finally {
      this.dispatching.delete(jobId);
    }
  }

  private async failStart(jobId: string, message: string): Promise<StartJobResponse> {
    const failed = await this.failJob(
      jobId,
      { code: 'start-failed', message },
      true,
      job => job.state !== 'saving',
    );
    if (!failed) {
      const current = (await this.deps.loadState()).jobs.find(job => job.id === jobId);
      return {
        ok: false,
        code: 'failed',
        error: message,
        ...(current ? { job: current } : {}),
      };
    }
    return { ok: false, code: 'failed', error: message, job: failed };
  }

  // Single guarded mutation path: only non-terminal jobs can be updated, and
  // the load -> mutate -> save cycle is serialized so two transitions cannot
  // overwrite one another (for example a cancel racing a start failure/result).
  private async updateJob(
    jobId: string,
    mutate: (job: JobRecord) => JobRecord | null,
  ): Promise<JobRecord | null> {
    return await this.stateGate.run(async () => {
      const state = await this.deps.loadState();
      const index = state.jobs.findIndex(job => job.id === jobId);
      const current = index === -1 ? undefined : state.jobs[index];
      if (!current || isTerminalState(current.state)) return null;
      const updated = mutate(current);
      if (!updated) return null;
      const jobs = state.jobs.slice();
      jobs[index] = updated;
      await this.deps.saveState({ ...state, jobs: pruneJobs(jobs) });
      return updated;
    });
  }

  /**
   * Re-checks persisted state after an async offscreen preparation step. A
   * cancel can land while ensureOffscreen is pending (or between the busy
   * response and the retry), so RUN must never be sent for a terminal job.
   */
  private async getDispatchableJob(
    jobId: string,
  ): Promise<{ job: JobRecord } | { response: StartJobResponse }> {
    const current = (await this.deps.loadState()).jobs.find(job => job.id === jobId);
    if (!current) {
      await this.closeOffscreenBestEffort();
      return {
        response: { ok: false, code: 'failed', error: 'The queued job could not be found.' },
      };
    }
    if (isTerminalState(current.state)) {
      // Close any document ensureOffscreen just created so a cancelled job
      // cannot leave an idle offscreen document behind.
      await this.closeOffscreenBestEffort();
      return { response: terminalStartFailure(current) };
    }
    if (current.state !== 'fetching') {
      await this.closeOffscreenBestEffort();
      return {
        response: {
          ok: false,
          code: 'failed',
          error: 'The job is no longer running.',
          job: current,
        },
      };
    }
    return { job: current };
  }

  /**
   * Serializes terminal cleanup against new job creation. Cleanup reloads
   * fresh state and only closes the shared offscreen document when no job is
   * still active, then derives the badge from that same snapshot. Without the
   * guard an older cleanup could close a newly started job's document or
   * overwrite its busy badge.
   */
  private async finalizeTerminalState(completedSaveJobId: string | null = null): Promise<void> {
    await this.cleanupGate.run(async () => {
      const beforeClose = await this.deps.loadState();
      const hasNonTerminal = beforeClose.jobs.some(job => !isTerminalState(job.state));
      if (!hasNonTerminal) {
        await this.closeOffscreenBestEffort();
      }
      // Reload after the awaited close: a dismiss can remove the terminal job
      // (and clear the badge) while the close is in flight.
      const latest = await this.deps.loadState();
      await this.deps.setBadge(badgeForJobs(latest.jobs, completedSaveJobId));
    });
  }

  private async closeOffscreenBestEffort(): Promise<void> {
    try {
      await this.deps.closeOffscreen();
    } catch {
      // Closing is best-effort cleanup; the job result is already persisted.
    }
  }
}
