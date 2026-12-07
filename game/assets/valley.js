// Valley Run set pieces: take-off airstrip, nature, buildings and obstacles.
// Style: faceted, flat-shaded, sunny palette (style refs: valley, floating island).

import { THREE, PAL, part, jitter, hash } from './kit.js?v=52';

const still = () => {};

// ---------------------------------------------------------------- take-off airstrip
function buildAirstrip() {
  const g = new THREE.Group();
  // grassy plateau with cliff sides
  g.add(part(jitter(new THREE.CylinderGeometry(13, 10, 5, 8, 2), 0.9, 7), PAL.cliff, { pos: [0, -2.6, 0] }));
  g.add(part(jitter(new THREE.CylinderGeometry(13.2, 13, 0.6, 8), 0.3, 8), PAL.grass, { pos: [0, 0, 0] }));
  // runway
  g.add(part(new THREE.BoxGeometry(3.4, 0.12, 22), PAL.asphalt, { pos: [0, 0.35, 0] }));
  for (let z = -9; z <= 9; z += 3) g.add(part(new THREE.BoxGeometry(0.3, 0.13, 1.4), PAL.stripe, { pos: [0, 0.37, z] }));
  for (const s of [-1, 1]) for (let k = -1; k <= 1; k++) g.add(part(new THREE.BoxGeometry(0.25, 0.13, 0.9), PAL.stripe, { pos: [k * 0.6, 0.37, s * 10.2] }));
  // hangar (half barrel), control tower, windsock
  g.add(part(new THREE.CylinderGeometry(2.4, 2.4, 5, 6, 1, false, 0, Math.PI), PAL.metal, { rot: [Math.PI / 2, 0, Math.PI / 2], pos: [6, 0.3, 3] }));
  g.add(part(new THREE.BoxGeometry(5.2, 0.2, 0.3), PAL.red, { pos: [6, 0.4, 0.45] }));
  g.add(part(new THREE.BoxGeometry(1.4, 4, 1.4), PAL.white, { pos: [-5.5, 2.3, -4] }));
  g.add(part(new THREE.CylinderGeometry(1.3, 1.1, 1, 6), PAL.glass, { pos: [-5.5, 4.8, -4], opts: { emissive: 0x0b3a55 } }));
  g.add(part(new THREE.ConeGeometry(1.4, 0.8, 6), PAL.red, { pos: [-5.5, 5.7, -4] }));
  g.add(part(new THREE.CylinderGeometry(0.06, 0.06, 3, 4), PAL.metal, { pos: [-4, 1.8, 6] }));
  const sock = new THREE.Group();
  for (let i = 0; i < 3; i++) sock.add(part(new THREE.CylinderGeometry(0.28 - i * 0.06, 0.34 - i * 0.06, 0.55, 6), i % 2 ? PAL.white : PAL.orange, { rot: [0, 0, Math.PI / 2], pos: [0.3 + i * 0.55, 0, 0] }));
  sock.position.set(-4, 3.1, 6);
  g.add(sock);
  // a few trees on the plateau edge
  for (const [x, z] of [[9, -6], [-9, 2], [8, 8], [-8, -8]]) { const t = buildPine(); t.position.set(x, 0.2, z); t.scale.setScalar(0.8); g.add(t); }
  g.userData = { sock };
  return g;
}
const animateAirstrip = (g, t) => { g.userData.sock.rotation.y = Math.sin(t * 0.7) * 0.4; g.userData.sock.rotation.z = Math.sin(t * 3) * 0.05; };

// ---------------------------------------------------------------- nature
function buildPine(seed = 1) {
  const g = new THREE.Group();
  g.add(part(new THREE.CylinderGeometry(0.25, 0.32, 1.2, 5), PAL.trunk, { pos: [0, 0.6, 0] }));
  const tiers = [[1.6, 1.8, 1.6, PAL.pineDark], [1.25, 1.6, 2.6, PAL.pine], [0.85, 1.4, 3.5, PAL.pine]];
  for (const [r, h, y, c] of tiers) g.add(part(jitter(new THREE.ConeGeometry(r, h, 6), 0.12, seed + y), c, { pos: [0, y, 0] }));
  return g;
}
function buildOak(seed = 2) {
  const g = new THREE.Group();
  g.add(part(jitter(new THREE.CylinderGeometry(0.28, 0.45, 2.4, 5), 0.08, seed), PAL.trunk, { pos: [0, 1.2, 0] }));
  g.add(part(new THREE.CylinderGeometry(0.12, 0.16, 1.2, 4), PAL.trunk, { pos: [0.5, 2.4, 0], rot: [0, 0, -0.7] }));
  for (const [x, y, z, r, c] of [[0, 3.2, 0, 1.5, PAL.leaf], [1.1, 2.9, 0.3, 1.1, PAL.leafDark], [-0.9, 2.8, -0.2, 1.0, PAL.leaf], [0.2, 2.6, 1, 0.9, PAL.leafDark]]) {
    g.add(part(jitter(new THREE.IcosahedronGeometry(r, 0), 0.2, seed + x), c, { pos: [x, y, z] }));
  }
  return g;
}
function buildRock(seed = 3) {
  const g = new THREE.Group();
  g.add(part(jitter(new THREE.DodecahedronGeometry(1.2, 0), 0.45, seed), PAL.rock, { scale: [1.3, 0.8, 1] }));
  g.add(part(jitter(new THREE.DodecahedronGeometry(0.6, 0), 0.25, seed + 1), PAL.rockDark, { pos: [1.2, -0.2, 0.5] }));
  return g;
}
function buildMountain(seed = 4) {
  const g = new THREE.Group();
  const geo = jitter(new THREE.ConeGeometry(9, 14, 8, 3), 1.6, seed);
  g.add(part(geo, PAL.cliff, { pos: [0, 7, 0] }));
  g.add(part(jitter(new THREE.ConeGeometry(3.3, 4.6, 8, 1), 0.4, seed + 2), PAL.snow, { pos: [0.2, 12, 0.1] }));
  g.add(part(jitter(new THREE.ConeGeometry(6, 8, 7, 2), 1, seed + 3), PAL.cliffDark, { pos: [6, 4, 3] }));
  return g;
}
function buildHill(seed = 5) {
  const g = new THREE.Group();
  g.add(part(jitter(new THREE.SphereGeometry(5, 7, 4, 0, Math.PI * 2, 0, Math.PI / 2), 0.6, seed), PAL.grass, { scale: [1.4, 0.6, 1] }));
  for (let i = 0; i < 4; i++) { const t = buildPine(seed + i); t.position.set((hash(seed + i) - 0.5) * 8, 1.5 + hash(i) * 0.5, (hash(seed * 2 + i) - 0.5) * 5); t.scale.setScalar(0.6); g.add(t); }
  return g;
}
function buildCloud(seed = 6) {
  const g = new THREE.Group();
  for (const [x, y, z, r] of [[0, 0.4, 0, 1.6], [1.6, 0, 0.2, 1.2], [-1.6, 0, -0.1, 1.2], [0.6, 0.1, 0.9, 1], [-0.7, 0.2, -0.8, 1]]) {
    g.add(part(jitter(new THREE.IcosahedronGeometry(r, 0), 0.25, seed + x), PAL.cloud, { pos: [x, y, z], scale: [1, 0.75, 1] }));
  }
  return g;
}
const animateCloud = (g, t) => { g.children.forEach((c, i) => { c.position.y += Math.sin(t * 0.5 + i) * 0.002; }); };

// ---------------------------------------------------------------- buildings & obstacles
function buildCabin() {
  const g = new THREE.Group();
  g.add(part(new THREE.BoxGeometry(3, 1.8, 2.2), PAL.sand, { pos: [0, 0.9, 0] }));
  const roof = new THREE.Shape([new THREE.Vector2(-1.8, 0), new THREE.Vector2(1.8, 0), new THREE.Vector2(0, 1.3)].map((v) => v));
  const rg = new THREE.ExtrudeGeometry(roof, { depth: 2.6, bevelEnabled: false }); rg.translate(0, 0, -1.3);
  g.add(part(rg, PAL.roof, { pos: [0, 1.8, 0] }));
  g.add(part(new THREE.BoxGeometry(0.4, 1, 0.4), PAL.rockDark, { pos: [0.8, 2.7, -0.5] }));
  g.add(part(new THREE.BoxGeometry(0.6, 1, 0.05), PAL.trunk, { pos: [0, 0.5, 1.12] }));
  for (const s of [-1, 1]) g.add(part(new THREE.BoxGeometry(0.5, 0.5, 0.05), PAL.glass, { pos: [s * 0.9, 1.1, 1.12] }));
  return g;
}
function buildBridge() {
  const g = new THREE.Group();
  g.add(part(new THREE.BoxGeometry(18, 0.5, 2.4), PAL.trunk, { pos: [0, 6, 0] }));
  for (const s of [-1, 1]) {
    g.add(part(new THREE.BoxGeometry(18, 0.15, 0.15), PAL.cliffDark, { pos: [0, 6.8, s * 1.1] }));
    for (let x = -8; x <= 8; x += 2) g.add(part(new THREE.BoxGeometry(0.15, 0.7, 0.15), PAL.cliffDark, { pos: [x, 6.5, s * 1.1] }));
    g.add(part(jitter(new THREE.BoxGeometry(2.2, 6, 2.6), 0.3, s + 9), PAL.rock, { pos: [s * 8, 3, 0] }));
  }
  return g;
}
function buildRidge() {
  const g = new THREE.Group();
  g.add(part(jitter(new THREE.BoxGeometry(24, 9, 3, 8, 3, 1), 0.9, 11), PAL.cliff, { pos: [0, 4.5, 0] }));
  g.add(part(new THREE.BoxGeometry(24, 0.2, 0.2), PAL.yellow, { pos: [0, 10.2, 0], opts: { emissive: 0x886600 } }));
  for (let x = -10; x <= 10; x += 5) g.add(part(new THREE.ConeGeometry(0.25, 1, 4), PAL.red, { pos: [x, 10.8, 0], opts: { emissive: 0x550000 } }));
  return g;
}
function buildArch() {
  const g = new THREE.Group();
  for (const s of [-1, 1]) g.add(part(jitter(new THREE.CylinderGeometry(1.4, 2.2, 12, 6, 3), 0.5, s + 13), PAL.cliff, { pos: [s * 7, 6, 0] }));
  g.add(part(jitter(new THREE.BoxGeometry(17, 3, 3.2, 6, 2, 1), 0.6, 14), PAL.cliffDark, { pos: [0, 12.5, 0] }));
  g.add(part(jitter(new THREE.BoxGeometry(14, 0.6, 3.4, 5, 1, 1), 0.3, 15), PAL.grass, { pos: [0, 14.2, 0] }));
  return g;
}
function buildIsland() {
  const outer = new THREE.Group();
  const g = new THREE.Group();          // floats inside `outer`, so placing the island still works
  outer.add(g);
  g.add(part(jitter(new THREE.ConeGeometry(5, 7, 6, 2), 0.8, 16), PAL.cliff, { rot: [Math.PI, 0, 0], pos: [0, -3.5, 0] }));
  g.add(part(jitter(new THREE.CylinderGeometry(5.2, 5, 0.8, 6), 0.3, 17), PAL.sand, { pos: [0, 0.2, 0] }));
  g.add(part(jitter(new THREE.CylinderGeometry(4.6, 4.8, 0.3, 6), 0.2, 18), PAL.grass, { pos: [0, 0.7, 0] }));
  const oak = buildOak(19); oak.position.set(-0.5, 0.8, 0); g.add(oak);
  const fall = part(new THREE.BoxGeometry(0.8, 6, 0.3), PAL.water, { pos: [3.6, -2.4, 2.6], opts: { transparent: true, opacity: 0.85 } });
  g.add(fall);
  g.add(part(jitter(new THREE.DodecahedronGeometry(0.7, 0), 0.3, 20), PAL.water, { pos: [3.5, -5.4, 2.7] }));
  outer.userData = { fall, inner: g };
  return outer;
}
const animateIsland = (o, t) => { o.userData.inner.position.y = Math.sin(t * 0.6) * 0.4; o.userData.fall.scale.y = 1 + Math.sin(t * 8) * 0.03; };

export const VALLEY = [
  { id: 'airstrip', name: 'Take-off airstrip', category: 'Start', build: buildAirstrip, animate: animateAirstrip, states: ['idle'], size: 30 },
  { id: 'pine', name: 'Pine tree', category: 'Nature', build: () => buildPine(), animate: still, states: ['idle'], size: 5, kenney: true },
  { id: 'oak', name: 'Leafy tree', category: 'Nature', build: () => buildOak(), animate: still, states: ['idle'], size: 5, kenney: true },
  { id: 'rock', name: 'Rocks', category: 'Nature', build: () => buildRock(), animate: still, states: ['idle'], size: 4, kenney: true },
  { id: 'mountain', name: 'Snowy peak', category: 'Nature', build: () => buildMountain(), animate: still, states: ['idle'], size: 20, kenney: true },
  { id: 'hill', name: 'Forest hill', category: 'Nature', build: () => buildHill(), animate: still, states: ['idle'], size: 14, kenney: true },
  { id: 'cloud', name: 'Cloud', category: 'Sky', build: () => buildCloud(), animate: animateCloud, states: ['idle'], size: 6 },
  { id: 'island', name: 'Floating island', category: 'Sky', build: buildIsland, animate: animateIsland, states: ['idle'], size: 14 },
  { id: 'cabin', name: 'Cabin', category: 'Buildings', build: buildCabin, animate: still, states: ['idle'], size: 5 },
  { id: 'bridge', name: 'Bridge', category: 'Obstacles', build: buildBridge, animate: still, states: ['idle'], size: 20 },
  { id: 'ridge', name: 'Ridge (clear it high)', category: 'Obstacles', build: buildRidge, animate: still, states: ['idle'], size: 26 },
  { id: 'arch', name: 'Rock arch', category: 'Obstacles', build: buildArch, animate: still, states: ['idle'], size: 20 },
];
