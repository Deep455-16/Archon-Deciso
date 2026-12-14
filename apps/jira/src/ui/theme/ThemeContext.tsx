import React, { createContext, useContext, useEffect, useState } from 'react';
import { view } from '@forge/bridge';
import Button from '@atlaskit/button/new';
import { setGlobalTheme } from '@atlaskit/tokens/set-global-theme';
import { useThemeObserver } from '@atlaskit/tokens/use-theme-observer';

export type ThemeMode = 'dark' | 'light';

const STORAGE_KEY = 'archon-deciso-theme';

interface ThemeContextValue {
  readonly theme: ThemeMode;
  readonly setTheme: (next: ThemeMode) => void;
  readonly toggleTheme: () => void;
}

const ThemeContext = createContext<ThemeContextValue>({
  theme: 'light',
  setTheme: () => {},
  toggleTheme: () => {},
});

function readInitialTheme(): ThemeMode {
  try {
    const param = new URLSearchParams(window.location.search).get('theme');
    if (param === 'light' || param === 'dark') {
      return param;
    }
    const attr = document.documentElement.getAttribute('data-color-mode');
    if (attr === 'light' || attr === 'dark') {
      return attr;
    }
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved === 'light' || saved === 'dark') {
      return saved;
    }
  } catch {
    // Sandboxed iframe or JSDOM fallback
  }
  return 'light';
}

export function ThemeProvider({ children }: { readonly children: React.ReactNode }) {
  const [theme, setThemeState] = useState<ThemeMode>(readInitialTheme);
  const [userOverridden, setUserOverridden] = useState(false);
  const observed = useThemeObserver();

  useEffect(() => {
    view.theme?.enable?.().catch(() => {
      // Optional Forge host theming enablement when running outside Jira
    });
  }, []);

  useEffect(() => {
    if (
      !userOverridden &&
      (observed.colorMode === 'light' || observed.colorMode === 'dark') &&
      observed.colorMode !== theme
    ) {
      setThemeState(observed.colorMode);
    }
  }, [observed.colorMode, theme, userOverridden]);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    document.documentElement.setAttribute('data-color-mode', theme);
    void setGlobalTheme({
      colorMode: theme,
      light: 'light',
      dark: 'dark',
      spacing: 'spacing',
      typography: 'typography',
    }).catch(() => {
      // Safe fallback in JSDOM / restricted CSS environments
    });
    if (userOverridden) {
      try {
        window.localStorage.setItem(STORAGE_KEY, theme);
      } catch {
        // Ignore storage errors
      }
    }
  }, [theme, userOverridden]);

  const setTheme = (next: ThemeMode) => {
    setUserOverridden(true);
    setThemeState(next);
  };
  const toggleTheme = () => {
    setUserOverridden(true);
    setThemeState((prev) => (prev === 'dark' ? 'light' : 'dark'));
  };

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
    <Button
      appearance="subtle"
      spacing={compact ? 'compact' : 'default'}
      onClick={toggleTheme}
    >
      {compact ? (isDark ? 'Light mode' : 'Dark mode') : isDark ? 'Switch to light' : 'Switch to dark'}
    </Button>
  );
}
