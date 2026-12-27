/** One cricketer: a skinned CC0 body, joint solving, and kit made from simple shapes. */
import * as THREE from 'three';
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { Pose } from './poses';

const NAMES = ['pelvis', 'spine', 'chest', 'neck', 'head', 'clavL', 'armL', 'foreL', 'handL', 'clavR', 'armR', 'foreR', 'handR', 'thighL', 'shinL', 'footL', 'thighR', 'shinR', 'footR'] as const;
type BoneName = (typeof NAMES)[number];
type Side = 'L' | 'R';

export interface Kit {
  shirt: THREE.Material; trousers: THREE.Material; skin: THREE.Material; shoes: THREE.Material; accent: THREE.Material; white: THREE.Material; dark: THREE.Material; wood: THREE.Material; grille: THREE.Material;
}
export type Role = 'batter' | 'keeper' | 'fielder' | 'umpire';

const HAND_IN_GLOVE = 0.5; // the bare hand shrinks so the glove covers it

interface Limb { a: number; b: number; upper: THREE.Vector3; lower: THREE.Vector3; pole: THREE.Vector3 }

const v = () => new THREE.Vector3();
const q = () => new THREE.Quaternion();
const T = { root: v(), hip: v(), dir: v(), pole: v(), mid: v(), end: v(), x: v(), y: v(), z: v(), tmp: v(), m: new THREE.Matrix4(), q1: q(), q2: q(), q3: q(), e: new THREE.Euler() };

/** Rotation taking the axes (along, bend) of the rest limb onto the wanted ones. Keeps the twist stable. */
function aim(out: THREE.Quaternion, restAlong: THREE.Vector3, restBend: THREE.Vector3, along: THREE.Vector3, bend: THREE.Vector3): void {
  const basis = (a: THREE.Vector3, b: THREE.Vector3) => {
    T.x.copy(a).normalize();
    T.z.crossVectors(T.x, b).normalize();
    T.y.crossVectors(T.z, T.x);
    return T.m.makeBasis(T.x, T.y, T.z);
  };
  T.q1.setFromRotationMatrix(basis(restAlong, restBend)).invert();
  T.q2.setFromRotationMatrix(basis(along, bend));
  out.copy(T.q2).multiply(T.q1);
}

export class Figure {
  readonly root = new THREE.Group();
  readonly bones = {} as Record<BoneName, THREE.Bone>;
  readonly bat: THREE.Group | null = null;
  private world = {} as Record<BoneName, THREE.Quaternion>;
  private limbs = {} as Record<'armL' | 'armR' | 'legL' | 'legR', Limb>;
  private plate: THREE.Mesh | null = null;

  constructor(template: THREE.Object3D, readonly role: Role, kit: Kit, opts: { name?: string; number?: string } = {}) {
    const body = clone(template);
    body.traverse((o) => {
      if ((o as THREE.Bone).isBone) this.bones[o.name as BoneName] = o as THREE.Bone;
      const m = o as THREE.SkinnedMesh;
      if (m.isSkinnedMesh) {
        const name = (m.material as THREE.Material).name as 'shirt' | 'trousers' | 'skin';
        m.material = kit[name];
        m.castShadow = true;
        m.receiveShadow = false;
        m.frustumCulled = false;
      }
    });
    this.root.add(body);
    for (const n of NAMES) this.world[n] = q();
    for (const s of ['L', 'R'] as Side[]) {
      this.limbs[`arm${s}`] = this.measure(`fore${s}`, `hand${s}`, new THREE.Vector3(s === 'L' ? 0.5 : -0.5, 0, -1));
      this.limbs[`leg${s}`] = this.measure(`shin${s}`, `foot${s}`, new THREE.Vector3(0, 0, 1));
    }
    this.dress(kit);
    if (role === 'batter') (this as { bat: THREE.Group | null }).bat = this.makeBat(kit);
    if (opts.name) this.setName(opts.name, kit);
  }

  private measure(mid: BoneName, end: BoneName, pole: THREE.Vector3): Limb {
    const upper = this.bones[mid].position.clone();
    const lower = this.bones[end].position.clone();
    // the way the joint bends at rest, as seen from the straight line between its ends
    const line = upper.clone().add(lower).normalize();
    const bend = upper.clone().addScaledVector(line, -upper.dot(line));
    return { a: upper.length(), b: lower.length(), upper: upper.clone().normalize(), lower: lower.clone().normalize(), pole: bend.length() > 0.004 ? bend.normalize() : pole.clone() };
  }

  // ---------- kit ----------
  private attach(bone: BoneName, mesh: THREE.Object3D, x: number, y: number, z: number): THREE.Object3D {
    mesh.position.set(x, y, z);
    mesh.traverse((o) => { (o as THREE.Mesh).castShadow = true; });
    this.bones[bone].add(mesh);
    return mesh;
  }

  private dress(kit: Kit): void {
    const mesh = (g: THREE.BufferGeometry, m: THREE.Material) => new THREE.Mesh(g, m);
    const eye = GEO.eye;
    for (const s of [1, -1]) this.attach('head', mesh(eye, kit.white), 0.032 * s, 0.064, 0.072);
    for (const s of [1, -1]) this.attach('head', mesh(GEO.pupil, kit.dark), 0.032 * s, 0.064, 0.0835);
    for (const s of ['L', 'R'] as Side[]) this.attach(`foot${s}`, mesh(GEO.shoe, kit.shoes), 0, -0.075, 0.055);
    if (this.role === 'batter' || this.role === 'keeper') {
      this.attach('head', mesh(GEO.helmet, kit.accent), 0, 0.088, 0.008);
      this.attach('head', mesh(GEO.peak, kit.accent), 0, 0.105, 0.105);
      this.attach('head', mesh(GEO.grille, kit.grille), 0, 0.012, 0.03);
      for (const s of ['L', 'R'] as Side[]) {
        const shin = this.bones[`foot${s}`].position;
        const pad = mesh(GEO.pad, kit.white);
        pad.castShadow = true;
        pad.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), shin.clone().normalize());
        this.bones[`shin${s}`].add(pad);
        const glove = mesh(GEO.glove, this.role === 'keeper' ? kit.accent : kit.white);
        const palm = this.limbs[`arm${s}`].lower.clone().multiplyScalar(this.role === 'keeper' ? 0.085 : 0.07);
        this.bones[`hand${s}`].scale.setScalar(HAND_IN_GLOVE);
        glove.scale.setScalar(1 / HAND_IN_GLOVE);
        if (this.role === 'keeper') glove.scale.multiply(new THREE.Vector3(1.3, 1.3, 1.4));
        palm.divideScalar(HAND_IN_GLOVE);
        glove.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), this.limbs[`arm${s}`].lower);
        this.attach(`hand${s}`, glove, palm.x, palm.y, palm.z);
      }
    } else {
      const capMat = this.role === 'umpire' ? kit.white : kit.accent;
      this.attach('head', mesh(GEO.cap, capMat), 0, 0.098, 0.008);
      this.attach('head', mesh(this.role === 'umpire' ? GEO.brimWide : GEO.brim, capMat), 0, 0.112, this.role === 'umpire' ? 0.008 : 0.118);
      this.attach('head', mesh(GEO.hair, kit.dark), 0, 0.068, -0.012);
    }
  }

  private makeBat(kit: Kit): THREE.Group {
    const bat = new THREE.Group();
    const blade = new THREE.Mesh(GEO.blade, kit.wood);
    blade.position.y = -0.58;
    const handle = new THREE.Mesh(GEO.handle, kit.dark);
    handle.position.y = -0.14;
    bat.add(blade, handle);
    bat.traverse((o) => { (o as THREE.Mesh).castShadow = true; });
    this.root.add(bat);
    return bat;
  }

  /** Name on the back of the shirt, from the match data. */
  setName(name: string, _kit: Kit): void {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 64;
    const c = canvas.getContext('2d')!;
    const short = (name.split(' ').pop() ?? name).toUpperCase();
    c.fillStyle = '#fff';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    let size = 46;
    do { c.font = `800 ${size}px "Anek Latin Variable", Arial, sans-serif`; size -= 2; } while (c.measureText(short).width > 244 && size > 16);
    c.fillText(short, 128, 34);
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    if (this.plate) { (this.plate.material as THREE.MeshBasicMaterial).map?.dispose(); (this.plate.material as THREE.Material).dispose(); this.bones.chest.remove(this.plate); }
    this.plate = new THREE.Mesh(GEO.plate, new THREE.MeshStandardMaterial({ map, transparent: true, depthWrite: false, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -2 }));
    this.plate.position.set(0, 0.2, -0.128);
    this.plate.rotation.set(-0.12, Math.PI, 0, 'YXZ');
    this.bones.chest.add(this.plate);
  }

  // ---------- posing ----------
  place(x: number, z: number, yaw: number, y = 0): void {
    this.root.position.set(x, y, z);
    this.root.rotation.y = yaw;
  }

  private setWorld(bone: BoneName, parent: THREE.Quaternion, worldQ: THREE.Quaternion): void {
    this.world[bone].copy(worldQ);
    this.bones[bone].quaternion.copy(T.q3.copy(parent).invert()).multiply(worldQ);
  }

  private follow(bone: BoneName, parent: BoneName): void { // no extra rotation of its own
    this.bones[bone].quaternion.identity();
    this.world[bone].copy(this.world[parent]);
  }

  /** Position of a bone in the player's space, from the bones above it. */
  private at(out: THREE.Vector3, chain: BoneName[]): THREE.Vector3 {
    out.copy(this.bones.pelvis.position);
    for (let i = 1; i < chain.length; i++) out.add(T.tmp.copy(this.bones[chain[i]].position).applyQuaternion(this.world[chain[i - 1]]));
    return out;
  }

  private solve(limb: Limb, from: THREE.Vector3, to: THREE.Vector3, bend: THREE.Vector3, upper: BoneName, lower: BoneName, parent: BoneName): void {
    T.dir.subVectors(to, from);
    const reach = limb.a + limb.b;
    const d = Math.max(Math.abs(limb.a - limb.b) + 0.02, Math.min(reach - 0.004, T.dir.length()));
    T.dir.normalize();
    T.pole.copy(bend).addScaledVector(T.dir, -bend.dot(T.dir));
    if (T.pole.lengthSq() < 1e-6) T.pole.set(0, 0, 1).addScaledVector(T.dir, -T.dir.z);
    T.pole.normalize();
    const cos = (limb.a * limb.a + d * d - limb.b * limb.b) / (2 * limb.a * d);
    const sin = Math.sqrt(Math.max(0, 1 - cos * cos));
    T.mid.copy(T.dir).multiplyScalar(cos).addScaledVector(T.pole, sin); // unit vector along the upper bone
    T.end.copy(T.dir).multiplyScalar(d).addScaledVector(T.mid, -limb.a).normalize(); // and along the lower one
    const out = new THREE.Quaternion();
    aim(out, limb.upper, limb.pole, T.mid, T.pole);
    this.setWorld(upper, this.world[parent], out);
    aim(out, limb.lower, limb.pole, T.end, T.pole);
    this.setWorld(lower, this.world[upper], out);
  }

  apply(p: Pose): void {
    const b = this.bones;
    b.pelvis.position.set(...p.pelvis);
    const hips = q().setFromEuler(T.e.set(p.hips[1], p.hips[0], p.hips[2], 'YXZ'));
    this.world.pelvis.copy(hips);
    b.pelvis.quaternion.copy(hips);
    const half = q().setFromEuler(T.e.set(p.spine[0] / 2, p.spine[1] / 2, p.spine[2] / 2, 'YXZ'));
    this.setWorld('spine', this.world.pelvis, T.q1.copy(this.world.pelvis).multiply(half));
    this.setWorld('chest', this.world.spine, T.q1.copy(this.world.spine).multiply(half));
    // the neck takes 40% of the turn, the head the rest, and neither turns like an owl
    const look = q().setFromEuler(T.e.set(p.head[1], p.head[0], p.head[2], 'YXZ'));
    const local = q().copy(this.world.chest).invert().multiply(look);
    const angle = 2 * Math.acos(Math.min(1, Math.abs(local.w)));
    if (angle > 1.35) local.slerp(q(), 1 - 1.35 / angle);
    const neck = q().slerp(local, 0.4);
    this.setWorld('neck', this.world.chest, T.q1.copy(this.world.chest).multiply(neck));
    this.setWorld('head', this.world.neck, T.q1.copy(this.world.chest).multiply(local));

    for (const s of ['L', 'R'] as Side[]) {
      const foot = s === 'L' ? p.footL : p.footR;
      const from = this.at(v(), ['pelvis', `thigh${s}`]);
      const to = v().set(foot[0], foot[1], foot[2]);
      const kneeYaw = foot[3] * 0.65 + p.hips[0] * 0.35;
      this.solve(this.limbs[`leg${s}`], from, to, v().set(Math.sin(kneeYaw), 0.05, Math.cos(kneeYaw)), `thigh${s}`, `shin${s}`, 'pelvis');
      this.setWorld(`foot${s}`, this.world[`shin${s}`], T.q1.setFromEuler(T.e.set(foot[4], foot[3], 0, 'YXZ')));
    }

    const down = v().set(...p.blade).normalize();
    const grip = v().set(...p.grip);
    for (const s of ['L', 'R'] as Side[]) {
      this.follow(`clav${s}`, 'chest');
      const from = this.at(v(), ['pelvis', 'spine', 'chest', `clav${s}`, `arm${s}`]);
      const to = v().set(...(s === 'L' ? p.handL : p.handR));
      if (p.hold > 0) {
        // Top hand is the one nearer the bowler: left for a right-hander. `topHand` is set by the stage.
        const along = (s === this.topHand ? 0.06 : 0.17);
        const onBat = v().copy(grip).addScaledVector(down, along);
        onBat.addScaledVector(v().subVectors(onBat, from).normalize(), -0.075); // the wrist sits behind the palm
        to.lerp(onBat, p.hold);
      }
      this.solve(this.limbs[`arm${s}`], from, to, v().set(...(s === 'L' ? p.elbowL : p.elbowR)), `arm${s}`, `fore${s}`, `clav${s}`);
      this.follow(`hand${s}`, `fore${s}`);
    }
    if (this.bat) {
      this.bat.position.copy(grip);
      const up = v().copy(down).negate();
      const face = v().set(...p.face).addScaledVector(up, -v().set(...p.face).dot(up)).normalize();
      this.bat.quaternion.setFromRotationMatrix(T.m.makeBasis(v().crossVectors(up, face), up, face));
      if (p.hold < 0.5) { // carried in the bottom hand while running
        const hand = this.at(v(), ['pelvis', 'spine', 'chest', 'clavR', 'armR', 'foreR', 'handR']);
        this.bat.position.copy(hand).addScaledVector(up, 0.12);
      }
    }
  }

  topHand: Side = 'L';

  handPosition(side: Side, out: THREE.Vector3): THREE.Vector3 {
    this.at(out, ['pelvis', 'spine', 'chest', `clav${side}`, `arm${side}`, `fore${side}`, `hand${side}`]);
    out.add(T.tmp.copy(this.limbs[`arm${side}`].lower).multiplyScalar(0.09).applyQuaternion(this.world[`hand${side}`]));
    return out.applyAxisAngle(new THREE.Vector3(0, 1, 0), this.root.rotation.y).add(this.root.position);
  }
}

function bladeGeometry(): THREE.BufferGeometry {
  // flat face, swollen back, rounded toe and shoulders
  const outline = new THREE.Shape();
  outline.moveTo(-0.018, 0.29);
  outline.quadraticCurveTo(-0.054, 0.28, -0.054, 0.2);
  outline.lineTo(-0.054, -0.25);
  outline.quadraticCurveTo(-0.054, -0.285, -0.02, -0.285);
  outline.lineTo(0.02, -0.285);
  outline.quadraticCurveTo(0.054, -0.285, 0.054, -0.25);
  outline.lineTo(0.054, 0.2);
  outline.quadraticCurveTo(0.054, 0.28, 0.018, 0.29);
  const g = new THREE.ExtrudeGeometry(outline, { depth: 0.022, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.004, bevelSegments: 2, curveSegments: 5 });
  g.translate(0, 0, -0.022);
  return g;
}

/** Batting pad from the instep to above the knee: upright bolsters on the shin, three rolls across the knee. */
function padGeometry(): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(1, 1, 0.58, 22, 30, true, -Math.PI * 0.6, Math.PI * 1.2);
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i) + 0.29; // 0 at the instep
    const a = Math.atan2(p.getX(i), p.getZ(i));
    const shin = 0.078 + 0.018 * Math.min(1, y / 0.34);
    const bolster = y < 0.33 ? 0.005 * Math.abs(Math.cos(a * 5)) : 0;
    const rolls = y >= 0.33 && y < 0.47 ? 0.016 * Math.abs(Math.sin(((y - 0.33) / 0.14) * Math.PI * 3)) + 0.008 : 0;
    const top = y > 0.47 ? 0.012 - (y - 0.47) * 0.1 : 0;
    const r = shin + bolster + rolls + top;
    const wing = Math.abs(a) > 1.35 ? 0.92 : 1;
    p.setXYZ(i, Math.sin(a) * r * 0.98 * wing, y - 0.43, Math.cos(a) * r * 1.02 + 0.006);
  }
  g.computeVertexNormals();
  return g;
}

/** Cricket shoe: rounded toe, flat sole, higher at the heel. Origin on the ground under the ankle. */
function shoeGeometry(): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(1, 16, 12);
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const heel = Math.max(0, -z);
    const top = y > 0 ? 0.055 + 0.055 * Math.max(0, 0.55 - z) ** 0.8 : 0.0;
    p.setXYZ(i, x * (0.047 - 0.007 * heel + 0.004 * Math.max(0, z)), y > 0 ? 0.022 + y * top : Math.max(0, 0.022 + y * 0.05), z * 0.142);
  }
  g.computeVertexNormals();
  return g;
}

const GEO = {
  shoe: shoeGeometry(),
  eye: new THREE.SphereGeometry(0.0125, 8, 6),
  pupil: new THREE.SphereGeometry(0.0052, 6, 5),
  helmet: new THREE.SphereGeometry(0.128, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.6).scale(0.92, 1.02, 1.08),
  peak: new THREE.CylinderGeometry(0.108, 0.112, 0.012, 14, 1, false, -Math.PI / 2, Math.PI).scale(0.95, 1, 0.62),
  grille: grille(),
  cap: new THREE.SphereGeometry(0.112, 16, 9, 0, Math.PI * 2, 0, Math.PI * 0.5).scale(0.93, 0.92, 1.06),
  brim: new THREE.CylinderGeometry(0.088, 0.092, 0.009, 14, 1, false, -Math.PI / 2, Math.PI).scale(1, 1, 0.9),
  brimWide: new THREE.CylinderGeometry(0.19, 0.195, 0.01, 22),
  hair: new THREE.SphereGeometry(0.104, 14, 9, 0, Math.PI * 2, 0, Math.PI * 0.62).scale(0.94, 1.05, 1.0),
  pad: padGeometry(),
  glove: new THREE.SphereGeometry(0.06, 10, 8).scale(1.0, 0.86, 1.3),
  blade: bladeGeometry(),
  handle: new THREE.CylinderGeometry(0.0165, 0.0175, 0.31, 10),
  plate: new THREE.PlaneGeometry(0.29, 0.0725),
};

function grille(): THREE.BufferGeometry {
  const curve = new THREE.EllipseCurve(0, 0, 0.098, 0.128, -0.15 * Math.PI, 1.15 * Math.PI);
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 4; i++) {
    const pts = curve.getPoints(14).map((p) => new THREE.Vector3(p.x, -i * 0.027, p.y));
    parts.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 14, 0.0032, 4));
  }
  // merge by hand: same attributes, small counts
  const pos: number[] = [], nor: number[] = [], idx: number[] = [];
  for (const g of parts) {
    const base = pos.length / 3;
    pos.push(...(g.attributes.position.array as Float32Array));
    nor.push(...(g.attributes.normal.array as Float32Array));
    idx.push(...Array.from(g.index!.array, (n) => n + base));
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setIndex(idx);
  return out;
}
