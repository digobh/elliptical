// Things that keep the world alive: birds, an eagle that flies with you,
// campers on a ledge, a climber on the wall, rope bridges, waterfalls, rock
// arches, bats and crystal gates in caves, lakes in the valley.
// Each builder returns a THREE.Group; `animate(t, dt)` (if any) lives in userData.

import { THREE, PAL, part, jitter } from '../assets/kit.js?v=66';

const flapWing = (w, side, t, speed = 9, amp = 0.6) => { w.rotation.z = side * Math.sin(t * speed) * amp; };

// ---------------------------------------------------------------- birds
function bird({ size = 1, body = 0x2b2b33, wing = 0x3a3a44, flap = 9 } = {}) {
  const g = new THREE.Group();
  g.add(part(new THREE.ConeGeometry(0.18, 0.9, 4), body, { rot: [-Math.PI / 2, 0, 0] }));
  const wings = [-1, 1].map((s) => {
    const pivot = new THREE.Group();
    pivot.add(part(new THREE.BoxGeometry(1.1, 0.05, 0.35), wing, { pos: [s * 0.55, 0, 0] }));
    g.add(pivot);
    return pivot;
  });
  g.scale.setScalar(size);
  const phase = Math.random() * 6;
  g.userData.animate = (t) => { wings.forEach((w, i) => flapWing(w, i ? -1 : 1, t + phase, flap)); };
  return g;
}

/** A V of birds crossing ahead of you. */
export function flock(n = 9) {
  const g = new THREE.Group();
  const birds = [];
  for (let i = 0; i < n; i++) {
    const b = bird({ size: 1.6 });
    const k = Math.ceil(i / 2), s = i % 2 ? 1 : -1;
    b.position.set(-k * 2.2, Math.random() * 0.6, s * k * 2.4);
    b.rotation.y = -Math.PI / 2;     // fly along +x
    birds.push(b); g.add(b);
  }
  g.userData.animate = (t) => birds.forEach((b) => b.userData.animate(t));
  return g;
}

/** A big eagle: brown body, white head, yellow beak, fingered wing tips. */
export function eagle() {
  const g = new THREE.Group();
  g.add(part(jitter(new THREE.ConeGeometry(0.55, 2.6, 5), 0.08, 3), 0x5a3a22, { rot: [-Math.PI / 2, 0, 0] }));
  g.add(part(new THREE.IcosahedronGeometry(0.42, 0), PAL.white, { pos: [0, 0.15, -1.45] }));
  g.add(part(new THREE.ConeGeometry(0.14, 0.4, 4), PAL.yellow, { rot: [-Math.PI / 2, 0, 0], pos: [0, 0.05, -1.95] }));
  g.add(part(new THREE.ConeGeometry(0.5, 0.9, 4), 0xf4f1ea, { rot: [Math.PI / 2, Math.PI / 4, 0], pos: [0, 0, 1.6], scale: [1.4, 1, 0.3] }));
  const wings = [-1, 1].map((s) => {
    const pivot = new THREE.Group();
    pivot.add(part(new THREE.BoxGeometry(2.6, 0.1, 1.1), 0x6b4428, { pos: [s * 1.3, 0, 0] }));
    for (let f = 0; f < 4; f++) pivot.add(part(new THREE.BoxGeometry(0.9, 0.06, 0.2), 0x3a2414, { pos: [s * (2.9 + f * 0.05), 0, -0.35 + f * 0.25], rot: [0, s * (0.2 - f * 0.12), 0] }));
    pivot.position.y = 0.15; g.add(pivot);
    return pivot;
  });
  g.userData.animate = (t, dt, gliding) => wings.forEach((w, i) => flapWing(w, i ? -1 : 1, t, 5, gliding ? 0.08 : 0.45));
  return g;
}

// ---------------------------------------------------------------- people
function person(shirt = PAL.red) {
  const g = new THREE.Group();
  for (const s of [-1, 1]) g.add(part(new THREE.BoxGeometry(0.22, 0.8, 0.25), PAL.navy, { pos: [s * 0.15, 0.4, 0] }));
  g.add(part(new THREE.BoxGeometry(0.6, 0.75, 0.35), shirt, { pos: [0, 1.15, 0] }));
  g.add(part(new THREE.IcosahedronGeometry(0.25, 0), 0xe8b48a, { pos: [0, 1.75, 0] }));
  const armL = new THREE.Group(), armR = new THREE.Group();
  armL.add(part(new THREE.BoxGeometry(0.18, 0.7, 0.18), shirt, { pos: [0, -0.35, 0] })); armL.position.set(-0.4, 1.45, 0);
  armR.add(part(new THREE.BoxGeometry(0.18, 0.7, 0.18), shirt, { pos: [0, -0.35, 0] })); armR.position.set(0.4, 1.45, 0);
  g.add(armL, armR);
  g.userData.arms = [armL, armR];
  return g;
}

/** Campers on a rock ledge: tent, campfire, someone waving. side = -1 left wall, +1 right. */
export function camp(side, y) {
  const g = new THREE.Group();
  g.add(part(jitter(new THREE.BoxGeometry(6, 1.2, 7), 0.2, 5), PAL.cliffDark, { pos: [0, -0.6, 0] }));
  g.add(part(new THREE.ConeGeometry(1.6, 2.2, 4), PAL.orange, { pos: [side * 1.2, 1.1, -1.5], rot: [0, Math.PI / 4, 0] }));
  g.add(part(new THREE.CylinderGeometry(0.5, 0.6, 0.2, 6), PAL.rockDark, { pos: [-side * 0.6, 0.1, 1.5] }));
  const fire = part(new THREE.ConeGeometry(0.35, 0.9, 5), 0xff8a2a, { pos: [-side * 0.6, 0.6, 1.5], opts: { emissive: 0xff5a00 } });
  g.add(fire);
  const p = person(PAL.blue); p.position.set(-side * 1.8, 0, 0); p.rotation.y = side * 0.6; g.add(p);
  g.position.set(side * 0.1, y, 0);
  g.userData.animate = (t) => {
    fire.scale.set(1, 0.8 + Math.sin(t * 17) * 0.2 + Math.sin(t * 7) * 0.1, 1);
    p.userData.arms[side > 0 ? 0 : 1].rotation.z = -side * (2.6 + Math.sin(t * 8) * 0.4);   // waving
  };
  return g;
}

/** A climber on the wall with a rope to the top. */
export function climber(side, y, ropeTop) {
  const g = new THREE.Group();
  const p = person(PAL.yellow); p.rotation.y = side * Math.PI / 2; g.add(p);
  g.add(part(new THREE.CylinderGeometry(0.05, 0.05, ropeTop - y, 4), PAL.red, { pos: [0, (ropeTop - y) / 2 + 1.5, 0] }));
  g.position.set(0, y, 0);
  g.userData.animate = (t) => {
    const [a, b] = p.userData.arms;
    a.rotation.x = Math.PI + Math.sin(t * 2) * 0.5; b.rotation.x = Math.PI - Math.sin(t * 2) * 0.5;
    p.position.y = Math.max(0, Math.sin(t * 2)) * 0.3;
  };
  return g;
}

/** Rope bridge across the canyon at height y, wall gap w (each side). */
export function bridge(w, y) {
  const g = new THREE.Group();
  for (let x = -w; x <= w; x += 1.1) g.add(part(new THREE.BoxGeometry(0.9, 0.15, 2.2), PAL.trunk, { pos: [x, y - Math.cos((x / w) * Math.PI / 2) * 2.5, 0] }));
  for (const s of [-1, 1]) g.add(part(new THREE.CylinderGeometry(0.06, 0.06, 2 * w, 4), 0xd9c49a, { rot: [0, 0, Math.PI / 2], pos: [0, y + 1, s * 1.1] }));
  return g;
}

/** Waterfall pouring down a wall: falling bands of water and foam at the bottom. */
export function waterfall(side, top, bottom) {
  const g = new THREE.Group();
  const h = top - bottom;
  const water = new THREE.MeshLambertMaterial({ color: PAL.water, transparent: true, opacity: 0.75, emissive: 0x0a4a5a });
  g.add(new THREE.Mesh(new THREE.BoxGeometry(0.3, h, 5), water));
  g.children[0].position.y = bottom + h / 2;
  const bands = [];
  for (let i = 0; i < 8; i++) {
    const b = part(new THREE.BoxGeometry(0.35, 1.6, 4.4), 0xdff6ff, { opts: { emissive: 0x6aa6b0 } });
    b.userData.y0 = Math.random() * h; bands.push(b); g.add(b);
  }
  g.add(part(new THREE.IcosahedronGeometry(2.2, 0), PAL.white, { pos: [-side * 1.5, bottom, 0], scale: [1.2, 0.5, 1.6] }));
  g.userData.animate = (t) => bands.forEach((b) => { b.position.y = bottom + ((b.userData.y0 - t * 25) % h + h) % h; });
  return g;
}

/** Natural rock arch spanning the canyon, high above (you fly under it). */
export function arch(w, y) {
  const g = new THREE.Group();
  g.add(part(jitter(new THREE.BoxGeometry(2 * w + 8, 7, 6, 4, 2, 2), 0.6, 11), PAL.cliffDark, { pos: [0, y + 3.5, 0] }));
  for (const s of [-1, 1]) g.add(part(jitter(new THREE.BoxGeometry(5, 9, 6, 2, 2, 2), 0.6, 12 + s), PAL.cliff, { pos: [s * (w - 1), y - 2, 0] }));
  return g;
}

/** A swarm of bats crossing the cave around height y. */
export function bats(y) {
  const g = new THREE.Group();
  const list = [];
  for (let i = 0; i < 14; i++) {
    const b = bird({ size: 0.7, body: 0x141018, wing: 0x221a28, flap: 22 });
    b.position.set((Math.random() - 0.5) * 14, y + (Math.random() - 0.5) * 10, (Math.random() - 0.5) * 16);
    b.userData.v = new THREE.Vector3((Math.random() - 0.5) * 6, (Math.random() - 0.5) * 2, 8 + Math.random() * 6);
    list.push(b); g.add(b);
  }
  g.userData.animate = (t, dt) => list.forEach((b) => { b.userData.animate(t); b.position.addScaledVector(b.userData.v, dt); b.position.x = Math.max(-8, Math.min(8, b.position.x)); });
  return g;
}

/** Glowing crystal gate framing the safe window (lo..hi), width w each side. */
export function crystalGate(w, lo, hi) {
  const g = new THREE.Group();
  const glow = new THREE.MeshLambertMaterial({ color: 0x39f3ff, emissive: 0x1aa0c0, flatShading: true });
  const rock = new THREE.MeshLambertMaterial({ color: 0x665a74, flatShading: true });
  for (const s of [-1, 1]) {
    const side = new THREE.Mesh(new THREE.BoxGeometry(3, hi - lo + 6, 3), rock); side.position.set(s * (w - 2.5), (lo + hi) / 2, 0); g.add(side);
    for (let k = 0; k < 4; k++) { const c = new THREE.Mesh(new THREE.OctahedronGeometry(0.8, 0), glow); c.position.set(s * (w - 4.2), lo + ((k + 0.5) / 4) * (hi - lo), 0); c.scale.y = 1.8; g.add(c); }
  }
  for (const y of [lo - 1, hi + 1]) { const bar = new THREE.Mesh(new THREE.BoxGeometry(2 * w - 4, 1.2, 1.2), glow); bar.position.y = y; g.add(bar); }
  g.userData.animate = (t) => { glow.emissiveIntensity = 0.7 + Math.sin(t * 4) * 0.3; };
  return g;
}

/** A small lake (water + sandy shore), lying flat on the valley floor. */
export function lake(r = 30) {
  const g = new THREE.Group();
  g.add(part(jitter(new THREE.CircleGeometry(r * 1.12, 9), 0.6, 2), PAL.sand, { rot: [-Math.PI / 2, 0, 0], pos: [0, 0.02, 0] }));
  g.add(part(jitter(new THREE.CircleGeometry(r, 9), 0.6, 3), PAL.water, { rot: [-Math.PI / 2, 0, 0], pos: [0, 0.08, 0] }));
  g.add(part(jitter(new THREE.CircleGeometry(r * 0.55, 7), 0.4, 4), PAL.waterDeep, { rot: [-Math.PI / 2, 0, 0], pos: [r * 0.1, 0.12, 0] }));
  return g;
}

// ---------------------------------------------------------------- soft clouds
// Real volumetric rendering (ray-marching) is too heavy for a phone, so clouds
// are built from overlapping soft, see-through puffs that always face the
// camera: they read as fluffy volumes, let the sky show through at the edges,
// and fade into the fog.
let puffTex = null;
function puffTexture() {
  if (puffTex) return puffTex;
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const x = c.getContext('2d');
  // a few offset blobs for a lumpy, natural edge
  for (const [cx, cy, r, a] of [[64, 66, 58, 0.9], [44, 70, 36, 0.6], [86, 62, 38, 0.6], [62, 48, 34, 0.5]]) {
    const g = x.createRadialGradient(cx, cy, 0, cx, cy, r);
    g.addColorStop(0, `rgba(255,255,255,${a})`); g.addColorStop(0.55, `rgba(255,255,255,${a * 0.55})`); g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g; x.fillRect(0, 0, 128, 128);
  }
  puffTex = new THREE.CanvasTexture(c);
  puffTex.colorSpace = THREE.SRGBColorSpace;
  return puffTex;
}
export function softCloud(size = 1) {
  const g = new THREE.Group();
  const n = 7 + Math.floor(Math.random() * 6);
  for (let i = 0; i < n; i++) {
    const shade = 0.82 + Math.random() * 0.18;
    const low = i < n / 3;   // flatter, greyer underside
    const m = new THREE.SpriteMaterial({ map: puffTexture(), transparent: true, depthWrite: false, opacity: 0.55 + Math.random() * 0.3,
      color: new THREE.Color(shade, shade, low ? shade * 0.98 : 1).multiplyScalar(low ? 0.88 : 1) });
    const s = new THREE.Sprite(m);
    const r = (6 + Math.random() * 7) * size;
    s.scale.set(r * 1.6, r, 1);
    s.position.set((Math.random() - 0.5) * 22 * size, (low ? -2 : Math.random() * 4) * size, (Math.random() - 0.5) * 10 * size);
    g.add(s);
  }
  return g;
}

/** One soft puff (smoke, fire, cloud bits). additive = glowing (fire, sparks). */
export function puff(color = 0xffffff, opacity = 0.8, additive = false) {
  const m = new THREE.SpriteMaterial({ map: puffTexture(), color, transparent: true, opacity, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending, fog: !additive });
  return new THREE.Sprite(m);
}

/** A heart outline made of pink-white cloud puffs, standing across your path (fly through the middle). */
export function cloudHeart(size = 16) {
  const g = new THREE.Group();
  const N = 34;
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2;
    const x = 16 * Math.sin(a) ** 3, y = 13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a);
    for (let j = 0; j < 2; j++) {
      const p = puff(new THREE.Color().setHSL(0.95, 0.75, 0.82 + Math.random() * 0.12), 0.85);
      const r = size * (0.22 + Math.random() * 0.12);
      p.scale.set(r, r, 1);
      p.position.set((x / 16) * size + (Math.random() - 0.5) * 1.2, (y / 16) * size + (Math.random() - 0.5) * 1.2, (Math.random() - 0.5) * 2);
      p.userData.home = p.position.clone();
      g.add(p);
    }
  }
  return g;
}
