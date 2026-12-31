/**
 * Lazily creates and caches one loaded engine instance. The @ffmpeg/ffmpeg
 * client marks `loaded = false` and drops its worker when the worker crashes
 * or is terminated, so a non-loaded cached instance must be replaced by a
 * fresh load rather than reused. Failed loads clear the in-flight promise so
 * the next call can retry.
 */
export function createFfmpegLoader<T extends { loaded: boolean }>(
  load: () => Promise<T>,
): () => Promise<T> {
  let instance: T | null = null;
  let loading: Promise<T> | null = null;

  return async function getFfmpeg(): Promise<T> {
    if (instance) {
      if (instance.loaded) return instance;
      // A crashed worker terminates the instance; start clean on the next run.
      instance = null;
      loading = null;
    }
    if (!loading) {
      loading = load().then(
        (ffmpeg) => {
          instance = ffmpeg;
          loading = null;
          return ffmpeg;
        },
        (error: unknown) => {
          loading = null;
          throw error;
        },
      );
    }
    return await loading;
  };
}
