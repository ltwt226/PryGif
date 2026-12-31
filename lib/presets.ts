import { PRESET_IDS, type OutputPlan, type PresetDef, type PresetId, type SourceProbe } from './types';

export const PRESETS: Record<PresetId, PresetDef> = {
  'match-source': { id: 'match-source', label: 'Match source', maxShortSide: 1080, maxFps: null },
  balanced: { id: 'balanced', label: 'Balanced', maxShortSide: 720, maxFps: 15 },
  compact: { id: 'compact', label: 'Compact', maxShortSide: 480, maxFps: 12 },
};

export const PRESET_LIST: readonly PresetDef[] = PRESET_IDS.map((id) => PRESETS[id]);

export const DEFAULT_PRESET: PresetId = 'match-source';

export interface OutputLimits {
  maxShortSide: number;
  maxFps: number | null;
}

export function isPresetId(value: unknown): value is PresetId {
  return typeof value === 'string' && (PRESET_IDS as readonly string[]).includes(value);
}

export function computeOutputPlanForLimits(source: SourceProbe, limits: OutputLimits): OutputPlan {
  const { width: sourceWidth, height: sourceHeight, fps: sourceFps } = source;
  if (!Number.isFinite(sourceWidth) || sourceWidth <= 0 || !Number.isFinite(sourceHeight) || sourceHeight <= 0) {
    throw new Error('Source dimensions must be finite positive numbers');
  }
  if (!Number.isFinite(sourceFps) || sourceFps <= 0) {
    throw new Error('Source frame rate must be a finite positive number');
  }

  const { maxShortSide, maxFps } = limits;
  if (!Number.isFinite(maxShortSide) || maxShortSide <= 0) {
    throw new Error('Maximum short side must be a finite positive number');
  }
  if (maxFps !== null && (!Number.isFinite(maxFps) || maxFps <= 0)) {
    throw new Error('Maximum frame rate must be null or a finite positive number');
  }

  const shortSide = Math.min(sourceWidth, sourceHeight);
  let width = sourceWidth;
  let height = sourceHeight;
  let scaleFilter: string | undefined;

  if (shortSide > maxShortSide) {
    const scale = maxShortSide / shortSide;
    width = Math.max(2, Math.round(sourceWidth * scale));
    height = Math.max(2, Math.round(sourceHeight * scale));
    scaleFilter = `scale=${width}:${height}:flags=lanczos`;
  }

  const capped = maxFps !== null && sourceFps > maxFps;
  const fps = capped ? maxFps : sourceFps;
  const fpsFilter = capped ? `fps=${maxFps}` : undefined;

  const plan: OutputPlan = { width, height, fps };
  if (scaleFilter !== undefined) plan.scaleFilter = scaleFilter;
  if (fpsFilter !== undefined) plan.fpsFilter = fpsFilter;
  return plan;
}

export function computeOutputPlan(
  source: SourceProbe,
  preset: PresetId,
  maxFps?: number | null,
): OutputPlan {
  if (!isPresetId(preset)) throw new Error(`Unknown preset: ${String(preset)}`);
  const def = PRESETS[preset];
  const effectiveMaxFps = maxFps === undefined ? def.maxFps : maxFps;
  return computeOutputPlanForLimits(source, {
    maxShortSide: def.maxShortSide,
    maxFps: effectiveMaxFps,
  });
}

export function formatPresetHint(preset: PresetId, maxFps: number | null): string {
  if (!isPresetId(preset)) throw new Error(`Unknown preset: ${String(preset)}`);
  if (maxFps !== null && (!Number.isFinite(maxFps) || maxFps <= 0)) {
    throw new Error('Maximum frame rate must be null or a finite positive number');
  }
  const def = PRESETS[preset];
  if (maxFps === null) return `source fps · ≤${def.maxShortSide}p short side`;
  return `≤${def.maxShortSide}p · ≤${maxFps} fps`;
}
