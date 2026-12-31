import { PRESET_IDS, type OutputPlan, type PresetDef, type PresetId, type SourceProbe } from './types';

export const PRESETS: Record<PresetId, PresetDef> = {
  'match-source': { id: 'match-source', label: 'Match source', maxShortSide: 1080, maxFps: null },
  balanced: { id: 'balanced', label: 'Balanced', maxShortSide: 720, maxFps: 15 },
  compact: { id: 'compact', label: 'Compact', maxShortSide: 480, maxFps: 15 },
};

export const PRESET_LIST: readonly PresetDef[] = PRESET_IDS.map((id) => PRESETS[id]);

export const DEFAULT_PRESET: PresetId = 'match-source';

export function isPresetId(value: unknown): value is PresetId {
  return typeof value === 'string' && (PRESET_IDS as readonly string[]).includes(value);
}

export function computeOutputPlan(source: SourceProbe, preset: PresetId): OutputPlan {
  if (!isPresetId(preset)) throw new Error(`Unknown preset: ${String(preset)}`);

  const { width: sourceWidth, height: sourceHeight, fps: sourceFps } = source;
  if (!Number.isFinite(sourceWidth) || sourceWidth <= 0 || !Number.isFinite(sourceHeight) || sourceHeight <= 0) {
    throw new Error('Source dimensions must be finite positive numbers');
  }
  if (!Number.isFinite(sourceFps) || sourceFps <= 0) {
    throw new Error('Source frame rate must be a finite positive number');
  }

  const def = PRESETS[preset];
  const shortSide = Math.min(sourceWidth, sourceHeight);
  let width = sourceWidth;
  let height = sourceHeight;
  let scaleFilter: string | undefined;

  if (shortSide > def.maxShortSide) {
    const scale = def.maxShortSide / shortSide;
    width = Math.max(2, Math.round(sourceWidth * scale));
    height = Math.max(2, Math.round(sourceHeight * scale));
    scaleFilter = `scale=${width}:${height}:flags=lanczos`;
  }

  const maxFps = def.maxFps;
  const capped = maxFps !== null && sourceFps > maxFps;
  const fps = capped ? maxFps : sourceFps;
  const fpsFilter = capped ? `fps=${maxFps}` : undefined;

  const plan: OutputPlan = { width, height, fps };
  if (scaleFilter !== undefined) plan.scaleFilter = scaleFilter;
  if (fpsFilter !== undefined) plan.fpsFilter = fpsFilter;
  return plan;
}
