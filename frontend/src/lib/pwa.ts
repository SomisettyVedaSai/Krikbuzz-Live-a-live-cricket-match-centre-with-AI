/** Captures the browser's install prompt so the PWA can be installed with one tap. */
import { useSyncExternalStore } from 'react';

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

let deferred: InstallPromptEvent | null = null;
let installed = typeof window !== 'undefined' && (window.matchMedia?.('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true);
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((f) => f());

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e as InstallPromptEvent;
    emit();
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    installed = true;
    emit();
  });
}

export async function promptInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
  if (!deferred) return 'unavailable';
  const ev = deferred;
  deferred = null;
  emit();
  await ev.prompt();
  const choice = await ev.userChoice;
  if (choice.outcome === 'accepted') installed = true;
  emit();
  return choice.outcome;
}

export function usePwaInstall(): { canInstall: boolean; installed: boolean; install: () => Promise<'accepted' | 'dismissed' | 'unavailable'> } {
  const ready = useSyncExternalStore((f) => { listeners.add(f); return () => listeners.delete(f); }, () => Boolean(deferred));
  const isInstalled = useSyncExternalStore((f) => { listeners.add(f); return () => listeners.delete(f); }, () => installed);
  return { canInstall: ready && !isInstalled, installed: isInstalled, install: promptInstall };
}
