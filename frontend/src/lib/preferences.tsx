"use client";

import { createContext, useCallback, useContext, useEffect, useState } from 'react';

export type ThemePreference = 'light' | 'dark' | 'system';
export type Quality3D = 'low' | 'balanced' | 'ultra';

interface PreferencesContextValue {
  theme: ThemePreference;
  resolvedTheme: 'light' | 'dark';
  setTheme: (theme: ThemePreference) => void;
  cycleTheme: () => void;
  quality3d: Quality3D;
  setQuality3d: (q: Quality3D) => void;
  enable3d: boolean;
  setEnable3d: (v: boolean) => void;
  pauseAnimations: boolean;
  setPauseAnimations: (v: boolean) => void;
  sidebarCollapsed: boolean;
  setSidebarCollapsed: (v: boolean) => void;
}

const PreferencesContext = createContext<PreferencesContextValue>({
  theme: 'light',
  resolvedTheme: 'light',
  setTheme: () => {},
  cycleTheme: () => {},
  quality3d: 'balanced',
  setQuality3d: () => {},
  enable3d: true,
  setEnable3d: () => {},
  pauseAnimations: false,
  setPauseAnimations: () => {},
  sidebarCollapsed: false,
  setSidebarCollapsed: () => {},
});

export function usePreferences(): PreferencesContextValue {
  return useContext(PreferencesContext);
}

const THEME_KEY = 'docuflow_theme';
const QUALITY_KEY = 'docuflow_3d_quality';
const ENABLE_3D_KEY = 'docuflow_3d_enabled';
const PAUSE_ANIM_KEY = 'docuflow_pause_animations';
const SIDEBAR_KEY = 'docuflow_sidebar_collapsed';

export function PreferencesProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<ThemePreference>('light');
  const [resolvedTheme, setResolvedTheme] = useState<'light' | 'dark'>('light');
  const [quality3d, setQualityState] = useState<Quality3D>('balanced');
  const [enable3d, setEnable3dState] = useState(true);
  const [pauseAnimations, setPauseState] = useState(false);
  const [sidebarCollapsed, setSidebarState] = useState(false);

  const applyTheme = useCallback((pref: ThemePreference) => {
    const prefersDark =
      typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches;
    const nextResolved: 'light' | 'dark' =
      pref === 'dark' ? 'dark' : pref === 'system' && prefersDark ? 'dark' : 'light';
    setResolvedTheme(nextResolved);
    if (typeof document !== 'undefined') {
      document.documentElement.setAttribute('data-theme', nextResolved);
      document.documentElement.style.colorScheme = nextResolved;
    }
  }, []);

  useEffect(() => {
    const savedTheme = localStorage.getItem(THEME_KEY) as ThemePreference | null;
    const initialTheme: ThemePreference =
      savedTheme === 'light' || savedTheme === 'dark' || savedTheme === 'system' ? savedTheme : 'light';
    setThemeState(initialTheme);
    applyTheme(initialTheme);

    const savedQuality = localStorage.getItem(QUALITY_KEY) as Quality3D | null;
    if (savedQuality === 'low' || savedQuality === 'balanced' || savedQuality === 'ultra') {
      setQualityState(savedQuality);
    }

    const saved3d = localStorage.getItem(ENABLE_3D_KEY);
    if (saved3d === '0' || saved3d === '1') setEnable3dState(saved3d === '1');

    const savedPause = localStorage.getItem(PAUSE_ANIM_KEY);
    const osReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const initialPause = savedPause ? savedPause === '1' : osReduced;
    setPauseState(initialPause);
    document.documentElement.setAttribute('data-motion', initialPause ? 'reduced' : 'normal');

    if (localStorage.getItem(SIDEBAR_KEY) === '1') setSidebarState(true);

    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const onSystemChange = () => {
      const current = (localStorage.getItem(THEME_KEY) as ThemePreference | null) || 'light';
      if (current === 'system') applyTheme('system');
    };
    media.addEventListener('change', onSystemChange);
    return () => media.removeEventListener('change', onSystemChange);
  }, [applyTheme]);

  const setTheme = useCallback(
    (next: ThemePreference) => {
      setThemeState(next);
      localStorage.setItem(THEME_KEY, next);
      applyTheme(next);
    },
    [applyTheme]
  );

  const cycleTheme = useCallback(() => {
    const order: ThemePreference[] = ['light', 'dark', 'system'];
    const idx = order.indexOf(theme);
    setTheme(order[(idx + 1) % order.length]);
  }, [theme, setTheme]);

  const setQuality3d = useCallback((q: Quality3D) => {
    setQualityState(q);
    localStorage.setItem(QUALITY_KEY, q);
  }, []);

  const setEnable3d = useCallback((v: boolean) => {
    setEnable3dState(v);
    localStorage.setItem(ENABLE_3D_KEY, v ? '1' : '0');
  }, []);

  const setPauseAnimations = useCallback((v: boolean) => {
    setPauseState(v);
    localStorage.setItem(PAUSE_ANIM_KEY, v ? '1' : '0');
    if (typeof document !== 'undefined') {
      document.documentElement.setAttribute('data-motion', v ? 'reduced' : 'normal');
    }
  }, []);

  const setSidebarCollapsed = useCallback((v: boolean) => {
    setSidebarState(v);
    localStorage.setItem(SIDEBAR_KEY, v ? '1' : '0');
  }, []);

  return (
    <PreferencesContext.Provider
      value={{
        theme,
        resolvedTheme,
        setTheme,
        cycleTheme,
        quality3d,
        setQuality3d,
        enable3d,
        setEnable3d,
        pauseAnimations,
        setPauseAnimations,
        sidebarCollapsed,
        setSidebarCollapsed,
      }}
    >
      {children}
    </PreferencesContext.Provider>
  );
}
