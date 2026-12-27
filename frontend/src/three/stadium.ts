/** The ground: turf, pitch, rope, stands, crowd, lights and scoreboard. All geometry and textures are made in code. */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CREASE_Z, ROPE, STUMPS_Z, seeded } from './field';

export type Quality = 'low' | 'medium' | 'high';
export interface ScoreInfo { batting: string; score: string; overs: string; line1: string; line2: string; color: string }

export interface Stadium {
  group: THREE.Group;
  setScore: (s: ScoreInfo) => void;
  /** 0 seated, 1 on their feet */
  excite: (amount: number) => void;
  /** Broadcast perimeter pulse colour & strength (0..1) on four/six/wicket */
  pulseBoundary: (color: string | null, strength: number) => void;
  tick: (t: number) => void;
  bails: { striker: Wicket; bowler: Wicket };
  dispose: () => void;
}

export interface Wicket { group: THREE.Group; update: (since: number | null) => void }

const canvasTexture = (w: number, h: number, draw: (c: CanvasRenderingContext2D) => void, repeat?: [number, number]): THREE.CanvasTexture => {
  const el = document.createElement('canvas');
  el.width = w;
  el.height = h;
  draw(el.getContext('2d')!);
  const t = new THREE.CanvasTexture(el);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...repeat); }
  return t;
};

function turf(size: number): THREE.CanvasTexture {
  const rng = seeded('turf');
  return canvasTexture(size, size, (c) => {
    const s = size / 180; // 180 m across
    c.fillStyle = '#4c9140';
    c.fillRect(0, 0, size, size);
    // mown stripes, square to the pitch, and lighter bands the other way
    for (let i = -18; i < 18; i++) {
      c.fillStyle = i % 2 ? 'rgba(20,60,18,0.20)' : 'rgba(170,214,120,0.12)';
      c.fillRect(size / 2 + i * 7 * s, 0, 7 * s, size);
    }
    for (let i = -18; i < 18; i++) {
      c.fillStyle = i % 2 ? 'rgba(18,56,16,0.09)' : 'rgba(180,220,130,0.05)';
      c.fillRect(0, size / 2 + i * 10 * s, size, 10 * s);
    }
    const img = c.getImageData(0, 0, size, size);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      const n = (rng() - 0.5) * 26;
      d[i] += n * 0.8;
      d[i + 1] += n;
      d[i + 2] += n * 0.5;
    }
    c.putImageData(img, 0, 0);
    // worn patches
    for (let i = 0; i < 130; i++) {
      const x = rng() * size, y = rng() * size, r = (2 + rng() * 7) * s;
      const g = c.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, `rgba(${rng() < 0.5 ? '150,160,80' : '30,74,26'},${0.05 + rng() * 0.07})`);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = g;
      c.fillRect(x - r, y - r, r * 2, r * 2);
    }
    // the square: a paler block of old pitches
    c.fillStyle = 'rgba(196,186,120,0.20)';
    c.fillRect(size / 2 - 15 * s, size / 2 - 12 * s, 30 * s, 24 * s);
  });
}

function pitch(): THREE.CanvasTexture {
  const rng = seeded('pitch');
  const px = 72; // per metre
  const w = 3.05, l = 24;
  return canvasTexture(Math.round(w * px), l * px, (c) => {
    const W = w * px, L = l * px;
    c.fillStyle = '#cbb27e';
    c.fillRect(0, 0, W, L);
    for (let i = 0; i < 26000; i++) {
      c.fillStyle = `rgba(${rng() < 0.5 ? '118,92,48' : '236,220,176'},${0.05 + rng() * 0.12})`;
      c.fillRect(rng() * W, rng() * L, 1 + rng() * 2, 1 + rng() * 7);
    }
    for (const z of [-CREASE_Z, CREASE_Z]) { // footmarks
      for (let i = 0; i < 26; i++) {
        const x = W / 2 + (rng() - 0.5) * W * 0.75, y = L / 2 + (z + (rng() - 0.5) * 2.4) * px, r = 8 + rng() * 22;
        const g = c.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, 'rgba(104,78,40,0.32)');
        g.addColorStop(1, 'rgba(104,78,40,0)');
        c.fillStyle = g;
        c.fillRect(x - r, y - r, r * 2, r * 2);
      }
    }
    c.fillStyle = 'rgba(250,250,244,0.95)';
    const line = 0.05 * px;
    for (const s of [-1, 1]) {
      const at = (z: number) => L / 2 + z * s * px;
      c.fillRect(W / 2 - 1.32 * px, at(STUMPS_Z) - line / 2, 2.64 * px, line); // bowling crease
      c.fillRect(0, at(CREASE_Z) - line / 2, W, line); // popping crease
      for (const x of [-1.32, 1.32]) c.fillRect(W / 2 + x * px - line / 2, Math.min(at(CREASE_Z), at(STUMPS_Z + 1.2)), line, 2.42 * px); // return creases
      for (const x of [-0.89, 0.89]) c.fillRect(W / 2 + x * px - line / 2, Math.min(at(CREASE_Z), at(STUMPS_Z)), line, 1.22 * px); // wide guides
    }
  });
}

function wicket(z: number, mat: THREE.Material): Wicket {
  const group = new THREE.Group();
  const stumpGeo = new THREE.CylinderGeometry(0.019, 0.019, 0.711, 10).translate(0, 0.355, 0);
  const bailGeo = new THREE.CylinderGeometry(0.011, 0.011, 0.111, 8).rotateZ(Math.PI / 2);
  const stumps = [-0.095, 0, 0.095].map((x) => { const m = new THREE.Mesh(stumpGeo, mat); m.position.set(x, 0, z); m.castShadow = true; group.add(m); return m; });
  const lit = new THREE.MeshStandardMaterial({ color: '#f1e3c4', emissive: '#ff3a1f', emissiveIntensity: 0 });
  const bails = [-0.0475, 0.0475].map((x) => { const m = new THREE.Mesh(bailGeo, lit); m.position.set(x, 0.72, z); group.add(m); return m; });
  const away = Math.sign(z);
  return {
    group,
    update(since) {
      const t = since == null || since < 0 ? 0 : Math.min(since, 2.5);
      lit.emissiveIntensity = t > 0 ? 3.2 : 0;
      stumps.forEach((s, i) => { s.rotation.x = away * Math.min(1.15, t * 3.4) * (i === 1 ? 1 : 0.55); s.position.z = z + away * Math.min(0.5, t * 1.2) * (i === 1 ? 1 : 0.3); });
      bails.forEach((b, i) => {
        const y = 0.72 + t * 3.1 - 4.9 * t * t;
        b.position.set((i ? 0.0475 : -0.0475) + (i ? 1 : -1) * t * 0.5, Math.max(0.02, y), z + away * Math.min(1.6, t * 1.5));
        b.rotation.set(t * 11 * (y > 0.02 ? 1 : 0), t * 7, 0);
      });
    },
  };
}

export function buildStadium(quality: Quality): Stadium {
  const group = new THREE.Group();
  const own: Array<{ dispose: () => void }> = [];
  const keep = <T extends { dispose: () => void }>(x: T): T => { own.push(x); return x; };
  const add = (g: THREE.BufferGeometry, m: THREE.Material, shadow = false) => { const o = new THREE.Mesh(keep(g), m); o.receiveShadow = shadow; group.add(o); return o; };
  const texSize = quality === 'high' ? 2048 : quality === 'medium' ? 1024 : 512;

  // ---- ground ----
  const grass = keep(new THREE.MeshStandardMaterial({ map: keep(turf(texSize)), roughness: 0.95, metalness: 0 }));
  add(new THREE.CircleGeometry(90, 72).rotateX(-Math.PI / 2), grass, true);
  const strip = add(new THREE.PlaneGeometry(3.05, 24).rotateX(-Math.PI / 2), keep(new THREE.MeshStandardMaterial({ map: keep(pitch()), roughness: 0.96, polygonOffset: true, polygonOffsetFactor: -2 })), true);
  strip.position.y = 0.006;
  const outside = add(new THREE.RingGeometry(88, 130, 72).rotateX(-Math.PI / 2), keep(new THREE.MeshStandardMaterial({ color: '#23302b', roughness: 1 })));
  outside.position.y = -0.02;

  // inner circle (27.4 m), drawn as short dashes
  const dash = new THREE.BoxGeometry(0.16, 0.012, 1.1);
  const dashes: THREE.BufferGeometry[] = [];
  const ringAt = (s: number) => { // two half circles joined by straight lines
    const R = 27.43, half = Math.PI * R, side = 2 * STUMPS_Z;
    const total = 2 * half + 2 * side;
    let d = s * total;
    if (d < half) { const a = d / R; return { x: R * Math.cos(a), z: STUMPS_Z + R * Math.sin(a), r: -a }; }
    d -= half;
    if (d < side) return { x: -R, z: STUMPS_Z - d, r: 0 };
    d -= side;
    if (d < half) { const a = Math.PI + d / R; return { x: R * Math.cos(a), z: -STUMPS_Z + R * Math.sin(a), r: -a }; }
    d -= half;
    return { x: R, z: -STUMPS_Z + d, r: 0 };
  };
  for (let i = 0; i < 64; i++) { const p = ringAt(i / 64); dashes.push(dash.clone().rotateY(p.r).translate(p.x, 0.012, p.z)); }
  add(mergeGeometries(dashes), keep(new THREE.MeshBasicMaterial({ color: '#f4f6ee' })));

  // rope and its padded cushions
  const rope = new THREE.CatmullRomCurve3(Array.from({ length: 80 }, (_, i) => { const a = (i / 80) * Math.PI * 2; return new THREE.Vector3(Math.cos(a) * ROPE.x, 0.09, Math.sin(a) * ROPE.z); }), true);
  add(new THREE.TubeGeometry(rope, 240, 0.13, 6, true), keep(new THREE.MeshStandardMaterial({ color: '#f4efe0', roughness: 0.7 })));

  // advertising boards: the app's own name and plain messages, nobody else's brand
  const words = ['KRIKBUZZ LIVE', 'EVERY BALL, IN 3D', 'KRIKBUZZ LIVE', 'PLAY FAIR'];
  const boards = keep(canvasTexture(2048, 64, (c) => {
    words.forEach((w, i) => {
      c.fillStyle = i % 2 ? '#0e6245' : '#101916';
      c.fillRect(i * 512, 0, 512, 64);
      c.fillStyle = i % 2 ? '#f5f6f3' : '#e8ba55';
      c.font = '800 38px "Anek Latin Variable", Arial, sans-serif';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText(w, i * 512 + 256, 34);
    });
  }, [9, 1]));
  const boardGeo = new THREE.CylinderGeometry(1, 1, 0.95, 96, 1, true).scale(ROPE.x + 5, 1, ROPE.z + 5).translate(0, 0.48, 0);
  boards.repeat.set(-9, 1); // seen from inside
  const boardMat = keep(new THREE.MeshBasicMaterial({ map: boards, side: THREE.BackSide, color: '#edf0eb' }));
  add(boardGeo, boardMat);

  // subtle glowing brass LED strip along the top edge of the perimeter boards
  const ledCurve = new THREE.CatmullRomCurve3(Array.from({ length: 80 }, (_, i) => { const a = (i / 80) * Math.PI * 2; return new THREE.Vector3(Math.cos(a) * (ROPE.x + 4.88), 0.97, Math.sin(a) * (ROPE.z + 4.88)); }), true);
  const ledMat = keep(new THREE.MeshBasicMaterial({ color: '#e8ba55', transparent: true, opacity: 0.48, toneMapped: false }));
  add(new THREE.TubeGeometry(ledCurve, 160, 0.08, 5, true), ledMat);

  // ---- twilight night-sky dome: slate-emerald dusk over floodlights ----
  const skyTex = keep(canvasTexture(1024, 512, (c) => {
    const g = c.createLinearGradient(0, 0, 0, 512);
    g.addColorStop(0, '#0a1311');
    g.addColorStop(0.28, '#162823');
    g.addColorStop(0.42, '#2d453d');
    g.addColorStop(0.475, '#b88b61');
    g.addColorStop(0.505, '#deb07a');
    g.addColorStop(0.56, '#1f2e28');
    g.addColorStop(1, '#0d1411');
    c.fillStyle = g;
    c.fillRect(0, 0, 1024, 512);
    const sr = seeded('sky-stars');
    for (let i = 0; i < 240; i++) {
      const x = sr() * 1024, y = sr() * 120, r = sr() < 0.14 ? 1.4 : 0.8;
      c.fillStyle = `rgba(225,240,255,${0.2 + sr() * 0.55})`;
      c.beginPath();
      c.arc(x, y, r, 0, Math.PI * 2);
      c.fill();
    }
  }));
  const skyMat = keep(new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, fog: false, depthWrite: false }));
  const sky = add(new THREE.SphereGeometry(340, 32, 18), skyMat);
  sky.renderOrder = -2;

  // ---- stands: two raked tiers, a roof and the wall behind ----
  const tier = (r0: number, y0: number, r1: number, y1: number) => {
    const profile = [new THREE.Vector2(r0, y0 - 1.6), new THREE.Vector2(r0, y0), new THREE.Vector2(r1, y1), new THREE.Vector2(r1, y1 + 1.2)];
    return new THREE.LatheGeometry(profile, quality === 'low' ? 48 : 96);
  };
  const oval = new THREE.Vector3(0.965, 1, 1.03);
  // The people further back are painted on, row by row, so the stands look full without a mesh for everyone
  const packed = (rows: number) => keep(canvasTexture(1024, 1024, (c) => {
    const r2 = seeded(`rows${rows}`);
    c.fillStyle = '#141e1b';
    c.fillRect(0, 0, 1024, 1024);
    const top = 1024 * 0.1, h = (1024 * 0.785) / rows, seat = 1024 / 26;
    const shirts = ['#1b5da8', '#1b5da8', '#eef1ee', '#dce2da', '#c98a1a', '#be2632', '#0e6245', '#0e6245', '#2b3833', '#92a69c', '#d5d8d0', '#31423a'];
    for (let y = 0; y < rows; y++) {
      const yy = top + y * h;
      c.fillStyle = 'rgba(0,0,0,0.44)';
      c.fillRect(0, yy + h * 0.88, 1024, h * 0.12);
      for (let i = 0; i < 26; i++) {
        const x = i * seat;
        if (i === 0) { c.fillStyle = '#33443d'; c.fillRect(x, yy, seat * 1.3, h); continue; }
        const here = r2() < 0.9;
        c.fillStyle = here ? shirts[Math.floor(r2() * shirts.length)] : '#1e2c27';
        const dx = (r2() - 0.5) * 6;
        c.beginPath();
        c.roundRect(x + 5 + dx, yy + h * (here ? 0.42 : 0.55), seat - 10, h * 0.46, [11, 11, 2, 2]);
        c.fill();
        if (!here) continue;
        c.fillStyle = ['#8a5f45', '#a87453', '#6b4632', '#96694b'][Math.floor(r2() * 4)];
        c.beginPath();
        c.ellipse(x + seat / 2 + dx, yy + h * 0.3, 7.5, h * 0.17, 0, 0, 7);
        c.fill();
        c.fillStyle = '#1c1613';
        c.beginPath();
        c.ellipse(x + seat / 2 + dx, yy + h * 0.22, 7.8, h * 0.11, 0, Math.PI, 0);
        c.fill();
      }
    }
  }, [36, 1]));
  for (const [g, rows] of [[tier(76, 1.7, 97, 13), 19], [tier(99, 17, 116, 29), 15]] as Array<[THREE.BufferGeometry, number]>) add(g, keep(new THREE.MeshStandardMaterial({ map: packed(rows), color: '#c4cfde', roughness: 1, side: THREE.DoubleSide }))).scale.copy(oval);
  const roof = add(new THREE.LatheGeometry([new THREE.Vector2(103, 37.2), new THREE.Vector2(122, 39.5), new THREE.Vector2(123, 26)], 96), keep(new THREE.MeshStandardMaterial({ color: '#293832', roughness: 0.86, side: THREE.DoubleSide })));
  roof.scale.copy(oval);
  add(new THREE.TorusGeometry(103.2, 0.18, 6, 120).rotateX(Math.PI / 2).scale(oval.x, 1, oval.z).translate(0, 37.1, 0), keep(new THREE.MeshBasicMaterial({ color: '#f0f4f1' })));

  // sight screens behind both ends (framed matte pavilion slate)
  const screenMat = keep(new THREE.MeshStandardMaterial({ color: '#222e2a', roughness: 0.92 }));
  const frameMat = keep(new THREE.MeshStandardMaterial({ color: '#3b4e46', roughness: 0.7 }));
  for (const s of [-1, 1]) {
    const m = add(new THREE.BoxGeometry(10.6, 5.2, 0.28), screenMat);
    m.position.set(0, 2.75, s * (ROPE.z + 4.2));
    const cap = add(new THREE.BoxGeometry(11.0, 0.24, 0.34), frameMat);
    cap.position.set(0, 5.38, s * (ROPE.z + 4.2));
  }

  // ---- crowd ----
  const rng = seeded('crowd');
  const person = mergeGeometries([
    new THREE.BoxGeometry(0.46, 0.62, 0.3).translate(0, 0.42, 0).toNonIndexed(),
    new THREE.IcosahedronGeometry(0.15, 0).translate(0, 0.9, 0),
  ].map((g) => { g.deleteAttribute('uv'); return g; }))!;
  // the head keeps its own colour through a vertex attribute
  const isHead = new Float32Array(person.attributes.position.count);
  for (let i = 0; i < isHead.length; i++) isHead[i] = person.attributes.position.getY(i) > 0.74 ? 1 : 0;
  person.setAttribute('isHead', new THREE.BufferAttribute(isHead, 1));
  keep(person);
  const uniforms = { uTime: { value: 0 }, uExcite: { value: 0 } };
  const crowdMat = keep(new THREE.MeshLambertMaterial({ vertexColors: false }));
  crowdMat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float isHead; attribute float seed; varying float vHead; uniform float uTime; uniform float uExcite;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n vHead = isHead; float wave = sin(uTime * (7.0 + seed * 4.0) + seed * 40.0); transformed.y += uExcite * step(seed, 0.35 + uExcite * 0.6) * (0.28 + 0.24 * wave); transformed.x += 0.03 * sin(uTime * 1.3 + seed * 60.0);');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vHead;').replace('#include <color_fragment>', '#include <color_fragment>\n diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.42, 0.27, 0.19), vHead);');
  };
  const count = { low: 2600, medium: 7000, high: 13000 }[quality];
  const crowd = new THREE.InstancedMesh(person, crowdMat, count);
  const seeds = new Float32Array(count);
  const palette = ['#1b5da8', '#1b5da8', '#f1f4f2', '#f1f4f2', '#c98a1a', '#be2632', '#0e6245', '#0e6245', '#27342e', '#86978e', '#dce2da'].map((c) => new THREE.Color(c));
  const o = new THREE.Object3D();
  for (let i = 0; i < count; i++) {
    const upper = rng() < 0.42;
    const [r0, y0, r1, y1, rows] = upper ? [100.4, 18, 115, 28.2, 15] : [77.6, 2.7, 96, 12.4, 19];
    const row = Math.floor(rng() ** 1.7 * rows) / (rows - 1); // mostly the front rows, where depth shows
    const block = Math.floor(rng() * 36);
    const a = ((block + 0.05 + rng() * 0.88) / 36) * Math.PI * 2; // aisles between blocks
    const r = r0 + (r1 - r0) * row;
    o.position.set(Math.cos(a) * r * oval.x, y0 + (y1 - y0) * row - 0.5, Math.sin(a) * r * oval.z);
    o.rotation.y = Math.atan2(-o.position.x, -o.position.z);
    const h = 0.95 + rng() * 0.25;
    o.scale.set(1.15, h, 1.1);
    o.updateMatrix();
    crowd.setMatrixAt(i, o.matrix);
    crowd.setColorAt(i, palette[Math.floor(rng() * palette.length)]);
    seeds[i] = rng();
  }
  person.setAttribute('seed', new THREE.InstancedBufferAttribute(seeds, 1));
  crowd.frustumCulled = false;
  group.add(crowd);

  // ---- floodlights ----
  const steel = keep(new THREE.MeshStandardMaterial({ color: '#8d9a9c', roughness: 0.6, metalness: 0.4 }));
  const lamp = keep(new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false }));
  const glow = keep(canvasTexture(128, 128, (c) => { const g = c.createRadialGradient(64, 64, 0, 64, 64, 64); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.18, 'rgba(226,240,255,0.55)'); g.addColorStop(1, 'rgba(190,220,255,0)'); c.fillStyle = g; c.fillRect(0, 0, 128, 128); }));
  const glowMat = keep(new THREE.SpriteMaterial({ map: glow, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.8 }));
  const lampGeo = keep(new THREE.CircleGeometry(0.62, 10));
  const lamps = new THREE.InstancedMesh(lampGeo, lamp, 6 * 24);
  let k = 0;
  for (let i = 0; i < 6; i++) {
    const a = ((i + 0.5) / 6) * Math.PI * 2;
    const x = Math.cos(a) * 118, z = Math.sin(a) * 128;
    const pole = add(new THREE.CylinderGeometry(0.7, 1.4, 62, 8), steel);
    pole.position.set(x, 31, z);
    const head = add(new THREE.BoxGeometry(13, 8, 0.8), steel);
    head.position.set(x * 0.992, 63, z * 0.992);
    head.lookAt(0, 0, 0);
    head.updateMatrix();
    for (let c = 0; c < 24; c++) {
      o.position.set((c % 6 - 2.5) * 2.05, (Math.floor(c / 6) - 1.5) * 1.9, 0.5);
      o.rotation.set(0, 0, 0);
      o.scale.set(1, 1, 1);
      o.updateMatrix();
      lamps.setMatrixAt(k++, new THREE.Matrix4().multiplyMatrices(head.matrix, o.matrix));
    }
    const sprite = new THREE.Sprite(glowMat);
    sprite.position.set(x * 0.985, 63, z * 0.985);
    sprite.scale.setScalar(44);
    group.add(sprite);
  }
  group.add(lamps);

  // ---- scoreboard ----
  const el = document.createElement('canvas');
  el.width = 1024;
  el.height = 512;
  const boardTex = keep(new THREE.CanvasTexture(el));
  boardTex.colorSpace = THREE.SRGBColorSpace;
  for (const s of [1, -1]) {
    const frame = add(new THREE.BoxGeometry(27, 14, 1), keep(new THREE.MeshStandardMaterial({ color: '#101916', roughness: 0.8 })));
    const screen = add(new THREE.PlaneGeometry(25.6, 12.8), keep(new THREE.MeshBasicMaterial({ map: boardTex, toneMapped: false })));
    frame.position.set(s * 40, 37, s * 92);
    frame.lookAt(0, 8, 0);
    screen.position.copy(frame.position).addScaledVector(new THREE.Vector3(0, 0, 1).applyQuaternion(frame.quaternion), 0.56);
    screen.quaternion.copy(frame.quaternion);
  }
  let shown = '';
  const setScore = (s: ScoreInfo) => {
    const key = JSON.stringify(s);
    if (key === shown) return;
    shown = key;
    const c = el.getContext('2d')!;
    const bg = c.createLinearGradient(0, 0, 0, 512);
    bg.addColorStop(0, '#141e1b');
    bg.addColorStop(1, '#0b110f');
    c.fillStyle = bg;
    c.fillRect(0, 0, 1024, 512);
    const bar = c.createLinearGradient(0, 0, 1024, 0);
    bar.addColorStop(0, s.color);
    bar.addColorStop(1, '#141e1b');
    c.fillStyle = bar;
    c.fillRect(0, 0, 1024, 100);
    c.fillStyle = 'rgba(255,255,255,0.14)';
    c.fillRect(32, 326, 960, 2);
    c.fillStyle = '#3ed49d';
    c.beginPath();
    c.arc(968, 50, 11, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = '#f2f5f3';
    c.textBaseline = 'middle';
    c.textAlign = 'left';
    c.font = '800 58px "Anek Latin Variable", Arial, sans-serif';
    c.fillText(s.batting.toUpperCase().slice(0, 22), 36, 52);
    c.font = '800 206px "Anek Latin Variable", Arial, sans-serif';
    c.fillText(s.score, 32, 222);
    c.textAlign = 'right';
    c.font = '800 88px "Anek Latin Variable", Arial, sans-serif';
    c.fillStyle = '#e8ba55';
    c.fillText(s.overs, 988, 200);
    c.font = '700 28px "Anek Latin Variable", Arial, sans-serif';
    c.fillStyle = '#86978e';
    c.fillText('OVERS', 988, 266);
    c.textAlign = 'left';
    c.fillStyle = '#f2f5f3';
    c.font = '600 42px "Anek Latin Variable", Arial, sans-serif';
    c.fillText(s.line1.slice(0, 44), 36, 378, 950);
    c.fillStyle = '#b4c2ba';
    c.font = '600 38px "Anek Latin Variable", Arial, sans-serif';
    c.fillText(s.line2.slice(0, 44), 36, 446, 950);
    boardTex.needsUpdate = true;
  };

  const wood = keep(new THREE.MeshStandardMaterial({ color: '#e6cf9c', roughness: 0.55 }));
  const bails = { striker: wicket(STUMPS_Z, wood), bowler: wicket(-STUMPS_Z, wood) };
  group.add(bails.striker.group, bails.bowler.group);

  const ledBase = new THREE.Color('#e8ba55');
  const ledPulse = new THREE.Color('#e8ba55');
  const boardBase = new THREE.Color('#edf0eb');
  const boardTint = new THREE.Color('#ffffff');

  return {
    group, setScore, bails,
    excite: (a) => { uniforms.uExcite.value = a; },
    pulseBoundary: (color, strength) => {
      const k = Math.max(0, Math.min(1, strength));
      if (!color || k <= 0.01) {
        ledMat.color.copy(ledBase);
        ledMat.opacity = 0.45;
        boardMat.color.copy(boardBase);
        return;
      }
      ledPulse.set(color);
      ledMat.color.copy(ledBase).lerp(ledPulse, 0.85 * k + 0.15);
      ledMat.opacity = 0.45 + 0.55 * k;
      boardTint.set(color);
      boardMat.color.copy(boardBase).lerp(boardTint, 0.35 * k);
    },
    tick: (t) => { uniforms.uTime.value = t; },
    dispose: () => { own.forEach((x) => x.dispose()); crowd.dispose(); lamps.dispose(); },
  };
}
