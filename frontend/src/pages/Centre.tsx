/** The match centre: 3D ground, over timeline, live commentary, win probability, and honesty panel. */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Film, HelpCircle, Wand2 } from 'lucide-react';
import { api } from '../lib/api';
import { hindiLine, isKey, outcome, plural } from '../lib/format';
import { usePrefs } from '../lib/prefs';
import { MatchStage, SOURCE_LABEL } from '../stage/MatchStage';
import { keyBalls, useMatch } from '../state/match';
import { planBall } from '../three/recon';
import type { BallEvent, Explanation, RewriteResult } from '../types';
import { WinChance } from '../charts/charts';
import { Ball, Bar, Empty, Segmented } from '../ui/kit';

/** The ball still being played out in the 3D view. Nothing around the view gives its result away early. */
const useBallInPlay = (): number | null => {
  const { balls, cursor } = useMatch();
  const [seen, setSeen] = useState(0);
  useEffect(() => { const f = (e: Event) => setSeen((e as CustomEvent<BallEvent>).detail.seq); window.addEventListener('kb:result', f); return () => window.removeEventListener('kb:result', f); }, []);
  const newest = balls[balls.length - 1];
  return cursor == null && seen && newest && newest.seq > seen ? newest.seq : null;
};

/** Every ball of the innings, grouped by over. Press one to jump straight into 3D replay. */
export const Timeline: React.FC = () => {
  const { balls, ball, cursor, select, live } = useMatch();
  const inPlay = useBallInPlay();
  const row = useRef<HTMLDivElement>(null);
  const [innings, setInnings] = useState<number | null>(null);
  const n = innings ?? ball?.innings ?? live?.current_innings ?? 1;
  useEffect(() => { setInnings(null); }, [ball?.innings]);
  const overs = useMemo(() => {
    const out: Array<{ over: number; bowler: string; balls: BallEvent[] }> = [];
    balls.filter((b) => b.innings === n).forEach((b) => {
      const last = out[out.length - 1];
      if (last?.over === b.over_number) last.balls.push(b);
      else out.push({ over: b.over_number, bowler: b.bowler, balls: [b] });
    });
    return out;
  }, [balls, n]);
  useEffect(() => {
    const el = row.current, on = el?.querySelector<HTMLElement>('[aria-current]');
    if (el && on) el.scrollTo({ left: on.offsetLeft - el.clientWidth + 96, behavior: 'smooth' });
  }, [ball?.seq, n]);
  if (!balls.length) return null;
  return (
    <div className="bg-panel border-line shrink-0 border-t">
      <div className="flex items-center gap-3 px-3 sm:px-4">
        {balls.some((b) => b.innings === 2) && (
          <div className="bg-panel border-line relative z-10 shrink-0 border-r pr-3 py-2">
            <Segmented label="Innings" value={String(n)} onChange={(v) => setInnings(Number(v))} options={[{ id: '1', label: '1st' }, { id: '2', label: '2nd' }]} />
          </div>
        )}
        <div ref={row} className="no-bar relative flex min-w-0 flex-1 items-end gap-5 overflow-x-auto py-2.5 pr-3 pl-1" role="group" aria-label="Balls of this innings">
          {overs.map((o) => {
            const isCurrent = ball?.innings === n && ball?.over_number === o.over;
            const total = o.balls.reduce((a, b) => a + (b.seq === inPlay ? 0 : b.total_runs), 0);
            return (
              <div key={o.over} className="shrink-0">
                <p className={`mb-1 flex justify-between gap-3 border-t-2 pt-1 text-sm whitespace-nowrap ${isCurrent ? 'text-accent border-accent font-bold' : 'text-faint border-line'}`}><span>Over {o.over}</span><span className="tnum">{plural(total, 'run')}</span></p>
                <div className="flex gap-1">
                  {o.balls.map((b) => (b.seq === inPlay
                    ? <span key={b.seq} className="ball ball-dot" role="img" aria-label="Ball in play"><span className="live-dot" /></span>
                    : <Ball key={b.seq} ball={b} selected={b.seq === ball?.seq} onClick={() => select(b.seq)} />))}
                </div>
              </div>
            );
          })}
          {!overs.length && <p className="text-soft py-3 text-sm">This innings has not started.</p>}
        </div>
      </div>
      {cursor != null && <p className="sr-only" role="status">Showing the match as it stood at ball {ball?.display_over}</p>}
    </div>
  );
};

const Feed: React.FC = () => {
  const { balls, ball, select, live, view } = useMatch();
  const prefs = usePrefs();
  const [filter, setFilter] = useState<'all' | 'key' | 'wickets'>('all');
  const [limit, setLimit] = useState(30);
  const inPlay = useBallInPlay();
  const rows = useMemo(() => balls.filter((b) => b.seq !== inPlay).filter((b) => (filter === 'all' ? true : filter === 'wickets' ? b.is_wicket : isKey(b))).slice().reverse(), [balls, filter, inPlay]);
  const newestSeq = rows[0]?.seq ?? 0;
  return (
    <div>
      {view && view.score.legal_balls > 0 && (
        <div className="bg-raised border-line mx-4 mb-3 grid grid-cols-3 gap-2 rounded-xl border px-3 py-2 text-center text-xs">
          <div><span className="text-faint block">Run rate</span><b className="num text-base">{view.score.run_rate.toFixed(2)}</b></div>
          <div><span className="text-faint block">{view.required_run_rate != null && view.status === 'live' ? 'Req. rate' : 'Overs'}</span><b className="num text-base">{view.required_run_rate != null && view.status === 'live' ? view.required_run_rate.toFixed(2) : view.score.overs}</b></div>
          <div><span className="text-faint block">{view.target_runs != null ? 'Target' : 'Tension'}</span><b className="num text-base">{view.target_runs != null ? view.target_runs : `${view.pressure.index}/100`}</b></div>
        </div>
      )}
      <div className="px-4 pb-3"><Segmented label="Show" value={filter} onChange={setFilter} options={[{ id: 'all', label: 'Every ball' }, { id: 'key', label: 'Big moments' }, { id: 'wickets', label: 'Wickets' }]} /></div>
      {!rows.length ? (
        <Empty title={filter === 'all' ? 'Play is about to start' : filter === 'wickets' ? 'No wicket yet' : 'Nothing big yet'}>
          {filter === 'all' ? 'The first ball will appear here the moment it is bowled.' : 'Switch to every ball to see the rest.'}
        </Empty>
      ) : (
        <ol>
          {rows.slice(0, limit).map((b, i) => {
            const newOver = filter === 'all' && (i === 0 || rows[i - 1].over_number !== b.over_number || rows[i - 1].innings !== b.innings);
            const overBalls = newOver ? balls.filter((x) => x.seq !== inPlay && x.innings === b.innings && x.over_number === b.over_number) : [];
            const big = b.is_wicket || b.runs_bat >= 4;
            const last = overBalls[overBalls.length - 1];
            return (
              <React.Fragment key={b.seq}>
                {newOver && overBalls.some((x) => x.is_legal && x.ball_in_over === 6) && (
                  <li className="bg-raised border-line flex items-baseline justify-between gap-4 border-y px-4 py-2 text-[0.9rem]">
                    <span><b>Over {b.over_number}</b> <span className="text-soft">{plural(overBalls.reduce((a, x) => a + x.total_runs, 0), 'run')}{overBalls.some((x) => x.is_wicket) ? `, ${plural(overBalls.filter((x) => x.is_wicket).length, 'wicket')}` : ''}</span></span>
                    <span className="num text-base font-bold">{last.score_runs}/{last.score_wickets}</span>
                  </li>
                )}
                <li className={`${b.seq === ball?.seq ? 'bg-accent-wash' : ''} ${b.seq === newestSeq ? 'ball-pop' : ''}`}>
                  <button type="button" onClick={() => select(b.seq)} className="hover:bg-raised grid w-full grid-cols-[2.4rem_2.35rem_1fr] items-start gap-x-2.5 px-4 py-2.5 text-left transition-colors">
                    <span className="num text-soft pt-1.5 text-lg leading-6">{b.display_over}</span>
                    <Ball ball={b} big={big} />
                    <span className="min-w-0 pt-0.5">
                      {big && <b className="block text-[1.04rem] leading-tight">{b.is_wicket ? `${b.dismissed_player} is out` : b.runs_bat === 6 ? `Six by ${b.batsman}` : `Four by ${b.batsman}`}</b>}
                      <span className={big ? 'text-soft block text-sm leading-snug' : 'block text-sm leading-snug'} lang={prefs.language}>{prefs.language === 'hi' ? hindiLine(b) : b.commentary}</span>
                      {(b.is_free_hit || (b.commentary_provider !== 'instant' && b.commentary_provider !== 'supplied' && prefs.language === 'en')) && <span className="lbl mt-0.5 block text-xs">{[b.is_free_hit && 'Free hit', b.commentary_provider !== 'instant' && b.commentary_provider !== 'supplied' && prefs.language === 'en' && `AI commentary · ${b.commentary_provider}`].filter(Boolean).join('. ')}</span>}
                    </span>
                  </button>
                </li>
              </React.Fragment>
            );
          })}
        </ol>
      )}
      {rows.length > limit && <div className="border-line border-t p-3 text-center"><button type="button" className="btn btn-small" onClick={() => setLimit((l) => l + 60)}>Show earlier balls</button></div>}
      {live?.attribution && <p className="lbl border-line border-t px-4 py-3 text-xs">{live.attribution}</p>}
    </div>
  );
};

/** The honesty panel: what the source recorded about this ball, and what the scene had to guess. */
const BallFacts: React.FC = () => {
  const { ball, live, view, id } = useMatch();
  const inPlay = useBallInPlay();
  const [why, setWhy] = useState<Explanation | null>(null);
  const [open, setOpen] = useState(false);
  const ppTo = live?.innings?.['1']?.powerplay?.to ?? Math.max(1, Math.round((live?.overs_per_innings ?? 20) * 0.3));
  const squads = live?.squads ?? view?.squads;
  const plan = useMemo(() => (ball && live ? planBall(ball, { squad: squads?.[ball.batting_team], bowlers: squads?.[ball.bowling_team], powerplay: ball.over_number <= ppTo }) : null), [ball?.seq, ball?.detail_level, squads, ppTo]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setWhy(null); if (!open || !ball) return; let gone = false; api.explain(id, ball.seq).then((e) => { if (!gone) setWhy(e); }).catch(() => {}); return () => { gone = true; }; }, [ball?.seq, open, id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!ball || !plan) return null;
  const src = SOURCE_LABEL[plan.provenance];
  const facts = ([['Shot', ball.shot_type], ['Direction', ball.shot_region], ['Speed', ball.ball_speed_kph && `${ball.ball_speed_kph} kph`], ['Fielder', ball.fielder]] as Array<[string, string | null]>).filter(([, v]) => v);
  return (
    <div id="ball-facts" className="px-4 pb-5">
      <div className="flex items-center gap-3">
        {ball.seq !== inPlay && <Ball ball={ball} big />}
        <div><h2>{ball.seq === inPlay ? 'Ball in play' : outcome(ball)}</h2><p className="text-soft">{ball.display_over}, {ball.bowler} to {ball.batsman}</p></div>
      </div>
      {ball.seq !== inPlay && <Rewrite />}
      {facts.length > 0 && (
        <dl className="mt-3 grid grid-cols-2 gap-2">
          {facts.map(([k, v]) => <div key={k} className="kpi-tile"><dt className="lbl">{k}</dt><dd className="font-bold first-letter:uppercase">{v}</dd></div>)}
        </dl>
      )}
      <h3 className="mt-6">{src.title}</h3>
      <p className="text-soft mt-0.5 text-[0.95rem]">{live?.mode === 'simulated' ? 'This match is simulated, so its records are generated. ' : ''}{src.text}</p>
      <h4 className="mt-3 font-bold">On record</h4>
      <ul className="text-soft mt-1 space-y-0.5 text-[0.95rem]">{plan.known.map((k) => <li key={k} className="flex gap-2"><Check size={17} className="text-accent mt-0.5 shrink-0" aria-hidden />{k}</li>)}</ul>
      <h4 className="mt-3 font-bold">Guessed for the picture</h4>
      <ul className="text-soft mt-1 space-y-0.5 text-[0.95rem]">{plan.estimated.map((k) => <li key={k} className="flex gap-2"><span className="border-willow mx-[3px] mt-[0.4rem] size-[11px] shrink-0 rounded-full border-2 border-dashed" aria-hidden />{k}</li>)}</ul>
      <button type="button" className="btn btn-small mt-4" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <HelpCircle size={15} /> {open ? 'Hide explanation' : 'Explain this ball'}
      </button>
      {open && why && (
        <div className="bg-raised border-line mt-3 rounded-xl border p-3.5 ">
          {why.summary.map((s) => <p key={s}>{s}</p>)}
          {why.terms.map((t) => <p key={t.term} className="text-soft mt-2"><b className="text-ink">{t.title}.</b> {t.text}</p>)}
          {why.not_recorded.map((s) => <p key={s} className="text-soft mt-2 italic">{s}</p>)}
        </div>
      )}
    </div>
  );
};

const Now: React.FC = () => {
  const { view, balls, cursor, select } = useMatch();
  if (!view) return null;
  const upto = cursor == null ? balls : balls.filter((b) => b.seq <= cursor);
  const lead = view.win_prob.team_a >= view.win_prob.team_b ? view.team_a : view.team_b;
  const pct = Math.max(view.win_prob.team_a, view.win_prob.team_b);
  return (
    <div className="px-4 pb-5">
      {view.status === 'completed' ? (
        <p className="text-lg font-bold">{view.result_text}</p>
      ) : (
        <>
          <div className="flex items-baseline justify-between gap-2">
            <p><b className="text-lg">{lead.name}</b><br /><span className="text-soft">more likely to win</span></p>
            <span className="num text-6xl leading-none">{Math.round(pct)}%</span>
          </div>
          <div role="img" aria-label={`${view.team_a.name} ${view.win_prob.team_a}% vs ${view.team_b.name} ${view.win_prob.team_b}%`} className="bg-raised mt-2 flex h-2 w-full overflow-hidden rounded-full">
            <div style={{ width: `${view.win_prob.team_a}%`, background: view.team_a.color, transition: 'width .5s' }} />
            <div style={{ width: `${view.win_prob.team_b}%`, background: view.team_b.color, transition: 'width .5s' }} />
          </div>
          <div className="lbl mt-1 flex justify-between"><span>{view.team_a.short} {view.win_prob.team_a}%</span><span>{view.team_b.short} {view.win_prob.team_b}%</span></div>
        </>
      )}
      <div className="mt-3"><WinChance m={view} balls={upto} height={165} onPick={select} /></div>
      {view.next_ball && view.status === 'live' && (
        <dl className="mt-3 grid grid-cols-3 gap-2">
          {([['Wicket next', `${view.next_ball.wicket_pct}%`], ['Boundary next', `${view.next_ball.boundary_pct}%`], ...(view.projection ? [['Projected', String(view.projection.mid)]] : [])] as Array<[string, string]>).map(([k, v]) => (
            <div key={k} className="kpi-tile text-center"><dt className="lbl leading-tight">{k}</dt><dd className="num mt-0.5 text-2xl">{v}</dd></div>
          ))}
        </dl>
      )}
      {view.next_ball && view.status === 'live' && <p className="lbl mt-2">Baseline from {view.next_ball.sample_balls.toLocaleString('en-IN')} real T20 international balls.</p>}
      {view.status === 'live' && view.score.legal_balls > 5 && (
        <div className="border-line mt-3.5 border-t pt-3">
          <p className="flex justify-between gap-3 text-sm"><span>Tension: <b className="inline-block first-letter:uppercase">{view.pressure.label.toLowerCase()}</b></span><span className="tnum font-semibold">{view.pressure.index}/100</span></p>
          <div className="mt-1.5"><Bar value={view.pressure.index} color={view.pressure.index >= 62 ? 'var(--leather-fill)' : 'var(--sun)'} label={`Tension ${view.pressure.index} of 100`} /></div>
        </div>
      )}
    </div>
  );
};

const CatchUp: React.FC = () => {
  const { missed, dismissMissed, playReel, live } = useMatch();
  if (!missed.length || !live) return null;
  const keys = keyBalls(missed), w = missed.filter((b) => b.is_wicket).length, six = missed.filter((b) => b.runs_bat === 6).length, four = missed.filter((b) => b.runs_bat === 4).length;
  const bits = [w && plural(w, 'wicket'), six && plural(six, 'six', 'sixes'), four && plural(four, 'four')].filter(Boolean).join(', ');
  return (
    <div className="bg-willow-wash border-line shrink-0 border-b">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2.5">
        <p className="text-ink min-w-48 flex-1 text-sm"><b>You missed {plural(missed.length, 'ball')}.</b> {bits ? `${bits}, and ` : ''}{plural(missed.reduce((a, b) => a + b.total_runs, 0), 'run')} in all.</p>
        {keys.length > 0 && <button type="button" className="btn btn-main btn-small" onClick={() => playReel(keys, 'What you missed')}>Watch {keys.length === 1 ? 'the big moment' : `${keys.length} big moments`}</button>}
        <button type="button" className="btn btn-quiet btn-small" onClick={dismissMissed}>Skip</button>
      </div>
    </div>
  );
};

/** For a match being played now: how far behind the ground we are, and whether our score matches the source's. */
const LiveNote: React.FC = () => {
  const { live } = useMatch();
  if (live?.mode !== 'live' || live.status === 'completed') return null;
  const wait = live.info?.poll_seconds ?? 60;
  return (
    <p className="bg-panel border-line shrink-0 border-t px-4 py-2 text-center text-[0.95rem]">
      {live.attribution}. Checked every {wait < 90 ? `${wait} seconds` : `${Math.round(wait / 60)} minutes`}, so play here can be that far behind the ground.
      {live.info?.agrees_with_provider === false && <b> Our score differs from the provider's right now. A ball may be missing from their feed.</b>}
    </p>
  );
};

/** Change one ball and see what it was worth. Always labelled as imagined; nothing is stored. */
const Rewrite: React.FC = () => {
  const { ball, live, id } = useMatch();
  const [open, setOpen] = useState(false);
  const [pick, setPick] = useState<string | null>(null);
  const [r, setR] = useState<RewriteResult | null>(null);
  const [error, setError] = useState('');
  useEffect(() => { setPick(null); setR(null); setError(''); }, [ball?.seq]);
  if (!ball || !live || !ball.is_legal) return null;
  const choose = (key: string) => {
    setPick(key); setError('');
    const seq = ball.seq;
    api.rewrite(id, seq, key === 'W' ? 0 : Number(key), key === 'W').then((x) => { if (x.seq === seq) setR(x); }).catch((e: Error) => setError(e.message));
  };
  const was = ball.is_wicket ? 'W' : String(ball.runs_bat);
  if (!open) return <button type="button" className="btn btn-small mt-4" onClick={() => setOpen(true)}><Wand2 size={17} /> What if this ball had gone differently?</button>;
  return (
    <div className="bg-raised mt-4 rounded-2xl p-4">
      <h3>What if it had been…</h3>
      <div className="mt-2.5 flex flex-wrap gap-1.5" role="group" aria-label="Imagined result">
        {['0', '1', '2', '4', '6', 'W'].filter((k) => k !== was).map((k) => <button key={k} type="button" className="chip" aria-pressed={pick === k} onClick={() => choose(k)}>{k === '0' ? 'Dot ball' : k === 'W' ? 'Wicket' : k === '4' ? 'Four' : k === '6' ? 'Six' : plural(Number(k), 'run')}</button>)}
      </div>
      {error && <p className="text-leather mt-3" role="alert">{error}</p>}
      {r && (
        <div className="mt-4" role="status">
          {([['As it happened', r.actual_pct, 'var(--faint)'], ['Imagined', r.rewritten_pct, 'var(--accent-fill)']] as const).map(([label, v, c]) => (
            <div key={label} className="mt-2 grid grid-cols-[7.5rem_1fr_3rem] items-center gap-2"><span>{label}</span><span className="bg-line h-3 overflow-hidden rounded-full"><span className="block h-full rounded-full transition-[width] duration-500" style={{ width: `${v}%`, background: c }} /></span><b className="tnum text-right">{Math.round(v)}%</b></div>
          ))}
          <p className="mt-3">{Math.abs(r.change) < 1 ? `It would hardly have mattered to ${r.batting_team}.` : <>Next to that, the real ball was worth <b>{Math.abs(r.change).toFixed(1)} points</b> of win chance to {r.change > 0 ? r.bowling_team : r.batting_team}.</>}</p>
          <p className="lbl mt-1.5">Imagined, straight after this ball: {r.score_then}. The model can't know what would have followed.</p>
        </div>
      )}
    </div>
  );
};

type Side = 'feed' | 'ball' | 'win';
export const Centre: React.FC = () => {
  const { balls, playReel } = useMatch();
  const [side, setSide] = useState<Side>('feed');
  const best = keyBalls(balls, 8);
  const pane = useRef<HTMLDivElement>(null);
  useEffect(() => { const f = () => { setSide('ball'); if (innerWidth < 1024) pane.current?.scrollIntoView({ behavior: 'smooth' }); }; window.addEventListener('kb:facts', f); return () => window.removeEventListener('kb:facts', f); }, []);
  const tabs: Array<[Side, string]> = [['feed', 'Commentary'], ['ball', 'This ball'], ['win', 'Win chance']];
  const move = (e: React.KeyboardEvent) => {
    const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!d) return;
    e.preventDefault(); e.stopPropagation();
    const next = tabs[(tabs.findIndex(([k]) => k === side) + d + 3) % 3][0];
    setSide(next);
    document.getElementById(`side-${next}`)?.focus();
  };
  return (
    <div className="lg:grid lg:h-[calc(100dvh-8.5rem)] lg:grid-cols-[minmax(0,1fr)_24rem] xl:grid-cols-[minmax(0,1fr)_27rem]">
      <h1 className="sr-only">3D match view</h1>
      <div className="flex min-w-0 flex-col lg:min-h-0"><CatchUp /><MatchStage /><Timeline /><LiveNote /></div>
      <aside ref={pane} className="bg-panel border-line flex min-w-0 scroll-mt-24 flex-col border-t lg:min-h-0 lg:border-t-0 lg:border-l" aria-label="About this match">
        <div className="bg-panel border-line sticky top-[6.2rem] z-10 flex shrink-0 gap-1 border-b px-3 py-2.5 lg:static" role="tablist" aria-label="About this match" onKeyDown={move}>
          {tabs.map(([k, label]) => <button key={k} id={`side-${k}`} type="button" role="tab" aria-selected={side === k} aria-controls="side-pane" tabIndex={side === k ? 0 : -1} onClick={() => setSide(k)} className="text-soft hover:bg-raised aria-selected:bg-ink aria-selected:text-[var(--panel)] min-h-8.5 flex-1 rounded-lg px-2 text-xs font-bold transition-colors">{label}</button>)}
        </div>
        <div id="side-pane" role="tabpanel" aria-labelledby={`side-${side}`} tabIndex={0} className="min-h-0 flex-1 pt-3 lg:overflow-y-auto">
          {side === 'feed' && <>
            {best.length >= 3 && <div className="px-4 pb-3"><button type="button" className="btn btn-main w-full" onClick={() => { playReel(best, 'Highlights'); window.scrollTo({ top: 0, behavior: 'smooth' }); }}><Film size={16} /> Play {best.length} highlights in 3D</button></div>}
            <Feed />
          </>}
          {side === 'ball' && <BallFacts />}
          {side === 'win' && <Now />}
        </div>
      </aside>
    </div>
  );
};
