// Copies the pinned FFmpeg.wasm and gifsicle engine assets into public/ so WXT
// bundles them as local extension resources (no CDN, no Blob workers).
import { copyFileSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import gifsicle from 'gifsicle-wasm-browser';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ffmpegOutDir = path.join(root, 'public', 'ffmpeg');
const gifsicleOut = path.join(root, 'public', 'gifsicle-worker.js');

const FFMPEG_CORE_FILES = ['ffmpeg-core.js', 'ffmpeg-core.wasm'];
const FFMPEG_WORKER_FILES = ['worker.js', 'const.js', 'utils.js', 'errors.js'];

function resolveModuleFile(specifier) {
  let resolved;
  try {
    resolved = fileURLToPath(import.meta.resolve(specifier));
  } catch (error) {
    throw new Error(`Could not resolve ${specifier}: ${error.message}`);
  }
  return resolved;
}

function copyFiles(sourceDir, names, destinationDir) {
  for (const name of names) {
    const source = path.join(sourceDir, name);
    const destination = path.join(destinationDir, name);
    copyFileSync(source, destination);
    if (statSync(destination).size === 0) {
      throw new Error(`Copied asset is empty: ${destination}`);
    }
  }
}

const ffmpegCoreEntry = resolveModuleFile('@ffmpeg/core');
const ffmpegWorkerEntry = resolveModuleFile('@ffmpeg/ffmpeg/worker');

mkdirSync(ffmpegOutDir, { recursive: true });
// Core and worker entry files are resolved independently so the ESM build of
// each package is used regardless of require/import export conditions.
copyFiles(path.dirname(ffmpegCoreEntry), FFMPEG_CORE_FILES, ffmpegOutDir);
copyFiles(path.dirname(ffmpegWorkerEntry), FFMPEG_WORKER_FILES, ffmpegOutDir);

const gifsicleWorkerSource = gifsicle?.tool?.workerLocalUrl;
if (typeof gifsicleWorkerSource !== 'string' || gifsicleWorkerSource.length === 0) {
  throw new Error('gifsicle-wasm-browser did not expose tool.workerLocalUrl');
}
writeFileSync(gifsicleOut, gifsicleWorkerSource, 'utf8');

const wasmBytes = statSync(path.join(ffmpegOutDir, 'ffmpeg-core.wasm')).size;
const gifsicleBytes = statSync(gifsicleOut).size;
if (wasmBytes < 10_000_000) {
  throw new Error(`ffmpeg-core.wasm looks too small (${wasmBytes} bytes); check @ffmpeg/core`);
}
if (gifsicleBytes < 100_000) {
  throw new Error(`gifsicle-worker.js looks too small (${gifsicleBytes} bytes); check gifsicle-wasm-browser`);
}

console.log(
  `prepare-assets: ffmpeg-core.wasm ${(wasmBytes / (1024 * 1024)).toFixed(1)} MB, ` +
    `gifsicle-worker.js ${(gifsicleBytes / 1024).toFixed(0)} KB`,
);
