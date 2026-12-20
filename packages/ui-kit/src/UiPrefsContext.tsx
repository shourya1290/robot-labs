import React, { createContext, useContext, useEffect, useState } from "react";

export interface UiPreferences {
  theme: "dark" | "light";
  colorBlind: boolean;
  reducedMotion: boolean;
  soundEnabled: boolean;
}

const PREF_KEY = "robot_labs_ui_prefs_v1";

interface UiPrefsContextValue {
  prefs: UiPreferences;
  setPrefs: React.Dispatch<React.SetStateAction<UiPreferences>>;
  playBeep: (freq?: number, durationMs?: number) => void;
}

const UiPrefsContext = createContext<UiPrefsContextValue | null>(null);

export const UiPrefsProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [prefs, setPrefs] = useState<UiPreferences>(() => {
    try {
      const raw = window.localStorage.getItem(PREF_KEY);
      if (raw) return { theme: "dark", colorBlind: false, reducedMotion: false, soundEnabled: false, ...JSON.parse(raw) };
    } catch {
      // ignore
    }
    return { theme: "dark", colorBlind: false, reducedMotion: false, soundEnabled: false };
  });

  useEffect(() => {
    try {
      window.localStorage.setItem(PREF_KEY, JSON.stringify(prefs));
    } catch {
      // ignore
    }
    document.documentElement.dataset.theme = prefs.theme;
    document.documentElement.dataset.colorblind = String(prefs.colorBlind);
    document.documentElement.dataset.reducedMotion = String(prefs.reducedMotion);
  }, [prefs]);

  const playBeep = (freq = 660, durationMs = 90) => {
    if (!prefs.soundEnabled) return;
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.05, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + durationMs / 1000);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + durationMs / 1000);
    } catch {
      // ignore audio restrictions
    }
  };

  return <UiPrefsContext.Provider value={{ prefs, setPrefs, playBeep }}>{children}</UiPrefsContext.Provider>;
};

export function useUiPrefs(): UiPrefsContextValue {
  const ctx = useContext(UiPrefsContext);
  if (!ctx) throw new Error("useUiPrefs must be used inside UiPrefsProvider");
  return ctx;
}
