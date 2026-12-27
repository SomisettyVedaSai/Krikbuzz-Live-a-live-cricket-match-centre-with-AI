/** Super Over: six balls, two wickets, and you hold the bat. The server bowls and scores; this page is the ground, the aim and the swing. */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUp, Minus, RotateCcw, Share2, Volume2, VolumeX } from 'lucide-react';
import { api } from '../lib/api';
import { plural } from '../lib/format';
import { setPrefs, usePrefs } from '../lib/prefs';
import { stadiumSfx } from '../lib/sfx';
import { SLOW, TOO_LATE, need, planDelivery, shareText, shotFor, token } from '../lib/superover';
import { GameStage, type Player } from '../stage/GameStage';
import { useSession } from '../state/session';
import { ROPE, STRIKER, pointAt, regionName } from '../three/field';
import type { Plan } from '../three/recon';
import type { Clock } from '../three/stage';
import type { SuperOverBall, SuperOverDelivery, SuperOverGame, SuperOverRow } from '../types';
import { Segmented } from '../ui/kit';

type Phase = 'ready' | 'aim' | 'bowling' | 'swung' | 'result' | 'over';
const TIMING: Record<SuperOverBall['timing'], string> = { perfect: 'Perfect timing', good: 'Good timing', early: 'A bit quick', late: 'A bit slow', miss: 'Missed it', left: 'No shot' };

/** The field from above. Fielders are where the 3D view has them; press anywhere to aim there. */
const AimMap: React.FC<{ field: SuperOverDelivery['field']; aim: number; onAim: (a: number) => void; locked: boolean; last: SuperOverBall | null }> = ({ field, aim, onAim, locked, last }) => {
  const S = 100 / (ROPE.z + 4);
  // Seen from behind the batter: straight is up, the off side is on the right
  const sx = STRIKER.x * S, sy = STRIKER.z * S;
  const ray = (angle: number, f = 1): [number, number] => { const p = pointAt(angle, f, 1); return [p.x * S, p.z * S]; };
  const wedge = [ray(aim - 11), ray(aim), ray(aim + 11)];
  const press = (e: React.PointerEvent<SVGSVGElement>) => {
    if (locked || (e.type === 'pointermove' && !e.buttons)) return;
    const r = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * 212 - 106 - sx, y = ((e.clientY - r.top) / r.height) * 212 - 106 - sy;
    onAim((Math.round((Math.atan2(x, y) * 180) / Math.PI / 5) * 5 + 360) % 360);
  };
  return (
    <svg viewBox="-106 -106 212 212" className={`block h-full w-full touch-none ${locked ? '' : 'cursor-crosshair'}`} role="slider" tabIndex={locked ? -1 : 0} aria-label="Where to hit it" aria-valuemin={0} aria-valuemax={359} aria-valuenow={aim} aria-valuetext={`Towards ${regionName(aim)}`} onPointerDown={press} onPointerMove={press}>
      <ellipse rx={ROPE.x * S} ry={ROPE.z * S} fill="#1f6d46" stroke="#fff" strokeWidth="2.500" />
      <ellipse rx={ROPE.x * S * 0.72} ry={ROPE.z * S * 0.72} fill="#257a4f" />
      <ellipse rx={ROPE.x * S * 0.5} ry={ROPE.z * S * 0.52} fill="#2c8859" stroke="#fff" strokeOpacity=".65" strokeWidth="1" strokeDasharray="4 4" />
      <path d={`M${sx} ${sy}L${wedge.map((p) => p.join(' ')).join('L')}Z`} fill="#e8ba55" fillOpacity=".64" />
      <path d={`M${sx} ${sy}L${wedge[1].join(' ')}`} stroke="#fff" strokeWidth="2.500" strokeLinecap="round" />
      <rect x="-3" y={-10 * S} width="6" height={20 * S} fill="#e6cfa0" />
      {field.map((f) => { const [x, y] = ray(f.angle, f.frac); return <circle key={f.name} cx={x} cy={y} r="5.200" fill="#be2632" stroke="#fff" strokeWidth="1.600"><title>{f.name}</title></circle>; })}
      {last?.angle != null && locked && <circle cx={ray(last.angle, Math.min(1.02, last.distance ?? 0.3))[0]} cy={ray(last.angle, Math.min(1.02, last.distance ?? 0.3))[1]} r="4" fill="#fff" stroke="#101916" strokeWidth="2" />}
      <circle cx={sx} cy={sy} r="5" fill="#1b5da8" stroke="#fff" strokeWidth="1.800" />
    </svg>
  );
};

const Token: React.FC<{ b?: SuperOverBall }> = ({ b }) => (
  <span className={`ball ${b ? (b.wicket ? 'ball-w' : b.runs === 6 ? 'ball-6' : b.runs === 4 ? 'ball-4' : b.runs ? '' : 'ball-dot') : 'border-line-strong !bg-transparent'}`} style={{ minWidth: '2.6rem', height: '2.6rem', fontSize: '1.15rem', ...(b ? {} : { boxShadow: 'inset 0 0 0 2px var(--line)' }) }}>{b ? token(b) : ''}</span>
);

export const SuperOver: React.FC = () => {
  const { user, ask, toast } = useSession();
  const prefs = usePrefs();
  const player = useRef<Player>(null);
  const [game, setGame] = useState<SuperOverGame | null>(null);
  const [phase, setPhase] = useState<Phase>('ready');
  const [ground, setGround] = useState(false);
  const [aim, setAim] = useState(120);
  const [lofted, setLofted] = useState(false);
  const [mode, setMode] = useState<'daily' | 'ladder'>('daily');
  const [error, setError] = useState('');
  const [faced, setFaced] = useState<SuperOverDelivery | null>(null); // the ball on the map: it stays until the next one
  const [busy, setBusy] = useState(false);
  const [board, setBoard] = useState<SuperOverRow[] | null>(null);
  const [boardMode, setBoardMode] = useState<'daily' | 'ladder'>('daily');
  const needle = useRef<HTMLSpanElement>(null);
  const contactAt = useRef(0);
  const base = useRef<Plan | null>(null);
  const now = useRef({ phase, game, aim, lofted });
  now.current = { phase, game, aim, lofted };
  const swung = useRef(false);
  const settled = useRef<SuperOverGame | null>(null);

  useEffect(() => { stadiumSfx.enabled = prefs.sound; }, [prefs.sound]);
  const loadBoard = useCallback(() => { api.superOverBoard(boardMode).then((r) => setBoard(r.leaderboard)).catch(() => setBoard([])); }, [boardMode]);
  useEffect(loadBoard, [loadBoard, user?.id]);

  const d = game?.next ?? null;
  // Take guard: the bowler stands at the top of the run-up while you look at the field
  const showNext = useCallback((g: SuperOverGame) => {
    settled.current = null; swung.current = false;
    if (!g.next) { setPhase('over'); return; }
    setFaced(g.next);
    base.current = planDelivery(g.next);
    player.current?.setRate(1);
    player.current?.load(base.current, { autoplay: false });
    setPhase('aim');
  }, []);
  useEffect(() => { if (ground && now.current.phase === 'aim' && now.current.game) showNext(now.current.game); }, [ground, showNext]);

  const start = async (m: 'daily' | 'ladder', after?: string) => {
    setBusy(true); setError('');
    try { const g = await api.superOverStart({ mode: m, after }); setMode(m); setGame(g); showNext(g); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };
  const bowl = () => {
    if (phase !== 'aim' || !base.current) return;
    setPhase('bowling');
    player.current?.setRate(1.25);
    player.current?.play();
  };

  const send = useCallback(async (offset: number | null) => {
    const { game: g, aim: a, lofted: up } = now.current;
    if (!g?.next || swung.current) return;
    swung.current = true;
    setPhase('swung');
    const next = g.next;
    if (offset != null) {
      const guess = planDelivery(next, { shot: shotFor(a, up), angle: a, distance: 0.3 });
      player.current?.swap(guess);
      player.current?.holdAt(guess.contact + Math.max(0, offset) * SLOW / 1000);
    }
    const body = { ball: next.ball, angle: offset == null ? null : a, lofted: up, offset_ms: offset };
    for (let i = 0; ; i++) {
      try {
        const g2 = await api.superOverSwing(g.id, body); // safe to repeat: a ball already played answers with what happened
        settled.current = g2;
        player.current?.holdAt(null);
        player.current?.setRate(1);
        player.current?.swap(planDelivery(next, g2.last!));
        return;
      } catch (e) {
        if (i >= 2) { setError((e as Error).message); setPhase('aim'); showNext(g); return; }
        await new Promise((ok) => setTimeout(ok, 500 * (i + 1)));
      }
    }
  }, [showNext]);
  const swing = useCallback(() => { if (now.current.phase === 'bowling') void send(Math.round(Math.max(-3000, Math.min(3000, performance.now() - contactAt.current)))); }, [send]);

  const onEvent = useCallback((k: 'release' | 'contact' | 'result', p: Plan) => {
    if (k === 'release' && !swung.current) player.current?.setRate(SLOW);
    if (k === 'contact' && settled.current?.last?.angle != null) stadiumSfx.playBatCrack(p.ball.runs_bat === 6 ? 'six' : p.ball.runs_bat === 4 ? 'four' : 'soft');
    if (k === 'result' && settled.current) {
      const g = settled.current, b = g.last!;
      if (b.wicket) stadiumSfx.playCrowdRoar('wicket'); else if (b.runs >= 4) stadiumSfx.playCrowdRoar(b.runs === 6 ? 'six' : 'four');
      setGame(g);
      setPhase('result');
      if (g.status !== 'live') loadBoard();
    }
  }, [loadBoard]);
  const onClock = useCallback((c: Clock) => {
    if (!c.plan || swung.current || now.current.phase !== 'bowling') return;
    const t = performance.now();
    const rate = c.time < c.plan.release ? 1.25 : SLOW;
    const lead = c.time < c.plan.release ? ((c.plan.release - c.time) / 1.25 + (c.plan.contact - c.plan.release) / SLOW) : (c.plan.contact - c.time) / rate;
    contactAt.current = t + lead * 1000;
    const travel = ((c.plan.contact - c.plan.release) / SLOW) * 1000;
    const x = Math.max(0, Math.min(1, 0.76 - (lead * 1000 / travel) * 0.76));
    if (needle.current) needle.current.style.left = `${x * 100}%`;
    if (-lead * 1000 > TOO_LATE) void send(null);
  }, [send]);

  const advance = useCallback(() => { const g = now.current.game; if (now.current.phase === 'result' && g) showNext(g); }, [showNext]);
  const act = () => (phase === 'aim' ? bowl() : phase === 'bowling' ? swing() : phase === 'result' ? advance() : undefined);
  const actRef = useRef(act);
  actRef.current = act;
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el.closest('input,textarea,select,dialog') || e.metaKey || e.ctrlKey || e.altKey || !now.current.game) return;
      const { phase: ph } = now.current;
      if (e.key === ' ' || e.key === 'Enter') { if (el.closest('a,button') && !el.dataset.act) return; if (ph === 'over' || ph === 'ready') return; e.preventDefault(); if (!e.repeat) actRef.current(); return; }
      if (ph !== 'aim' && ph !== 'bowling') return;
      if (e.key === 'ArrowRight') { e.preventDefault(); setAim((a) => (a + 345) % 360); } else if (e.key === 'ArrowLeft') { e.preventDefault(); setAim((a) => (a + 15) % 360); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); setLofted(true); } else if (e.key === 'ArrowDown') { e.preventDefault(); setLofted(false); }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);

  const last = game?.last ?? null;
  const score = useMemo(() => ({ batting: 'You', score: `${game?.runs ?? 0}/${game?.wickets ?? 0}`, overs: `0.${game ? 6 - game.balls_left : 0}`, line1: game ? need(game) : 'Super Over', line2: d ? `Bowling: ${d.bowler}` : 'Super Over' }), [game, d]);
  const share = async () => {
    if (!game) return;
    const text = shareText(game, `${location.origin}/super-over`);
    try { if (navigator.share && matchMedia('(pointer: coarse)').matches) await navigator.share({ text }); else { await navigator.clipboard.writeText(text); toast('Result copied. Paste it anywhere'); } } catch { /* closed the sheet */ }
  };
  const locked = phase !== 'aim' && phase !== 'bowling';

  return (
    <div className="mx-auto max-w-[88rem] lg:grid lg:h-[calc(100dvh-5.75rem)] lg:grid-cols-[minmax(0,1fr)_23.5rem] lg:border-x lg:border-line">
      <div className="flex min-w-0 flex-col lg:min-h-0">
        <div className="relative h-[38svh] min-h-[280px] bg-[#101916] lg:h-auto lg:min-h-0 lg:flex-1">
          <GameStage ref={player} onClock={onClock} onEvent={onEvent} onReady={() => setGround(true)} score={score} />
          <div className="absolute top-3 left-3 flex gap-2">
            {game && <span className="flex items-center gap-3 rounded-xl border border-white/15 bg-[#101916]/90 px-4 pt-2 pb-1 text-white backdrop-blur-md"><span className="num text-4xl leading-none">{game.runs}/{game.wickets}</span><span className="leading-tight font-semibold">{need(game)}</span></span>}
          </div>
          <button type="button" className="icon-btn glass absolute top-3 right-3 !text-white" aria-pressed={prefs.sound} aria-label={prefs.sound ? 'Mute stadium sound' : 'Turn on stadium sound'} onClick={() => setPrefs({ sound: !prefs.sound })}>{prefs.sound ? <Volume2 size={19} /> : <VolumeX size={19} />}</button>
          {phase === 'result' && last && (
            <div className="absolute bottom-4 left-4 rounded-2xl border border-white/15 px-5 py-3 shadow-2xl sm:bottom-6 sm:left-6 sm:px-6 sm:py-3.5" style={{ background: last.wicket ? '#be2632' : last.runs === 6 ? '#0e6245' : last.runs === 4 ? '#1b5da8' : '#101916', color: '#fff' }}>
              <span className="num block text-4xl leading-[0.95] sm:text-6xl">{last.wicket ? 'Out' : last.runs === 6 ? 'Six' : last.runs === 4 ? 'Four' : last.runs ? plural(last.runs, 'run') : 'Dot ball'}</span>
              <span className="mt-1 block max-w-[36ch] leading-snug font-semibold text-white/95 sm:text-base">{last.text}</span>
            </div>
          )}
          {phase === 'ready' && (
            <div className="absolute inset-0 flex flex-col justify-center overflow-y-auto bg-gradient-to-br from-[#0d1512]/94 via-[#101b16]/86 to-[#0b120f]/74 px-5 py-5 text-white backdrop-blur-[2px] sm:px-10">
              <h1 className="!text-white text-[clamp(2.35rem,4.8vw,4.1rem)] leading-[0.96]">Six balls.<br />You're batting.</h1>
              <p className="mt-3 max-w-[42ch] text-lg leading-snug text-[#d3dfd8]">Point the bat at a gap in the field, then swing as the ball arrives. Two wickets and you're done.</p>
              <div className="mt-5 flex flex-wrap gap-3">
                <button type="button" className="btn btn-main !min-h-12 !px-6 !text-base" disabled={busy} onClick={() => void start('daily')}>Bat in today's over</button>
                <button type="button" className="btn !min-h-12 !border-white/25 !bg-white !px-6 !text-base !text-[#101916] hover:!bg-[#edf0eb]" disabled={busy} onClick={() => void start('ladder')}>Climb the ladder</button>
              </div>
              <div className="mt-4 hidden flex-wrap items-center gap-3 text-xs text-[#b5c4bc] lg:flex">
                <span className="inline-flex items-center gap-1"><kbd className="!border-white/25 !bg-white/10 !text-white">←</kbd><kbd className="!border-white/25 !bg-white/10 !text-white">→</kbd> aim</span>
                <span className="inline-flex items-center gap-1"><kbd className="!border-white/25 !bg-white/10 !text-white">↑</kbd><kbd className="!border-white/25 !bg-white/10 !text-white">↓</kbd> loft</span>
                <span className="inline-flex items-center gap-1"><kbd className="!border-white/25 !bg-white/10 !text-white">Space</kbd> bowl / swing</span>
              </div>
              {error && <p className="mt-3 font-semibold text-[#ff9ea6]" role="alert">{error}</p>}
            </div>
          )}
          {phase === 'over' && game && (
            <div className="absolute inset-0 flex flex-col justify-center overflow-y-auto px-5 py-5 backdrop-blur-[2px] sm:px-10" style={{ background: game.status === 'won' ? 'rgb(14 98 69 / .95)' : 'rgb(16 25 22 / .94)', color: '#fff' }} role="status">
              <h1 className="!text-white text-[clamp(2.35rem,4.8vw,4.1rem)] leading-[0.96]">{game.status === 'won' ? (game.mode === 'daily' ? 'Past par' : `Level ${game.level} won`) : game.wickets >= 2 ? 'All out' : `${plural(game.target - game.runs, 'run')} short`}</h1>
              <p className="mt-2 text-lg font-semibold text-white/95">{game.runs}/{game.wickets} from {plural(6 - game.balls_left, 'ball')}. {game.mode === 'daily' ? `Par was ${game.target}.` : `The target was ${game.target}.`}</p>
              <p className="mt-3 flex flex-wrap gap-1.5" role="img" aria-label={`Balls: ${game.balls.map(token).join(', ')}`}>{game.balls.map((b) => <span key={b.ball} className="num grid size-11 place-items-center rounded-xl text-2xl" style={{ background: b.wicket ? '#be2632' : b.runs === 4 ? '#1b5da8' : b.runs === 6 ? '#e8ba55' : 'rgb(255 255 255 / .2)', color: b.runs === 6 ? '#101916' : '#fff' }}>{token(b)}</span>)}</p>
              <div className="mt-5 flex flex-wrap gap-2.5">
                {game.mode === 'ladder' && game.status === 'won' ? <button type="button" className="btn !bg-[#101916] !border-white/20 !text-white" disabled={busy} onClick={() => void start('ladder', game.id)}>Go to level {game.level + 1}</button>
                  : <button type="button" className="btn !bg-white !text-[#101916] hover:!bg-[#edf0eb]" disabled={busy} onClick={() => void start(game.mode)}><RotateCcw size={17} /> {game.mode === 'daily' ? 'Bat again' : 'Start the ladder again'}</button>}
                {game.mode === 'daily' && <button type="button" className="btn !bg-[#101916] !border-white/25 !text-white hover:!bg-[#1b2924]" disabled={busy} onClick={() => void start('ladder')}>Climb the ladder</button>}
                <button type="button" className="btn !bg-white !text-[#101916] hover:!bg-[#edf0eb]" onClick={() => void share()}><Share2 size={17} /> Share</button>
              </div>
              {game.mode === 'daily' && !game.ranked && <p className="mt-3 font-semibold"><button type="button" className="underline underline-offset-4" onClick={() => ask('Sign in, then bat again to go on today\'s board.')}>Sign in</button> and bat again to go on today's board.</p>}
              {error && <p className="mt-3 font-semibold" role="alert">{error}</p>}
            </div>
          )}
        </div>

        <div className="bg-panel border-line grid shrink-0 grid-cols-[9.5rem_minmax(0,1fr)] items-center gap-4 border-t p-3 sm:grid-cols-[13rem_minmax(0,1fr)] sm:p-4">
          <div className="aspect-square"><AimMap field={faced?.field ?? PRACTICE} aim={aim} onAim={setAim} locked={!game || locked} last={phase === 'result' ? last : null} /></div>
          <div className="min-w-0">
            <p className="line-clamp-2 text-lg leading-tight font-bold sm:truncate">{phase === 'aim' && d ? d.hint : phase === 'result' && last ? (last.offset_ms == null ? TIMING[last.timing] : `${TIMING[last.timing]}: ${Math.abs(last.offset_ms)} ms ${last.offset_ms < 0 ? 'early' : 'late'}`) : `Aiming at ${regionName(aim)}`}</p>
            <p className="text-soft truncate">{phase === 'aim' && d ? `${d.bowler}, ${Math.round(d.speed)} kph ${d.kind}` : phase === 'result' && last?.angle != null ? `${last.shot[0].toUpperCase()}${last.shot.slice(1)} towards ${regionName(last.angle)}` : 'Swing in the yellow'}</p>
            {/* Timing bar: the ball travels right, the bat is the bright band */}
            <div className="bg-raised relative mt-3 h-9 overflow-hidden rounded-xl" aria-hidden="true">
              <span className="absolute inset-y-0" style={{ left: '66%', width: '20%', background: 'color-mix(in srgb, var(--sun) 40%, transparent)' }} />
              <span className="absolute inset-y-0 bg-sun" style={{ left: '72%', width: '8%' }} />
              <span ref={needle} data-needle="" className="absolute inset-y-0 left-0 w-1.5 -translate-x-1/2 rounded-full" style={{ background: 'var(--leather-fill)', opacity: phase === 'bowling' || phase === 'swung' || phase === 'result' ? 1 : 0 }} />
            </div>
            <div className="mt-3 flex flex-wrap items-stretch gap-2">
              <div className="seg" role="group" aria-label="Kind of shot">
                <button type="button" aria-pressed={!lofted} disabled={locked} onClick={() => setLofted(false)}><Minus size={15} className="mr-1 hidden sm:inline" aria-hidden />Ground</button>
                <button type="button" aria-pressed={lofted} disabled={locked} onClick={() => setLofted(true)}><ArrowUp size={15} className="mr-1 hidden sm:inline" aria-hidden /><span className="sm:hidden">Air</span><span className="hidden sm:inline">In the air</span></button>
              </div>
              <button type="button" data-act="1" className="btn btn-main min-w-32 flex-1 touch-manipulation !text-lg select-none" disabled={!game || phase === 'swung' || phase === 'over' || phase === 'ready' || !ground} onPointerDown={(e) => { if (phase === 'bowling') { e.preventDefault(); swing(); } }} onClick={() => { if (phase === 'aim') bowl(); else if (phase === 'result') advance(); }}>
                {phase === 'aim' ? 'Bowl it' : phase === 'result' ? (game?.next ? 'Next ball' : 'See the result') : phase === 'ready' || phase === 'over' ? 'Swing' : 'Swing!'}
              </button>
            </div>
          </div>
        </div>
        <p className="sr-only" role="status">{phase === 'result' && last && game ? `${last.text} ${need(game)}.` : ''}</p>
      </div>

      <aside className="bg-panel border-line min-w-0 border-t p-4 sm:p-5 lg:overflow-y-auto lg:border-t-0 lg:border-l" aria-label="This game">
        <h2>{game ? (mode === 'daily' ? "Today's over" : `Ladder, level ${game.level}`) : 'The chase'}</h2>
        <p className="text-soft text-sm">{game ? `${mode === 'daily' ? 'Par is' : 'You need'} ${game.target}. Two wickets in hand to start.` : 'Pick a game to begin.'}</p>
        {game && (
          <div className="mt-3 grid grid-cols-3 gap-2 text-center">
            <div className="kpi-tile !p-2"><p className="lbl text-[0.7rem]">Target</p><p className="num text-xl text-sun">{game.target}</p></div>
            <div className="kpi-tile !p-2"><p className="lbl text-[0.7rem]">Balls left</p><p className="num text-xl">{game.balls_left}</p></div>
            <div className="kpi-tile !p-2"><p className="lbl text-[0.7rem]">Wickets</p><p className="num text-xl">{2 - game.wickets}</p></div>
          </div>
        )}
        <div className="mt-3 flex gap-1.5" role="group" aria-label="Balls so far">{Array.from({ length: 6 }, (_, i) => <Token key={i} b={game?.balls[i]} />)}</div>

        <h2 className="mt-7">Best batters</h2>
        <div className="mt-2.5"><Segmented label="Board" value={boardMode} onChange={setBoardMode} options={[{ id: 'daily', label: 'Today' }, { id: 'ladder', label: 'Ladder' }]} /></div>
        {!board ? <div className="skeleton mt-3 h-24" /> : !board.length ? <p className="text-soft mt-3">{boardMode === 'daily' ? "Nobody is on today's board yet. Sign in and it could be you." : 'No level won by a signed-in fan yet.'}</p> : (
          <ol className="rule mt-2">{board.slice(0, 10).map((r) => <li key={r.rank} className={`flex items-baseline gap-3 py-2 ${r.you ? 'font-bold' : ''}`}><span className="num text-faint w-6 text-lg">{r.rank}</span><span className="min-w-0 flex-1 truncate">{r.name}{r.you ? ' (you)' : ''}</span><span className="tnum font-bold">{boardMode === 'daily' ? plural(r.runs, 'run') : `Level ${r.level}`}</span></li>)}</ol>
        )}

        <h2 className="mt-7">How to bat</h2>
        <ul className="text-soft mt-2 list-disc space-y-1.5 pl-5">
          <li>Red dots are fielders. Aim between them, or over them.</li>
          <li>Short balls suit the pull and the cut. Full ones want a straight bat.</li>
          <li>Swing early and it drags to leg. Swing late and it slides to off.</li>
          <li>In the air scores sixes, and gets you caught when you mistime it.</li>
          <li className="hidden lg:list-item">Keys: left and right to aim, up and down for height, space to bowl and swing.</li>
        </ul>
        <p className="lbl mt-6">Bowlers are invented. The server bowls and scores each ball; how early or late you were is measured in your browser. Your first finished try each day is the one that counts.</p>
      </aside>
    </div>
  );
};

const PRACTICE: SuperOverDelivery['field'] = [{ name: 'Point', angle: 84, frac: 0.44 }, { name: 'Cover', angle: 120, frac: 0.4 }, { name: 'Midwicket', angle: 230, frac: 0.42 }, { name: 'Long-off', angle: 163, frac: 0.92 }, { name: 'Long-on', angle: 198, frac: 0.92 }, { name: 'Deep midwicket', angle: 244, frac: 0.93 }];
