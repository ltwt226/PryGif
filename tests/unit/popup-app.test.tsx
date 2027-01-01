import '@testing-library/jest-dom/vitest';
import { StrictMode } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STATE_STORAGE_KEY } from '../../lib/jobs/state';
import { DEFAULT_SETTINGS, SETTINGS_STORAGE_KEY } from '../../lib/settings';
import type { ConversionSettings, JobRecord, JobState, MediaItem } from '../../lib/types';

type StorageListener = (
  changes: Record<string, { newValue?: unknown; oldValue?: unknown }>,
  areaName: string,
) => void;

type SentMessage = { type: string; [key: string]: unknown };

const { fakeBrowser, storageListeners } = vi.hoisted(() => {
  const listeners = new Set<StorageListener>();
  const browser = {
    tabs: {
      query: vi.fn<
        (queryInfo: { active: boolean; currentWindow: boolean }) => Promise<
          Array<{ id?: number; url?: string }>
        >
      >(),
      sendMessage: vi.fn<(tabId: number, message: unknown) => Promise<unknown>>(),
    },
    runtime: {
      sendMessage: vi.fn<(message: SentMessage) => Promise<unknown>>(),
      getManifest: vi.fn(() => ({ version: '7.8.9' })),
    },
    storage: {
      local: {
        get: vi.fn<(key: string) => Promise<Record<string, unknown>>>(),
      },
      onChanged: {
        addListener: vi.fn<(listener: StorageListener) => void>(),
        removeListener: vi.fn<(listener: StorageListener) => void>(),
      },
    },
  };
  return { fakeBrowser: browser, storageListeners: listeners };
});

vi.mock('wxt/browser', () => ({ browser: fakeBrowser }));

// Imported after the mock so App and lib/jobs/state use the fake browser.
import App from '../../entrypoints/popup/App';

const STATUS_ID = '2137645386617749792';
const PAGE_URL = `https://x.com/alice/status/${STATUS_ID}`;
const FILENAME = 'prygif-2026-12-31_14-05-32.gif';

const VIDEO: MediaItem = {
  id: 'media-video',
  kind: 'video',
  durationMs: 4500,
  width: 704,
  height: 1248,
  thumbnailUrl: 'https://pbs.twimg.com/ext_tw_video_thumb/1/pu/img/thumb.jpg',
  variants: [
    {
      url: 'https://video.twimg.com/ext_tw_video/1/pu/vid/avc1/704x1248/high.mp4',
      bitrate: 2176000,
      width: 704,
      height: 1248,
      contentType: 'video/mp4',
    },
  ],
};

const GIF: MediaItem = {
  id: 'media-gif',
  kind: 'animated_gif',
  durationMs: 3500,
  width: 480,
  height: 382,
  thumbnailUrl: 'https://pbs.twimg.com/tweet_video_thumb/2/pu/img/thumb.jpg',
  variants: [
    {
      url: 'https://video.twimg.com/tweet_video/abc.mp4',
      bitrate: 0,
      width: 480,
      height: 382,
      contentType: 'video/mp4',
    },
  ],
};

function makeJob(state: JobState, overrides: Partial<JobRecord> = {}): JobRecord {
  return {
    id: 'job-1',
    schemaVersion: 1,
    statusId: STATUS_ID,
    preset: 'match-source',
    media: VIDEO,
    state,
    createdAt: 1000,
    updatedAt: 2000,
    filename: FILENAME,
    ...overrides,
  };
}

function stateWith(jobs: JobRecord[], lastPreset = 'match-source') {
  return { version: 1, lastPreset, jobs };
}

function found(media: MediaItem[] = [VIDEO]) {
  return { ok: true, statusId: STATUS_ID, status: 'found', media };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function emitStorage(
  changes: Record<string, { newValue?: unknown; oldValue?: unknown }>,
  areaName = 'local',
) {
  act(() => {
    for (const listener of [...storageListeners]) listener(changes, areaName);
  });
}

function emitState(newValue: unknown, areaName = 'local') {
  emitStorage({ [STATE_STORAGE_KEY]: { newValue } }, areaName);
}

function emitSettings(newValue: unknown, areaName = 'local') {
  emitStorage({ [SETTINGS_STORAGE_KEY]: { newValue } }, areaName);
}

function storedSettings(settings: ConversionSettings) {
  return { version: 1, ...settings };
}

function sentMessages(type?: string): SentMessage[] {
  const messages = fakeBrowser.runtime.sendMessage.mock.calls.map(([message]) => message);
  return type === undefined ? messages : messages.filter(message => message.type === type);
}

beforeEach(() => {
  storageListeners.clear();
  fakeBrowser.storage.onChanged.addListener.mockReset().mockImplementation(listener => {
    storageListeners.add(listener);
  });
  fakeBrowser.storage.onChanged.removeListener.mockReset().mockImplementation(listener => {
    storageListeners.delete(listener);
  });
  fakeBrowser.storage.local.get.mockReset().mockResolvedValue({});
  fakeBrowser.tabs.query
    .mockReset()
    .mockResolvedValue([{ id: 42, url: PAGE_URL }]);
  fakeBrowser.tabs.sendMessage.mockReset().mockResolvedValue(found());
  fakeBrowser.runtime.sendMessage.mockReset().mockImplementation(async message => {
    if (message.type === 'PRYGIF_SET_PRESET') return { ok: true };
    if (message.type === 'PRYGIF_SET_SETTINGS') return { ok: true };
    if (message.type === 'PRYGIF_RECONCILE') return { ok: true };
    return { ok: false, error: `Unexpected message: ${message.type}` };
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('App header', () => {
  it('shows the version from the extension manifest', async () => {
    render(<App />);

    expect(await screen.findByText('v7.8.9')).toBeInTheDocument();
  });

  it('renders the header and Settings before initial tab and storage reads finish', async () => {
    const tab = deferred<Array<{ id?: number; url?: string }>>();
    const read = deferred<Record<string, unknown>>();
    fakeBrowser.tabs.query.mockReturnValue(tab.promise);
    fakeBrowser.storage.local.get.mockReturnValue(read.promise);

    render(<App />);

    expect(screen.getByRole('heading', { name: 'PryGif' })).toBeInTheDocument();
    expect(screen.getByText('v7.8.9')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    expect(screen.getByRole('heading', { name: 'Settings' })).toBeInTheDocument();
    expect(screen.getByRole('slider', { name: 'Lossy compression' })).toBeInTheDocument();

    await act(async () => {
      tab.resolve([{ id: 42, url: PAGE_URL }]);
      read.resolve({});
    });
  });
});

describe('App settings', () => {
  const CUSTOM_SETTINGS: ConversionSettings = {
    lossy: 22,
    fpsCaps: { 'match-source': 24, balanced: null, compact: 8 },
  };

  function mockStoredSettings(settings: ConversionSettings) {
    fakeBrowser.storage.local.get.mockImplementation(async (key: string) => {
      if (key === STATE_STORAGE_KEY) return { [STATE_STORAGE_KEY]: stateWith([]) };
      if (key === SETTINGS_STORAGE_KEY) return { [SETTINGS_STORAGE_KEY]: storedSettings(settings) };
      return {};
    });
  }

  it('loads stored conversion settings and shows their fps caps in Quality hints and Settings', async () => {
    mockStoredSettings(CUSTOM_SETTINGS);
    render(<App />);

    const group = await screen.findByRole('radiogroup', { name: 'Quality' });
    expect(within(group).getByText('≤1080p · ≤24 fps')).toBeInTheDocument();
    expect(within(group).getByText('source fps · ≤720p short side')).toBeInTheDocument();
    expect(within(group).getByText('≤480p · ≤8 fps')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    expect(screen.getByRole('slider', { name: 'Lossy compression' })).toHaveValue('22');
    expect(screen.getByRole('combobox', { name: 'Match source' })).toHaveValue('24');
    expect(screen.getByRole('combobox', { name: 'Balanced' })).toHaveValue('source');
    expect(screen.getByRole('combobox', { name: 'Compact' })).toHaveValue('8');
  });

  it('sends full settings changes, updates optimistically, and follows storage confirmation', async () => {
    render(<App />);
    await screen.findByRole('button', { name: 'Grab as GIF' });
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));

    const balanced = screen.getByRole('combobox', { name: 'Balanced' });
    fireEvent.change(balanced, { target: { value: '12' } });

    expect(balanced).toHaveValue('12');
    const expected: ConversionSettings = {
      lossy: 30,
      fpsCaps: { 'match-source': null, balanced: 12, compact: 12 },
    };
    expect(sentMessages('PRYGIF_SET_SETTINGS')).toEqual([
      { type: 'PRYGIF_SET_SETTINGS', settings: expected },
    ]);

    emitSettings(storedSettings(expected));
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));

    const group = screen.getByRole('radiogroup', { name: 'Quality' });
    expect(within(group).getByText('≤720p · ≤12 fps')).toBeInTheDocument();
  });

  it('updates settings from storage changes even on unsupported pages', async () => {
    fakeBrowser.tabs.query.mockResolvedValue([{ id: 42, url: 'https://x.com/home' }]);
    render(<App />);
    expect(await screen.findByText('Open a focused X post first.')).toBeInTheDocument();

    emitSettings(
      storedSettings({
        lossy: 19,
        fpsCaps: { 'match-source': 30, balanced: 10, compact: null },
      }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));

    expect(screen.getByRole('slider', { name: 'Lossy compression' })).toHaveValue('19');
    expect(screen.getByRole('combobox', { name: 'Match source' })).toHaveValue('30');
    expect(screen.getByRole('combobox', { name: 'Balanced' })).toHaveValue('10');
    expect(screen.getByRole('combobox', { name: 'Compact' })).toHaveValue('source');
  });

  it('rolls back to stored settings and shows a settings error when saving fails', async () => {
    const stored: ConversionSettings = {
      lossy: 20,
      fpsCaps: { 'match-source': 24, balanced: 12, compact: 8 },
    };
    mockStoredSettings(stored);
    fakeBrowser.runtime.sendMessage.mockImplementation(async message => {
      if (message.type === 'PRYGIF_SET_SETTINGS') return { ok: false, error: 'The settings are invalid.' };
      if (message.type === 'PRYGIF_RECONCILE') return { ok: true };
      return { ok: false, error: `Unexpected message: ${message.type}` };
    });
    render(<App />);
    await screen.findByRole('button', { name: 'Grab as GIF' });
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));

    const slider = screen.getByRole('slider', { name: 'Lossy compression' });
    expect(slider).toHaveValue('20');
    fireEvent.change(slider, { target: { value: '27' } });
    expect(slider).toHaveValue('27');

    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent('Could not save settings. Please try again.'),
    );
    expect(screen.getByRole('slider', { name: 'Lossy compression' })).toHaveValue('20');
    expect(screen.getByRole('combobox', { name: 'Balanced' })).toHaveValue('12');
  });

  it('rolls back and shows an error when the settings save message rejects', async () => {
    mockStoredSettings(CUSTOM_SETTINGS);
    fakeBrowser.runtime.sendMessage.mockImplementation(async message => {
      if (message.type === 'PRYGIF_SET_SETTINGS') throw new Error('worker unavailable');
      if (message.type === 'PRYGIF_RECONCILE') return { ok: true };
      return { ok: false, error: `Unexpected message: ${message.type}` };
    });
    render(<App />);
    await screen.findByRole('button', { name: 'Grab as GIF' });
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));

    fireEvent.change(screen.getByRole('combobox', { name: 'Balanced' }), {
      target: { value: '10' },
    });
    expect(screen.getByRole('combobox', { name: 'Balanced' })).toHaveValue('10');

    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent('Could not save settings. Please try again.'),
    );
    expect(screen.getByRole('combobox', { name: 'Balanced' })).toHaveValue('source');
    expect(screen.getByRole('slider', { name: 'Lossy compression' })).toHaveValue('22');
  });

  it('ignores an older failed settings save after a newer change starts', async () => {
    const first = deferred<unknown>();
    const second = deferred<unknown>();
    let calls = 0;
    fakeBrowser.runtime.sendMessage.mockImplementation(message => {
      if (message.type === 'PRYGIF_SET_SETTINGS') {
        calls += 1;
        return calls === 1 ? first.promise : second.promise;
      }
      if (message.type === 'PRYGIF_RECONCILE') return Promise.resolve({ ok: true });
      return Promise.resolve({ ok: false, error: `Unexpected message: ${message.type}` });
    });
    render(<App />);
    await screen.findByRole('button', { name: 'Grab as GIF' });
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));

    const slider = screen.getByRole('slider', { name: 'Lossy compression' });
    fireEvent.change(slider, { target: { value: '22' } });
    expect(slider).toHaveValue('22');
    fireEvent.change(slider, { target: { value: '25' } });
    expect(slider).toHaveValue('25');
    expect(calls).toBe(2);

    await act(async () => {
      second.resolve({ ok: true });
      first.resolve({ ok: false, error: 'old failure' });
    });

    expect(screen.getByRole('slider', { name: 'Lossy compression' })).toHaveValue('25');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(
      sentMessages('PRYGIF_SET_SETTINGS').map(
        message => (message.settings as ConversionSettings).lossy,
      ),
    ).toEqual([22, 25]);
  });

  it('keeps a settings error after closing and reopening Settings until the next change', async () => {
    mockStoredSettings(CUSTOM_SETTINGS);
    fakeBrowser.runtime.sendMessage.mockImplementation(async message => {
      if (message.type === 'PRYGIF_SET_SETTINGS') return { ok: false, error: 'nope' };
      if (message.type === 'PRYGIF_RECONCILE') return { ok: true };
      return { ok: false, error: `Unexpected message: ${message.type}` };
    });
    render(<App />);
    await screen.findByRole('button', { name: 'Grab as GIF' });

    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Balanced' }), {
      target: { value: '10' },
    });
    expect(
      await screen.findByText('Could not save settings. Please try again.'),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Could not save settings. Please try again.');
  });

  it('keeps a settings failure that settles after Back and shows it on reopen', async () => {
    mockStoredSettings(CUSTOM_SETTINGS);
    const save = deferred<unknown>();
    fakeBrowser.runtime.sendMessage.mockImplementation(message => {
      if (message.type === 'PRYGIF_SET_SETTINGS') return save.promise;
      if (message.type === 'PRYGIF_RECONCILE') return Promise.resolve({ ok: true });
      return Promise.resolve({ ok: false, error: `Unexpected message: ${message.type}` });
    });
    render(<App />);
    await screen.findByRole('button', { name: 'Grab as GIF' });

    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Balanced' }), {
      target: { value: '10' },
    });
    expect(screen.getByRole('combobox', { name: 'Balanced' })).toHaveValue('10');
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));

    await act(async () => {
      save.resolve({ ok: false, error: 'nope' });
      await new Promise<void>(resolve => setTimeout(resolve, 0));
    });

    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Could not save settings. Please try again.');
    expect(screen.getByRole('combobox', { name: 'Balanced' })).toHaveValue('source');
  });

  it('keeps an optimistic settings edit made before initial reads finish', async () => {
    const read = deferred<Record<string, unknown>>();
    fakeBrowser.storage.local.get.mockReturnValue(read.promise);
    const save = deferred<unknown>();
    fakeBrowser.runtime.sendMessage.mockImplementation(message => {
      if (message.type === 'PRYGIF_SET_SETTINGS') return save.promise;
      return Promise.resolve({ ok: true });
    });
    render(<App />);

    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    const slider = screen.getByRole('slider', { name: 'Lossy compression' });
    fireEvent.change(slider, { target: { value: '18' } });
    expect(slider).toHaveValue('18');

    await act(async () => {
      read.resolve({});
    });
    expect(slider).toHaveValue('18');

    await act(async () => {
      save.resolve({ ok: true });
    });
  });

  it('adopts a later storage change after a successful save emits no storage event', async () => {
    const save = deferred<unknown>();
    fakeBrowser.runtime.sendMessage.mockImplementation(message => {
      if (message.type === 'PRYGIF_SET_SETTINGS') return save.promise;
      return Promise.resolve({ ok: true });
    });
    render(<App />);
    await screen.findByRole('button', { name: 'Grab as GIF' });
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));

    const slider = screen.getByRole('slider', { name: 'Lossy compression' });
    fireEvent.change(slider, { target: { value: '18' } });
    await act(async () => {
      save.resolve({ ok: true });
    });
    expect(slider).toHaveValue('18');

    emitSettings(
      storedSettings({
        lossy: 19,
        fpsCaps: { 'match-source': null, balanced: 15, compact: 12 },
      }),
    );
    expect(slider).toHaveValue('19');
  });

  it('ignores stale settings confirmations while a newer change is in flight', async () => {
    mockStoredSettings(CUSTOM_SETTINGS);
    const first = deferred<unknown>();
    const second = deferred<unknown>();
    let calls = 0;
    fakeBrowser.runtime.sendMessage.mockImplementation(message => {
      if (message.type === 'PRYGIF_SET_SETTINGS') {
        calls += 1;
        return calls === 1 ? first.promise : second.promise;
      }
      if (message.type === 'PRYGIF_RECONCILE') return Promise.resolve({ ok: true });
      return Promise.resolve({ ok: false, error: `Unexpected message: ${message.type}` });
    });
    render(<App />);
    await screen.findByRole('button', { name: 'Grab as GIF' });
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));

    const slider = screen.getByRole('slider', { name: 'Lossy compression' });
    const balanced = screen.getByRole('combobox', { name: 'Balanced' });
    fireEvent.change(slider, { target: { value: '27' } });
    fireEvent.change(balanced, { target: { value: '10' } });
    expect(sentMessages('PRYGIF_SET_SETTINGS')).toHaveLength(2);

    emitSettings(
      storedSettings({
        lossy: 27,
        fpsCaps: { 'match-source': 24, balanced: null, compact: 8 },
      }),
    );

    expect(slider).toHaveValue('27');
    expect(balanced).toHaveValue('10');

    await act(async () => {
      second.resolve({ ok: true });
      first.resolve({ ok: true });
    });
    emitSettings(
      storedSettings({
        lossy: 27,
        fpsCaps: { 'match-source': 24, balanced: 10, compact: 8 },
      }),
    );
    expect(slider).toHaveValue('27');
    expect(balanced).toHaveValue('10');

    emitSettings(
      storedSettings({
        lossy: 17,
        fpsCaps: { 'match-source': 30, balanced: 20, compact: 10 },
      }),
    );
    expect(slider).toHaveValue('17');
    expect(balanced).toHaveValue('20');
  });
});

describe('App unsupported pages', () => {
  it('shows the scope notice without extracting on a non-post page', async () => {
    fakeBrowser.tabs.query.mockResolvedValue([{ id: 42, url: 'https://x.com/home' }]);
    render(<App />);

    expect(await screen.findByText('Open a focused X post first.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Grab/ })).not.toBeInTheDocument();
    expect(fakeBrowser.tabs.sendMessage).not.toHaveBeenCalled();
    expect(sentMessages()).toEqual([]);
    expect(storageListeners.size).toBe(1);

    cleanup();
    expect(storageListeners.size).toBe(0);
  });

  it('treats a tab without a numeric id as unsupported and still shows the last job', async () => {
    fakeBrowser.tabs.query.mockResolvedValue([{ url: PAGE_URL }]);
    fakeBrowser.storage.local.get.mockResolvedValue({
      [STATE_STORAGE_KEY]: stateWith([makeJob('done', { downloadId: 3 })]),
    });
    render(<App />);

    expect(await screen.findByText('Open a focused X post first.')).toBeInTheDocument();
    expect(screen.getByText('Saved to Downloads')).toBeInTheDocument();
    expect(fakeBrowser.tabs.sendMessage).not.toHaveBeenCalled();
  });

  it('treats a failed tab query as unsupported', async () => {
    fakeBrowser.tabs.query.mockRejectedValue(new Error('tabs unavailable'));
    render(<App />);

    expect(await screen.findByText('Open a focused X post first.')).toBeInTheDocument();
    expect(fakeBrowser.tabs.sendMessage).not.toHaveBeenCalled();
  });
});

describe('App extraction', () => {
  it('shows reading state, then found media with the remembered preset', async () => {
    const extract = deferred<unknown>();
    fakeBrowser.tabs.sendMessage.mockReturnValue(extract.promise);
    fakeBrowser.storage.local.get.mockResolvedValue({
      [STATE_STORAGE_KEY]: stateWith([], 'compact'),
    });
    render(<App />);

    expect(await screen.findByText('Reading the post…')).toBeInTheDocument();
    expect(screen.getByText('@alice')).toBeInTheDocument();
    expect(screen.getByText(`status ${STATUS_ID}`)).toBeInTheDocument();
    expect(fakeBrowser.tabs.sendMessage).toHaveBeenCalledWith(42, {
      type: 'PRYGIF_EXTRACT',
      statusId: STATUS_ID,
    });

    await act(async () => {
      extract.resolve(found([VIDEO, GIF]));
    });

    expect(await screen.findByText('Found 2 video/GIF items')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /^Video/ })).toBeChecked();
    expect(screen.getByRole('radio', { name: /^GIF/ })).not.toBeChecked();
    expect(screen.getByRole('radio', { name: 'Compact' })).toBeChecked();
    expect(screen.getByRole('button', { name: 'Grab as GIF' })).toBeEnabled();
  });

  it('sends extraction once when mounted in StrictMode', async () => {
    render(
      <StrictMode>
        <App />
      </StrictMode>,
    );

    expect(await screen.findByText('Found 1 video/GIF item')).toBeInTheDocument();
    expect(fakeBrowser.tabs.sendMessage).toHaveBeenCalledTimes(1);
    expect(storageListeners.size).toBe(1);
  });

  it('shows reload guidance with the error detail when the relay cannot be reached', async () => {
    fakeBrowser.tabs.sendMessage.mockRejectedValue(
      new Error('Could not establish connection. Receiving end does not exist.'),
    );
    render(<App />);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(
      "PryGif couldn't read this page. Reload the post once, then try again. (Could not establish connection. Receiving end does not exist.)",
    );
    expect(screen.queryByRole('button', { name: /Grab/ })).not.toBeInTheDocument();
  });

  it('shows reload guidance when the relay responds ok:false', async () => {
    fakeBrowser.tabs.sendMessage.mockResolvedValue({ ok: false, error: 'Extraction failed.' });
    render(<App />);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(
      "PryGif couldn't read this page. Reload the post once, then try again. (Extraction failed.)",
    );
    expect(screen.queryByRole('button', { name: /Grab/ })).not.toBeInTheDocument();
  });

  it('shows plain reload guidance for a malformed or missing extract response', async () => {
    fakeBrowser.tabs.sendMessage.mockResolvedValue(undefined);
    render(<App />);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(
      "PryGif couldn't read this page. Reload the post once, then try again.",
    );
    expect(alert.textContent).not.toContain('(');
  });

  it('leaves hook-missing and not-found responses to PopupView', async () => {
    fakeBrowser.tabs.sendMessage.mockResolvedValueOnce({
      ok: true,
      statusId: STATUS_ID,
      status: 'hook-missing',
      media: [],
    });
    const first = render(<App />);
    expect(
      await screen.findByText(
        "PryGif couldn't read this page. Reload the post once, then click the PryGif icon again.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Grab/ })).not.toBeInTheDocument();
    first.unmount();

    fakeBrowser.tabs.sendMessage.mockResolvedValueOnce({
      ok: true,
      statusId: STATUS_ID,
      status: 'not-found',
      media: [],
    });
    render(<App />);
    expect(
      await screen.findByText(
        "PryGif couldn't read this post yet. Wait for the post to finish loading, then open PryGif again.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Grab/ })).not.toBeInTheDocument();
  });

  it('drops malformed media items from an extraction response without crashing', async () => {
    fakeBrowser.tabs.sendMessage.mockResolvedValue({
      ok: true,
      statusId: STATUS_ID,
      status: 'found',
      media: [
        null,
        { kind: 'photo', variants: [{ url: 'https://video.twimg.com/v/a.mp4', bitrate: 1, contentType: 'video/mp4' }] },
        { kind: 'video', variants: [] },
        { kind: 'video', variants: [{ url: 'https://evil.example/a.mp4', bitrate: 1, contentType: 'video/mp4' }] },
        { kind: 'video', variants: [{ url: 'https://video.twimg.com/v/a.mp4', bitrate: Number.NaN, contentType: 'video/mp4' }] },
        {
          kind: 'video',
          variants: [{ url: 'https://video.twimg.com/v/a.mp4', bitrate: 1, contentType: 'video/mp4' }],
          thumbnailUrl: 'https://evil.example/thumb.jpg',
        },
        { ...VIDEO, extra: 'untrusted' },
      ],
    });
    render(<App />);

    expect(await screen.findByText('Found 1 video/GIF item')).toBeInTheDocument();
    expect(screen.getByText('Video · 4.5 s · 704×1248')).toBeInTheDocument();
    const grab = screen.getByRole('button', { name: 'Grab as GIF' });
    expect(grab).toBeEnabled();

    fireEvent.click(grab);
    await waitFor(() => expect(sentMessages('PRYGIF_START_JOB')).toHaveLength(1));
    expect(sentMessages('PRYGIF_START_JOB')[0]).toEqual({
      type: 'PRYGIF_START_JOB',
      statusId: STATUS_ID,
      preset: 'match-source',
      media: VIDEO,
    });
  });

  it('shows the no-media message when every extracted item is malformed', async () => {
    fakeBrowser.tabs.sendMessage.mockResolvedValue({
      ok: true,
      statusId: STATUS_ID,
      status: 'found',
      media: [{ kind: 'video', variants: [] }, { kind: 'photo', variants: [] }],
    });
    render(<App />);

    expect(await screen.findByText('No video or GIF found in this post.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Grab/ })).not.toBeInTheDocument();
  });

  it('shows the no-media message for a seen post without video or GIF items', async () => {
    fakeBrowser.tabs.sendMessage.mockResolvedValue({
      ok: true,
      statusId: STATUS_ID,
      status: 'no-media',
      media: [],
    });
    render(<App />);

    expect(await screen.findByText('No video or GIF found in this post.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Grab/ })).not.toBeInTheDocument();
  });
});

describe('App presets', () => {
  it('updates the preset immediately, persists it, and ignores stale storage presets until confirmed', async () => {
    const setPreset = deferred<unknown>();
    fakeBrowser.runtime.sendMessage.mockImplementation(async message => {
      if (message.type === 'PRYGIF_SET_PRESET') return setPreset.promise;
      if (message.type === 'PRYGIF_RECONCILE') return { ok: true };
      return { ok: false, error: `Unexpected message: ${message.type}` };
    });
    render(<App />);

    const balanced = await screen.findByRole('radio', { name: 'Balanced' });
    const matchSource = screen.getByRole('radio', { name: 'Match source' });
    expect(matchSource).toBeChecked();

    fireEvent.click(balanced);
    expect(balanced).toBeChecked();
    expect(fakeBrowser.runtime.sendMessage).toHaveBeenCalledWith({
      type: 'PRYGIF_SET_PRESET',
      preset: 'balanced',
    });

    // A job-progress storage write carrying the old preset must not revert the pending choice.
    emitState(stateWith([makeJob('converting')], 'match-source'));
    expect(balanced).toBeChecked();

    // The storage event carrying the persisted preset confirms it.
    emitState(stateWith([makeJob('converting')], 'balanced'));
    await act(async () => {
      setPreset.resolve({ ok: true });
    });
    expect(balanced).toBeChecked();
  });

  it('falls back to the persisted preset when persisting fails, without surfacing an error', async () => {
    fakeBrowser.runtime.sendMessage.mockImplementation(async message => {
      if (message.type === 'PRYGIF_SET_PRESET') return { ok: false, error: 'Preset rejected.' };
      if (message.type === 'PRYGIF_RECONCILE') return { ok: true };
      return { ok: false, error: `Unexpected message: ${message.type}` };
    });
    fakeBrowser.storage.local.get.mockResolvedValue({
      [STATE_STORAGE_KEY]: stateWith([], 'balanced'),
    });
    render(<App />);

    const compact = await screen.findByRole('radio', { name: 'Compact' });
    const balanced = screen.getByRole('radio', { name: 'Balanced' });
    expect(balanced).toBeChecked();

    fireEvent.click(compact);
    expect(compact).toBeChecked();
    await waitFor(() => expect(balanced).toBeChecked());
    expect(compact).not.toBeChecked();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('reverts the preset when the background message rejects', async () => {
    fakeBrowser.runtime.sendMessage.mockImplementation(async message => {
      if (message.type === 'PRYGIF_SET_PRESET') throw new Error('worker unavailable');
      if (message.type === 'PRYGIF_RECONCILE') return { ok: true };
      return { ok: false, error: `Unexpected message: ${message.type}` };
    });
    render(<App />);

    const compact = await screen.findByRole('radio', { name: 'Compact' });
    fireEvent.click(compact);
    expect(compact).toBeChecked();
    await waitFor(() =>
      expect(screen.getByRole('radio', { name: 'Match source' })).toBeChecked(),
    );
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

describe('App grab and job actions', () => {
  it('starts a job with the selected media and preset, then follows storage updates', async () => {
    const start = deferred<unknown>();
    fakeBrowser.runtime.sendMessage.mockImplementation(async message => {
      switch (message.type) {
        case 'PRYGIF_START_JOB':
          return start.promise;
        case 'PRYGIF_RECONCILE':
        case 'PRYGIF_CANCEL_JOB':
        case 'PRYGIF_SHOW_IN_FOLDER':
          return { ok: true };
        case 'PRYGIF_DISMISS_JOB':
          return { ok: false, error: 'The job could not be found.' };
        default:
          return { ok: true };
      }
    });
    fakeBrowser.tabs.sendMessage.mockResolvedValue(found([VIDEO, GIF]));
    render(<App />);

    const gif = await screen.findByRole('radio', { name: /^GIF/ });
    fireEvent.click(gif);
    expect(gif).toBeChecked();

    const grab = screen.getByRole('button', { name: 'Grab as GIF' });
    fireEvent.click(grab);
    fireEvent.click(grab);
    expect(grab).toBeDisabled();
    expect(sentMessages('PRYGIF_START_JOB')).toEqual([
      { type: 'PRYGIF_START_JOB', statusId: STATUS_ID, preset: 'match-source', media: GIF },
    ]);

    await act(async () => {
      start.resolve({ ok: true, job: makeJob('queued') });
    });

    emitState(stateWith([makeJob('fetching')]));
    expect(await screen.findByText('Converting…')).toBeInTheDocument();
    expect(screen.getByText('PryGif is still working on the previous GIF.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Grab as GIF' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(sentMessages('PRYGIF_CANCEL_JOB')).toEqual([
      { type: 'PRYGIF_CANCEL_JOB', jobId: 'job-1' },
    ]);
    await act(async () => {});

    emitState(stateWith([makeJob('cancelled')]));
    expect(await screen.findByText('Stopped')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Grab as GIF' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Cancel' })).not.toBeInTheDocument();

    const doneJob = makeJob('done', {
      downloadId: 9,
      savedName: 'C:\\Users\\me\\Downloads\\prygif-2026-12-31_14-05-32.gif',
      result: { bytes: 574_667 },
    });
    emitState(stateWith([doneJob]));
    expect(await screen.findByText('Saved to Downloads')).toBeInTheDocument();
    expect(screen.getByText(FILENAME)).toBeInTheDocument();
    expect(screen.getByText('561.2 KB')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Show in folder' }));
    await waitFor(() =>
      expect(sentMessages('PRYGIF_SHOW_IN_FOLDER')).toEqual([
        { type: 'PRYGIF_SHOW_IN_FOLDER', jobId: 'job-1' },
      ]),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('The job could not be found.');

    fakeBrowser.runtime.sendMessage.mockImplementation(async message => {
      if (message.type === 'PRYGIF_DISMISS_JOB') return { ok: true };
      return { ok: true, message };
    });
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    await waitFor(() =>
      expect(screen.queryByText('The job could not be found.')).not.toBeInTheDocument(),
    );
    expect(sentMessages('PRYGIF_DISMISS_JOB')).toHaveLength(2);
  });

  it('shows the background error when a grab is refused and re-enables Grab', async () => {
    fakeBrowser.runtime.sendMessage.mockImplementation(async message => {
      if (message.type === 'PRYGIF_START_JOB') {
        return { ok: false, code: 'failed', error: 'The selected media has no video variants.' };
      }
      return { ok: true };
    });
    render(<App />);

    const grab = await screen.findByRole('button', { name: 'Grab as GIF' });
    fireEvent.click(grab);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The selected media has no video variants.',
    );
    expect(grab).toBeEnabled();
    expect(sentMessages('PRYGIF_START_JOB')).toHaveLength(1);
  });

  it('shows a plain fallback and the error detail when starting the job throws', async () => {
    fakeBrowser.runtime.sendMessage.mockRejectedValue(
      new Error('The message port closed before a response was received.'),
    );
    render(<App />);

    const grab = await screen.findByRole('button', { name: 'Grab as GIF' });
    fireEvent.click(grab);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The message port closed before a response was received.',
    );
    expect(grab).toBeEnabled();
  });

  it('clears the previous action error when a new grab starts', async () => {
    let startCalls = 0;
    fakeBrowser.runtime.sendMessage.mockImplementation(async message => {
      if (message.type === 'PRYGIF_START_JOB') {
        startCalls += 1;
        return startCalls === 1
          ? { ok: false, code: 'failed', error: 'Could not start the conversion.' }
          : { ok: true, job: makeJob('queued') };
      }
      return { ok: true };
    });
    render(<App />);

    const grab = await screen.findByRole('button', { name: 'Grab as GIF' });
    fireEvent.click(grab);
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not start the conversion.');

    const retry = deferred<unknown>();
    fakeBrowser.runtime.sendMessage.mockImplementation(async message => {
      if (message.type === 'PRYGIF_START_JOB') return retry.promise;
      return { ok: true };
    });
    fireEvent.click(grab);
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());

    await act(async () => {
      retry.resolve({ ok: true, job: makeJob('queued') });
    });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('surfaces a failed cancel and clears it on a later successful cancel', async () => {
    fakeBrowser.storage.local.get.mockResolvedValue({
      [STATE_STORAGE_KEY]: stateWith([makeJob('converting')]),
    });
    fakeBrowser.runtime.sendMessage.mockImplementation(async message => {
      if (message.type === 'PRYGIF_CANCEL_JOB') {
        return { ok: false, error: 'The GIF is already being saved.' };
      }
      return { ok: true };
    });
    render(<App />);

    const cancel = await screen.findByRole('button', { name: 'Cancel' });
    fireEvent.click(cancel);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The GIF is already being saved.',
    );

    fakeBrowser.runtime.sendMessage.mockImplementation(async message => {
      if (message.type === 'PRYGIF_CANCEL_JOB') return { ok: true };
      return { ok: true };
    });
    fireEvent.click(cancel);
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
  });

  it('clears a stale action error when the displayed job state changes', async () => {
    fakeBrowser.storage.local.get.mockResolvedValue({
      [STATE_STORAGE_KEY]: stateWith([makeJob('optimizing')]),
    });
    fakeBrowser.runtime.sendMessage.mockImplementation(async message => {
      if (message.type === 'PRYGIF_CANCEL_JOB') {
        return { ok: false, error: 'The GIF is already being saved.' };
      }
      return { ok: true };
    });
    render(<App />);

    fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('The GIF is already being saved.');

    emitState(stateWith([makeJob('done', { downloadId: 7, savedName: FILENAME })]));
    expect(await screen.findByText('Saved to Downloads')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

describe('App storage updates', () => {
  it('ignores non-local areas and other keys, and resets when the stored key is removed', async () => {
    fakeBrowser.storage.local.get.mockResolvedValue({
      [STATE_STORAGE_KEY]: stateWith([makeJob('done')], 'balanced'),
    });
    render(<App />);
    expect(await screen.findByText('Saved to Downloads')).toBeInTheDocument();

    emitState(stateWith([], 'compact'), 'sync');
    emitStorage({ 'other.key': { newValue: { anything: true } } });
    expect(screen.getByText('Saved to Downloads')).toBeInTheDocument();

    emitStorage({ [STATE_STORAGE_KEY]: { oldValue: stateWith([makeJob('done')]) } });
    await waitFor(() =>
      expect(screen.queryByText('Saved to Downloads')).not.toBeInTheDocument(),
    );
  });

  it('keeps a newer storage change that arrives while initial state is loading', async () => {
    const stored = deferred<Record<string, unknown>>();
    fakeBrowser.storage.local.get.mockReturnValue(stored.promise);
    const extract = deferred<unknown>();
    fakeBrowser.tabs.sendMessage.mockReturnValue(extract.promise);
    render(<App />);

    // The storage event lands before the initial read resolves.
    await waitFor(() => expect(storageListeners.size).toBe(1));
    emitState(stateWith([makeJob('converting')]));

    await act(async () => {
      stored.resolve({ [STATE_STORAGE_KEY]: stateWith([makeJob('done')]) });
    });
    expect(await screen.findByText('Reading the post…')).toBeInTheDocument();
    expect(await screen.findByText('Converting…')).toBeInTheDocument();
    expect(screen.queryByText('Saved to Downloads')).not.toBeInTheDocument();
  });
});

describe('App reconcile nudges', () => {
  it('nudges immediately on open and every 3 s while a job is active, then stops on unmount', async () => {
    vi.useFakeTimers();
    fakeBrowser.storage.local.get.mockResolvedValue({
      [STATE_STORAGE_KEY]: stateWith([makeJob('converting')]),
    });
    fakeBrowser.runtime.sendMessage.mockResolvedValue({ ok: true });
    const { unmount } = render(<App />);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    const nudges = () => sentMessages('PRYGIF_RECONCILE');
    expect(nudges()).toEqual([{ type: 'PRYGIF_RECONCILE' }]);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });
    expect(nudges()).toHaveLength(2);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(6000);
    });
    expect(nudges()).toHaveLength(4);

    unmount();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(9000);
    });
    expect(nudges()).toHaveLength(4);
    expect(storageListeners.size).toBe(0);
  });

  it('stops nudging once the job becomes terminal', async () => {
    vi.useFakeTimers();
    fakeBrowser.storage.local.get.mockResolvedValue({
      [STATE_STORAGE_KEY]: stateWith([makeJob('optimizing')]),
    });
    fakeBrowser.runtime.sendMessage.mockResolvedValue({ ok: true });
    render(<App />);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(sentMessages('PRYGIF_RECONCILE')).toHaveLength(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });
    expect(sentMessages('PRYGIF_RECONCILE')).toHaveLength(2);

    emitState(stateWith([makeJob('done', { downloadId: 1, result: { bytes: 10 } })]));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(9000);
    });
    expect(sentMessages('PRYGIF_RECONCILE')).toHaveLength(2);
  });

  it('does not nudge without an active job and ignores nudge rejections', async () => {
    vi.useFakeTimers();
    fakeBrowser.storage.local.get.mockResolvedValue({
      [STATE_STORAGE_KEY]: stateWith([makeJob('error')]),
    });
    render(<App />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(9000);
    });
    expect(sentMessages('PRYGIF_RECONCILE')).toHaveLength(0);
    cleanup();

    fakeBrowser.storage.local.get.mockResolvedValue({
      [STATE_STORAGE_KEY]: stateWith([makeJob('saving')]),
    });
    fakeBrowser.runtime.sendMessage.mockRejectedValue(new Error('worker asleep'));
    render(<App />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(sentMessages('PRYGIF_RECONCILE')).toHaveLength(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(6000);
    });
    expect(sentMessages('PRYGIF_RECONCILE')).toHaveLength(3);
  });
});
