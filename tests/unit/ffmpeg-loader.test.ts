import { describe, expect, it, vi } from 'vitest';
import { createFfmpegLoader } from '../../lib/pipeline/ffmpeg-loader';

interface FakeFfmpeg {
  loaded: boolean;
  id: number;
}

describe('createFfmpegLoader', () => {
  it('caches a loaded instance and reloads after the worker terminates', async () => {
    let nextId = 0;
    const load = vi.fn(async (): Promise<FakeFfmpeg> => ({ loaded: true, id: ++nextId }));
    const getFfmpeg = createFfmpegLoader(load);

    const first = await getFfmpeg();
    expect(first).toEqual({ loaded: true, id: 1 });
    expect(await getFfmpeg()).toBe(first);
    expect(load).toHaveBeenCalledTimes(1);

    // @ffmpeg/ffmpeg's #terminate() sets loaded = false after a worker crash.
    first.loaded = false;

    const second = await getFfmpeg();
    expect(second).not.toBe(first);
    expect(second).toEqual({ loaded: true, id: 2 });
    expect(load).toHaveBeenCalledTimes(2);
    expect(await getFfmpeg()).toBe(second);
  });

  it('deduplicates concurrent loads and keeps the first instance', async () => {
    let resolveLoad!: (value: FakeFfmpeg) => void;
    const pending = new Promise<FakeFfmpeg>((resolve) => {
      resolveLoad = resolve;
    });
    const load = vi.fn(() => pending);
    const getFfmpeg = createFfmpegLoader(load);

    const firstCall = getFfmpeg();
    const secondCall = getFfmpeg();
    resolveLoad({ loaded: true, id: 1 });

    const [first, second] = await Promise.all([firstCall, secondCall]);
    expect(first).toBe(second);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('retries after a failed load, including after a terminated instance', async () => {
    const load = vi
      .fn<() => Promise<FakeFfmpeg>>()
      .mockRejectedValueOnce(new Error('load failed'))
      .mockResolvedValueOnce({ loaded: true, id: 1 })
      .mockRejectedValueOnce(new Error('reload failed'))
      .mockResolvedValueOnce({ loaded: true, id: 2 });
    const getFfmpeg = createFfmpegLoader(load);

    await expect(getFfmpeg()).rejects.toThrow('load failed');

    const first = await getFfmpeg();
    expect(first).toEqual({ loaded: true, id: 1 });

    first.loaded = false;
    await expect(getFfmpeg()).rejects.toThrow('reload failed');

    const second = await getFfmpeg();
    expect(second).not.toBe(first);
    expect(second).toEqual({ loaded: true, id: 2 });
    expect(load).toHaveBeenCalledTimes(4);
  });
});
