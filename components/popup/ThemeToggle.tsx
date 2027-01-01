import { useEffect, useId, useState, type ReactNode } from 'react';
import {
  applyThemePreference,
  readThemePreference,
  saveThemePreference,
  type ThemePreference,
} from '../../lib/theme';

interface ThemeOption {
  id: ThemePreference;
  label: string;
  icon: ReactNode;
}

function ThemeIcon({ children }: { children: ReactNode }) {
  return (
    <svg
      className="prygif-theme-icon"
      viewBox="0 0 24 24"
      width="16"
      height="16"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

const THEME_OPTIONS: readonly ThemeOption[] = [
  {
    id: 'browser',
    label: 'Browser',
    icon: (
      <ThemeIcon>
        <rect width="20" height="14" x="2" y="3" rx="2" />
        <line x1="8" x2="16" y1="21" y2="21" />
        <line x1="12" x2="12" y1="17" y2="21" />
      </ThemeIcon>
    ),
  },
  {
    id: 'light',
    label: 'Light',
    icon: (
      <ThemeIcon>
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2v2" />
        <path d="M12 20v2" />
        <path d="m4.93 4.93 1.41 1.41" />
        <path d="m17.66 17.66 1.41 1.41" />
        <path d="M2 12h2" />
        <path d="M20 12h2" />
        <path d="m6.34 17.66-1.41 1.41" />
        <path d="m19.07 4.93-1.41 1.41" />
      </ThemeIcon>
    ),
  },
  {
    id: 'dark',
    label: 'Dark',
    icon: (
      <ThemeIcon>
        <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
      </ThemeIcon>
    ),
  },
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
    <div className="prygif-theme" role="radiogroup" aria-label="Appearance">
      {THEME_OPTIONS.map(option => {
        const selected = preference === option.id;
        return (
          <label
            key={option.id}
            className={`prygif-theme-option${selected ? ' is-selected' : ''}`}
            title={option.label}
            data-label={option.label}
          >
            <input
              type="radio"
              name={groupName}
              value={option.id}
              checked={selected}
              aria-label={option.label}
              onChange={() => handleChange(option.id)}
            />
            {option.icon}
          </label>
        );
      })}
    </div>
  );
}
