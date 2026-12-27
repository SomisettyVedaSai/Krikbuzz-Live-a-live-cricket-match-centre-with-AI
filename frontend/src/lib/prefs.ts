/** Settings kept on this device. Storage can be blocked or full, so every access is guarded. */
import { useSyncExternalStore } from 'react';

export interface DevicePrefs {
  theme: 'dark' | 'light';
  view: 'auto' | 'high' | 'medium' | 'low' | '2d';
  sound: boolean;
  radio: boolean;
  motion: 'system' | 'reduced';
  language: 'en' | 'hi';
  alerts: { on: boolean; wicket: boolean; six: boolean; four: boolean; picks: boolean; milestones: boolean };
}
const DEFAULTS: DevicePrefs = {
  theme: 'light', view: 'auto', sound: false, radio: false, motion: 'system', language: 'en',
  alerts: { on: false, wicket: true, six: true, four: false, picks: true, milestones: true },
};
const KEY = 'krikbuzz_prefs_v3';

function read(): DevicePrefs {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return { ...DEFAULTS, ...saved, alerts: { ...DEFAULTS.alerts, ...saved.alerts } };
  } catch { return DEFAULTS; }
}
let current = read();
const listeners = new Set<() => void>();

export const getPrefs = (): DevicePrefs => current;
export function setPrefs(patch: Partial<DevicePrefs>): void {
  current = { ...current, ...patch };
  try { localStorage.setItem(KEY, JSON.stringify(current)); } catch { /* private window */ }
  listeners.forEach((f) => f());
}
export const usePrefs = (): DevicePrefs => useSyncExternalStore((f) => { listeners.add(f); return () => listeners.delete(f); }, getPrefs);
export const reducedMotion = (): boolean => current.motion === 'reduced' || matchMedia('(prefers-reduced-motion: reduce)').matches;
