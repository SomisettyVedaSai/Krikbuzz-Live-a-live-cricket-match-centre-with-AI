/** Super Over plays the server's result on the same ground as real matches. What you see has to be what was scored. */
import { describe, expect, it } from 'vitest';
import { planDelivery, shareText, shotFor } from '../src/lib/superover';
import type { SuperOverBall, SuperOverDelivery, SuperOverGame } from '../src/types';

const field = [['Point', 84, 0.44], ['Cover', 118, 0.4], ['Mid-off', 158, 0.38], ['Mid-on', 204, 0.38], ['Square leg', 272, 0.42], ['Deep midwicket', 240, 0.93], ['Fine leg', 326, 0.92], ['Long-on', 192, 0.93], ['Third man', 40, 0.92]].map(([name, angle, frac]) => ({ name, angle, frac })) as SuperOverDelivery['field'];
const d: SuperOverDelivery = { ball: 1, bowler: 'Neil Cardew', kind: 'pace', arm: 'L', speed: 122, line: 0.1, length: 0.4, hint: '', field };
const r = (x: Partial<SuperOverBall>): SuperOverBall => ({ ball: 1, runs: 0, wicket: null, fielder: null, angle: null, distance: null, shot: 'leave', timing: 'good', offset_ms: 0, text: '', ...x });

describe('Super Over', () => {
  it('keeps the ball where it was when the result arrives', () => {
    const before = planDelivery(d);
    for (const x of [r({ runs: 4, angle: 100, distance: 1, shot: 'square cut' }), r({ runs: 6, angle: 215, distance: 1.1, shot: 'lofted drive' }), r({ wicket: 'caught', fielder: 'Long-on', angle: 192, distance: 0.93, shot: 'lofted drive' }), r({ wicket: 'bowled' }), r({})]) {
      const after = planDelivery(d, x);
      const a = before.position(before.contact), b = after.position(after.contact);
      expect(Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)).toBeLessThan(1.3); // less than a stride, hidden by the swing
      expect(Math.abs(before.contact - after.contact)).toBeLessThan(0.05);
      expect(after.release).toBe(before.release);
    }
  });
  it('puts fielders where the map shows them, and the catch in the right hands', () => {
    const p = planDelivery(d, r({ wicket: 'caught', fielder: 'Long-on', angle: 192, distance: 0.93, shot: 'lofted drive' }));
    expect(p.fielders.slice(2).map((f) => f.slot)).toEqual(field.map((f) => f.name));
    expect(p.fielders[p.collector].slot).toBe('Long-on');
    expect(planDelivery(d, r({ wicket: 'bowled' })).stumpsBroken?.end).toBe('striker');
  });
  it('sends a six over the rope and in the direction it was hit', () => {
    const p = planDelivery(d, r({ runs: 6, angle: 215, distance: 1.15, shot: 'lofted drive' }));
    const end = p.position(p.arrive);
    expect(Math.hypot(end.x / 66, end.z / 71)).toBeGreaterThan(1);
    expect(end.x).toBeLessThan(0); // leg side of a right-hander
  });
  it('names a shot for every direction and shares without giving the answer away', () => {
    for (let a = 0; a < 360; a += 5) for (const up of [true, false]) expect(shotFor(a, up)).toBeTruthy();
    const g = { mode: 'daily', day: '2026-12-26', runs: 10, wickets: 1, target: 15, balls: [r({ runs: 4 }), r({ runs: 6 }), r({ wicket: 'bowled' })] } as SuperOverGame;
    expect(shareText(g, 'https://x.test')).toContain('🟦🟨🟥');
  });
});
