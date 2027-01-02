import { describe, expect, it, vi } from 'vitest';
import {
  createOffscreenLifecycle,
  createQueryOffscreenStatus,
  type OffscreenDocuments,
} from '../../lib/background/offscreen';
import { createChromeOffscreenDocuments } from '../../lib/background/chrome-host';

const RUNNING = { state: 'running', jobId: 'job-1', phase: 'converting' } as const;
const OFFSCREEN_URL = 'chrome-extension://abc/offscreen.html';

function createClock() {
  let current = 0;
  return { now: () => current, wait: async (ms: number) => { current += ms; } };
}

function makeDocuments(exists = false) {
  let present = exists;
  const api: OffscreenDocuments = {
    hasDocument: vi.fn(async () => present),
    createDocument: vi.fn(async () => { present = true; }),
    closeDocument: vi.fn(async () => { present = false; }),
  };
  return { api, setPresent(value: boolean) { present = value; } };
}

describe('createOffscreenLifecycle', () => {
  it('creates a missing document and resolves once status answers', async () => {
    const { api } = makeDocuments(false);
    let polls = 0;
    const queryStatus = vi.fn(async () => (++polls < 3 ? null : RUNNING));
    const lifecycle = createOffscreenLifecycle({
      documents: api,
      queryStatus,
      now: () => 0,
      wait: async () => {},
    });
    await lifecycle.ensureOffscreen();
    expect(api.createDocument).toHaveBeenCalledTimes(1);
    expect(queryStatus).toHaveBeenCalledTimes(3);
  });

  it('reuses an existing document without creating one', async () => {
    const { api } = makeDocuments(true);
    const lifecycle = createOffscreenLifecycle({
      documents: api,
      queryStatus: async () => RUNNING,
      now: () => 0,
    });
    await lifecycle.ensureOffscreen();
    expect(api.createDocument).not.toHaveBeenCalled();
  });

  it('continues when a competing creator already made the document', async () => {
    const { api, setPresent } = makeDocuments(false);
    api.createDocument = vi.fn(async () => {
      setPresent(true);
      throw new Error('already exists');
    });
    const lifecycle = createOffscreenLifecycle({
      documents: api,
      queryStatus: async () => RUNNING,
      now: () => 0,
    });
    await expect(lifecycle.ensureOffscreen()).resolves.toBeUndefined();
  });

  it('rethrows create failures when the document is still absent', async () => {
    const { api } = makeDocuments(false);
    api.createDocument = vi.fn(async () => {
      throw new Error('create failed');
    });
    const lifecycle = createOffscreenLifecycle({
      documents: api,
      queryStatus: async () => RUNNING,
      now: () => 0,
    });
    await expect(lifecycle.ensureOffscreen()).rejects.toThrow('create failed');
  });

  it('throws the start timeout error when the document never answers', async () => {
    const { api } = makeDocuments(true);
    const clock = createClock();
    const lifecycle = createOffscreenLifecycle({
      documents: api,
      queryStatus: async () => null,
      now: clock.now,
      wait: clock.wait,
      readyTimeoutMs: 100,
      readyPollMs: 30,
    });
    await expect(lifecycle.ensureOffscreen()).rejects.toThrow(
      'The conversion engine did not start in time. Please try again.',
    );
  });

  it('does not close when no document exists', async () => {
    const { api } = makeDocuments(false);
    const lifecycle = createOffscreenLifecycle({ documents: api, queryStatus: async () => null });
    await lifecycle.closeOffscreen();
    expect(api.closeDocument).not.toHaveBeenCalled();
  });

  it('tolerates missing-document errors and documents that disappear', async () => {
    const missing = makeDocuments(true);
    missing.api.closeDocument = vi.fn(async () => {
      throw new Error('No current offscreen document');
    });
    const first = createOffscreenLifecycle({ documents: missing.api, queryStatus: async () => null });
    await expect(first.closeOffscreen()).resolves.toBeUndefined();

    const gone = makeDocuments(true);
    gone.api.closeDocument = vi.fn(async () => {
      gone.setPresent(false);
      throw new Error('boom');
    });
    const second = createOffscreenLifecycle({ documents: gone.api, queryStatus: async () => null });
    await expect(second.closeOffscreen()).resolves.toBeUndefined();
  });

  it('rethrows unexpected close errors while the document remains', async () => {
    const { api } = makeDocuments(true);
    api.closeDocument = vi.fn(async () => {
      throw new Error('boom');
    });
    const lifecycle = createOffscreenLifecycle({ documents: api, queryStatus: async () => null });
    await expect(lifecycle.closeOffscreen()).rejects.toThrow('boom');
  });

  it('reports status from the probe when present and null when absent', async () => {
    const present = makeDocuments(true);
    const first = createOffscreenLifecycle({ documents: present.api, queryStatus: async () => RUNNING });
    await expect(first.getOffscreenStatus()).resolves.toEqual(RUNNING);

    const absent = makeDocuments(false);
    const second = createOffscreenLifecycle({ documents: absent.api, queryStatus: async () => RUNNING });
    await expect(second.getOffscreenStatus()).resolves.toBeNull();
  });
});

describe('createQueryOffscreenStatus', () => {
  it('validates responses and swallows rejected sends', async () => {
    const send = vi
      .fn<(message: unknown) => Promise<unknown>>()
      .mockResolvedValueOnce(RUNNING)
      .mockResolvedValueOnce({ bad: true })
      .mockRejectedValueOnce(new Error('no receiver'));
    const query = createQueryOffscreenStatus(send);
    await expect(query()).resolves.toEqual(RUNNING);
    await expect(query()).resolves.toBeNull();
    await expect(query()).resolves.toBeNull();
    expect(send).toHaveBeenCalledWith({ type: 'PRYGIF_OFFSCREEN_STATUS' });
  });
});

describe('createChromeOffscreenDocuments', () => {
  it('checks contexts for the exact offscreen URL', async () => {
    const deps = {
      getDocumentUrl: () => OFFSCREEN_URL,
      getContexts: vi.fn(async (): Promise<unknown[]> => []),
      createDocument: vi.fn(async () => {}),
      closeDocument: vi.fn(async () => {}),
    };
    const documents = createChromeOffscreenDocuments(deps);
    await expect(documents.hasDocument()).resolves.toBe(false);
    expect(deps.getContexts).toHaveBeenCalledWith({
      contextTypes: ['OFFSCREEN_DOCUMENT'],
      documentUrls: [OFFSCREEN_URL],
    });
    deps.getContexts.mockResolvedValueOnce([{ contextType: 'OFFSCREEN_DOCUMENT' }]);
    await expect(documents.hasDocument()).resolves.toBe(true);
  });

  it('creates with the exact offscreen config and closes', async () => {
    const deps = {
      getDocumentUrl: () => OFFSCREEN_URL,
      getContexts: vi.fn(async () => [] as unknown[]),
      createDocument: vi.fn(async (_options: unknown) => {}),
      closeDocument: vi.fn(async () => {}),
    };
    const documents = createChromeOffscreenDocuments(deps);
    await documents.createDocument();
    expect(deps.createDocument).toHaveBeenCalledWith({
      url: OFFSCREEN_URL,
      reasons: ['WORKERS', 'BLOBS'],
      justification: 'Convert media to GIF locally',
    });
    await documents.closeDocument();
    expect(deps.closeDocument).toHaveBeenCalledTimes(1);
  });
});
