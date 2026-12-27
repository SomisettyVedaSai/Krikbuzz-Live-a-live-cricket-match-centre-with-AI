/** Ground geometry and field settings, in metres. Origin: middle of the pitch. The bowler runs toward +z.
 *
 *  Seen from the usual camera behind the bowler, a right-hander's off side is on the left of the screen, which is +x.
 *  Shot angles come from the server for a right-hander: 0 behind the wicket, 90 point, 180 straight, 270 square leg.
 */

export interface Vec2 { x: number; z: number }

export const STUMPS_Z = 10.06;
export const CREASE_Z = 8.84;
export const ROPE = { x: 66, z: 71 };
export const STRIKER: Vec2 = { x: 0, z: CREASE_Z };
export const RELEASE_HEIGHT = { pace: 2.12, spin: 1.98 };

/** Angle in degrees and batting hand (1 right, -1 left) to a unit direction on the ground. */
export function direction(angle: number, hand: number): Vec2 {
  const a = (angle * Math.PI) / 180;
  return { x: Math.sin(a) * hand, z: Math.cos(a) };
}

/** Distance from the striker to the rope along a direction. */
export function ropeDistance(d: Vec2, from: Vec2 = STRIKER): number {
  const a = (d.x / ROPE.x) ** 2 + (d.z / ROPE.z) ** 2;
  const b = 2 * ((from.x * d.x) / ROPE.x ** 2 + (from.z * d.z) / ROPE.z ** 2);
  const c = (from.x / ROPE.x) ** 2 + (from.z / ROPE.z) ** 2 - 1;
  return (-b + Math.sqrt(b * b - 4 * a * c)) / (2 * a);
}

export function pointAt(angle: number, fraction: number, hand: number): Vec2 {
  const d = direction(angle, hand);
  const r = ropeDistance(d) * fraction;
  return { x: STRIKER.x + d.x * r, z: STRIKER.z + d.z * r };
}

export interface Slot { name: string; angle: number; frac: number }

const RING: Slot[] = [
  { name: 'Slip', angle: 11, frac: 0.235 },
  { name: 'Point', angle: 86, frac: 0.42 },
  { name: 'Cover', angle: 116, frac: 0.4 },
  { name: 'Mid-off', angle: 160, frac: 0.36 },
  { name: 'Mid-on', angle: 202, frac: 0.36 },
  { name: 'Midwicket', angle: 238, frac: 0.42 },
  { name: 'Square leg', angle: 274, frac: 0.42 },
  { name: 'Third man', angle: 34, frac: 0.92 },
  { name: 'Fine leg', angle: 330, frac: 0.92 },
];
const SPREAD: Slot[] = [
  { name: 'Short third', angle: 34, frac: 0.44 },
  { name: 'Point', angle: 84, frac: 0.44 },
  { name: 'Extra cover', angle: 134, frac: 0.4 },
  { name: 'Midwicket', angle: 226, frac: 0.42 },
  { name: 'Deep cover', angle: 106, frac: 0.93 },
  { name: 'Long-off', angle: 163, frac: 0.92 },
  { name: 'Long-on', angle: 198, frac: 0.92 },
  { name: 'Deep midwicket', angle: 243, frac: 0.93 },
  { name: 'Deep square leg', angle: 288, frac: 0.93 },
];

/** A typical field for the phase. Real placements are not in any free feed, so these are always labelled as typical. */
export function fieldSetting(powerplay: boolean, spin: boolean): Slot[] {
  if (powerplay) return spin ? RING.map((s) => (s.name === 'Slip' ? { ...s, frac: 0.12, angle: 16 } : s)) : RING;
  return SPREAD;
}

export function regionName(angle: number): string {
  const a = ((angle % 360) + 360) % 360;
  const bands: Array<[number, string]> = [
    [8, 'behind the wicket'], [48, 'third man'], [78, 'backward point'], [100, 'point'], [130, 'cover'], [148, 'extra cover'], [172, 'mid-off'],
    [188, 'straight'], [212, 'mid-on'], [254, 'midwicket'], [284, 'square leg'], [314, 'backward square leg'], [352, 'fine leg'], [361, 'behind the wicket'],
  ];
  return bands.find(([hi]) => a < hi)![1];
}

/** Small seeded generator, so every viewer sees the same scene for the same ball. */
export function seeded(key: string): () => number {
  let h = 1779033703 ^ key.length;
  for (let i = 0; i < key.length; i++) {
    h = Math.imul(h ^ key.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  return () => {
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  };
}
