import { useEffect, useState, useSyncExternalStore } from 'react';

/** The theme the user picked: follow the system, or force one. */
export type ThemePreference = 'system' | 'light' | 'dark';

export const THEME_PREFERENCES: readonly ThemePreference[] = ['system', 'light', 'dark'];

/** localStorage key for the preference. */
const THEME_KEY = 'theme';
/** The old boolean key, from before the System option. */
const LEGACY_DARK_MODE_KEY = 'darkMode';

const DARK_QUERY = '(prefers-color-scheme: dark)';

function isPreference(value: unknown): value is ThemePreference {
  return value === 'system' || value === 'light' || value === 'dark';
}

/**
 * Reads the saved preference, moving the old `darkMode` boolean over once.
 *
 * The old hook saved its starting value (the system setting) on every first
 * visit, so `darkMode` alone can't tell a choice from a default. A value that
 * differs from the system's current setting must have been chosen, so it is
 * kept; one that matches becomes System. The inline script in `index.html`
 * applies the same rule before first paint; keep the two in sync.
 */
function readPreference(): ThemePreference {
  try {
    const stored = window.localStorage.getItem(THEME_KEY);
    if (stored !== null) {
      const parsed: unknown = JSON.parse(stored);
      if (isPreference(parsed)) return parsed;
    }
    const legacy = window.localStorage.getItem(LEGACY_DARK_MODE_KEY);
    if (legacy !== null) {
      const wasDark = JSON.parse(legacy) === true;
      const systemDark = window.matchMedia(DARK_QUERY).matches;
      return wasDark === systemDark ? 'system' : wasDark ? 'dark' : 'light';
    }
  } catch {
    // Unreadable storage: fall through to the default.
  }
  return 'system';
}

function subscribeToSystemTheme(onChange: () => void) {
  const query = window.matchMedia(DARK_QUERY);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
}

const getSystemDark = () => window.matchMedia(DARK_QUERY).matches;

/**
 * The app's theme. Returns the saved preference, whether the page is dark
 * now (the preference resolved against the system setting, which it follows
 * live while on System), and a setter.
 */
export function useTheme(): {
  preference: ThemePreference;
  isDark: boolean;
  setPreference: (preference: ThemePreference) => void;
} {
  const [preference, setPreference] = useState<ThemePreference>(readPreference);
  const systemDark = useSyncExternalStore(subscribeToSystemTheme, getSystemDark, () => false);
  const isDark = preference === 'dark' || (preference === 'system' && systemDark);

  useEffect(() => {
    try {
      window.localStorage.setItem(THEME_KEY, JSON.stringify(preference));
      window.localStorage.removeItem(LEGACY_DARK_MODE_KEY);
    } catch (error) {
      console.warn('Error saving the theme preference:', error);
    }
  }, [preference]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
    // Browser chrome (Android's status bar, Safari's tab bar) follows the page
    // colour of the theme shown here, not only the system setting.
    const paper = getComputedStyle(document.documentElement).getPropertyValue('--paper').trim();
    if (paper) document.querySelector('meta[name="theme-color"]')?.setAttribute('content', paper);
  }, [isDark]);

  return { preference, isDark, setPreference };
}
