import React, {createContext, useCallback, useContext, useEffect, useState} from 'react';
import {
  DEFAULT_SETTINGS,
  loadSettings,
  resetSettingsStorage,
  saveSettings,
} from '../../services/settings/settingsStore';
import type {AppSettings} from '../../types/vision';

interface SettingsContextValue {
  settings: AppSettings;
  updateSettings: (partial: Partial<AppSettings>) => void;
  resetSettings: () => void;
}

const SettingsContext = createContext<SettingsContextValue | null>(null);

export function SettingsProvider({children}: {children: React.ReactNode}) {
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());

  useEffect(() => {
    const root = document.documentElement;
    if (settings.theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }

    if (settings.reducedMotion) {
      root.classList.add('reduced-motion');
    } else {
      root.classList.remove('reduced-motion');
    }

    saveSettings(settings);
  }, [settings]);

  const updateSettings = useCallback((partial: Partial<AppSettings>) => {
    setSettings((prev) => ({...prev, ...partial}));
  }, []);

  const resetSettings = useCallback(() => {
    const fresh = resetSettingsStorage();
    setSettings(fresh);
  }, []);

  return (
    <SettingsContext.Provider value={{settings, updateSettings, resetSettings}}>
      {children}
    </SettingsContext.Provider>
  );
}

export function useSettings(): SettingsContextValue {
  const ctx = useContext(SettingsContext);
  if (!ctx) {
    return {
      settings: DEFAULT_SETTINGS,
      updateSettings: () => undefined,
      resetSettings: () => undefined,
    };
  }
  return ctx;
}
