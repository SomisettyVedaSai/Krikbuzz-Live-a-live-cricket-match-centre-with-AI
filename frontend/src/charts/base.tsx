/** Chart scaffolding: measured width, clean ticks, one hover layer that works for mouse, touch and keyboard. */
import React, { useCallback, useEffect, useRef, useState } from 'react';

export function useWidth(): [React.RefObject<HTMLDivElement>, number] {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setW(Math.floor(e.contentRect.width)));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

export function ticks(max: number, count = 4): number[] {
  if (max <= 0) return [0, 1];
  const raw = max / count, mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((k) => k * mag).find((s) => s >= raw) ?? raw;
  const out = [];
  for (let v = 0; v <= max + step * 0.999; v += step) out.push(Number(v.toFixed(6)));
  return out;
}

export interface Frame { w: number; h: number; left: number; right: number; top: number; bottom: number; iw: number; ih: number }
export interface HoverPoint { x: number; y?: number; rows: Array<{ label: string; value: string; color?: string }>; title: string; seq?: number }

interface Props {
  height?: number;
  label: string;
  left?: number;
  right?: number;
  top?: number;
  bottom?: number;
  points: (f: Frame) => HoverPoint[];
  onPick?: (seq: number) => void;
  children: (f: Frame, active: number | null) => React.ReactNode;
}

/** `points` are what can be hovered, in x order. The nearest one wins, so targets are never tiny. */
export const Chart: React.FC<Props> = ({ height = 240, label, left = 34, right = 14, top = 14, bottom = 26, points, onPick, children }) => {
  const [ref, w] = useWidth();
  const [active, setActive] = useState<number | null>(null);
  const f: Frame = { w, h: height, left, right, top, bottom, iw: Math.max(1, w - left - right), ih: height - top - bottom };
  const pts = w ? points(f) : [];
  const nearest = useCallback((clientX: number) => {
    const box = ref.current!.getBoundingClientRect(), x = clientX - box.left;
    let best = -1, d = Infinity;
    pts.forEach((p, i) => { const k = Math.abs(p.x - x); if (k < d) { d = k; best = i; } });
    setActive(best < 0 ? null : best);
    return best;
  }, [pts, ref]);
  const hit = active != null ? pts[active] : null;
  return (
    <div ref={ref} className="relative" style={{ height }}>
      {w > 0 && (
        <svg width={w} height={height} role="group" aria-label={label} tabIndex={pts.length ? 0 : undefined} className={`block touch-pan-y ${onPick ? 'cursor-pointer' : ''}`}
          onPointerMove={(e) => nearest(e.clientX)} onPointerLeave={() => setActive(null)} onBlur={() => setActive(null)}
          onClick={(e) => { const i = nearest(e.clientX); const s = pts[i]?.seq; if (s && onPick) onPick(s); }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); e.stopPropagation(); setActive((a) => Math.max(0, Math.min(pts.length - 1, (a ?? (e.key === 'ArrowRight' ? -1 : pts.length)) + (e.key === 'ArrowRight' ? 1 : -1)))); }
            if (e.key === 'Enter' && hit?.seq && onPick) onPick(hit.seq);
          }}>
          {children(f, active)}
          {hit && <line x1={hit.x} x2={hit.x} y1={top} y2={height - bottom} stroke="var(--faint)" strokeWidth={1} pointerEvents="none" />}
        </svg>
      )}
      {hit && (
        <div className="bg-panel border-line-strong pointer-events-none absolute z-10 min-w-36 rounded-xl border px-3 py-2 text-sm shadow-xl" role="status" style={{ top: 4, left: Math.min(Math.max(0, hit.x + 12), w - 196), ...(hit.x > w - 206 ? { left: Math.max(0, hit.x - 196) } : {}) }}>
          <p className="font-semibold">{hit.title}</p>
          {hit.rows.map((r) => <p key={r.label} className="text-soft tnum flex items-center gap-1.5">{r.color && <i className="inline-block h-0.5 w-3" style={{ background: r.color }} />}{r.label}<b className="text-ink ml-auto pl-3">{r.value}</b></p>)}
        </div>
      )}
    </div>
  );
};

export const YAxis: React.FC<{ f: Frame; values: number[]; y: (v: number) => number; format?: (v: number) => string }> = ({ f, values, y, format = String }) => (
  <g>{values.map((v) => <g key={v}><line x1={f.left} x2={f.w - f.right} y1={y(v)} y2={y(v)} stroke="var(--grid)" /><text x={f.left - 7} y={y(v) + 4} textAnchor="end" className="axis">{format(v)}</text></g>)}</g>
);

export const Legend: React.FC<{ items: Array<{ label: string; color: string; shape?: 'line' | 'box' | 'dot' | 'ring' }> }> = ({ items }) => (
  <ul className="text-soft mb-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">{items.map((i) => <li key={i.label} className="flex items-center gap-1.5"><i className="inline-block" style={{ background: i.shape === 'ring' ? 'none' : i.color, boxShadow: i.shape === 'ring' ? `inset 0 0 0 1.5px ${i.color}` : undefined, width: i.shape === 'line' ? 16 : 10, height: i.shape === 'line' ? 2.5 : 10, borderRadius: i.shape === 'dot' || i.shape === 'ring' ? 9 : 2 }} />{i.label}</li>)}</ul>
);

/** The same numbers as a table, for anyone who would rather read than look. */
export const AsTable: React.FC<{ head: string[]; rows: Array<Array<string | number>>; caption: string }> = ({ head, rows, caption }) => (
  <details className="mt-3 text-sm"><summary className="text-soft w-fit cursor-pointer py-1 underline decoration-dotted underline-offset-4">Show as a table</summary>
    <div className="mt-2 max-h-64 overflow-auto"><table><caption className="sr-only">{caption}</caption><thead className="t-head"><tr>{head.map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead><tbody>{rows.map((r, i) => <tr key={i} className="t-row">{r.map((c, j) => (j ? <td key={j}>{c}</td> : <th key={j} scope="row">{c}</th>))}</tr>)}</tbody></table></div>
  </details>
);
