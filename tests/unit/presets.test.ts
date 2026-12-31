import { describe, expect, it } from 'vitest';
import { DEFAULT_PRESET, PRESETS, PRESET_LIST, computeOutputPlan, isPresetId } from '../../lib/presets';

describe('presets', () => {
  it('defaults to match-source and lists the three presets in order', () => {
    expect(DEFAULT_PRESET).toBe('match-source');
    expect(PRESET_LIST.map(p => [p.id, p.maxShortSide, p.maxFps])).toEqual([
      ['match-source', 1080, null], ['balanced', 720, 15], ['compact', 480, 15],
    ]);
    expect(PRESETS['match-source'].label).toBe('Match source');
    expect(PRESETS.balanced.label).toBe('Balanced');
    expect(PRESETS.compact.label).toBe('Compact');
  });

  it('identifies known preset ids', () => {
    expect(isPresetId('match-source')).toBe(true);
    expect(isPresetId('balanced')).toBe(true);
    expect(isPresetId('compact')).toBe(true);
    expect(isPresetId('turbo')).toBe(false);
    expect(isPresetId(null)).toBe(false);
    expect(isPresetId(undefined)).toBe(false);
    expect(isPresetId(1)).toBe(false);
  });
});

describe('computeOutputPlan', () => {
  it('leaves a source within the cap untouched', () => {
    expect(computeOutputPlan({ width: 1920, height: 1080, durationSec: 5, fps: 30 }, 'match-source'))
      .toEqual({ width: 1920, height: 1080, fps: 30 });
  });

  it('scales down to the 1080p ceiling for match-source', () => {
    expect(computeOutputPlan({ width: 3840, height: 2160, durationSec: 5, fps: 30 }, 'match-source'))
      .toEqual({ width: 1920, height: 1080, fps: 30, scaleFilter: 'scale=1920:1080:flags=lanczos' });
  });

  it('caps short side and fps for balanced', () => {
    expect(computeOutputPlan({ width: 3840, height: 2160, durationSec: 5, fps: 30 }, 'balanced'))
      .toEqual({ width: 1280, height: 720, fps: 15, scaleFilter: 'scale=1280:720:flags=lanczos', fpsFilter: 'fps=15' });
  });

  it('omits fpsFilter when source fps is at or below the cap', () => {
    expect(computeOutputPlan({ width: 1080, height: 1920, durationSec: 5, fps: 12 }, 'balanced'))
      .toEqual({ width: 720, height: 1280, fps: 12, scaleFilter: 'scale=720:1280:flags=lanczos' }); // source fps <= 15: no fpsFilter
    expect(computeOutputPlan({ width: 1080, height: 1920, durationSec: 5, fps: 15 }, 'balanced'))
      .toEqual({ width: 720, height: 1280, fps: 15, scaleFilter: 'scale=720:1280:flags=lanczos' });
  });

  it('rounds dimensions for compact without upscaling', () => {
    expect(computeOutputPlan({ width: 1080, height: 1920, durationSec: 5, fps: 30 }, 'compact'))
      .toEqual({ width: 480, height: 853, fps: 15, scaleFilter: 'scale=480:853:flags=lanczos', fpsFilter: 'fps=15' }); // Math.round, never upscale
    expect(computeOutputPlan({ width: 640, height: 360, durationSec: 5, fps: 30 }, 'compact'))
      .toEqual({ width: 640, height: 360, fps: 15, fpsFilter: 'fps=15' });
  });

  it('rejects unusable dimensions and frame rates', () => {
    for (const bad of [{ width: 0, height: 360, durationSec: 5, fps: 30 }, { width: 640, height: 360, durationSec: 5, fps: 0 }, { width: -1, height: 360, durationSec: 5, fps: 30 }])
      expect(() => computeOutputPlan(bad, 'match-source')).toThrow();
    for (const bad of [
      { width: Number.NaN, height: 360, durationSec: 5, fps: 30 },
      { width: 640, height: Number.POSITIVE_INFINITY, durationSec: 5, fps: 30 },
      { width: 640, height: 360, durationSec: 5, fps: Number.NaN },
    ])
      expect(() => computeOutputPlan(bad, 'balanced')).toThrow();
  });
});
