import { useEffect, useRef, useState } from 'react';
import { browser } from 'wxt/browser';
import { PopupView } from '../../components/popup/PopupView';
import {
  EXTRACT_MESSAGE_TYPE,
  type ExtractRequest,
  type ExtractResponse,
  type ExtractStatus,
} from '../../lib/extraction/protocol';
import {
  createDefaultState,
  getDisplayJob,
  isNonTerminal,
  loadState,
  normalizeState,
  STATE_STORAGE_KEY,
} from '../../lib/jobs/state';
import { sanitizeMediaList } from '../../lib/media';
import type { PopupToBackground } from '../../lib/messages';
import {
  getFoundMedia,
  getSelectedMedia,
  shouldNudgeReconcile,
  type ExtractionViewState,
  type PopupActions,
  type PopupPage,
  type PopupViewModel,
} from '../../lib/popup/view';
import {
  DEFAULT_SETTINGS,
  SETTINGS_STORAGE_KEY,
  loadSettings,
  normalizeStoredSettings,
} from '../../lib/settings';
import { parsePostUrl } from '../../lib/site';
import { PRESET_IDS, type ConversionSettings, type PersistedState, type PresetId } from '../../lib/types';

const RECONCILE_INTERVAL_MS = 3000;
const MAX_ERROR_DETAIL_LENGTH = 160;

const READ_FAILURE_MESSAGE = "PryGif couldn't read this page. Reload the post once, then try again.";
const START_FAILURE_MESSAGE = 'Could not start.';
const ACTION_FAILURE_MESSAGE = 'Something went wrong. Please try again.';
const SETTINGS_SAVE_ERROR = 'Could not save settings. Please try again.';

const EXTRACT_STATUSES: ReadonlySet<string> = new Set<ExtractStatus>([
  'found',
  'no-media',
  'not-found',
  'hook-missing',
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function nonEmptyString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function errorDetail(error: unknown): string | null {
  const raw = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  const trimmed = raw.trim();
  if (trimmed.length === 0) return null;
  return trimmed.length > MAX_ERROR_DETAIL_LENGTH
    ? `${trimmed.slice(0, MAX_ERROR_DETAIL_LENGTH - 1)}…`
    : trimmed;
}

function extractionFailureMessage(detail: string | null): string {
  return detail === null ? READ_FAILURE_MESSAGE : `${READ_FAILURE_MESSAGE} (${detail})`;
}

function isExtractResponse(value: unknown): value is ExtractResponse {
  if (!isRecord(value)) return false;
  if (value.ok === false) return typeof value.error === 'string';
  if (value.ok !== true) return false;
  return (
    typeof value.status === 'string' &&
    EXTRACT_STATUSES.has(value.status) &&
    Array.isArray(value.media)
  );
}

/** Returns null for `{ ok: true }`, otherwise a plain error message to show. */
function responseError(response: unknown, fallback: string): string | null {
  if (isRecord(response) && response.ok === true) return null;
  return nonEmptyString(isRecord(response) ? response.error : undefined) ?? fallback;
}

function sendReconcileNudge(): void {
  try {
    void Promise.resolve(
      browser.runtime.sendMessage({ type: 'PRYGIF_RECONCILE' } satisfies PopupToBackground),
    ).catch(() => {});
  } catch {
    // The popup is closing or the worker is unavailable; the next nudge or open retries.
  }
}

function sameConversionSettings(a: ConversionSettings, b: ConversionSettings): boolean {
  return a.lossy === b.lossy && PRESET_IDS.every(id => a.fpsCaps[id] === b.fpsCaps[id]);
}

function getExtensionVersion(): string {
  try {
    const version = browser.runtime.getManifest().version;
    return typeof version === 'string' ? version.trim() : '';
  } catch {
    return '';
  }
}

export default function App() {
  // page stays null until the active tab and stored state have been read once,
  // so the popup never flashes the unsupported-page notice on a post.
  const [page, setPage] = useState<PopupPage | null>(null);
  const [extraction, setExtraction] = useState<ExtractionViewState>({ phase: 'loading' });
  const [selectedMediaIndex, setSelectedMediaIndex] = useState(-1);
  const [persisted, setPersisted] = useState<PersistedState>(createDefaultState);
  // Local optimistic preset choice until storage confirms it (or the request fails).
  const [presetChoice, setPresetChoice] = useState<PresetId | null>(null);
  const [settings, setSettings] = useState<ConversionSettings>(DEFAULT_SETTINGS);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsError, setSettingsError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);

  const mountedRef = useRef(true);
  const startingRef = useRef(false);
  const settingsRequestRef = useRef(0);
  const pendingSettingsRef = useRef<{
    requestId: number;
    settings: ConversionSettings;
    acknowledged: boolean;
  } | null>(null);
  const pendingActionsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    let stateChanged = false;
    let settingsChanged = false;

    const handleStorageChange = (
      changes: Record<string, { newValue?: unknown }>,
      areaName: string,
    ) => {
      if (areaName !== 'local') return;
      const stateChange = changes[STATE_STORAGE_KEY];
      if (stateChange) {
        stateChanged = true;
        const next = normalizeState(stateChange.newValue);
        setPersisted(next);
        setPresetChoice(current =>
          current !== null && current === next.lastPreset ? null : current,
        );
      }
      const settingsChange = changes[SETTINGS_STORAGE_KEY];
      if (settingsChange) {
        settingsChanged = true;
        const nextSettings = normalizeStoredSettings(settingsChange.newValue);
        const pending = pendingSettingsRef.current;
        // Ignore confirmations of older writes while a newer optimistic edit is
        // pending; adopt the stored value once it matches the latest request.
        if (pending === null) {
          setSettings(nextSettings);
        } else if (sameConversionSettings(pending.settings, nextSettings)) {
          pendingSettingsRef.current = null;
          setSettings(nextSettings);
        } else if (pending.acknowledged) {
          // The latest save was acknowledged and may have emitted no change
          // event (for example a no-op write); this is a newer/external value.
          pendingSettingsRef.current = null;
          setSettings(nextSettings);
        }
      }
    };

    browser.storage.onChanged.addListener(handleStorageChange);

    const load = async () => {
      let tabId: number | null = null;
      let tabUrl: string | undefined;
      const readTab = (async () => {
        try {
          const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
          if (tab && typeof tab.id === 'number') {
            tabId = tab.id;
            tabUrl = tab.url;
          }
        } catch {
          // Treat an unreadable active tab as unsupported.
        }
      })();
      const [stored, storedSettings] = await Promise.all([
        loadState().catch(() => null),
        loadSettings().catch(() => DEFAULT_SETTINGS),
        readTab,
      ]);
      if (cancelled) return;

      // A storage event that arrived while reading state is already newer.
      if (stored !== null && !stateChanged) {
        setPersisted(stored);
      }
      if (!settingsChanged && pendingSettingsRef.current === null) {
        setSettings(storedSettings);
      }

      const post = tabId !== null ? parsePostUrl(tabUrl) : null;
      if (post === null || tabId === null) {
        setPage({ supported: false });
        return;
      }

      const postStatusId = post.statusId;
      setPage({ supported: true, handle: post.handle, statusId: postStatusId });
      setExtraction({ phase: 'loading' });
      setSelectedMediaIndex(-1);

      let response: unknown;
      try {
        response = await browser.tabs.sendMessage(tabId, {
          type: EXTRACT_MESSAGE_TYPE,
          statusId: postStatusId,
        } satisfies ExtractRequest);
      } catch (error) {
        if (cancelled) return;
        setExtraction({ phase: 'error', message: extractionFailureMessage(errorDetail(error)) });
        return;
      }
      if (cancelled) return;

      if (!isExtractResponse(response)) {
        setExtraction({ phase: 'error', message: extractionFailureMessage(null) });
        return;
      }
      if (!response.ok) {
        setExtraction({
          phase: 'error',
          message: extractionFailureMessage(errorDetail(response.error)),
        });
        return;
      }

      const safeResponse = { ...response, media: sanitizeMediaList(response.media) };
      setExtraction({ phase: 'ready', response: safeResponse });
      setSelectedMediaIndex(
        safeResponse.status === 'found' && safeResponse.media.length > 0 ? 0 : -1,
      );
    };

    void load();

    return () => {
      cancelled = true;
      browser.storage.onChanged.removeListener(handleStorageChange);
    };
  }, []);

  const displayJob = getDisplayJob(persisted.jobs);
  const activeJobId =
    displayJob !== null && shouldNudgeReconcile(displayJob) ? displayJob.id : null;

  // While a non-terminal job is on screen, nudge the background immediately and
  // then every few seconds so a crashed offscreen document cannot leave a stale card.
  useEffect(() => {
    if (activeJobId === null) return;
    sendReconcileNudge();
    const timer = setInterval(sendReconcileNudge, RECONCILE_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [activeJobId]);

  const preset = presetChoice ?? persisted.lastPreset;

  // A previous action error belongs to the job state it was raised against;
  // clear it when the displayed job changes or finishes.
  const displayJobKey = displayJob === null ? null : `${displayJob.id}:${displayJob.state}`;
  useEffect(() => {
    setActionError(null);
  }, [displayJobKey]);

  const handleSelectMedia = (index: number) => {
    setSelectedMediaIndex(index);
  };

  const handleSelectPreset = (nextPreset: PresetId) => {
    setPresetChoice(nextPreset);
    void (async () => {
      let ok = false;
      try {
        const response: unknown = await browser.runtime.sendMessage({
          type: 'PRYGIF_SET_PRESET',
          preset: nextPreset,
        } satisfies PopupToBackground);
        ok = isRecord(response) && response.ok === true;
      } catch {
        ok = false;
      }
      // On success, the storage change confirms the choice and clears it.
      if (!ok && mountedRef.current) {
        setPresetChoice(current => (current === nextPreset ? null : current));
      }
    })();
  };

  const handleOpenSettings = () => {
    setSettingsOpen(true);
  };

  const handleCloseSettings = () => {
    setSettingsOpen(false);
  };

  const handleChangeSettings = (next: ConversionSettings) => {
    const requestId = settingsRequestRef.current + 1;
    settingsRequestRef.current = requestId;
    const requested: ConversionSettings = {
      lossy: next.lossy,
      fpsCaps: { ...next.fpsCaps },
    };
    pendingSettingsRef.current = { requestId, settings: requested, acknowledged: false };
    setSettings(requested);
    setSettingsError(null);
    void (async () => {
      let ok = false;
      try {
        const response: unknown = await browser.runtime.sendMessage({
          type: 'PRYGIF_SET_SETTINGS',
          settings: requested,
        } satisfies PopupToBackground);
        ok = isRecord(response) && response.ok === true;
      } catch {
        ok = false;
      }
      // Only the latest request may update or roll the UI back; older responses
      // are stale.
      if (!mountedRef.current || requestId !== settingsRequestRef.current) return;
      if (ok) {
        // Usually the matching storage.onChanged clears pending first. If the
        // write was a no-op or its event was suppressed, mark it acknowledged
        // so a later differing storage change is not blocked forever.
        const pending = pendingSettingsRef.current;
        if (pending?.requestId === requestId) pending.acknowledged = true;
        return;
      }
      if (pendingSettingsRef.current?.requestId === requestId) {
        pendingSettingsRef.current = null;
      }

      let stored: ConversionSettings = DEFAULT_SETTINGS;
      try {
        stored = await loadSettings();
      } catch {
        stored = DEFAULT_SETTINGS;
      }
      if (!mountedRef.current || requestId !== settingsRequestRef.current) return;
      setSettings(stored);
      setSettingsError(SETTINGS_SAVE_ERROR);
    })();
  };

  const handleGrab = () => {
    if (page === null || !page.supported || startingRef.current) return;
    if (displayJob !== null && isNonTerminal(displayJob.state)) return;
    const media = getSelectedMedia(getFoundMedia(extraction), selectedMediaIndex);
    if (media === null) return;

    const { statusId } = page;
    startingRef.current = true;
    setStarting(true);
    setActionError(null);

    void (async () => {
      let error: string | null = null;
      try {
        const response: unknown = await browser.runtime.sendMessage({
          type: 'PRYGIF_START_JOB',
          statusId,
          preset,
          media,
        } satisfies PopupToBackground);
        error = responseError(response, START_FAILURE_MESSAGE);
      } catch (err) {
        error = errorDetail(err) ?? START_FAILURE_MESSAGE;
      }
      startingRef.current = false;
      if (!mountedRef.current) return;
      if (error !== null) setActionError(error);
      setStarting(false);
    })();
  };

  const sendJobAction = (key: string, message: PopupToBackground, fallback: string) => {
    const pending = pendingActionsRef.current;
    if (pending.has(key)) return;
    pending.add(key);
    void (async () => {
      let error: string | null = null;
      try {
        const response: unknown = await browser.runtime.sendMessage(message);
        error = responseError(response, fallback);
      } catch (err) {
        error = errorDetail(err) ?? fallback;
      }
      pending.delete(key);
      if (mountedRef.current) setActionError(error);
    })();
  };

  const actions: PopupActions = {
    onSelectMedia: handleSelectMedia,
    onSelectPreset: handleSelectPreset,
    onOpenSettings: handleOpenSettings,
    onCloseSettings: handleCloseSettings,
    onChangeSettings: handleChangeSettings,
    onGrab: handleGrab,
    onCancel: jobId =>
      sendJobAction(`cancel:${jobId}`, { type: 'PRYGIF_CANCEL_JOB', jobId }, ACTION_FAILURE_MESSAGE),
    onDismiss: jobId =>
      sendJobAction(`dismiss:${jobId}`, { type: 'PRYGIF_DISMISS_JOB', jobId }, ACTION_FAILURE_MESSAGE),
    onShowInFolder: jobId =>
      sendJobAction(
        `show:${jobId}`,
        { type: 'PRYGIF_SHOW_IN_FOLDER', jobId },
        ACTION_FAILURE_MESSAGE,
      ),
  };

  const view: PopupViewModel = {
    page,
    extraction,
    selectedMediaIndex,
    preset,
    settings,
    settingsOpen,
    settingsError,
    job: displayJob,
    version: getExtensionVersion(),
    actionError,
    starting,
  };

  return <PopupView view={view} actions={actions} />;
}
