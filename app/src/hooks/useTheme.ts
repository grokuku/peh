import { useState, useEffect, useCallback } from 'react';
import { THEMES, DEFAULT_THEME, type ThemeDefinition } from '@/themes';

const STORAGE_KEY = 'peh-theme';

function applyTheme(theme: ThemeDefinition) {
  const root = document.documentElement;
  for (const [key, value] of Object.entries(theme.colors)) {
    root.style.setProperty(key, value);
  }
  root.setAttribute('data-theme', theme.name);
}

function getStoredTheme(): string {
  try {
    return localStorage.getItem(STORAGE_KEY) || DEFAULT_THEME;
  } catch {
    return DEFAULT_THEME;
  }
}

export function useTheme() {
  const [currentTheme, setCurrentTheme] = useState<string>(getStoredTheme);

  useEffect(() => {
    const theme = THEMES.find(t => t.name === currentTheme) || THEMES[0];
    applyTheme(theme);
  }, [currentTheme]);

  const setTheme = useCallback((name: string) => {
    setCurrentTheme(name);
    try {
      localStorage.setItem(STORAGE_KEY, name);
    } catch {
      // ignore
    }
  }, []);

  const theme = THEMES.find(t => t.name === currentTheme) || THEMES[0];

  return { theme, themes: THEMES, setTheme };
}