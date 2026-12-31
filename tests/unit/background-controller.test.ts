import { describe, expect, it, vi } from 'vitest';
import {
  createBackgroundController,
  isOffscreenSender,
  type BackgroundCoordinator,
} from '../../lib/background/controller';

const OFFSCREEN_URL = 'chrome-extension://abcdef/offscreen.html';
const POPUP_URL = 'chrome-extension://abcdef/popup.html';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function makeCoordinator(init: Promise<void> = Promise.resolve()) {
  const mocks = {
    init: vi.fn(() => init),
    startJob: vi.fn(async (..._args: unknown[]) => ({ ok: true, job: { id: 'job-1' } })),
    setPreset: vi.fn(async (..._args: unknown[]) => ({ ok: true })),
    setSettings: vi.fn(async (..._args: unknown[]) => ({ ok: true })),
    cancelJob: vi.fn(async (..._args: unknown[]) => ({ ok: true })),
    dismissJob: vi.fn(async (..._args: unknown[]) => ({ ok: true })),
    showInFolder: vi.fn(async (..._args: unknown[]) => ({ ok: true })),
    reconcile: vi.fn(async () => {}),
    handleProgress: vi.fn(async (..._args: unknown[]) => {}),
    handleResult: vi.fn(async (..._args: unknown[]) => {}),
    handleError: vi.fn(async (..._args: unknown[]) => {}),
  };
  return { mocks, coordinator: mocks as unknown as BackgroundCoordinator };
}

describe('background controller startup ordering', () => {
  it('runs startup reconcile before handling an offscreen job error message', async () => {
    const init = deferred<void>();
    const { mocks, coordinator } = makeCoordinator(init.promise);
    const onStartupError = vi.fn();
    const controller = createBackgroundController(coordinator, {
      offscreenUrl: OFFSCREEN_URL,
      onStartupError,
    });
    expect(mocks.init).toHaveBeenCalledTimes(1);

    const sendResponse = vi.fn();
    const error = { code: 'conversion-failed', message: 'Could not convert this video.' };
    const returned = controller.handleRuntimeMessage(
      { type: 'PRYGIF_JOB_ERROR', jobId: 'job-1', error },
      { url: OFFSCREEN_URL },
      sendResponse,
    );

    expect(returned).toBe(true);
    await Promise.resolve();
    expect(mocks.handleError).not.toHaveBeenCalled();
    expect(sendResponse).not.toHaveBeenCalled();

    init.resolve();
    await vi.waitFor(() => expect(sendResponse).toHaveBeenCalledWith({ ok: true }));
    expect(mocks.handleError).toHaveBeenCalledWith('job-1', error);
    expect(onStartupError).not.toHaveBeenCalled();
  });

  it('swallows startup reconciliation failures via the callback and keeps serving', async () => {
    const { mocks, coordinator } = makeCoordinator();
    mocks.init.mockRejectedValueOnce(new Error('storage unavailable'));
    const onStartupError = vi.fn();
    const controller = createBackgroundController(coordinator, {
      offscreenUrl: OFFSCREEN_URL,
      onStartupError,
    });

    const sendResponse = vi.fn();
    controller.handleRuntimeMessage({ type: 'PRYGIF_RECONCILE' }, { url: POPUP_URL }, sendResponse);

    await vi.waitFor(() => expect(sendResponse).toHaveBeenCalledWith({ ok: true }));
    expect(onStartupError).toHaveBeenCalledTimes(1);
    expect(mocks.reconcile).toHaveBeenCalledTimes(1);
  });
});

describe('background controller sender validation', () => {
  it('accepts job notifications only from the offscreen document', () => {
    for (const type of ['PRYGIF_JOB_PROGRESS', 'PRYGIF_JOB_RESULT', 'PRYGIF_JOB_ERROR']) {
      const { mocks, coordinator } = makeCoordinator();
      const controller = createBackgroundController(coordinator, { offscreenUrl: OFFSCREEN_URL });
      const sendResponse = vi.fn();

      expect(
        controller.handleRuntimeMessage(
          { type, jobId: 'job-1', phase: 'converting', result: {}, error: {} },
          { url: POPUP_URL },
          sendResponse,
        ),
      ).toBeUndefined();
      expect(
        controller.handleRuntimeMessage(
          { type, jobId: 'job-1', phase: 'converting', result: {}, error: {} },
          undefined,
          sendResponse,
        ),
      ).toBeUndefined();
      expect(mocks.handleProgress).not.toHaveBeenCalled();
      expect(mocks.handleResult).not.toHaveBeenCalled();
      expect(mocks.handleError).not.toHaveBeenCalled();
      expect(sendResponse).not.toHaveBeenCalled();
    }
  });

  it('dispatches job notifications from the offscreen document', async () => {
    const { mocks, coordinator } = makeCoordinator();
    const controller = createBackgroundController(coordinator, { offscreenUrl: OFFSCREEN_URL });
    const sendResponse = vi.fn();

    expect(
      controller.handleRuntimeMessage(
        { type: 'PRYGIF_JOB_PROGRESS', jobId: 'job-1', phase: 'optimizing' },
        { url: OFFSCREEN_URL },
        sendResponse,
      ),
    ).toBe(true);
    await vi.waitFor(() => expect(sendResponse).toHaveBeenCalledWith({ ok: true }));
    expect(mocks.handleProgress).toHaveBeenCalledWith('job-1', 'optimizing');
  });

  it('still accepts popup messages and ignores unknown traffic', async () => {
    const { mocks, coordinator } = makeCoordinator();
    const controller = createBackgroundController(coordinator, { offscreenUrl: OFFSCREEN_URL });

    const startResponse = vi.fn();
    controller.handleRuntimeMessage(
      {
        type: 'PRYGIF_START_JOB',
        statusId: '123',
        preset: 'compact',
        media: { kind: 'video', variants: [] },
      },
      { url: POPUP_URL },
      startResponse,
    );
    await vi.waitFor(() => expect(startResponse).toHaveBeenCalledWith({ ok: true, job: { id: 'job-1' } }));
    expect(mocks.startJob).toHaveBeenCalledWith({
      statusId: '123',
      preset: 'compact',
      media: { kind: 'video', variants: [] },
    });

    const ignoredResponse = vi.fn();
    expect(controller.handleRuntimeMessage({ type: 'PRYGIF_OFFSCREEN_RUN' }, { url: POPUP_URL }, ignoredResponse)).toBeUndefined();
    expect(controller.handleRuntimeMessage({ type: 'PRYGIF_UNKNOWN' }, { url: POPUP_URL }, ignoredResponse)).toBeUndefined();
    expect(controller.handleRuntimeMessage(null, { url: POPUP_URL }, ignoredResponse)).toBeUndefined();
    expect(controller.handleRuntimeMessage('PRYGIF_START_JOB', { url: POPUP_URL }, ignoredResponse)).toBeUndefined();
    expect(ignoredResponse).not.toHaveBeenCalled();
  });

  it('forwards PRYGIF_SET_SETTINGS from the popup to the coordinator', async () => {
    const { mocks, coordinator } = makeCoordinator();
    const controller = createBackgroundController(coordinator, { offscreenUrl: OFFSCREEN_URL });
    const settings = {
      lossy: 22,
      fpsCaps: { 'match-source': 24, balanced: 12, compact: 8 },
    };
    const sendResponse = vi.fn();

    expect(
      controller.handleRuntimeMessage(
        { type: 'PRYGIF_SET_SETTINGS', settings },
        { url: POPUP_URL },
        sendResponse,
      ),
    ).toBe(true);

    await vi.waitFor(() => expect(sendResponse).toHaveBeenCalledWith({ ok: true }));
    expect(mocks.setSettings).toHaveBeenCalledWith(settings);
  });

  it('checks exact offscreen sender URLs', () => {
    expect(isOffscreenSender({ url: OFFSCREEN_URL }, OFFSCREEN_URL)).toBe(true);
    expect(isOffscreenSender({ url: POPUP_URL }, OFFSCREEN_URL)).toBe(false);
    expect(isOffscreenSender({ url: `${OFFSCREEN_URL}?x=1` }, OFFSCREEN_URL)).toBe(false);
    expect(isOffscreenSender({}, OFFSCREEN_URL)).toBe(false);
    expect(isOffscreenSender(undefined, OFFSCREEN_URL)).toBe(false);
    expect(isOffscreenSender({ url: OFFSCREEN_URL }, '')).toBe(false);
  });
});

describe('background controller responses', () => {
  it('responds with the plain error when a handler rejects', async () => {
    const { mocks, coordinator } = makeCoordinator();
    mocks.startJob.mockRejectedValueOnce(new Error('disk on fire'));
    const controller = createBackgroundController(coordinator, { offscreenUrl: OFFSCREEN_URL });
    const sendResponse = vi.fn();

    controller.handleRuntimeMessage(
      { type: 'PRYGIF_START_JOB', statusId: '123', preset: 'compact', media: {} },
      { url: POPUP_URL },
      sendResponse,
    );

    await vi.waitFor(() =>
      expect(sendResponse).toHaveBeenCalledWith({ ok: false, error: 'disk on fire' }),
    );
  });

  it('falls back to the generic error for non-Error rejections and swallows closed channels', async () => {
    const { mocks, coordinator } = makeCoordinator();
    mocks.reconcile.mockRejectedValueOnce({ reason: 'not an error' });
    const controller = createBackgroundController(coordinator, { offscreenUrl: OFFSCREEN_URL });
    const sendResponse = vi.fn(() => {
      throw new Error('channel closed');
    });

    controller.handleRuntimeMessage({ type: 'PRYGIF_RECONCILE' }, { url: POPUP_URL }, sendResponse);

    await vi.waitFor(() =>
      expect(sendResponse).toHaveBeenCalledWith({
        ok: false,
        error: 'Something went wrong. Please try again.',
      }),
    );
  });
});
