'use client';

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useUser } from '@/firebase';
import { useTheme } from '@/components/theme-provider';
import {
  Appearance,
  DEFAULT_APPEARANCE,
  applyAppearanceStyles,
  loadAppearance,
  resolveMode,
  saveAppearance,
} from '@/lib/appearance';

interface Ctx {
  appearance: Appearance;
  update: (patch: Partial<Appearance>) => void;
  reset: () => void;
}

const AppearanceContext = createContext<Ctx>({
  appearance: DEFAULT_APPEARANCE,
  update: () => {},
  reset: () => {},
});

export const useAppearance = () => useContext(AppearanceContext);

export function AppearanceProvider({ children }: { children: React.ReactNode }) {
  const { user } = useUser();
  const uid = user?.uid ?? null;
  const { setTheme } = useTheme();
  const setThemeRef = useRef(setTheme);
  setThemeRef.current = setTheme;

  const [appearance, setAppearance] = useState<Appearance>(DEFAULT_APPEARANCE);
  const loadedFor = useRef<string | null | undefined>(undefined);

  // Muat pengaturan milik pengguna yang sedang login
  useEffect(() => {
    if (loadedFor.current === uid) return;
    loadedFor.current = uid;
    const stored = loadAppearance(uid);
    // Jika pengguna belum pernah mengatur, ikuti mode tema perangkat yang sudah ada
    let hasStored = false;
    try { hasStored = !!localStorage.getItem(`simpu-appearance:${uid ?? 'guest'}`); } catch {}
    if (!hasStored) {
      try {
        const legacy = JSON.parse(localStorage.getItem('simpu-theme') || '{}');
        if (legacy.mode === 'dark' || legacy.mode === 'light' || legacy.mode === 'liquid-glass') stored.mode = legacy.mode;
      } catch {}
    }
    setAppearance(stored);
  }, [uid]);

  // Terapkan langsung tanpa reload
  useEffect(() => {
    applyAppearanceStyles(appearance);
    setThemeRef.current(resolveMode(appearance.mode));
  }, [appearance]);

  // Mode "Ikut Sistem": pantau perubahan preferensi OS
  useEffect(() => {
    if (appearance.mode !== 'system' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => setThemeRef.current(resolveMode('system'));
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [appearance.mode]);

  const update = useCallback(
    (patch: Partial<Appearance>) => {
      setAppearance((prev) => {
        const next = { ...prev, ...patch };
        saveAppearance(uid, next);
        return next;
      });
    },
    [uid]
  );

  const reset = useCallback(() => {
    saveAppearance(uid, DEFAULT_APPEARANCE);
    setAppearance(DEFAULT_APPEARANCE);
  }, [uid]);

  const value = useMemo(() => ({ appearance, update, reset }), [appearance, update, reset]);
  return <AppearanceContext.Provider value={value}>{children}</AppearanceContext.Provider>;
}
