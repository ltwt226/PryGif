import type { SourceProbe } from '../types';

export const DURATION_RE = /Duration:\s*(\d+):(\d{2}):(\d{2}(?:\.\d+)?)/;
export const SIZE_RE = /\b(\d{2,5})x(\d{2,5})\b/;
export const FPS_RE = /(\d+(?:\.\d+)?)\s+fps\b/;

export function parseFfmpegProbe(logLines: string[]): SourceProbe | null {
  let durationSec: number | null = null;
  for (const line of logLines) {
    const match = DURATION_RE.exec(line);
    if (match) {
      durationSec = Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]);
      break;
    }
  }
  if (durationSec === null) return null;

  const videoLine = logLines.find((line) => line.includes('Video:'));
  if (videoLine === undefined) return null;

  const size = SIZE_RE.exec(videoLine);
  const fps = FPS_RE.exec(videoLine);
  if (!size || !fps) return null;

  return {
    width: Number(size[1]),
    height: Number(size[2]),
    durationSec,
    fps: Number(fps[1]),
  };
}
