import { FFmpeg } from '@ffmpeg/ffmpeg';
import gifsicle from 'gifsicle-wasm-browser';
import { browser } from 'wxt/browser';
import type { OffscreenPhase, PipelineResult } from '../../lib/messages';
import { buildFfmpegPasses, buildGifsicleCommand } from '../../lib/pipeline/commands';
import { pickBestVariant, resolveSourceProbe } from '../../lib/pipeline/source';
import { computeOutputPlan } from '../../lib/presets';
import { isAllowedSourceUrl } from '../../lib/site';
import type { JobError, MediaItem, OutputPlan, PresetId, SourceProbe } from '../../lib/types';

export class PipelineError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'PipelineError';
    this.code = code;
  }
}

const SOURCE_REJECTED_MESSAGE = 'No usable video or GIF source was found.';
const FETCH_FAILED_MESSAGE = 'Could not download the video. Check your connection and try again.';
const EMPTY_FETCH_MESSAGE = 'The downloaded video was empty.';
const PROBE_FAILED_MESSAGE = 'Could not read video metadata.';
const CONVERSION_FAILED_MESSAGE = 'Could not convert this video.';
const OPTIMIZE_FAILED_MESSAGE = 'Could not optimize this GIF.';

export function toJobError(error: unknown): JobError {
  if (error instanceof PipelineError) return { code: error.code, message: error.message };
  return { code: 'conversion-failed', message: CONVERSION_FAILED_MESSAGE };
}

function runtimeUrl(path: string): string {
  // WXT narrows getURL() to known entrypoints; engine assets are public/ files.
  const getURL = browser.runtime.getURL as (path: string) => string;
  return getURL(path);
}

let ffmpegInstance: FFmpeg | null = null;
let ffmpegLoading: Promise<FFmpeg> | null = null;

async function loadFfmpeg(): Promise<FFmpeg> {
  const ffmpeg = new FFmpeg();
  await ffmpeg.load({
    coreURL: runtimeUrl('ffmpeg/ffmpeg-core.js'),
    wasmURL: runtimeUrl('ffmpeg/ffmpeg-core.wasm'),
    classWorkerURL: runtimeUrl('ffmpeg/worker.js'),
  });
  return ffmpeg;
}

async function getFfmpeg(): Promise<FFmpeg> {
  if (ffmpegInstance) {
    if (ffmpegInstance.loaded) return ffmpegInstance;
    // A crashed worker terminates the instance; start clean on the next run.
    ffmpegInstance = null;
  }
  if (!ffmpegLoading) {
    ffmpegLoading = loadFfmpeg().then(
      (ffmpeg) => {
        ffmpegInstance = ffmpeg;
        return ffmpeg;
      },
      (error: unknown) => {
        ffmpegLoading = null;
        throw error;
      },
    );
  }
  return await ffmpegLoading;
}

async function fetchSource(url: string): Promise<Uint8Array> {
  let response: Response;
  try {
    response = await fetch(url);
  } catch {
    throw new PipelineError('fetch-failed', FETCH_FAILED_MESSAGE);
  }
  if (!response.ok) throw new PipelineError('fetch-failed', FETCH_FAILED_MESSAGE);

  let buffer: ArrayBuffer;
  try {
    buffer = await response.arrayBuffer();
  } catch {
    throw new PipelineError('fetch-failed', FETCH_FAILED_MESSAGE);
  }
  if (buffer.byteLength === 0) throw new PipelineError('fetch-failed', EMPTY_FETCH_MESSAGE);
  return new Uint8Array(buffer);
}

async function probeSource(ffmpeg: FFmpeg, media: MediaItem): Promise<SourceProbe> {
  const logLines: string[] = [];
  const onLog = ({ message }: { message: string }) => {
    logLines.push(message);
  };
  ffmpeg.on('log', onLog);
  try {
    // Metadata-only invocation exits non-zero ("no output file"); the logs are
    // the probe result.
    await ffmpeg.exec(['-i', 'input.mp4']);
  } catch {
    // A failed probe is reported below when no usable metadata was logged.
  } finally {
    ffmpeg.off('log', onLog);
  }
  const probe = resolveSourceProbe(logLines, media);
  if (!probe) throw new PipelineError('probe-failed', PROBE_FAILED_MESSAGE);
  return probe;
}

async function convertToRawGif(
  ffmpeg: FFmpeg,
  inputBytes: Uint8Array,
  media: MediaItem,
  preset: PresetId,
  onPlan: (plan: OutputPlan) => void,
): Promise<{ rawBytes: Uint8Array; probe: SourceProbe; plan: OutputPlan }> {
  const fsFiles = ['input.mp4', 'palette.png', 'out-raw.gif'];
  try {
    await ffmpeg.writeFile('input.mp4', inputBytes);

    const probe = await probeSource(ffmpeg, media);
    const plan = computeOutputPlan(probe, preset);
    onPlan(plan);

    const { paletteArgs, gifArgs } = buildFfmpegPasses({
      input: 'input.mp4',
      palette: 'palette.png',
      rawGif: 'out-raw.gif',
      plan,
    });

    const paletteCode = await ffmpeg.exec(paletteArgs);
    if (paletteCode !== 0) throw new PipelineError('conversion-failed', CONVERSION_FAILED_MESSAGE);

    const gifCode = await ffmpeg.exec(gifArgs);
    if (gifCode !== 0) throw new PipelineError('conversion-failed', CONVERSION_FAILED_MESSAGE);

    const rawBytes = await ffmpeg.readFile('out-raw.gif');
    if (!(rawBytes instanceof Uint8Array) || rawBytes.byteLength === 0) {
      throw new PipelineError('conversion-failed', CONVERSION_FAILED_MESSAGE);
    }
    return { rawBytes, probe, plan };
  } finally {
    await Promise.allSettled(fsFiles.map((file) => ffmpeg.deleteFile(file)));
  }
}

async function outputEntryToBytes(entry: unknown): Promise<Uint8Array | null> {
  if (entry === null || typeof entry !== 'object') return null;
  if (entry instanceof Blob) return new Uint8Array(await entry.arrayBuffer());
  const file = (entry as { file?: unknown }).file;
  if (file instanceof Blob) return new Uint8Array(await file.arrayBuffer());
  if (file instanceof ArrayBuffer) return new Uint8Array(file);
  if (ArrayBuffer.isView(file)) {
    return new Uint8Array(file.buffer, file.byteOffset, file.byteLength);
  }
  return null;
}

async function optimizeGif(rawBytes: Uint8Array): Promise<Uint8Array> {
  // Always load the packaged classic worker from the extension, never the
  // wrapper's default Blob URL.
  gifsicle.tool.worker = () => runtimeUrl('gifsicle-worker.js');

  // The wrapper hangs on typed-array views; give it a standalone ArrayBuffer.
  const inputBuffer = rawBytes.slice().buffer as ArrayBuffer;
  let outputs: Awaited<ReturnType<typeof gifsicle.run>>;
  try {
    outputs = await gifsicle.run({
      input: [{ name: 'in.gif', file: inputBuffer }],
      command: buildGifsicleCommand('in.gif', '/out/out.gif'),
    });
  } catch {
    throw new PipelineError('optimize-failed', OPTIMIZE_FAILED_MESSAGE);
  }
  if (!Array.isArray(outputs) || outputs.length === 0) {
    throw new PipelineError('optimize-failed', OPTIMIZE_FAILED_MESSAGE);
  }

  const named = outputs.find((entry) => entry?.name === 'out.gif');
  const bytes = await outputEntryToBytes(named ?? outputs[0]);
  if (!bytes || bytes.byteLength === 0) {
    throw new PipelineError('optimize-failed', OPTIMIZE_FAILED_MESSAGE);
  }
  return bytes;
}

/**
 * Runs fetch -> probe -> two-pass FFmpeg palette conversion -> gifsicle
 * optimization for one job. Phase transitions are reported through onPhase
 * before entering converting and optimizing.
 */
export async function runConversionJob(
  media: MediaItem,
  preset: PresetId,
  onPhase: (phase: OffscreenPhase) => void,
): Promise<PipelineResult> {
  const variant = pickBestVariant(media);
  if (!variant || typeof variant.url !== 'string' || !isAllowedSourceUrl(variant.url)) {
    throw new PipelineError('source-rejected', SOURCE_REJECTED_MESSAGE);
  }
  // Validate immediately before fetch: relay-forwarded URLs are untrusted.
  const inputBytes = await fetchSource(variant.url);

  const ffmpeg = await getFfmpeg();
  const { rawBytes, probe, plan } = await convertToRawGif(
    ffmpeg,
    inputBytes,
    media,
    preset,
    () => onPhase('converting'),
  );

  onPhase('optimizing');
  const finalBytes = await optimizeGif(rawBytes);

  const blobUrl = URL.createObjectURL(new Blob([new Uint8Array(finalBytes)], { type: 'image/gif' }));
  return {
    blobUrl,
    bytes: finalBytes.byteLength,
    rawGifBytes: rawBytes.byteLength,
    outputWidth: plan.width,
    outputHeight: plan.height,
    durationSec: probe.durationSec,
  };
}
