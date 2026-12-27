/** The match charts. First innings is always series 1 and second always series 3, whichever team is batting. */
import React, { useId, useMemo, useState } from 'react';
import type { Analytics, BallEvent, InningsAnalytics, InningsData, MatchSnapshot } from '../types';
import { outcome, plural, teamOf } from '../lib/format';
import { AsTable, Chart, Legend, YAxis, ticks, type HoverPoint } from './base';

export const INN = ['', 'var(--s1)', 'var(--s3)'];
type Pick = (seq: number) => void;
const names = (a: Analytics) => ({ 1: a.innings['1'].batting_team, 2: a.innings['2'].batting_team });
const both = (a: Analytics) => ([1, 2] as const).filter((n) => a.innings[`${n}`].legal_balls > 0 || a.innings[`${n}`].over_summary.length > 0);
const line = (pts: Array<[number, number]>) => pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join('');

export const Worm: React.FC<{ a: Analytics; balls: BallEvent[]; overs: number; onPick: Pick }> = ({ a, balls, overs, onPick }) => {
  const max = Math.max(10, ...balls.map((b) => b.score_runs));
  const team = names(a);
  const yt = ticks(max);
  return (<>
    <Legend items={both(a).map((n) => ({ label: team[n], color: INN[n], shape: 'line' }))} />
    <Chart label="Runs scored over time for each innings. Dots are wickets." onPick={onPick}
      points={(f) => {
        const out: HoverPoint[] = [];
        for (let k = 1; k <= overs * 6; k++) {
          const rows = both(a).flatMap((n) => { const b = balls.filter((x) => x.innings === n && x.legal_balls_total === k).pop(); return b ? [{ n, b }] : []; });
          if (rows.length) out.push({ x: f.left + (k / (overs * 6)) * f.iw, title: `After ${Math.floor(k / 6)}.${k % 6} overs`, rows: rows.map(({ n, b }) => ({ label: team[n], value: `${b.score_runs}/${b.score_wickets}`, color: INN[n] })), seq: rows[rows.length - 1].b.seq });
        }
        return out;
      }}>
      {(f) => {
        const x = (l: number) => f.left + (l / (overs * 6)) * f.iw, y = (v: number) => f.top + f.ih * (1 - v / yt[yt.length - 1]);
        const every = overs > 25 ? 10 : overs > 8 ? 5 : 1;
        return (<>
          <YAxis f={f} values={yt} y={y} />
          {Array.from({ length: Math.floor(overs / every) + 1 }, (_, i) => i * every).map((o) => <text key={o} x={x(o * 6)} y={f.h - 8} textAnchor="middle" className="axis">{o}</text>)}
          {both(a).map((n) => {
            const row = balls.filter((b) => b.innings === n);
            return <g key={n}><path d={line([[x(0), y(0)], ...row.map((b): [number, number] => [x(b.legal_balls_total), y(b.score_runs)])])} fill="none" stroke={INN[n]} strokeWidth={2} strokeLinejoin="round" />
              {row.filter((b) => b.is_wicket).map((b) => <circle key={b.seq} cx={x(b.legal_balls_total)} cy={y(b.score_runs)} r={4} fill={INN[n]} stroke="var(--panel)" strokeWidth={2} />)}</g>;
          })}
        </>);
      }}
    </Chart>
    <p className="lbl mt-1">Overs along the bottom. Dots mark wickets.</p>
    <AsTable caption="Score after each over" head={['Over', ...both(a).map((n) => team[n])]} rows={Array.from({ length: Math.max(...both(a).map((n) => a.innings[`${n}`].over_summary.length), 0) }, (_, i) => [i + 1, ...both(a).map((n) => { const o = a.innings[`${n}`].over_summary[i]; return o ? `${o.cum_runs}/${o.cum_wickets}` : '-'; })])} />
  </>);
};

export const Manhattan: React.FC<{ inn: InningsAnalytics; n: 1 | 2; overs: number; onPick: Pick }> = ({ inn, n, overs, onPick }) => {
  const max = Math.max(8, ...inn.over_summary.map((o) => o.runs));
  const yt = ticks(max, 4);
  return (<>
    <Chart height={210} label={`Runs in each over, ${inn.batting_team}. Dots above a bar are wickets.`} onPick={onPick}
      points={(f) => inn.over_summary.map((o) => ({ x: f.left + ((o.over - 0.5) / overs) * f.iw, title: `Over ${o.over}, ${o.bowler}`, rows: [{ label: 'Runs', value: String(o.runs) }, { label: 'Wickets', value: String(o.wickets) }, { label: 'Dot balls', value: String(o.dots) }], seq: o.first_seq }))}>
      {(f, active) => {
        const y = (v: number) => f.top + 10 + (f.ih - 10) * (1 - v / yt[yt.length - 1]), step = f.iw / overs, bw = Math.min(26, Math.max(3, step - 2));
        return (<>
          <YAxis f={f} values={yt} y={y} />
          {inn.over_summary.map((o, i) => {
            const cx = f.left + (o.over - 0.5) * step, h = y(0) - y(o.runs), r = Math.min(4, bw / 2, h);
            return <g key={o.over} opacity={active == null || active === i ? 1 : 0.55}>
              {h > 0 && <path d={`M${cx - bw / 2} ${y(0)}v${-(h - r)}q0 ${-r} ${r} ${-r}h${bw - 2 * r}q${r} 0 ${r} ${r}v${h - r}z`} fill={INN[n]} />}
              {Array.from({ length: o.wickets }, (_, k) => <circle key={k} cx={cx} cy={y(o.runs) - 8 - k * 10} r={4} fill="var(--leather)" />)}
              {(overs <= 10 || o.over % 5 === 0 || o.over === 1) && <text x={cx} y={f.h - 8} textAnchor="middle" className="axis">{o.over}</text>}
            </g>;
          })}
        </>);
      }}
    </Chart>
    <AsTable caption="Runs in each over" head={['Over', 'Bowler', 'Runs', 'Wickets', 'Score']} rows={inn.over_summary.map((o) => [o.over, o.bowler, o.runs, o.wickets, `${o.cum_runs}/${o.cum_wickets}`])} />
  </>);
};

export const RunRates: React.FC<{ a: Analytics; overs: number }> = ({ a, overs }) => {
  const team = names(a);
  const series = [
    ...both(a).map((n) => ({ label: team[n], color: INN[n], dash: '', pts: a.innings[`${n}`].run_rate_by_over.map((r) => [r.over, r.run_rate] as [number, number]) })),
    ...(a.chase.length ? [{ label: 'Required', color: 'var(--leather)', dash: '5 4', pts: a.chase.filter((c) => c.required <= 36).map((c) => [c.over, c.required] as [number, number]) }] : []),
  ].filter((s) => s.pts.length);
  if (!series.length) return <p className="text-soft text-sm">Shown after the first full over.</p>;
  const yt = ticks(Math.max(...series.flatMap((s) => s.pts.map((p) => p[1]))));
  return (<>
    <Legend items={series.map((s) => ({ label: s.label, color: s.color, shape: 'line' }))} />
    <Chart height={210} label="Run rate after each over, with the required rate in a chase"
      points={(f) => Array.from({ length: overs }, (_, i) => i + 1).flatMap((o) => { const rows = series.flatMap((s) => { const p = s.pts.find((q) => q[0] === o); return p ? [{ label: s.label, value: p[1].toFixed(2), color: s.color }] : []; }); return rows.length ? [{ x: f.left + (o / overs) * f.iw, title: `After over ${o}`, rows }] : []; })}>
      {(f) => { const x = (o: number) => f.left + (o / overs) * f.iw, y = (v: number) => f.top + f.ih * (1 - v / yt[yt.length - 1]); return (<>
        <YAxis f={f} values={yt} y={y} />
        {Array.from({ length: overs }, (_, i) => i + 1).filter((o) => overs <= 10 || o % 5 === 0).map((o) => <text key={o} x={x(o)} y={f.h - 8} textAnchor="middle" className="axis">{o}</text>)}
        {series.map((s) => <g key={s.label}><path d={line(s.pts.map(([o, v]) => [x(o), y(v)]))} fill="none" stroke={s.color} strokeWidth={2} strokeDasharray={s.dash} strokeLinejoin="round" />{s.pts.length === 1 && <circle cx={x(s.pts[0][0])} cy={y(s.pts[0][1])} r={4} fill={s.color} />}</g>)}
      </>); }}
    </Chart>
  </>);
};

export const WinChance: React.FC<{ m: MatchSnapshot; balls: BallEvent[]; onPick?: Pick; height?: number }> = ({ m, balls, onPick, height = 210 }) => {
  const uid = useId().replace(/:/g, '');
  if (balls.length < 2) return <p className="text-soft text-sm">Shown once a few balls have been bowled.</p>;
  const split = balls.findIndex((b) => b.innings === 2);
  return (<>
    <Chart height={height} left={42} label={`Estimated chance of winning, ${m.team_a.name} above the middle line and ${m.team_b.name} below`} onPick={onPick}
      points={(f) => balls.map((b, i) => ({ x: f.left + (i / (balls.length - 1)) * f.iw, title: `${b.batting_team === m.team_a.name ? m.team_a.short : m.team_b.short} ${b.score_runs}/${b.score_wickets}, ${b.display_over}`, rows: [{ label: m.team_a.short, value: `${b.win_prob_a.toFixed(0)}%` }, { label: m.team_b.short, value: `${(100 - b.win_prob_a).toFixed(0)}%` }, { label: 'Ball', value: outcome(b) }], seq: b.seq }))}>
      {(f) => { const x = (i: number) => f.left + (i / (balls.length - 1)) * f.iw, y = (v: number) => f.top + f.ih * (1 - v / 100), mid = y(50); const p = balls.map((b, i): [number, number] => [x(i), y(b.win_prob_a)]); const area = `${line(p)}L${x(balls.length - 1)} ${mid}L${x(0)} ${mid}Z`; return (<>
        <defs><clipPath id={`${uid}-up`}><rect x={0} y={0} width={f.w} height={mid} /></clipPath><clipPath id={`${uid}-down`}><rect x={0} y={mid} width={f.w} height={f.h - mid} /></clipPath></defs>
        <path d={area} fill={m.team_a.color} opacity={0.45} clipPath={`url(#${uid}-up)`} /><path d={area} fill={m.team_b.color} opacity={0.45} clipPath={`url(#${uid}-down)`} />
        <line x1={f.left} x2={f.w - f.right} y1={mid} y2={mid} stroke="var(--line-strong)" />
        <text x={f.left - 7} y={y(100) + 9} textAnchor="end" className="axis">{m.team_a.short}</text><text x={f.left - 7} y={mid + 4} textAnchor="end" className="axis">50%</text><text x={f.left - 7} y={y(0)} textAnchor="end" className="axis">{m.team_b.short}</text>
        {split > 0 && <><line x1={x(split)} x2={x(split)} y1={f.top} y2={f.h - f.bottom} stroke="var(--line-strong)" strokeDasharray="3 4" /><text x={x(split) + 5} y={f.h - 8} className="axis">2nd innings</text></>}
        <path d={line(p)} fill="none" stroke="var(--ink)" strokeWidth={2} strokeLinejoin="round" />
        {balls.map((b, i) => b.is_wicket && <circle key={b.seq} cx={x(i)} cy={y(b.win_prob_a)} r={4} fill="var(--leather)" stroke="var(--panel)" strokeWidth={2} />)}
      </>); }}
    </Chart>
  </>);
};

export const Momentum: React.FC<{ a: Analytics; m: MatchSnapshot; onPick: Pick }> = ({ a, m, onPick }) => {
  const rows = a.overs;
  if (rows.length < 2) return <p className="text-soft text-sm">Shown after two overs.</p>;
  const cap = Math.max(10, ...rows.map((r) => Math.abs(r.swing)));
  const toA = (r: (typeof rows)[number]) => (r.for_team === m.team_a.name ? Math.abs(r.swing) : -Math.abs(r.swing));
  return (<>
    <Chart height={200} left={42} bottom={24} label={`How far each over moved the win estimate, up for ${m.team_a.name}, down for ${m.team_b.name}`} onPick={onPick}
      points={(f) => rows.map((r, i) => ({ x: f.left + ((i + 0.5) / rows.length) * f.iw, title: `Innings ${r.innings}, over ${r.over}`, rows: [{ label: `Toward ${r.for_team === m.team_a.name ? m.team_a.short : m.team_b.short}`, value: `${Math.abs(r.swing).toFixed(1)} pts` }, { label: r.bowler, value: `${r.runs} runs, ${r.wickets} wkt` }], seq: r.first_seq }))}>
      {(f, active) => { const mid = f.top + f.ih / 2, k = f.ih / 2 / cap, step = f.iw / rows.length, bw = Math.min(22, Math.max(3, step - 2)); return (<>
        <text x={f.left - 7} y={f.top + 9} textAnchor="end" className="axis">{m.team_a.short}</text><text x={f.left - 7} y={f.h - f.bottom} textAnchor="end" className="axis">{m.team_b.short}</text>
        {rows.map((r, i) => { const v = toA(r), h = Math.max(1.5, Math.abs(v) * k); return <g key={i} opacity={active == null || active === i ? 1 : 0.55}><rect x={f.left + (i + 0.5) * step - bw / 2} y={v >= 0 ? mid - h : mid} width={bw} height={h} rx={Math.min(3, bw / 2)} fill={v >= 0 ? m.team_a.color : m.team_b.color} stroke="var(--line-strong)" strokeWidth={0.5} />{r.wickets > 0 && <circle cx={f.left + (i + 0.5) * step} cy={v >= 0 ? mid - h - 8 : mid + h + 8} r={3.5} fill="var(--leather)" />}</g>; })}
        <line x1={f.left} x2={f.w - f.right} y1={mid} y2={mid} stroke="var(--line-strong)" />
        {rows.map((r, i) => (i === 0 || r.innings !== rows[i - 1].innings) && <text key={i} x={f.left + i * step + 2} y={f.h - 7} className="axis">{r.innings === 1 ? '1st innings' : '2nd innings'}</text>)}
      </>); }}
    </Chart>
  </>);
};

const runColour = (b: BallEvent) => (b.is_wicket ? 'var(--leather)' : b.runs_bat === 6 ? 'var(--six)' : b.runs_bat === 4 ? 'var(--four)' : 'var(--soft)');

export const WagonWheel: React.FC<{ balls: BallEvent[]; onPick: Pick; hands: Record<string, 'L' | 'R' | null> }> = ({ balls, onPick, hands }) => {
  const [hover, setHover] = useState<BallEvent | null>(null);
  const known = balls.filter((b) => b.shot_angle != null && (b.runs_bat > 0 || b.is_wicket));
  const zones = useMemo(() => { // eight equal slices, off side of a right-hander on the left
    const z = Array.from({ length: 8 }, () => 0);
    known.forEach((b) => { const a = ((hands[b.batsman] === 'L' ? 360 - b.shot_angle! : b.shot_angle!) + 360) % 360; z[Math.floor(a / 45)] += b.runs_bat; });
    return z;
  }, [known, hands]);
  const total = zones.reduce((a, b) => a + b, 0);
  const R = 150, at = (angle: number, r: number) => { const t = (angle * Math.PI) / 180; return { x: 170 - Math.sin(t) * r, y: 170 - Math.cos(t) * r }; };
  const end = (b: BallEvent) => at(hands[b.batsman] === 'L' ? -b.shot_angle! : b.shot_angle!, Math.min(1, b.shot_distance ?? 0.5) * (R - 4));
  return (
    <div className="flex flex-wrap items-start gap-6">
      <svg viewBox="0 0 340 340" className="w-full max-w-[21rem]" role="group" aria-label={`Wagon wheel of ${plural(known.length, 'scoring shot')}`}>
        <circle cx="170" cy="170" r={R} fill="var(--raised)" stroke="var(--line-strong)" />
        {zones.map((v, i) => { const s = at(i * 45, R), e = at((i + 1) * 45, R), c = at(i * 45 + 22.5, R - 16); return <g key={i}><path d={`M170 170L${s.x} ${s.y}A${R} ${R} 0 0 0 ${e.x} ${e.y}Z`} fill="var(--accent)" opacity={total ? 0.05 + 0.4 * (v / Math.max(...zones)) : 0} /><text x={c.x} y={c.y + 4} textAnchor="middle" fontSize="12" fontWeight="700" fill="var(--ink)">{v || ''}</text></g>; })}
        <circle cx="170" cy="170" r={R * 0.42} fill="none" stroke="var(--line-strong)" strokeDasharray="3 5" /><rect x="166" y="150" width="8" height="40" fill="var(--willow)" opacity="0.8" />
        {known.map((b) => { const e = end(b); return <line key={b.seq} x1="170" y1="170" x2={e.x} y2={e.y} stroke={runColour(b)} strokeWidth={hover?.seq === b.seq ? 4 : b.runs_bat >= 4 || b.is_wicket ? 2.2 : 1.2} strokeOpacity={hover && hover.seq !== b.seq ? 0.35 : 0.95} strokeDasharray={b.is_wicket ? '4 3' : undefined} />; })}
        {known.map((b) => { const e = end(b); return <circle key={b.seq} cx={e.x} cy={e.y} r="8" fill="transparent" tabIndex={0} role="button" aria-label={`${b.display_over}, ${b.batsman}, ${outcome(b)}, ${b.shot_region}`} className="cursor-pointer" onPointerEnter={() => setHover(b)} onPointerLeave={() => setHover(null)} onFocus={() => setHover(b)} onBlur={() => setHover(null)} onClick={() => onPick(b.seq)} onKeyDown={(k) => k.key === 'Enter' && onPick(b.seq)}><title>{`${b.batsman}, ${outcome(b)}`}</title></circle>; })}
      </svg>
      <div className="min-w-44 flex-1 text-sm">
        <Legend items={[{ label: 'Six', color: 'var(--six)' }, { label: 'Four', color: 'var(--four)' }, { label: '1, 2, 3', color: 'var(--soft)' }, { label: 'Wicket', color: 'var(--leather)' }]} />
        <p className="text-soft min-h-16">{hover ? <><b className="text-ink">{hover.batsman}, {outcome(hover).toLowerCase()}</b><br />{hover.shot_type ? `${hover.shot_type[0].toUpperCase()}${hover.shot_type.slice(1)}` : 'Shot'} toward {hover.shot_region}, off {hover.bowler} at {hover.display_over}</> : 'Point at a line to see the shot, or press it to watch it in 3D. Numbers round the edge are runs in that slice.'}</p>
      </div>
    </div>
  );
};

export const PitchMap: React.FC<{ balls: BallEvent[]; onPick: Pick }> = ({ balls, onPick }) => {
  const known = balls.filter((b) => b.pitch_x != null && b.pitch_y != null);
  const [hover, setHover] = useState<BallEvent | null>(null);
  const bands = [['Yorker', 0, 0.14], ['Full', 0.14, 0.36], ['Good length', 0.36, 0.58], ['Short', 0.58, 1]] as const;
  return (
    <div className="flex flex-wrap items-start gap-6">
      <svg viewBox="-22 0 212 330" className="w-full max-w-[14rem]" role="group" aria-label={`Where ${plural(known.length, 'ball')} pitched`}>
        <rect x="60" y="0" width="120" height="330" fill="var(--willow)" opacity="0.18" />
        {bands.map(([n, lo, hi]) => <g key={n}><rect x="60" y={26 + lo * 296} width="120" height={(hi - lo) * 296 - 2} fill="var(--willow)" opacity="0.1" /><text x="52" y={26 + ((lo + hi) / 2) * 296 + 4} textAnchor="end" className="axis">{n}</text></g>)}
        {[108, 120, 132].map((x) => <rect key={x} x={x - 1.5} y="4" width="3" height="16" fill="var(--ink)" />)}
        {known.map((b) => <circle key={b.seq} cx={120 - b.pitch_x! * 52} cy={26 + b.pitch_y! * 296} r={hover?.seq === b.seq ? 7 : 5} fill={b.total_runs === 0 && !b.is_wicket ? 'var(--panel)' : runColour(b)} stroke={b.total_runs === 0 && !b.is_wicket ? 'var(--soft)' : 'var(--panel)'} strokeWidth="1.5" className="cursor-pointer" tabIndex={0} role="button" aria-label={`${b.display_over}, ${b.bowler}, ${outcome(b)}`} onPointerEnter={() => setHover(b)} onPointerLeave={() => setHover(null)} onFocus={() => setHover(b)} onBlur={() => setHover(null)} onClick={() => onPick(b.seq)} />)}
      </svg>
      <div className="min-w-44 flex-1 text-sm">
        <Legend items={[{ label: 'Dot ball', color: 'var(--soft)', shape: 'ring' }, { label: 'Runs', color: 'var(--soft)', shape: 'dot' }, { label: 'Four', color: 'var(--four)', shape: 'dot' }, { label: 'Six', color: 'var(--six)', shape: 'dot' }, { label: 'Wicket', color: 'var(--leather)', shape: 'dot' }]} />
        <p className="text-soft min-h-12">{hover ? <><b className="text-ink">{hover.bowler} to {hover.batsman}</b><br />{outcome(hover)}{hover.ball_speed_kph ? `, ${hover.ball_speed_kph} kph` : ''}</> : 'Stumps at the top. Off side of the batter on the left.'}</p>
      </div>
    </div>
  );
};

export const Partnerships: React.FC<{ inn: { partnerships: InningsData['partnerships'] } }> = ({ inn }) => {
  const max = Math.max(1, ...inn.partnerships.map((p) => p.runs));
  return (
    <ol className="space-y-2.5">
      {inn.partnerships.map((p, i) => {
        const [a, b] = p.contributions, extra = p.runs - a.runs - (b?.runs ?? 0);
        return (
          <li key={i}>
            <div className="flex items-baseline justify-between gap-3 text-sm"><span className="min-w-0 truncate">{a.name} <b className="tnum">{a.runs}</b>{b && <> and {b.name} <b className="tnum">{b.runs}</b></>}</span><span className="tnum text-soft shrink-0"><b className="text-ink">{p.runs}</b> off {p.balls}{p.active ? ', batting' : ''}</span></div>
            <div className="mt-1 flex h-2.5 gap-0.5" style={{ width: `${Math.max(2, (p.runs / max) * 100)}%` }}>{[[a.runs, 'var(--s1)'], [b?.runs ?? 0, 'var(--s2)'], [extra, 'var(--line-strong)']].map(([v, c], k) => (v as number) > 0 && <i key={k} className="block h-full rounded-sm" style={{ flex: v as number, background: c as string }} />)}</div>
          </li>
        );
      })}
    </ol>
  );
};

export { teamOf };
