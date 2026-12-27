/** The same reconstruction plan drawn flat, for phones and browsers that should not run the 3D ground. */
import React, { useEffect, useRef } from 'react';
import { ROPE, STRIKER, STUMPS_Z } from '../three/field';
import { batterAt, fielderAt, type Plan } from '../three/recon';

export interface Player2D { load: (p: Plan, o: { autoplay: boolean; budget?: number }) => void; play: () => void; pause: () => void; replay: () => void; seek: (t: number) => void; setRate: (r: number) => void; holdAt: (t: number | null) => void; swap: (p: Plan) => void }
interface Props { aside?: boolean; colours: { batting: string; bowling: string }; reduced: boolean; onReady: (p: Player2D) => void; onClock: (c: { time: number; duration: number; playing: boolean; plan: Plan | null }) => void; onEvent: (k: 'release' | 'contact' | 'result', p: Plan) => void }

export const Stage2D: React.FC<Props> = ({ colours, reduced, onReady, onClock, onEvent }) => {
  const canvas = useRef<HTMLCanvasElement>(null);
  const look = useRef(colours);
  look.current = colours;
  const call = useRef({ onClock, onEvent });
  call.current = { onClock, onEvent };

  useEffect(() => {
    const el = canvas.current!;
    const c = el.getContext('2d')!;
    let plan: Plan | null = null, t = 0, playing = false, rate = 1, tail = 1, to = 1, raf = 0, last = 0, hold: number | null = null;
    let fired = { release: false, contact: false, result: false };
    const tell = () => call.current.onClock({ time: t, duration: plan?.end ?? 0, playing, plan });
    const fire = (k: keyof typeof fired) => { if (plan && !fired[k]) { fired[k] = true; call.current.onEvent(k, plan); } };

    const draw = () => {
      const dpr = Math.min(2, devicePixelRatio || 1), w = el.clientWidth, h = el.clientHeight;
      if (!w || !h) return;
      if (el.width !== Math.round(w * dpr)) { el.width = Math.round(w * dpr); el.height = Math.round(h * dpr); }
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      // batter at the top, off side of a right-hander on the left: the same way round as the 3D view
      // Always center the oval cleanly inside its framed viewport
      const top = 12, tall = h - 24, mid = top + tall / 2, s = Math.min((w - 28) / (ROPE.x * 2), tall / (ROPE.z * 2));
      const cx = w / 2;
      const X = (x: number) => cx - x * s, Y = (z: number) => mid - z * s;
      c.fillStyle = '#101b16'; c.fillRect(0, 0, w, h);
      c.save();
      c.beginPath(); c.ellipse(cx, mid, ROPE.x * s, ROPE.z * s, 0, 0, 7); c.fillStyle = '#3f8a45'; c.fill(); c.clip();
      for (let i = -11; i < 11; i += 2) { c.fillStyle = 'rgba(255,255,255,.055)'; c.fillRect(cx + i * 7 * s, 0, 7 * s, h); }
      c.restore();
      c.strokeStyle = '#f4efe0'; c.lineWidth = 2.5; c.beginPath(); c.ellipse(cx, mid, ROPE.x * s, ROPE.z * s, 0, 0, 7); c.stroke();
      c.setLineDash([5, 5]); c.lineWidth = 1; c.strokeStyle = 'rgba(255,255,255,.55)'; c.beginPath(); c.roundRect(X(27.4), Y(STUMPS_Z + 27.4), 54.8 * s, (STUMPS_Z * 2 + 54.8) * s, 27.4 * s); c.stroke(); c.setLineDash([]);
      c.fillStyle = '#d6bd87'; c.fillRect(X(1.9), Y(12), 3.8 * s, 24 * s);
      if (!plan) return;
      if (plan.angle != null && t > plan.contact) {
        const p = plan.position(Math.min(t, plan.arrive));
        const colour = plan.ball.is_wicket ? '#ff8168' : plan.ball.runs_bat === 6 ? '#ffd36e' : plan.ball.runs_bat === 4 ? '#8accff' : '#fff';
        if (plan.provenance === 'estimated') {
          const r = Math.hypot(plan.land.x - STRIKER.x, plan.land.z - STRIKER.z) * s, a = Math.atan2(-(plan.land.z - STRIKER.z), -(plan.land.x - STRIKER.x));
          c.fillStyle = colour; c.globalAlpha = 0.13; c.beginPath(); c.moveTo(X(STRIKER.x), Y(STRIKER.z)); c.arc(X(STRIKER.x), Y(STRIKER.z), r, a - 0.24, a + 0.24); c.fill(); c.globalAlpha = 1; c.setLineDash([7, 6]);
        }
        c.strokeStyle = colour; c.lineWidth = 2.5; c.beginPath(); c.moveTo(X(STRIKER.x), Y(STRIKER.z)); c.lineTo(X(p.x), Y(p.z)); c.stroke(); c.setLineDash([]);
      }
      const man = (x: number, z: number, colour: string, name?: string | null) => {
        c.beginPath(); c.arc(X(x), Y(z), 6.5, 0, 7); c.fillStyle = colour; c.fill(); c.lineWidth = 1.5; c.strokeStyle = '#fff'; c.stroke();
        if (name) { c.font = '600 12px "Anek Latin Variable", sans-serif'; c.textAlign = 'center'; c.lineWidth = 3; c.strokeStyle = 'rgba(8,20,14,.85)'; c.strokeText(name, X(x), Y(z) - 11); c.fillStyle = '#fff'; c.fillText(name, X(x), Y(z) - 11); }
      };
      plan.fielders.forEach((f, i) => { const p = fielderAt(plan!, i, t); man(p.x, i === 1 && t < plan!.release ? -10 - (plan!.release - t) * 7 : p.z, look.current.bowling, i === 1 && t < plan!.contact ? f.name : i === plan!.collector && plan!.ball.is_wicket && t > plan!.arrive ? f.name : null); });
      const a = batterAt(plan, 0, t), b = batterAt(plan, 1, t);
      man(b.x - 1.2, b.z, look.current.batting);
      man(a.x - 1.2, a.z, look.current.batting, t < plan.contact + 0.6 ? plan.ball.batsman : null);
      const ball = plan.position(t), up = 1 + Math.min(1.6, ball.y / 14);
      if (t > plan.release && !(plan.ball.runs_bat === 6 && t > plan.arrive + 0.2)) { c.beginPath(); c.arc(X(ball.x), Y(ball.z), 4 * up, 0, 7); c.fillStyle = '#fff'; c.fill(); c.lineWidth = 1; c.strokeStyle = '#0006'; c.stroke(); }
    };
    const frame = (now: number) => {
      raf = 0;
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      if (playing && plan) {
        t += dt * rate * (t > plan.contact ? tail : 1);
        if (hold != null && t > hold) t = hold;
        if (t >= plan.release) fire('release');
        if (t >= plan.contact) fire('contact');
        if (t >= Math.min(plan.arrive, to)) fire('result');
        if (t >= to) { t = to; playing = false; }
        tell();
      }
      draw();
      if (playing) go();
    };
    const go = () => { if (!raf) { last = performance.now(); raf = requestAnimationFrame(frame); } };
    const restart = () => { fired = { release: false, contact: false, result: false }; tail = 1; to = plan!.end; t = 0; };
    onReady({
      load: (p, o) => {
        plan = p; hold = null; restart();
        if (o.budget) { t = Math.max(0, p.release - 0.45); const room = Math.max(0.7, o.budget - (p.contact - t) - 0.2); tail = Math.min(2.6, Math.max(1, (p.end - p.contact) / room)); to = Math.min(p.end, p.contact + room * tail); }
        playing = o.autoplay && !reduced;
        if (o.autoplay && reduced) { t = p.arrive + 0.3; fire('result'); }
        tell(); go();
      },
      play: () => { if (plan) { if (t >= to - 0.01) restart(); playing = true; tell(); go(); } },
      pause: () => { playing = false; tell(); },
      replay: () => { if (plan) { restart(); playing = true; tell(); go(); } },
      seek: (x) => { if (plan) { to = plan.end; t = Math.max(0, Math.min(plan.end, x)); playing = false; tell(); go(); } },
      setRate: (r) => { rate = r; },
      holdAt: (x) => { hold = x; },
      swap: (p) => { if (!plan) return; t = t - plan.contact + p.contact; plan = p; to = p.end; tail = 1; fired.contact = fired.result = false; playing = true; go(); },
    });
    const ro = new ResizeObserver(() => draw());
    ro.observe(el);
    draw();
    return () => { ro.disconnect(); cancelAnimationFrame(raf); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reduced]);
  return <canvas ref={canvas} className="block h-full w-full" role="img" aria-label="Top-down drawing of the ball being played" />;
};
