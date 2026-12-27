/** The 3D scene must agree with the ball record, and must say what it made up. */
import { describe, expect, it } from 'vitest';
import { ROPE, STRIKER, STUMPS_Z, pointAt, regionName, ropeDistance } from '../src/three/field';
import { batterAt, fielderAt, planBall } from '../src/three/recon';
import type { BallEvent, SquadPlayer } from '../src/types';

const player = (name: string, x: Partial<SquadPlayer> = {}): SquadPlayer => ({ name, full_name: name, role: 'bat', bat_hand: 'R', bowl_arm: 'R', bowl_kind: 'pace', bowl_style: null, ...x });
const bats = [player('V Kohli'), player('RR Pant', { bat_hand: 'L' })];
const bowls = [player('TA Boult', { bowl_arm: 'L' }), player('IS Sodhi', { bowl_kind: 'spin' })];
const ball = (x: Partial<BallEvent> = {}): BallEvent => ({
  id: 1, match_id: 'm', seq: 5, loop_number: 1, innings: 1, over_number: 4, ball_in_over: 2, display_over: '3.2', is_legal: true, batting_team: 'India', bowling_team: 'New Zealand',
  batsman: 'V Kohli', non_striker: 'SS Iyer', bowler: 'TA Boult', runs_bat: 0, extras: 0, extra_type: null, wides: 0, noballs: 0, byes: 0, legbyes: 0, is_free_hit: false, next_striker: null, next_non_striker: null,
  detail_level: 'estimated', tracking: null, total_runs: 0, is_wicket: false, wicket_type: null, dismissed_player: null, fielder: null, ball_speed_kph: null, shot_type: null, shot_region: null, shot_angle: null,
  shot_distance: null, pitch_x: null, pitch_y: null, commentary: '', commentary_provider: 'instant', commentary_ready: true, turning_point: false, score_runs: 0, score_wickets: 0, legal_balls_total: 20, overs: '3.2', run_rate: 6,
  win_prob_a: 50, timestamp: null, badge: '', ...x,
});
const plan = (x: Partial<BallEvent> = {}) => planBall(ball(x), { squad: bats, bowlers: bowls, powerplay: false });
const finite = (p: { x: number; y: number; z: number }) => [p.x, p.y, p.z].every(Number.isFinite);
const every = (...sets: Array<Array<Partial<BallEvent>>>) => sets.reduce<Array<Partial<BallEvent>>>((a, s) => a.flatMap((x) => s.map((y) => ({ ...x, ...y }))), [{}]);

const RUNS = [0, 1, 2, 3, 4, 5, 6].map((n) => ({ runs_bat: n, total_runs: n }));
const EXTRAS: Array<Partial<BallEvent>> = [
  { extra_type: 'wide', wides: 1, extras: 1, total_runs: 1, is_legal: false }, { extra_type: 'wide', wides: 5, extras: 5, total_runs: 5, is_legal: false }, { extra_type: 'noball', noballs: 1, extras: 1, total_runs: 1, is_legal: false },
  { extra_type: 'noball', noballs: 1, extras: 1, runs_bat: 6, total_runs: 7, is_legal: false }, { extra_type: 'bye', byes: 2, extras: 2, total_runs: 2 }, { extra_type: 'legbye', legbyes: 4, extras: 4, total_runs: 4 },
];
const WICKETS: Array<Partial<BallEvent>> = ['bowled', 'caught', 'lbw', 'runout', 'stumped', 'hit wicket'].map((w) => ({ is_wicket: true, wicket_type: w, dismissed_player: 'V Kohli', fielder: ['caught', 'runout', 'stumped'].includes(w) ? 'GD Phillips' : null }));
const PEOPLE = [{ batsman: 'V Kohli' }, { batsman: 'RR Pant' }, { batsman: 'Nobody Known' }].flatMap((b) => [{ ...b, bowler: 'TA Boult' }, { ...b, bowler: 'IS Sodhi' }]);
const SHOTS: Array<Partial<BallEvent>> = [{}, { detail_level: 'event', shot_type: 'cover drive', shot_region: 'cover', shot_angle: 118, shot_distance: 0.8, pitch_x: 0.1, pitch_y: 0.6, ball_speed_kph: 138 }];
const ALL = every([...RUNS, ...EXTRAS, ...WICKETS], PEOPLE, SHOTS, [{ seq: 5 }, { seq: 6 }, { seq: 7 }]);

describe('every kind of ball', () => {
  it(`plans all ${ALL.length} combinations without a broken number or a backwards clock`, () => {
    for (const x of ALL) {
      const p = plan(x), at = JSON.stringify(x);
      expect(p.release < p.bounce + 1e-6 && p.release < p.contact && p.contact <= p.arrive + 1e-6 && p.arrive <= p.end, at).toBe(true);
      for (let t = 0; t <= p.end; t += p.end / 40) {
        expect(finite(p.position(t)), at).toBe(true);
        expect(p.position(t).y, at).toBeGreaterThan(-0.01);
        for (let i = 0; i < p.fielders.length; i++) { const f = fielderAt(p, i, t); expect(Number.isFinite(f.x + f.z + f.yaw), at).toBe(true); }
      }
      expect(p.fielders.length).toBe(11);
      expect(p.fielders.filter((f) => f.role === 'bowler').map((f) => f.name)).toEqual([p.ball.bowler]);
    }
  });
  it('does not teleport the ball', () => {
    for (const x of ALL) {
      const p = plan(x);
      let was = p.position(p.release);
      for (let t = p.release; t <= p.end; t += 0.01) { const now = p.position(t); expect(Math.hypot(now.x - was.x, now.y - was.y, now.z - was.z), `${JSON.stringify(x)} at ${t}`).toBeLessThan(0.9); was = now; }
    }
  });
});

describe('the result on screen is the result in the record', () => {
  const beyond = (p: ReturnType<typeof plan>) => (p.land.x / ROPE.x) ** 2 + (p.land.z / ROPE.z) ** 2;
  it('a six clears the rope in the air, a four reaches it along the ground, and others stay inside', () => {
    for (const x of every(PEOPLE, SHOTS)) {
      const six = plan({ ...x, runs_bat: 6, total_runs: 6 });
      expect(beyond(six)).toBeGreaterThan(1);
      let crossed = -1;
      for (let t = six.contact; t < six.end; t += 0.01) { const q = six.position(t); if ((q.x / ROPE.x) ** 2 + (q.z / ROPE.z) ** 2 >= 1) { crossed = q.y; break; } }
      expect(crossed).toBeGreaterThan(0.5);
      const four = plan({ ...x, runs_bat: 4, total_runs: 4 });
      expect(beyond(four)).toBeGreaterThan(0.93);
      expect(four.position(four.arrive).y).toBeLessThan(1);
      const two = plan({ ...x, runs_bat: 2, total_runs: 2 });
      expect(beyond(two)).toBeLessThan(1);
    }
  });
  it('batters run as many as were scored, and none for a boundary', () => {
    for (const n of [0, 1, 2, 3]) expect(plan({ runs_bat: n, total_runs: n }).runs).toBe(n);
    expect(plan({ runs_bat: 4, total_runs: 4 }).runs).toBeLessThanOrEqual(1);
    const one = plan({ runs_bat: 1, total_runs: 1 });
    expect(Math.sign(batterAt(one, 0, 0).z)).toBe(1);
    expect(Math.sign(batterAt(one, 0, one.end).z)).toBe(-1);
  });
  it('the stumps break when they should and only then', () => {
    expect(plan(WICKETS[0]).stumpsBroken?.end).toBe('striker');
    expect(plan(WICKETS[4]).stumpsBroken?.end).toBe('striker');
    expect(plan(WICKETS[3]).stumpsBroken).not.toBeNull();
    expect(plan(WICKETS[1]).stumpsBroken).toBeNull();
    expect(plan(WICKETS[2]).stumpsBroken).toBeNull();
    expect(plan({ runs_bat: 4, total_runs: 4 }).stumpsBroken).toBeNull();
    const p = plan(WICKETS[0]).position(plan(WICKETS[0]).stumpsBroken!.t);
    expect(Math.abs(p.z - STUMPS_Z)).toBeLessThan(0.6);
    expect(Math.abs(p.x)).toBeLessThan(0.2);
  });
  it('the named fielder takes the catch', () => {
    const p = plan(WICKETS[1]);
    expect(p.fielders[p.collector].name).toBe('GD Phillips');
    const f = fielderAt(p, p.collector, p.arrive), b = p.position(p.arrive);
    expect(Math.hypot(f.x - b.x, f.z - b.z)).toBeLessThan(1.8);
  });
});

describe('honesty', () => {
  it('a ball without tracking is never called tracked', () => {
    for (const x of ALL) expect(plan(x).provenance).not.toBe('tracked');
    expect(plan({ detail_level: 'tracked' }).provenance).not.toBe('tracked'); // the label needs the coordinates, not just the flag
  });
  it('lists direction and speed as estimated when the source has neither', () => {
    const p = plan({ runs_bat: 4, total_runs: 4 });
    expect(p.provenance).toBe('estimated');
    expect(p.estimated.join(' ')).toMatch(/direction/i);
    expect(p.estimated.join(' ')).toMatch(/speed/i);
    expect(p.known.join(' ')).not.toMatch(/direction|speed/i);
  });
  it('moves them to known when the source has them', () => {
    const p = plan({ runs_bat: 4, total_runs: 4, ...SHOTS[1] });
    expect(p.provenance).toBe('event');
    expect(p.estimated.join(' ')).not.toMatch(/direction of the shot/i);
  });
  it('follows supplied tracking exactly', () => {
    const path = [[0, 0.4, 2.2, -8.9], [0.3, 0.2, 0.1, 3], [0.45, 0.1, 0.8, 8.8], [1.5, 20, 3, 20], [2.6, 45, 0.1, 30]];
    const p = plan({ runs_bat: 2, total_runs: 2, detail_level: 'tracked', tracking: { source: 'Rig', ball: path, players: {} } });
    expect(p.provenance).toBe('tracked');
    for (const [t, x, , z] of path) { const q = p.position(p.release + t); expect(Math.hypot(q.x - x, q.z - z)).toBeLessThan(0.05); }
  });
  it('draws the same ball the same way every time', () => {
    for (const x of ALL.slice(0, 60)) { const a = plan(x), b = plan(x); expect(a.position(a.arrive)).toEqual(b.position(b.arrive)); }
  });
});

describe('the ground', () => {
  it('mirrors the off side for a left-hander', () => {
    const right = pointAt(120, 0.5, 1), left = pointAt(120, 0.5, -1);
    expect(right.x).toBeGreaterThan(0);
    expect(left.x).toBeCloseTo(-right.x);
    expect(left.z).toBeCloseTo(right.z);
  });
  it('names every direction and measures a real distance to the rope', () => {
    for (let a = 0; a < 360; a += 5) expect(regionName(a)).toBeTruthy();
    expect(ropeDistance({ x: 0, z: -1 }, STRIKER)).toBeCloseTo(ROPE.z + STRIKER.z, 1);
  });
  it('sends byes past the keeper on opposite sides for right- and left-handers, including off a no-ball', () => {
    const right = plan({ batsman: 'V Kohli', extra_type: 'bye', byes: 4, extras: 4, total_runs: 4 });
    const left = plan({ batsman: 'RR Pant', extra_type: 'bye', byes: 4, extras: 4, total_runs: 4 });
    expect(right.land.x).toBeGreaterThan(0);
    expect(left.land.x).toBeLessThan(0);
    const nbBye = plan({ batsman: 'V Kohli', extra_type: 'noball', noballs: 1, byes: 2, extras: 3, total_runs: 3, is_legal: false, shot_type: 'leave' });
    expect(nbBye.land.z).toBeGreaterThan(STUMPS_Z + 12);
  });
});
