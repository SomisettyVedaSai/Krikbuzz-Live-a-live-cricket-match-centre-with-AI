/** The 3D ground with broadcast-grade HUD and transport controls. Falls back to 2D where 3D won't run well. */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Bookmark, Camera, Check, ChevronLeft, ChevronRight, Maximize2, Minus, Pause, Play, Plus, RotateCcw, Share2, SkipForward, SmilePlus, Undo2, Volume2, VolumeX } from 'lucide-react';
import type { BallEvent } from '../types';
import { api, ApiError } from '../lib/api';
import { inkOn, outcome, plural, surname, teamOf } from '../lib/format';
import { reducedMotion, setPrefs, usePrefs } from '../lib/prefs';
import { stadiumSfx } from '../lib/sfx';
import { useMatch } from '../state/match';
import { useSession } from '../state/session';
import { planBall, type Plan, type Provenance } from '../three/recon';
import type { CameraMode, Stage } from '../three/stage';
import { ModeTag } from '../ui/kit';
import { Stage2D, type Player2D } from './Stage2D';

type Quality = 'low' | 'medium' | 'high';
type View = Quality | '2d';

let probed: View | null = null;
export function probe(): View {
  if (probed) return probed;
  const c = document.createElement('canvas');
  const gl = (c.getContext('webgl2') ?? null) as WebGL2RenderingContext | null;
  if (!gl) return (probed = '2d');
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const gpu = String(info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : '');
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  if (/swiftshader|llvmpipe|software|basic render/i.test(gpu)) return (probed = '2d');
  const memory = (navigator as { deviceMemory?: number }).deviceMemory ?? 8;
  const touch = matchMedia('(pointer: coarse)').matches;
  return (probed = memory <= 3 || navigator.hardwareConcurrency <= 4 ? 'low' : touch ? 'medium' : 'high');
}

export const SOURCE_LABEL: Record<Provenance, { title: string; text: string }> = {
  tracked: { title: 'Tracked data', text: 'The ball follows recorded tracking coordinates.' },
  event: { title: 'Event-based reconstruction', text: 'The shot, its direction and the result come from the ball record. The movement between them is drawn to fit.' },
  estimated: { title: 'Estimated visualization', text: 'The source records who, what and how many, but not where the ball went. Direction and movement are a guess.' },
};
const PROV_DOT: Record<Provenance, string> = {
  tracked: '#3ed49d',
  event: '#74b0fa',
  estimated: '#e8ba55',
};
const QUICK_EMOJIS = ['🔥', '👏', '🏏', '😱', '❤️', '💥'];
const CAMERAS: Array<{ id: CameraMode; label: string }> = [
  { id: 'broadcast', label: 'Broadcast' },
  { id: 'tactical', label: 'Tactical, from above' },
  { id: 'batter', label: "Batter's eyes" },
  { id: 'bowler', label: 'Behind the bowler' },
  { id: 'boundary', label: 'Boundary' },
  { id: 'free', label: 'Free camera' },
];

export const MatchStage: React.FC<{ ambient?: boolean; children?: React.ReactNode }> = ({ ambient, children }) => {
  const m = useMatch();
  const { user, ask, toast } = useSession();
  const prefs = usePrefs();
  const { live, view, ball, cursor, replayNonce, reel } = m;
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const tags = useRef<HTMLDivElement>(null);
  const player = useRef<Stage | Player2D | null>(null);
  const stage = useRef<Stage | null>(null);
  const wanted: View = prefs.view === 'auto' ? probe() : prefs.view;
  const [mode, setMode] = useState<View>(ambient && wanted === 'high' ? 'medium' : wanted);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [camera, setCamera] = useState<CameraMode>(ambient ? 'hero' : 'broadcast');
  const [cameraOpen, setCameraOpen] = useState(false);
  const [clock, setClock] = useState({ time: 0, duration: 0, playing: false });
  const [rate, setRate] = useState(1);
  const [shown, setShown] = useState<BallEvent | null>(null);
  const [call, setCall] = useState<{ id: number; ball: BallEvent } | null>(null);
  const [hold, setHold] = useState(false);
  const [reactOpen, setReactOpen] = useState(false);
  const reduced = reducedMotion();

  useEffect(() => { setMode(ambient && wanted === 'high' ? 'medium' : wanted); }, [wanted, ambient]);
  useEffect(() => { stadiumSfx.enabled = prefs.sound; }, [prefs.sound]);

  const colours = useMemo(() => {
    const b = ball && live ? teamOf(live, ball.batting_team).color : live?.team_a.color ?? '#1f6fd6';
    const w = ball && live ? teamOf(live, ball.bowling_team).color : live?.team_b.color ?? '#3b4147';
    return { batting: b, bowling: w };
  }, [ball?.batting_team, live?.team_a.color, live?.team_b.color, live?.id]);

  const squads = live?.squads ?? view?.squads;
  const plan = useMemo<Plan | null>(() => {
    if (!ball || !live) return null;
    const first = live.innings?.['1']?.powerplay?.to ?? Math.max(1, Math.round(live.overs_per_innings * 0.3));
    return planBall(ball, { squad: squads?.[ball.batting_team], bowlers: squads?.[ball.bowling_team], powerplay: ball.over_number <= first });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ball?.seq, ball?.detail_level, live?.id, squads]);

  const onEvent = useCallback((kind: 'release' | 'contact' | 'result', p: Plan) => {
    const b = p.ball;
    if (kind === 'contact' && p.angle != null) stadiumSfx.playBatCrack(b.runs_bat === 6 ? 'six' : b.runs_bat === 4 ? 'four' : 'soft');
    if (kind === 'result') {
      setShown(b);
      window.dispatchEvent(new CustomEvent('kb:result', { detail: b }));
      if (b.is_wicket || b.runs_bat >= 4 || b.extra_type === 'noball') setCall({ id: Date.now(), ball: b });
      if (b.is_wicket) { if (b.wicket_type === 'bowled') stadiumSfx.playWicketRattle(); else stadiumSfx.playCrowdRoar('wicket'); }
      else if (b.runs_bat >= 4) stadiumSfx.playCrowdRoar(b.runs_bat === 6 ? 'six' : 'four');
    }
  }, []);
  const eventRef = useRef(onEvent);
  eventRef.current = onEvent;
  const clockAt = useRef(0);
  const onClock = useCallback((c: { time: number; duration: number; playing: boolean }) => {
    const now = performance.now();
    if (c.playing && now - clockAt.current < 90) return;
    clockAt.current = now;
    setClock({ time: c.time, duration: c.duration, playing: c.playing });
  }, []);

  // ---- build the 3D stage ----
  useEffect(() => {
    if (mode === '2d') return;
    let gone = false;
    let s: Stage | null = null;
    let slow = 0;
    setReady(false);
    void import('../three/stage').then(async ({ Stage }) => {
      if (gone || !canvas.current) return;
      s = await Stage.create(canvas.current, { quality: mode, reducedMotion: reduced, labels: tags.current });
      if (gone) { s.dispose(); return; }
      stage.current = player.current = s;
      s.onClock = onClock;
      s.onEvent = (k, p) => eventRef.current(k, p);
      s.onUserCamera = () => setCamera('free');
      const fit = () => box.current && s!.resize(box.current.clientWidth, box.current.clientHeight);
      const ro = new ResizeObserver(fit);
      ro.observe(box.current!);
      const io = new IntersectionObserver(([e]) => s?.setVisible(e.isIntersecting), { rootMargin: '80px' });
      io.observe(box.current!);
      fit();
      setReady(true);
      (s as unknown as { off: () => void }).off = () => { ro.disconnect(); io.disconnect(); clearInterval(watch); };
      let frames = s.renderer.info.render.frame;
      const watch = window.setInterval(() => {
        const now = s!.renderer.info.render.frame, fps = (now - frames) / 2;
        frames = now;
        if (!s!.clock.playing || document.hidden) return;
        slow = fps < 17 ? slow + 1 : 0;
        if (slow >= 2 && prefs.view === 'auto') { slow = 0; setMode((q) => (q === 'high' ? 'medium' : q === 'medium' ? 'low' : '2d')); }
      }, 2000);
    }).catch((e) => { console.error('3D view failed', e); if (!gone) { setFailed(true); setMode('2d'); } });
    return () => { gone = true; if (s) { (s as unknown as { off?: () => void }).off?.(); s.dispose(); } stage.current = null; player.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, reduced]);

  useEffect(() => { stage.current?.setLook(colours); }, [colours, ready]);
  useEffect(() => { if (ready) stage.current?.setCamera(camera); }, [camera, ready]);
  useEffect(() => { player.current?.setRate(cursor == null ? 1 : rate); }, [rate, cursor, ready]);

  // ---- play the current ball ----
  const played = useRef('');
  const pendingSeek = useRef<number | null>(null);
  useEffect(() => {
    if (!plan || !ready || !player.current) return;
    const key = `${plan.seq}:${replayNonce}:${plan.ball.detail_level}`;
    if (played.current === key) return;
    const first = played.current === '';
    played.current = key;
    if (cursor == null && hold) return;
    const gap = live?.interval_seconds ?? 8;
    const wantSeek = pendingSeek.current;
    pendingSeek.current = null;
    player.current.load(plan, { autoplay: wantSeek == null, budget: wantSeek == null && cursor == null && !first ? (live?.mode === 'live' ? undefined : gap - 0.08) : wantSeek == null && cursor == null ? Math.min(gap, 6) : undefined });
    if (wantSeek != null) { player.current.pause(); player.current.seek(wantSeek); }
    if (first) setShown(plan.ball);
  }, [plan, ready, replayNonce, cursor, live?.interval_seconds, live?.mode, hold]);

  // ---- a reel moves on when its ball is done ----
  useEffect(() => {
    if (!reel || clock.playing || !clock.duration || clock.time < clock.duration - 0.05) return;
    const t = window.setTimeout(m.reelNext, 650);
    return () => clearTimeout(t);
  }, [reel, clock, m.reelNext]);

  // ---- scoreboard: graphics wait for the scene so the board never spoils a wicket early ----
  const board = useMemo(() => {
    if (!ball || !live) return null;
    const revealed = shown?.seq === ball.seq || (cursor != null && clock.time > (plan?.arrive ?? 0));
    const i = m.balls.findIndex((b) => b.seq === ball.seq);
    const before = m.balls[i - 1]?.innings === ball.innings ? m.balls[i - 1] : null;
    const at = revealed ? ball : before;
    return { runs: at?.score_runs ?? 0, wickets: at?.score_wickets ?? 0, overs: at?.overs ?? '0.0', runRate: at?.run_rate ?? 0, revealed };
  }, [ball, live, shown, cursor, clock.time, plan, m.balls]);
  useEffect(() => {
    if (!ball || !board || !live) return;
    const team = teamOf(live, ball.batting_team);
    stage.current?.setScore({ batting: ball.batting_team, score: `${board.runs}/${board.wickets}`, overs: board.overs, color: team.color, line1: `${ball.batsman}  |  ${ball.non_striker}`, line2: `Bowling: ${ball.bowler}` });
  }, [ball, board, live, ready]);

  // ---- keys ----
  useEffect(() => {
    if (ambient) return;
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input,textarea,select,dialog,[role="slider"]') || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'ArrowLeft') { e.preventDefault(); m.step(-1); } else if (e.key === 'ArrowRight') { e.preventDefault(); m.step(1); }
      else if (e.key === 'r') m.cursor == null && ball ? m.select(ball.seq) : player.current?.replay();
      else if (e.key === 'c') setCamera((c) => CAMERAS[(CAMERAS.findIndex((x) => x.id === c) + 1) % CAMERAS.length].id);
      else if (e.key === 'l') m.goLive();
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [ambient, m, ball]);

  const share = async () => {
    if (!ball || !live) return;
    const url = `${location.origin}/m/${m.id}?ball=${ball.seq}`;
    const text = `${ball.display_over}: ${ball.commentary}`;
    try {
      if (navigator.share && matchMedia('(pointer: coarse)').matches) await navigator.share({ title: live.title, text, url });
      else { await navigator.clipboard.writeText(url); toast('Link to this ball copied'); }
    } catch { /* closed the share sheet */ }
  };
  const save = async () => {
    if (!ball) return;
    if (!user) { ask('Sign in to save this ball to your moments.'); return; }
    try { await api.saveMoment(m.id, ball.seq); toast('Saved to your moments'); } catch (e) { toast(e instanceof ApiError ? e.message : 'Could not save it'); }
  };

  // The match page gives the ground every pixel left over; on a phone, and on Home, it has a height of its own
  const height = ambient ? 'h-[40svh] min-h-[290px] sm:h-[44svh] lg:h-[420px]' : 'h-[48svh] min-h-[320px] lg:h-auto lg:min-h-0 lg:flex-1';
  const src = plan ? SOURCE_LABEL[plan.provenance] : null;
  const batTeam = ball && live ? teamOf(live, ball.batting_team) : null;
  const replaying = cursor != null;
  const pct = clock.duration > 0 ? Math.min(100, (clock.time / clock.duration) * 100) : 0;

  return (
    <section aria-label="3D match view" className={`relative bg-[#101b16] ${ambient ? '' : 'flex flex-col lg:min-h-0 lg:flex-1'}`} style={{ ['--bat' as string]: colours.batting, ['--bowl' as string]: colours.bowling }}>
      <div ref={box} className={`relative w-full overflow-hidden ${height}`}>
        {mode === '2d'
          ? <Stage2D aside={ambient} colours={colours} reduced={reduced} onClock={onClock} onEvent={(k, p) => eventRef.current(k, p)} onReady={(p) => { player.current = p; played.current = ''; setReady(true); }} />
          : <canvas key={mode} ref={canvas} className="block h-full w-full touch-pan-y" style={camera === 'free' ? { touchAction: 'none' } : undefined} aria-label={ball ? `3D scene of ball ${ball.display_over}: ${ball.commentary}` : '3D cricket ground'} role="img" />}
        <div ref={tags} className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true" />
        <div className="pointer-events-none absolute inset-x-0 top-0 h-20 bg-gradient-to-b from-[#0b120f]/60 to-transparent" aria-hidden="true" />
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-[#0b120f]/75 to-transparent" aria-hidden="true" />
        {!ready && mode !== '2d' && (
          <div className="absolute inset-0 grid place-items-center bg-[#101916] text-[#f1f4f2]">
            <div className="flex items-center gap-2.5 text-sm font-medium text-[#b3c1b9]"><span className="size-2 rounded-full bg-[#3ed49d]" style={{ animation: 'pulse-dot 1s infinite' }} /><span>Setting up the 3D ground…</span></div>
          </div>
        )}

        {/* Provenance & match mode pills */}
        {plan && live && (
          <div className={`absolute top-3 flex max-w-[75%] flex-col gap-1.5 ${ambient ? 'right-3 items-end' : 'left-3 items-start'}`}>
            <button type="button" disabled={ambient} onClick={() => window.dispatchEvent(new Event('kb:facts'))} className="glass inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-[0.78rem] leading-none font-semibold transition-colors enabled:hover:bg-[#141f1b]" title={src!.text} data-provenance={plan.provenance}>
              <i className="size-2 shrink-0 rounded-full" style={{ background: PROV_DOT[plan.provenance] }} aria-hidden="true" />
              {src!.title}
            </button>
            {!ambient && <span className="glass rounded-full px-2.5 py-0.5"><ModeTag match={live} plain /></span>}
          </div>
        )}

        {/* The big call: four, six, wicket */}
        {call && (
          <div key={call.id} className="call pointer-events-none absolute bottom-24 left-3 sm:bottom-28" onAnimationEnd={() => setCall(null)}>
            <div className="rounded-xl px-5 py-3 shadow-2xl" style={{ background: call.ball.is_wicket ? '#be2632' : call.ball.runs_bat === 6 ? '#0e6245' : call.ball.runs_bat === 4 ? '#1b5da8' : '#101916', color: '#fff' }}>
              <span className="num block text-5xl leading-none sm:text-6xl">{call.ball.is_wicket ? 'Wicket' : call.ball.runs_bat === 6 ? 'Six' : call.ball.runs_bat === 4 ? 'Four' : 'No-ball'}</span>
              <span className="mt-1 block text-sm font-semibold opacity-95">{call.ball.is_wicket ? `${call.ball.dismissed_player} is out` : call.ball.runs_bat >= 4 ? call.ball.batsman : 'Free hit next'}</span>
            </div>
          </div>
        )}
        {children}

        {/* Top-right camera & audio bar */}
        {!ambient && (
          <div className="absolute top-3 right-3 flex flex-col items-end gap-2">
            <div className="glass flex rounded-xl p-0.5">
              <button type="button" className="icon-btn !size-9 !text-white hover:!bg-white/10" aria-expanded={cameraOpen} aria-label="Camera" title="Camera (C)" onClick={() => setCameraOpen((o) => !o)}><Camera size={17} /></button>
              <button type="button" className="icon-btn !size-9 !text-white hover:!bg-white/10" aria-pressed={prefs.sound} aria-label={prefs.sound ? 'Mute stadium sound' : 'Turn on stadium sound'} title="Stadium sound" onClick={() => setPrefs({ sound: !prefs.sound })}>{prefs.sound ? <Volume2 size={17} /> : <VolumeX size={17} />}</button>
              <button type="button" className="icon-btn !hidden !size-9 !text-white hover:!bg-white/10 sm:!inline-grid" aria-label="Full screen" title="Full screen" onClick={() => { if (document.fullscreenElement) void document.exitFullscreen(); else void box.current?.requestFullscreen?.(); }}><Maximize2 size={16} /></button>
            </div>
            {cameraOpen && (
              <div className="glass w-60 rounded-xl p-2" role="group" aria-label="Camera">
                {mode === '2d' ? <p className="px-2.5 py-2 text-xs">Cameras need the 3D view. {failed ? "This browser couldn't start it." : 'Turn it on in Profile, under display.'}</p> : (<>
                  {CAMERAS.map((c) => (
                    <button key={c.id} type="button" aria-pressed={camera === c.id} onClick={() => { setCamera(c.id); if (c.id !== 'free') setCameraOpen(false); }} className={`flex min-h-9 w-full items-center justify-between rounded-lg px-2.5 text-left text-xs font-semibold transition-colors ${camera === c.id ? 'bg-[#3ed49d] text-[#0d1210]' : 'hover:bg-white/10'}`}>
                      <span>{c.label}</span>
                      {camera === c.id && <Check size={14} aria-hidden />}
                    </button>
                  ))}
                  <div className="mt-1.5 flex items-center border-t border-white/15 pt-1.5">
                    <button type="button" className="icon-btn !size-8 !text-white hover:!bg-white/10" aria-label="Zoom in" onClick={() => stage.current?.zoomBy(0.8)}><Plus size={16} /></button>
                    <button type="button" className="icon-btn !size-8 !text-white hover:!bg-white/10" aria-label="Zoom out" onClick={() => stage.current?.zoomBy(1.25)}><Minus size={16} /></button>
                    <button type="button" className="ml-auto inline-flex min-h-8 items-center gap-1 rounded-lg px-2 text-xs font-semibold hover:bg-white/10" onClick={() => { stage.current?.resetCamera(); }}><Undo2 size={14} /> Reset</button>
                  </div>
                </>)}
              </div>
            )}
          </div>
        )}

        {/* Broadcast scorebug — crisp bottom overlay */}
        {ball && live && board && batTeam && (
          <div className={`absolute bottom-3 left-3 flex max-w-[calc(100%-1.5rem)] items-stretch overflow-hidden rounded-xl border border-white/15 bg-[#101916]/92 text-white shadow-xl backdrop-blur-md ${ambient ? 'right-3 sm:right-auto' : ''}`} aria-live="off">
            <div className="flex shrink-0 items-center gap-2 px-3 py-2" style={{ background: batTeam.color, color: inkOn(batTeam.color) }}>
              <span className="text-xs font-bold tracking-wide">{batTeam.short}</span>
              <span className="num text-3xl leading-none sm:text-[2.2rem]">{board.runs}/{board.wickets}</span>
              <span className="tnum text-sm font-semibold opacity-95">{board.overs}</span>
            </div>
            <div className="min-w-0 self-center px-3 py-1.5 leading-snug">
              <p className="truncate text-xs sm:text-sm"><b>{ball.batsman}</b><span className="text-[#b3c1b9]"> facing {ball.bowler}</span></p>
              <p className="truncate text-[0.74rem] text-[#9eb0a6]">{ball.display_over}{board.revealed ? `, ${ball.is_wicket ? outcome(ball) : outcome(ball).toLowerCase()}` : ', in play'}{board.runRate > 0 && <span className="hidden sm:inline"> · {board.runRate.toFixed(2)} rpo</span>}</p>
            </div>
            {view?.runs_needed != null && view.status === 'live' && (cursor == null ? board.revealed : view !== live) && (
              <div className="hidden shrink-0 self-center border-l border-white/15 px-3.5 text-right leading-tight xl:block">
                <p className="text-xs font-bold text-[#e8ba55]">{plural(view.runs_needed, 'run')} to win</p>
                <p className="text-[0.7rem] text-[#9eb0a6]">from {plural(view.balls_remaining, 'ball')}</p>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Transport & replay control strip */}
      {!ambient && (
        <div className="bg-panel border-line border-b">
          <div className="relative flex flex-wrap items-center gap-x-0.5 gap-y-1.5 px-2 py-1.5 sm:gap-x-1 sm:px-4">
            <button type="button" className="icon-btn max-sm:!size-9" aria-label="Previous ball" title="Previous ball (left arrow)" onClick={() => m.step(-1)}><ChevronLeft size={20} /></button>
            <button
              type="button"
              className="bg-accent-fill hover:bg-[var(--accent-hi)] grid size-10 shrink-0 place-items-center rounded-full text-white transition-colors"
              aria-label={clock.playing ? 'Pause' : 'Play'}
              onClick={() => { if (clock.playing) { player.current?.pause(); if (!replaying) setHold(true); } else { if (!replaying && ball && hold) { setHold(false); m.goLive(); } player.current?.play(); } }}
            >
              {clock.playing ? <Pause size={17} fill="currentColor" /> : <Play size={17} fill="currentColor" className="ml-0.5" />}
            </button>
            <button type="button" className="icon-btn max-sm:!size-9" aria-label="Next ball" title="Next ball (right arrow)" onClick={() => m.step(1)} disabled={!replaying}><ChevronRight size={20} /></button>
            <button type="button" className="icon-btn max-sm:!size-9" aria-label="Replay this ball" title="Replay (R)" onClick={() => (replaying || !ball ? player.current?.replay() : m.select(ball.seq))}><RotateCcw size={16} /></button>
            <input
              type="range"
              min={0}
              max={Math.max(0.1, clock.duration)}
              step={0.02}
              value={Math.min(clock.time, clock.duration)}
              style={{ ['--pct' as string]: `${pct}%` }}
              aria-label="Position in this ball"
              aria-valuetext={`${clock.time.toFixed(1)} of ${clock.duration.toFixed(1)} seconds`}
              onChange={(e) => { const at = Number(e.target.value); if (!replaying && ball) { pendingSeek.current = at; m.select(ball.seq); } else { player.current?.pause(); player.current?.seek(at); } }}
              className="kb-range mx-1 h-8 min-w-14 flex-1 sm:mx-2 sm:min-w-24"
            />
            {replaying && (
              <label className="text-soft flex items-center gap-1.5 text-sm">
                <span className="sr-only">Replay speed</span>
                <select value={rate} onChange={(e) => setRate(Number(e.target.value))} className="field !min-h-8.5 !w-auto !px-2 !text-xs">
                  <option value={0.25}>¼×</option>
                  <option value={0.5}>½×</option>
                  <option value={1}>1×</option>
                </select>
              </label>
            )}
            <div className="relative">
              <button type="button" className="icon-btn max-sm:!size-9" aria-expanded={reactOpen} aria-label="Send live reaction" title="Send live reaction" onClick={() => setReactOpen((v) => !v)}><SmilePlus size={17} /></button>
              {reactOpen && (
                <div className="panel absolute right-0 bottom-11 z-30 flex gap-1 p-1.5 shadow-xl" role="group" aria-label="Quick reactions">
                  {QUICK_EMOJIS.map((em) => (
                    <button key={em} type="button" disabled={m.status !== 'live'} onClick={() => { m.react(em); setReactOpen(false); }} className="hover:bg-raised grid size-9 place-items-center rounded-lg text-lg transition-transform hover:scale-110 active:scale-95 disabled:opacity-40" aria-label={`React ${em}`}>{em}</button>
                  ))}
                </div>
              )}
            </div>
            <button type="button" className="icon-btn max-sm:!size-9" aria-label="Save this ball" title="Save to moments" onClick={save}><Bookmark size={17} /></button>
            <button type="button" className="icon-btn max-sm:!size-9" aria-label="Share this ball" title="Copy a link to this ball" onClick={share}><Share2 size={17} /></button>
            {replaying || hold ? (
              <button type="button" className="btn btn-main btn-small ml-auto" onClick={() => { setHold(false); m.goLive(); }}>
                <SkipForward size={14} /> {live?.status === 'live' ? 'Back to live' : 'Latest ball'}
              </button>
            ) : (
              <span className="text-soft ml-auto inline-flex items-center gap-2 px-2 text-xs font-semibold">
                <span className={`live-dot ${m.status === 'live' ? 'live-dot--ok' : ''}`} />
                <span className="hidden sm:inline">{m.status === 'live' ? (m.rtt != null ? `Live · ${Math.round(m.rtt)} ms` : 'Following live') : m.status === 'offline' ? 'Offline' : 'Reconnecting'}</span>
                <span className="sr-only sm:hidden">Following live</span>
              </span>
            )}
          </div>
          {reel && (
            <p className="border-line bg-willow-wash text-willow border-t px-4 py-2 text-center text-sm">
              <b>{reel.title}</b>: {reel.index + 1} of {reel.seqs.length}. {ball && `${ball.display_over}, ${outcome(ball)}`}
              <button type="button" className="text-accent ml-2 font-semibold underline" onClick={m.goLive}>Stop</button>
            </p>
          )}
        </div>
      )}
      <p className="sr-only" role="status">{shown && board?.revealed ? `${surname(shown.batsman)}: ${outcome(shown)}. ${shown.batting_team} ${shown.score_runs} for ${shown.score_wickets}.` : ''}</p>
    </section>
  );
};
