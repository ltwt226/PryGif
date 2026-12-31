import { describe, expect, it } from 'vitest';
import { parseFfmpegProbe } from '../../lib/pipeline/probe';

describe('parseFfmpegProbe', () => {
  it('parses duration, dimensions, and fps from an X GIF-style probe log', () => {
    expect(parseFfmpegProbe(['  Duration: 00:00:03.55, start: 0.000000, bitrate: 125 kb/s', '  Stream #0:0[0x1](und): Video: h264 (Main) (avc1), yuv420p(progressive), 480x382, 121 kb/s, 14.93 fps, 20 tbr, 100 tbn (default)']))
      .toEqual({ width: 480, height: 382, durationSec: 3.55, fps: 14.93 });
  });

  it('parses a 1080p probe log with SAR/DAR annotations', () => {
    expect(parseFfmpegProbe(['Duration: 00:00:10.00, start: 0.000000, bitrate: 8000 kb/s', 'Stream #0:0(und): Video: h264 (High), yuv420p, 1920x1080 [SAR 1:1 DAR 16:9], 29.97 fps, 29.97 tbr, 90k tbn']))
      .toEqual({ width: 1920, height: 1080, durationSec: 10, fps: 29.97 });
  });

  it('returns null for missing or unusable fields', () => {
    for (const bad of [[], ['Duration: N/A'], ['Duration: 00:00:05.00'], ['Stream #0:0: Video: h264, 640x360, 30 fps'], ['Duration: 00:00:05.00', 'Stream #0:0: Audio: aac']])
      expect(parseFfmpegProbe(bad)).toBeNull();
  });

  it('skips audio streams before the first video stream and converts hours/minutes', () => {
    expect(parseFfmpegProbe([
      'Duration: 01:02:03.50, start: 0.000000, bitrate: 1000 kb/s',
      'Stream #0:0(und): Audio: aac (LC), 48000 Hz, stereo, fltp, 128 kb/s',
      'Stream #0:1(und): Video: h264 (High), yuv420p, 1280x720, 30 fps, 30 tbr, 90k tbn',
    ])).toEqual({ width: 1280, height: 720, durationSec: 3723.5, fps: 30 });
  });

  it('returns null when the video stream lacks dimensions or fps, or duration is N/A', () => {
    expect(parseFfmpegProbe(['Duration: 00:00:05.00', 'Stream #0:0: Video: h264, 30 fps'])).toBeNull();
    expect(parseFfmpegProbe(['Duration: 00:00:05.00', 'Stream #0:0: Video: h264, 640x360'])).toBeNull();
    expect(parseFfmpegProbe(['Duration: N/A', 'Stream #0:0: Video: h264, 640x360, 30 fps'])).toBeNull();
  });
});
