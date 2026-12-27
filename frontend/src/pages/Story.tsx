/** The match in a few full-screen cards. Every line comes from the stored balls, and every moment opens in 3D. */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, ImageDown, Play, RotateCcw } from 'lucide-react';
import { api } from '../lib/api';
import { shareCard } from '../lib/card';
import { inkOn, outcome, plural, teamOf } from '../lib/format';
import { useMatch } from '../state/match';
import { useSession } from '../state/session';
import type { Analytics, BallEvent, MatchSnapshot } from '../types';
import { Ball, Empty, Link } from '../ui/kit';

interface Card { key: string; colour: string; kicker: string; big: string; title: string; text: string; seq?: number; watch?: string; art: React.ReactNode }

const Balls: React.FC<{ balls: BallEvent[] }> = ({ balls }) => <div className="flex max-w-[34rem] flex-wrap gap-1.5">{balls.slice(-48).map((b) => <Ball key={b.seq} ball={b} />)}</div>;

/** Win chance over the whole match so far, with one ball picked out. */
const Swing: React.FC<{ balls: BallEvent[]; seq: number; ink: string; label: string }> = ({ balls, seq, ink, label }) => {
  const W = 520, H = 170, x = (i: number) => 8 + (i / Math.max(1, balls.length - 1)) * (W - 16), y = (v: number) => 10 + (1 - v / 100) * (H - 20);
  const at = balls.findIndex((b) => b.seq === seq);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full max-w-[38rem]" role="img" aria-label={label}>
      <path d={`M8 ${y(50)}H${W - 8}`} stroke={ink} strokeOpacity=".35" strokeWidth="2" strokeDasharray="3 7" />
      <path d={`M${balls.map((b, i) => `${x(i).toFixed(1)} ${y(b.win_prob_a).toFixed(1)}`).join('L')}`} fill="none" stroke={ink} strokeWidth="4" strokeLinejoin="round" strokeLinecap="round" />
      {at >= 0 && <><path d={`M${x(at)} 8V${H - 8}`} stroke="#e8ba55" strokeWidth="3" /><circle cx={x(at)} cy={y(balls[at].win_prob_a)} r="9" fill="#e8ba55" stroke="#101916" strokeWidth="3" /></>}
    </svg>
  );
};

function build(m: MatchSnapshot, all: BallEvent[], a: Analytics): Card[] {
  const cards: Card[] = [];
  const both = (['1', '2'] as const).map((k) => m.innings[k]).filter((x) => x.legal_balls > 0);
  if (!both.length) return cards;
  const colour = (team: string) => teamOf(m, team).color;
  const done = m.status === 'completed', soFar = (what: string) => (done ? `${what} of the match` : `Best ${what.toLowerCase()} so far`);
  const when = m.info?.played_on ? new Date(m.info.played_on).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' }) : '';
  cards.push({
    key: 'match', colour: '#101916', kicker: m.series, big: `${m.team_a.short} v ${m.team_b.short}`, title: `${m.team_a.name} against ${m.team_b.name}`, text: `${m.venue}${when ? `, ${when}` : ''}. ${m.toss_text}.`.replace(/\.\.$/, '.'),
    art: <div className="grid max-w-[34rem] gap-2">{both.map((i) => <div key={i.batting_team} className="flex items-center justify-between rounded-2xl px-5 pt-3 pb-2 shadow-md" style={{ background: colour(i.batting_team), color: inkOn(colour(i.batting_team)), boxShadow: 'inset 0 0 0 2px rgb(255 255 255 / .3)' }}><b className="text-xl">{i.batting_team}</b><span className="num text-5xl leading-none">{i.runs}/{i.wickets}</span></div>)}</div>,
  });
  const pp = both.map((i) => ({ i, p: i.powerplay })).filter(({ p }) => p.complete).sort((x, y) => y.p.runs - x.p.runs)[0];
  if (pp) {
    const max = Math.max(...both.map((i) => i.powerplay.runs), 1);
    cards.push({
      key: 'powerplay', colour: colour(pp.i.batting_team), kicker: 'Powerplay', big: `${pp.p.runs}/${pp.p.wickets}`, title: `${pp.i.batting_team} after ${pp.p.to} overs`, text: both.length > 1 && both.every((i) => i.powerplay.complete) ? `${both.find((i) => i !== pp.i)!.batting_team} made ${both.find((i) => i !== pp.i)!.powerplay.runs} in theirs.` : 'The best start of the match so far.',
      art: <div className="grid max-w-[34rem] gap-2.5">{both.filter((i) => i.powerplay.complete).map((i) => <div key={i.batting_team} className="flex items-center gap-3"><b className="w-14">{teamOf(m, i.batting_team).short}</b><span className="h-9 rounded-lg bg-current" style={{ width: `${(i.powerplay.runs / max) * 70}%` }} /><b className="num text-3xl">{i.powerplay.runs}</b></div>)}</div>,
    });
  }
  const knock = both.flatMap((i) => i.batting_card.map((b) => ({ b, i }))).sort((x, y) => y.b.runs - x.b.runs)[0];
  if (knock?.b.runs) {
    const mine = all.filter((x) => x.batsman === knock.b.name && x.batting_team === knock.i.batting_team && !x.wides);
    const best = mine.filter((x) => x.runs_bat === 6).pop() ?? mine.filter((x) => x.runs_bat === 4).pop();
    cards.push({
      key: 'knock', colour: '#0e6245', kicker: soFar('Knock'), big: String(knock.b.runs), title: knock.b.name, text: `${[plural(knock.b.balls, 'ball'), knock.b.fours && plural(knock.b.fours, 'four'), knock.b.sixes && plural(knock.b.sixes, 'six', 'sixes')].filter(Boolean).join(', ')}. ${knock.b.out ? `Out ${knock.b.dismissal}.` : 'Not out.'}`, seq: best?.seq, watch: best && `Watch a ${outcome(best).toLowerCase()} from it`, art: <Balls balls={mine} />,
    });
  }
  const pair = both.flatMap((i) => i.partnerships.map((p) => ({ p, i }))).sort((x, y) => y.p.runs - x.p.runs)[0];
  if (pair && pair.p.runs >= 15) {
    const [x, y] = pair.p.contributions, sum = Math.max(1, x.runs + (y?.runs ?? 0));
    cards.push({
      key: 'pair', colour: colour(pair.i.batting_team), kicker: 'Biggest partnership', big: String(pair.p.runs), title: pair.p.contributions.map((c) => c.name).join(' and '), text: `Together for ${plural(pair.p.balls, 'ball')}.${pair.p.active ? ' And still there.' : ''}`,
      art: y ? <div className="max-w-[34rem]"><div className="flex h-12 gap-1 overflow-hidden rounded-xl"><span className="bg-current" style={{ width: `${(x.runs / sum) * 100}%` }} /><span className="flex-1 bg-current opacity-45" /></div><div className="mt-1.5 flex justify-between text-lg font-bold"><span>{x.name}, {x.runs}</span><span>{y.name}, {y.runs}</span></div></div> : null,
    });
  }
  const spell = both.flatMap((i) => i.bowling_card.map((b) => ({ b, i }))).filter(({ b }) => b.legal_balls >= 6 && b.wickets > 0).sort((x, y) => y.b.wickets - x.b.wickets || x.b.economy - y.b.economy)[0];
  if (spell) {
    const his = all.filter((x) => x.bowler === spell.b.name && x.bowling_team === spell.i.bowling_team);
    const w = his.filter((x) => x.is_wicket && x.wicket_type !== 'runout').pop();
    cards.push({
      key: 'spell', colour: '#be2632', kicker: soFar('Spell'), big: `${spell.b.wickets}/${spell.b.runs}`, title: spell.b.name, text: `${spell.b.overs} overs at ${spell.b.economy.toFixed(1)}, with ${plural(spell.b.dots, 'dot ball')}.`, seq: w?.seq, watch: w && `Watch ${w.dismissed_player} go`, art: <Balls balls={his} />,
    });
  }
  const turn = a.turning_points[0], ball = turn && all.find((x) => x.seq === turn.seq);
  if (ball && turn.swing >= 2) {
    cards.push({
      key: 'turn', colour: '#101916', kicker: done ? 'The turning point' : 'Biggest swing so far', big: `${turn.swing.toFixed(0)} points`, title: ball.is_wicket ? `${ball.dismissed_player} is out` : `${outcome(ball)} by ${ball.batsman}`, text: `Over ${turn.over}, ${turn.bowler} bowling. No other ball moved the win estimate as far, and it went ${turn.for_team}'s way.`, seq: ball.seq, watch: 'Watch the ball',
      art: <><Swing balls={all} seq={ball.seq} ink="#fff" label={`${m.team_a.name}'s chance of winning, ball by ball. The marked ball moved it ${turn.swing} points.`} /><p className="mt-1 opacity-80">{m.team_a.name}'s chance of winning, ball by ball</p></>,
    });
  }
  const lead = m.win_prob.team_a >= m.win_prob.team_b ? m.team_a : m.team_b, pct = Math.round(Math.max(m.win_prob.team_a, m.win_prob.team_b));
  const winner = m.result_text ? [m.team_a, m.team_b].find((t) => m.result_text!.startsWith(t.name)) : null;
  cards.push(m.status === 'completed'
    ? { key: 'end', colour: winner?.color ?? '#0e6245', kicker: 'Full time', big: winner ? `${winner.short} win` : 'All square', title: m.result_text ?? '', text: 'Open any of the balls above to walk around it.', art: null }
    : { key: 'end', colour: lead.color, kicker: 'As it stands', big: `${pct}%`, title: `${lead.name} are ahead`, text: m.runs_needed != null ? `${m.score.batting_team} need ${plural(m.runs_needed, 'run')} from ${plural(m.balls_remaining, 'ball')}.` : `${m.score.batting_team} are ${m.score.runs}/${m.score.wickets} after ${m.score.overs} overs.`, art: null });
  return cards;
}

export const Story: React.FC = () => {
  const { id, live, balls } = useMatch();
  const { toast } = useSession();
  const [cards, setCards] = useState<Card[] | null>(null);
  const [error, setError] = useState('');
  const [n, setN] = useState(0);
  const swipeX = useRef<number | null>(null);
  const src = useRef({ live, balls });
  src.current = { live, balls };
  // The story is told as of the moment it was opened, so it can't change under someone's thumb
  const tell = useCallback(() => {
    setError('');
    api.analytics(id).then((a) => {
      const { live: m, balls: b } = src.current;
      if (m) { setCards(build(m, b.filter((x) => x.loop_number === m.loop_number), a)); setN(0); }
    }).catch((e: Error) => setError(e.message));
  }, [id]);
  const loaded = Boolean(live) && balls.length > 0;
  useEffect(() => { if (loaded) tell(); }, [loaded, tell]);
  const total = cards?.length ?? 0;
  const go = useCallback((d: number) => setN((x) => Math.max(0, Math.min(total - 1, x + d))), [total]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if ((e.target as Element).closest?.('input,textarea,select,dialog')) return; if (e.key === 'ArrowRight') go(1); if (e.key === 'ArrowLeft') go(-1); };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [go]);
  const ink = useMemo(() => (cards?.[n] ? inkOn(cards[n].colour) : '#fff'), [cards, n]);

  if (error) return <div className="mx-auto max-w-xl p-6"><h1 className="sr-only">Match story</h1><div className="panel"><Empty title="The story didn't load" action={<button type="button" className="btn" onClick={tell}>Try again</button>}>{error}</Empty></div></div>;
  if (!cards) return <div className="p-4 lg:p-6"><h1 className="sr-only">Match story</h1><div className="skeleton h-[70svh]" /></div>;
  if (!cards.length) return <div className="mx-auto max-w-xl p-6"><h1 className="sr-only">Match story</h1><div className="panel"><Empty title="No story yet">Come back once a few balls have been bowled.</Empty></div></div>;
  const c = cards[n];
  const saveCard = async () => {
    if (!live) return;
    const done = await shareCard({
      heading: c.big,
      body: `${c.title}. ${c.text}`,
      score: c.kicker,
      footer: live.title,
      colour: c.colour === '#101916' ? '#0e6245' : c.colour,
      source: live.mode === 'simulated' ? 'Simulated match' : 'Data: Cricsheet',
    }, `krikbuzz-${id}-story-${c.key}`, `${location.origin}/m/${id}/story`).catch(() => null);
    if (done === 'saved') toast('Picture saved to your downloads');
  };
  return (
    <section
      className="flex min-h-[calc(100svh-12rem)] touch-pan-y flex-col transition-colors duration-300 lg:min-h-[calc(100dvh-8.5rem)]"
      style={{ background: c.colour, color: ink }}
      aria-roledescription="carousel"
      aria-label="Match story"
      onPointerDown={(e) => { if (!(e.target as Element).closest('a,button')) swipeX.current = e.clientX; }}
      onPointerUp={(e) => { if (swipeX.current == null) return; const dx = e.clientX - swipeX.current; swipeX.current = null; if (Math.abs(dx) > 55) go(dx < 0 ? 1 : -1); }}
    >
      <h1 className="sr-only">Match story</h1>
      <div className="mx-auto flex w-full max-w-[88rem] gap-1.5 px-5 pt-5 lg:px-10 lg:pt-7">{cards.map((x, i) => <button key={x.key} type="button" className="group flex h-6 flex-1 items-center" aria-label={`${x.kicker}, ${i + 1} of ${total}`} aria-current={i === n || undefined} onClick={() => setN(i)}><span className="block h-1 w-full rounded-full bg-current transition-opacity" style={{ opacity: i <= n ? 1 : 0.3 }} /></button>)}</div>
      <div key={c.key} className="story-in mx-auto flex w-full max-w-[88rem] flex-1 flex-col justify-center gap-6 px-5 py-8 lg:px-10" aria-live="polite">
        <div>
          <p className="text-base font-semibold opacity-90">{c.kicker}</p>
          <p className="num text-[clamp(4rem,13vw,9.5rem)] leading-[0.98] whitespace-nowrap">{c.big}</p>
          <h2 className="mt-3 max-w-[24ch] text-[clamp(1.6rem,3.4vw,2.75rem)] leading-[1.05] font-bold !text-current">{c.title}</h2>
          <p className="mt-2 max-w-[54ch] text-base leading-relaxed opacity-92">{c.text}</p>
        </div>
        {c.art && <div>{c.art}</div>}
      </div>
      <div className="mx-auto flex w-full max-w-[88rem] flex-wrap items-center gap-2.5 px-5 pb-6 lg:px-10 lg:pb-8">
        <button type="button" className="btn !border-transparent !bg-white !px-3 !text-[#111815] hover:!bg-[#eef1ec]" aria-label="Previous card" disabled={n === 0} onClick={() => go(-1)}><ChevronLeft size={20} /></button>
        {n + 1 < total
          ? <button type="button" className="btn !border-transparent !bg-white !text-[#111815] hover:!bg-[#eef1ec]" onClick={() => go(1)}>Next <ChevronRight size={18} /></button>
          : <button type="button" className="btn !border-transparent !bg-white !text-[#111815] hover:!bg-[#eef1ec]" onClick={tell}><RotateCcw size={16} /> From the top</button>}
        {c.seq && <Link to={`/m/${id}?ball=${c.seq}`} className="btn !border-white/30 !bg-[#111815] !text-white hover:!bg-[#1f2924]"><Play size={16} fill="currentColor" aria-hidden /> {c.watch}</Link>}
        <button type="button" className="btn !border-white/30 !bg-black/20 !text-white backdrop-blur-sm hover:!bg-black/35" onClick={() => void saveCard()} aria-label="Save card as image"><ImageDown size={16} /> Share card</button>
      </div>
    </section>
  );
};
