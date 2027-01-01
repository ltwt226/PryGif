import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ConversionSnapshot, MediaItem } from '../../lib/types';

const PROBE_LOGS = [
  'Input #0, mov,mp4,m4a,3gp,3g2,mj2, from input.mp4:',
  '  Duration: 00:00:10.00, start: 0.000000, bitrate: 500 kb/s',
  '  Stream #0:0(und): Video: h264 (High), yuv420p(progressive), 640x360, 30 fps, 30 tbr, 15360 tbn',
];

const hoisted = vi.hoisted(() => {
  const state = {
    files: new Map<string, Uint8Array>(),
    deleted: [] as string[],
    execCalls: [] as string[][],
    probeLogs: [] as string[],
    failPalette: false,
    failGif: false,
    rawGif: new Uint8Array([1, 2, 3, 4]),
    gifsicleCalls: [] as unknown[],
    gifsicleOutputs: [{ name: 'out.gif', file: new Uint8Array([9, 8, 7]) }] as unknown,
    gifsicleError: null as Error | null,
  };

  class MockFFmpeg {
    loaded = false;
    readonly listeners = new Set<(event: { message: string }) => void>();

    async load(): Promise<void> {
      this.loaded = true;
    }

    on(_event: string, listener: (event: { message: string }) => void): void {
      this.listeners.add(listener);
    }

    off(_event: string, listener: (event: { message: string }) => void): void {
      this.listeners.delete(listener);
    }

    async writeFile(path: string, data: Uint8Array): Promise<void> {
      state.files.set(path, data);
    }

    async readFile(path: string): Promise<Uint8Array> {
      const data = state.files.get(path);
      if (!data) throw new Error(`missing virtual file ${path}`);
      return data;
    }

    async deleteFile(path: string): Promise<void> {
      state.deleted.push(path);
      state.files.delete(path);
    }

    async exec(args: string[]): Promise<number> {
      state.execCalls.push([...args]);
      if (args.length === 2 && args[0] === '-i' && args[1] === 'input.mp4') {
        for (const line of state.probeLogs) {
          for (const listener of this.listeners) listener({ message: line });
        }
        return 1;
      }
      if (args.at(-1) === 'palette.png') {
        if (state.failPalette) return 1;
        state.files.set('palette.png', new Uint8Array([1]));
        return 0;
      }
      if (args.at(-1) === 'out-raw.gif') {
        if (state.failGif) return 1;
        state.files.set('out-raw.gif', state.rawGif);
        return 0;
      }
      throw new Error(`unexpected ffmpeg args: ${args.join(' ')}`);
    }

    terminate(): void {
      this.loaded = false;
    }
  }

  const gifsicle = {
    tool: {} as Record<string, unknown>,
    run: vi.fn(async (options: unknown) => {
      state.gifsicleCalls.push(options);
      if (state.gifsicleError) throw state.gifsicleError;
      return state.gifsicleOutputs;
    }),
  };

  function reset(): void {
    state.files.clear();
    state.deleted.length = 0;
    state.execCalls.length = 0;
    state.probeLogs = [...PROBE_LOGS];
    state.failPalette = false;
    state.failGif = false;
    state.rawGif = new Uint8Array([1, 2, 3, 4]);
    state.gifsicleCalls.length = 0;
    state.gifsicleOutputs = [{ name: 'out.gif', file: new Uint8Array([9, 8, 7]) }];
    state.gifsicleError = null;
    gifsicle.tool = {};
  }

  return { state, MockFFmpeg, gifsicle, reset };
});

vi.mock('@ffmpeg/ffmpeg', () => ({ FFmpeg: hoisted.MockFFmpeg }));
vi.mock('gifsicle-wasm-browser', () => ({ default: hoisted.gifsicle }));
vi.mock('wxt/browser', () => ({
  browser: { runtime: { getURL: (path: string) => `chrome-extension://prygif/${path}` } },
}));

import {
  PipelineError,
  runConversionJob,
  toJobError,
} from '../../entrypoints/offscreen/run-job';

const MEDIA: MediaItem = {
  kind: 'video',
  variants: [
    {
      url: 'https://video.twimg.com/v/low.mp4',
      bitrate: 832000,
      width: 640,
      height: 360,
      contentType: 'video/mp4',
    },
    {
      url: 'https://video.twimg.com/v/640x360/high.mp4',
      bitrate: 2176000,
      width: 640,
      height: 360,
      contentType: 'video/mp4',
    },
  ],
};

const CONVERSION: ConversionSnapshot = { maxShortSide: 240, maxFps: 12, lossy: 20 };
const CONVERSION_FAILED =
  'Could not convert this video. Try a smaller preset or try again.';

function stubFetchArrayBuffer(bytes = new Uint8Array([1, 2, 3, 4])) {
  const fetchMock = vi.fn(async () => ({
    ok: true,
    arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
  }));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

beforeEach(() => {
  hoisted.reset();
  Object.defineProperty(URL, 'createObjectURL', {
    value: vi.fn(() => 'blob:test'),
    configurable: true,
    writable: true,
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('toJobError', () => {
  it('preserves PipelineError codes/messages and maps unknown errors to actionable conversion failure', () => {
    expect(toJobError(new PipelineError('fetch-failed', 'Could not download the video.'))).toEqual({
      code: 'fetch-failed',
      message: 'Could not download the video.',
    });
    expect(toJobError(new Error('unexpected'))).toEqual({
      code: 'conversion-failed',
      message: CONVERSION_FAILED,
    });
  });
});

describe('runConversionJob', () => {
  it('converts the best variant using the snapshot limits and cleans up virtual files', async () => {
    const fetchMock = stubFetchArrayBuffer();
    const phases: string[] = [];

    const result = await runConversionJob(MEDIA, CONVERSION, phase => phases.push(phase));

    expect(fetchMock).toHaveBeenCalledWith('https://video.twimg.com/v/640x360/high.mp4');
    expect(hoisted.state.execCalls).toEqual([
      ['-i', 'input.mp4'],
      [
        '-y', '-i', 'input.mp4', '-vf',
        'fps=12,scale=427:240:flags=lanczos,palettegen=stats_mode=diff',
        '-frames:v', '1', '-update', '1', 'palette.png',
      ],
      [
        '-y', '-i', 'input.mp4', '-i', 'palette.png', '-lavfi',
        '[0:v]fps=12,scale=427:240:flags=lanczos[x];[x][1:v]paletteuse=dither=sierra2_4a',
        '-loop', '0', '-an', 'out-raw.gif',
      ],
    ]);
    expect(hoisted.state.deleted).toEqual(['input.mp4', 'palette.png', 'out-raw.gif']);
    expect(hoisted.gifsicle.tool.worker).toBeTypeOf('function');
    expect((hoisted.gifsicle.tool.worker as () => string)()).toBe(
      'chrome-extension://prygif/gifsicle-worker.js',
    );
    expect(hoisted.gifsicle.run).toHaveBeenCalledTimes(1);
    const gifsicleOptions = hoisted.state.gifsicleCalls[0] as {
      input: Array<{ name: string; file: ArrayBuffer }>;
      command: string[];
    };
    expect(gifsicleOptions.input).toHaveLength(1);
    expect(gifsicleOptions.input[0]!.name).toBe('in.gif');
    expect(gifsicleOptions.input[0]!.file).toBeInstanceOf(ArrayBuffer);
    expect(gifsicleOptions.input[0]!.file).toBe(hoisted.state.rawGif.buffer);
    expect(gifsicleOptions.input[0]!.file.byteLength).toBe(4);
    expect(gifsicleOptions.command).toEqual(['-O2 --lossy=20 in.gif -o /out/out.gif']);
    const createBlobUrl = URL.createObjectURL as unknown as ReturnType<typeof vi.fn>;
    const blob = createBlobUrl.mock.calls[0]?.[0] as Blob;
    expect(blob.size).toBe(3);
    expect(blob.type).toBe('image/gif');

    expect(phases).toEqual(['converting', 'optimizing']);
    expect(result).toEqual({
      blobUrl: 'blob:test',
      bytes: 3,
      rawGifBytes: 4,
      outputWidth: 427,
      outputHeight: 240,
      durationSec: 10,
    });
  });

  it('rejects disallowed media URLs before fetching', async () => {
    const fetchMock = stubFetchArrayBuffer();
    const media: MediaItem = {
      kind: 'video',
      variants: [
        {
          url: 'https://evil.example/v.mp4',
          bitrate: 1000,
          contentType: 'video/mp4',
        },
      ],
    };

    await expect(runConversionJob(media, CONVERSION, () => {})).rejects.toMatchObject({
      code: 'source-rejected',
      message: 'No usable video or GIF source was found.',
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('reports fetch failures and empty bodies as fetch-failed', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline'); }));
    await expect(runConversionJob(MEDIA, CONVERSION, () => {})).rejects.toMatchObject({
      code: 'fetch-failed',
      message: 'Could not download the video. Check your connection and try again.',
    });

    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false })));
    await expect(runConversionJob(MEDIA, CONVERSION, () => {})).rejects.toMatchObject({
      code: 'fetch-failed',
    });

    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(0) })));
    await expect(runConversionJob(MEDIA, CONVERSION, () => {})).rejects.toMatchObject({
      code: 'fetch-failed',
      message: 'The downloaded video was empty.',
    });
  });

  it('reports missing probe metadata as probe-failed and still deletes virtual files', async () => {
    stubFetchArrayBuffer();
    hoisted.state.probeLogs = ['Invalid data found when processing input'];

    await expect(runConversionJob(MEDIA, CONVERSION, () => {})).rejects.toMatchObject({
      code: 'probe-failed',
      message: 'Could not read video metadata.',
    });
    expect(hoisted.state.deleted).toEqual(['input.mp4', 'palette.png', 'out-raw.gif']);
  });

  it('reports palette or GIF conversion failures as conversion-failed with next-step guidance', async () => {
    stubFetchArrayBuffer();
    hoisted.state.failPalette = true;

    await expect(runConversionJob(MEDIA, CONVERSION, () => {})).rejects.toMatchObject({
      code: 'conversion-failed',
      message: CONVERSION_FAILED,
    });
    expect(hoisted.state.deleted).toEqual(['input.mp4', 'palette.png', 'out-raw.gif']);
    expect(hoisted.gifsicle.run).not.toHaveBeenCalled();
  });

  it('reports optimizer errors or empty outputs as optimize-failed', async () => {
    stubFetchArrayBuffer();
    hoisted.state.gifsicleError = new Error('boom');

    await expect(runConversionJob(MEDIA, CONVERSION, () => {})).rejects.toMatchObject({
      code: 'optimize-failed',
      message: 'Could not optimize this GIF.',
    });

    hoisted.state.gifsicleError = null;
    hoisted.state.gifsicleOutputs = [];
    await expect(runConversionJob(MEDIA, CONVERSION, () => {})).rejects.toMatchObject({
      code: 'optimize-failed',
      message: 'Could not optimize this GIF.',
    });
  });
});
