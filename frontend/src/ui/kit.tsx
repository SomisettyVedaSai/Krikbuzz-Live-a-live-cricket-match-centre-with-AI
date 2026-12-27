/** Clean, unslopped shared UI primitives for Krikbuzz Live (Daylight Pavilion & Evening Floodlight). */
import React, { useCallback, useEffect, useId, useRef } from 'react';
import { X } from 'lucide-react';
import { navigate } from '../lib/router';
import { ballClass, ballText, outcome } from '../lib/format';
import type { BallEvent, MatchSnapshot } from '../types';

export const Link: React.FC<React.AnchorHTMLAttributes<HTMLAnchorElement> & { to: string; keepScroll?: boolean }> = ({ to, keepScroll, onClick, children, ...rest }) => (
  <a href={to} onClick={(e) => { onClick?.(e); if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.button) return; e.preventDefault(); navigate(to, { keepScroll }); }} {...rest}>{children}</a>
);

export const Ball: React.FC<{ ball: BallEvent; selected?: boolean; onClick?: () => void; big?: boolean }> = ({ ball, selected, onClick, big }) => {
  const style: React.CSSProperties = {
    ...(selected ? { outline: '2px solid var(--ink)', outlineOffset: 2 } : {}),
    ...(big ? { minWidth: '2.2rem', height: '2.2rem', fontSize: '0.94rem' } : {}),
  };
  const label = `Ball ${ball.display_over}: ${outcome(ball)}`;
  return onClick
    ? <button type="button" className={ballClass(ball)} style={style} aria-label={label} aria-current={selected || undefined} title={label} onClick={onClick}>{ballText(ball)}</button>
    : <span className={ballClass(ball)} style={style} role="img" aria-label={label}>{ballText(ball)}</span>;
};

export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: Array<{ id: T; label: string }>; onChange: (v: T) => void; label: string }) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map((o) => <button key={o.id} type="button" aria-pressed={value === o.id} onClick={() => onChange(o.id)}>{o.label}</button>)}
    </div>
  );
}

export const Panel: React.FC<{ title?: React.ReactNode; aside?: React.ReactNode; children: React.ReactNode; className?: string; flush?: boolean; id?: string }> = ({ title, aside, children, className = '', flush, id }) => {
  const key = useId();
  return (
    <section id={id} className={`panel ${className}`} aria-labelledby={title ? key : undefined}>
      {(title || aside) && (
        <header className={`flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 pt-3.5 pb-3 ${flush ? 'border-line border-b' : ''}`}>
          <h2 id={key} className="flex items-center gap-2 text-[1.05rem] font-bold">{title}</h2>
          {aside}
        </header>
      )}
      <div className={flush ? 'pb-1' : `px-4 pb-4 ${title ? '' : 'pt-4'}`}>{children}</div>
    </section>
  );
};

export const Empty: React.FC<{ title: string; children?: React.ReactNode; action?: React.ReactNode }> = ({ title, children, action }) => (
  <div className="px-4 py-10 text-center">
    <p className="text-base font-semibold text-ink">{title}</p>
    {children && <p className="text-soft mx-auto mt-1.5 max-w-[46ch] text-sm">{children}</p>}
    {action && <div className="mt-4">{action}</div>}
  </div>
);

let supportsDisplayTransition: boolean | undefined;
function canTransitionDisplay(): boolean {
  if (supportsDisplayTransition !== undefined) return supportsDisplayTransition;
  if (!window.CSS?.supports?.('transition-behavior', 'allow-discrete') || !document.body) return false;
  const probe = document.createElement('div');
  probe.style.cssText = 'transition: display 1s allow-discrete !important; display: block;';
  document.body.appendChild(probe);
  getComputedStyle(probe).display;
  probe.style.display = 'none';
  supportsDisplayTransition = getComputedStyle(probe).display === 'block';
  probe.remove();
  return supportsDisplayTransition;
}
function supportsTopLayerExit(): boolean {
  return Boolean(window.CSS?.supports?.('overlay', 'auto')) && canTransitionDisplay();
}
async function closeTopLayer(element: HTMLDialogElement): Promise<void> {
  if (!element.open) return;
  if (!supportsTopLayerExit()) {
    element.setAttribute('data-closing', '');
    const animations = element.getAnimations?.({ subtree: true }) ?? [];
    if (animations.length > 0) {
      await Promise.race([Promise.allSettled(animations.map((a) => a.finished)), new Promise((r) => setTimeout(r, 320))]);
    }
    if (!element.hasAttribute('data-closing')) return;
    element.removeAttribute('data-closing');
  }
  if (element.open) element.close();
}

export const Dialog: React.FC<{ open: boolean; onClose: () => void; title: string; children: React.ReactNode; wide?: boolean }> = ({ open, onClose, title, children, wide }) => {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  const handleClose = useCallback(() => {
    const d = ref.current;
    if (d && d.open) void closeTopLayer(d);
    else onClose();
  }, [onClose]);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) { d.removeAttribute('data-closing'); d.showModal(); }
    if (!open && d.open) void closeTopLayer(d);
  }, [open]);
  return (
    <dialog
      ref={ref}
      aria-labelledby={id}
      onClose={onClose}
      onCancel={(e) => { e.preventDefault(); handleClose(); }}
      onClick={(e) => { if (e.target === ref.current) handleClose(); }}
      className="kb-dialog bg-panel text-ink m-auto rounded-2xl p-0"
      style={{ width: `min(94vw, ${wide ? '46rem' : '28rem'})` }}
    >
      {open && (
        <div className="max-h-[86vh] overflow-y-auto">
          <header className="bg-panel border-line sticky top-0 z-10 flex items-center justify-between gap-3 border-b px-5 py-3.5">
            <h2 id={id}>{title}</h2>
            <button type="button" className="icon-btn -mr-2" aria-label="Close" onClick={handleClose}><X size={19} /></button>
          </header>
          <div className="p-5">{children}</div>
        </div>
      )}
    </dialog>
  );
};

export const ModeTag: React.FC<{ match: Pick<MatchSnapshot, 'mode' | 'status' | 'info'>; plain?: boolean }> = ({ match, plain }) => {
  const [text, dot, tone] =
    match.mode === 'live'
      ? [match.status === 'completed' ? 'Final' : 'Live', match.status !== 'completed', 'live']
      : match.mode === 'replay'
        ? [`Replay${match.info?.played_on ? ` · ${new Date(match.info.played_on).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}` : ''}`, false, 'replay']
        : ['Simulated', false, 'sim'];
  if (plain) {
    return (
      <span className="inline-flex items-center gap-1.5 text-[0.8rem] font-semibold whitespace-nowrap">
        {dot && <span className="live-dot" />}
        {text}
      </span>
    );
  }
  const style =
    tone === 'live'
      ? { background: 'var(--leather-wash)', color: 'var(--leather)' }
      : tone === 'replay'
        ? { background: 'var(--accent-wash)', color: 'var(--accent)' }
        : { background: 'var(--willow-wash)', color: 'var(--willow)' };
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[0.76rem] font-semibold whitespace-nowrap" style={style}>
      {dot && <span className="live-dot" />}
      {text}
    </span>
  );
};

export const Bar: React.FC<{ value: number; color?: string; label: string }> = ({ value, color = 'var(--accent-fill)', label }) => (
  <div role="img" aria-label={label} className="bg-raised h-2 w-full overflow-hidden rounded-full">
    <div className="h-full rounded-full" style={{ width: `${Math.max(0, Math.min(100, value))}%`, background: color, transition: 'width .45s cubic-bezier(0.22, 1, 0.36, 1)' }} />
  </div>
);

export const Avatar: React.FC<{ name: string; color: string; size?: number; photo?: string | null }> = ({ name, color, size = 40, photo }) => {
  const initials = name.replace(/[^\p{L} ]/gu, ' ').split(/\s+/).filter(Boolean).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
  const [broken, setBroken] = React.useState(false);
  if (photo && !broken) {
    return (
      <img
        src={photo}
        alt=""
        width={size}
        height={size}
        onError={() => setBroken(true)}
        className="border-line-strong shrink-0 rounded-xl border object-cover"
        style={{ width: size, height: size }}
      />
    );
  }
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden="true" className="shrink-0">
      <rect width="48" height="48" rx="10" fill="var(--raised)" stroke="var(--line)" />
      <path d="M15 11l6-3c1.6 2.4 4.4 2.4 6 0l6 3 8 7-5 7-3.4-2.2V41H15.4V22.8L12 25l-5-7z" fill={color} />
      <path d="M21 8c1.6 2.4 4.4 2.4 6 0" fill="none" stroke="rgba(255,255,255,0.65)" strokeWidth="1.6" />
      <text x="24" y="33" textAnchor="middle" fontSize="13" fontWeight="800" fill="#fff">{initials}</text>
    </svg>
  );
};
