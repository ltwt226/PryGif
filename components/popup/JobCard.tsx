import { useEffect, useRef, type ReactElement } from 'react';
import { canCancel } from '../../lib/jobs/state';
import { formatBytes, type PopupActions } from '../../lib/popup/view';
import type { JobRecord } from '../../lib/types';

export interface JobCardProps {
  job: JobRecord;
  actions: Pick<PopupActions, 'onCancel' | 'onDismiss' | 'onShowInFolder'>;
}

function basename(path: string): string {
  const parts = path.trim().split(/[\\/]/);
  return parts[parts.length - 1] ?? '';
}

function savedDisplayName(job: JobRecord): string {
  if (typeof job.savedName === 'string') {
    const name = basename(job.savedName);
    if (name.length > 0) return name;
  }
  return job.filename;
}

function savedSize(job: JobRecord): string {
  return job.result ? formatBytes(job.result.bytes) : '—';
}

function progressLabel(job: JobRecord): string {
  // `saving` has no label of its own; keep showing the last visible stage instead of jumping backwards.
  return job.state === 'optimizing' || job.state === 'saving' ? 'Optimizing…' : 'Converting…';
}

interface JobBodyProps {
  job: JobRecord;
  actions: JobCardProps['actions'];
  onCancelFocusChange(focused: boolean): void;
}

function JobBody({ job, actions, onCancelFocusChange }: JobBodyProps): ReactElement {
  switch (job.state) {
    case 'done':
      return (
        <>
          <p className="prygif-job-status prygif-job-status-done">Saved to Downloads</p>
          <p className="prygif-job-file">
            <span className="prygif-job-filename">{savedDisplayName(job)}</span>
            <span className="prygif-job-sep"> · </span>
            <span className="prygif-job-size">{savedSize(job)}</span>
          </p>
          <div className="prygif-job-actions">
            {job.downloadId !== undefined ? (
              <button
                type="button"
                className="prygif-button prygif-button-secondary"
                onClick={() => actions.onShowInFolder(job.id)}
              >
                Show in folder
              </button>
            ) : null}
            <button
              type="button"
              className="prygif-button prygif-button-secondary"
              onClick={() => actions.onDismiss(job.id)}
            >
              Dismiss
            </button>
          </div>
        </>
      );
    case 'error':
      return (
        <>
          <p className="prygif-job-status prygif-job-status-error">Couldn't create this GIF</p>
          {job.error ? <p className="prygif-job-reason">{job.error.message}</p> : null}
          <div className="prygif-job-actions">
            <button
              type="button"
              className="prygif-button prygif-button-secondary"
              onClick={() => actions.onDismiss(job.id)}
            >
              Dismiss
            </button>
          </div>
        </>
      );
    case 'cancelled':
      return (
        <>
          <p className="prygif-job-status">Stopped</p>
          <p className="prygif-job-note">No file was saved.</p>
          <div className="prygif-job-actions">
            <button
              type="button"
              className="prygif-button prygif-button-secondary"
              onClick={() => actions.onDismiss(job.id)}
            >
              Dismiss
            </button>
          </div>
        </>
      );
    case 'queued':
    case 'fetching':
    case 'converting':
    case 'optimizing':
    case 'saving':
      return (
        <>
          <div className="prygif-job-progress">
            <p className="prygif-job-status">{progressLabel(job)}</p>
            {canCancel(job) ? (
              <button
                type="button"
                className="prygif-button prygif-button-secondary prygif-cancel-button"
                onFocus={() => onCancelFocusChange(true)}
                onBlur={() => onCancelFocusChange(false)}
                onClick={() => {
                  onCancelFocusChange(true);
                  actions.onCancel(job.id);
                }}
              >
                Cancel
              </button>
            ) : null}
          </div>
          <p className="prygif-job-note">You can close this popup. The job keeps running in the background.</p>
        </>
      );
  }
}

export function JobCard({ job, actions }: JobCardProps) {
  const cardRef = useRef<HTMLElement>(null);
  const previousJobRef = useRef(job);
  const cancelHadFocusRef = useRef(false);

  useEffect(() => {
    const previous = previousJobRef.current;
    previousJobRef.current = job;
    const wasCancellable = canCancel(previous);
    const isCancellable = canCancel(job);
    if (!wasCancellable || isCancellable) {
      if (isCancellable) cancelHadFocusRef.current = false;
      return;
    }
    const cancelWasFocused = cancelHadFocusRef.current;
    cancelHadFocusRef.current = false;
    if (!cancelWasFocused) return;
    // The focused Cancel button disappeared (job moved to saving/terminal).
    // Keep keyboard users inside the job card instead of dropping to <body>.
    const active = document.activeElement;
    if (active === null || active === document.body) {
      cardRef.current?.focus();
    }
  }, [job]);

  return (
    <section
      ref={cardRef}
      className="prygif-job"
      aria-label="Current job"
      tabIndex={-1}
    >
      <h2 className="prygif-job-heading">Current job</h2>
      <JobBody
        job={job}
        actions={actions}
        onCancelFocusChange={focused => {
          cancelHadFocusRef.current = focused;
        }}
      />
    </section>
  );
}
