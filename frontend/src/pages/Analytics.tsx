import React, { useEffect, useMemo, useState } from 'react';
import { Play } from 'lucide-react';
import { api } from '../lib/api';
import { outcome, plural, teamOf } from '../lib/format';
import { navigate } from '../lib/router';
import { useMatch } from '../state/match';
import type { Analytics as Data, BallEvent } from '../types';
import { Manhattan, Momentum, Partnerships, PitchMap, RunRates, WagonWheel, WinChance, Worm } from '../charts/charts';
import { Ball, Bar, Empty, Panel, Segmented } from '../ui/kit';

type Tab = 'flow' | 'batting' | 'bowling' | 'turning';

const WhatIf: React.FC = () => {
  const { live, id } = useMatch();
  const [runs, setRuns] = useState(12);
  const [wk, setWk] = useState(0);
  const [r, setR] = useState<Awaited<ReturnType<typeof api.whatIf>> | null>(null);
  const key = `${live?.score.legal_balls}:${live?.current_innings}`;
  useEffect(() => { let gone = false; const t = setTimeout(() => api.whatIf(id, runs, wk).then((x) => { if (!gone) setR(x); }).catch(() => { if (!gone) setR(null); }), 160); return () => { gone = true; clearTimeout(t); }; }, [id, runs, wk, key]);
  if (!live || live.status !== 'live') return null;
  return (
    <Panel title="What if the next over goes like this?">
      <div className="grid gap-5 sm:grid-cols-2">
        <div className="space-y-4">
          <label className="block"><span className="mb-1.5 flex justify-between text-sm"><span>Runs</span><b className="num text-2xl">{runs}</b></span><input type="range" min={0} max={36} value={runs} style={{ ['--pct' as string]: `${(runs / 36) * 100}%` }} onChange={(e) => setRuns(+e.target.value)} className="kb-range h-8 w-full" /></label>
          <label className="block"><span className="mb-1.5 flex justify-between text-sm"><span>Wickets</span><b className="num text-2xl">{wk}</b></span><input type="range" min={0} max={4} value={wk} style={{ ['--pct' as string]: `${(wk / 4) * 100}%` }} onChange={(e) => setWk(+e.target.value)} className="kb-range h-8 w-full" /></label>
        </div>
        {r && (
          <div className="bg-raised border-line rounded-xl border p-4" aria-live="polite">
            <p className="text-sm">{r.batting_team} would be <b className="tnum">{r.score_then}</b> after {r.overs_then} overs.</p>
            <div className="mt-2 flex flex-wrap items-baseline gap-2.5">
              <span className="num text-4xl">{r.then_pct}%</span>
              <span className="rounded-full px-2.5 py-0.5 text-xs font-bold" style={r.change > 0 ? { background: 'var(--accent-wash)', color: 'var(--accent)' } : r.change < 0 ? { background: 'var(--leather-wash)', color: 'var(--leather)' } : { background: 'var(--panel)', color: 'var(--soft)' }}>
                {r.change === 0 ? 'No change' : `${r.change > 0 ? '↑' : '↓'} ${Math.abs(r.change)} pts`}
              </span>
            </div>
            <p className="lbl mt-2">From {r.now_pct}% now. A model estimate of an imagined over.</p>
          </div>
        )}
      </div>
    </Panel>
  );
};

export const Analytics: React.FC = () => {
  const { id, view: m, balls, cursor, ball, live, bumps, select, goLive } = useMatch();
  const [a, setA] = useState<Data | null>(null);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<Tab>('flow');
  const [n, setN] = useState<'1' | '2' | null>(null);
  const [player, setPlayer] = useState('');
  const [bowler, setBowler] = useState('');
  const [over, setOver] = useState<[number, number]>([1, 50]);
  const [picked, setPicked] = useState<BallEvent | null>(null);
  const [compare, setCompare] = useState<string[]>([]);

  const wickets = live?.score.wickets;
  useEffect(() => { let gone = false; api.analytics(id, cursor ?? undefined).then((x) => { if (!gone) { setA(x); setError(''); } }).catch((e) => { if (!gone) setError(e.message); }); return () => { gone = true; }; }, [id, cursor, bumps.overs, wickets, live?.current_innings]);
  const upto = useMemo(() => (cursor == null ? balls : balls.filter((b) => b.seq <= cursor)), [balls, cursor]);
  const pick = (seq: number) => setPicked(balls.find((b) => b.seq === seq) ?? null);

  if (error && !a) return <div className="mx-auto max-w-[60rem] p-4"><Panel><Empty title="Analytics didn't load">{error}</Empty></Panel></div>;
  if (!a || !m) return <div className="mx-auto max-w-[90rem] space-y-4 p-4"><div className="skeleton h-14 w-72" /><div className="skeleton h-80" /></div>;
  if (!upto.length) return <div className="mx-auto max-w-[60rem] p-4"><Panel><Empty title="Nothing to chart yet">Charts fill in from the first ball.</Empty></Panel></div>;

  const key = n ?? (a.innings['2'].legal_balls ? '2' : '1');
  const inn = a.innings[key], num = Number(key) as 1 | 2;
  const innBalls = upto.filter((b) => b.innings === num);
  const overs = m.overs_per_innings;
  const shown = innBalls.filter((b) => (!player || b.batsman === player) && (!bowler || b.bowler === bowler) && b.over_number >= over[0] && b.over_number <= over[1]);
  const hands = Object.fromEntries(Object.values(m.squads ?? {}).flat().map((p) => [p.name, p.bat_hand]));
  const batters = inn.batting_card.filter((b) => b.balls), pair = (compare.length ? batters.filter((b) => compare.includes(b.name)) : [...batters].sort((x, y) => y.runs - x.runs).slice(0, 5));
  const topRuns = Math.max(1, ...batters.map((b) => b.runs)), topSr = Math.max(100, ...batters.map((b) => b.strike_rate)), topEcon = Math.max(6, ...inn.bowling_card.map((b) => b.economy));
  const rows = a.matchups.filter((r) => r.innings === num && (!player || r.batter === player) && (!bowler || r.bowler === bowler));
  const best = a.overs.length ? a.overs.reduce((x, y) => (Math.abs(y.swing) > Math.abs(x.swing) ? y : x)) : null;
  const activePhases = inn.phases.filter((p) => p.balls > 0);
  const fastestPhase = activePhases.length ? activePhases.reduce((x, y) => ((y.run_rate ?? 0) > (x.run_rate ?? 0) ? y : x)) : null;
  const phaseName = (k: string) => ({ powerplay: 'Powerplay', middle: 'Middle overs', death: 'Death overs' } as Record<string, string>)[k] ?? k;

  const filters = (
    <div className="flex flex-wrap items-end gap-3">
      <label className="min-w-36 flex-1 sm:flex-none"><span className="lbl mb-1 block font-semibold">Batter</span><select className="field" value={player} onChange={(e) => setPlayer(e.target.value)}><option value="">Everyone</option>{batters.map((b) => <option key={b.name}>{b.name}</option>)}</select></label>
      <label className="min-w-36 flex-1 sm:flex-none"><span className="lbl mb-1 block font-semibold">Bowler</span><select className="field" value={bowler} onChange={(e) => setBowler(e.target.value)}><option value="">Everyone</option>{inn.bowling_card.map((b) => <option key={b.name}>{b.name}</option>)}</select></label>
      <label><span className="lbl mb-1 block font-semibold">From over</span><select className="field" value={over[0]} onChange={(e) => setOver([+e.target.value, Math.max(+e.target.value, over[1])])}>{Array.from({ length: overs }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}</select></label>
      <label><span className="lbl mb-1 block font-semibold">To over</span><select className="field" value={Math.min(over[1], overs)} onChange={(e) => setOver([Math.min(over[0], +e.target.value), +e.target.value])}>{Array.from({ length: overs }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}</select></label>
      {(player || bowler || over[0] > 1 || over[1] < overs) && <button type="button" className="btn btn-quiet" onClick={() => { setPlayer(''); setBowler(''); setOver([1, 50]); }}>Clear</button>}
    </div>
  );

  return (
    <div className="mx-auto max-w-[88rem] space-y-5 px-4 py-6 sm:px-6 lg:py-8">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3 pb-2">
        <div>
          <h1>Match analytics</h1>
          <p className="text-soft mt-1">Press any bar, dot or shot to see the ball behind it.</p>
        </div>
        {a.innings['2'].legal_balls > 0 && <Segmented label="Innings" value={key} onChange={(v) => { setN(v); setPlayer(''); setBowler(''); setCompare([]); }} options={[{ id: '1', label: teamOf(m, a.innings['1'].batting_team).short + ', 1st' }, { id: '2', label: teamOf(m, a.innings['2'].batting_team).short + ', 2nd' }]} />}
      </div>
      {cursor != null && ball && <p className="panel flex flex-wrap items-center justify-between gap-3 px-4 py-3" style={{ background: 'var(--willow-wash)', color: 'var(--willow)' }}><span>Everything here is <b>as it stood at ball {ball.display_over}</b> of innings {ball.innings}.</span><button type="button" className="btn btn-main btn-small" onClick={goLive}>Back to live</button></p>}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4" aria-label="Key indicators">
        <div className="panel p-3.5">
          <p className="lbl text-xs">Run rate ({teamOf(m, inn.batting_team).short})</p>
          <p className="num mt-0.5 text-3xl">{inn.run_rate.toFixed(2)}</p>
        </div>
        <div className="panel p-3.5">
          <p className="lbl text-xs">Boundary %</p>
          <p className="num mt-0.5 text-3xl">{inn.boundary_pct}%</p>
        </div>
        <div className="panel p-3.5">
          <p className="lbl text-xs">Dot ball %</p>
          <p className="num mt-0.5 text-3xl">{inn.dot_pct}%</p>
        </div>
        <div className="panel p-3.5">
          <p className="lbl text-xs">Tension index</p>
          <p className="num mt-0.5 text-3xl">{m.pressure.index}<span className="text-faint text-base font-semibold">/100</span></p>
        </div>
      </div>
      <div className="no-bar -mx-3 flex gap-2 overflow-x-auto px-3" role="tablist" aria-label="Analytics sections">
        {([['flow', 'Match flow'], ['turning', 'Turning points'], ['batting', 'Batting'], ['bowling', 'Bowling']] as Array<[Tab, string]>).map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={tab === k} className="chip" onClick={() => setTab(k)}>{l}</button>)}
      </div>

      {picked && (
        <div
          className="panel sticky top-[6.65rem] z-20 flex flex-wrap items-center gap-3 px-4 py-3 shadow-lg"
          style={{ borderColor: 'color-mix(in srgb, var(--accent) 45%, var(--line))', background: 'color-mix(in srgb, var(--accent-wash) 85%, var(--panel))' }}
          role="status"
        >
          <Ball ball={picked} big />
          <p className="min-w-40 flex-1"><b>{picked.display_over}, {outcome(picked).toLowerCase()}</b><span className="text-soft block text-sm">{picked.commentary}</span></p>
          <button type="button" className="btn btn-main btn-small" onClick={() => { select(picked.seq); navigate(`/m/${id}`); }}><Play size={14} fill="currentColor" /> Watch in 3D</button>
          <button type="button" className="btn btn-quiet btn-small" onClick={() => setPicked(null)}>Close</button>
        </div>
      )}

      {tab === 'flow' && (
        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
          <Panel title="Runs over time" className="lg:col-span-2"><Worm a={a} balls={upto} overs={overs} onPick={pick} /></Panel>
          <Panel title={`Runs per over, ${inn.batting_team}`}><Manhattan inn={inn} n={num} overs={overs} onPick={pick} /></Panel>
          <Panel title="Run rate"><RunRates a={a} overs={overs} /></Panel>
          <Panel
            title="Phases"
            aside={fastestPhase ? <span className="bg-accent-wash text-accent rounded-full px-2.5 py-0.5 text-xs font-bold">Fastest: {phaseName(fastestPhase.phase)} ({fastestPhase.run_rate?.toFixed(1)} rpo)</span> : undefined}
            flush
          >
            <div className="table-wrapper" tabIndex={0}>
              <table>
                <caption className="sr-only">Phases of the innings</caption>
                <thead className="t-head"><tr>{['Phase', 'Score', 'RR', 'Boundaries', 'Dots'].map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead>
                <tbody>{inn.phases.map((p) => { const lead = fastestPhase?.phase === p.phase && activePhases.length > 1; return <tr key={p.phase} className="t-row" style={lead ? { background: 'var(--accent-wash)' } : undefined}><th scope="row"><span className="inline-flex items-center gap-2 font-semibold">{phaseName(p.phase)}{lead && <span className="bg-accent-fill rounded px-1.5 py-0.5 text-[0.65rem] font-bold text-white">Peak</span>}</span><span className="lbl block font-normal">Overs {p.from}–{p.to}</span></th><td className="num text-lg">{p.balls ? `${p.runs}/${p.wickets}` : '–'}</td><td>{p.run_rate?.toFixed(2) ?? '–'}</td><td>{p.balls ? p.boundaries : '–'}</td><td>{p.dot_pct != null ? `${p.dot_pct}%` : '–'}</td></tr>; })}</tbody>
              </table>
            </div>
          </Panel>
          <Panel title="Side by side">
            {a.same_stage ? (
              <>
                <p className="lbl">After {a.same_stage.overs} overs of each innings</p>
                <div className="mt-2 grid grid-cols-2 gap-3">
                  {[a.same_stage.first, a.same_stage.second].map((s) => (
                    <div key={s.team} className="kpi-tile"><p className="text-soft text-xs font-semibold">{s.team}</p><p className="num mt-0.5 text-3xl">{s.runs}/{s.wickets}</p></div>
                  ))}
                </div>
                <dl className="mt-4">
                  {([['Fours / sixes', (i) => `${i.fours} / ${i.sixes}`], ['Dot balls', (i) => `${i.dot_pct}%`], ['Boundary %', (i) => `${i.boundary_pct}%`], ['Extras', (i) => i.extras], ['Last 5 overs', (i) => (i.last_five.overs ? `${i.last_five.runs}/${i.last_five.wickets}` : '–')]] as Array<[string, (i: Data['innings']['1']) => React.ReactNode]>).map(([k, f]) => (
                    <div key={k} className="border-line tnum grid grid-cols-[1fr_auto_1fr] gap-3 border-t py-2 text-sm"><dd className="font-bold">{f(a.innings['1'])}</dd><dt className="text-soft">{k}</dt><dd className="text-right font-bold">{f(a.innings['2'])}</dd></div>
                  ))}
                </dl>
              </>
            ) : <p className="text-soft text-sm">The comparison starts when the second innings does.</p>}
          </Panel>
        </div>
      )}

      {tab === 'turning' && (
        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
          <Panel title="Chance of winning" className="lg:col-span-2">
            <WinChance m={m} balls={upto} onPick={pick} height={260} />
            <p className="lbl mt-2">Estimate from a logistic model trained on {a.model.matches.toLocaleString('en-IN')} T20Is. On {a.model.tested_on_matches} unseen later matches, chase Brier error was {a.model.metrics.chase_brier.toFixed(2)} (coin flip = 0.25, lower is better).</p>
          </Panel>
          <Panel title="Momentum by over">
            <Momentum a={a} m={m} onPick={pick} />
            <p className="lbl mt-2">Each bar shows how far that over swung the win estimate. Dots mark wickets.</p>
            {best && <p className="bg-raised mt-3 rounded-lg px-3 py-2 text-sm">Biggest swing: over {best.over} (inn. {best.innings}), <b>{Math.abs(best.swing).toFixed(1)} pts</b> to {best.for_team}.</p>}
          </Panel>
          <Panel title="Balls that mattered most">
            <ol>{a.turning_points.map((t) => { const b = balls.find((x) => x.seq === t.seq); return <li key={t.seq} className="border-line flex items-center gap-3 border-t py-2.5 first:border-0">{b && <Ball ball={b} onClick={() => pick(t.seq)} />}<span className="min-w-0 flex-1 text-sm"><b>{t.what}</b><span className="lbl block">Innings {t.innings}, {t.over}. {t.bowler} to {t.batter}</span></span><span className="num text-right text-lg">{t.swing}<span className="lbl block text-[0.68rem] font-medium">points to {t.for_team === m.team_a.name ? m.team_a.short : m.team_b.short}</span></span></li>; })}</ol>
          </Panel>
          {a.chase.length > 0 && (
            <Panel title="Pressure in the chase">
              <p className="text-soft mb-3 text-sm">Required run rate versus actual scoring rate.</p>
              {a.chase.slice(-8).map((c) => <div key={c.over} className="tnum grid grid-cols-[4.2rem_1fr_5.5rem] items-center gap-3 py-1.5 text-sm"><span>Over {c.over}</span><Bar value={(c.required / Math.max(12, ...a.chase.map((x) => x.required))) * 100} color={c.required > c.scoring + 2 ? 'var(--leather)' : 'var(--accent)'} label={`Required ${c.required}`} /><span className="text-right">{c.required.toFixed(1)} v {c.scoring.toFixed(1)}</span></div>)}
            </Panel>
          )}
          <WhatIf />
        </div>
      )}

      {(tab === 'batting' || tab === 'bowling') && <Panel>{filters}</Panel>}
      {tab === 'batting' && (
        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
          <Panel title="Where the runs went">{inn.has_shot_data ? <WagonWheel balls={shown} onPick={pick} hands={hands} /> : <Empty title="No shot directions for this match">The source records runs, not where they went, so there is no wagon wheel to draw. The simulated matches have one.</Empty>}</Panel>
          <Panel title="Batters compared">
            <p className="text-soft mb-3 text-sm">Select batters to compare, or view the top five.</p>
            <div className="mb-4 flex flex-wrap gap-1.5">{batters.map((b) => <button key={b.name} type="button" className="chip !min-h-8 !px-3" aria-pressed={compare.includes(b.name)} onClick={() => setCompare((c) => (c.includes(b.name) ? c.filter((x) => x !== b.name) : [...c, b.name]))}>{b.name}</button>)}</div>
            {pair.map((b) => <div key={b.name} className="border-line border-t py-3 text-sm first-of-type:border-0"><div className="flex justify-between"><b>{b.name}</b><span className="tnum"><b>{b.runs}</b> ({b.balls})</span></div><div className="mt-2 grid grid-cols-[5.5rem_1fr_3.2rem] items-center gap-x-3 gap-y-1.5"><span className="lbl">Runs</span><Bar value={(b.runs / topRuns) * 100} color="var(--s1)" label={`${b.runs} runs`} /><span className="tnum text-right">{b.runs}</span><span className="lbl">Strike rate</span><Bar value={(b.strike_rate / topSr) * 100} color="var(--s2)" label={`Strike rate ${b.strike_rate}`} /><span className="tnum text-right">{b.strike_rate}</span><span className="lbl">Boundary %</span><Bar value={b.boundary_pct ?? 0} color="var(--s3)" label={`${b.boundary_pct}% in boundaries`} /><span className="tnum text-right">{b.boundary_pct}%</span></div></div>)}
          </Panel>
          <Panel title="Batter against bowler" flush className="lg:col-span-2">
            <div className="table-wrapper max-h-[26rem]">
              <table>
                <caption className="sr-only">Batter against bowler</caption>
                <thead className="t-head"><tr>{['Batter', 'Bowler', 'Runs', 'Balls', 'SR', 'Dots', '4s', '6s', 'Out'].map((h) => <th key={h} scope="col" className={h === 'Bowler' ? '!text-left' : undefined}>{h}</th>)}</tr></thead>
                <tbody>{rows.map((r) => <tr key={r.batter + r.bowler} className="t-row"><th scope="row"><button type="button" className="font-semibold underline-offset-4 hover:underline" onClick={() => pick(r.seqs[r.seqs.length - 1])}>{r.batter}</button></th><td className="!text-left">{r.bowler}</td><td className="num text-lg">{r.runs}</td><td>{r.balls}</td><td>{r.strike_rate}</td><td>{r.dots}</td><td>{r.fours}</td><td>{r.sixes}</td><td>{r.outs || '–'}</td></tr>)}</tbody>
              </table>
            </div>
          </Panel>
          <Panel title="Partnerships"><Partnerships inn={inn} /></Panel>
          <Panel title="How wickets fell">
            {Object.keys(inn.dismissals).length ? Object.entries(inn.dismissals).sort((x, y) => y[1] - x[1]).map(([k, v]) => <div key={k} className="grid grid-cols-[6rem_1fr_2rem] items-center gap-3 py-1.5 text-sm"><span className="first-letter:uppercase">{k === 'runout' ? 'run out' : k}</span><Bar value={(v / Math.max(...Object.values(inn.dismissals))) * 100} color="var(--leather)" label={plural(v, 'wicket')} /><b className="tnum text-right">{v}</b></div>) : <p className="text-soft text-sm">No wicket has fallen.</p>}
            {inn.shots.length > 0 && <><h3 className="mt-5 mb-2">Runs by shot</h3>{inn.shots.slice(0, 8).map((s) => <div key={s.shot} className="grid grid-cols-[8rem_1fr_2.4rem] items-center gap-3 py-1.5 text-sm"><span className="first-letter:uppercase">{s.shot}</span><Bar value={(s.runs / inn.shots[0].runs) * 100} color="var(--s1)" label={plural(s.runs, 'run')} /><b className="tnum text-right">{s.runs}</b></div>)}</>}
          </Panel>
        </div>
      )}
      {tab === 'bowling' && (
        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
          <Panel title="Where they bowled">{shown.some((b) => b.pitch_x != null) ? <PitchMap balls={shown} onPick={pick} /> : <Empty title="No pitching points for this match">The source does not record where each ball landed. The simulated matches do.</Empty>}</Panel>
          <Panel title="Bowlers compared">{inn.bowling_card.map((b) => <div key={b.name} className="border-line border-t py-3 text-sm first-of-type:border-0"><div className="flex justify-between"><b>{b.name}</b><span className="tnum"><b>{b.wickets}/{b.runs}</b> ({b.overs})</span></div><div className="mt-2 grid grid-cols-[5.5rem_1fr_3.4rem] items-center gap-x-3 gap-y-1.5"><span className="lbl">Economy</span><Bar value={(b.economy / topEcon) * 100} color="var(--s3)" label={`Economy ${b.economy}`} /><span className="tnum text-right">{b.economy.toFixed(2)}</span><span className="lbl">Dot balls</span><Bar value={b.dot_pct} color="var(--s2)" label={`${b.dot_pct}% dots`} /><span className="tnum text-right">{b.dot_pct}%</span></div><p className="lbl mt-1.5">{plural(b.fours + b.sixes, 'boundary', 'boundaries')} conceded</p></div>)}</Panel>
          <Panel title="Bowler by over" flush className="lg:col-span-2">
            <div className="table-wrapper" tabIndex={0}>
              <table>
                <caption className="sr-only">Runs given in each over, by bowler</caption>
                <thead className="t-head"><tr><th scope="col">Bowler</th>{inn.over_summary.map((o) => <th key={o.over} scope="col" className="!text-center">{o.over}</th>)}</tr></thead>
                <tbody>{Object.entries(inn.bowler_overs).map(([name, list]) => <tr key={name} className="t-row"><th scope="row" className="font-semibold whitespace-nowrap">{name}</th>{inn.over_summary.map((o) => { const c = list.find((x) => x.over === o.over); return <td key={o.over} className="!p-1 !text-center">{c && <button type="button" className="tnum relative min-h-9 min-w-9 rounded-lg font-bold transition-transform hover:scale-105" style={{ background: `color-mix(in srgb, var(--leather-fill) ${Math.min(68, c.runs * 3.8)}%, var(--raised))` }} title={`Over ${o.over}: ${plural(c.runs, 'run')}, ${plural(c.wickets, 'wicket')}`} onClick={() => pick(o.first_seq)}>{c.runs}{c.wickets > 0 && <span className="block text-[0.68rem] leading-none font-extrabold">{c.wickets}w</span>}</button>}</td>; })}</tr>)}</tbody>
              </table>
            </div>
            <p className="lbl px-4 py-2.5">Runs charged to the bowler (darker = more). Labels show wickets taken.</p>
          </Panel>
        </div>
      )}
      <details className="text-soft px-1 text-sm"><summary className="w-fit cursor-pointer py-2 underline decoration-dotted underline-offset-4">What these terms mean</summary><dl className="panel mt-1 space-y-2 p-4">{Object.entries(a.definitions).map(([k, v]) => <div key={k}><dt className="text-ink inline font-semibold first-letter:uppercase">{k.replace('_', ' ')}: </dt><dd className="inline">{v}</dd></div>)}</dl></details>
    </div>
  );
};
