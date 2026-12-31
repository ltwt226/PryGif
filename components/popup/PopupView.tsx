import { useId, type ReactNode } from 'react';
import { isNonTerminal } from '../../lib/jobs/state';
import {
  LONG_CLIP_WARNING_MS,
  formatDuration,
  getFoundMedia,
  getSelectedMedia,
  isGrabDisabled,
  type PopupActions,
  type PopupViewModel,
} from '../../lib/popup/view';
import { JobCard } from './JobCard';
import { MediaPicker } from './MediaPicker';
import { PresetSelector } from './PresetSelector';
import { ThemeToggle } from './ThemeToggle';
import './popup.css';

export interface PopupViewProps {
  view: PopupViewModel;
  actions: PopupActions;
}

const UNSUPPORTED_MESSAGE = 'Open a focused X post first.';
const LOADING_MESSAGE = 'Reading the post…';
const NO_MEDIA_MESSAGE = 'No video or GIF found in this post.';
const NOT_FOUND_MESSAGE =
  "XGif couldn't read this post yet. Wait for the post to finish loading, then open XGif again.";
const HOOK_MISSING_MESSAGE =
  "XGif couldn't read this page. Reload the post once, then click the XGif icon again.";
const BUSY_MESSAGE = 'XGif is still working on the previous GIF.';

export function PopupView({ view, actions }: PopupViewProps) {
  const { page, extraction, job, version } = view;
  const warningId = useId();
  const busyId = useId();

  const foundMedia = getFoundMedia(extraction);
  const selectedMedia = getSelectedMedia(foundMedia, view.selectedMediaIndex);
  const selectedDurationMs = selectedMedia?.durationMs;
  const selectedDuration = formatDuration(selectedDurationMs);
  const showLongWarning =
    typeof selectedDurationMs === 'number' &&
    Number.isFinite(selectedDurationMs) &&
    selectedDurationMs > LONG_CLIP_WARNING_MS;
  const busy = job !== null && isNonTerminal(job.state);
  const grabDisabled = isGrabDisabled(view);

  let content: ReactNode;
  if (!page.supported) {
    content = <p className="xgif-message">{UNSUPPORTED_MESSAGE}</p>;
  } else if (extraction.phase === 'loading') {
    content = (
      <p className="xgif-message" role="status">
        {LOADING_MESSAGE}
      </p>
    );
  } else if (extraction.phase === 'error') {
    content = (
      <p className="xgif-message xgif-message-error" role="alert">
        {extraction.message}
      </p>
    );
  } else {
    const { response } = extraction;
    if (!response.ok) {
      content = (
        <p className="xgif-message xgif-message-error" role="alert">
          {response.error}
        </p>
      );
    } else if (response.status === 'no-media' || (response.status === 'found' && response.media.length === 0)) {
      content = <p className="xgif-message">{NO_MEDIA_MESSAGE}</p>;
    } else if (response.status === 'not-found') {
      content = <p className="xgif-message">{NOT_FOUND_MESSAGE}</p>;
    } else if (response.status === 'hook-missing') {
      content = <p className="xgif-message">{HOOK_MISSING_MESSAGE}</p>;
    } else {
      const describedBy =
        [showLongWarning && selectedDuration !== null ? warningId : null, busy ? busyId : null]
          .filter((id): id is string => id !== null)
          .join(' ') || undefined;
      content = (
        <>
          <MediaPicker
            media={response.media}
            selectedIndex={view.selectedMediaIndex}
            onSelect={actions.onSelectMedia}
          />
          <PresetSelector preset={view.preset} onSelect={actions.onSelectPreset} />
          {showLongWarning && selectedDuration !== null ? (
            <p id={warningId} className="xgif-warning" role="note">
              This clip is {selectedDuration} long. The GIF will be very large, and conversion may be slow or
              fail.
            </p>
          ) : null}
          <div className="xgif-grab">
            <button
              type="button"
              className="xgif-button xgif-button-primary xgif-grab-button"
              onClick={actions.onGrab}
              disabled={grabDisabled}
              aria-describedby={describedBy}
            >
              {showLongWarning ? 'Grab anyway' : 'Grab as GIF'}
            </button>
            {busy ? (
              <p id={busyId} className="xgif-busy-note">
                {BUSY_MESSAGE}
              </p>
            ) : null}
          </div>
        </>
      );
    }
  }

  return (
    <div className="xgif-popup">
      <header className="xgif-header">
        <div className="xgif-header-main">
          <div className="xgif-heading">
            <h1 className="xgif-title">XGif</h1>
            {version ? <span className="xgif-version">v{version}</span> : null}
          </div>
          <span className="xgif-badge">local only</span>
        </div>
        <ThemeToggle />
      </header>
      {page.supported ? (
        <p className="xgif-post">
          <span className="xgif-handle">@{page.handle}</span>
          <span className="xgif-status">status {page.statusId}</span>
        </p>
      ) : null}
      <main className="xgif-main">
        {content}
        {view.actionError ? (
          <p className="xgif-action-error" role="alert">
            {view.actionError}
          </p>
        ) : null}
        {job ? <JobCard job={job} actions={actions} /> : null}
      </main>
    </div>
  );
}
