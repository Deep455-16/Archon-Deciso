import React, { createContext, useContext, useEffect, useState } from 'react';
import { view } from '@forge/bridge';
import { THEME } from './styles';

export type ThemeMode = 'dark' | 'light';

const STORAGE_KEY = 'archon-deciso-theme';

interface ThemeContextValue {
  readonly theme: ThemeMode;
  readonly setTheme: (next: ThemeMode) => void;
  readonly toggleTheme: () => void;
}

const ThemeContext = createContext<ThemeContextValue>({
  theme: 'dark',
  setTheme: () => {},
  toggleTheme: () => {},
});

function readStoredTheme(): ThemeMode {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved === 'light' || saved === 'dark') {
      return saved;
    }
  } catch {
    // Sandboxed iframe or JSDOM fallback
  }
  return 'dark';
}

export function ThemeProvider({ children }: { readonly children: React.ReactNode }) {
  const [theme, setThemeState] = useState<ThemeMode>(readStoredTheme);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      window.localStorage.setItem(STORAGE_KEY, theme);
    } catch {
      // Ignore storage access errors in restricted frames
    }
  }, [theme]);

  useEffect(() => {
    view.theme?.enable?.().catch(() => {
      // Optional Forge host theming enablement
    });
  }, []);

  const setTheme = (next: ThemeMode) => setThemeState(next);
  const toggleTheme = () => setThemeState((prev) => (prev === 'dark' ? 'light' : 'dark'));

  return (
    <ThemeContext.Provider value={{ theme, setTheme, toggleTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  return useContext(ThemeContext);
}

export function ThemeToggle({ compact = false }: { readonly compact?: boolean }) {
  const { theme, toggleTheme } = useTheme();
  const isDark = theme === 'dark';

  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={`Switch to ${isDark ? 'light' : 'dark'} theme`}
      title={`Switch to ${isDark ? 'light' : 'dark'} theme`}
      style={{
        padding: compact ? '5px 9px' : '7px 11px',
        borderRadius: '7px',
        border: `1px solid ${THEME.borderStrong}`,
        background: THEME.bgSurfaceElevated,
        color: THEME.textPrimary,
        fontSize: '12px',
        fontWeight: 600,
        cursor: 'pointer',
        display: 'inline-flex',
        alignItems: 'center',
        gap: '5px',
        whiteSpace: 'nowrap',
      }}
    >
      <span aria-hidden="true">{isDark ? '☀' : '☾'}</span>
      <span>{compact ? (isDark ? 'Light' : 'Dark') : isDark ? 'Light Theme' : 'Dark Theme'}</span>
    </button>
  );
}
