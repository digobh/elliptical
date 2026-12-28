// Flight Lab: the plane and the background only, to tune the core feeling.
// The plane's altitude is locked to a machine value (speed by default):
//   below "take off at" → on the runway; at "full altitude at" → max height.
// Everything is shown on screen so the real machine data can be checked.

import { pickAndConnect } from '../../src/ble/connect.js?v=70';
import { SimulatedMachine } from '../../src/ble/simulator.js?v=70';
import { describeError } from '../../src/errors.js?v=70';
import { THREE, PAL } from '../assets/kit.js?v=70';
import { AIRCRAFT } from '../assets/aircraft.js?v=70';
import { SignalFilter, Aircraft } from './flight-model.js?v=70';
import { flightPlan, PHASES } from './flight-plan.js?v=70';
import { renderWorkoutMap } from './workout-map.js?v=70';
import { Callouts } from './callouts.js?v=70';
import { hazardsFor, bandFor, HazardMonitor, BANDS } from './hazards.js?v=70';
import { jitter } from '../assets/kit.js?v=70';
import * as LIFE from './world-life.js?v=70';
import { applyDuration, durationLimits } from '../../src/workout/duration.js?v=70';
import { totalDuration } from '../../src/workout/circuits.js?v=70';
import { CIRCUITS, pctToLevel } from '../../src/workout/circuits.js?v=70';
import { WorkoutEngine } from '../../src/workout/engine.js?v=70';
import { DIFFICULTIES, ceilingFor, applyDifficulty } from '../../src/workout/difficulty.js?v=70';
import { Voice } from '../../src/ui/voice.js?v=70';
import { VALLEY } from '../assets/valley.js?v=70';
import { Sfx } from './sfx.js?v=70';
import { Dogfight, plateausFor, dogfightSpeeds } from './dogfight.js?v=70';
import { DogfightView } from './dogfight-view.js?v=70';

const $ = (id) => document.getElementById(id);
const log = (m) => { $('log').textContent = `${new Date().toLocaleTimeString()} ${m}\n${$('log').textContent}`.slice(0, 5000); };

// ---------- settings (remembered) ----------
const KMH_U = 9;   // machine km/h → game units/s
const DEFAULTS = { ver: 2, src: 'speedKmh', to: 2, vr: 3, full: 10, maxalt: 120, smooth: 1.4, circuit: 'rolling-hills', diff: 'intermediate', voice: true, loop: 11 };
const load = () => {
  try {
    const c = { ...DEFAULTS, ...JSON.parse(localStorage.getItem('flight-lab') || '{}') };
    if (c.ver !== DEFAULTS.ver) Object.assign(c, { ver: DEFAULTS.ver, to: DEFAULTS.to, vr: DEFAULTS.vr });   // new take-off settings
    return c;
  } catch { return { ...DEFAULTS }; }
};
const cfg = load();
// noisy machine readings → smooth flight (see flight-model.js)
const filter = new SignalFilter({ tau: cfg.smooth });
const speedFilter = new SignalFilter({ tau: cfg.smooth, deadBand: 0.02 });
const plane = new Aircraft();
let smoothV = null, smoothKmh = 0;
const save = () => { try { localStorage.setItem('flight-lab', JSON.stringify(cfg)); } catch { /* ignore */ } };
const RANGES = { speedKmh: { to: [0.2, 10, 0.1, 1.5], full: [2, 40, 0.5, 10] }, cadence: { to: [1, 60, 1, 10], full: [10, 200, 1, 60] }, powerW: { to: [1, 100, 1, 10], full: [20, 400, 5, 150] } };
function bindSettings() {
  $('src').value = cfg.src;
  const r = RANGES[cfg.src];
  for (const k of ['to', 'full']) Object.assign($(k), { min: r[k][0], max: r[k][1], step: r[k][2] });
  $('to').value = cfg.to; $('full').value = cfg.full; $('maxalt').value = cfg.maxalt; $('smooth').value = cfg.smooth; $('vr').value = cfg.vr;
  $('vr-v').textContent = `${cfg.vr} km/h`; plane.vr = cfg.vr * KMH_U;
  $('smooth-v').textContent = `${cfg.smooth.toFixed(1)} s`;
  filter.tau = cfg.smooth; speedFilter.tau = cfg.smooth;
  const unit = { speedKmh: 'km/h', cadence: '', powerW: 'W' }[cfg.src];
  $('to-v').textContent = `${cfg.to} ${unit}`; $('full-v').textContent = `${cfg.full} ${unit}`; $('maxalt-v').textContent = `${cfg.maxalt} m`;
}
$('src').onchange = (e) => { filter.reset(); cfg.src = e.target.value; cfg.to = RANGES[cfg.src].to[3]; cfg.full = RANGES[cfg.src].full[3]; save(); bindSettings(); };
for (const k of ['to', 'full', 'maxalt', 'smooth', 'vr']) $(k).oninput = (e) => { cfg[k] = Number(e.target.value); if (cfg.full <= cfg.to) cfg.full = cfg.to + 1; save(); bindSettings(); };
bindSettings();

// ---------- machine ----------
let machine = null, data = {}, dataAt = 0, level = null;
let rateCount = 0, rateHz = 0, lastPush = 0;
setInterval(() => { rateHz = rateCount; rateCount = 0; }, 1000);
async function use(m, connected) {
  m.addEventListener('data', (e) => {
    const now = performance.now() / 1000;
    const gap = lastPush ? Math.min(1, now - lastPush) : 0.25; lastPush = now;
    data = { ...data, ...e.detail }; dataAt = Date.now(); rateCount++;
    smoothV = filter.push(data[cfg.src], gap, cfg.full);
    smoothKmh = speedFilter.push(data.speedKmh, gap, 14) ?? 0;
  });
  m.fastPoll = true;   // iFit: ask for live data ~4× more often than the classic app
  m.addEventListener('log', (e) => log(e.detail));
  m.addEventListener('disconnect', () => { $('l-status').textContent = 'Disconnected'; log('Disconnected'); });
  if (!connected) await m.connect();
  machine = m;
  $('l-status').textContent = m.kind === 'sim' ? 'Simulator' : `Connected: ${m.profile?.name ?? m.name}`;
  $('sim').hidden = m.kind !== 'sim';
  $('simpad').hidden = m.kind !== 'sim';
  // the iFit console only reports live data once a workout is running
  try { await m.startWorkout?.(); } catch (e) { log(`start: ${describeError(e)}`); }
  level = m.range.min + 1;
  m.setResistance(level);
  $('r-lvl').textContent = level;
}
$('l-ble').onclick = async () => {
  $('l-ble').disabled = true; $('l-ble').textContent = 'Connecting…';
  try { await use(await pickAndConnect({ encoding: 'auto', rawLog: false, onLog: log }), true); }
  catch (e) { log(`Bluetooth: ${describeError(e)}`); $('l-status').textContent = describeError(e); }
  finally { $('l-ble').disabled = false; $('l-ble').textContent = 'Connect machine'; }
};
$('l-sim').onclick = () => use(new SimulatedMachine(), false);
function setSimCadence(c) {
  c = Math.max(0, Math.min(160, Math.round(c)));
  $('sim-cad').value = c; $('sim-v').textContent = c; $('sp-v').textContent = (c / 10).toFixed(1);
  machine?.setCadence?.(c);
}
$('sim-cad').oninput = (e) => setSimCadence(Number(e.target.value));
// on-screen ▲/▼ for the simulator (works in full screen): ±0.5 km/h per tap, hold to repeat
for (const [id, d] of [['sp-up', 5], ['sp-dn', -5]]) {
  const b = $(id); let rep = null;
  const stop = () => { clearTimeout(rep); clearInterval(rep); rep = null; };
  b.addEventListener('pointerdown', (e) => { e.preventDefault(); setSimCadence(Number($('sim-cad').value) + d); rep = setTimeout(() => { rep = setInterval(() => setSimCadence(Number($('sim-cad').value) + d), 110); }, 380); });
  for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) b.addEventListener(ev, stop);
}
addEventListener('keydown', (e) => {
  if (machine?.kind !== 'sim' || e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
  if (e.key === 'ArrowUp') { setSimCadence(Number($('sim-cad').value) + 5); e.preventDefault(); }
  if (e.key === 'ArrowDown') { setSimCadence(Number($('sim-cad').value) - 5); e.preventDefault(); }
});
const setLevel = (d) => {
  if (!machine) return;
  if (workout && !workout.finished) { workout.engine.nudge(d); level = workout.engine.levelFor(workout.engine.index); $('r-lvl').textContent = level; return; }
  level = Math.max(machine.range.min, Math.min(machine.range.max, level + d));
  machine.setResistance(level);
  $('r-lvl').textContent = level;
  $('r-note').textContent = `machine reports ${data.resistance ?? '–'}`;
};
$('r-minus').onclick = () => setLevel(-1);
$('r-plus').onclick = () => setLevel(+1);

/** Altitude (0..1) from the chosen machine value: the core mapping being tested. */
function altitudeFrom(v) {
  if (v == null || v < cfg.to) return 0;
  return Math.min(1, (v - cfg.to) / Math.max(0.1, cfg.full - cfg.to));
}

// ---------- scene ----------
const canvas = $('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
renderer.toneMapping = THREE.ACESFilmicToneMapping;      // lets us brighten the scene with speed
renderer.toneMappingExposure = 0.9;
const scene = new THREE.Scene();
scene.background = new THREE.Color(PAL.sky);
const SKY = new THREE.Color(PAL.sky), CAVE_COL = new THREE.Color(0x2a2236);
let caveDark = 0;
scene.fog = new THREE.Fog(PAL.sky, 150, 520);
const camera = new THREE.PerspectiveCamera(60, 1, 0.5, 1500);
const hemi = new THREE.HemisphereLight(0xffffff, 0x8a7a5a, 1.15); scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff2dd, 1.5); sun.position.set(-40, 80, 30); scene.add(sun);

const matOf = (() => { const c = new Map(); return (col) => { if (!c.has(col)) c.set(col, new THREE.MeshLambertMaterial({ color: col, flatShading: true })); return c.get(col); }; })();
const byId = (list, id) => list.find((a) => a.id === id);
const asset = (id) => { const a = byId(AIRCRAFT, id) ?? byId(VALLEY, id); return { a, obj: a.build() }; };

// endless valley floor (two tiles leap-frog) with a river
const TILE = 600;
const groundMat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
const FIELD = [0x8cc63f, 0x7ab83a, 0xa6cf4a, 0x5c9e3a, 0xd9c46a, 0x9fd05a].map((c) => new THREE.Color(c));
const riverMat = new THREE.MeshLambertMaterial({ color: PAL.water, flatShading: true });
// environments, from real landscapes: green valley farmland → red-rock desert
// (before canyons) → alpine limestone mountains (before caves)
const ENV = {
  desert: { field: [0xd9a066, 0xc98a4f, 0xe2b77a, 0xb8703f, 0xe8c98a, 0xcf9455].map((c) => new THREE.Color(c)), sky: new THREE.Color(0x9ccdeb) },
  forest: { field: [0x3f7a35, 0x4e8a3a, 0x356b30, 0x5f9a45, 0x2f5f2c, 0x6a9e4a].map((c) => new THREE.Color(c)), sky: new THREE.Color(0x6fb6f0) },
  mountain: { field: [0x7f9a5e, 0x6d8a52, 0x95a882, 0x5f7a4a, 0xa3a394, 0x7a8a6a].map((c) => new THREE.Color(c)), sky: new THREE.Color(0x76acd8) },
};
const tiles = [0, 1].map((i) => {
  const g = new THREE.Group();
  // patchwork fields (lots of edges that visibly rush past at speed)
  let geo = new THREE.PlaneGeometry(800, TILE, 40, 30); geo.rotateX(-Math.PI / 2);
  geo = geo.toNonIndexed();
  const p = geo.attributes.position;
  for (let k = 0; k < p.count; k++) { const x = p.getX(k); p.setY(k, Math.abs(x) > 70 ? ((Math.sin(Math.round(x) * 0.37 + Math.round(p.getZ(k)) * 0.21) + 1) * 3 + (Math.abs(x) - 70) * 0.12) : -0.3); }
  const col = new Float32Array(p.count * 3);
  for (let f = 0; f < p.count; f += 3) {
    const cx = Math.floor(p.getX(f) / 40), cz = Math.floor(p.getZ(f) / 30);
    const c = FIELD[Math.abs(cx * 7 + cz * 13 + i * 5) % FIELD.length];
    for (let v = 0; v < 3; v++) { col[(f + v) * 3] = c.r; col[(f + v) * 3 + 1] = c.g; col[(f + v) * 3 + 2] = c.b; }
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.userData.paint = { geo, idx: Array.from({ length: p.count / 3 }, (_, f) => Math.abs(Math.floor(p.getX(f * 3) / 40) * 7 + Math.floor(p.getZ(f * 3) / 30) * 13 + i * 5) % FIELD.length) };
  geo.computeVertexNormals();
  g.add(new THREE.Mesh(geo, groundMat));
  const river = new THREE.Mesh(new THREE.PlaneGeometry(26, TILE), riverMat); river.rotation.x = -Math.PI / 2; river.position.set(40, 0.05, 0); g.add(river);
  g.position.z = -i * TILE;
  scene.add(g);
  return g;
});

// the runway you take off from (airstrip asset), then scenery that recycles ahead
const strip = asset('airstrip').obj; strip.position.set(-20, -0.6, -40); scene.add(strip);
// a long runway: a real take-off needs room to pick up speed
const RUNWAY = 420;
const runway = new THREE.Group();
const rwy = new THREE.Mesh(new THREE.BoxGeometry(9, 0.2, RUNWAY), new THREE.MeshLambertMaterial({ color: PAL.asphalt ?? 0x3a3d44, flatShading: true }));
rwy.position.set(0, 0, -RUNWAY / 2 + 15); runway.add(rwy);
const stripeMat = new THREE.MeshBasicMaterial({ color: 0xf4f4f4 });
for (let zz = 5; zz > -RUNWAY + 20; zz -= 14) { const m = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.05, 6), stripeMat); m.position.set(0, 0.12, zz); runway.add(m); }
for (const x of [-4, 4]) { const m = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.05, RUNWAY), stripeMat); m.position.set(x, 0.12, -RUNWAY / 2 + 15); runway.add(m); }
// distance boards every 60 m so you can feel the speed build up
for (let zz = -60; zz > -RUNWAY + 20; zz -= 60) for (const x of [-6.5, 6.5]) {
  const b = new THREE.Mesh(new THREE.BoxGeometry(0.3, 1.4, 1.6), new THREE.MeshLambertMaterial({ color: 0xffd23f })); b.position.set(x, 0.7, zz); runway.add(b);
}
scene.add(runway);
const props = [];
const kinds = ['pine', 'pine', 'oak', 'rock', 'hill', 'cabin', 'mountain'];
for (let i = 0; i < 150; i++) {
  const id = i % 25 === 0 ? 'mountain' : kinds[i % (kinds.length - 1)];
  const { obj } = asset(id);
  const side = i % 2 ? 1 : -1;
  const far = id === 'mountain' ? 150 + Math.random() * 120 : 8 + Math.random() * Math.random() * 90;   // mostly close
  obj.position.set(side * far, 0, -Math.random() * 900 - 40);
  obj.scale.setScalar(id === 'mountain' ? 3 + Math.random() * 2 : 1 + Math.random() * 0.8);
  obj.rotation.y = Math.random() * Math.PI * 2;
  obj.userData.kind = id;
  props.push(obj); scene.add(obj);
}
// desert props (buttes and cacti) and extra peaks, shown as the land changes
const desertProps = [], mountainProps = [];
for (let i = 0; i < 40; i++) {
  const side = i % 2 ? 1 : -1;
  let o;
  if (i % 4 === 0) {   // a layered butte
    o = new THREE.Group(); const hh = 20 + Math.random() * 30, w = 14 + Math.random() * 20;
    [0xa9472b, 0xc8683a, 0xe0a46a].forEach((c, L) => { const m = new THREE.Mesh(jitter(new THREE.BoxGeometry(w - L * 2, hh / 3, w * 0.8 - L * 2, 2, 1, 2), 1.5, i + L), matOf(c)); m.position.y = hh / 6 + (L * hh) / 3; o.add(m); });
    o.position.set(side * (60 + Math.random() * 160), 0, -Math.random() * 950);
  } else {             // a cactus
    o = new THREE.Group(); const m = new THREE.MeshLambertMaterial({ color: 0x5f8a3a, flatShading: true });
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.6, 5, 6), m); trunk.position.y = 2.5; o.add(trunk);
    for (const s2 of [-1, 1]) { const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 2, 6), m); arm.position.set(s2 * 0.9, 3 + s2 * 0.5, 0); o.add(arm); }
    o.position.set(side * (10 + Math.random() * 80), 0, -Math.random() * 950);
  }
  o.visible = false; desertProps.push(o); scene.add(o);
}
for (let i = 0; i < 18; i++) {
  const { obj } = asset('mountain');
  obj.scale.setScalar(3 + Math.random() * 3);
  obj.position.set((i % 2 ? 1 : -1) * (70 + Math.random() * 150), 0, -Math.random() * 950);
  obj.visible = false; mountainProps.push(obj); scene.add(obj);
}
// forest: thick stands of pines and oaks close to the route (easy stretches)
const forestProps = [];
for (let i = 0; i < 70; i++) {
  const { obj } = asset(i % 3 ? 'pine' : 'oak');
  obj.scale.setScalar(1.3 + Math.random() * 1.4);
  obj.position.set((i % 2 ? 1 : -1) * (10 + Math.random() * 70), 0, -Math.random() * 950);
  obj.visible = false; forestProps.push(obj); scene.add(obj);
}
const env = { desert: 0, mountain: 0, forest: 0, painted: -1 };
const VALLEY_ONLY = new Set(['pine', 'oak', 'cabin', 'hill']);
function updateEnv(dt) {
  // the land follows the level: desert before canyons, mountains around caves and
  // on the climbs, forest on the easy stretches, farmland at the runway
  const seg = workout ? workout.plan.segs[Math.max(0, workout.engine.index)] : null;
  const want = target?.type === 'canyon' ? 'desert' : target?.type === 'cave' ? 'mountain'
    : seg && (seg.phase === 'glide' || seg.phase === 'descend') ? 'forest'
    : seg && (seg.phase === 'climb' || seg.phase === 'cruise') ? 'mountain' : null;
  for (const k of ['desert', 'mountain', 'forest']) env[k] += ((want === k ? 1 : 0) - env[k]) * Math.min(1, dt / 4);
  // repaint the fields (a few times a second, only when it changed)
  const key = Math.round(env.desert * 40) * 10000 + Math.round(env.mountain * 40) * 100 + Math.round(env.forest * 40);
  if (key !== env.painted) {
    env.painted = key;
    const tmp = new THREE.Color();
    for (const g of tiles) {
      const { geo, idx } = g.userData.paint; const col = geo.attributes.color.array;
      for (let f = 0; f < idx.length; f++) {
        tmp.copy(FIELD[idx[f]]).lerp(ENV.forest.field[idx[f]], env.forest).lerp(ENV.desert.field[idx[f]], env.desert).lerp(ENV.mountain.field[idx[f]], env.mountain);
        for (let v = 0; v < 3; v++) { col[(f * 3 + v) * 3] = tmp.r; col[(f * 3 + v) * 3 + 1] = tmp.g; col[(f * 3 + v) * 3 + 2] = tmp.b; }
      }
      geo.attributes.color.needsUpdate = true;
    }
    riverMat.color.set(PAL.water).lerp(new THREE.Color(0x4a8fa0), env.desert * 0.5);
    for (const p of props) if (VALLEY_ONLY.has(p.userData.kind)) p.visible = env.desert < 0.55;
    for (const p of desertProps) p.visible = env.desert > 0.35;
    for (const p of mountainProps) p.visible = env.mountain > 0.35;
    for (const p of forestProps) p.visible = env.forest > 0.35;
  }
  return SKY.clone().lerp(ENV.forest.sky, env.forest).lerp(ENV.desert.sky, env.desert).lerp(ENV.mountain.sky, env.mountain);
}
const clouds = [];
for (let i = 0; i < 22; i++) {
  const obj = LIFE.softCloud(0.8 + Math.random() * 1.2);
  obj.position.set((Math.random() - 0.5) * 360, 50 + Math.random() * 130, -Math.random() * 900);
  clouds.push(obj); scene.add(obj);
}

// wind streaks (more and longer when fast)
const streakN = 70, streakPos = new Float32Array(streakN * 6);
const streakGeo = new THREE.BufferGeometry(); streakGeo.setAttribute('position', new THREE.BufferAttribute(streakPos, 3));
const streaks = new THREE.LineSegments(streakGeo, new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0 }));
scene.add(streaks);
const seeds = Array.from({ length: streakN }, () => ({ x: (Math.random() - 0.5) * 50, y: (Math.random() - 0.3) * 24, z: Math.random() * 120 }));

// the plane + its shadow
const jetA = byId(AIRCRAFT, 'star-runner');
const jet = jetA.build();
// (asset nose points to −z, and we fly towards −z)
scene.add(jet);
const headlight = new THREE.PointLight(0x9ff4ff, 0, 90, 1.2); scene.add(headlight);
const shadow = new THREE.Mesh(new THREE.CircleGeometry(3, 14), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.4, depthWrite: false }));
shadow.rotation.x = -Math.PI / 2; scene.add(shadow);

// ---------- loop ----------
let lookY = 1, jetState = 'fly', camX = 0, z = 0, speedU = 0, alt = 0, altY = 1.2, camY = 8, last = performance.now(), wantAltNow = 0;
const GROUND_Y = 1.2;
const MIN_CRUISE = 15;   // lowest flying height (m) once airborne
function resize() {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (canvas.width !== Math.round(w * renderer.getPixelRatio())) { renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); }
}
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  const t = now / 1000;
  resize();
  const fresh = dataAt && Date.now() - dataAt < 4000;
  // smoothed machine value → wanted height; machine speed → wanted forward speed.
  // The Aircraft turns that into a real take-off: roll, rotate, lift off, climb.
  const v = fresh ? smoothV : 0;
  alt = altitudeFrom(v);
  const kmh = fresh ? smoothKmh : 0;
  const speedFrac = Math.min(1, kmh / 14);
  const wantAlt = v != null && v >= cfg.to ? MIN_CRUISE + alt * (cfg.maxalt - MIN_CRUISE) : 0;
  for (const e of plane.step(dt, { speed: kmh * KMH_U, alt: wantAlt })) onFlightEvent(e);
  wantAltNow = wantAlt;
  const hz = updateHazards(dt, t, kmh);
  speedU = plane.speed;
  z -= speedU * dt;
  updateStage(dt, t);
  altY = GROUND_Y + renderAlt(plane.alt);   // each stage at its own height; canyons and caves below ground level
  // the faster, the brighter and the wider the view; flame follows the speed
  const dark = hz.inCave ? 1 : 0;
  caveDark += (dark - caveDark) * Math.min(1, dt * 1.5);
  scene.background.copy(updateEnv(dt)).lerp(CAVE_COL, caveDark); scene.fog.color.copy(scene.background);
  hemi.intensity = 1.15 * (1 - caveDark * 0.7); sun.intensity = 1.5 * (1 - caveDark * 0.85);
  renderer.toneMappingExposure += ((0.8 + speedFrac * 0.65) * (1 - caveDark * 0.1) - renderer.toneMappingExposure) * Math.min(1, dt * 2);
  const fov = 58 + speedFrac * 22;
  if (Math.abs(camera.fov - fov) > 0.1) { camera.fov += (fov - camera.fov) * Math.min(1, dt * 2); camera.updateProjectionMatrix(); }
  jet.userData.throttle = kmh > 0.3 ? speedFrac : 0;
  const onGround = plane.onGround;
  // follow the passage's bends, banking into them
  const dx = (shipX - jet.position.x) / Math.max(dt, 1e-3);
  jet.position.set(shipX, altY, z);
  jet.rotation.z += (Math.max(-0.6, Math.min(0.6, -dx * 0.05)) - jet.rotation.z) * Math.min(1, dt * 4);
  headlight.position.set(shipX, altY + 4, z - 14); headlight.intensity = caveDark * 170;
  jet.userData.pitch = plane.pitch;
  jet.userData.grounded = onGround;
  // dogfight: villains, the loop (moves the ship around a vertical circle), hits, wrecks, the heart
  const dfr = updateDogfight(dt, t, kmh);
  if (dfr.loop) { jet.position.y += dfr.loop.y; jet.position.z += dfr.loop.z; jet.rotation.x = dfr.loop.pitch; } else jet.rotation.x = 0;
  updatePassers();
  jetState = monitor.exploding > 0 ? 'explode' : monitor.shield > 0 || dfr.flash ? 'hit' : 'fly';
  jetA.animate(jet, t, dt, jetState);
  jet.userData.flame.visible = kmh > 0.3 || speedU > 0.5;
  jet.userData.core.visible = kmh > 0.3 || speedU > 0.5;
  const floorHere = chunkAt(z) ? floorAtZ(z) : 0;
  shadow.position.set(shipX, floorHere + 0.15, z + 1);
  shadow.material.opacity = Math.max(0.05, 0.45 - ((altY - floorHere) / cfg.maxalt) * 0.4);
  shadow.scale.setScalar(Math.max(0.4, 1 - (altY - floorHere) / (cfg.maxalt * 1.5)));

  // wind streaks
  streaks.material.opacity = Math.max(0, speedFrac - 0.2) * 0.8;
  for (let i = 0; i < streakN; i++) {
    const sd = seeds[i]; sd.z -= speedU * dt * 1.4; if (sd.z < 0) sd.z += 120;
    const zz = z - sd.z + 25, len = 3 + speedFrac * 18;
    streakPos.set([shipX + sd.x, altY + sd.y, zz, shipX + sd.x, altY + sd.y, zz + len], i * 6);
  }
  streakGeo.attributes.position.needsUpdate = true;

  updateLife(dt, t, chunks.length === 0);
  // recycle the world around the plane
  for (const g of tiles) if (g.position.z - TILE / 2 > z + 60) g.position.z -= TILE * 2;
  for (const p of props) if (p.position.z > z + 40) p.position.z -= 950;
  // a fresh runway under you whenever you're down on the ground again far from the last one
  if (plane.onGround && plane.state === 'parked' && runway.position.z - RUNWAY > z) { runway.position.z = z; strip.position.z = z - 40; }
  for (const c of clouds) if (c.position.z > z + 40) c.position.z -= 950;
  for (const p of desertProps) if (p.position.z > z + 60) p.position.z -= 1000;
  for (const p of mountainProps) if (p.position.z > z + 60) p.position.z -= 1000;
  for (const p of forestProps) if (p.position.z > z + 60) { p.position.z -= 1000; p.position.x = (p.position.x < 0 ? -1 : 1) * (10 + Math.random() * 70); }

  // chase camera, rising with the plane
  camY += (altY + 7 - camY) * Math.min(1, dt * 2);
  if (ceilingY != null) camY = Math.min(camY, ceilingY);
  camX += (shipX - camX) * Math.min(1, dt * 2);
  const shake = dfr.shake * 0.7;
  camera.position.set(camX + (Math.random() - 0.5) * shake, camY + (dfr.loop ? dfr.loop.y * 0.35 : 0) + (Math.random() - 0.5) * shake, z + 22);
  lookY += ((dfr.lookY != null ? (altY * 0.85 + 1) * 0.65 + dfr.lookY * 0.35 : altY * 0.85 + 1) + (dfr.loop ? dfr.loop.y * 0.6 : 0) - lookY) * Math.min(1, dt * 3);
  camera.lookAt(shipX, lookY, z - 30);
  renderer.render(scene, camera);

  // HUD
  updateSpeedHud(fresh, smoothKmh);
  $('v-cad').textContent = fresh && data.cadence != null ? Math.round(data.cadence) : '–';
  $('v-alt').textContent = Math.round((altY - GROUND_Y));
  const vrKmh = cfg.vr;
  $('v-state').textContent = !machine ? 'CONNECT A MACHINE OR THE SIMULATOR' : !fresh ? 'WAITING FOR MACHINE DATA…'
    : plane.state === 'parked' ? 'ON THE RUNWAY – START PEDALLING'
    : plane.state === 'rolling' ? `ROLLING ${(plane.speed / KMH_U).toFixed(1)} → LIFT-OFF AT ${vrKmh} km/h`
    : plane.state === 'rotating' ? 'ROTATE!'
    : wantAlt === 0 ? 'TOO SLOW – GLIDING DOWN'
    : plane.alt < wantAlt - 6 ? 'CLIMBING' : plane.alt > wantAlt + 6 ? 'DESCENDING'
    : alt >= 0.99 ? 'FULL ALTITUDE' : 'FLYING';
  if (hz.status) $('v-state').textContent = hz.status;
  else if (dfr.status) $('v-state').textContent = dfr.status;
  $('v-state').classList.toggle('warn', !!hz.warn || !!dfr.warn);
  $('roll').style.width = `${onGround ? Math.min(100, (plane.speed / plane.vr) * 100) : 0}%`;
  $('roll').parentElement.hidden = !onGround || !fresh;
  if (workout) updateWorkoutHud();
  if (machine) {
    const age = dataAt ? ((Date.now() - dataAt) / 1000).toFixed(1) : '–';
    $('raw').textContent = `${rateHz} updates/s · raw · speed ${data.speedKmh != null ? data.speedKmh.toFixed(2) : '–'} · cadence ${data.cadence ?? '–'} · watts ${data.powerW ?? '–'} · level ${data.resistance ?? '–'} · data ${age}s ago`;
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);


// ---------- workout: the flight plan ----------
const voice = new Voice();
const callouts = new Callouts();
let workout = null;   // { base, circuit, levels, plan, engine, map, finished }
const RANGE16 = { min: 1, max: 16, step: 1 };
const fmtT = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

function speak(line) {
  if (!line || !cfg.voice) return;
  // low-priority lines never cut in; important ones do
  if (line.prio < 2 && typeof speechSynthesis !== 'undefined' && speechSynthesis.speaking) return;
  voice.say(line.text);
  log(`🗣 ${line.text}`);
}
function onFlightEvent(e) {
  callouts.event(e, { finished: workout?.finished });
  speak(callouts.pop(performance.now() / 1000));
}

/** The workout as it will be flown, before or during the flight. */
function buildWorkout() {
  const base = CIRCUITS.find((c) => c.id === cfg.circuit) ?? CIRCUITS[1];
  const withDiff = applyDifficulty(base, cfg.diff);
  const mins = base.fixedTime ? null : cfg.minutes?.[base.id];
  const circuit = mins ? applyDuration(withDiff, mins * 60) : withDiff;
  const range = machine?.range ?? RANGE16;
  const ceiling = ceilingFor(cfg.diff, range);
  const levels = circuit.segments.map((sg) => pctToLevel(sg.pct, { ...range, max: ceiling }));
  return { base, circuit, ceiling, levels, range, plan: flightPlan(circuit, levels), suggestedS: totalDuration(withDiff) };
}
let preview = null;
function renderPreview() {
  if (workout) return;
  preview = buildWorkout();
  const p = preview.plan;
  preview.map = renderWorkoutMap($('wmap'), p, { maxLevel: preview.range.max, hazards: hazardsFor(p), villains: plateausFor(p, hazardsFor(p)) });
  const hz = hazardsFor(p);
  bindTime();
  $('w-sum').textContent = `${fmtT(p.total)} · ${DIFFICULTIES[cfg.diff].label} · levels ${p.minLevel}–${p.maxLevel} · ${hz.filter((h) => h.type === 'canyon').length} canyons · ${hz.filter((h) => h.type === 'cave').length} caves · ${plateausFor(p, hz).length} villain attacks · ${p.glides} glides`;
}
$('w-circuit').replaceChildren(...CIRCUITS.map((c) => Object.assign(document.createElement('option'), { value: c.id, textContent: c.name })));
$('w-circuit').value = cfg.circuit;
$('w-diff').replaceChildren(...Object.entries(DIFFICULTIES).map(([k, d]) => Object.assign(document.createElement('option'), { value: k, textContent: d.label })));
$('w-diff').value = cfg.diff;
$('w-circuit').onchange = (e) => { cfg.circuit = e.target.value; save(); renderPreview(); };
$('w-diff').onchange = (e) => { cfg.diff = e.target.value; save(); renderPreview(); };
// total time (not for fixed protocols like Tabata)
function bindTime() {
  const { base, suggestedS } = preview;
  $('w-time-row').hidden = !!base.fixedTime;
  $('w-fixed').hidden = !base.fixedTime;
  if (base.fixedTime) return;
  const lim = durationLimits(suggestedS);
  const cur = cfg.minutes?.[base.id] ?? Math.round(suggestedS / 60);
  Object.assign($('w-time'), { min: lim.min, max: lim.max, step: 1 });
  $('w-time').value = cur; $('w-time-v').textContent = `${cur} min`;
}
$('w-time').oninput = (e) => {
  cfg.minutes = { ...(cfg.minutes ?? {}), [cfg.circuit]: Number(e.target.value) };
  save(); renderPreview();
};
$('w-voice').checked = cfg.voice;
$('w-voice').onchange = (e) => { cfg.voice = e.target.checked; save(); if (!cfg.voice) speechSynthesis?.cancel?.(); };
window.addEventListener('resize', () => { if (workout) workout.map = renderWorkoutMap($('wmap'), workout.plan, { maxLevel: workout.range.max, hazards: workout.hazards, villains: workout.plateaus }); else renderPreview(); });
renderPreview();

$('w-go2').onclick = () => $('w-go').onclick();
$('w-go').onclick = () => {
  if (!machine) { $('w-sum').textContent = 'Connect the machine (or the simulator) first.'; return; }
  if (workout && !workout.finished) {
    if (workout.engine.state === 'running') { workout.engine.pause(); $('w-go').textContent = 'Resume'; $('w-go2').textContent = '▶'; }
    else { workout.engine.start(); $('w-go').textContent = 'Pause'; $('w-go2').textContent = '⏸'; }
    return;
  }
  const w = buildWorkout();
  const engine = new WorkoutEngine(machine);
  engine.load(w.circuit);
  engine.setCeiling(w.ceiling);
  workout = { ...w, engine, finished: false, announced: -1, hazards: hazardsFor(w.plan), map: null };
  workout.plateaus = plateausFor(w.plan, workout.hazards);
  df.newFlight(); dfView.clear(); dfView.setDamage(100); updateScoreHud();
  workout.map = renderWorkoutMap($('wmap'), w.plan, { maxLevel: w.range.max, hazards: workout.hazards, villains: workout.plateaus });
  engine.addEventListener('segment', (e) => {
    const { index, level } = e.detail;
    level_ = level; $('r-lvl').textContent = level;
    if (index === workout.announced) return;   // a manual −/+ re-applies the segment: don't announce again
    workout.announced = index;
    setStage(w.plan.segs[index]);
    const h = workout.hazards.find((x) => x.index === index);
    if (h && !h.band) setBand(h);   // jumped straight into a passage
    callouts.segment({ ...w.plan.segs[index], level }, { isLast: index === w.plan.segs.length - 1, passage: h ? { type: h.type, lo: h.loK, hi: h.hiK } : null });
    speak(callouts.pop(performance.now() / 1000));
  });
  engine.addEventListener('state', (e) => {
    if (e.detail.state === 'finished' && !workout.stopping) {
      workout.finished = true; $('w-go').textContent = 'Fly again'; $('w-go2').textContent = '↻';
      machine.setResistance(machine.range.min);
      callouts.finished(); speak(callouts.pop(performance.now() / 1000));
    }
  });
  workout.timer = setInterval(() => engine.update(), 250);
  $('w-skip').hidden = false;
  $('w-go').textContent = 'Pause';
  $('w-stop').hidden = false;
  $('w-pick').hidden = true; $('w-hud').hidden = false;
  setFlying(true);
  workout.map = renderWorkoutMap($('wmap'), w.plan, { maxLevel: w.range.max, hazards: workout.hazards, villains: workout.plateaus });
  engine.start();   // inside the tap, so iOS lets the voice speak
};
$('w-stop').onclick = () => {
  if (!workout) return;
  workout.stopping = true;
  clearInterval(workout.timer); workout.engine.stop();
  workout = null;
  clearPassages();
  df.reset(); dfView.clear();
  setFlying(false);
  $('w-go').textContent = 'Fly this workout'; $('w-stop').hidden = true; $('w-skip').hidden = true; $('w-pick').hidden = false; $('w-hud').hidden = true;
  renderPreview();
};

let level_ = null;
function setFlying(on) {
  document.body.classList.toggle('flying', on);
  window.scrollTo(0, 0);
  requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
}
/** Jump to time t in the workout (start of a part). */
function jumpTo(t, fromMap = false) {
  if (!workout || workout.finished) return;
  // landing on a canyon or cave: arrive a few seconds early so you fly in through the entrance
  const h = workout.hazards.find((x) => t >= x.start && t < x.end);
  const to = h && fromMap ? Math.max(0, h.start - LEAD_IN) : t;
  clearPassages();
  nextChunkZ = null;                             // build the scenery from here, not 380 m out
  avgKmh = null;                                 // the next window follows how fast you're going now
  workout.bandHold = to + 4;                     // ...measured over a few seconds after the jump
  for (const x of workout.hazards) {
    Object.assign(x, { band: null, building: false, built: x.end <= to, said10: false, said3: false });
  }
  callouts.reset();
  df.reset(); dfView.clear();
  for (const p of workout.plateaus) p.done = to > p.start;
  workout.announced = -1;
  workout.engine.seek(to);
  if (workout.engine.state !== 'running') workout.engine.start();
  $('w-go').textContent = 'Pause'; $('w-go2').textContent = '⏸';
  const seg = workout.plan.segs.find((x) => to >= x.start && to < x.end) ?? workout.plan.segs[0];
  toast(h ? `⏭ ${h.type === 'cave' ? 'Cave' : 'Canyon'} in ${Math.round(h.start - to)} s` : `⏭ ${fmtT(to)} · level ${seg.level}`);
  log(`⏭ jumped to ${fmtT(to)}${fromMap ? ' (map)' : ''}`);
}
const LEAD_IN = 12;
function toast(msg) {
  const el = $('toast'); el.textContent = msg;
  el.classList.remove('on'); void el.offsetWidth; el.classList.add('on');
}
$('w-skip').onclick = () => { if (workout) { const s = workout.plan.segs[workout.engine.index + 1]; if (s) jumpTo(s.start); } };
// Drag along the map to pick a moment (a yellow marker shows the part you're on),
// let go to jump there. Before the flight, it starts the workout first.
const scrub = { on: false, seg: null };
function scrubAt(e) {
  const plan = workout?.plan ?? preview?.plan;
  if (!plan) return null;
  const r = $('wmap').getBoundingClientRect();
  const f = Math.max(0, Math.min(0.999, (e.clientX - r.left) / r.width));
  const t = f * plan.total;
  const s = plan.segs.find((x) => t >= x.start && t < x.end) ?? plan.segs[plan.segs.length - 1];
  const hz = (workout?.hazards ?? hazardsFor(plan)).find((h) => h.index === s.index);
  const vl = (workout?.plateaus ?? plateausFor(plan, hazardsFor(plan))).find((p) => p.index === s.index);
  const what = hz ? (hz.type === 'cave' ? '🦇 Cave' : '🏜 Canyon') : vl ? '👾 Villains' : `${PHASES[s.phase].icon} ${PHASES[s.phase].label}`;
  const fx = s.start / plan.total;
  const el = $('scrub');
  el.hidden = false; el.style.left = `${fx * 100}%`;
  el.classList.toggle('l', fx < 0.15); el.classList.toggle('r', fx > 0.85);
  el.firstChild.textContent = `${fmtT(s.start)} · ${what} · L${workout ? workout.engine.levelFor(s.index) : s.level}`;
  for (const rc of $('wmap').querySelectorAll('rect[data-index]')) rc.setAttribute('stroke', Number(rc.dataset.index) === s.index ? '#ffd23f' : 'none');
  scrub.seg = s;
  return s;
}
function scrubEnd(commit) {
  if (!scrub.on) return;
  scrub.on = false;
  $('scrub').hidden = true;
  for (const rc of $('wmap').querySelectorAll('rect[data-index]')) rc.setAttribute('stroke', 'none');
  const s = scrub.seg; scrub.seg = null;
  if (!commit || !s) return;
  if (!workout) {
    if (!machine) { $('w-sum').textContent = 'Connect the machine (or the simulator) first, then pick a spot on the map.'; return; }
    $('w-go').onclick();
  }
  if (!workout || workout.finished) return;
  jumpTo(s.start, true);
}
$('wmap').addEventListener('pointerdown', (e) => {
  e.preventDefault();
  try { $('wmap').setPointerCapture(e.pointerId); } catch { /* fine */ }
  scrub.on = true; scrubAt(e);
});
$('wmap').addEventListener('pointermove', (e) => { if (scrub.on) { e.preventDefault(); scrubAt(e); } });
$('wmap').addEventListener('pointerup', () => scrubEnd(true));
$('wmap').addEventListener('pointercancel', () => scrubEnd(false));
function updateWorkoutHud() {
  const { engine, plan } = workout;
  const t = engine.elapsed, i = Math.max(0, engine.index);
  const sg = plan.segs[i];
  workout.map.setProgress(t);
  const hzNow = workout.hazards.find((h) => h.index === i);
  $('w-phase').textContent = `${PHASES[sg.phase].icon} ${hzNow ? (hzNow.type === 'cave' ? 'Cave' : 'Canyon') : PHASES[sg.phase].label}`;
  $('w-phase').title = sg.label;
  $('w-lvl').textContent = engine.levelFor(i);
  $('w-left').textContent = fmtT(Math.max(0, sg.end - t));
  $('w-total').textContent = fmtT(Math.max(0, plan.total - t));
}

// once a second: coaching lines
setInterval(() => {
  const running = workout?.engine.state === 'running';
  let next = null;
  if (workout && running) {
    const i = workout.engine.index, n = workout.plan.segs[i + 1];
    if (n) next = { index: i + 1, level: workout.engine.levelFor(i + 1), cur: workout.engine.levelFor(i), inS: n.start - workout.engine.elapsed,
      passage: workout.hazards.some((h) => h.index === i + 1), speed: half(avgKmh ?? smoothKmh) };
  }
  const line = callouts.tick({
    t: performance.now() / 1000, running, airborne: !plane.onGround, inHazard: !!monitor.band,
    sinking: !plane.onGround && plane.flight.vy < -1.5 && wantAltNow < plane.alt - 10,
    cruising: !plane.onGround && plane.alt > cfg.maxalt * 0.92,
    rollFrac: plane.onGround ? plane.speed / plane.vr : 0,
    t0: workout?.engine.elapsed ?? 0, total: workout?.plan.total ?? 0, next,
  });
  speak(line);
}, 1000);


// ---------- canyons & caves ----------
// Passages come from the workout (hard parts) or the "try" buttons. Their safe
// window is set 25 s ahead around your recent average speed and announced, then
// a 10 s countdown with the level and the exact speed, then "3, 2, 1".
// Rock chunks are built ahead of the ship where it will be when the passage
// starts; the passage bends left and right and has things to see.
const monitor = new HazardMonitor();
let freeHazards = [], freeT = 0, nextChunkZ = null, avgKmh = null, shipX = 0, lastChatAt = 0;
const chunks = [];
const animated = [];          // { obj, chunk|null, until }
const CH = 24, AHEAD = 380, HEADS_UP = 25;
const half = (v) => Math.round(v * 2) / 2;
const hazardClock = () => (workout ? workout.engine.elapsed : freeT);
const activeHazards = () => (workout ? workout.hazards : freeHazards);
const kmhFor = (a) => half(cfg.to + ((a - MIN_CRUISE) / Math.max(1, cfg.maxalt - MIN_CRUISE)) * (cfg.full - cfg.to));
const altFor = (k) => MIN_CRUISE + Math.max(0, Math.min(1, (k - cfg.to) / Math.max(0.1, cfg.full - cfg.to))) * (cfg.maxalt - MIN_CRUISE);

const rockGeos = [1, 2, 3, 4].map((seed) => jitter(new THREE.BoxGeometry(1, 1, 1, 2, 3, 2), 0.18, seed));
const spikeGeo = jitter(new THREE.ConeGeometry(1, 1, 5), 0.15, 9);
const crystalGeo = new THREE.OctahedronGeometry(1, 0);
const M = {
  canyon: new THREE.MeshLambertMaterial({ color: PAL.cliff, flatShading: true }),
  canyonDark: new THREE.MeshLambertMaterial({ color: PAL.cliffDark, flatShading: true }),
  cave: new THREE.MeshLambertMaterial({ color: 0x7a6a88, flatShading: true }),
  caveDark: new THREE.MeshLambertMaterial({ color: 0x665a74, flatShading: true }),
  low: new THREE.MeshBasicMaterial({ color: 0xff7a3d }),
  high: new THREE.MeshBasicMaterial({ color: 0x39f3ff }),
  crystal: new THREE.MeshLambertMaterial({ color: 0xb47cff, emissive: 0x5a20a0, flatShading: true }),
};
let chunkN = 0;
function rock(mat, w, h, d, x, y, z) {
  const m = new THREE.Mesh(rockGeos[chunkN++ % 4], mat); m.scale.set(w, h, d); m.position.set(x, y, z); return m;
}
const DECOS = { canyon: ['arch', 'camp', 'climber', 'waterfall', 'bridge'], cave: ['bats', 'ring', 'fork', 'bats', 'ring'] };
// Side view of a level (ground level = y 0):
//   open air   you fly above the ground, height = your speed (as always)
//   CANYON     a desert slot canyon cut DOWN into the plain: the ground opens,
//              a gully slopes down and you dive below ground level, ~25 m under
//              the rim, layered red rock either side, a river on the floor
//   CAVE       deeper still: a tunnel 60–80 m down under a limestone mountain,
//              rising and dipping, with a big chamber and side branches
//   then the route climbs back out to the surface.
// Your speed still sets your height INSIDE the passage (same windows as before):
// the passage is simply drawn lower – shifted down by S – and the ship with it.
// S ramps in over an approach gully before the passage and back out after it.
const STRATA = [0xeec894, 0xe0a46a, 0xc8683a, 0xb85a33, 0xa9472b, 0x8f3a24];   // top → bottom, 12 m layers
const SIDE = 170;
const STEP = 10;             // most S can change from one chunk to the next (m): slope of the dive
const CANYON_DEPTH = 55;     // canyon floor ~55 m below ground level
const CAVE_ROOF = 25;        // rock between the cave ceiling and the surface (m)
const plainBox = new THREE.BoxGeometry(1, 1, 1);
function block(col, w, h, d, x, y, z, rough = false) {
  const m = new THREE.Mesh(rough ? rockGeos[chunkN++ % 4] : plainBox, matOf(col));
  m.scale.set(w, h, d); m.position.set(x, y, z); return m;
}
/** A slab whose top (or bottom, if under=true) surface runs from ya at the near edge (+z) to yb at the far edge (−z). */
function slope(col, w, ya, yb, thick, under = false) {
  const th = Math.atan2(yb - ya, CH), L = Math.hypot(CH, yb - ya) + 0.6;
  const m = new THREE.Mesh(plainBox, matOf(col));
  m.scale.set(w, thick, L); m.rotation.x = th;
  m.position.set(0, (ya + yb) / 2 + (under ? 1 : -1) * (thick / 2) * Math.cos(th), 0);
  return m;
}
/** How far the passage is drawn below where your speed puts it (m). */
function fullS(h) { return h.type === 'cave' ? h.band.hi + CAVE_ROOF : h.band.lo + CANYON_DEPTH; }
const wave = (h, k) => (h.type === 'cave' ? 10 : 6) * Math.sin(k * 0.33);        // the tunnel rises and dips
const stepTo = (a, b) => a + Math.max(-STEP, Math.min(STEP, b - a));
const approachS = (h, v) => (Math.ceil(fullS(h) / STEP) + 1) * CH / v;            // seconds of dive before the entrance
/** Height of the floor (render y) at the near/far edge of a chunk with shift S. */
const floorY = (h, S) => Math.min(0, GROUND_Y + h.band.lo - S - 1.5);
const roofY = (h, S) => GROUND_Y + h.band.hi - S + 1.5;

function buildChunk(h, zFront, Sa, Sb, kind) {
  const g = new THREE.Group();
  const cave = h.type === 'cave';
  const k = kind === 'band' ? (h.chunks = (h.chunks ?? 0) + 1) : 0;
  const chamber = cave && kind === 'band' && k % 14 >= 6 && k % 14 <= 9;          // a big hall now and then
  const W = cave ? (chamber ? 15 : 9) : 11;
  const fa = floorY(h, Sa), fb = floorY(h, Sb), fMid = (fa + fb) / 2, fMin = Math.min(fa, fb);
  const roofed = cave && kind === 'band' && roofY(h, Math.max(Sa, Sb)) < -3;
  const ra = roofY(h, Sa) + (chamber ? 8 : 0), rb = roofY(h, Sb) + (chamber ? 8 : 0), rMid = (ra + rb) / 2;
  const wob = () => (Math.random() - 0.5) * 2;
  const bottom = fMin - 30;
  for (const s of [-1, 1]) {
    // the land either side, from deep down up to ground level (its top IS the ground)
    g.add(block(cave ? 0x77736a : STRATA[0], SIDE, -bottom, CH + 0.5, s * (W + 6 + SIDE / 2), bottom / 2, 0));
    if (cave) {
      g.add(block(0x6d8a52, SIDE + 12, 1.2, CH + 0.5, s * (W + SIDE / 2), -0.4, 0));                         // grass on top
      g.add(block(chunkN % 2 ? 0x9a958a : 0x85806f, 8, -bottom, CH + 1, s * (W + 4 + wob() * 0.5), bottom / 2, 0, true));
    } else {
      // horizontal rock layers, the same depth in every chunk so they line up along the canyon
      for (let L = 0; L * 12 < -bottom; L++) {
        const y1 = -L * 12, y0 = Math.max(bottom, y1 - 12);
        g.add(block(STRATA[Math.min(STRATA.length - 1, L)], 9, y1 - y0 + 0.6, CH + 1, s * (W + 4.5 + wob() * 1.2), (y0 + y1) / 2, 0, true));
      }
    }
    // guide lights on the walls: orange = floor limit, cyan = ceiling limit
    if (kind === 'band') {
      const l = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.5, CH * 0.7), M.low); l.position.set(s * (W - 0.2), GROUND_Y + h.band.lo - (Sa + Sb) / 2, 0); g.add(l);
      if (roofed) { const u = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.5, CH * 0.7), M.high); u.position.set(s * (W - 0.2), GROUND_Y + h.band.hi - (Sa + Sb) / 2, 0); g.add(u); }
    }
  }
  // the floor slopes with the route; a stream on it; boulders
  g.add(slope(cave ? 0x5e5a52 : 0xc98a4f, 2 * W + 14, fa, fb, 30));
  const river = slope(cave ? 0x2a5a6a : PAL.water, cave ? 3 : 5, fa + 0.3, fb + 0.3, 0.3); river.position.x = wob() * 1.5; g.add(river);
  for (let i = 0; i < 3; i++) {
    const sp = new THREE.Mesh(spikeGeo, matOf(cave ? 0x77736a : 0xb8703f)); const hh = 1.5 + Math.random() * 3.5;
    sp.scale.set(1.2 + Math.random(), hh, 1.2 + Math.random()); sp.position.set(wob() * (W - 2), fMid + hh / 2 - 0.5, wob() * CH / 2); g.add(sp);
  }
  if (roofed) {
    // the mountain over your head: rock from the ceiling up past the surface, stalactites, crystals
    g.add(slope(0x77736a, 2 * W + 14, ra, rb, Math.max(2, -rMid), true));
    g.add(block(0x6d8a52, 2 * W + 14, 1.2, CH + 0.5, 0, -0.4, 0));
    for (let i = 0; i < (chamber ? 9 : 4); i++) {
      const st = new THREE.Mesh(spikeGeo, matOf(0x8a8478)); const hh = (chamber ? 4 : 2) + Math.random() * (chamber ? 9 : 4);
      st.scale.set(1 + Math.random(), -hh, 1 + Math.random()); st.position.set(wob() * (W - 2), rMid - hh / 2 + 0.5, wob() * CH / 2); g.add(st);
    }
    if (chamber) for (let i = 0; i < 4; i++) {   // stalagmites rising from the hall floor at the sides
      const sm = new THREE.Mesh(spikeGeo, matOf(0x8a8478)); const hh = 4 + Math.random() * 8;
      sm.scale.set(1.5, hh, 1.5); sm.position.set((i % 2 ? 1 : -1) * (W - 2 - Math.random() * 2), fMid + hh / 2, wob() * CH / 2); g.add(sm);
    }
    for (let i = 0; i < 2; i++) { const c = new THREE.Mesh(crystalGeo, M.crystal); c.scale.set(0.6, 1.6, 0.6); c.position.set((i ? 1 : -1) * (W - 0.8), fMid + 2 + Math.random() * (rMid - fMid - 4), wob() * CH / 2); c.rotation.z = (i ? 1 : -1) * 0.5; g.add(c); }
  }
  if (cave) {
    // the mountain above ground: peaks, snow, pines
    if (kind === 'band' && k % 3 === 1) {
      const ph = 60 + Math.random() * 40, px = wob() * 40;
      const pk = new THREE.Mesh(jitter(new THREE.ConeGeometry(70, ph, 6), 4, k), matOf(0x7d8a6a)); pk.position.set(px, ph / 2 - 2, 0); g.add(pk);
      const snow = new THREE.Mesh(new THREE.ConeGeometry(70 * 0.3, ph * 0.3, 6), matOf(PAL.snow)); snow.position.set(px, ph * 0.85 - 1.5, 0); g.add(snow);
    }
    for (let i = 0; i < 2; i++) { const { obj } = asset('pine'); obj.scale.setScalar(2.5); obj.position.set((Math.random() < 0.5 ? -1 : 1) * (W + 10 + Math.random() * 60), 0, wob() * CH / 2); g.add(obj); }
  } else if (k % 2 === 0) {
    // desert scrub on the plain above
    for (const s of [-1, 1]) { const c = new THREE.Mesh(spikeGeo, matOf(0x7a8a3a)); c.scale.set(1.5, 2.5, 1.5); c.position.set(s * (W + 12 + Math.random() * 40), 1, wob() * CH / 2); g.add(c); }
  }
  // something to see every 8th chunk
  let deco = null;
  if (kind === 'band' && k % 8 === 3) {
    const list = DECOS[h.type]; deco = list[(h.decoN = (h.decoN ?? Math.floor(Math.random() * list.length)) + 1) % list.length];
    const side = Math.random() < 0.5 ? -1 : 1;
    const y = Math.min(-6, fMid + 12 + Math.random() * 14);
    let d;
    if (deco === 'arch') d = LIFE.arch(W, -2);
    if (deco === 'camp') { d = LIFE.camp(side, y); d.position.x = side * (W - 2.5); }
    if (deco === 'climber') { d = LIFE.climber(side, y, 0); d.position.x = side * (W - 0.6); }
    if (deco === 'waterfall') { d = LIFE.waterfall(side, -1, fMid); d.position.x = side * (W - 0.4); }
    if (deco === 'bridge') d = LIFE.bridge(W, -3);
    if (deco === 'bats') d = LIFE.bats((fMid + rMid) / 2);
    if (deco === 'ring') d = LIFE.crystalGate(W, fMid + 1, rMid - 1);
    if (deco === 'fork' && roofed) {
      // a side tunnel branching off into the dark (you stay on the lit route)
      d = new THREE.Group();
      const hole = new THREE.Mesh(plainBox, new THREE.MeshBasicMaterial({ color: 0x07060a }));
      hole.scale.set(10, Math.max(6, rMid - fMid - 4), CH * 0.8); hole.position.set(side * (W + 3), (fMid + rMid) / 2, 0); d.add(hole);
      const glow = new THREE.Mesh(crystalGeo, M.crystal); glow.scale.set(0.8, 2, 0.8); glow.position.set(side * (W - 0.5), fMid + 3, CH * 0.45); d.add(glow);
    }
    if (d) { g.add(d); if (d.userData.animate) animated.push({ obj: d, chunk: g }); addPasser(d, 30, 'rock', g); }
  }
  // a whoosh as the walls / stalactites rush past (every 3rd chunk)
  if (kind === 'band' && k % 3 === 0) {
    const mk = new THREE.Object3D();
    mk.position.set((k % 2 ? 1 : -1) * (W - 1), roofed ? rMid - 2 : fMid + 12, 0); g.add(mk);
    addPasser(mk, roofed ? (rMid - fMid) / 2 + 6 : W + 16, 'rock', g);
  }
  // the passage bends left and right (gently at first)
  const kb = kind === 'band' ? k : 0;
  const x = Math.min(1, kb / 5) * (cave ? 8 : 13) * Math.sin(zFront / 115);
  g.position.set(x, 0, zFront + CH / 2);
  scene.add(g);
  chunks.push({ g, z0: zFront, z1: zFront + CH, h, x, deco, seen: false, kind, Sa, Sb, roofed, ra, rb });
}

// ---- where the passage is, at a given z: shift, floor, ceiling; and the hole in the ground above it
let exitFrom = null;
const pass = { h: null, off: 0, lockAt: 0 };   // height normalisation inside a passage (m)
const SETTLE_S = 4;
const chunkAt = (zz) => chunks.find((c) => zz <= c.z1 && zz > c.z0);
/** How far the world is drawn below speed-height at zz (0 in the open). */
function shiftAt(zz) { const c = chunkAt(zz); return c ? c.Sa + (c.Sb - c.Sa) * ((c.z1 - zz) / CH) : stage.S; }

// ---- each part of the workout flies at its own height ----
// Your speed still moves you up and down, but around the stage's own height:
// high over the mountains on the climbs, low over the forest on easy stretches,
// under ground in canyons and caves. At every resistance change the reference
// speed is reset to the pace you settle at over the next 10 s, so a harder level
// doesn't simply drag the plane down – it takes you to the new stage's height.
const STAGE_ALT = { climb: 70, cruise: 70, glide: 30, descend: 30 };
const stage = { base: null, ref: null, settleUntil: 0, S: 0 };
function setStage(seg) {
  stage.base = STAGE_ALT[seg.phase] ?? null;
  stage.ref = avgKmh ?? smoothKmh;
  stage.settleUntil = performance.now() / 1000 + 10;
}
function updateStage(dt, t) {
  if (!workout) stage.base = null;
  if (stage.ref != null && t < stage.settleUntil && !plane.onGround && smoothKmh > 0.5) stage.ref += (smoothKmh - stage.ref) * Math.min(1, dt / 3);
  const want = stage.base == null || stage.ref == null ? 0 : altFor(stage.ref) - stage.base;
  stage.S += (want - stage.S) * Math.min(1, dt / 2.5);
}
/** Where the plane is drawn (m above ground level) for a speed-height alt. */
function renderAlt(alt) {
  if (chunkAt(z)) return alt + pass.off - shiftAt(z);
  const S = stage.S * Math.min(1, Math.max(0, alt / 30));    // fades out near the ground: take-off and landing stay real
  return Math.max(alt - S, Math.min(alt, 8));
}
function floorAtZ(zz) { const c = chunkAt(zz); if (!c) return 0; const f = (c.z1 - zz) / CH; return floorY(c.h, c.Sa + (c.Sb - c.Sa) * f); }
function roofAtZ(zz) { const c = chunkAt(zz); if (!c || !c.roofed) return null; return c.ra + (c.rb - c.ra) * ((c.z1 - zz) / CH); }
// The valley floor is one big surface at ground level; over a passage we cut a
// hole in it (clipping box) so you can see down into the canyon and fly into it.
renderer.localClippingEnabled = true;
const HOLE_X = 38;
const holePlanes = [new THREE.Plane(new THREE.Vector3(1, 0, 0), -HOLE_X), new THREE.Plane(new THREE.Vector3(-1, 0, 0), -HOLE_X), new THREE.Plane(new THREE.Vector3(0, 0, 1), 0), new THREE.Plane(new THREE.Vector3(0, 0, -1), 0)];
for (const m of [groundMat, riverMat]) { m.clippingPlanes = holePlanes; m.clipIntersection = true; }
function updateHole() {
  let z0 = 1e7, z1 = 1e7 + 1;
  if (chunks.length) { z0 = Math.min(...chunks.map((c) => c.z0)); z1 = Math.max(...chunks.map((c) => c.z1)); }
  holePlanes[2].constant = -z1; holePlanes[3].constant = z0;
  if (!chunks.length) return;
  // trees, houses, lakes standing where the land opens up move aside
  for (const list of [props, desertProps, mountainProps, forestProps, lakes]) for (const o of list) {
    if (Math.abs(o.position.x) < HOLE_X + 12 && o.position.z > z0 - 15 && o.position.z < z1 + 15) o.position.x = (o.position.x < 0 ? -1 : 1) * (HOLE_X + 20 + Math.random() * 40);
  }
}
/** The safe window of a passage, around your recent average speed. */
function setBand(h, kmh = smoothKmh) {
  const ref = kmh > 0.5 ? kmh : avgKmh ?? cfg.full * 0.6;     // the pace you're riding now
  h.band = bandFor(h.type, altFor(ref), { difficulty: cfg.diff, minAlt: MIN_CRUISE, maxAlt: cfg.maxalt });
  // the middle of the passage: where you fly if you keep the pace you go in with
  h.mid = h.type === 'cave' ? (h.band.lo + h.band.hi) / 2 : h.band.lo + BANDS.canyon[cfg.diff];
  h.loK = kmhFor(h.band.lo); h.hiK = Number.isFinite(h.band.hi) ? kmhFor(h.band.hi) : null;
  h.target = h.hiK != null ? half((h.loK + h.hiK) / 2) : half(h.loK + 1);
}
function clearPassages() {
  pass.off = 0; pass.h = null;
  for (const c of chunks) scene.remove(c.g);
  chunks.length = 0; nextChunkZ = null; exitFrom = null; updateHole();
  for (let i = animated.length - 1; i >= 0; i--) if (animated[i].chunk) animated.splice(i, 1);
  Object.assign(monitor, { band: null, status: 'open', exploding: 0, shield: 0, outFor: 0 });
  ceilingY = null;
}

function updateHazards(dt, t, kmh) {
  if (machine && !workout) freeT += dt;
  if (!plane.onGround && kmh > 0.5) avgKmh = avgKmh == null ? kmh : avgKmh + (kmh - avgKmh) * Math.min(1, dt / 20);
  const clock = hazardClock(), list = activeHazards();
  const unit = cfg.src === 'speedKmh' ? 'km/h' : cfg.src === 'cadence' ? 'spm' : 'W';
  const levelOf = (h) => (workout ? workout.engine.levelFor(h.index) : level);
  for (const h of list) {
    if (h.built || clock >= h.end) continue;
    // 25 s ahead: the window, around your recent average speed
    if (!h.band && clock >= h.start - HEADS_UP && clock >= (workout?.bandHold ?? 0)) {
      setBand(h, kmh);
      if (h.start - clock > 12) { callouts.ahead(h.type, h.loK, h.hiK); speak(callouts.pop(t)); }
    }
    if (h.band && !h.said10 && clock >= h.start - 10.5 && clock < h.start - 4) { h.said10 = true; callouts.countdown(h.type, levelOf(h), h.target); speak(callouts.pop(t)); }
    if (h.band && !h.said3 && clock >= h.start - 3.2 && clock < h.start) { h.said3 = true; callouts.go(); speak(callouts.pop(t)); }
  }
  // build ahead of the ship, where it will be: the approach dive, the passage, the climb out
  if (nextChunkZ == null || nextChunkZ > z) nextChunkZ = z - 10;
  const v = Math.max(plane.speed, 20);
  const running = workout ? workout.engine.state === 'running' : true;
  while (z - nextChunkZ < AHEAD) {
    const tAt = clock + (z - nextChunkZ) / v;
    const last = chunks[chunks.length - 1];
    const Sa = last && Math.abs(last.z0 - nextChunkZ) < 1 ? last.Sb : stage.S;    // carry on from the chunk just behind (or the stage height)
    for (const x of list) if (x.building && tAt >= x.end) { x.building = false; x.built = true; exitFrom = x; }
    const h = list.find((x) => x.band && !x.built && (x.building || (tAt >= x.start && tAt < x.end)));
    const next = !h && list.find((x) => x.band && !x.built && !x.building && tAt < x.start && tAt >= x.start - approachS(x, v));
    if (h && running) { h.building = true; buildChunk(h, nextChunkZ - CH, Sa, stepTo(Sa, fullS(h) + wave(h, (h.chunks ?? 0) + 1)), 'band'); }
    else if (next && running) buildChunk(next, nextChunkZ - CH, Sa, stepTo(Sa, fullS(next)), 'approach');
    else if (Math.abs(Sa - stage.S) > 3 && exitFrom && last && Math.abs(last.z0 - nextChunkZ) < 1) buildChunk(exitFrom, nextChunkZ - CH, Sa, stepTo(Sa, stage.S), 'exit');
    nextChunkZ -= CH;
  }
  for (let i = chunks.length - 1; i >= 0; i--) if (chunks[i].z0 > z + 60) {
    const g = chunks[i].g; scene.remove(g); chunks.splice(i, 1);
    for (let j = animated.length - 1; j >= 0; j--) if (animated[j].chunk === g) animated.splice(j, 1);
  }
  updateHole();
  const inside = chunks.find((c) => c.kind === 'band' && z <= c.z1 && z > c.z0);
  const here = chunkAt(z);
  // Normalise your height to the passage: on the way in (and for the first
  // seconds inside, while the new resistance settles) you're put in the middle
  // of it whatever your pace; after that only CHANGES in your speed move you –
  // slow down and you sink to the floor, speed up (in a cave) and you hit the roof.
  const ph = here && here.kind !== 'exit' ? here.h : null;
  if (ph && ph.band) {
    if (pass.h !== ph) { pass.h = ph; pass.lockAt = ph.start + SETTLE_S; }
    if (clock < pass.lockAt) pass.off += (ph.mid - plane.alt - pass.off) * Math.min(1, dt / 1.2);
    // the speeds that keep you inside, for the HUD and the voice
    ph.loK = kmhFor(ph.band.lo - pass.off); ph.hiK = Number.isFinite(ph.band.hi) ? kmhFor(ph.band.hi - pass.off) : null;
    ph.target = ph.hiK != null ? half((ph.loK + ph.hiK) / 2) : half(ph.loK + 1);
  } else {
    pass.off += (0 - pass.off) * Math.min(1, dt / 2); if (Math.abs(pass.off) < 0.1) { pass.off = 0; pass.h = null; }
  }
  const effAlt = plane.alt + pass.off;
  if (here && here.kind !== 'band' && !plane.onGround) {
    // in the dive / climb-out gully: skim the floor rather than go through it
    const S = shiftAt(z), floor = floorAtZ(z) + 2.5 - GROUND_Y + S - pass.off;
    if (plane.flight.alt < floor) { plane.flight.alt = floor; plane.flight.vy = Math.max(0, plane.flight.vy); }
  }
  const band = inside ? inside.h.band : null;
  if (band && !plane.onGround) {
    if (effAlt < band.lo - 3) { plane.flight.alt = band.lo - 3 - pass.off; plane.flight.vy = Math.max(0, plane.flight.vy); }
    if (effAlt > band.hi + 3) { plane.flight.alt = band.hi + 3 - pass.off; plane.flight.vy = Math.min(0, plane.flight.vy); }
    // a canyon has no roof, but you stay between its walls: going faster doesn't lift you out over the rim
    const rim = band.lo + CANYON_DEPTH - 6;
    if (!Number.isFinite(band.hi) && effAlt > rim) { plane.flight.alt = rim - pass.off; plane.flight.vy = Math.min(0, plane.flight.vy); }
  }
  // the camera stays under the cave ceiling (at the ship and where the camera is)
  const roofs = [roofAtZ(z), roofAtZ(z + 22)].filter((r) => r != null);
  ceilingY = roofs.length ? Math.min(...roofs) - 1.5 : null;
  // follow the bends; look at what's coming
  shipX += ((inside ? inside.x : chunks.length && chunks[chunks.length - 1].z0 > z - 60 ? 0 : 0) - shipX) * Math.min(1, dt * 2.5);
  const ahead = chunks.find((c) => c.deco && !c.seen && c.z0 < z && c.z0 > z - 90);
  if (ahead) { ahead.seen = true; callouts.sight(ahead.deco, t); speak(callouts.pop(t)); }
  if (inside && t - lastChatAt > 12 && monitor.status === 'ok' && monitor.inFor > 6) { lastChatAt = t; callouts.chatter(inside.h.type); speak(callouts.pop(t)); }
  for (const e of monitor.step(dt, { band, alt: plane.alt + pass.off, moving: kmh > 0.5 && !plane.onGround })) {
    if (e === 'respawn') { const a = monitor.respawnAlt(); if (a != null) { plane.flight.alt = a - pass.off; plane.flight.vy = 0; } }
    if (e === 'crash') { $('flash').classList.remove('on'); void $('flash').offsetWidth; $('flash').classList.add('on'); navigator.vibrate?.([150, 60, 150]); }
    if (e === 'clear') { df.points += monitor.runCrashes === 0 ? 50 : 20; updateScoreHud(); toast(`✓ +${monitor.runCrashes === 0 ? 50 : 20}`); }
    if (e === 'clean' || (e === 'enter' && workout)) continue;     // in a workout the part's announcement covers the entry
    if (e === 'enter') lastChatAt = t;
    callouts.hazard(e, (inside ?? lastInside)?.h.type ?? 'canyon', t, { clean: monitor.runCrashes === 0 });
    speak(callouts.pop(t));
  }
  lastInside = inside ?? lastInside;
  $('score').textContent = monitor.crashes || monitor.cleared || df.kills ? `passages ${monitor.cleared} · crashes ${monitor.crashes}${df.kills ? ` · villains ${df.kills * 2}` : ''}` : '';
  // the speed to hold: inside a passage, or the next one once announced
  const next = list.find((x) => x.band && !x.built && clock < x.end);
  // until you're in, the window you see/hear follows the pace you're riding (it's normalised on the way in)
  if (next && pass.h !== next && !inside) {
    const o = next.mid - plane.alt;
    next.loK = kmhFor(next.band.lo - o); next.hiK = Number.isFinite(next.band.hi) ? kmhFor(next.band.hi - o) : null;
    next.target = next.hiK != null ? half((next.loK + next.hiK) / 2) : half(next.loK + 1);
  }
  const showH = inside?.h ?? next;
  target = showH ? { lo: showH.loK, hi: showH.hiK, type: showH.type, inS: inside ? 0 : Math.max(0, showH.start - clock) } : null;
  const win = (h) => (h.hiK != null ? `${h.loK}–${h.hiK} ${unit}` : `ABOVE ${h.loK} ${unit}`);
  if (monitor.exploding > 0) return { status: 'CRASHED!', warn: true, inCave: inside?.h.type === 'cave' };
  if (inside) {
    const st = monitor.status === 'low' ? 'TOO SLOW – SPEED UP!' : monitor.status === 'high' ? 'TOO FAST – EASE OFF!' : `${inside.h.type.toUpperCase()} · KEEP ${win(inside.h)}`;
    return { status: st, warn: monitor.status === 'low' || monitor.status === 'high', inCave: inside.h.type === 'cave' };
  }
  if (next && next.start > clock) return { status: `${next.type.toUpperCase()} IN ${Math.ceil(next.start - clock)}s · GET TO ${win(next)}`, warn: false, inCave: false };
  return { status: null, inCave: false };
}
let lastInside = null, ceilingY = null, target = null;
const tryHazard = (type) => {
  if (!machine) { $('v-state').textContent = 'CONNECT FIRST'; return; }
  if (workout) return;
  const start = freeT + HEADS_UP + 2;
  freeHazards = freeHazards.filter((h) => h.end > freeT).concat({ type, start, end: start + 40, band: null });
};
$('try-canyon').onclick = () => tryHazard('canyon');
$('try-cave').onclick = () => tryHazard('cave');

// ---------- open-air life: lakes below, flocks, an eagle that flies with you ----------
const lakes = [];
for (let i = 0; i < 8; i++) {
  const lk = LIFE.lake(18 + Math.random() * 22);
  lk.position.set((Math.random() < 0.5 ? -1 : 1) * (35 + Math.random() * 90), 0, -Math.random() * 950 - 100);
  lakes.push(lk); scene.add(lk);
}
let nextLifeAt = null, eagleN = 0;
function spawnFlock(t) {
  const f = LIFE.flock(9);
  const dir = Math.random() < 0.5 ? 1 : -1;
  f.position.set(-dir * 90, GROUND_Y + plane.alt + 6 + Math.random() * 10, z - 230);
  f.rotation.y = dir > 0 ? 0 : Math.PI;
  animated.push({ obj: f, chunk: null, until: t + 14, move: (o, dt) => { o.position.x += dir * 16 * dt; } });
  scene.add(f); addPasser(f, 26, 'bird');
  callouts.sight('birds', t);
}
function spawnEagle(t) {
  const e = LIFE.eagle();
  const side = eagleN++ % 2 ? 1 : -1;
  const t0 = t;
  scene.add(e); addPasser(e, 16, 'eagle');
  animated.push({
    obj: e, chunk: null, until: t + 8,
    move: (o, dt, now) => {
      const u = now - t0;
      // 0–1.6 s: catch up from behind · 1.6–5 s: alongside · 5–8 s: peel away and climb
      const k = u < 1.6 ? u / 1.6 : u < 5 ? 1 : Math.max(0, 1 - (u - 5) / 3);
      const away = u > 5 ? (u - 5) / 3 : 0;
      o.position.set(shipX + side * (7 + (1 - k) * 18 + away * 50), jet.position.y + 2 + (1 - k) * 5 + away * 28 + Math.sin(now * 2) * 0.5, z + (1 - Math.min(1, u / 1.6)) * 30 - away * 40);
      o.rotation.z = side * (u > 5 ? -0.5 : 0.1);
      o.userData.animate(now, dt, u > 1.6 && u < 5);
    },
  });
  setTimeout(() => { callouts.sight('eagle', performance.now() / 1000); speak(callouts.pop(performance.now() / 1000)); }, 1200);
}
function updateLife(dt, t, open) {
  for (const lk of lakes) if (lk.position.z > z + 60) { lk.position.z -= 1000; lk.position.x = (Math.random() < 0.5 ? -1 : 1) * (35 + Math.random() * 90); }
  if (open && !plane.onGround && plane.alt > 25) {
    if (nextLifeAt == null) nextLifeAt = t + 12;
    if (t >= nextLifeAt) {
      nextLifeAt = t + 18 + Math.random() * 14;
      if (Math.random() < 0.45) spawnEagle(t); else spawnFlock(t);
      speak(callouts.pop(t));
    }
    const lk = lakes.find((l) => !l.userData.seen && Math.abs(l.position.z - z) < 20 && Math.abs(l.position.x - shipX) < 60);
    if (lk) { lk.userData.seen = true; callouts.sight('lake', t); speak(callouts.pop(t)); }
  }
  for (let i = animated.length - 1; i >= 0; i--) {
    const a = animated[i];
    if (a.until && t > a.until) { scene.remove(a.obj); animated.splice(i, 1); continue; }
    if (a.move) a.move(a.obj, dt, t); else a.obj.userData.animate(t, dt);
    if (a.move && a.obj.userData.animate && a.obj.userData.animate.length < 3) a.obj.userData.animate(t, dt);
  }
}


// ---------- villains: dogfights on the long easy parts ----------
const sfx = new Sfx();
const df = new Dogfight();
const dfView = new DogfightView({ scene, sfx, jet });
let dfFreeAt = null, dfNagAt = 0, dfPlateau = null;
dfView.onHeart = () => dfEvents(df.passHeart());
function dfEvents(events) {
  const t = performance.now() / 1000;
  for (const e of events) {
    dfView.event(e, df);
    callouts.dogfight(e, df);
    if (e === 'kill') setTimeout(() => { if (df.state === 'heart') { callouts.dogfight('heart', df); speak(callouts.pop(performance.now() / 1000)); } }, 1800);
    if (e === 'critical') sfx.alarm();
    if (e === 'kill' || e === 'heal' || e === 'hit') toast(e === 'kill' ? `💥 +${df.killPts}` : e === 'heal' ? `❤ +${df.healPts}` : `−${df.hitPts}`);
    if (e === 'tail') dfNagAt = t + 9;
    log(`villains: ${e}${e === 'hit' ? ` (hull ${df.hull}%)` : ''}`);
  }
  if (events.length) speak(callouts.pop(t));
  updateScoreHud();
}
function startDogfight() {
  const sp = dogfightSpeeds(avgKmh ?? smoothKmh, { floor: Math.max(1, cfg.vr), attack: cfg.loop });
  dfEvents(df.start(sp));
}
function updateDogfight(dt, t, kmh) {
  const airborne = !plane.onGround && plane.alt > 12;
  if (workout && workout.engine.state === 'running' && !df.active && !dfView.busy && airborne) {
    const clock = workout.engine.elapsed;
    const p = workout.plateaus.find((x) => !x.done && clock >= x.start + 4 && clock < x.end);
    if (p && (!target || target.inS > 20)) { p.done = true; if (p.end - clock >= 22) { dfPlateau = p; startDogfight(); } }
  }
  if (!workout && dfFreeAt != null && t >= dfFreeAt && airborne && !df.active && !dfView.busy) { dfFreeAt = null; dfPlateau = null; startDogfight(); }
  // the easy part is ending (or a passage is coming): they break off
  // (a passage being announced 25 s ahead is fine: they only give up ~8 s before it)
  if (df.tailing && ((workout && dfPlateau && workout.engine.elapsed >= dfPlateau.end - 3) || (target && target.type !== 'dogfight' && target.inS < 8) || plane.onGround)) dfEvents(df.abort());
  if (workout && workout.engine.state !== 'running' && df.tailing) { /* paused: they wait */ }
  else dfEvents(df.step(dt, { kmh }));
  if (df.tailing || df.state === 'loop') target = { lo: df.minK, hi: null, type: 'dogfight', attack: df.attackK, inS: 0 };
  if (df.state === 'tail' && !df.firing && t > dfNagAt) { dfNagAt = t + 14; callouts.dogfight('attack', df); speak(callouts.pop(t)); }
  const r = dfView.update(dt, t, { x: shipX, y: altY, z, speedU: plane.speed, ground: 0 });
  dfView.lastSpeedU = plane.speed;
  r.status = df.state === 'approach' ? `⚠ VILLAINS BEHIND! KEEP ABOVE ${df.minK}`
    : df.state === 'tail' ? (df.firing ? `UNDER FIRE! SPEED UP ABOVE ${df.minK}!` : df.hold > 0 ? `HOLD IT… ${Math.max(0, df.attackHoldS - df.hold).toFixed(1)}s` : `ABOVE ${df.minK} · PUSH TO ${df.attackK} TO LOOP`)
    : df.state === 'loop' ? 'LOOP!' : df.state === 'shoot' ? 'FIRE!' : df.state === 'heart' ? '❤ FLY THROUGH THE HEART' : null;
  r.warn = df.state === 'tail' && df.firing;
  return r;
}
function updateScoreHud() {
  $('hull').hidden = df.hull >= 100 && !df.kills && !df.active;
  $('hull-bar').style.width = `${df.hull}%`; $('hull-v').textContent = `${df.hull}%`;
  $('hull').classList.toggle('mid', df.hull < 70 && df.hull >= 35); $('hull').classList.toggle('low', df.hull < 35);
  $('pts').hidden = df.points === 0 && !df.kills; $('pts-v').textContent = df.points;
}
$('loop').value = cfg.loop; $('loop-v').textContent = `${cfg.loop} km/h`;
$('loop').oninput = (e) => { cfg.loop = Number(e.target.value); $('loop-v').textContent = `${cfg.loop} km/h`; save(); };
$('try-villains').onclick = () => { dfFreeAt = performance.now() / 1000 + 5; log('Villains in 5 s (once you are flying)'); };

// ---------- fly-by sounds: things that pass close to the ship ----------
const passers = [];   // { obj, root, r, kind, near }
const tmpV = new THREE.Vector3();
function addPasser(obj, r, kind, root = obj) { passers.push({ obj, root, r, kind, near: false }); }
for (const c of clouds) addPasser(c, 22, 'cloud');
function updatePassers() {
  const sp = Math.min(1, plane.speed / Math.max(1, cfg.full * KMH_U));
  for (let i = passers.length - 1; i >= 0; i--) {
    const p = passers[i];
    if (!p.root.parent) { passers.splice(i, 1); continue; }
    p.obj.getWorldPosition(tmpV);
    const dx = tmpV.x - jet.position.x, d = tmpV.distanceTo(jet.position);
    if (!p.near && d < p.r) { p.near = true; if (!plane.onGround && plane.speed > 5) sfx.whoosh({ pan: dx / 14, near: 1 - d / p.r, speed: sp, kind: p.kind }); }
    else if (p.near && d > p.r * 1.6) p.near = false;
  }
}

// ---------- big speed readout + speed tape ----------
function updateSpeedHud(fresh, kmh) {
  const sp = $('v-speed');
  sp.textContent = fresh ? kmh.toFixed(1) : '–';
  const tg = target;
  const inRange = tg && (kmh >= tg.lo && (tg.hi == null || kmh <= tg.hi));
  sp.parentElement.classList.toggle('ok', !!tg && fresh && inRange);
  sp.parentElement.classList.toggle('bad', !!tg && fresh && !inRange);
  $('v-target').textContent = !tg ? (avgKmh != null && workout ? `avg ${avgKmh.toFixed(1)}` : '')
    : tg.type === 'dogfight' ? `ABOVE ${tg.lo} · LOOP ${tg.attack}`
    : tg.hi != null ? `KEEP ${tg.lo}–${tg.hi}` : `KEEP ABOVE ${tg.lo}`;
  // tape: 0 … a bit above "full altitude" speed
  const max = Math.max(cfg.full * 1.3, kmh + 1, 6);
  const pct = (v) => `${Math.max(0, Math.min(100, (v / max) * 100))}%`;
  $('gauge').hidden = !machine;
  if (tape.max !== Math.round(max)) {
    tape.max = Math.round(max);
    $('g-ticks').replaceChildren(...Array.from({ length: Math.floor(max / 2) + 1 }, (_, i) => Object.assign(document.createElement('span'), { textContent: i * 2, style: `bottom:${(i * 2 / max) * 100}%` })));
  }
  $('g-band').hidden = !tg;
  if (tg) { $('g-band').style.bottom = pct(tg.lo); $('g-band').style.top = tg.hi != null ? `${100 - Math.min(100, (tg.hi / max) * 100)}%` : '0'; $('g-band').classList.toggle('cave', tg.type === 'cave'); }
  $('g-atk').hidden = !(tg && tg.attack);
  if (tg && tg.attack) $('g-atk').style.bottom = pct(tg.attack);
  $('g-me').style.bottom = pct(fresh ? kmh : 0);
  $('g-me').classList.toggle('out', !!tg && !inRange);
}
const tape = { max: 0 };

window.__lab = { THREE, scene, renderer, camera, monitor, plane, jet, chunks, df, dfView, get target() { return target; }, get jetState() { return jetState; } };   // for debugging in the browser console
