import './theme.css';
import { createContext, type ReactNode, useContext, useEffect, useMemo, useState } from 'react';

export type ThemePreference = 'light' | 'dark' | 'system' | 'black' | 'hacker';
export type AccentColor = 'green' | 'blue' | 'violet' | 'rose' | 'orange' | 'teal';

interface ThemeContextValue {
  preference: ThemePreference;
  resolved: 'light' | 'dark';
  accent: AccentColor;
  setPreference: (pref: ThemePreference) => void;
  setAccent: (accent: AccentColor) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

// Per device on purpose, so a phone can be black while the desktop is light.
const THEME_KEY = 'life-manager:theme';
const ACCENT_KEY = 'life-manager:accent';

const systemQuery = () => window.matchMedia('(prefers-color-scheme: dark)');

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [preference, setPreferenceState] = useState(() => (localStorage.getItem(THEME_KEY) as ThemePreference | null) ?? 'system');
  const [accent, setAccentState] = useState(() => (localStorage.getItem(ACCENT_KEY) as AccentColor | null) ?? 'green');
  const [systemDark, setSystemDark] = useState(() => systemQuery().matches);

  useEffect(() => {
    const query = systemQuery();
    const listener = () => setSystemDark(query.matches);
    query.addEventListener('change', listener);
    return () => query.removeEventListener('change', listener);
  }, []);

  const resolved = preference === 'light' || (preference === 'system' && !systemDark) ? 'light' : 'dark';

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', resolved === 'dark');
    root.dataset.theme = preference;
    // Hacker green brings its own colour.
    root.dataset.accent = preference === 'hacker' ? 'green' : accent;
  }, [resolved, preference, accent]);

  const value = useMemo(
    () => ({
      preference,
      resolved: resolved as 'light' | 'dark',
      accent,
      setPreference: (pref: ThemePreference) => {
        setPreferenceState(pref);
        localStorage.setItem(THEME_KEY, pref);
      },
      setAccent: (next: AccentColor) => {
        setAccentState(next);
        localStorage.setItem(ACCENT_KEY, next);
      },
    }),
    [preference, resolved, accent]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used within a ThemeProvider');
  return ctx;
}
