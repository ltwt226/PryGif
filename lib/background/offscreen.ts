import {
  OFFSCREEN_READY_POLL_MS,
  OFFSCREEN_READY_TIMEOUT_MS,
  delay,
  getOffscreenProbe,
  isMissingOffscreenError,
  isOffscreenStatus,
} from './chrome';
import type { OffscreenProbe, OffscreenStatus } from '../messages';

export interface OffscreenDocuments {
  hasDocument(): Promise<boolean>;
  createDocument(): Promise<void>;
  closeDocument(): Promise<void>;
}

export interface OffscreenLifecycleDeps {
  documents: OffscreenDocuments;
  queryStatus(): Promise<OffscreenStatus | null>;
  now?(): number;
  wait?(ms: number): Promise<void>;
  readyTimeoutMs?: number;
  readyPollMs?: number;
}

export interface OffscreenLifecycle {
  ensureOffscreen(): Promise<void>;
  closeOffscreen(): Promise<void>;
  getOffscreenStatus(): Promise<OffscreenProbe | null>;
}

export function createOffscreenLifecycle(deps: OffscreenLifecycleDeps): OffscreenLifecycle {
  const now = deps.now ?? Date.now;
  const wait = deps.wait ?? delay;
  const readyTimeoutMs = deps.readyTimeoutMs ?? OFFSCREEN_READY_TIMEOUT_MS;
  const readyPollMs = deps.readyPollMs ?? OFFSCREEN_READY_POLL_MS;

  async function ensureOffscreen(): Promise<void> {
    if (!(await deps.documents.hasDocument())) {
      try {
        await deps.documents.createDocument();
      } catch (error) {
        // A concurrent caller may have created the single allowed document
        // between the context check and createDocument(). Continue only when an
        // offscreen document now exists; otherwise surface the failure.
        let exists = false;
        try {
          exists = await deps.documents.hasDocument();
        } catch {
          exists = false;
        }
        if (!exists) throw error;
      }
    }

    // Wait until the new document answers a status query so the RUN message
    // cannot race its message listener.
    const deadline = now() + readyTimeoutMs;
    for (;;) {
      const status = await deps.queryStatus();
      if (status !== null) return;
      if (now() >= deadline) {
        throw new Error('The conversion engine did not start in time. Please try again.');
      }
      await wait(readyPollMs);
    }
  }

  async function closeOffscreen(): Promise<void> {
    let exists = true;
    try {
      exists = await deps.documents.hasDocument();
    } catch {
      // If contexts cannot be queried, fall through and let closeDocument decide.
    }
    if (!exists) return;

    try {
      await deps.documents.closeDocument();
    } catch (error) {
      // Closing is idempotent: a document may already have closed between the
      // context check and closeDocument().
      if (isMissingOffscreenError(error)) return;
      let stillExists = true;
      try {
        stillExists = await deps.documents.hasDocument();
      } catch {
        stillExists = true;
      }
      if (!stillExists) return;
      throw error;
    }
  }

  async function getOffscreenStatus(): Promise<OffscreenProbe | null> {
    return await getOffscreenProbe({
      hasDocument: () => deps.documents.hasDocument(),
      queryStatus: () => deps.queryStatus(),
    });
  }

  return { ensureOffscreen, closeOffscreen, getOffscreenStatus };
}

export function createQueryOffscreenStatus(
  sendMessage: (message: { type: 'PRYGIF_OFFSCREEN_STATUS' }) => Promise<unknown>,
): () => Promise<OffscreenStatus | null> {
  return async () => {
    try {
      const response = await sendMessage({ type: 'PRYGIF_OFFSCREEN_STATUS' });
      return isOffscreenStatus(response) ? response : null;
    } catch {
      return null;
    }
  };
}
