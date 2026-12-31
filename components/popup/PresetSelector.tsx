import { useId } from 'react';
import { PRESET_LIST, formatPresetHint } from '../../lib/presets';
import type { PresetId } from '../../lib/types';

export interface PresetSelectorProps {
  preset: PresetId;
  fpsCaps: Record<PresetId, number | null>;
  onSelect(preset: PresetId): void;
}

export function PresetSelector({ preset, fpsCaps, onSelect }: PresetSelectorProps) {
  const baseId = useId();
  const groupName = `${baseId}-preset`;

  return (
    <div className="prygif-presets">
      <p className="prygif-section-label">Quality</p>
      <div className="prygif-preset-options" role="radiogroup" aria-label="Quality">
        {PRESET_LIST.map(def => {
          const selected = preset === def.id;
          const labelId = `${baseId}-${def.id}-label`;
          const hintId = `${baseId}-${def.id}-hint`;
          return (
            <label key={def.id} className={`prygif-option prygif-preset-option${selected ? ' is-selected' : ''}`}>
              <input
                type="radio"
                name={groupName}
                value={def.id}
                checked={selected}
                onChange={() => onSelect(def.id)}
                aria-labelledby={labelId}
                aria-describedby={hintId}
              />
              <span className="prygif-preset-text">
                <span id={labelId} className="prygif-preset-label">
                  {def.label}
                </span>
                <span id={hintId} className="prygif-preset-hint">
                  {formatPresetHint(def.id, fpsCaps[def.id])}
                </span>
              </span>
            </label>
          );
        })}
      </div>
    </div>
  );
}
