import { useState, useEffect, useCallback } from 'react';
import {
  THEMES,
  DEFAULT_THEME,
  LEGACY_THEME_MIGRATIONS,
} from '@/themes';
import { applyHolafTheme } from '@/lib/holafTheme';

const STORAGE_KEY = 'peh-theme';

// Toutes les instances de useTheme() partagent le même thème : un changement
// dans le ThemeSwitcher est répercuté sur les charts, le fond ambient, etc.
const listeners = new Set<(name: string) => void>();

function migrateThemeName(name: string): string {
  if (THEMES.some(t => t.name === name)) return name;
  if (LEGACY_THEME_MIGRATIONS[name]) return LEGACY_THEME_MIGRATIONS[name];
  return DEFAULT_THEME;
}

function getStoredTheme(): string {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (!stored) return DEFAULT_THEME;
    const migrated = migrateThemeName(stored);
    if (migrated !== stored) localStorage.setItem(STORAGE_KEY, migrated);
    return migrated;
  } catch {
    return DEFAULT_THEME;
  }
}

export function useTheme() {
  const [currentTheme, setCurrentTheme] = useState<string>(getStoredTheme);

  useEffect(() => {
    const listener = (name: string) => setCurrentTheme(name);
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);

  useEffect(() => {
    const theme = THEMES.find(t => t.name === currentTheme) || THEMES[0];
    applyHolafTheme(theme);
  }, [currentTheme]);

  const setTheme = useCallback((name: string) => {
    try {
      localStorage.setItem(STORAGE_KEY, name);
    } catch {
      // ignore
    }
    listeners.forEach((listener) => listener(name));
  }, []);

  const theme = THEMES.find(t => t.name === currentTheme) || THEMES[0];

  return { theme, themes: THEMES, setTheme };
}
