/** Plays a reconstruction plan in the stadium. Owns the renderer, the clock and the cameras. */
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { CREASE_Z, ROPE, STRIKER, STUMPS_Z, direction, ropeDistance } from './field';
import { Figure, type Kit } from './figure';
import { CROUCH, READY, STAND, WAIT_BAT, batUp, battingPose, bowlPose, catchPose, celebratePose, fieldPose, keepPose, mirror, mix, runPose, throwPose, umpirePose, type Pose, type Signal } from './poses';
import { batterAt, fielderAt, type Plan } from './recon';
import { buildStadium, type Quality, type ScoreInfo, type Stadium } from './stadium';

export type CameraMode = 'broadcast' | 'tactical' | 'batter' | 'bowler' | 'boundary' | 'free' | 'hero' | 'bat';
export interface Look { batting: string; bowling: string }
export interface StageOptions { quality: Quality; reducedMotion: boolean; labels: HTMLElement | null }
export interface Clock { time: number; duration: number; playing: boolean; plan: Plan | null }

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const TRAIL = 40;

let template: Promise<THREE.Object3D> | null = null;
const loadTemplate = () => (template ??= new GLTFLoader().loadAsync('/models/cricketer.glb').then((g) => g.scene));

export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(20, 1, 0.1, 600);
  private controls: OrbitControls;
  private stadium: Stadium;
  private sun: THREE.DirectionalLight;
  private figures: { striker: Figure; other: Figure; keeper: Figure; bowler: Figure; field: Figure[]; umpires: Figure[] };
  private kits: { bat: Kit; bowl: Kit; ump: Kit };
  private ball: THREE.Mesh;
  private ballShadow: THREE.Mesh;
  private bounceMark: THREE.Mesh;
  private trail: THREE.Mesh;
  private route: THREE.Group = new THREE.Group();
  private discs: THREE.Mesh[] = [];
  private labels = new Map<string, HTMLElement>();

  private plan: Plan | null = null;
  private t = 0;
  private from = 0;
  private to = 1;
  private tail = 1;
  private running = false;
  private rate = 1;
  /** The clock waits here until a new plan arrives: the moment of contact in Super Over. */
  private hold: number | null = null;
  private mode: CameraMode = 'broadcast';
  private zoom = 1;
  private look = new THREE.Vector3(0, 1, 5);
  private fov = 20;
  private snap = true;
  private raf = 0;
  private last = 0;
  private wall = 0;
  private lastPaint = 0;
  private visible = true;
  private disposed = false;
  private width = 2;
  private height = 2;
  onClock: (c: Clock) => void = () => {};
  onEvent: (kind: 'release' | 'contact' | 'result', plan: Plan) => void = () => {};
  onUserCamera: () => void = () => {};
  private fired = { release: false, contact: false, result: false };

  static async create(canvas: HTMLCanvasElement, options: StageOptions): Promise<Stage> {
    const body = await loadTemplate();
    await document.fonts?.load('800 40px "Anek Latin Variable"').catch(() => undefined);
    return new Stage(canvas, options, body);
  }

  private constructor(private canvas: HTMLCanvasElement, private options: StageOptions, body: THREE.Object3D) {
    const { quality } = options;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: quality !== 'low', powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, { low: 1, medium: 1.5, high: 2 }[quality]));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    this.renderer.shadowMap.enabled = quality !== 'low';
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    this.scene.background = new THREE.Color('#0d1512');
    this.scene.fog = new THREE.Fog('#1f2e28', 155, 470);
    this.scene.add(new THREE.HemisphereLight('#dcebff', '#53704a', 1.15));
    this.sun = new THREE.DirectionalLight('#fff7e6', 2.5);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.setScalar(quality === 'high' ? 2048 : 1024);
    const s = this.sun.shadow.camera;
    s.left = s.bottom = -19; s.right = s.top = 19; s.near = 10; s.far = 140;
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.03;
    this.scene.add(this.sun, this.sun.target);
    const fill = new THREE.DirectionalLight('#cfe3ff', 0.9);
    fill.position.set(-50, 60, -40);
    this.scene.add(fill);

    this.stadium = buildStadium(quality);
    this.scene.add(this.stadium.group, this.route);

    const m = (color: string, roughness = 0.82, extra: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ color, roughness, ...extra });
    const common = {
      skin: m('#bd8a68', 0.7), shoes: m('#eef0ee', 0.6), white: m('#f3f3ee', 0.8, { side: THREE.DoubleSide }), dark: m('#1d1a18', 0.8), wood: m('#dcbd8c', 0.55), grille: m('#5a646b', 0.35, { metalness: 0.7 }),
    };
    const kit = (shirt: string, trousers: string, accent: string): Kit => ({ ...common, shirt: m(shirt), trousers: m(trousers), accent: m(accent, 0.45) });
    this.kits = { bat: kit('#1f6fd6', '#1c5fb8', '#17407c'), bowl: kit('#3b4147', '#33383d', '#1c2023'), ump: kit('#d9dfe2', '#23292c', '#e8ece9') };
    const make = (role: 'batter' | 'keeper' | 'fielder' | 'umpire', k: Kit) => { const f = new Figure(body, role, k); this.scene.add(f.root); return f; };
    this.figures = {
      striker: make('batter', this.kits.bat), other: make('batter', this.kits.bat), keeper: make('keeper', this.kits.bowl), bowler: make('fielder', this.kits.bowl),
      field: Array.from({ length: 9 }, () => make('fielder', this.kits.bowl)), umpires: [make('umpire', this.kits.ump), make('umpire', this.kits.ump)],
    };

    this.ball = new THREE.Mesh(new THREE.SphereGeometry(0.0364, 16, 12), new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: '#ffffff', emissiveIntensity: 0.55, roughness: 0.4 }));
    this.ballShadow = new THREE.Mesh(new THREE.CircleGeometry(0.09, 14).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#000', transparent: true, opacity: 0.4, depthWrite: false }));
    this.bounceMark = new THREE.Mesh(new THREE.RingGeometry(0.11, 0.21, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#ffd36e', transparent: true, opacity: 0, depthWrite: false, toneMapped: false }));
    this.bounceMark.position.y = 0.022;
    this.bounceMark.visible = false;
    const ribbon = new THREE.BufferGeometry();
    ribbon.setAttribute('position', new THREE.BufferAttribute(new Float32Array(TRAIL * 6), 3));
    ribbon.setAttribute('color', new THREE.BufferAttribute(new Float32Array(TRAIL * 8), 4));
    ribbon.setIndex(Array.from({ length: TRAIL - 1 }, (_, i) => [i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2]).flat());
    this.trail = new THREE.Mesh(ribbon, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
    this.trail.frustumCulled = false;
    this.scene.add(this.ball, this.ballShadow, this.bounceMark, this.trail);

    // from above, people are too small to read: discs stand in for them
    const disc = new THREE.CircleGeometry(1.75, 26).rotateX(-Math.PI / 2);
    const rim = new THREE.RingGeometry(1.75, 2.15, 30).rotateX(-Math.PI / 2);
    this.discs = this.everyone().map((f) => {
      const d = new THREE.Mesh(disc, new THREE.MeshBasicMaterial({ color: '#fff', depthTest: false, transparent: true, toneMapped: false }));
      const r = new THREE.Mesh(rim, new THREE.MeshBasicMaterial({ color: f.role === 'umpire' ? '#888' : '#fff', depthTest: false, transparent: true, toneMapped: false }));
      d.renderOrder = 5; r.renderOrder = 6;
      d.add(r);
      d.visible = false;
      this.scene.add(d);
      return d;
    });

    this.controls = new OrbitControls(this.camera, canvas);
    Object.assign(this.controls, { enableDamping: true, dampingFactor: 0.08, minDistance: 2.5, maxDistance: 170, maxPolarAngle: Math.PI * 0.495, rotateSpeed: 0.6, zoomSpeed: 0.8 });
    this.controls.enabled = false;
    canvas.addEventListener('pointerdown', this.grab, { passive: true });
    canvas.addEventListener('wheel', this.wheel, { passive: false });
    document.addEventListener('visibilitychange', this.wake);
    this.idle();
    this.wake();
  }

  private everyone(): Figure[] { const f = this.figures; return [f.striker, f.other, f.keeper, f.bowler, ...f.field]; }

  private placeDiscs(): void {
    const on = this.mode === 'tactical';
    this.everyone().forEach((f, i) => {
      const d = this.discs[i];
      d.visible = on;
      if (!on) return;
      (d.material as THREE.MeshBasicMaterial).color.copy(((i < 2 ? this.kits.bat : this.kits.bowl).shirt as THREE.MeshStandardMaterial).color);
      const nudge = i === 0 ? -1.3 : i === 1 ? -1.6 : 0; // keep the batters off the stumps
      d.position.set(f.root.position.x + nudge, 0.4, f.root.position.z);
      d.scale.setScalar(i < 2 ? 0.9 : 1.1);
    });
  }

  // ---------------------------------------------------------------- outside control
  setLook(l: Look): void {
    const paint = (kit: Kit, colour: string) => {
      const c = new THREE.Color(colour);
      const hsl = { h: 0, s: 0, l: 0 };
      c.getHSL(hsl);
      (kit.shirt as THREE.MeshStandardMaterial).color.setHSL(hsl.h, hsl.s, clamp(hsl.l, 0.16, 0.6));
      (kit.trousers as THREE.MeshStandardMaterial).color.setHSL(hsl.h, hsl.s * 0.95, clamp(hsl.l * 0.86, 0.13, 0.52));
      (kit.accent as THREE.MeshStandardMaterial).color.setHSL(hsl.h, hsl.s, clamp(hsl.l * 0.5, 0.08, 0.32));
    };
    paint(this.kits.bat, l.batting);
    paint(this.kits.bowl, l.bowling);
  }

  setScore(s: ScoreInfo): void { this.stadium.setScore(s); this.paintSoon(); }

  /** Loads a ball. `budget` is the time until the next live ball: the run-up is trimmed and the tail quickened to fit. */
  load(plan: Plan, options: { autoplay: boolean; budget?: number }): void {
    this.plan = plan;
    const { figures: f } = this;
    const name = (fig: Figure, n: string, kit: Kit) => { if (fig.root.userData.name !== n) { fig.root.userData.name = n; fig.setName(n, kit); } };
    name(f.striker, plan.ball.batsman, this.kits.bat);
    name(f.other, plan.ball.non_striker, this.kits.bat);
    name(f.bowler, plan.ball.bowler, this.kits.bowl);
    if (plan.fielders[0].name) name(f.keeper, plan.fielders[0].name, this.kits.bowl);
    f.striker.topHand = plan.hand === 1 ? 'L' : 'R';
    f.other.topHand = 'L';

    this.from = 0;
    this.to = plan.end;
    this.tail = 1;
    this.hold = null;
    if (options.budget) {
      this.from = Math.max(0, plan.release - 0.45);
      const before = plan.contact - this.from;
      const room = Math.max(0.7, options.budget - before - 0.2);
      this.tail = clamp((plan.end - plan.contact) / room, 1, 2.6);
      this.to = Math.min(plan.end, plan.contact + room * this.tail);
    }
    this.t = this.from;
    this.fired = { release: false, contact: false, result: false };
    this.snap = this.mode !== 'free' && this.mode !== 'tactical';
    this.drawRoute(plan);
    this.setLabels(plan);
    if (this.options.reducedMotion && !options.autoplay) this.t = this.to;
    this.running = options.autoplay && !this.options.reducedMotion;
    if (options.autoplay && this.options.reducedMotion) { this.t = Math.min(plan.end, plan.arrive + 0.3); this.fire('result'); } // a still of the outcome
    this.tell();
    this.wake();
  }

  play(): void {
    if (!this.plan) return;
    if (this.t >= this.to - 0.01) { this.t = this.from = 0; this.to = this.plan.end; this.tail = 1; this.fired = { release: false, contact: false, result: false }; }
    this.running = true;
    this.tell();
    this.wake();
  }
  pause(): void { this.running = false; this.tell(); }
  replay(): void { if (this.plan) { this.from = 0; this.to = this.plan.end; this.tail = 1; this.t = 0; this.fired = { release: false, contact: false, result: false }; this.running = true; this.snap = true; this.tell(); this.wake(); } }
  seek(t: number): void { if (this.plan) { this.from = 0; this.to = this.plan.end; this.t = clamp(t, 0, this.plan.end); this.running = false; this.tell(); this.paintSoon(); } }
  setRate(r: number): void { this.rate = r; }
  holdAt(t: number | null): void { this.hold = t; }
  /** Changes what happens next without starting the ball again. Time is kept relative to the moment of contact. */
  swap(plan: Plan): void {
    if (!this.plan) return;
    this.t = this.t - this.plan.contact + plan.contact;
    this.plan = plan;
    this.to = plan.end;
    this.tail = 1;
    this.fired.contact = this.fired.result = false;
    this.drawRoute(plan);
    this.setLabels(plan);
    this.running = true;
    this.wake();
  }
  get clock(): Clock { return { time: this.t, duration: this.plan?.end ?? 0, playing: this.running, plan: this.plan }; }

  setCamera(mode: CameraMode): void {
    this.mode = mode;
    this.zoom = 1;
    this.snap = true;
    this.controls.enabled = mode === 'free';
    if (mode === 'free') {
      this.controls.target.copy(this.look.lengthSq() > 0 ? this.look : new THREE.Vector3(0, 1, 2));
      if (this.camera.position.y > 60) this.camera.position.set(-22, 12, -26);
      this.controls.update();
    }
    this.paintSoon();
  }
  resetCamera(): void {
    this.zoom = 1;
    this.snap = true;
    if (this.mode === 'free') { this.camera.position.set(-20, 11, -24); this.controls.target.set(0, 1, 2); this.fov = 34; this.controls.update(); }
    this.paintSoon();
  }
  zoomBy(factor: number): void {
    if (this.mode === 'free') { const d = this.camera.position.clone().sub(this.controls.target).multiplyScalar(factor); this.camera.position.copy(this.controls.target).add(d.clampLength(2.5, 170)); this.controls.update(); } else this.zoom = clamp(this.zoom * factor, 0.35, 1.8);
    this.paintSoon();
  }

  resize(w: number, h: number): void {
    if (!w || !h || (w === this.width && h === this.height)) return;
    this.width = w;
    this.height = h;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.snap = true;
    this.paintSoon();
  }
  setVisible(v: boolean): void { this.visible = v; if (v) this.wake(); }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.canvas.removeEventListener('pointerdown', this.grab);
    this.canvas.removeEventListener('wheel', this.wheel);
    document.removeEventListener('visibilitychange', this.wake);
    this.clearRoute();
    this.ball.geometry.dispose();
    (this.ball.material as THREE.Material).dispose();
    this.ballShadow.geometry.dispose();
    (this.ballShadow.material as THREE.Material).dispose();
    this.bounceMark.geometry.dispose();
    (this.bounceMark.material as THREE.Material).dispose();
    this.trail.geometry.dispose();
    (this.trail.material as THREE.Material).dispose();
    this.discs.forEach((d) => {
      d.geometry.dispose();
      (d.material as THREE.Material).dispose();
      d.children.forEach((ch) => { const m = ch as THREE.Mesh; m.geometry?.dispose(); (m.material as THREE.Material)?.dispose?.(); });
    });
    const mats = new Set<THREE.Material>();
    for (const k of [this.kits.bat, this.kits.bowl, this.kits.ump]) Object.values(k).forEach((mt) => mats.add(mt));
    mats.forEach((mt) => mt.dispose());
    this.controls.dispose();
    this.stadium.dispose();
    this.labels.forEach((e) => e.remove());
    this.renderer.dispose();
  }

  /** Draws one exact moment. Used by tests and by posters made for sharing. */
  renderAt(t: number): void { this.t = t; this.snap = true; this.paint(0); }

  // ---------------------------------------------------------------- loop
  private grab = (): void => {
    if (this.mode === 'free') { this.wake(); return; }
    // the first drag takes over from the director, from the same spot
    const start = this.camera.position.clone();
    this.controls.target.copy(this.look);
    this.mode = 'free';
    this.controls.enabled = true;
    this.camera.position.copy(start);
    this.onUserCamera();
    this.wake();
  };
  private wheel = (e: WheelEvent): void => {
    if (this.mode === 'free') { this.wake(); return; }
    if (!e.ctrlKey && !e.metaKey) return; // let the page scroll
    e.preventDefault();
    this.zoomBy(Math.exp(e.deltaY * 0.0012));
  };
  private wake = (): void => {
    if (this.disposed || this.raf || document.hidden || !this.visible) return;
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  };
  private paintSoon(): void { this.lastPaint = 0; this.wake(); }

  private frame = (now: number): void => {
    this.raf = 0;
    if (this.disposed || document.hidden || !this.visible) return;
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    this.wall += dt;
    if (this.running && this.plan) {
      this.t += dt * this.rate * (this.t > this.plan.contact ? this.tail : 1);
      if (this.hold != null && this.t > this.hold) this.t = this.hold;
      if (this.t >= this.plan.release) this.fire('release');
      if (this.t >= this.plan.contact) this.fire('contact');
      if (this.t >= Math.min(this.plan.arrive, this.to)) this.fire('result');
      if (this.t >= this.to) { this.t = this.to; this.running = false; }
      this.tell();
    }
    // full speed while something moves; a slow breath for the crowd otherwise
    const active = this.running || this.mode === 'free';
    const gap = active ? (this.options.quality === 'low' ? 1000 / 31 : 0) : this.options.reducedMotion || this.options.quality === 'low' ? 400 : 1000 / 14;
    if (now - this.lastPaint >= gap) { this.paint(active ? dt : Math.min(0.2, (now - this.lastPaint) / 1000)); this.lastPaint = now; }
    this.raf = requestAnimationFrame(this.frame);
  };
  private fire(kind: 'release' | 'contact' | 'result'): void { if (this.plan && !this.fired[kind]) { this.fired[kind] = true; this.onEvent(kind, this.plan); } }
  private tell(): void { this.onClock(this.clock); }

  // ---------------------------------------------------------------- posing
  private idle(): void {
    const f = this.figures;
    f.striker.apply(battingPose('defend', -1)); f.striker.place(0, CREASE_Z, 0);
    f.other.apply(mix(STAND, runPose(0, 0.2, true), 0.2)); f.other.place(-1.35, -CREASE_Z + 0.35, 0);
    f.keeper.apply(CROUCH); f.keeper.place(0.3, STUMPS_Z + 11.5, Math.PI);
    f.bowler.apply(STAND); f.bowler.place(0.6, -27, 0);
    f.field.forEach((x, i) => { const a = (i / 9) * Math.PI * 2; x.apply(READY); x.place(Math.sin(a) * 30, Math.cos(a) * 30, a + Math.PI); });
    this.umpires('none', 0);
    this.ball.visible = this.ballShadow.visible = this.trail.visible = false;
  }

  private umpires(signal: Signal, t: number): void {
    const [bowlerEnd, square] = this.figures.umpires;
    bowlerEnd.apply(umpirePose(signal, t));
    bowlerEnd.place(-0.25 * (this.plan?.arm ?? 1), -STUMPS_Z - 2.1, 0);
    square.apply(umpirePose('none', 0));
    square.place(-21 * (this.plan?.hand ?? 1), CREASE_Z, (Math.PI / 2) * (this.plan?.hand ?? 1));
  }

  private poseAll(plan: Plan, t: number): void {
    const { figures: f } = this;
    const flip = (p: Pose, on: boolean) => (on ? mirror(p) : p);
    const b = plan.ball;
    const dismissedStriker = b.is_wicket && (b.dismissed_player ?? b.batsman) === b.batsman;

    // striker
    const s = batterAt(plan, 0, t);
    const sinceHit = t - plan.contact;
    if (s.running) { f.striker.apply(runPose(s.phase, 1, true)); f.striker.place(s.x, s.z, s.yaw); }
    else if (plan.legs.length && t >= plan.legs[0].from) { f.striker.apply(mix(STAND, runPose(0, 0.2, true), 0.35)); f.striker.place(s.x, s.z, s.yaw); }
    else {
      let p = battingPose(plan.clip, sinceHit);
      if (b.runs_bat >= 4 && sinceHit > 1.7 && !b.is_wicket) p = mix(p, WAIT_BAT, 0.4);
      if (dismissedStriker && sinceHit > 1.2) p = mix(p, { ...WAIT_BAT, head: [1.4, 0.75, 0] }, clamp((sinceHit - 1.2) * 1.6, 0, 1));
      f.striker.apply(flip(p, plan.hand === -1));
      f.striker.place(0, CREASE_Z, 0);
    }
    // non-striker
    const n = batterAt(plan, 1, t);
    if (n.running) { f.other.apply(runPose(n.phase, 1, true)); f.other.place(n.x, n.z, n.yaw); }
    else {
      const back = clamp((t - plan.release + 0.5) / 0.8, 0, 1) * (plan.legs.length && t > plan.legs[0].from ? 0 : 1);
      const cheer = b.runs_bat >= 4 && !b.is_wicket && sinceHit > 1.4;
      f.other.apply(cheer ? mix(STAND, batUp, clamp((sinceHit - 1.4) * 2, 0, 1)) : mix(STAND, runPose(0.12, 0.6, true), 0.25 + back * 0.4));
      f.other.place(n.x, n.z + (plan.legs.length && t >= plan.legs[0].from ? 0 : back * 0.9), n.z > 0 ? Math.PI : 0);
    }

    // bowler: run up, bowl, then field
    const to = t - plan.release;
    const pace = plan.kind === 'pace';
    const speed = pace ? 6.4 : 3.2;
    const releaseZ = plan.releaseAt.z - 0.62; // the arm reaches out ahead of the body
    if (to < 0.62) {
      const carry = to < 0 ? to * speed : 0;
      f.bowler.apply(flip(bowlPose(to, plan.kind, to * (pace ? 1.9 : 1.45)), plan.arm === -1));
      f.bowler.place(plan.releaseAt.x + 0.1 * plan.arm, releaseZ + carry, 0);
    } else {
      const g = fielderAt(plan, 1, t);
      const settle = clamp((to - 0.62) / 0.5, 0, 1);
      const zNow = releaseZ + 1.55;
      const wicketMood = b.is_wicket && t > (plan.stumpsBroken?.t ?? plan.arrive) + 0.25 && b.wicket_type !== 'runout';
      f.bowler.apply(wicketMood ? celebratePose(t, 0.3) : this.fieldPoseFor(g.act, g.phase, plan, mix(runPose(0.2, 0.4), READY, settle)));
      f.bowler.place(plan.releaseAt.x + (g.x - plan.releaseAt.x) * settle, zNow + (g.z - zNow) * settle, g.yaw * settle);
    }

    // keeper and fielders
    const k = fielderAt(plan, 0, t);
    f.keeper.apply(k.act === 'ready' ? mix(READY, CROUCH, 1) : this.fieldPoseFor(k.act, k.phase, plan, CROUCH));
    f.keeper.place(k.x, k.z, k.yaw);
    f.field.forEach((fig, i) => {
      const s2 = fielderAt(plan, i + 2, t);
      const near = Math.hypot(s2.x, s2.z) < 32;
      const joy = b.is_wicket && near && t > (plan.stumpsBroken?.t ?? plan.arrive) + 0.5 && s2.act !== 'catch';
      const walkIn = s2.act === 'ready' && t < plan.release ? clamp((t + 0.4) / plan.release, 0, 1) * 1.6 : s2.act === 'ready' ? 1.6 : 0;
      fig.apply(joy ? celebratePose(t, i * 0.7) : this.fieldPoseFor(s2.act, s2.phase, plan, mix(STAND, READY, s2.phase)));
      fig.place(s2.x + Math.sin(s2.yaw) * walkIn, s2.z + Math.cos(s2.yaw) * walkIn, s2.yaw);
    });

    // umpire's call
    const call: Signal = b.is_wicket && b.wicket_type !== 'bowled' ? 'out' : b.runs_bat === 6 ? 'six' : b.runs_bat === 4 ? 'four' : b.extra_type === 'wide' ? 'wide' : b.extra_type === 'noball' ? 'noball' : b.extra_type === 'bye' || b.extra_type === 'legbye' ? 'bye' : 'none';
    this.umpires(call, t - (call === 'noball' ? plan.release + 0.15 : call === 'wide' ? plan.contact + 0.35 : plan.arrive + 0.1));

    const broken = plan.stumpsBroken;
    this.stadium.bails.striker.update(broken?.end === 'striker' ? t - broken.t : null);
    this.stadium.bails.bowler.update(broken?.end === 'bowler' ? t - broken.t : null);
  }

  private fieldPoseFor(act: string, phase: number, plan: Plan, ready: Pose): Pose {
    switch (act) {
      case 'run': return runPose(phase * 2.1, 1);
      case 'catch': return catchPose(phase, plan.land.y);
      case 'keep': return keepPose(phase * 3 + 0.4, plan.land.y);
      case 'pickup': return fieldPose(phase);
      case 'throw': return throwPose(phase);
      case 'celebrate': return celebratePose(phase, 0);
      case 'watch': return STAND;
      default: return ready;
    }
  }

  private placeBall(plan: Plan, t: number): void {
    const p = new THREE.Vector3();
    if (t < plan.release) this.figures.bowler.handPosition(plan.arm === 1 ? 'R' : 'L', p);
    else { const b = plan.position(t); p.set(b.x, b.y, b.z); }
    if (t > plan.arrive && plan.collector >= 0 && (plan.fielders[plan.collector].act === 'catch' || plan.fielders[plan.collector].act === 'keep') && plan.stumpsBroken?.end !== 'striker') {
      const who = plan.collector === 0 ? this.figures.keeper : plan.collector === 1 ? this.figures.bowler : this.figures.field[plan.collector - 2];
      who.handPosition('R', p);
    }
    const gone = plan.ball.runs_bat === 6 && t > plan.arrive + 0.2;
    this.ball.visible = !gone;
    this.ball.position.copy(p);
    // a real ball is 7 cm wide: from a TV camera it would be a pixel, so keep it readable
    const px = (2 * p.distanceTo(this.camera.position) * Math.tan((this.camera.fov * Math.PI) / 360)) / this.height;
    this.ball.scale.setScalar(Math.max(1, (px * (this.mode === 'tactical' ? 4.6 : 3.4)) / 0.0364));
    this.ballShadow.visible = !gone && p.y < 25;
    this.ballShadow.position.set(p.x, 0.02, p.z);
    this.ballShadow.scale.setScalar(Math.max(1, this.ball.scale.x * 0.5));

    // the ribbon behind it
    const show = t > plan.release + 0.02;
    this.trail.visible = show;
    if (show) {
      const pos = this.trail.geometry.attributes.position as THREE.BufferAttribute;
      const col = this.trail.geometry.attributes.color as THREE.BufferAttribute;
      const end = Math.min(t, plan.arrive);
      const start = t < plan.contact ? plan.release : Math.max(plan.contact, end - 1.5);
      const tint = plan.provenance === 'tracked' ? [0.55, 0.9, 1] : plan.ball.is_wicket ? [1, 0.45, 0.32] : plan.ball.runs_bat === 6 ? [1, 0.84, 0.45] : plan.ball.runs_bat === 4 ? [0.55, 0.82, 1] : [1, 1, 1];
      const a = new THREE.Vector3(), side = new THREE.Vector3(), dir = new THREE.Vector3(), cam = new THREE.Vector3();
      for (let i = 0; i < TRAIL; i++) {
        const u = i / (TRAIL - 1);
        const at = plan.position(start + (end - start) * u);
        const next = plan.position(Math.min(end, start + (end - start) * u + 0.02));
        a.set(at.x, at.y, at.z);
        dir.set(next.x - at.x, next.y - at.y, next.z - at.z);
        cam.subVectors(this.camera.position, a);
        side.crossVectors(dir, cam).normalize().multiplyScalar(px * 1.9 * (0.25 + 0.75 * u));
        pos.setXYZ(i * 2, a.x + side.x, a.y + side.y, a.z + side.z);
        pos.setXYZ(i * 2 + 1, a.x - side.x, a.y - side.y, a.z - side.z);
        // an estimated path is dashed, so nobody mistakes it for tracking
        const dash = plan.provenance === 'estimated' && t > plan.contact && i % 4 > 1 ? 0.12 : 1;
        for (const j of [0, 1]) col.setXYZW(i * 2 + j, tint[0], tint[1], tint[2], u * 0.9 * dash);
      }
      pos.needsUpdate = col.needsUpdate = true;
    }
  }

  private clearRoute(): void {
    const mats = new Set<THREE.Material>();
    this.route.children.forEach((child) => {
      const m = child as THREE.Mesh;
      m.geometry?.dispose();
      if (m.material) {
        if (Array.isArray(m.material)) m.material.forEach((x) => mats.add(x));
        else mats.add(m.material);
      }
    });
    mats.forEach((x) => x.dispose());
    this.route.clear();
  }

  /** The shot drawn on the turf: a line when the direction is on record, a dashed line in a wide fan when it is estimated. */
  private drawRoute(plan: Plan): void {
    this.clearRoute();
    if (plan.angle == null) return;
    const colour = plan.ball.is_wicket ? '#ff7355' : plan.ball.runs_bat === 6 ? '#ffd36e' : plan.ball.runs_bat === 4 ? '#7cc4ff' : '#ffffff';
    const d = new THREE.Vector2(plan.land.x - STRIKER.x, plan.land.z - STRIKER.z);
    const len = Math.min(d.length(), ropeDistance(direction(plan.angle, plan.hand)));
    const yaw = Math.atan2(d.x, d.y);
    const estimated = plan.provenance === 'estimated';
    const line = new THREE.MeshBasicMaterial({ color: colour, transparent: true, opacity: 0.75, depthWrite: false });
    const piece = (from: number, to: number) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(0.34, to - from).rotateX(-Math.PI / 2).translate(0, 0, (from + to) / 2), line); m.rotation.y = yaw; m.position.set(STRIKER.x, 0.03, STRIKER.z); this.route.add(m); };
    if (estimated) {
      for (let r = 1.5; r < len - 0.6; r += 3) piece(r, Math.min(len, r + 1.5));
      const fan = new THREE.Mesh(new THREE.CircleGeometry(len, 24, -0.24, 0.48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: colour, transparent: true, opacity: 0.13, depthWrite: false }));
      fan.rotation.y = yaw - Math.PI / 2;
      fan.position.set(STRIKER.x, 0.025, STRIKER.z);
      this.route.add(fan);
    } else piece(1, len);
    this.route.visible = false;
  }

  // ---------------------------------------------------------------- cameras
  private aimCamera(dt: number): void {
    const plan = this.plan;
    const t = this.t;
    const cam = this.camera;
    const tall = clamp(1.15 / cam.aspect, 1, 2.6); // a phone held upright needs a wider view
    const ball = plan ? plan.position(t) : { x: 0, y: 1, z: 8 };
    const hit = plan ? t > plan.contact + 0.12 : false;
    if (this.mode === 'hero' && cam.aspect > 1.25) cam.setViewOffset(this.width, this.height, -this.width * 0.2, 0, this.width, this.height); else if (cam.view?.enabled) cam.clearViewOffset();
    const target = new THREE.Vector3();
    const place = new THREE.Vector3();
    let fov = 20;
    cam.up.set(0, 1, 0);
    this.figures.striker.root.visible = true;

    if (this.mode === 'free') {
      this.controls.update();
      cam.fov += (34 - cam.fov) * 0.12;
      this.look.copy(this.controls.target);
      cam.updateProjectionMatrix();
      return;
    }
    if (this.mode === 'tactical') {
      place.set(0, 178, 0.01);
      target.set(0, 0, 0);
      cam.up.set(0, 0, 1);
      fov = (Math.atan(((ROPE.z + 5) * Math.max(1, (ROPE.x + 4) / (ROPE.z + 5) / cam.aspect)) / 178) * 360) / Math.PI;
    } else if (this.mode === 'batter') {
      place.set(-0.3 * (plan?.hand ?? 1), 1.66, CREASE_Z + 0.35);
      if (hit) target.set(ball.x, Math.max(0.6, ball.y), ball.z); else target.set(0.3 * (plan?.arm ?? 1), 1.75, -CREASE_Z);
      fov = 46 * Math.min(1.3, tall);
      this.figures.striker.root.visible = false;
    } else if (this.mode === 'bowler') {
      const b = this.figures.bowler.root.position;
      place.set(b.x + 0.55, 2.15, Math.min(b.z, -9) - 3.4);
      if (hit) target.set(ball.x * 0.7, Math.max(0.6, ball.y * 0.8), ball.z * 0.7 + 3); else target.set(0, 1.1, CREASE_Z);
      fov = 40 * Math.min(1.35, tall);
    } else if (this.mode === 'hero') {
      // the front page: low, wide and slowly drifting, so the whole ground and its evening sky are in the picture
      const a = Math.PI + 0.42 + (this.options.reducedMotion ? 0 : Math.sin(this.wall * 0.07) * 0.3);
      place.set(Math.sin(a) * 25, 4.3, 1 + Math.cos(a) * 25);
      target.set(hit ? ball.x * 0.22 : 0, 4.4 + (hit ? Math.min(5, ball.y * 0.25) : 0), hit ? 2 + ball.z * 0.2 : 2);
      fov = 37 * Math.min(1.4, tall);
    } else if (this.mode === 'bat') {
      // Super Over: over the batter's shoulder, with the field spread out in front
      const hand = plan?.hand ?? 1;
      place.set(-1.15 * hand, 2.75, STUMPS_Z + 5.2);
      if (hit) { target.set(ball.x, Math.max(0.8, ball.y * 0.9), ball.z); place.y = 3.6; } else target.set(-0.1 * hand, 1.15, -4);
      fov = (hit ? 40 : 36) * Math.min(1.5, tall);
    } else if (this.mode === 'boundary') {
      const side = plan?.angle != null ? Math.sign(direction(plan.angle, plan.hand).x) || 1 : 1;
      place.set(side * (ROPE.x + 3.2), 2.6, 18);
      target.set(hit ? ball.x : 0, hit ? Math.max(0.8, ball.y) : 1, hit ? ball.z : 1);
      const d = place.distanceTo(target);
      fov = clamp(760 / d, 9, 40) * Math.min(1.5, tall);
    } else {
      // broadcast: high behind the bowler, then the camera follows the ball
      place.set(1.6, 9.2, -44);
      if (!hit) { target.set(0.1, 0.75, 4.2); fov = 11.8 * tall; } else {
        const far = Math.hypot(ball.x, ball.z);
        target.set(ball.x * 0.93, Math.max(0.7, ball.y * 0.75), Math.max(-20, ball.z * 0.93));
        place.set(1.6 - ball.x * 0.06, 9.2 + Math.min(10, far * 0.1), -44);
        fov = clamp(13 + far * 0.11, 14, 24) * Math.min(1.7, tall);
      }
    }
    const k = this.snap ? 1 : 1 - Math.exp(-dt * (hit ? 5.2 : 3.2) * (this.running ? this.tail : 1));
    cam.position.lerp(place, k);
    this.look.lerp(target, k);
    this.fov += (fov * this.zoom - this.fov) * k;
    cam.fov = clamp(this.fov, 5, 95);
    cam.lookAt(this.look);
    cam.updateProjectionMatrix();
    this.snap = false;
  }

  private paint(dt: number): void {
    const plan = this.plan;
    if (plan) this.poseAll(plan, this.t);
    this.aimCamera(dt);
    if (plan) {
      this.placeBall(plan, this.t);
      this.route.visible = this.t > plan.contact + 0.2;
      // Hawk-Eye-style pitch bounce ring marker (cyan for tracked, amber/white for reconstructed/estimated)
      const sinceBounce = this.t - plan.bounce;
      const showBounce = sinceBounce >= 0 && sinceBounce < 3.4;
      this.bounceMark.visible = showBounce;
      if (showBounce) {
        this.bounceMark.position.set(plan.bounceAt.x, 0.022, plan.bounceAt.z);
        const bm = this.bounceMark.material as THREE.MeshBasicMaterial;
        const knownPitch = plan.provenance === 'tracked' || plan.ball.pitch_x != null;
        bm.color.set(plan.provenance === 'tracked' ? '#58e1ff' : knownPitch ? '#ffffff' : '#e6c587');
        const fade = clamp(1 - sinceBounce / 3.4, 0, 1);
        bm.opacity = (knownPitch ? 0.9 : 0.65) * fade;
        this.bounceMark.scale.setScalar(0.85 + Math.min(0.65, sinceBounce * 0.45));
      }
      const big = plan.ball.is_wicket ? 0.8 : plan.ball.runs_bat === 6 ? 1 : plan.ball.runs_bat === 4 ? 0.65 : 0;
      const excite = this.options.reducedMotion ? 0 : big * clamp((this.t - plan.contact - 0.7) * 1.2, 0, 1);
      this.stadium.excite(excite);
      const pulseColor = plan.ball.is_wicket ? '#ff5a3d' : plan.ball.runs_bat === 6 ? '#f0bd55' : plan.ball.runs_bat === 4 ? '#5db6ff' : null;
      const pulse = !this.options.reducedMotion && pulseColor && this.t >= plan.arrive - 0.1 ? (0.55 + 0.45 * Math.sin(this.wall * 9.0)) * clamp(1 - (this.t - plan.arrive) / 3.2, 0.25, 1) : 0;
      this.stadium.pulseBoundary(pulseColor, pulse);
      const focus = this.mode === 'tactical' ? { x: 0, z: 0 } : plan.position(clamp(this.t, plan.release, plan.arrive));
      const fx = clamp(focus.x, -ROPE.x, ROPE.x) * (this.t > plan.contact + 0.6 ? 0.85 : 0), fz = this.t > plan.contact + 0.6 ? focus.z * 0.85 : 2;
      this.sun.target.position.set(fx, 0, fz);
      this.sun.position.set(fx + 26, 58, fz - 30);
    } else { this.bounceMark.visible = false; this.stadium.pulseBoundary(null, 0); this.sun.position.set(26, 58, -28); }
    this.placeDiscs();
    this.ball.renderOrder = 8;
    (this.ball.material as THREE.MeshStandardMaterial).depthTest = this.mode !== 'tactical';
    this.stadium.tick(this.options.reducedMotion ? 0 : this.wall);
    this.renderer.render(this.scene, this.camera);
    this.moveLabels();
  }

  // ---------------------------------------------------------------- name tags
  private setLabels(plan: Plan): void {
    const box = this.options.labels;
    if (!box) return;
    this.labels.forEach((e) => e.remove());
    this.labels.clear();
    const add = (id: string, text: string, kind: string) => { const e = document.createElement('span'); e.className = `stage-tag stage-tag--${kind}`; e.textContent = text; box.append(e); this.labels.set(id, e); };
    add('striker', plan.ball.batsman, 'bat');
    add('bowler', plan.ball.bowler, 'bowl');
    const c = plan.fielders[plan.collector];
    if (c?.name && c.role !== 'bowler' && (plan.ball.is_wicket || c.role === 'keeper')) add('fielder', c.name, 'bowl');
  }

  private moveLabels(): void {
    const plan = this.plan;
    if (!plan) return;
    const spot = new THREE.Vector3();
    const put = (id: string, fig: Figure, show: boolean) => {
      const e = this.labels.get(id);
      if (!e) return;
      spot.copy(fig.root.position).setY(2.25).project(this.camera);
      const inside = show && fig.root.visible && spot.z < 1 && Math.abs(spot.x) < 0.96 && Math.abs(spot.y) < 0.96;
      e.style.opacity = inside ? '1' : '0';
      if (inside) e.style.transform = `translate(-50%, -100%) translate(${((spot.x + 1) / 2) * this.width}px, ${((1 - spot.y) / 2) * this.height}px)`;
    };
    const f = this.figures;
    const early = this.t < plan.contact + 0.5;
    put('striker', f.striker, early || this.mode === 'tactical');
    put('bowler', f.bowler, this.t < plan.release + 0.6 || (this.mode === 'tactical' && early));
    if (this.labels.has('fielder')) put('fielder', plan.collector === 0 ? f.keeper : f.field[plan.collector - 2] ?? f.keeper, this.t > plan.arrive - 0.6);
  }
}
