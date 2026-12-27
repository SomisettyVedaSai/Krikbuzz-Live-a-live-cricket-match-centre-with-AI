/** The reconstruction engine: turns one ball event into a timed plan for the scene.
 *
 *  Pure and deterministic. The 3D stage and the 2D fallback both play the same plan.
 *  Anything the event does not state is filled in plausibly AND listed under `estimated`, so the
 *  interface can say so. Nothing here is ever reported back as a fact.
 */
import type { BallEvent, SquadPlayer } from '../types';
import { CREASE_Z, RELEASE_HEIGHT, STRIKER, STUMPS_Z, direction, fieldSetting, pointAt, regionName, ropeDistance, seeded, type Slot, type Vec2 } from './field';

export type Provenance = 'tracked' | 'event' | 'estimated';
export type Clip = 'drive' | 'straight' | 'ondrive' | 'loft' | 'cut' | 'latecut' | 'punch' | 'flick' | 'pull' | 'sweep' | 'ramp' | 'glance' | 'defend' | 'backdefend' | 'leave' | 'miss' | 'edge';
export interface P3 { x: number; y: number; z: number }
export type FielderAct = 'ready' | 'run' | 'pickup' | 'throw' | 'catch' | 'keep' | 'celebrate' | 'watch';
export interface FielderState extends Vec2 { yaw: number; act: FielderAct; phase: number }

export interface FielderPlan {
  slot: string;
  name: string | null;
  role: 'keeper' | 'bowler' | 'fielder';
  home: Vec2;
  /** Where they go, when they set off, when they arrive. */
  target: Vec2 | null;
  start: number;
  arrive: number;
  act: 'catch' | 'field' | 'chase' | 'keep' | 'none';
}

export interface Plan {
  seq: number;
  ball: BallEvent;
  provenance: Provenance;
  hand: 1 | -1;
  arm: 1 | -1;
  kind: 'pace' | 'spin';
  clip: Clip;
  angle: number | null;
  region: string | null;
  air: boolean;
  release: number;
  bounce: number;
  contact: number;
  /** When the ball reaches a fielder, the rope or the stumps. */
  arrive: number;
  end: number;
  releaseAt: P3;
  bounceAt: P3;
  contactAt: P3;
  land: P3;
  fielders: FielderPlan[];
  collector: number;
  runs: number;
  runTimes: number[];
  legs: Array<{ from: number; to: number }>;
  stumpsBroken: { end: 'striker' | 'bowler'; t: number } | null;
  known: string[];
  estimated: string[];
  position: (t: number) => P3;
}

const RUN_TIME = 2.75;
const SPRINT = 6.6;

const CLIPS: Record<string, Clip> = {
  leave: 'leave', 'play and miss': 'miss', 'forward defence': 'defend', 'back-foot defence': 'backdefend', 'cover drive': 'drive', 'straight drive': 'straight',
  'on drive': 'ondrive', 'lofted drive': 'loft', 'square cut': 'cut', 'late cut': 'latecut', 'back-foot punch': 'punch', flick: 'flick', pull: 'pull', hook: 'pull',
  sweep: 'sweep', 'slog sweep': 'sweep', ramp: 'ramp', glance: 'glance', edge: 'edge',
};

/** A shot that would send the ball that way. Used only when the source names no shot. */
export function clipForAngle(angle: number, air: boolean, spin: boolean): Clip {
  const a = ((angle % 360) + 360) % 360;
  if (a < 14 || a > 350) return air ? 'ramp' : 'edge';
  if (a < 56) return 'latecut';
  if (a < 100) return 'cut';
  if (a < 146) return 'drive';
  if (a < 194) return air ? 'loft' : 'straight';
  if (a < 216) return air ? 'loft' : 'ondrive';
  if (a < 254) return air ? 'pull' : 'flick';
  if (a < 300) return spin ? 'sweep' : 'pull';
  return 'glance';
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const dist = (a: Vec2, b: Vec2) => Math.hypot(a.x - b.x, a.z - b.z);
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

function gapAngle(wanted: number, field: Slot[], deepOnly: boolean, room: number): number {
  const near = field.filter((s) => (deepOnly ? s.frac > 0.7 : true));
  let best = wanted;
  let score = -1;
  for (let a = wanted - room; a <= wanted + room; a += 2) {
    const clear = Math.min(...near.map((s) => Math.abs(((a - s.angle + 540) % 360) - 180)));
    const s = clear - Math.abs(a - wanted) * 0.25;
    if (s > score) { score = s; best = a; }
  }
  return (best + 360) % 360;
}

function pickAngle(rng: () => number, ball: BallEvent): number {
  const roll = rng();
  const from = (rows: Array<[number, number, number]>) => {
    let acc = 0;
    for (const [w, lo, hi] of rows) { acc += w; if (roll <= acc) return lerp(lo, hi, rng()); }
    return 180;
  };
  if (ball.runs_bat === 6) return from([[0.35, 158, 205], [0.35, 222, 256], [0.18, 256, 290], [0.12, 120, 156]]);
  if (ball.runs_bat === 4) return from([[0.28, 104, 140], [0.18, 66, 98], [0.16, 162, 196], [0.2, 224, 262], [0.1, 262, 296], [0.08, 310, 340]]);
  if (ball.runs_bat === 0) return from([[0.4, 140, 215], [0.3, 88, 138], [0.3, 216, 262]]);
  return from([[0.24, 222, 262], [0.2, 104, 138], [0.16, 188, 216], [0.14, 28, 60], [0.14, 296, 336], [0.12, 142, 168]]);
}

export interface PlanOptions { squad?: SquadPlayer[]; bowlers?: SquadPlayer[]; powerplay: boolean; runs?: number; /** Super Over sets its own field; a real match never knows it. */ field?: Slot[] }

export function planBall(ball: BallEvent, opt: PlanOptions): Plan {
  const rng = seeded(`${ball.match_id}:${ball.seq}`);
  const known: string[] = [];
  const estimated: string[] = [];
  const find = (n: string | null, list?: SquadPlayer[]) => (n ? list?.find((p) => p.name === n) : undefined);
  const batter = find(ball.batsman, opt.squad);
  const bowler = find(ball.bowler, opt.bowlers);
  const keeperCard = opt.bowlers?.find((p) => p.keeper);

  const hand = batter?.bat_hand === 'L' ? -1 : 1;
  const arm = bowler?.bowl_arm === 'L' ? -1 : 1;
  const kind = bowler?.bowl_kind === 'spin' || (!bowler?.bowl_kind && (ball.ball_speed_kph ?? 130) < 105) ? 'spin' : 'pace';
  known.push('Batter and bowler', 'Runs, extras and wickets');
  if (batter?.bat_hand) known.push(`${batter.bat_hand === 'L' ? 'Left' : 'Right'}-handed batter`); else estimated.push('Batting hand');
  if (bowler?.bowl_kind) known.push(`${bowler.bowl_kind === 'spin' ? 'Spin' : 'Pace'} bowler`); else estimated.push('Bowling style');

  const speed = ball.ball_speed_kph ?? (kind === 'spin' ? 86 : 136);
  (ball.ball_speed_kph != null ? known : estimated).push('Ball speed');
  const wide = ball.wides > 0;
  const line = (ball.pitch_x ?? (wide ? (rng() < 0.6 ? 1 : -1) : lerp(-0.2, 0.5, rng()))) * hand;
  const length = ball.pitch_y ?? lerp(0.22, 0.62, rng());
  (ball.pitch_x != null ? known : estimated).push('Where it pitched');

  // ---- the ball down the pitch ----
  const releaseAt: P3 = { x: 0.62 * arm + (arm === 1 ? 0 : 0), y: RELEASE_HEIGHT[kind], z: -CREASE_Z + 0.25 };
  const release = kind === 'pace' ? 2.0 : 1.35;
  const metresPerSecond = (speed / 3.6) * 0.9;
  const bounceZ = STUMPS_Z - (1.0 + length * 8.4);
  const bounceAt: P3 = { x: line * 0.32, y: 0.036, z: bounceZ };
  const bounce = release + (bounceZ - releaseAt.z) / metresPerSecond;
  const missed = wide || ball.extra_type === 'bye' || ball.extra_type === 'legbye' || ['bowled', 'lbw', 'stumped'].includes(ball.wicket_type ?? '');
  const mentionsNoBat = ball.shot_type === 'leave' || ball.shot_type === 'play and miss';
  const played = !missed && !mentionsNoBat;
  const contactZ = CREASE_Z - (played ? 0.95 : 0.4) + (length > 0.6 ? 0.55 : 0);
  const contactX = wide ? line * 0.95 : ball.wicket_type === 'bowled' || ball.wicket_type === 'lbw' ? line * 0.1 : line * 0.36 + 0.06 * hand;
  const contactY = clamp(0.16 + length * 1.35, 0.2, 1.55);
  const contactAt: P3 = { x: contactX, y: contactY, z: contactZ };
  const contact = bounce + (contactZ - bounceZ) / (metresPerSecond * 0.86);

  // ---- where it goes ----
  const field = opt.field ?? fieldSetting(opt.powerplay, kind === 'spin');
  const keeperHome: Vec2 = { x: 0.25 * hand, z: STUMPS_Z + (kind === 'spin' ? 1.0 : 11.5) };
  const caught = ball.wicket_type === 'caught';
  const byKeeper = caught && !!keeperCard && ball.fielder === keeperCard.name;
  const byBowler = caught && ball.fielder === ball.bowler;
  let angle = ball.shot_angle;
  let frac = ball.shot_distance;
  let air = ball.runs_bat === 6 || caught;
  if (played) {
    if (angle != null) known.push(`Direction: ${regionName(angle)}`);
    else {
      estimated.push('Direction and distance of the shot');
      angle = byKeeper ? 4 : byBowler ? 180 : pickAngle(rng, ball);
    }
    if (ball.shot_type) known.push(`Shot: ${ball.shot_type}`); else estimated.push('Type of shot');
  }
  const spin = kind === 'spin';
  if (angle != null && !caught && ball.runs_bat > 0) angle = gapAngle(angle, field, ball.runs_bat >= 4, ball.shot_angle != null ? 6 : 14);
  if (frac == null) frac = ball.runs_bat === 0 ? lerp(0.12, 0.34, rng()) : ball.runs_bat === 1 ? lerp(0.45, 0.8, rng()) : ball.runs_bat === 2 ? lerp(0.68, 0.88, rng()) : 0.93;
  if (ball.shot_type === 'lofted drive' || ball.shot_type === 'slog sweep') air = air || ball.runs_bat >= 2;
  let clip: Clip = ball.shot_type ? CLIPS[ball.shot_type] ?? 'drive' : 'defend';
  if (!ball.shot_type) {
    clip = wide ? 'leave' : missed ? (spin ? 'miss' : 'miss') : ball.runs_bat === 0 && !caught ? (frac < 0.22 ? 'defend' : clipForAngle(angle!, false, spin)) : byKeeper ? 'edge' : clipForAngle(angle!, air, spin);
  }

  const fielders: FielderPlan[] = [
    { slot: 'Wicketkeeper', name: keeperCard?.name ?? null, role: 'keeper', home: keeperHome, target: null, start: 0, arrive: 0, act: 'none' },
    { slot: 'Bowler', name: ball.bowler, role: 'bowler', home: { x: 0.62 * arm, z: -CREASE_Z + 2.4 }, target: null, start: 0, arrive: 0, act: 'none' },
    ...field.map((s): FielderPlan => ({ slot: s.name, name: null, role: 'fielder', home: pointAt(s.angle, s.frac, hand), target: null, start: 0, arrive: 0, act: 'none' })),
  ];
  estimated.push('Fielding positions (a typical field)');

  let land: P3 = { ...contactAt };
  let arrive = contact;
  let collector = 0;
  let path: (u: number) => P3 = () => contactAt;

  const roll = (to: Vec2, time: number, ease = 1.55) => (t: number): P3 => {
    const u = clamp(t / time, 0, 1);
    const s = 1 - (1 - u) ** ease;
    const hop = Math.max(0, Math.sin(Math.min(s * 26, Math.PI * 3))) * 0.35 * Math.max(0, 1 - s * 6);
    return { x: lerp(contactAt.x, to.x, s), y: Math.max(0.036, lerp(contactAt.y, 0.036, Math.min(1, s * 14)) + hop), z: lerp(contactAt.z, to.z, s) };
  };
  const flight = (to: P3, time: number) => (t: number): P3 => {
    const u = clamp(t / time, 0, 1);
    const g = 9.81;
    const vy = (to.y - contactAt.y) / time + 0.5 * g * time;
    const tt = u * time;
    const k = 1 - (1 - u) ** 1.12; // a little drag
    return { x: lerp(contactAt.x, to.x, k), y: contactAt.y + vy * tt - 0.5 * g * tt * tt, z: lerp(contactAt.z, to.z, k) };
  };

  if (played && angle != null) {
    const dir = direction(angle, hand);
    const rope = ropeDistance(dir);
    if (ball.runs_bat === 6) {
      const carry = rope * clamp(ball.shot_distance ?? lerp(1.06, 1.24, rng()), 1.04, 1.34);
      land = { x: STRIKER.x + dir.x * carry, y: 3.2, z: STRIKER.z + dir.z * carry };
      const time = 3.1 + (carry - 70) * 0.012;
      path = flight(land, time);
      arrive = contact + time;
      collector = -1;
    } else if (caught) {
      if (byKeeper) { land = { x: keeperHome.x + 0.35 * hand, y: 0.95, z: keeperHome.z - 0.4 }; collector = 0; }
      else if (byBowler) { land = { x: fielders[1].home.x, y: 1.35, z: fielders[1].home.z }; collector = 1; }
      else {
        // The credited fielder takes it from whichever typical position is closest to the ball's path
        const spot = pointAt(angle, clamp(frac, 0.34, 0.93), hand);
        collector = 2 + fielders.slice(2).reduce((best, f, i, all) => (dist(f.home, spot) < dist(all[best].home, spot) ? i : best), 0);
        const home = fielders[collector].home;
        const reach = Math.min(1, 9 / Math.max(1, dist(home, spot)));
        land = { x: lerp(home.x, spot.x, reach), y: 1.45, z: lerp(home.z, spot.z, reach) };
      }
      const d = dist(land, STRIKER);
      const time = byKeeper ? 0.42 : byBowler ? 0.62 : clamp(1.15 + d * 0.034, 1.2, 3.6);
      path = byKeeper ? (t) => { const u = clamp(t / time, 0, 1); return { x: lerp(contactAt.x, land.x, u), y: lerp(contactAt.y, land.y, u) + 0.12 * Math.sin(Math.PI * u), z: lerp(contactAt.z, land.z, u) }; } : flight(land, time);
      arrive = contact + time;
      fielders[collector].name = ball.fielder;
      if (ball.fielder) known.push(`Catch by ${ball.fielder}`);
    } else {
      const four = ball.runs_bat === 4;
      const to = pointAt(angle, four ? 1.0 : clamp(frac, 0.06, 0.95), hand);
      land = { x: to.x, y: 0.036, z: to.z };
      const d = dist(to, STRIKER);
      if (four && air) {
        const time = 2.5;
        const drop = pointAt(angle, 0.72, hand);
        const fly = flight({ x: drop.x, y: 0.04, z: drop.z }, time * 0.72);
        path = (t) => (t < time * 0.72 ? fly(t) : { x: lerp(drop.x, to.x, clamp((t - time * 0.72) / (time * 0.28), 0, 1)), y: 0.036 + Math.abs(Math.sin((t - time * 0.72) * 9)) * 0.5 * Math.max(0, 1 - (t - time * 0.72) * 1.4), z: lerp(drop.z, to.z, clamp((t - time * 0.72) / (time * 0.28), 0, 1)) });
        arrive = contact + time;
      } else {
        const time = four ? 2.35 : clamp(0.55 + d * 0.045, 0.6, 3.4);
        path = roll(to, time, four ? 1.25 : 1.6);
        arrive = contact + time;
      }
      const reach = (f: FielderPlan) => Math.max(0, dist(f.home, land) / SPRINT + 0.25 - (arrive - contact));
      const pool = fielders.map((f, i) => ({ i, late: reach(f), d: dist(f.home, land) })).filter(({ i }) => i !== 0 || dist(land, STRIKER) < 14);
      pool.sort((a, b) => a.late - b.late || a.d - b.d);
      collector = pool[0].i;
    }
  } else {
    // Past the bat: stumps, pads or gloves
    const hitsStumps = ball.wicket_type === 'bowled';
    const pads = ball.wicket_type === 'lbw' || ball.extra_type === 'legbye';
    const gloves: P3 = { x: contactAt.x * 1.1, y: clamp(contactAt.y * 0.9, 0.45, 1.3), z: keeperHome.z - 0.45 };
    land = hitsStumps ? { x: line * 0.08, y: 0.5, z: STUMPS_Z } : pads ? { x: contactAt.x + 0.7 * -hand, y: 0.036, z: contactAt.z - 1.2 } : gloves;
    const time = hitsStumps ? (STUMPS_Z - contactZ) / (metresPerSecond * 0.8) : pads ? 0.9 : (gloves.z - contactZ) / (metresPerSecond * 0.72);
    const goal = land; // `land` moves on if the ball beats the keeper
    path = (t) => { const u = clamp(t / time, 0, 1); const s = pads ? 1 - (1 - u) ** 2 : u; return { x: lerp(contactAt.x, goal.x, s), y: lerp(contactAt.y, goal.y, s) + (pads ? Math.sin(Math.PI * s) * 0.15 : 0), z: lerp(contactAt.z, goal.z, s) }; };
    arrive = contact + time;
    collector = 0;
    if ((ball.byes > 0 || wide) && ball.extras > (wide ? 1 : 0)) { // it got past the keeper
      const to = pointAt(4, ball.extras >= 4 ? 1 : 0.6, hand);
      const t1 = time;
      const first = path;
      const time2 = 2.2;
      land = { x: to.x, y: 0.036, z: to.z };
      path = (t) => (t < t1 ? first(t) : { x: lerp(gloves.x, to.x, 1 - (1 - clamp((t - t1) / time2, 0, 1)) ** 1.5), y: Math.max(0.036, gloves.y * (1 - (t - t1) * 3)), z: lerp(gloves.z, to.z, 1 - (1 - clamp((t - t1) / time2, 0, 1)) ** 1.5) });
      arrive = contact + t1 + time2;
    }
  }

  // ---- fielders ----
  for (const [i, f] of fielders.entries()) {
    const isCollector = i === collector;
    if (!isCollector) {
      const near = dist(f.home, land);
      if (f.role === 'fielder' && near < 26 && played && ball.runs_bat !== 6) { // backing up
        f.target = { x: lerp(f.home.x, land.x, 0.55), z: lerp(f.home.z, land.z, 0.55) };
        f.start = contact + 0.35;
        f.arrive = f.start + (near * 0.55) / (SPRINT * 0.8);
        f.act = 'chase';
      }
      continue;
    }
    f.target = { x: land.x, z: land.z };
    f.start = contact + (f.role === 'keeper' ? 0.05 : 0.25);
    const need = dist(f.home, land) / SPRINT;
    f.arrive = ball.runs_bat === 4 ? Math.max(arrive + 0.7, f.start + need) : Math.max(f.start + Math.min(need, 0.05 + need), caught ? arrive - 0.12 : arrive);
    if (caught) f.arrive = Math.min(f.arrive, arrive);
    f.act = caught ? 'catch' : f.role === 'keeper' && !played ? 'keep' : ball.runs_bat === 4 ? 'chase' : 'field';
  }
  if (ball.runs_bat === 6) {
    const i = 2 + fielders.slice(2).reduce((b, f, k, all) => (dist(f.home, land) < dist(all[b].home, land) ? k : b), 0);
    const f = fielders[i];
    const d = direction(angle!, hand);
    const edge = ropeDistance(d) - 2;
    f.target = { x: STRIKER.x + d.x * edge, z: STRIKER.z + d.z * edge };
    f.start = contact + 0.3;
    f.arrive = f.start + dist(f.home, f.target) / SPRINT;
    f.act = 'chase';
  }

  // ---- running between the wickets ----
  const ran = ball.runs_bat === 4 || ball.runs_bat === 6 ? 0 : ball.runs_bat + ball.byes + ball.legbyes + Math.max(0, ball.wides - 1);
  const runs = ran >= 4 && !ball.runs_bat ? 0 : ran;
  const runOut = ball.wicket_type === 'runout';
  const attempts = runs + (runOut ? 1 : 0);
  const field0 = fielders[Math.max(0, collector)];
  const pickup = Math.max(arrive, field0.arrive) + 0.35;
  const runStart = contact + 0.35;
  const legTime = attempts ? clamp((Math.max(pickup + 0.9, runStart + 2) - runStart) / attempts, 2.0, RUN_TIME) : 0;
  const legs = Array.from({ length: attempts }, (_, i) => ({ from: runStart + i * (legTime + 0.12), to: runStart + i * (legTime + 0.12) + legTime }));

  let stumpsBroken: Plan['stumpsBroken'] = null;
  if (ball.wicket_type === 'bowled') stumpsBroken = { end: 'striker', t: arrive };
  if (ball.wicket_type === 'stumped') stumpsBroken = { end: 'striker', t: arrive + 0.22 };
  let throwTo: P3 | null = null;
  let throwAt = Infinity;
  let throwEnd = Infinity;
  if (runOut) {
    const end = rng() < 0.5 ? 'striker' : 'bowler';
    throwTo = { x: 0, y: 0.45, z: end === 'striker' ? STUMPS_Z : -STUMPS_Z };
    throwAt = pickup;
    throwEnd = Math.max(throwAt + dist(land, throwTo) / 27, legs[legs.length - 1].to - 0.18);
    stumpsBroken = { end, t: throwEnd };
    if (ball.fielder && field0.role === 'fielder') field0.name = ball.fielder;
    estimated.push('Which end the run out was at');
  } else if (played && collector >= 0 && !caught && ball.runs_bat < 4) {
    throwTo = { x: keeperHome.x * 0.4, y: 1.1, z: STUMPS_Z + 0.9 };
    throwAt = pickup;
    throwEnd = throwAt + Math.max(0.35, dist(land, throwTo) / 25);
  }
  const lastLeg = legs.length ? legs[legs.length - 1].to : 0;
  const settle = ball.is_wicket ? 2.0 : ball.runs_bat === 6 ? 1.0 : ball.runs_bat === 4 ? 0.9 : 0.55;
  const end = Math.max(arrive, lastLeg, Number.isFinite(throwEnd) ? throwEnd : 0, stumpsBroken?.t ?? 0) + settle;

  const down = release;
  const position = (t: number): P3 => {
    if (t <= down) return releaseAt;
    if (t < bounce) {
      const T = bounce - release, u = (t - release) / T;
      const vy = (bounceAt.y - releaseAt.y) / T + 0.5 * 9.81 * T;
      const tt = u * T;
      return { x: lerp(releaseAt.x, bounceAt.x, u), y: releaseAt.y + vy * tt - 0.5 * 9.81 * tt * tt, z: lerp(releaseAt.z, bounceAt.z, u) };
    }
    if (t < contact) {
      const u = (t - bounce) / (contact - bounce);
      return { x: lerp(bounceAt.x, contactAt.x, u), y: lerp(bounceAt.y, contactAt.y, 1 - (1 - u) ** 1.4), z: lerp(bounceAt.z, contactAt.z, u) };
    }
    if (throwTo && t >= throwAt) {
      const T = throwEnd - throwAt, u = clamp((t - throwAt) / T, 0, 1);
      return { x: lerp(land.x, throwTo.x, u), y: lerp(1.7, throwTo.y, u) + Math.sin(Math.PI * u) * Math.min(5, dist(land, throwTo) * 0.07), z: lerp(land.z, throwTo.z, u) };
    }
    const p = path(t - contact);
    // Picked up and raised to throw, rather than leaping from the turf into the hand
    return throwTo && t > throwAt - 0.22 ? { ...p, y: lerp(p.y, 1.7, (t - throwAt + 0.22) / 0.22) } : p;
  };

  let provenance: Provenance = ball.shot_angle != null || (!played && ball.detail_level !== 'estimated') ? 'event' : 'estimated';
  let place = position;
  if (ball.detail_level === 'tracked' && ball.tracking?.ball?.length) {
    const rows = ball.tracking.ball;
    const t0 = rows[0][0];
    provenance = 'tracked';
    known.unshift(`Ball path tracked by ${ball.tracking.source}`);
    for (const e of ['Direction and distance of the shot', 'Where it pitched', 'Ball speed']) if (estimated.includes(e)) estimated.splice(estimated.indexOf(e), 1);
    place = (t) => {
      if (t <= release) return { x: rows[0][1], y: rows[0][2], z: rows[0][3] };
      const s = t - release + t0;
      const i = rows.findIndex((r) => r[0] >= s);
      if (i <= 0) { const r = rows[rows.length - 1]; return { x: r[1], y: r[2], z: r[3] }; }
      const a = rows[i - 1], b = rows[i], u = (s - a[0]) / (b[0] - a[0]);
      return { x: lerp(a[1], b[1], u), y: lerp(a[2], b[2], u), z: lerp(a[3], b[3], u) };
    };
  }

  return {
    seq: ball.seq, ball, provenance, hand, arm, kind, clip, angle: played ? angle : null, region: played && angle != null ? regionName(angle) : null, air,
    release, bounce, contact, arrive, end, releaseAt, bounceAt, contactAt, land, fielders, collector, runs, runTimes: legs.map((l) => l.to), legs, stumpsBroken, known, estimated, position: place,
  };
}

/** Where a fielder is, which way they face and what they are doing at time t. */
export function fielderAt(plan: Plan, i: number, t: number): FielderState {
  const f = plan.fielders[i];
  const ballNow = plan.position(Math.min(t, plan.arrive));
  const face = (from: Vec2, to: Vec2) => Math.atan2(to.x - from.x, to.z - from.z);
  if (f.role === 'bowler' && t < plan.contact) return { ...f.home, yaw: 0, act: 'ready', phase: 0 };
  if (!f.target || t < f.start) return { ...f.home, yaw: face(f.home, STRIKER), act: 'ready', phase: clamp((t - plan.release + 0.8) / 0.8, 0, 1) };
  const span = Math.max(0.01, f.arrive - f.start);
  const u = clamp((t - f.start) / span, 0, 1);
  const at = { x: lerp(f.home.x, f.target.x, u), z: lerp(f.home.z, f.target.z, u) };
  if (u < 1 && dist(f.home, f.target) > 0.6) return { ...at, yaw: face(f.home, f.target), act: 'run', phase: (t - f.start) * (dist(f.home, f.target) / span / SPRINT) };
  const after = t - f.arrive;
  if (f.act === 'catch') return { ...at, yaw: face(at, STRIKER), act: t < plan.arrive + 0.6 ? 'catch' : 'celebrate', phase: clamp((t - plan.arrive + 0.35) / 0.35, 0, 1) + Math.max(0, t - plan.arrive - 0.6) };
  if (f.act === 'keep') return { ...at, yaw: face(at, STRIKER), act: plan.ball.is_wicket && t > plan.arrive + 0.5 ? 'celebrate' : 'keep', phase: Math.max(0, t - plan.arrive) };
  if (f.act === 'field') return { ...at, yaw: face(at, after < 0.35 ? ballNow : { x: 0, z: STUMPS_Z }), act: after < 0.35 ? 'pickup' : after < 1.0 ? 'throw' : 'watch', phase: after < 0.35 ? after / 0.35 : (after - 0.35) / 0.65 };
  return { ...at, yaw: face(at, STRIKER), act: 'watch', phase: after };
}

/** Batters' positions along the pitch. Index 0 is the striker, 1 the non-striker. */
export function batterAt(plan: Plan, who: 0 | 1, t: number): { z: number; x: number; running: boolean; yaw: number; phase: number } {
  const homeZ = who === 0 ? CREASE_Z : -CREASE_Z + 0.35;
  const x = who === 0 ? -0.28 * plan.hand : -1.35 * plan.arm;
  const far = who === 0 ? -CREASE_Z : CREASE_Z;
  let z = homeZ;
  for (const [i, leg] of plan.legs.entries()) {
    if (t < leg.from) break;
    const [a, b] = i % 2 === 0 ? [homeZ, far] : [far, homeZ];
    const u = clamp((t - leg.from) / (leg.to - leg.from), 0, 1);
    z = lerp(a, b, u);
    if (u < 1) return { z, x: lerp(x, -1.35 * plan.arm, clamp((t - plan.legs[0].from) * 1.4, 0, 1)), running: true, yaw: b > a ? 0 : Math.PI, phase: (t - leg.from) * 1.15 };
  }
  const moved = plan.legs.length > 0 && t >= plan.legs[0].from;
  return { z, x: moved ? -1.35 * plan.arm : x, running: false, yaw: z > 0 ? Math.PI : 0, phase: 0 };
}
