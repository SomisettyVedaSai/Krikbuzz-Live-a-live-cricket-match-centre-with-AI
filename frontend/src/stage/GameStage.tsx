/** The ground, for Super Over. Same players and physics as the match view, driven by the game instead of a match. */
import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { usePrefs } from '../lib/prefs';
import type { Plan } from '../three/recon';
import type { Clock, Stage } from '../three/stage';
import { probe } from './MatchStage';
import { Stage2D, type Player2D } from './Stage2D';

export type Player = Pick<Player2D, 'load' | 'play' | 'setRate' | 'holdAt' | 'swap'>;
interface Props { onClock: (c: Clock) => void; onEvent: (k: 'release' | 'contact' | 'result', p: Plan) => void; onReady: () => void; score: { batting: string; score: string; overs: string; line1: string; line2: string } }
const KIT = { batting: '#2a4bea', bowling: '#e8364f' };

export const GameStage = forwardRef<Player, Props>(({ onClock, onEvent, onReady, score }, ref) => {
  const prefs = usePrefs();
  const [mode, setMode] = useState(prefs.view === 'auto' ? probe() : prefs.view);
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const tags = useRef<HTMLDivElement>(null);
  const player = useRef<Stage | Player2D | null>(null);
  const stage = useRef<Stage | null>(null);
  const calls = useRef({ onClock, onEvent, onReady });
  calls.current = { onClock, onEvent, onReady };
  const [ready, setReady] = useState(false);

  useImperativeHandle(ref, () => ({
    load: (p, o) => player.current?.load(p, o), play: () => player.current?.play(), setRate: (r) => player.current?.setRate(r),
    holdAt: (t) => player.current?.holdAt(t), swap: (p) => player.current?.swap(p),
  }), []);

  useEffect(() => {
    if (mode === '2d') return;
    let gone = false, s: Stage | null = null, stop = () => {};
    void import('../three/stage').then(async ({ Stage: S }) => {
      if (!canvas.current) return;
      // Someone who asks to face a ball needs to see it move, so this view plays even with reduced motion on
      s = await S.create(canvas.current, { quality: mode, reducedMotion: false, labels: tags.current });
      if (gone) { s.dispose(); return; }
      stage.current = player.current = s;
      s.onClock = (c) => calls.current.onClock(c);
      s.onEvent = (k, p) => calls.current.onEvent(k, p);
      s.setLook(KIT);
      s.setCamera('bat');
      const fit = () => box.current && s!.resize(box.current.clientWidth, box.current.clientHeight);
      const ro = new ResizeObserver(fit);
      ro.observe(box.current!);
      stop = () => ro.disconnect();
      fit();
      setReady(true);
      calls.current.onReady();
    }).catch((e) => { console.error('3D view failed', e); if (!gone) setMode('2d'); });
    return () => { gone = true; stop(); s?.dispose(); stage.current = null; player.current = null; };
  }, [mode]);
  useEffect(() => { stage.current?.setScore({ ...score, color: KIT.batting }); }, [score, ready]);
  const clock2d = useCallback((c: Clock) => calls.current.onClock(c), []);

  return (
    <div ref={box} className="absolute inset-0 overflow-hidden bg-[#101916]">
      {mode === '2d'
        ? <Stage2D colours={KIT} reduced={false} onClock={clock2d} onEvent={(k, p) => calls.current.onEvent(k, p)} onReady={(p) => { player.current = p; setReady(true); calls.current.onReady(); }} />
        : <canvas ref={canvas} className="pointer-events-none block h-full w-full" role="img" aria-label="The ground, seen from over the batter's shoulder" />}
      <div ref={tags} className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true" />
    </div>
  );
});
GameStage.displayName = 'GameStage';
