// Aircraft: hero jet, pursuer drone, Valley Run enemies. Nose points to −z.
// Each asset: build() → THREE.Group; animate(obj, t, dt, state); states: names the viewer can trigger.

import { THREE, PAL, part, slab, jitter, mat } from './kit.js?v=67';

// ---------------------------------------------------------------- hero jet
function buildJet() {
  const g = new THREE.Group();
  const body = new THREE.Group();
  g.add(body);
  // fuselage: hexagonal, slightly tapered, with a red nose
  body.add(part(new THREE.CylinderGeometry(0.55, 0.65, 3.6, 6), PAL.white, { rot: [Math.PI / 2, 0, 0] }));
  body.add(part(new THREE.ConeGeometry(0.55, 1.8, 6), PAL.red, { rot: [-Math.PI / 2, 0, 0], pos: [0, 0, -2.7] }));
  body.add(part(new THREE.CylinderGeometry(0.65, 0.45, 0.9, 6), PAL.metal, { rot: [Math.PI / 2, 0, 0], pos: [0, 0, 2.25] }));
  // canopy
  body.add(part(new THREE.SphereGeometry(0.45, 6, 3, 0, Math.PI * 2, 0, Math.PI / 2), PAL.glass, { pos: [0, 0.35, -1.1], scale: [0.9, 0.9, 2.1], opts: { emissive: 0x0b3a55 } }));
  // swept wings with red tips
  for (const s of [-1, 1]) {
    const wing = slab([[0, -0.6], [s * 3.1, 0.7], [s * 3.1, 1.25], [0, 1.4]], 0.14, PAL.white, { rot: [Math.PI / 2, 0, 0], pos: [0, -0.1, 0] });
    body.add(wing);
    body.add(part(new THREE.BoxGeometry(0.5, 0.18, 0.7), PAL.red, { pos: [s * 3.05, -0.1, 1.0] }));
    // side intakes
    body.add(part(new THREE.BoxGeometry(0.35, 0.5, 1.1), PAL.navy, { pos: [s * 0.68, -0.05, -0.2] }));
    // tail fins (canted) and stabilisers
    const fin = slab([[0, 0], [0.9, 0], [1.2, 1.1], [0.75, 1.1]], 0.1, PAL.orange, { rot: [0, Math.PI / 2, 0], pos: [s * 0.35, 0.3, 1.9] });
    fin.rotation.z = s * -0.28;
    body.add(fin);
    body.add(slab([[0, 0], [s * 1.3, 0.5], [s * 1.3, 0.85], [0, 0.9]], 0.1, PAL.white, { rot: [Math.PI / 2, 0, 0], pos: [0, 0, 1.6] }));
  }
  // exhaust flame (animated)
  const flame = part(new THREE.ConeGeometry(0.38, 1.4, 6), PAL.orange, { rot: [Math.PI / 2, 0, 0], pos: [0, 0, 3.3], opts: { emissive: 0xff7a1a } });
  const core = part(new THREE.ConeGeometry(0.2, 0.9, 6), PAL.yellow, { rot: [Math.PI / 2, 0, 0], pos: [0, 0, 3.05], opts: { emissive: 0xffd23f } });
  body.add(flame, core);
  body.children.forEach((m) => { if (m.material) m.userData.orig = m.material; });
  g.userData = { body, flame, core, parts: [...body.children] };
  return g;
}

function animateJet(g, t, dt, state) {
  const { body, flame, core } = g.userData;
  // throttle 0..1 (set by the game from your speed); otherwise from the state
  const th = g.userData.throttle ?? (state === 'boost' ? 1 : 0.45);
  const flick = 0.88 + Math.sin(t * 40) * 0.12;
  const f = (0.35 + th * 1.9) * flick;                 // flame length grows with speed
  const w = 0.7 + th * 0.6;                            // and gets wider
  flame.scale.set(w, f, w); core.scale.set(w, f * 1.1, w);
  flame.position.z = 3.05 + 0.5 * f;
  core.position.z = 2.9 + 0.35 * f;
  // colour: deep orange when slow → yellow-white when fast
  if (g.userData.plasma) {
    flame.position.z = 2.95 + 0.5 * f; core.position.z = 2.8 + 0.35 * f;
    if (g.userData.lastTh == null || Math.abs(g.userData.lastTh - th) > 0.02) {
      g.userData.lastTh = th;   // cyan → blue-white plasma
      const fm = mat(new THREE.Color(0x1fb8ff).lerp(new THREE.Color(0xb8f6ff), th).getHex(), { emissive: new THREE.Color(0x0a7cff).lerp(new THREE.Color(0x9ff4ff), th).getHex() });
      flame.children.forEach((c) => { c.material = fm; });
    }
  } else if (g.userData.lastTh == null || Math.abs(g.userData.lastTh - th) > 0.02) {
    g.userData.lastTh = th;
    flame.material = mat(new THREE.Color(0xff6a1a).lerp(new THREE.Color(0xffd23f), th).getHex(), { emissive: new THREE.Color(0xff5a00).lerp(new THREE.Color(0xffe680), th).getHex() });
    core.material = mat(new THREE.Color(0xffd23f).lerp(new THREE.Color(0xffffff), th).getHex(), { emissive: new THREE.Color(0xffc040).lerp(new THREE.Color(0xffffff), th).getHex() });
  }
  body.position.y = state === 'explode' ? body.position.y : (g.userData.grounded ? 0 : Math.sin(t * 2) * 0.12);
  body.rotation.z = state === 'bank' ? Math.sin(t * 1.5) * 0.6 : Math.sin(t * 0.8) * 0.06;
  // pitch (nose up = positive): the game can drive it smoothly via userData.pitch
  body.rotation.x = g.userData.pitch ?? (state === 'climb' ? 0.3 : state === 'dive' ? -0.3 : 0);
  const hit = state === 'hit' && Math.floor(t * 10) % 2;
  body.children.forEach((m) => { if (m.material?.emissive && m !== flame && m !== core) m.material = hit ? mat(PAL.red, { emissive: 0x661100 }) : m.userData.orig ?? (m.userData.orig = m.material); });
  explode(g, t, dt, state);
}


// ---------------------------------------------------------------- sci-fi star runner (hero)
// Arrow hull in gunmetal and white, forward-raked wings with neon edges, two
// engine pods with cyan plasma that grows and whitens with your speed.
function buildShip() {
  const g = new THREE.Group();
  const body = new THREE.Group();
  g.add(body);
  const NEON = 0x39f3ff;
  // hull: a long faceted arrow (4-sided cones back to back)
  body.add(part(new THREE.ConeGeometry(0.75, 4.2, 4), PAL.white, { rot: [-Math.PI / 2, Math.PI / 4, 0], pos: [0, 0, -1.6], scale: [1.25, 1, 0.6] }));
  body.add(part(new THREE.CylinderGeometry(0.75, 0.6, 2.2, 4), 0x3a4150, { rot: [Math.PI / 2, Math.PI / 4, 0], pos: [0, 0, 1.55], scale: [1.25, 1, 0.6] }));
  // spine and cockpit
  body.add(part(new THREE.BoxGeometry(0.28, 0.35, 3.2), 0x3a4150, { pos: [0, 0.38, 0.4] }));
  body.add(part(new THREE.OctahedronGeometry(0.5, 0), 0xff8a3d, { pos: [0, 0.38, -1.2], scale: [0.7, 0.55, 1.9], opts: { emissive: 0x5a2000 } }));
  for (const s of [-1, 1]) {
    // forward-raked wing with a neon leading strip and a tip fin
    body.add(slab([[s * 0.5, -0.4], [s * 3.4, 1.6], [s * 3.4, 2.2], [s * 0.5, 1.6]], 0.12, PAL.white, { rot: [Math.PI / 2, 0, 0], pos: [0, -0.05, 0] }));
    body.add(part(new THREE.BoxGeometry(0.12, 0.08, 2.4), NEON, { rot: [0, s * -0.6, 0], pos: [s * 1.95, 0.05, 0.62], opts: { emissive: NEON } }));
    body.add(slab([[0, 0], [0.9, 0], [1.1, 0.9], [0.6, 0.9]], 0.08, 0x3a4150, { rot: [0, Math.PI / 2, 0], pos: [s * 3.35, 0.05, 2.2] }));
    // engine pods
    body.add(part(new THREE.CylinderGeometry(0.42, 0.5, 2.4, 6), 0x2b3140, { rot: [Math.PI / 2, 0, 0], pos: [s * 1.05, -0.15, 1.3] }));
    body.add(part(new THREE.TorusGeometry(0.42, 0.08, 4, 6), NEON, { pos: [s * 1.05, -0.15, 2.5], opts: { emissive: NEON } }));
  }
  // plasma exhaust: two cones per layer, grouped so the game can scale them like one flame
  const flame = new THREE.Group(), core = new THREE.Group();
  for (const s of [-1, 1]) {
    flame.add(part(new THREE.ConeGeometry(0.36, 1.4, 6), NEON, { rot: [Math.PI / 2, 0, 0], pos: [s * 1.05, -0.15, 0], opts: { emissive: NEON } }));
    core.add(part(new THREE.ConeGeometry(0.18, 0.9, 6), 0xffffff, { rot: [Math.PI / 2, 0, 0], pos: [s * 1.05, -0.15, 0], opts: { emissive: 0xffffff } }));
  }
  flame.position.z = 3.2; core.position.z = 3.0;
  body.add(flame, core);
  body.children.forEach((m) => { if (m.material) m.userData.orig = m.material; });   // real colours, for the hit flash
  g.userData = { body, flame, core, plasma: true, parts: [...body.children] };
  return g;
}

// Parts fly apart and fall (shared by every aircraft); reset when leaving the state.
function explode(g, t, dt, state) {
  const parts = g.userData.body.children;
  if (state === 'explode') {
    if (!g.userData.boom) {
      g.userData.boom = parts.map((p) => ({ p, home: p.position.clone(), rot: p.rotation.clone(), v: new THREE.Vector3((Math.random() - 0.5) * 8, Math.random() * 6 + 2, (Math.random() - 0.5) * 8), w: new THREE.Vector3(Math.random() * 6, Math.random() * 6, Math.random() * 6) }));
    }
    for (const b of g.userData.boom) {
      b.v.y -= 12 * dt;
      b.p.position.addScaledVector(b.v, dt);
      b.p.rotation.x += b.w.x * dt; b.p.rotation.y += b.w.y * dt;
      if (b.p.position.y < -6) { b.p.position.copy(b.home); b.p.rotation.copy(b.rot); b.v.set((Math.random() - 0.5) * 8, Math.random() * 6 + 2, (Math.random() - 0.5) * 8); }
    }
  } else if (g.userData.boom) {
    for (const b of g.userData.boom) { b.p.position.copy(b.home); b.p.rotation.copy(b.rot); }
    g.userData.boom = null;
  }
}

// ---------------------------------------------------------------- pursuer drone
function buildDrone() {
  const g = new THREE.Group();
  const body = new THREE.Group();
  g.add(body);
  body.add(part(jitter(new THREE.IcosahedronGeometry(1.1, 0), 0.12, 3), PAL.red));
  body.add(part(new THREE.CylinderGeometry(1.15, 1.15, 0.35, 8), PAL.black));
  const eye = part(new THREE.SphereGeometry(0.35, 6, 4), PAL.yellow, { pos: [0, 0, -1.05], opts: { emissive: 0xffaa00 } });
  body.add(eye);
  const rotors = [];
  for (const [x, z] of [[-1.6, -1.2], [1.6, -1.2], [-1.6, 1.2], [1.6, 1.2]]) {
    body.add(part(new THREE.BoxGeometry(Math.abs(x) * 0.9, 0.15, 0.2), PAL.black, { pos: [x / 2, 0.1, z / 2], rot: [0, Math.atan2(z, x) * -1, 0] }));
    body.add(part(new THREE.CylinderGeometry(0.22, 0.22, 0.5, 6), PAL.black, { pos: [x, 0.25, z] }));
    const r = part(new THREE.BoxGeometry(1.5, 0.05, 0.22), PAL.metal, { pos: [x, 0.52, z] });
    rotors.push(r); body.add(r);
  }
  g.userData = { body, rotors, eye };
  return g;
}
function animateDrone(g, t, dt, state) {
  const { body, rotors, eye } = g.userData;
  rotors.forEach((r, i) => { r.rotation.y += dt * (i % 2 ? 30 : -30); });
  body.position.y = Math.sin(t * 3) * 0.2;
  body.rotation.z = Math.sin(t * 1.3) * 0.08;
  eye.material = (state === 'alert' && Math.floor(t * 6) % 2) ? mat(PAL.white, { emissive: 0xffffff }) : mat(PAL.yellow, { emissive: 0xffaa00 });
  explode(g, t, dt, state);
}

// ---------------------------------------------------------------- Valley enemies
function buildHornet() {
  const g = new THREE.Group();
  const body = new THREE.Group();
  g.add(body);
  body.add(part(new THREE.OctahedronGeometry(0.7, 0), PAL.yellow, { scale: [0.8, 0.8, 1.6] }));
  body.add(part(new THREE.CylinderGeometry(0.62, 0.62, 0.3, 6), PAL.black, { rot: [Math.PI / 2, 0, 0], pos: [0, 0, 0.25] }));
  body.add(part(new THREE.CylinderGeometry(0.5, 0.5, 0.25, 6), PAL.black, { rot: [Math.PI / 2, 0, 0], pos: [0, 0, 0.75] }));
  body.add(part(new THREE.ConeGeometry(0.15, 0.6, 5), PAL.black, { rot: [Math.PI / 2, 0, 0], pos: [0, 0, 1.4] }));
  body.add(part(new THREE.SphereGeometry(0.28, 5, 4), PAL.red, { pos: [0, 0.1, -0.9], opts: { emissive: 0x550000 } }));
  const wings = [-1, 1].map((s) => {
    const w = part(new THREE.BoxGeometry(1.4, 0.04, 0.6), PAL.glass, { pos: [s * 0.8, 0.45, 0], opts: { transparent: true, opacity: 0.7 } });
    body.add(w); return w;
  });
  g.userData = { body, wings };
  return g;
}
function animateHornet(g, t, dt, state) {
  const { body, wings } = g.userData;
  wings.forEach((w, i) => { w.rotation.z = (i ? -1 : 1) * Math.sin(t * 50) * 0.5; });
  body.position.y = Math.sin(t * 4) * 0.25;
  body.position.x = Math.sin(t * 1.7) * 0.3;
  explode(g, t, dt, state);
}

function buildInterceptor() {
  const g = new THREE.Group();
  const body = new THREE.Group();
  g.add(body);
  body.add(part(new THREE.ConeGeometry(0.5, 3, 4), PAL.purple, { rot: [-Math.PI / 2, Math.PI / 4, 0] }));
  for (const s of [-1, 1]) body.add(slab([[0, -0.4], [s * 1.6, 1.2], [0, 1.4]], 0.1, PAL.navy, { rot: [Math.PI / 2, 0, 0] }));
  body.add(part(new THREE.SphereGeometry(0.25, 5, 3), PAL.red, { pos: [0, 0.2, -0.6], opts: { emissive: 0x770000 } }));
  body.add(part(new THREE.ConeGeometry(0.25, 0.8, 5), PAL.orange, { rot: [Math.PI / 2, 0, 0], pos: [0, 0, 1.8], opts: { emissive: 0xff5500 } }));
  g.userData = { body };
  return g;
}
function animateInterceptor(g, t, dt, state) {
  g.userData.body.rotation.z = Math.sin(t * 2.2) * 0.5;
  g.userData.body.position.y = Math.sin(t * 1.4) * 0.3;
  explode(g, t, dt, state);
}

function buildBalloonMine() {
  const g = new THREE.Group();
  const body = new THREE.Group();
  g.add(body);
  const colors = [PAL.red, PAL.orange, PAL.yellow, PAL.orange];
  for (let i = 0; i < 8; i++) {
    body.add(part(new THREE.SphereGeometry(1.6, 2, 6, (i / 8) * Math.PI * 2, Math.PI / 4), colors[i % 4], { pos: [0, 2.2, 0], scale: [1, 1.2, 1], opts: { emissive: colors[i % 4], emissiveIntensity: 0.25 } }));
  }
  body.add(part(new THREE.ConeGeometry(0.9, 1.1, 8), PAL.red, { pos: [0, 0.65, 0], rot: [Math.PI, 0, 0] }));
  body.add(part(new THREE.BoxGeometry(0.7, 0.5, 0.7), PAL.trunk, { pos: [0, -0.4, 0] }));
  for (const [x, z] of [[-0.3, -0.3], [0.3, -0.3], [-0.3, 0.3], [0.3, 0.3]]) body.add(part(new THREE.CylinderGeometry(0.02, 0.02, 0.8, 3), PAL.black, { pos: [x, 0.05, z] }));
  // it's a mine: spikes around the basket
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    body.add(part(new THREE.ConeGeometry(0.12, 0.5, 4), PAL.metal, { pos: [Math.cos(a) * 0.55, -0.4, Math.sin(a) * 0.55], rot: [0, 0, Math.PI / 2 - 0], scale: 1 }));
  }
  g.userData = { body };
  return g;
}
function animateBalloon(g, t, dt, state) {
  g.userData.body.position.y = Math.sin(t * 0.9) * 0.35;
  g.userData.body.rotation.y += dt * 0.3;
  explode(g, t, dt, state);
}


// ---------------------------------------------------------------- villain raider
// Charcoal and crimson, a forked double prong up front, wings swept down like
// claws, a glowing red eye and red engines. Nose points to −z.
function buildRaider() {
  const g = new THREE.Group();
  const body = new THREE.Group();
  g.add(body);
  const RED = 0xff2a3a, DARK = 0x24222a, CRIM = 0x8a1a2a;
  body.add(part(new THREE.OctahedronGeometry(1, 0), DARK, { scale: [1.1, 0.6, 2.0], pos: [0, 0, 0.3] }));
  body.add(part(new THREE.OctahedronGeometry(0.45, 0), RED, { pos: [0, 0.35, -1.1], scale: [1, 0.6, 1.4], opts: { emissive: RED } }));
  for (const s of [-1, 1]) {
    // forked prongs
    body.add(part(new THREE.ConeGeometry(0.28, 2.6, 4), CRIM, { rot: [-Math.PI / 2, 0, 0], pos: [s * 0.75, -0.1, -2.1] }));
    // claw wings, swept back and angled down
    body.add(slab([[s * 0.6, -0.6], [s * 3.2, 1.6], [s * 2.6, 2.1], [s * 0.6, 1.2]], 0.12, CRIM, { rot: [Math.PI / 2, s * 0.25, 0], pos: [0, 0, 0] }));
    body.add(part(new THREE.BoxGeometry(0.1, 0.08, 1.6), RED, { rot: [0, s * 0.5, 0], pos: [s * 2.1, -0.25, 1.0], opts: { emissive: RED } }));
    body.add(part(new THREE.ConeGeometry(0.2, 1.4, 4), DARK, { pos: [s * 3.0, -0.6, 1.8], rot: [0.3, 0, 0] }));
    // engines
    body.add(part(new THREE.CylinderGeometry(0.35, 0.42, 1.6, 6), DARK, { rot: [Math.PI / 2, 0, 0], pos: [s * 0.7, 0, 1.6] }));
  }
  body.add(slab([[0, 0], [1.2, 0], [1.4, 1.1], [0.7, 1.1]], 0.1, CRIM, { rot: [0, Math.PI / 2, 0], pos: [0, 0.4, 1.8] }));
  const flame = new THREE.Group();
  for (const s of [-1, 1]) flame.add(part(new THREE.ConeGeometry(0.3, 1.2, 6), 0xff5a3a, { rot: [Math.PI / 2, 0, 0], pos: [s * 0.7, 0, 0], opts: { emissive: 0xff2a10 } }));
  flame.position.z = 2.9;
  body.add(flame);
  body.children.forEach((m) => { if (m.material) m.userData.orig = m.material; });
  g.userData = { body, flame, eye: body.children[1] };
  return g;
}
function animateRaider(g, t, dt, state) {
  const { body, flame, eye } = g.userData;
  const k = 0.85 + Math.sin(t * 37 + g.id) * 0.15;
  flame.scale.set(1, k * (state === 'chase' ? 1.4 : 1), 1);
  eye.scale.setScalar(0.9 + Math.sin(t * 6) * 0.15);
  if (state !== 'explode' && state !== 'wreck') {
    body.position.y = Math.sin(t * 2.3 + g.id) * 0.25;
    body.rotation.z = Math.sin(t * 1.1 + g.id) * 0.15;
  }
  explode(g, t, dt, state);
}

export const AIRCRAFT = [
  { id: 'star-runner', name: 'Star runner (sci-fi hero)', category: 'Hero', build: buildShip, animate: animateJet, states: ['fly', 'boost', 'bank', 'climb', 'dive', 'hit', 'explode'], size: 7 },
  { id: 'hero-jet', name: 'Hero jet', category: 'Hero', build: buildJet, animate: animateJet, states: ['fly', 'boost', 'bank', 'climb', 'dive', 'hit', 'explode'], size: 7 },
  { id: 'drone', name: 'Pursuer drone', category: 'Hero', build: buildDrone, animate: animateDrone, states: ['hover', 'alert', 'explode'], size: 5 },
  { id: 'raider', name: 'Villain raider', category: 'Enemies (Sky)', build: buildRaider, animate: animateRaider, states: ['fly', 'chase', 'explode'], size: 7 },
  { id: 'hornet', name: 'Hornet drone', category: 'Enemies (Valley)', build: buildHornet, animate: animateHornet, states: ['fly', 'explode'], size: 3 },
  { id: 'interceptor', name: 'Interceptor', category: 'Enemies (Valley)', build: buildInterceptor, animate: animateInterceptor, states: ['fly', 'explode'], size: 4 },
  { id: 'balloon-mine', name: 'Balloon mine', category: 'Enemies (Valley)', build: buildBalloonMine, animate: animateBalloon, states: ['float', 'explode'], size: 5 },
];
