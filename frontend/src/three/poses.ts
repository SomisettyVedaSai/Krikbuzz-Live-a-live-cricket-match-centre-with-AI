/** Body poses and cricket movements.
 *
 *  A pose says where the pelvis, feet, hands and bat are. The figure solves the joints with inverse
 *  kinematics, so both hands stay on the bat and feet stay on the ground whatever the shot.
 *
 *  Batting poses are written for a right-hander around the popping crease: +x is the off side, -z is
 *  toward the bowler. `mirror` turns any pose into its left-handed twin. Other poses face +z.
 */
import type { Clip } from './recon';

type V = [number, number, number];
export interface Pose {
  pelvis: V;
  /** yaw, pitch (forward), roll */
  hips: V;
  /** spine relative to the hips: pitch, yaw, roll */
  spine: V;
  /** head, absolute in the player's space: yaw, pitch, roll */
  head: V;
  /** ankle position, then toe yaw and pitch */
  footL: [number, number, number, number, number];
  footR: [number, number, number, number, number];
  handL: V;
  handR: V;
  /** which way each elbow points */
  elbowL: V;
  elbowR: V;
  /** top of the handle, direction to the toe, and way the face looks */
  grip: V;
  blade: V;
  face: V;
  /** 1: hands follow the bat handle. 0: hands follow handL and handR. */
  hold: number;
}

const H = Math.PI / 2;
const ANKLE = 0.075;
export const STAND: Pose = {
  pelvis: [0, 0.955, 0], hips: [0, 0, 0], spine: [0.03, 0, 0], head: [0, 0, 0],
  footL: [0.13, ANKLE, 0, 0.18, 0], footR: [-0.13, ANKLE, 0, -0.18, 0],
  handL: [0.25, 0.83, 0.05], handR: [-0.25, 0.83, 0.05], elbowL: [0.35, 0, -1], elbowR: [-0.35, 0, -1],
  grip: [-0.3, 0.88, 0.1], blade: [0, -1, 0.05], face: [0, 0, 1], hold: 0,
};
export const pose = (over: Partial<Pose>, base: Pose = STAND): Pose => ({ ...base, ...over });

function lerpV<T extends number[]>(a: T, b: T, t: number): T {
  return a.map((v, i) => v + (b[i] - v) * t) as T;
}
export function mix(a: Pose, b: Pose, t: number): Pose {
  const out = {} as Record<string, unknown>;
  for (const k of Object.keys(a) as Array<keyof Pose>) {
    out[k] = k === 'hold' ? a.hold + (b.hold - a.hold) * t : lerpV(a[k] as number[], b[k] as number[], t);
  }
  return out as unknown as Pose;
}
export function mirror(p: Pose): Pose {
  const v = (a: V): V => [-a[0], a[1], a[2]];
  const foot = (f: Pose['footL']): Pose['footL'] => [-f[0], f[1], f[2], -f[3], f[4]];
  return {
    pelvis: v(p.pelvis), hips: [-p.hips[0], p.hips[1], -p.hips[2]], spine: [p.spine[0], -p.spine[1], -p.spine[2]], head: [-p.head[0], p.head[1], -p.head[2]],
    footL: foot(p.footR), footR: foot(p.footL), handL: v(p.handR), handR: v(p.handL), elbowL: v(p.elbowR), elbowR: v(p.elbowL),
    grip: v(p.grip), blade: v(p.blade), face: v(p.face), hold: p.hold,
  };
}

const smooth = (t: number) => t * t * (3 - 2 * t);
export type Key = [number, Pose];
/** Samples keyframes with eased steps. `snap` marks a fast, unsmoothed stretch such as the downswing. */
export function sample(keys: Key[], t: number): Pose {
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    if (t <= keys[i][0]) {
      const u = (t - keys[i - 1][0]) / Math.max(1e-6, keys[i][0] - keys[i - 1][0]);
      return mix(keys[i - 1][1], keys[i][1], smooth(u));
    }
  }
  return keys[keys.length - 1][1];
}

// ---------------------------------------------------------------- batting
const STANCE = pose({
  pelvis: [-0.24, 0.82, 0.02], hips: [H, 0.3, 0], spine: [0.42, -0.12, 0], head: [H + 1.25, 0.12, 0],
  footL: [-0.12, ANKLE, -0.24, H + 0.25, 0], footR: [-0.12, ANKLE, 0.24, H - 0.08, 0],
  elbowL: [0.1, 0.1, -1], elbowR: [0.1, -0.2, 1], grip: [0.13, 0.86, -0.02], blade: [0.02, -0.96, 0.28], face: [0.25, 0.25, -1], hold: 1,
});
const LIFT = pose({
  pelvis: [-0.25, 0.84, 0.09], spine: [0.28, 0.1, 0], grip: [0.02, 1.16, 0.2], blade: [-0.1, 0.72, 0.68], face: [0.6, 0.35, -0.5], elbowL: [0.5, -0.2, -0.9], elbowR: [-0.2, -0.1, 1],
}, STANCE);

interface ShotPose { step: Pose; hit: Pose; through: Pose; finish: Pose }
const shot = (step: Partial<Pose>, hit: Partial<Pose>, through: Partial<Pose>, finish: Partial<Pose>): ShotPose => {
  const s = pose(step, LIFT);
  const h = pose(hit, { ...s, elbowL: [0.35, 0.1, -1], elbowR: [-0.3, -0.7, 0.6] });
  const t = pose(through, h);
  return { step: s, hit: h, through: t, finish: pose(finish, t) };
};
const FRONT: Partial<Pose> = { pelvis: [-0.12, 0.8, -0.34], hips: [H, 0.24, 0], spine: [0.36, 0.1, 0], head: [H + 1.3, 0.28, 0], footL: [0.06, ANKLE, -0.78, H + 0.75, 0], footR: [-0.12, ANKLE + 0.03, 0.26, H, 0.35] };
const BACK: Partial<Pose> = { pelvis: [-0.16, 0.92, 0.3], hips: [H, 0.06, 0], spine: [0.16, 0.05, 0], head: [H + 1.35, 0.1, 0], footL: [-0.04, ANKLE + 0.02, 0.02, H + 0.3, 0.2], footR: [-0.04, ANKLE, 0.44, H - 0.1, 0] };

export const SHOT_POSES: Record<Clip, ShotPose> = {
  drive: shot(FRONT,
    { pelvis: [-0.06, 0.76, -0.46], spine: [0.46, -0.05, 0], footL: [0.12, ANKLE, -0.86, H + 0.6, 0], grip: [0.2, 0.86, -0.92], blade: [0.12, -0.97, 0.12], face: [0.6, 0, -0.8] },
    { hips: [H + 0.25, 0.16, 0], spine: [0.24, 0.25, 0], grip: [0.42, 1.32, -1.0], blade: [0.62, 0.42, -0.66], face: [-0.1, 0.85, -0.5], footR: [-0.1, ANKLE + 0.08, 0.2, H + 0.2, 0.7] },
    { spine: [0.1, 0.35, 0], grip: [0.3, 1.52, -0.78], blade: [0.18, 0.82, 0.54], face: [0.3, 0.5, -0.8], elbowL: [0.7, 0.3, -0.8], elbowR: [0, -0.7, 0.4] }),
  straight: shot(FRONT,
    { pelvis: [-0.1, 0.77, -0.46], spine: [0.44, 0, 0], footL: [0.04, ANKLE, -0.88, H + 0.9, 0], grip: [0.08, 0.88, -0.95], blade: [0.0, -0.98, 0.12], face: [0.05, 0.05, -1] },
    { hips: [H + 0.35, 0.12, 0], spine: [0.2, 0.3, 0], grip: [0.12, 1.36, -1.05], blade: [0.04, 0.5, -0.86], face: [0, 0.86, 0.5], footR: [-0.1, ANKLE + 0.08, 0.2, H + 0.3, 0.7] },
    { spine: [0.06, 0.35, 0], grip: [0.06, 1.55, -0.8], blade: [-0.05, 0.93, 0.34], face: [0.1, -0.3, -0.9], elbowL: [0.6, 0.4, -0.9], elbowR: [-0.2, -0.8, 0.3] }),
  ondrive: shot({ ...FRONT, footL: [-0.02, ANKLE, -0.72, H + 1.15, 0] },
    { pelvis: [-0.16, 0.78, -0.4], spine: [0.42, 0.12, 0], grip: [0.02, 0.88, -0.86], blade: [-0.02, -0.97, 0.12], face: [-0.35, 0, -0.95] },
    { hips: [H + 0.6, 0.12, 0], spine: [0.2, 0.4, 0], grip: [-0.1, 1.3, -0.95], blade: [-0.4, 0.42, -0.8], face: [0.1, 0.9, 0.3], footR: [-0.1, ANKLE + 0.08, 0.2, H + 0.4, 0.7] },
    { grip: [-0.12, 1.5, -0.72], blade: [-0.4, 0.86, 0.2], face: [-0.2, 0.2, -0.9] }),
  loft: shot(FRONT,
    { pelvis: [-0.16, 0.86, -0.3], spine: [0.2, 0, 0], footL: [-0.02, ANKLE, -0.74, H + 0.9, 0], grip: [0.12, 0.98, -0.82], blade: [0.04, -0.94, -0.18], face: [0.05, 0.4, -0.92] },
    { hips: [H + 0.5, -0.05, 0], spine: [-0.08, 0.35, 0], head: [H + 1.4, -0.28, 0], grip: [0.1, 1.62, -0.72], blade: [-0.05, 0.72, -0.68], face: [0, 0.7, 0.7], footR: [-0.1, ANKLE + 0.1, 0.14, H + 0.5, 0.8] },
    { spine: [-0.1, 0.5, 0], head: [H + 1.4, -0.42, 0], grip: [-0.06, 1.68, -0.3], blade: [-0.32, -0.12, 0.94], face: [-0.3, 0.8, 0.1], elbowL: [0.5, 0.7, -0.7], elbowR: [-0.6, 0.1, -0.8] }),
  cut: shot({ ...BACK, footR: [0.16, ANKLE, 0.4, H - 0.2, 0], pelvis: [-0.06, 0.9, 0.26], hips: [H - 0.2, 0.12, 0] },
    { spine: [0.34, -0.2, 0], head: [H + 0.5, 0.2, 0], grip: [0.44, 1.16, 0.06], blade: [0.86, -0.28, -0.42], face: [0.5, 0.05, -0.85] },
    { spine: [0.3, 0.2, 0], grip: [0.4, 1.12, -0.12], blade: [0.5, -0.12, -0.86], face: [-0.7, 0.2, -0.6] },
    { spine: [0.2, 0.55, 0], grip: [0.16, 1.2, -0.42], blade: [-0.5, 0.3, -0.8], face: [-0.7, 0.3, 0.4] }),
  latecut: shot({ ...BACK, footR: [0.1, ANKLE, 0.42, H - 0.3, 0] },
    { spine: [0.4, -0.35, 0], head: [H + 0.2, 0.3, 0], grip: [0.34, 0.98, 0.18], blade: [0.72, -0.62, 0.22], face: [0.7, 0.1, 0.6] },
    { grip: [0.36, 0.92, 0.24], blade: [0.7, -0.42, 0.56], face: [0.4, 0.2, 0.9] },
    { grip: [0.34, 0.94, 0.26], blade: [0.62, -0.38, 0.66], face: [0.3, 0.2, 0.9] }),
  punch: shot(BACK,
    { spine: [0.24, 0, 0], grip: [0.22, 1.12, -0.2], blade: [0.12, -0.97, 0.1], face: [0.5, 0, -0.85], elbowL: [0.3, 0.7, -0.9] },
    { spine: [0.14, 0.2, 0], grip: [0.34, 1.28, -0.44], blade: [0.3, -0.72, -0.62], face: [0.4, 0.5, -0.8] },
    { grip: [0.36, 1.32, -0.46], blade: [0.34, -0.55, -0.76], face: [0.35, 0.6, -0.7] }),
  flick: shot({ ...FRONT, footL: [-0.06, ANKLE, -0.56, H + 1.1, 0], pelvis: [-0.2, 0.84, -0.2] },
    { spine: [0.38, 0.1, 0], grip: [0.0, 0.92, -0.66], blade: [0.04, -0.98, 0.06], face: [-0.6, 0, -0.8] },
    { hips: [H + 0.65, 0.1, 0], spine: [0.22, 0.35, 0], head: [H + 1.9, 0.05, 0], grip: [-0.14, 1.12, -0.72], blade: [-0.72, -0.12, -0.68], face: [-0.4, 0.8, 0.3], footR: [-0.1, ANKLE + 0.06, 0.24, H + 0.5, 0.6] },
    { grip: [-0.2, 1.34, -0.56], blade: [-0.72, 0.66, -0.1], face: [0.2, 0.3, 0.9] }),
  pull: shot({ ...BACK, footR: [-0.1, ANKLE, 0.46, H + 0.2, 0], footL: [-0.34, ANKLE, 0.0, H + 1.0, 0], hips: [H + 0.45, 0.02, 0] },
    { hips: [H + 0.85, 0.02, 0], spine: [0.12, 0.1, 0], grip: [0.06, 1.24, -0.18], blade: [0.72, -0.08, -0.68], face: [-0.65, 0.1, -0.75], elbowL: [0, -0.4, -1], elbowR: [0.6, -0.8, 0.2] },
    { hips: [H + 1.35, 0, 0], spine: [0.08, 0.45, 0], head: [H + 1.9, -0.05, 0], grip: [-0.26, 1.32, -0.2], blade: [-0.72, 0.12, -0.68], face: [-0.6, 0.2, 0.75] },
    { hips: [H + 1.6, 0, 0], spine: [0.0, 0.6, 0], head: [H + 2.2, -0.15, 0], grip: [-0.38, 1.46, 0.16], blade: [-0.42, 0.42, 0.8], face: [0.5, 0.2, 0.8], elbowL: [-0.6, 0.2, -0.8], elbowR: [-0.2, -0.8, -0.5] }),
  sweep: shot({ ...FRONT, pelvis: [-0.2, 0.6, -0.2] },
    { pelvis: [-0.22, 0.48, -0.16], hips: [H + 0.55, 0.22, 0], spine: [0.42, 0.1, 0], head: [H + 1.5, 0.3, 0], footL: [0.02, ANKLE, -0.62, H + 0.9, 0], footR: [-0.3, ANKLE + 0.02, 0.56, H + 0.9, 1.15],
      grip: [0.08, 0.72, -0.58], blade: [0.78, -0.4, -0.46], face: [-0.5, 0.25, -0.82], elbowR: [0.5, -0.6, 0.6] },
    { hips: [H + 1.0, 0.16, 0], spine: [0.32, 0.4, 0], grip: [-0.22, 0.78, -0.6], blade: [-0.72, -0.12, -0.66], face: [-0.6, 0.4, 0.65] },
    { grip: [-0.42, 0.98, -0.34], blade: [-0.7, 0.5, 0.36], face: [0.3, 0.4, 0.8], head: [H + 2.0, 0.15, 0] }),
  ramp: shot({ ...FRONT, pelvis: [-0.02, 0.72, -0.18], hips: [H + 0.9, 0.2, 0] },
    { pelvis: [0.06, 0.66, -0.16], hips: [H + 1.1, 0.24, 0], spine: [0.4, 0, 0], head: [H + 1.5, 0.35, 0], grip: [0.02, 0.86, -0.5], blade: [0.1, -0.35, -0.93], face: [0, 0.95, -0.2] },
    { grip: [0.0, 1.05, -0.42], blade: [-0.05, 0.35, -0.93], face: [0, 0.9, 0.4], head: [H + 2.4, -0.2, 0] },
    { grip: [-0.02, 1.2, -0.3], blade: [-0.1, 0.85, -0.5], face: [0, 0.5, 0.85], head: [H + 2.7, -0.3, 0] }),
  glance: shot({ ...FRONT, footL: [-0.08, ANKLE, -0.4, H + 0.8, 0], pelvis: [-0.22, 0.86, -0.08] },
    { spine: [0.34, 0.05, 0], grip: [0.0, 0.96, -0.48], blade: [0.0, -0.98, 0.12], face: [-0.8, 0, -0.5] },
    { spine: [0.3, 0.2, 0], head: [H + 2.1, 0.2, 0], grip: [-0.08, 0.98, -0.42], blade: [-0.4, -0.86, 0.1], face: [-0.85, 0.2, 0.4] },
    { grip: [-0.12, 1.0, -0.36], blade: [-0.55, -0.72, 0.3], face: [-0.7, 0.2, 0.65], head: [H + 2.4, 0.1, 0] }),
  defend: shot(FRONT,
    { pelvis: [-0.1, 0.77, -0.44], spine: [0.52, -0.05, 0], footL: [0.06, ANKLE, -0.82, H + 0.7, 0], grip: [0.12, 0.84, -0.9], blade: [0.03, -0.96, 0.27], face: [0.1, -0.25, -0.96], elbowL: [0.4, 0.6, -0.8] },
    { grip: [0.12, 0.82, -0.88], blade: [0.03, -0.95, 0.3], face: [0.1, -0.28, -0.95] }, {}),
  backdefend: shot(BACK,
    { spine: [0.22, 0, 0], grip: [0.1, 1.12, -0.16], blade: [0.02, -0.98, 0.16], face: [0.1, -0.16, -0.98], elbowL: [0.3, 0.8, -0.8] },
    { grip: [0.1, 1.08, -0.14], blade: [0.02, -0.97, 0.22], face: [0.1, -0.2, -0.97] }, {}),
  leave: shot({ ...BACK, pelvis: [-0.2, 0.86, 0.12] },
    { spine: [0.2, 0, 0], grip: [-0.02, 1.36, 0.12], blade: [-0.05, 0.86, 0.5], face: [0.6, 0.35, -0.5] }, {}, {}),
  miss: shot(FRONT,
    { pelvis: [-0.08, 0.78, -0.42], spine: [0.44, -0.05, 0], footL: [0.08, ANKLE, -0.8, H + 0.7, 0], grip: [0.3, 0.9, -0.84], blade: [0.2, -0.95, 0.1], face: [0.4, 0, -0.9] },
    { grip: [0.36, 1.08, -0.92], blade: [0.42, -0.4, -0.8], face: [0.3, 0.6, -0.7] }, { head: [H + 2.8, 0.15, 0] }),
  edge: shot(FRONT,
    { pelvis: [-0.08, 0.78, -0.42], spine: [0.44, -0.05, 0], footL: [0.06, ANKLE, -0.8, H + 0.7, 0], grip: [0.28, 0.9, -0.86], blade: [0.16, -0.95, 0.12], face: [0.7, 0, -0.7] },
    { grip: [0.36, 1.06, -0.92], blade: [0.42, -0.5, -0.74], face: [0.3, 0.6, -0.7] }, { head: [H + 2.9, 0.15, 0] }),
};

/** Striker's pose. `t` is seconds from contact: negative before it. */
export function battingPose(clip: Clip, t: number): Pose {
  const s = SHOT_POSES[clip];
  return sample([[-0.95, STANCE], [-0.42, LIFT], [-0.13, s.step], [0, s.hit], [0.16, s.through], [0.42, s.finish], [1.5, s.finish], [2.1, WAIT_BAT]], t);
}
export const WAIT_BAT: Pose = pose({ pelvis: [-0.24, 0.93, 0], hips: [H + 0.6, 0.04, 0], spine: [0.08, 0, 0], head: [H + 1.2, 0, 0], footL: [-0.16, ANKLE, -0.2, H + 0.6, 0], footR: [-0.2, ANKLE, 0.2, H, 0], grip: [0.08, 0.9, -0.12], blade: [0.12, -0.98, 0.1], face: [0.3, 0, -1] }, STANCE);

// ---------------------------------------------------------------- running and bowling
const TAU = Math.PI * 2;
function leg(phase: number, stride: number, lift: number): [number, number, number] {
  const u = ((phase % 1) + 1) % 1;
  if (u < 0.42) return [ANKLE, stride * (1 - (u / 0.42) * 2), 0]; // on the ground, moving back
  const s = (u - 0.42) / 0.58;
  return [ANKLE + Math.sin(Math.PI * s) * lift, stride * (-1 + smooth(s) * 2), Math.sin(Math.PI * Math.min(1, s * 1.4)) * 0.9]; // swinging through
}
/** `phase` counts strides of both legs. `drive` 0..1 is effort. */
export function runPose(phase: number, drive = 1, bat = false): Pose {
  const L = leg(phase, 0.42 * drive, 0.34 * drive);
  const R = leg(phase + 0.5, 0.42 * drive, 0.34 * drive);
  const sw = Math.cos(phase * TAU);
  const bob = Math.abs(Math.sin(phase * TAU)) * 0.05 * drive;
  return pose({
    pelvis: [0, 0.89 + bob, 0], hips: [-sw * 0.12, 0.14 * drive, 0], spine: [0.1 * drive, sw * 0.22, 0], head: [0, 0.04, 0],
    footL: [0.09, L[0], L[1], 0.05, L[2]], footR: [-0.09, R[0], R[1], -0.05, R[2]],
    handL: [0.25 - 0.06 * Math.max(0, -sw), 1.1 - sw * 0.12, 0.12 - sw * 0.32], handR: [-0.25 + 0.06 * Math.max(0, sw), 1.1 + sw * 0.12, 0.12 + sw * 0.32],
    elbowL: [0.5, -0.3, -1], elbowR: [-0.5, -0.3, -1],
    grip: bat ? [-0.27, 1.05 + sw * 0.08, 0.2 + sw * 0.24] : STAND.grip, blade: [-0.1, -0.35, 0.93], face: [0, 1, 0.3], hold: 0,
  });
}

/** Right-arm bowler, `t` seconds from release. Mirror it for a left-armer. */
export function bowlPose(t: number, kind: 'pace' | 'spin', phase: number): Pose {
  const gatherAt = kind === 'pace' ? -0.42 : -0.5;
  const up = pose({ // leap: chest turned, front arm high
    pelvis: [0, 1.02, 0], hips: [-0.9, 0, 0], spine: [-0.1, -0.25, 0.08], head: [0, 0, 0], footL: [0.05, 0.42, 0.28, -0.3, 0.3], footR: [-0.02, ANKLE + 0.1, -0.2, -1.2, 0.3],
    handL: [0.12, 1.92, 0.28], handR: [-0.2, 1.22, -0.05], elbowL: [0.6, 0, 0.2], elbowR: [-0.6, -0.6, -0.5],
  });
  const stride = pose({ // back foot down, arm starting its circle behind
    pelvis: [0, 0.93, 0.06], hips: [-0.75, 0.02, 0], spine: [-0.14, -0.2, 0.1], footL: [0.04, 0.2, 0.75, -0.1, -0.2], footR: [-0.02, ANKLE, -0.42, -1.2, 0],
    handL: [0.2, 1.66, 0.62], handR: [-0.36, 0.92, -0.5], elbowL: [0.6, -0.3, 0], elbowR: [-0.7, 0, -0.7],
  });
  const release = pose({ // front leg braced, arm at the top
    pelvis: [0.02, 0.95, 0.42], hips: [0.1, 0.16, 0.05], spine: [0.12, 0.15, 0.22], head: [0, 0.08, 0.05], footL: [0.05, ANKLE, 0.86, 0, 0], footR: [-0.06, ANKLE + 0.09, -0.26, -0.8, 0.7],
    handL: [0.32, 1.02, 0.46], handR: [-0.1, 2.06, 0.62], elbowL: [0.7, 0.1, -0.8], elbowR: [-1, 0, 0.1],
  });
  const through = pose({ // arm across the body, back leg through
    pelvis: [0.02, 0.86, 0.92], hips: [0.55, 0.5, 0], spine: [0.42, 0.32, 0.05], head: [0, 0.1, 0], footL: [0.05, ANKLE, 0.86, 0.1, 0.35], footR: [-0.1, 0.3, 0.7, 0, 0.8],
    handL: [0.42, 1.25, 0.42], handR: [0.32, 0.62, 1.18], elbowL: [0.6, 0.4, -0.8], elbowR: [-0.3, 0.5, 0.6],
  });
  const slow = pose({ ...runPose(0.2, 0.6), pelvis: [0, 0.9, 1.5], footL: [0.1, ANKLE, 1.3, 0.1, 0.4], footR: [-0.1, ANKLE, 1.75, 0, 0], handL: [0.3, 1.0, 1.55], handR: [-0.3, 1.0, 1.65] });
  if (t < gatherAt - 0.12) return runPose(phase, kind === 'pace' ? 1 : 0.62);
  return sample([[gatherAt - 0.12, runPose(phase, kind === 'pace' ? 1 : 0.62)], [gatherAt, up], [-0.17, stride], [0, release], [0.2, through], [0.55, slow]], t);
}

// ---------------------------------------------------------------- fielding
export const READY: Pose = pose({
  pelvis: [0, 0.74, -0.1], hips: [0, 0.45, 0], spine: [0.42, 0, 0], head: [0, 0, 0], footL: [0.24, ANKLE, 0.02, 0.25, 0], footR: [-0.24, ANKLE, 0.02, -0.25, 0],
  handL: [0.2, 0.62, 0.36], handR: [-0.2, 0.62, 0.36], elbowL: [1, 0, -0.3], elbowR: [-1, 0, -0.3],
});
export const CROUCH: Pose = pose({ // keeper
  pelvis: [0, 0.44, -0.16], hips: [0, 0.5, 0], spine: [0.3, 0, 0], head: [0, -0.05, 0], footL: [0.22, ANKLE, 0.04, 0.35, 0.25], footR: [-0.22, ANKLE, 0.04, -0.35, 0.25],
  handL: [0.08, 0.36, 0.46], handR: [-0.08, 0.36, 0.46], elbowL: [1, 0, -0.1], elbowR: [-1, 0, -0.1],
});
const SCOOP: Pose = pose({
  pelvis: [0, 0.5, -0.05], hips: [0, 0.75, 0], spine: [0.6, 0, 0], head: [0, 0.35, 0], footL: [0.22, ANKLE, -0.12, 0.2, 0.5], footR: [-0.16, ANKLE, 0.24, -0.1, 0],
  handL: [0.1, 0.14, 0.52], handR: [-0.06, 0.14, 0.55], elbowL: [1, 0, -0.3], elbowR: [-1, 0, -0.3],
});
const COCK: Pose = pose({
  pelvis: [0, 0.9, -0.08], hips: [-0.9, 0, 0], spine: [-0.08, -0.3, 0.1], head: [0, 0, 0], footL: [0.08, ANKLE + 0.12, 0.42, 0, 0], footR: [-0.05, ANKLE, -0.24, -1.2, 0],
  handL: [0.25, 1.52, 0.55], handR: [-0.42, 1.62, -0.36], elbowL: [0.6, -0.5, 0], elbowR: [-1, 0.2, -0.2],
});
const HURL: Pose = pose({
  pelvis: [0, 0.9, 0.22], hips: [0.45, 0.25, 0], spine: [0.3, 0.35, 0], head: [0, 0, 0], footL: [0.08, ANKLE, 0.52, 0, 0], footR: [-0.1, ANKLE + 0.14, -0.22, -0.4, 0.8],
  handL: [0.36, 1.0, 0.1], handR: [0.02, 1.32, 0.86], elbowL: [0.7, 0, -0.8], elbowR: [-0.7, 0.4, 0.2],
});
const reach = (y: number, z = 0.42): Pose => pose({
  pelvis: [0, Math.min(0.95, 0.6 + y * 0.26), -0.06], hips: [0, y < 1 ? 0.35 : 0.02, 0], spine: [y < 1 ? 0.3 : -0.06, 0, 0], head: [0, y > 1.2 ? -0.35 : 0.1, 0], footL: [0.2, ANKLE, 0, 0.2, 0], footR: [-0.2, ANKLE, 0, -0.2, 0],
  handL: [0.06, y, z], handR: [-0.06, y, z], elbowL: [1, -0.6, 0], elbowR: [-1, -0.6, 0],
});
export const catchPose = (phase: number, y: number): Pose => mix(READY, reach(y), smooth(Math.min(1, phase)));
export const fieldPose = (phase: number): Pose => mix(READY, SCOOP, smooth(Math.min(1, phase * 1.4)));
export const throwPose = (phase: number): Pose => sample([[0, SCOOP], [0.45, COCK], [0.72, HURL], [1, STAND]], phase);
export const keepPose = (since: number, y: number): Pose => mix(CROUCH, reach(y, 0.4), smooth(Math.min(1, since)));
export function celebratePose(t: number, seed: number): Pose {
  const hop = Math.abs(Math.sin((t + seed) * 6)) * 0.22;
  const wave = Math.sin((t + seed) * 8) * 0.08;
  return pose({
    pelvis: [0, 0.95 + hop, 0], spine: [-0.1, 0, 0], head: [0, -0.2, 0], footL: [0.15, ANKLE + hop, 0, 0.2, hop * 2], footR: [-0.15, ANKLE + hop, 0, -0.2, hop * 2],
    handL: [0.36, 1.95 + hop + wave, 0.1], handR: [-0.36, 1.95 + hop - wave, 0.1], elbowL: [1, 0, 0], elbowR: [-1, 0, 0],
  });
}
export const batUp: Pose = pose({ handR: [-0.32, 1.96, 0.16], elbowR: [-1, 0, 0], grip: [-0.32, 2.0, 0.16], blade: [-0.12, 0.98, 0.1], face: [0, 0, 1], head: [0, -0.18, 0] });

// ---------------------------------------------------------------- umpires
export type Signal = 'four' | 'six' | 'out' | 'wide' | 'noball' | 'bye' | 'none';
export function umpirePose(signal: Signal, t: number): Pose {
  const base = pose({ handL: [0.1, 0.98, -0.14], handR: [-0.1, 0.98, -0.14], elbowL: [1, 0, -0.4], elbowR: [-1, 0, -0.4] });
  if (signal === 'none' || t <= 0) return base;
  const sway = Math.sin(t * 7) * 0.28;
  const to: Partial<Record<Signal, Partial<Pose>>> = {
    four: { handR: [-0.1 + sway, 1.24, 0.5], elbowR: [-1, -0.2, 0] },
    six: { handL: [0.24, 2.05, 0.05], handR: [-0.24, 2.05, 0.05], elbowL: [1, 0, 0], elbowR: [-1, 0, 0] },
    out: { handR: [-0.2, 2.0, 0.22], elbowR: [-1, 0, 0.2] },
    wide: { handL: [0.78, 1.46, 0.05], handR: [-0.78, 1.46, 0.05], elbowL: [0, -1, 0], elbowR: [0, -1, 0] },
    noball: { handR: [-0.78, 1.46, 0.05], elbowR: [0, -1, 0] },
    bye: { handR: [-0.24, 2.0, 0.05], elbowR: [-1, 0, 0] },
  };
  return mix(base, pose(to[signal] ?? {}, base), smooth(Math.min(1, t * 2.6)));
}
