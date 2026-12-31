import type { Difficulty } from '../types';

export interface HudPreferences {
  defaultDifficulty: Difficulty;
  defaultQuizCount: number;
  quizTimerEnabled: boolean;
  quizTimerMinutes: number;
  notificationsEnabled: boolean;
  reducedMotion: boolean;
  calmHud: boolean;
}

const PREF_KEY = 'studymate_jarvis_prefs_v1';

export const DEFAULT_PREFERENCES: HudPreferences = {
  defaultDifficulty: 'intermediate',
  defaultQuizCount: 10,
  quizTimerEnabled: false,
  quizTimerMinutes: 10,
  notificationsEnabled: true,
  reducedMotion: false,
  calmHud: false,
};

export function loadHudPreferences(): HudPreferences {
  try {
    const raw = localStorage.getItem(PREF_KEY);
    if (!raw) return DEFAULT_PREFERENCES;
    const parsed = JSON.parse(raw) as Partial<HudPreferences>;
    return { ...DEFAULT_PREFERENCES, ...parsed };
  } catch {
    return DEFAULT_PREFERENCES;
  }
}

export function saveHudPreferences(prefs: HudPreferences): void {
  try {
    localStorage.setItem(PREF_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota errors
  }
  applyHudPreferenceClasses(prefs);
}

export function applyHudPreferenceClasses(prefs: HudPreferences): void {
  const root = document.documentElement;
  root.classList.toggle('hud-reduced-motion', Boolean(prefs.reducedMotion));
  root.classList.toggle('hud-calm', Boolean(prefs.calmHud));
}
