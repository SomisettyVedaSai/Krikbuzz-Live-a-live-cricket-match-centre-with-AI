/** A short guided walk through the app, for anyone seeing it for the first time. */
import React, { useEffect, useSyncExternalStore } from 'react';
import { X } from 'lucide-react';
import { navigate } from '../lib/router';

const M = '/m/ind-nz-2017';
const STEPS: Array<{ to: string; title: string; text: string }> = [
  { to: M, title: 'This is a real match', text: 'India v New Zealand, 2017. Each ball plays out in 3D from the ball-by-ball record. The badge at the top says how much of the picture is known.' },
  { to: `${M}/story`, title: 'The match in a few taps', text: 'Match story picks out what mattered and lets you watch each moment.' },
  { to: `${M}/scorecard`, title: 'Any moment, not only the last', text: 'Choose any past ball in the 3D view and this scorecard goes back to it.' },
  { to: `${M}/ask`, title: 'Ask it something', text: 'Answers are worked out from the stored balls, with the evidence attached. Try asking about the weather, too — it will refuse instead of guessing.' },
  { to: '/m/demo/predictions', title: 'Play along', text: 'The demo match never stops. Call the runs in the next over and try to beat three bots that show their strategy.' },
  { to: '/super-over', title: 'Now you bat', text: 'Six balls, two wickets, one target. Watch the ball, choose a side, time the swing.' },
];

let at: number | null = null;
const listeners = new Set<() => void>();
const set = (n: number | null) => { at = n; listeners.forEach((f) => f()); };
export const startTour = (): void => { set(0); navigate(STEPS[0].to); };
const go = (n: number) => { if (n >= STEPS.length) set(null); else { set(n); navigate(STEPS[n].to); } };

export const Tour: React.FC = () => {
  const n = useSyncExternalStore((f) => { listeners.add(f); return () => listeners.delete(f); }, () => at);
  useEffect(() => {
    if (n == null) return;
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') set(null); };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, [n]);
  if (n == null) return null;
  const s = STEPS[n];
  return (
    <aside className="fixed inset-x-3 bottom-[4.75rem] z-[45] mx-auto max-w-[23.5rem] rounded-2xl border border-[#2c3b35] bg-[#101916] p-5 text-[#f1f4f2] shadow-2xl lg:right-6 lg:bottom-6 lg:left-auto lg:mx-0" aria-label="Guided tour" aria-live="polite">
      <div className="flex gap-1.5" aria-hidden="true">{STEPS.map((x, i) => <i key={x.to} className="h-1 flex-1 rounded-full transition-colors" style={{ background: i <= n ? '#3ed49d' : 'rgb(255 255 255 / 0.18)' }} />)}</div>
      <h2 className="mt-4 text-lg font-bold !text-white">{s.title}</h2>
      <p className="mt-1.5 text-sm leading-relaxed text-[#b3c1b9]">{s.text}</p>
      <div className="mt-4 flex items-center gap-2">
        <button type="button" className="btn btn-main btn-small" onClick={() => go(n + 1)}>{n + 1 === STEPS.length ? 'Finish the tour' : 'Next'}</button>
        {n > 0 && <button type="button" className="btn btn-small !border-white/20 !bg-white/10 !text-white hover:!bg-white/18" onClick={() => go(n - 1)}>Back</button>}
        <span className="ml-auto text-xs font-medium text-[#8ea096]">{n + 1} of {STEPS.length}</span>
        <button type="button" className="icon-btn !size-8 !text-[#b3c1b9] hover:!bg-white/12 hover:!text-white" aria-label="Leave the tour" onClick={() => set(null)}><X size={17} /></button>
      </div>
    </aside>
  );
};
