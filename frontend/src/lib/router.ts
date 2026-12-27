/** A small history router with progressive-enhancement View Transitions. */
import { useSyncExternalStore } from 'react';

const listeners = new Set<() => void>();
const emit = () => listeners.forEach((f) => f());
window.addEventListener('popstate', emit);

const prefersReduced = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

export function navigate(to: string, options: { replace?: boolean; keepScroll?: boolean } = {}): void {
  if (to === location.pathname + location.search) return;
  const apply = () => {
    history[options.replace ? 'replaceState' : 'pushState'](null, '', to);
    emit();
    if (!options.keepScroll) window.scrollTo(0, 0);
  };
  const doc = document as Document & { startViewTransition?: (cb: () => void) => { finished: Promise<void> } };
  if (doc.startViewTransition && !prefersReduced()) {
    try {
      doc.startViewTransition(apply);
      return;
    } catch { /* fall through to immediate update */ }
  }
  apply();
}

export function usePath(): { path: string; query: URLSearchParams } {
  const href = useSyncExternalStore((f) => { listeners.add(f); return () => listeners.delete(f); }, () => location.pathname + location.search);
  const [path, search] = href.split('?');
  return { path: path.replace(/\/+$/, '') || '/', query: new URLSearchParams(search) };
}
