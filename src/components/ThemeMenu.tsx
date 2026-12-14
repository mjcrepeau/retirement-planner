import { useEffect, useRef, useState } from 'react';
import { THEME_PREFERENCES, type ThemePreference } from '../hooks/useTheme';
import { SegmentedControl } from './SegmentedControl';

interface ThemeMenuProps {
  preference: ThemePreference;
  isDark: boolean;
  onChange: (preference: ThemePreference) => void;
  /** Renders as a labelled segmented control instead of a dropdown (mobile menu). */
  inline?: boolean;
}

const LABELS: Record<ThemePreference, string> = {
  system: 'System',
  light: 'Light',
  dark: 'Dark',
};

const ICON_PATHS: Record<ThemePreference, string> = {
  system: 'M9.75 17L9 20l-1 1h8l-1-1-.75-3M3 13h18M5 17h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z',
  light:
    'M12 3v1m0 16v1m9-9h-1M4 12H3m15.364 6.364l-.707-.707M6.343 6.343l-.707-.707m12.728 0l-.707.707M6.343 17.657l-.707.707M16 12a4 4 0 11-8 0 4 4 0 018 0z',
  dark: 'M20.354 15.354A9 9 0 018.646 3.646 9.003 9.003 0 0012 21a9.003 9.003 0 008.354-5.646z',
};

const ThemeIcon = ({ theme, className = '' }: { theme: ThemePreference; className?: string }) => (
  <svg className={`w-[18px] h-[18px] shrink-0 ${className}`} fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d={ICON_PATHS[theme]} />
  </svg>
);

const OPTIONS = THEME_PREFERENCES.map(id => ({ id, label: LABELS[id] }));

/** Picks System, Light or Dark. The toolbar button shows the theme on screen. */
export function ThemeMenu({ preference, isDark, onChange, inline = false }: ThemeMenuProps) {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) setIsOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  if (inline) {
    return (
      <div className="flex items-center justify-between gap-3">
        <span className="text-ui text-ink-2">Theme</span>
        <SegmentedControl label="Theme" size="sm" options={OPTIONS} value={preference} onChange={onChange} />
      </div>
    );
  }

  const title = `Theme: ${LABELS[preference]}${preference === 'system' ? ` (${isDark ? 'dark' : 'light'})` : ''}`;

  return (
    <div className="relative" ref={containerRef}>
      <button
        onClick={() => setIsOpen(open => !open)}
        className="icon-btn"
        title={title}
        aria-label={title}
        aria-haspopup="menu"
        aria-expanded={isOpen}
      >
        <ThemeIcon theme={isDark ? 'dark' : 'light'} />
      </button>

      <div
        role="menu"
        aria-label="Theme"
        data-open={isOpen || undefined}
        className="popover glass glass-strong absolute right-0 mt-2 w-44 rounded-2xl p-1.5 z-50"
      >
        {THEME_PREFERENCES.map(theme => {
          const selected = theme === preference;
          return (
            <button
              key={theme}
              role="menuitemradio"
              aria-checked={selected}
              onClick={() => {
                onChange(theme);
                setIsOpen(false);
              }}
              className="w-full px-2.5 py-2 rounded-xl text-left text-sm text-ink hover:bg-hover flex items-center gap-3"
            >
              <ThemeIcon theme={theme} className="text-ink-2" />
              <span className="flex-1">{LABELS[theme]}</span>
              {selected && (
                <svg className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                </svg>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
