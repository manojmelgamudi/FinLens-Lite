import { useCallback, useEffect, useState } from 'react';
import { ThemeMode } from '../types/finance';

const THEME_KEY = 'pf_theme_mode_v1';
const THEME_USER_SELECTED_KEY = 'pf_theme_user_selected_v1';
const THEME_CHANGE_EVENT = 'finlens-theme-change';

function getInitialTheme(): ThemeMode {
  try {
    const userSelected = localStorage.getItem(THEME_USER_SELECTED_KEY) === '1';
    const saved = localStorage.getItem(THEME_KEY) as ThemeMode | null;
    if (userSelected && (saved === 'light' || saved === 'dark' || saved === 'system')) {
      return saved;
    }
    return 'dark';
  } catch {
    return 'dark';
  }
}

function applyThemeToDom(mode: ThemeMode) {
  const root = document.documentElement;
  const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
  const useDark = mode === 'dark' || (mode === 'system' && prefersDark);
  const surfaceBg = useDark ? '#000000' : '#F5F5F7';
  root.classList.toggle('dark', useDark);
  root.style.colorScheme = useDark ? 'dark' : 'light';
  root.style.backgroundColor = surfaceBg;
  if (document.body) {
    document.body.style.backgroundColor = surfaceBg;
  }

  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute('content', surfaceBg);
  }
}

export function useTheme() {
  const [theme, setThemeState] = useState<ThemeMode>(getInitialTheme);

  useEffect(() => {
    applyThemeToDom(theme);

    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onMediaChange = () => {
      if (theme === 'system') applyThemeToDom('system');
    };
    const onThemeSync = (event: Event) => {
      const next = (event as CustomEvent<ThemeMode>).detail;
      if (next === 'light' || next === 'dark' || next === 'system') {
        setThemeState(next);
      }
    };

    mq.addEventListener('change', onMediaChange);
    window.addEventListener(THEME_CHANGE_EVENT, onThemeSync);
    return () => {
      mq.removeEventListener('change', onMediaChange);
      window.removeEventListener(THEME_CHANGE_EVENT, onThemeSync);
    };
  }, [theme]);

  const setTheme = useCallback((nextMode: ThemeMode) => {
    try {
      localStorage.setItem(THEME_KEY, nextMode);
      localStorage.setItem(THEME_USER_SELECTED_KEY, '1');
    } catch {
      // ignore
    }
    setThemeState(nextMode);
    applyThemeToDom(nextMode);
    window.dispatchEvent(new CustomEvent<ThemeMode>(THEME_CHANGE_EVENT, { detail: nextMode }));
  }, []);

  return { theme, setTheme };
}
