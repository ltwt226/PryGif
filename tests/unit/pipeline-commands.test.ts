import { describe, expect, it } from 'vitest';
import { buildFfmpegPasses, buildGifsicleCommand } from '../../lib/pipeline/commands';

const names = { input: 'input.mp4', palette: 'palette.png', rawGif: 'out-raw.gif' };

describe('buildFfmpegPasses', () => {
  it('builds two-pass palette and GIF arguments without optional filters', () => {
    const none = buildFfmpegPasses({ ...names, plan: { width: 640, height: 360, fps: 30 } });
    expect(none.paletteArgs).toEqual(['-y', '-i', 'input.mp4', '-vf', 'palettegen=stats_mode=diff', '-frames:v', '1', '-update', '1', 'palette.png']);
    expect(none.gifArgs).toEqual(['-y', '-i', 'input.mp4', '-i', 'palette.png', '-lavfi', '[0:v]null[x];[x][1:v]paletteuse=dither=sierra2_4a', '-loop', '0', '-an', 'out-raw.gif']);
  });

  it('applies fps before scale in both passes when the plan caps them', () => {
    const capped = buildFfmpegPasses({ ...names, plan: { width: 720, height: 1280, fps: 15, scaleFilter: 'scale=720:1280:flags=lanczos', fpsFilter: 'fps=15' } });
    expect(capped.paletteArgs[4]).toBe('fps=15,scale=720:1280:flags=lanczos,palettegen=stats_mode=diff');
    expect(capped.gifArgs[6]).toBe('[0:v]fps=15,scale=720:1280:flags=lanczos[x];[x][1:v]paletteuse=dither=sierra2_4a');
  });

  it('supports scale-only and fps-only plans', () => {
    const scaleOnly = buildFfmpegPasses({ ...names, plan: { width: 720, height: 1280, fps: 12, scaleFilter: 'scale=720:1280:flags=lanczos' } });
    expect(scaleOnly.paletteArgs[4]).toBe('scale=720:1280:flags=lanczos,palettegen=stats_mode=diff');
    expect(scaleOnly.gifArgs[6]).toBe('[0:v]scale=720:1280:flags=lanczos[x];[x][1:v]paletteuse=dither=sierra2_4a');

    const fpsOnly = buildFfmpegPasses({ ...names, plan: { width: 640, height: 360, fps: 15, fpsFilter: 'fps=15' } });
    expect(fpsOnly.paletteArgs[4]).toBe('fps=15,palettegen=stats_mode=diff');
    expect(fpsOnly.gifArgs[6]).toBe('[0:v]fps=15[x];[x][1:v]paletteuse=dither=sierra2_4a');
  });
});

describe('buildGifsicleCommand', () => {
  it('runs a single -O2 --lossy=30 pass', () => {
    expect(buildGifsicleCommand('in.gif', '/out/out.gif')).toEqual(['-O2 --lossy=30 in.gif -o /out/out.gif']);
    expect(buildGifsicleCommand('in.gif', '/out/out.gif')[0]).not.toMatch(/-O3|lossy=(?!30)/);
  });
});
