import { useEffect, useId, useRef, type ReactNode } from 'react';
import { isNonTerminal } from '../../lib/jobs/state';
import {
  LONG_CLIP_WARNING_MS,
  formatDuration,
  formatPostHandle,
  getFoundMedia,
  getSelectedMedia,
  isGrabDisabled,
  jobStatusAnnouncement,
  type PopupActions,
  type PopupViewModel,
} from '../../lib/popup/view';
import { JobCard } from './JobCard';
import { MediaPicker } from './MediaPicker';
import { PresetSelector } from './PresetSelector';
import { SettingsView } from './SettingsView';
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
  "PryGif couldn't read this post yet. Wait for the post to finish loading, then open PryGif again.";
const HOOK_MISSING_MESSAGE =
  "PryGif couldn't read this page. Reload the post once, then click the PryGif icon again.";
const BUSY_MESSAGE = 'PryGif is still working on the previous GIF.';

export function PopupView({ view, actions }: PopupViewProps) {
  const { page, extraction, job, version } = view;
  const warningId = useId();
  const busyId = useId();
  const settingsButtonRef = useRef<HTMLButtonElement>(null);
  const hadSettingsOpenRef = useRef(false);

  useEffect(() => {
    if (view.settingsOpen) {
      hadSettingsOpenRef.current = true;
    } else if (hadSettingsOpenRef.current) {
      // Back (or the gear) closed Settings: return focus to the header gear
      // instead of dropping it to <body>.
      hadSettingsOpenRef.current = false;
      settingsButtonRef.current?.focus();
    }
  }, [view.settingsOpen]);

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
  if (page === null) {
    content = (
      <p className="prygif-message" role="status">
        {LOADING_MESSAGE}
      </p>
    );
  } else if (!page.supported) {
    content = <p className="prygif-message">{UNSUPPORTED_MESSAGE}</p>;
  } else if (extraction.phase === 'loading') {
    content = (
      <p className="prygif-message" role="status">
        {LOADING_MESSAGE}
      </p>
    );
  } else if (extraction.phase === 'error') {
    content = (
      <p className="prygif-message prygif-message-error" role="alert">
        {extraction.message}
      </p>
    );
  } else {
    const { response } = extraction;
    if (!response.ok) {
      content = (
        <p className="prygif-message prygif-message-error" role="alert">
          {response.error}
        </p>
      );
    } else if (response.status === 'no-media' || (response.status === 'found' && response.media.length === 0)) {
      content = <p className="prygif-message">{NO_MEDIA_MESSAGE}</p>;
    } else if (response.status === 'not-found') {
      content = <p className="prygif-message">{NOT_FOUND_MESSAGE}</p>;
    } else if (response.status === 'hook-missing') {
      content = <p className="prygif-message">{HOOK_MISSING_MESSAGE}</p>;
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
          <PresetSelector
            preset={view.preset}
            fpsCaps={view.settings.fpsCaps}
            onSelect={actions.onSelectPreset}
          />
          {showLongWarning && selectedDuration !== null ? (
            <p id={warningId} className="prygif-warning" role="note">
              This clip is {selectedDuration} long. The GIF will be very large, and conversion may be slow or
              fail.
            </p>
          ) : null}
          <div className="prygif-grab">
            <button
              type="button"
              className="prygif-button prygif-button-primary prygif-grab-button"
              onClick={actions.onGrab}
              disabled={grabDisabled}
              aria-describedby={describedBy}
            >
              {showLongWarning ? 'Grab anyway' : 'Grab as GIF'}
            </button>
            {busy ? (
              <p id={busyId} className="prygif-busy-note">
                {BUSY_MESSAGE}
              </p>
            ) : null}
          </div>
        </>
      );
    }
  }

  return (
    <div className="prygif-popup">
      <header className="prygif-header">
        <div className="prygif-heading">
          <div className="prygif-title-row">
            {/* The logo's "P" is the first letter of the wordmark: logo + "ryGif". */}
            <img
              className="prygif-logo"
              src="/icon/48.png"
              width="20"
              height="20"
              alt=""
              aria-hidden="true"
            />
            <h1 className="prygif-title" aria-label="PryGif">
              <span aria-hidden="true">ryGif</span>
            </h1>
            {version ? <span className="prygif-version">v{version}</span> : null}
          </div>
          <span className="prygif-badge">local only</span>
        </div>
        <div className="prygif-header-actions">
          <ThemeToggle />
          <button
            ref={settingsButtonRef}
            type="button"
            className={`prygif-settings-button${view.settingsOpen ? ' is-open' : ''}`}
            aria-label="Settings"
            title="Settings"
            aria-pressed={view.settingsOpen}
            onClick={view.settingsOpen ? actions.onCloseSettings : actions.onOpenSettings}
          >
            <svg
              className="prygif-settings-icon"
              viewBox="0 0 24 24"
              width="16"
              height="16"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
              focusable="false"
            >
              <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.38a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
              <circle cx="12" cy="12" r="3" />
            </svg>
          </button>
        </div>
      </header>
      <p
        className="prygif-sr-only"
        role="status"
        aria-label="Job status"
        aria-live="polite"
        aria-atomic="true"
      >
        {jobStatusAnnouncement(job)}
      </p>
      {page !== null && page.supported && !view.settingsOpen ? (
        <p className="prygif-post">
          <span className="prygif-handle">{formatPostHandle(page.handle)}</span>
          <span className="prygif-status">status {page.statusId}</span>
        </p>
      ) : null}
      <main className="prygif-main">
        {view.settingsOpen ? (
          <SettingsView
            settings={view.settings}
            error={view.settingsError ?? null}
            onChangeSettings={actions.onChangeSettings}
            onBack={actions.onCloseSettings}
          />
        ) : (
          <>
            {content}
            {view.actionError ? (
              <p className="prygif-action-error" role="alert">
                {view.actionError}
              </p>
            ) : null}
            {job ? <JobCard job={job} actions={actions} /> : null}
          </>
        )}
      </main>
    </div>
  );
}
