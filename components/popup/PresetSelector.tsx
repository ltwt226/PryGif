import { useId } from 'react';
import { PRESET_LIST } from '../../lib/presets';
import type { PresetDef, PresetId } from '../../lib/types';

export interface PresetSelectorProps {
  preset: PresetId;
  onSelect(preset: PresetId): void;
}

function presetHint(def: PresetDef): string {
  const cap = `≤${def.maxShortSide}p`;
  return def.maxFps === null ? `source fps · ${cap} short side` : `${cap} · ≤${def.maxFps} fps`;
}

export function PresetSelector({ preset, onSelect }: PresetSelectorProps) {
  const baseId = useId();
  const groupName = `${baseId}-preset`;

  return (
    <div className="xgif-presets">
      <p className="xgif-section-label">Quality</p>
      <div className="xgif-preset-options" role="radiogroup" aria-label="Quality">
        {PRESET_LIST.map(def => {
          const selected = preset === def.id;
          const labelId = `${baseId}-${def.id}-label`;
          const hintId = `${baseId}-${def.id}-hint`;
          return (
            <label key={def.id} className={`xgif-option xgif-preset-option${selected ? ' is-selected' : ''}`}>
              <input
                type="radio"
                name={groupName}
                value={def.id}
                checked={selected}
                onChange={() => onSelect(def.id)}
                aria-labelledby={labelId}
                aria-describedby={hintId}
              />
              <span className="xgif-preset-text">
                <span id={labelId} className="xgif-preset-label">
                  {def.label}
                </span>
                <span id={hintId} className="xgif-preset-hint">
                  {presetHint(def)}
                </span>
              </span>
            </label>
          );
        })}
      </div>
    </div>
  );
}
