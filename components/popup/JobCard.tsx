import type { ReactElement } from 'react';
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

function JobBody({ job, actions }: JobCardProps): ReactElement {
  switch (job.state) {
    case 'done':
      return (
        <>
          <p className="xgif-job-status xgif-job-status-done">Saved to Downloads</p>
          <p className="xgif-job-file">
            <span className="xgif-job-filename">{savedDisplayName(job)}</span>
            <span className="xgif-job-sep"> · </span>
            <span className="xgif-job-size">{savedSize(job)}</span>
          </p>
          <div className="xgif-job-actions">
            {job.downloadId !== undefined ? (
              <button
                type="button"
                className="xgif-button xgif-button-secondary"
                onClick={() => actions.onShowInFolder(job.id)}
              >
                Show in folder
              </button>
            ) : null}
            <button
              type="button"
              className="xgif-button xgif-button-secondary"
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
          <p className="xgif-job-status xgif-job-status-error">Couldn't create this GIF</p>
          {job.error ? <p className="xgif-job-reason">{job.error.message}</p> : null}
          <div className="xgif-job-actions">
            <button
              type="button"
              className="xgif-button xgif-button-secondary"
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
          <p className="xgif-job-status">Stopped</p>
          <p className="xgif-job-note">No file was saved.</p>
          <div className="xgif-job-actions">
            <button
              type="button"
              className="xgif-button xgif-button-secondary"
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
          <div className="xgif-job-progress">
            <p className="xgif-job-status">{progressLabel(job)}</p>
            {canCancel(job) ? (
              <button
                type="button"
                className="xgif-button xgif-button-secondary xgif-cancel-button"
                onClick={() => actions.onCancel(job.id)}
              >
                Cancel
              </button>
            ) : null}
          </div>
          <p className="xgif-job-note">You can close this popup. The job keeps running in the background.</p>
        </>
      );
  }
}

export function JobCard({ job, actions }: JobCardProps) {
  return (
    <section className="xgif-job" aria-live="polite" aria-label="Current job">
      <h2 className="xgif-job-heading">Current job</h2>
      <JobBody job={job} actions={actions} />
    </section>
  );
}
