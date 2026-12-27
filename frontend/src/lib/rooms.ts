/** The list of matches, shared by every screen that shows it, refreshed while someone is looking. */
import { useEffect, useState } from 'react';
import type { MatchSnapshot } from '../types';
import { api } from './api';

let rooms: MatchSnapshot[] | null = null;
let error = '';
const listeners = new Set<() => void>();
let timer = 0;

async function refresh(): Promise<void> {
  if (document.hidden && rooms) return;
  try { rooms = (await api.listMatches()).matches; error = ''; } catch (e) { error = (e as Error).message; }
  listeners.forEach((f) => f());
}

export function useRooms(): { rooms: MatchSnapshot[] | null; error: string; refresh: () => void } {
  const [, redraw] = useState(0);
  useEffect(() => {
    const f = () => redraw((n) => n + 1);
    listeners.add(f);
    if (listeners.size === 1) { void refresh(); timer = window.setInterval(() => void refresh(), 8000); }
    return () => { listeners.delete(f); if (!listeners.size) clearInterval(timer); };
  }, []);
  return { rooms, error, refresh: () => void refresh() };
}

const KEY = 'krikbuzz_last_match';
export const lastMatch = (): string => { try { return localStorage.getItem(KEY) || 'demo'; } catch { return 'demo'; } };
export const rememberMatch = (id: string): void => { try { localStorage.setItem(KEY, id); } catch { /* private window */ } };
