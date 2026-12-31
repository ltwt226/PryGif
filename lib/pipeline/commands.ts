import { DEFAULT_LOSSY, LOSSY_MAX, LOSSY_MIN } from '../settings';
import type { OutputPlan } from '../types';

export function buildFfmpegPasses(opts: {
  input: string;
  palette: string;
  rawGif: string;
  plan: OutputPlan;
}): { paletteArgs: string[]; gifArgs: string[] } {
  const { input, palette, rawGif, plan } = opts;
  const paletteFilter = [plan.fpsFilter, plan.scaleFilter, 'palettegen=stats_mode=diff'].filter(Boolean).join(',');
  const gifFilter = [plan.fpsFilter, plan.scaleFilter].filter(Boolean).join(',') || 'null';

  return {
    paletteArgs: ['-y', '-i', input, '-vf', paletteFilter, '-frames:v', '1', '-update', '1', palette],
    gifArgs: [
      '-y', '-i', input, '-i', palette,
      '-lavfi', `[0:v]${gifFilter}[x];[x][1:v]paletteuse=dither=sierra2_4a`,
      '-loop', '0', '-an', rawGif,
    ],
  };
}

export function buildGifsicleCommand(
  input: string,
  output: string,
  lossy: number = DEFAULT_LOSSY,
): string[] {
  if (
    typeof lossy !== 'number' ||
    !Number.isInteger(lossy) ||
    lossy < LOSSY_MIN ||
    lossy > LOSSY_MAX
  ) {
    throw new Error(`Lossy level must be an integer from ${LOSSY_MIN} to ${LOSSY_MAX}`);
  }
  return [`-O2 --lossy=${lossy} ${input} -o ${output}`];
}
