import type { JobCoordinator } from '../jobs/coordinator';
import type { OffscreenToBackground, PopupToBackground } from '../messages';
import { errorMessage, isRecord } from './chrome';

const HANDLED_MESSAGE_TYPES: ReadonlySet<string> = new Set([
  'PRYGIF_START_JOB',
  'PRYGIF_SET_PRESET',
  'PRYGIF_SET_SETTINGS',
  'PRYGIF_CANCEL_JOB',
  'PRYGIF_DISMISS_JOB',
  'PRYGIF_SHOW_IN_FOLDER',
  'PRYGIF_RECONCILE',
  'PRYGIF_JOB_PROGRESS',
  'PRYGIF_JOB_RESULT',
  'PRYGIF_JOB_ERROR',
]);

const OFFSCREEN_JOB_MESSAGE_TYPES: ReadonlySet<string> = new Set([
  'PRYGIF_JOB_PROGRESS',
  'PRYGIF_JOB_RESULT',
  'PRYGIF_JOB_ERROR',
]);

const DEFAULT_BACKGROUND_ERROR = 'Something went wrong. Please try again.';

export type BackgroundCoordinator = Pick<
  JobCoordinator,
  | 'init'
  | 'startJob'
  | 'setPreset'
  | 'setSettings'
  | 'cancelJob'
  | 'dismissJob'
  | 'showInFolder'
  | 'reconcile'
  | 'handleProgress'
  | 'handleResult'
  | 'handleError'
>;

export interface RuntimeMessageSender {
  url?: string;
}

export interface BackgroundControllerOptions {
  offscreenUrl: string;
  onStartupError?: (error: unknown) => void;
}

export interface BackgroundController {
  readonly initialized: Promise<void>;
  handleMessage(message: Record<string, unknown> & { type: string }): Promise<unknown>;
  handleRuntimeMessage(
    message: unknown,
    sender: RuntimeMessageSender | undefined,
    sendResponse: (response?: unknown) => void,
  ): boolean | undefined;
}

export function isOffscreenSender(
  sender: RuntimeMessageSender | undefined,
  offscreenUrl: string,
): boolean {
  return (
    typeof offscreenUrl === 'string' &&
    offscreenUrl.length > 0 &&
    typeof sender?.url === 'string' &&
    sender.url === offscreenUrl
  );
}

export function createBackgroundController(
  coordinator: BackgroundCoordinator,
  options: BackgroundControllerOptions,
): BackgroundController {
  const onStartupError =
    options.onStartupError ??
    ((error: unknown) => console.error('PryGif: startup reconciliation failed', error));

  // Startup reconciliation runs before any incoming message is handled so it
  // cannot race a fresh start job (for example clearing its busy badge).
  const initialized = coordinator.init().catch((error: unknown) => {
    onStartupError(error);
  });

  async function handleMessage(message: Record<string, unknown> & { type: string }): Promise<unknown> {
    switch (message.type) {
      case 'PRYGIF_START_JOB': {
        const request = message as unknown as Extract<PopupToBackground, { type: 'PRYGIF_START_JOB' }>;
        return await coordinator.startJob({
          statusId: request.statusId,
          preset: request.preset,
          media: request.media,
        });
      }
      case 'PRYGIF_SET_PRESET': {
        const request = message as unknown as Extract<PopupToBackground, { type: 'PRYGIF_SET_PRESET' }>;
        return await coordinator.setPreset(request.preset);
      }
      case 'PRYGIF_SET_SETTINGS': {
        const request = message as unknown as Extract<PopupToBackground, { type: 'PRYGIF_SET_SETTINGS' }>;
        return await coordinator.setSettings(request.settings);
      }
      case 'PRYGIF_CANCEL_JOB': {
        const request = message as unknown as Extract<PopupToBackground, { type: 'PRYGIF_CANCEL_JOB' }>;
        return await coordinator.cancelJob(request.jobId);
      }
      case 'PRYGIF_DISMISS_JOB': {
        const request = message as unknown as Extract<PopupToBackground, { type: 'PRYGIF_DISMISS_JOB' }>;
        return await coordinator.dismissJob(request.jobId);
      }
      case 'PRYGIF_SHOW_IN_FOLDER': {
        const request = message as unknown as Extract<PopupToBackground, { type: 'PRYGIF_SHOW_IN_FOLDER' }>;
        return await coordinator.showInFolder(request.jobId);
      }
      case 'PRYGIF_RECONCILE': {
        await coordinator.reconcile();
        return { ok: true };
      }
      case 'PRYGIF_JOB_PROGRESS': {
        const request = message as unknown as Extract<OffscreenToBackground, { type: 'PRYGIF_JOB_PROGRESS' }>;
        await coordinator.handleProgress(request.jobId, request.phase);
        return { ok: true };
      }
      case 'PRYGIF_JOB_RESULT': {
        const request = message as unknown as Extract<OffscreenToBackground, { type: 'PRYGIF_JOB_RESULT' }>;
        await coordinator.handleResult(request.jobId, request.result);
        return { ok: true };
      }
      case 'PRYGIF_JOB_ERROR': {
        const request = message as unknown as Extract<OffscreenToBackground, { type: 'PRYGIF_JOB_ERROR' }>;
        await coordinator.handleError(request.jobId, request.error);
        return { ok: true };
      }
      default:
        return undefined;
    }
  }

  function handleRuntimeMessage(
    message: unknown,
    sender: RuntimeMessageSender | undefined,
    sendResponse: (response?: unknown) => void,
  ): boolean | undefined {
    if (
      !isRecord(message) ||
      typeof message.type !== 'string' ||
      !HANDLED_MESSAGE_TYPES.has(message.type)
    ) {
      // Ignore offscreen protocol requests/status messages and any traffic
      // that is not addressed to the coordinator.
      return undefined;
    }
    if (
      OFFSCREEN_JOB_MESSAGE_TYPES.has(message.type) &&
      !isOffscreenSender(sender, options.offscreenUrl)
    ) {
      // Only the offscreen document may report job progress/result/error.
      return undefined;
    }
    const request = message as Record<string, unknown> & { type: string };

    void initialized
      .then(() => handleMessage(request))
      .then(
        (response) => {
          try {
            sendResponse(response);
          } catch {
            // The sender closed its message channel before we replied.
          }
        },
        (error: unknown) => {
          try {
            sendResponse({
              ok: false,
              error: errorMessage(error, DEFAULT_BACKGROUND_ERROR),
            });
          } catch {
            // The sender closed its message channel before we replied.
          }
        },
      );
    return true;
  }

  return { initialized, handleMessage, handleRuntimeMessage };
}
