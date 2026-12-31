import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PRESET,
  PRESETS,
  PRESET_LIST,
  computeOutputPlan,
  computeOutputPlanForLimits,
  formatPresetHint,
  isPresetId,
} from '../../lib/presets';

describe('presets', () => {
  it('defaults to match-source and lists the three presets in order', () => {
    expect(DEFAULT_PRESET).toBe('match-source');
    expect(PRESET_LIST.map(p => [p.id, p.maxShortSide, p.maxFps])).toEqual([
      ['match-source', 1080, null], ['balanced', 720, 15], ['compact', 480, 12],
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
      .toEqual({ width: 480, height: 853, fps: 12, scaleFilter: 'scale=480:853:flags=lanczos', fpsFilter: 'fps=12' }); // Math.round, never upscale
    expect(computeOutputPlan({ width: 640, height: 360, durationSec: 5, fps: 30 }, 'compact'))
      .toEqual({ width: 640, height: 360, fps: 12, fpsFilter: 'fps=12' });
  });

  it('applies a custom fps cap to match-source and leaves lower source fps alone', () => {
    expect(computeOutputPlan({ width: 3840, height: 2160, durationSec: 5, fps: 60 }, 'match-source', 24))
      .toEqual({
        width: 1920,
        height: 1080,
        fps: 24,
        scaleFilter: 'scale=1920:1080:flags=lanczos',
        fpsFilter: 'fps=24',
      });
    expect(computeOutputPlan({ width: 1920, height: 1080, durationSec: 5, fps: 12 }, 'match-source', 24))
      .toEqual({ width: 1920, height: 1080, fps: 12 });
  });

  it('supports uncapped and custom-capped balanced/compact plans', () => {
    expect(computeOutputPlan({ width: 1920, height: 1080, durationSec: 5, fps: 60 }, 'balanced', null))
      .toEqual({ width: 1280, height: 720, fps: 60, scaleFilter: 'scale=1280:720:flags=lanczos' });
    expect(computeOutputPlan({ width: 1920, height: 1080, durationSec: 5, fps: 60 }, 'compact', 8))
      .toEqual({
        width: 853,
        height: 480,
        fps: 8,
        scaleFilter: 'scale=853:480:flags=lanczos',
        fpsFilter: 'fps=8',
      });
  });

  it('rejects invalid custom fps caps', () => {
    const source = { width: 1920, height: 1080, durationSec: 5, fps: 30 };
    for (const cap of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => computeOutputPlan(source, 'balanced', cap)).toThrow();
    }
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

describe('computeOutputPlanForLimits', () => {
  it('computes a plan directly from resolved limits', () => {
    expect(
      computeOutputPlanForLimits(
        { width: 1080, height: 1920, durationSec: 5, fps: 30 },
        { maxShortSide: 720, maxFps: 12 },
      ),
    ).toEqual({
      width: 720,
      height: 1280,
      fps: 12,
      scaleFilter: 'scale=720:1280:flags=lanczos',
      fpsFilter: 'fps=12',
    });
    expect(
      computeOutputPlanForLimits(
        { width: 640, height: 360, durationSec: 5, fps: 30 },
        { maxShortSide: 720, maxFps: null },
      ),
    ).toEqual({ width: 640, height: 360, fps: 30 });
  });

  it('rejects invalid limits', () => {
    const source = { width: 1920, height: 1080, durationSec: 5, fps: 30 };
    for (const maxShortSide of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => computeOutputPlanForLimits(source, { maxShortSide, maxFps: 15 })).toThrow();
    }
    for (const maxFps of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => computeOutputPlanForLimits(source, { maxShortSide: 720, maxFps })).toThrow();
    }
  });
});

describe('formatPresetHint', () => {
  it('formats source and capped hints from the effective cap', () => {
    expect(formatPresetHint('match-source', null)).toBe('source fps · ≤1080p short side');
    expect(formatPresetHint('match-source', 24)).toBe('≤1080p · ≤24 fps');
    expect(formatPresetHint('balanced', 15)).toBe('≤720p · ≤15 fps');
    expect(formatPresetHint('balanced', null)).toBe('source fps · ≤720p short side');
    expect(formatPresetHint('compact', PRESETS.compact.maxFps)).toBe('≤480p · ≤12 fps');
    expect(formatPresetHint('compact', 8)).toBe('≤480p · ≤8 fps');
  });

  it('rejects an unknown preset', () => {
    expect(() => formatPresetHint('turbo' as never, 15)).toThrow();
  });
});
