import { useEffect, useId, useState } from 'react';
import {
  applyThemePreference,
  readThemePreference,
  saveThemePreference,
  type ThemePreference,
} from '../../lib/theme';

interface ThemeOption {
  id: ThemePreference;
  label: string;
  title: string;
}

const THEME_OPTIONS: readonly ThemeOption[] = [
  { id: 'browser', label: 'Browser', title: 'Follow browser theme' },
  { id: 'light', label: 'Light', title: 'Always use light theme' },
  { id: 'dark', label: 'Dark', title: 'Always use dark theme' },
];

export function ThemeToggle() {
  const baseId = useId();
  const groupName = `${baseId}-theme`;
  const [preference, setPreference] = useState<ThemePreference>(() => readThemePreference());

  useEffect(() => {
    applyThemePreference(preference);
  }, [preference]);

  const handleChange = (next: ThemePreference) => {
    setPreference(next);
    saveThemePreference(next);
  };

  return (
    <div className="xgif-theme" role="radiogroup" aria-label="Theme">
      {THEME_OPTIONS.map(option => {
        const selected = preference === option.id;
        return (
          <label
            key={option.id}
            className={`xgif-theme-option${selected ? ' is-selected' : ''}`}
            title={option.title}
          >
            <input
              type="radio"
              name={groupName}
              value={option.id}
              checked={selected}
              onChange={() => handleChange(option.id)}
            />
            <span>{option.label}</span>
          </label>
        );
      })}
    </div>
  );
}
