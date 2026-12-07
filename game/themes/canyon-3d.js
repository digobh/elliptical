// Canyon Jet 3D – chase-camera version of the Canyon Jet theme (Three.js, MIT).
// Same interface as the 2D theme; all game logic stays in rules.js:
//   frame(dt, view), event(e), biomeName(b)
// view = { speed, paused, segIndex, zone {biome,width,kind}, next {biome,width,kind,inS}|null,
//          gap, maxGap, chasing, invulnerable, enemies, shooting }

import * as THREE from '../vendor/three.module.min.js?v=51';

const BIOMES = [
  { name: 'MEADOWS', sky: 0x8fc8ff, fog: 0xa9d6ff, ground: [0x3c9a3f, 0x2f7d32], wall: [0x5e8f3e, 0x7a6a4a], water: 0x2b62c9, prop: 'tree' },
  { name: 'DESERT', sky: 0xffd9a0, fog: 0xf3c98d, ground: [0xd99a48, 0xc98b3c], wall: [0xc0662e, 0x9c4f22], water: 0x1f9aa5, prop: 'cactus' },
  { name: 'SNOW PEAKS', sky: 0xcfe3f7, fog: 0xe6f0fa, ground: [0xf4f8ff, 0xdfe7f2], wall: [0xb8c6d8, 0x8899b0], water: 0x5f9fd8, prop: 'pine' },
  { name: 'VOLCANO', sky: 0x3a1f24, fog: 0x4a2228, ground: [0x4a3438, 0x3a2a2e], wall: [0x2a1c1f, 0x5a2a20], water: 0xff5a14, prop: 'vent' },
  { name: 'LAGOON', sky: 0x9fe7ff, fog: 0xbff0ff, ground: [0xf2e2aa, 0xe9d79a], wall: [0x7fb36a, 0xd8c27a], water: 0x19c5be, prop: 'palm' },
];
const ENEMY_COLORS = [0x9cff6a, 0x3a3f4a, 0xbfe6ff, 0xff7a1a];

const CHUNK = 40;          // world units per terrain chunk (along -z)
const AHEAD = 360;         // how far ahead terrain is built
const COLS = 48, SPAN = 240; // terrain width (x) and columns
const ROWS = 10;
const JET_Y = 7;            // (drone/enemy reference height)
const ALT_LOW = 0.9, ALT_HIGH = 26;   // jet height at altitude 0 (on the water) and 1 (cruising)
const DECK_Y = 5.2;                   // carrier flight deck
const altY = (a) => ALT_LOW + (ALT_HIGH - ALT_LOW) * Math.max(0, Math.min(1, a));

const path = (z) => Math.sin(z * 0.006) * 38 + Math.sin(z * 0.017 + 1.3) * 14;
const hash = (n) => { const x = Math.sin(n * 127.1 + 3.7) * 43758.5453; return x - Math.floor(x); };
const halfWidthFor = (narrow) => 26 - 15 * Math.max(0, Math.min(1, narrow));   // river half-width 26 → 11
const wallFor = (narrow) => 10 + 34 * Math.max(0, Math.min(1, narrow));          // wall height 10 → 44
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export function createCanyon3D(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(BIOMES[0].fog, 80, AHEAD - 20);
  scene.background = new THREE.Color(BIOMES[0].sky);
  const camera = new THREE.PerspectiveCamera(62, 9 / 16, 0.5, 900);

  scene.add(new THREE.HemisphereLight(0xffffff, 0x445544, 1.1));
  const sun = new THREE.DirectionalLight(0xffffff, 1.4);
  sun.position.set(-40, 80, 30);
  scene.add(sun);

  // ---------- zones (segments) along the track ----------
  let cur = { biome: 0, width: 0, kind: 'warmup' };
  let prev = null, curStartZ = 0, nextZone = null, nextStartZ = null, lastSeg = null;
  const zoneAt = (z) => (nextZone && nextStartZ != null && z <= nextStartZ ? nextZone : prev && z > curStartZ ? prev : cur);
  /** River half-width, wall height and biome at world z, blended over 40 units around boundaries. */
  function shapeAt(z) {
    const blendAt = (a, b, t) => ({ half: lerp(halfWidthFor(a.width), halfWidthFor(b.width), t), wall: lerp(wallFor(a.width), wallFor(b.width), t), biome: t < 0.5 ? a.biome : b.biome });
    if (nextZone && nextStartZ != null && Math.abs(z - nextStartZ) < 40) return blendAt(cur, nextZone, smooth(nextStartZ + 40, nextStartZ - 40, z));
    if (prev && Math.abs(z - curStartZ) < 40) return blendAt(prev, cur, smooth(curStartZ + 40, curStartZ - 40, z));
    const zz = zoneAt(z);
    return { half: halfWidthFor(zz.width), wall: wallFor(zz.width), biome: zz.biome };
  }

  // ---------- terrain chunks ----------
  const chunks = new Map(); // index → mesh group
  const terrainMat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide });
  const waterMats = BIOMES.map((b) => new THREE.MeshLambertMaterial({ color: b.water, emissive: b.name === 'VOLCANO' ? 0x8a2200 : 0x000000, transparent: true, opacity: 0.92, side: THREE.DoubleSide }));
  const col = new THREE.Color();

  function buildChunk(i) {
    const z0 = -i * CHUNK;
    const g = new THREE.Group();
    const geo = new THREE.PlaneGeometry(SPAN, CHUNK, COLS, ROWS);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    for (let k = 0; k < pos.count; k++) {
      const lx = pos.getX(k), lz = pos.getZ(k);
      const wz = z0 - (lz + CHUNK / 2);
      const s = shapeAt(wz);
      const cx = path(wz);
      const x = cx + lx;
      const d = Math.abs(lx);
      let y = -1.5;
      if (d > s.half) {
        const rise = smooth(s.half, s.half + 22, d);
        y = rise * s.wall + (hash(Math.round(x) * 0.37 + Math.round(wz) * 1.7) - 0.5) * 3 * rise + 0.5;
        if (d > s.half + 40) y = s.wall * (0.75 + 0.25 * Math.sin(x * 0.05 + wz * 0.03)) + 2;
      }
      pos.setXYZ(k, x, y, wz);
      const b = BIOMES[s.biome];
      if (d <= s.half + 2) col.setHex(b.ground[0]);
      else if (y < s.wall * 0.35) col.setHex(b.ground[(Math.round(wz / 8) & 1)]);
      else col.setHex(b.wall[y > s.wall * 0.8 ? 1 : 0]);
      if (b.name === 'SNOW PEAKS' && y > s.wall * 0.6) col.setHex(0xffffff);
      colors[k * 3] = col.r; colors[k * 3 + 1] = col.g; colors[k * 3 + 2] = col.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    g.add(new THREE.Mesh(geo, terrainMat));

    // water ribbon following the river
    const s0 = shapeAt(z0 - CHUNK / 2);
    const wgeo = new THREE.PlaneGeometry(1, CHUNK, 1, ROWS);
    wgeo.rotateX(-Math.PI / 2);
    const wp = wgeo.attributes.position;
    for (let k = 0; k < wp.count; k++) {
      const wz = z0 - (wp.getZ(k) + CHUNK / 2);
      const s = shapeAt(wz);
      wp.setXYZ(k, path(wz) + Math.sign(wp.getX(k)) * (s.half + 1), 0, wz);
    }
    wgeo.computeVertexNormals();
    g.add(new THREE.Mesh(wgeo, waterMats[s0.biome]));

    // props on the canyon floor / slopes
    for (let p = 0; p < 6; p++) {
      const wz = z0 - hash(i * 31 + p) * CHUNK;
      const s = shapeAt(wz);
      const side = hash(i * 7 + p) > 0.5 ? 1 : -1;
      const x = path(wz) + side * (s.half + 4 + hash(i * 13 + p) * 10);
      const prop = makeProp(BIOMES[s.biome].prop);
      prop.position.set(x, 0.5 + smooth(s.half, s.half + 22, Math.abs(x - path(wz))) * s.wall * 0.6, wz);
      g.add(prop);
    }
    // tall rock spires along the banks – something to measure your height against
    for (let p = 0; p < 2; p++) {
      const wz = z0 - hash(i * 17 + p * 5) * CHUNK;
      const sh = shapeAt(wz);
      const side = hash(i * 3 + p) > 0.5 ? 1 : -1;
      const h = 22 + hash(i * 29 + p) * 30;
      const spire = new THREE.Mesh(spireGeo, spireMats[sh.biome]);
      spire.scale.set(1 + hash(i + p) * 0.8, h / 10, 1 + hash(i * 2 + p) * 0.8);
      spire.position.set(path(wz) + side * (sh.half + 3 + hash(i * 11 + p) * 6), h / 2 - 1, wz);
      g.add(spire);
    }
    // the occasional natural rock arch high over the river
    if (hash(i * 41) > 0.82 && i > 3) {
      const wz = z0 - CHUNK / 2, sh = shapeAt(wz), cx = path(wz);
      for (const side of [-1, 1]) {
        const leg = new THREE.Mesh(propGeo.box, spireMats[sh.biome]);
        leg.scale.set(3, 6.5, 3); leg.position.set(cx + side * (sh.half + 4), 19, wz); g.add(leg);
      }
      const top = new THREE.Mesh(new THREE.BoxGeometry(sh.half * 2 + 14, 5, 5), spireMats[sh.biome]);
      top.position.set(cx, 38, wz); g.add(top);
    }
    scene.add(g);
    chunks.set(i, g);
  }
  const spireGeo = new THREE.CylinderGeometry(1.6, 3.2, 10, 6);
  const spireMats = BIOMES.map((b) => new THREE.MeshLambertMaterial({ color: b.wall[1], flatShading: true }));

  const propGeo = {
    cone: new THREE.ConeGeometry(2, 6, 6), trunk: new THREE.CylinderGeometry(0.4, 0.5, 2, 5),
    box: new THREE.BoxGeometry(1.4, 6, 1.4), rock: new THREE.DodecahedronGeometry(1.8, 0),
  };
  const propMat = {
    tree: new THREE.MeshLambertMaterial({ color: 0x1f5a2a, flatShading: true }), trunk: new THREE.MeshLambertMaterial({ color: 0x5b3a1e }),
    cactus: new THREE.MeshLambertMaterial({ color: 0x2f8a3a, flatShading: true }), snow: new THREE.MeshLambertMaterial({ color: 0x2a5a3a, flatShading: true }),
    vent: new THREE.MeshLambertMaterial({ color: 0x241618, emissive: 0x551100, flatShading: true }), palm: new THREE.MeshLambertMaterial({ color: 0x2d9a4a, flatShading: true }),
  };
  function makeProp(kind) {
    const g = new THREE.Group();
    if (kind === 'tree' || kind === 'pine' || kind === 'palm') {
      const t = new THREE.Mesh(propGeo.trunk, propMat.trunk); t.position.y = 1; g.add(t);
      const c = new THREE.Mesh(propGeo.cone, kind === 'pine' ? propMat.snow : kind === 'palm' ? propMat.palm : propMat.tree);
      c.position.y = 4.5; if (kind === 'palm') { c.scale.set(1.4, 0.4, 1.4); c.position.y = 5; } g.add(c);
    } else if (kind === 'cactus') {
      const c = new THREE.Mesh(propGeo.box, propMat.cactus); c.position.y = 3; g.add(c);
      const arm = new THREE.Mesh(propGeo.box, propMat.cactus); arm.scale.set(0.8, 0.4, 0.8); arm.position.set(1.2, 3.8, 0); g.add(arm);
    } else {
      const r = new THREE.Mesh(propGeo.rock, propMat.vent); r.scale.set(1.6, 1, 1.6); g.add(r);
    }
    return g;
  }

  // ---------- bridges at segment changes (fly under them) ----------
  const bridges = [];
  const bridgeMat = new THREE.MeshLambertMaterial({ color: 0x8a5a2b, flatShading: true });
  function addBridge(z) {
    const s = shapeAt(z);
    const g = new THREE.Group();
    const deck = new THREE.Mesh(new THREE.BoxGeometry(s.half * 2 + 30, 1.6, 4), bridgeMat);
    deck.position.y = 16; g.add(deck);
    for (const side of [-1, 1]) {
      const pillar = new THREE.Mesh(new THREE.BoxGeometry(2, 18, 2), bridgeMat);
      pillar.position.set(side * (s.half + 3), 8, 0); g.add(pillar);
    }
    g.position.set(path(z), 0, z);
    scene.add(g);
    bridges.push({ z, g });
  }

  // ---------- jet, drone, enemies ----------
  const jet = new THREE.Group();
  const white = new THREE.MeshLambertMaterial({ color: 0xf4f4f4, flatShading: true });
  const gold = new THREE.MeshLambertMaterial({ color: 0xf2c14e, flatShading: true });
  const body = new THREE.Mesh(new THREE.ConeGeometry(0.9, 5, 6), white); body.rotation.x = -Math.PI / 2; jet.add(body);
  const wing = new THREE.Mesh(new THREE.BoxGeometry(6, 0.2, 1.6), white); wing.position.z = 0.6; jet.add(wing);
  const tail = new THREE.Mesh(new THREE.BoxGeometry(0.2, 1.4, 1), gold); tail.position.set(0, 0.7, 2); jet.add(tail);
  const flame = new THREE.Mesh(new THREE.ConeGeometry(0.5, 2, 6), new THREE.MeshBasicMaterial({ color: 0xff9d2e }));
  flame.rotation.x = Math.PI / 2; flame.position.z = 3.3; jet.add(flame);
  scene.add(jet);

  const drone = new THREE.Group();
  const red = new THREE.MeshLambertMaterial({ color: 0xe03b3b, flatShading: true, emissive: 0x220000 });
  const dBody = new THREE.Mesh(new THREE.OctahedronGeometry(1.8, 0), red); dBody.scale.set(1.6, 0.7, 1.2); drone.add(dBody);
  for (const side of [-1, 1]) { const r = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.2, 0.2, 10), red); r.position.set(side * 2.4, 0.6, 0); drone.add(r); }
  const eye = new THREE.Mesh(new THREE.SphereGeometry(0.4, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffe066 })); eye.position.set(0, 0, -1.6); drone.add(eye);
  scene.add(drone);

  const enemyGeos = [new THREE.OctahedronGeometry(1.4, 0), new THREE.BoxGeometry(3, 1.4, 2), new THREE.ConeGeometry(1.4, 4, 5), new THREE.TetrahedronGeometry(1.8, 0)];
  const enemyMats = ENEMY_COLORS.map((c) => new THREE.MeshLambertMaterial({ color: c, flatShading: true, emissive: new THREE.Color(c).multiplyScalar(0.5) }));
  const enemyMeshes = new Map();
  const enemyPos = new Map();

  // ---------- the aircraft carrier you take off from ----------
  const carrier = new THREE.Group();
  const grey = new THREE.MeshLambertMaterial({ color: 0x6c7480, flatShading: true });
  const deckMat = new THREE.MeshLambertMaterial({ color: 0x3b4048 });
  const lineMat = new THREE.MeshBasicMaterial({ color: 0xf2f2f2 });
  const hull = new THREE.Mesh(new THREE.BoxGeometry(14, 5, 64), grey); hull.position.y = 2; carrier.add(hull);
  const deck = new THREE.Mesh(new THREE.BoxGeometry(16, 0.6, 66), deckMat); deck.position.y = DECK_Y - 0.3; carrier.add(deck);
  for (let k = -28; k <= 28; k += 6) { const l = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.05, 3), lineMat); l.position.set(0, DECK_Y + 0.02, k); carrier.add(l); }
  const island = new THREE.Mesh(new THREE.BoxGeometry(3, 7, 9), grey); island.position.set(6, DECK_Y + 3.5, 6); carrier.add(island);
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 5, 5), grey); mast.position.set(6, DECK_Y + 9.5, 6); carrier.add(mast);
  const bowWave = new THREE.Mesh(new THREE.ConeGeometry(7, 6, 4), new THREE.MeshLambertMaterial({ color: 0xe8f4ff })); bowWave.rotation.x = -Math.PI / 2; bowWave.scale.set(1, 1, 0.15); bowWave.position.set(0, 0.2, -34); carrier.add(bowWave);
  carrier.position.set(path(-10), 0, -10);
  scene.add(carrier);

  // ---------- the jet's shadow (shrinks and fades as you climb) ----------
  const shadow = new THREE.Mesh(new THREE.CircleGeometry(3.2, 16), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.45, depthWrite: false }));
  shadow.rotation.x = -Math.PI / 2;
  scene.add(shadow);

  // ---------- clouds at two layers and flocks of birds ----------
  const cloudMat = new THREE.MeshLambertMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, flatShading: true });
  const cloudGeo = new THREE.IcosahedronGeometry(4, 0);
  const clouds = Array.from({ length: 14 }, (_, k) => {
    const g = new THREE.Group();
    for (let j = 0; j < 4; j++) { const m = new THREE.Mesh(cloudGeo, cloudMat); m.position.set(j * 4 - 6, Math.random() * 2, Math.random() * 4); m.scale.set(1.4, 0.6, 1); g.add(m); }
    g.userData = { low: k % 3 === 0 };
    scene.add(g);
    return g;
  });
  const placeCloud = (g, z) => {
    const y = g.userData.low ? 14 + Math.random() * 10 : 34 + Math.random() * 12;
    g.position.set(path(z) + (Math.random() - 0.5) * 120, y, z);
  };
  clouds.forEach((g) => placeCloud(g, -Math.random() * AHEAD));
  const birdMat = new THREE.MeshBasicMaterial({ color: 0x222222 });
  const birdGeo = new THREE.BoxGeometry(1.4, 0.15, 0.4);
  const flocks = Array.from({ length: 3 }, () => {
    const g = new THREE.Group();
    for (let j = 0; j < 7; j++) {
      const b = new THREE.Group();
      const l = new THREE.Mesh(birdGeo, birdMat); l.position.x = -0.6; l.rotation.z = 0.4; b.add(l);
      const r = new THREE.Mesh(birdGeo, birdMat); r.position.x = 0.6; r.rotation.z = -0.4; b.add(r);
      b.position.set((j % 4) * 2.2 - 3, Math.random(), Math.floor(j / 4) * 2 + Math.abs(j - 3) * 1.2);
      g.add(b);
    }
    scene.add(g);
    return g;
  });
  const placeFlock = (g, z) => g.position.set(path(z) + (Math.random() - 0.5) * 60, 10 + Math.random() * 14, z);
  flocks.forEach((g) => placeFlock(g, -100 - Math.random() * AHEAD));

  // ---------- rock ridges across the canyon (clear them by flying high enough) ----------
  const ridgeMat = new THREE.MeshLambertMaterial({ color: 0x6b5a4a, flatShading: true });
  const ridgeTopMat = new THREE.MeshBasicMaterial({ color: 0xffd23f });
  const ridgeMeshes = new Map();
  function ridgeMesh(r) {
    const g = new THREE.Group();
    const h = altY(r.need) - 1.5;
    const wall = new THREE.Mesh(new THREE.BoxGeometry(140, h, 5, 14, 3, 1), ridgeMat);
    const p = wall.geometry.attributes.position;
    for (let k = 0; k < p.count; k++) if (p.getY(k) > 0) p.setY(k, p.getY(k) + (hash(k * 3.1) - 0.5) * 3);
    wall.geometry.computeVertexNormals();
    wall.position.y = h / 2;
    g.add(wall);
    const top = new THREE.Mesh(new THREE.BoxGeometry(140, 0.3, 0.3), ridgeTopMat); top.position.y = h + 1.2; g.add(top);
    scene.add(g);
    return g;
  }

  // ---------- effects ----------
  const sparks = [];
  const sparkGeo = new THREE.BoxGeometry(0.5, 0.5, 0.5);
  function burst(p, color, n = 18, speed = 18) {
    const m = new THREE.MeshBasicMaterial({ color });
    for (let i = 0; i < n; i++) {
      const s = new THREE.Mesh(sparkGeo, m);
      s.position.copy(p);
      const v = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.2, Math.random() - 0.5).normalize().multiplyScalar(speed * (0.4 + Math.random()));
      scene.add(s); sparks.push({ s, v, life: 0.6 + Math.random() * 0.5 });
    }
  }
  const tracerMat = new THREE.LineBasicMaterial({ color: 0xffe066 });
  const tracers = [];
  function tracer(a, b) {
    const geo = new THREE.BufferGeometry().setFromPoints([a, b]);
    const l = new THREE.Line(geo, tracerMat); scene.add(l); tracers.push({ l, life: 0.12 });
  }
  // speed streaks around the camera
  const streakGeo = new THREE.BufferGeometry();
  const streakN = 60;
  const streakPos = new Float32Array(streakN * 6);
  streakGeo.setAttribute('position', new THREE.BufferAttribute(streakPos, 3));
  const streaks = new THREE.LineSegments(streakGeo, new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.5 }));
  scene.add(streaks);
  const streakSeeds = Array.from({ length: streakN }, () => ({ x: (Math.random() - 0.5) * 40, y: Math.random() * 18 + 1, z: Math.random() * 120 }));

  // DOM overlay for flashes (hit = red, shield = green)
  const overlay = document.createElement('div');
  Object.assign(overlay.style, { position: 'absolute', inset: '0', pointerEvents: 'none', opacity: '0', transition: 'opacity .25s' });
  canvas.parentElement.appendChild(overlay);
  const dim = document.createElement('div');
  Object.assign(dim.style, { position: 'absolute', inset: '0', pointerEvents: 'none', background: 'rgba(0,0,0,0.35)', display: 'none' });
  canvas.parentElement.appendChild(dim);
  const flashDom = (rgba) => { overlay.style.background = rgba; overlay.style.transition = 'none'; overlay.style.opacity = '1'; requestAnimationFrame(() => { overlay.style.transition = 'opacity .5s'; overlay.style.opacity = '0'; }); };

  // ---------- state ----------
  let jetZ = 12, speedU = 0, shake = 0, bank = 0, fov = 62, droneZ = 60;
  let jetY = DECK_Y + 0.8, camY = DECK_Y + 9;
  const skyCol = new THREE.Color(BIOMES[0].sky), fogCol = new THREE.Color(BIOMES[0].fog);

  function resize() {
    const w = canvas.clientWidth || 360, h = canvas.clientHeight || 640;
    if (canvas.width !== Math.round(w * renderer.getPixelRatio()) || canvas.height !== Math.round(h * renderer.getPixelRatio())) {
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    }
  }

  function event(e) {
    if (e.type === 'hit') { shake = 0.6; flashDom('rgba(255,60,60,0.45)'); burst(jet.position, 0xff9d2e, 26, 22); }
    if (e.type === 'enemy-hit') { shake = Math.max(shake, 0.3); burst(jet.position, 0xffd23f, 10, 14); }
    if (e.type === 'enemy-down') {
      const p = enemyPos.get(e.enemy.id);
      if (p) { burst(p, ENEMY_COLORS[e.enemy.biome] ?? 0xffd23f, 22, 24); tracer(jet.position.clone().add(new THREE.Vector3(-1.2, 0, -2)), p); tracer(jet.position.clone().add(new THREE.Vector3(1.2, 0, -2)), p); }
    }
    if (e.type === 'shield-up') flashDom('rgba(120,255,170,0.3)');
    if (e.type === 'splash') { shake = 0.8; flashDom('rgba(140,200,255,0.55)'); burst(jet.position, 0xe8f4ff, 40, 26); burst(jet.position, 0x5f9fd8, 20, 16); }
    if (e.type === 'takeoff' && e.from === 'water') burst(jet.position, 0xe8f4ff, 26, 18);
    if (e.type === 'ridge-hit') { shake = 0.6; flashDom('rgba(255,140,60,0.45)'); burst(jet.position, 0x8a6a4a, 30, 20); }
    if (e.type === 'ridge-clear') burst(jet.position.clone().add(new THREE.Vector3(0, -4, 0)), 0xffd23f, 12, 10);
    if (e.type === 'challenge-win') { flashDom('rgba(255,230,90,0.35)'); burst(jet.position.clone().add(new THREE.Vector3(0, 6, -30)), 0xffd23f, 40, 30); }
  }

  function frame(dt, v) {
    resize();
    // Forward speed follows your pedalling.
    const targetU = v.paused || v.flight === 'deck' ? 0 : v.flight === 'water' ? 3 : 18 + 34 * Math.max(0, v.speed);
    speedU += (targetU - speedU) * Math.min(1, dt * 2);
    jetZ -= speedU * dt;

    // Segment changes and the look-ahead boundary.
    if (v.zone) {
      if (v.segIndex !== lastSeg) {
        if (lastSeg == null) { cur = v.zone; curStartZ = jetZ; }
        else { prev = cur; cur = v.zone; curStartZ = jetZ; }
        nextZone = null; nextStartZ = null;
        lastSeg = v.segIndex;
      } else cur = v.zone;
    }
    if (v.next && v.next.inS != null && speedU > 1 && nextStartZ == null) {
      const z = jetZ - v.next.inS * speedU;
      if (jetZ - z < AHEAD + 80) { nextZone = v.next; nextStartZ = z; addBridge(z); }
    }

    // Build terrain ahead, drop it behind.
    const first = Math.floor(-jetZ / CHUNK) - 2, last = Math.floor((-jetZ + AHEAD) / CHUNK);
    for (let i = first; i <= last; i++) if (!chunks.has(i)) buildChunk(i);
    for (const [i, g] of chunks) if (i < first - 1) { scene.remove(g); g.traverse((o) => o.geometry?.dispose()); chunks.delete(i); }
    for (let i = bridges.length - 1; i >= 0; i--) if (bridges[i].z > jetZ + 80) { scene.remove(bridges[i].g); bridges.splice(i, 1); }

    // Sky and fog follow the terrain you're in.
    const b = BIOMES[shapeAt(jetZ - 30).biome];
    skyCol.lerp(new THREE.Color(b.sky), Math.min(1, dt * 1.5)); fogCol.lerp(new THREE.Color(b.fog), Math.min(1, dt * 1.5));
    scene.background.copy(skyCol); scene.fog.color.copy(fogCol);

    // Jet follows the river, banking into the curves.
    const x = path(jetZ), xAhead = path(jetZ - 12);
    const targetBank = Math.max(-0.7, Math.min(0.7, (x - xAhead) * 0.06));
    bank += (targetBank - bank) * Math.min(1, dt * 3);
    const blink = v.invulnerable > 0 && Math.floor(performance.now() / 120) % 2;
    jet.visible = !blink;
    // Altitude: your pace is your height. On the carrier deck before take-off,
    // floating on the river after a splash.
    const onDeck = jetZ > carrier.position.z - 33 && jetZ < carrier.position.z + 33 && Math.abs(x - carrier.position.x) < 9;
    let wantY = v.flight === 'water' ? 0.35 : altY(v.alt ?? 0);
    if (v.flight === 'deck' || (onDeck && wantY < DECK_Y + 0.8)) wantY = DECK_Y + 0.8;
    jetY += (wantY - jetY) * Math.min(1, dt * (v.flight === 'water' ? 6 : 2.5));
    const bob = v.flight === 'water' ? Math.sin(performance.now() / 350) * 0.25 : v.flight === 'deck' ? 0 : Math.sin(performance.now() / 400) * 0.3;
    jet.position.set(x, jetY + bob, jetZ);
    const climb = Math.max(-0.35, Math.min(0.35, (wantY - jetY) * 0.08));
    jet.rotation.set(v.flight === 'water' ? 0.12 : climb, Math.atan2(x - xAhead, 12), v.flight === 'water' ? 0.35 + Math.sin(performance.now() / 600) * 0.08 : bank);
    flame.visible = v.flight !== 'water';
    // shadow on the water/ground under the jet
    const aboveGround = Math.max(0, jetY - 0.2);
    shadow.position.set(x + aboveGround * 0.25, 0.12, jetZ + aboveGround * 0.15);
    shadow.scale.setScalar(Math.max(0.35, 1 - aboveGround / 45));
    shadow.material.opacity = v.flight === 'water' ? 0 : Math.max(0.08, 0.5 - aboveGround / 60);
    if (carrier.position.z > jetZ + 200) carrier.visible = false;

    // clouds and birds recycle ahead of you
    for (const c of clouds) { if (c.position.z > jetZ + 40) placeCloud(c, jetZ - AHEAD + Math.random() * 60); }
    for (const f of flocks) {
      f.position.x += Math.sin(performance.now() / 2000 + f.id) * dt * 4;
      f.children.forEach((b, k) => { b.rotation.z = Math.sin(performance.now() / 120 + k) * 0.3; });
      if (f.position.z > jetZ + 40) placeFlock(f, jetZ - AHEAD + Math.random() * 80);
    }

    // ridges: walls across the canyon timed to reach you when the rules check your height
    const seenR = new Set();
    for (const r of v.ridges ?? []) {
      seenR.add(r.id);
      let g = ridgeMeshes.get(r.id);
      if (!g) { g = ridgeMesh(r); g.userData.z = jetZ - Math.max(0, r.d) * 8 * Math.max(speedU, 10); ridgeMeshes.set(r.id, g); }
      if (!r.resolved) {
        const want = jetZ - Math.max(0, r.d) * 8 * Math.max(speedU, 10);
        g.userData.z += (want - g.userData.z) * Math.min(1, dt * 1.2);
      }
      g.position.set(path(g.userData.z), 0, g.userData.z);
      g.rotation.y = Math.atan2(path(g.userData.z) - path(g.userData.z - 5), 5);
    }
    for (const [id, g] of ridgeMeshes) if (!seenR.has(id) && g.userData.z > jetZ + 30) { scene.remove(g); ridgeMeshes.delete(id); }
    flame.scale.set(1, 0.6 + v.speed * 0.8 + Math.random() * 0.3, 1);

    // Drone behind you: closer gap = closer to the jet (and into view).
    const wantZ = v.chasing ? jetZ + 7 + (v.gap / v.maxGap) * 55 : jetZ + 120;
    droneZ += (wantZ - droneZ) * Math.min(1, dt * 2.5);
    drone.position.set(path(droneZ) + Math.sin(performance.now() / 500) * 2, Math.max(4, jetY) + 1.5 + Math.sin(performance.now() / 300) * 0.5, droneZ);
    drone.rotation.y += dt * 2;
    eye.material.color.setHex(v.gap < v.maxGap * 0.3 && Math.floor(performance.now() / 200) % 2 ? 0xffffff : 0xffe066);

    // Enemies flying at you.
    const seen = new Set();
    enemyPos.clear();
    for (const e of v.enemies ?? []) {
      if (e.resolved === 'down') continue;
      seen.add(e.id);
      let m = enemyMeshes.get(e.id);
      if (!m) { m = new THREE.Mesh(enemyGeos[Math.min(3, e.biome)], enemyMats[Math.min(3, e.biome)]); m.scale.setScalar(2); scene.add(m); enemyMeshes.set(e.id, m); }
      const ez = jetZ - Math.max(-0.3, e.d) * 120;
      const half = shapeAt(ez).half;
      let ex = path(ez) + e.lane * half * 0.6;
      if (e.resolved === 'miss') ex += Math.sign(e.lane || 1) * (0.35 - e.d) * 60;
      m.position.set(ex, Math.max(3, jetY) + 1 + Math.sin(performance.now() / 250 + e.id) * 1.2, ez);
      m.rotation.y += dt * 4; m.rotation.x += dt * 2;
      enemyPos.set(e.id, m.position.clone());
    }
    for (const [id, m] of enemyMeshes) if (!seen.has(id)) { scene.remove(m); enemyMeshes.delete(id); }
    if (v.shooting && !v.paused && Math.floor(performance.now() / 90) % 2) {
      tracer(jet.position.clone().add(new THREE.Vector3(-1.2, 0, -2)), jet.position.clone().add(new THREE.Vector3(-1.2, 0, -26)));
      tracer(jet.position.clone().add(new THREE.Vector3(1.2, 0, -2)), jet.position.clone().add(new THREE.Vector3(1.2, 0, -26)));
    }

    // Effects
    for (let i = sparks.length - 1; i >= 0; i--) {
      const p = sparks[i]; p.life -= dt;
      if (p.life <= 0) { scene.remove(p.s); sparks.splice(i, 1); continue; }
      p.s.position.addScaledVector(p.v, dt); p.v.y -= 20 * dt; p.s.scale.setScalar(Math.max(0.2, p.life));
    }
    for (let i = tracers.length - 1; i >= 0; i--) {
      tracers[i].life -= dt;
      if (tracers[i].life <= 0) { scene.remove(tracers[i].l); tracers[i].l.geometry.dispose(); tracers.splice(i, 1); }
    }
    const fast = Math.max(0, v.speed - 0.85);
    for (let i = 0; i < streakN; i++) {
      const s = streakSeeds[i];
      s.z -= speedU * dt * 1.5; if (s.z < 0) s.z += 120;
      const zz = jetZ - s.z + 20, len = 2 + fast * 14;
      streakPos.set([path(zz) + s.x, s.y, zz, path(zz) + s.x, s.y, zz + len], i * 6);
    }
    streakGeo.attributes.position.needsUpdate = true;
    streaks.material.opacity = Math.min(0.6, fast * 1.2);

    // Chase camera: behind and above, leaning with the jet; wider FOV when fast.
    const camZ = jetZ + 22, camX = path(camZ) * 0.6 + x * 0.4;
    camY += (jetY + 8 - camY) * Math.min(1, dt * 2);
    camera.position.set(camX, camY + Math.sin(performance.now() / 900) * 0.3, camZ);
    if (shake > 0) { shake -= dt; camera.position.x += (Math.random() - 0.5) * 2; camera.position.y += (Math.random() - 0.5) * 2; }
    camera.lookAt(path(jetZ - 30), jetY * 0.75 + 1, jetZ - 30);
    camera.rotation.z += bank * 0.25;
    const wantFov = 60 + Math.min(22, fast * 26);
    fov += (wantFov - fov) * Math.min(1, dt * 2);
    if (Math.abs(camera.fov - fov) > 0.05) { camera.fov = fov; camera.updateProjectionMatrix(); }

    renderer.render(scene, camera);
    dim.style.display = v.paused ? 'block' : 'none';
  }

  function destroy() { overlay.remove(); dim.remove(); renderer.dispose(); }
  if (typeof window !== 'undefined') window.__canyon3d = { scene, camera, chunks, renderer };

  return { frame, event, destroy, name: 'Canyon Jet 3D', biomeName: (bi) => BIOMES[bi]?.name ?? '' };
}
