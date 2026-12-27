// Flight Lab: the plane and the background only, to tune the core feeling.
// The plane's altitude is locked to a machine value (speed by default):
//   below "take off at" → on the runway; at "full altitude at" → max height.
// Everything is shown on screen so the real machine data can be checked.

import { pickAndConnect } from '../../src/ble/connect.js?v=59';
import { SimulatedMachine } from '../../src/ble/simulator.js?v=59';
import { describeError } from '../../src/errors.js?v=59';
import { THREE, PAL } from '../assets/kit.js?v=59';
import { AIRCRAFT } from '../assets/aircraft.js?v=59';
import { SignalFilter, Aircraft } from './flight-model.js?v=59';
import { flightPlan, PHASES } from './flight-plan.js?v=59';
import { renderWorkoutMap } from './workout-map.js?v=59';
import { Callouts } from './callouts.js?v=59';
import { hazardsFor, bandFor, HazardMonitor } from './hazards.js?v=59';
import { jitter } from '../assets/kit.js?v=59';
import * as LIFE from './world-life.js?v=59';
import { applyDuration, durationLimits } from '../../src/workout/duration.js?v=59';
import { totalDuration } from '../../src/workout/circuits.js?v=59';
import { CIRCUITS, pctToLevel } from '../../src/workout/circuits.js?v=59';
import { WorkoutEngine } from '../../src/workout/engine.js?v=59';
import { DIFFICULTIES, ceilingFor, applyDifficulty } from '../../src/workout/difficulty.js?v=59';
import { Voice } from '../../src/ui/voice.js?v=59';
import { VALLEY } from '../assets/valley.js?v=59';

const $ = (id) => document.getElementById(id);
const log = (m) => { $('log').textContent = `${new Date().toLocaleTimeString()} ${m}\n${$('log').textContent}`.slice(0, 5000); };

// ---------- settings (remembered) ----------
const KMH_U = 9;   // machine km/h → game units/s
const DEFAULTS = { ver: 2, src: 'speedKmh', to: 2, vr: 3, full: 10, maxalt: 120, smooth: 1.4, circuit: 'rolling-hills', diff: 'intermediate', voice: true };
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
$('sim-cad').oninput = (e) => { $('sim-v').textContent = e.target.value; machine?.setCadence?.(Number(e.target.value)); };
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
scene.add(new THREE.HemisphereLight(0xffffff, 0x8a7a5a, 1.15));
const sun = new THREE.DirectionalLight(0xfff2dd, 1.5); sun.position.set(-40, 80, 30); scene.add(sun);

const byId = (list, id) => list.find((a) => a.id === id);
const asset = (id) => { const a = byId(AIRCRAFT, id) ?? byId(VALLEY, id); return { a, obj: a.build() }; };

// endless valley floor (two tiles leap-frog) with a river
const TILE = 600;
const groundMat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
const FIELD = [0x8cc63f, 0x7ab83a, 0xa6cf4a, 0x5c9e3a, 0xd9c46a, 0x9fd05a].map((c) => new THREE.Color(c));
const riverMat = new THREE.MeshLambertMaterial({ color: PAL.water, flatShading: true });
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
  props.push(obj); scene.add(obj);
}
const clouds = [];
for (let i = 0; i < 16; i++) {
  const { obj } = asset('cloud');
  obj.position.set((Math.random() - 0.5) * 300, 40 + Math.random() * 120, -Math.random() * 900);
  obj.scale.setScalar(2 + Math.random() * 3);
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
let jetState = 'fly', camX = 0, z = 0, speedU = 0, alt = 0, altY = 1.2, camY = 8, last = performance.now(), wantAltNow = 0;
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
  altY = GROUND_Y + plane.alt;
  // the faster, the brighter and the wider the view; flame follows the speed
  const dark = hz.inCave ? 1 : 0;
  caveDark += (dark - caveDark) * Math.min(1, dt * 1.5);
  scene.background.copy(SKY).lerp(CAVE_COL, caveDark); scene.fog.color.copy(scene.background);
  renderer.toneMappingExposure += ((0.8 + speedFrac * 0.65) * (1 - caveDark * 0.1) - renderer.toneMappingExposure) * Math.min(1, dt * 2);
  const fov = 58 + speedFrac * 22;
  if (Math.abs(camera.fov - fov) > 0.1) { camera.fov += (fov - camera.fov) * Math.min(1, dt * 2); camera.updateProjectionMatrix(); }
  jet.userData.throttle = kmh > 0.3 ? speedFrac : 0;
  const onGround = plane.onGround;
  // follow the passage's bends, banking into them
  const dx = (shipX - jet.position.x) / Math.max(dt, 1e-3);
  jet.position.set(shipX, altY, z);
  jet.rotation.z += (Math.max(-0.6, Math.min(0.6, -dx * 0.05)) - jet.rotation.z) * Math.min(1, dt * 4);
  headlight.position.set(shipX, altY + 4, z - 14); headlight.intensity = caveDark * 260;
  jet.userData.pitch = plane.pitch;
  jet.userData.grounded = onGround;
  jetState = monitor.exploding > 0 ? 'explode' : monitor.shield > 0 ? 'hit' : 'fly';
  jetA.animate(jet, t, dt, jetState);
  jet.userData.flame.visible = kmh > 0.3 || speedU > 0.5;
  jet.userData.core.visible = kmh > 0.3 || speedU > 0.5;
  shadow.position.set(shipX, 0.1, z + 1);
  shadow.material.opacity = Math.max(0.05, 0.45 - (altY / cfg.maxalt) * 0.4);
  shadow.scale.setScalar(Math.max(0.4, 1 - altY / (cfg.maxalt * 1.5)));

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

  // chase camera, rising with the plane
  camY += (altY + 7 - camY) * Math.min(1, dt * 2);
  if (ceilingY != null) camY = Math.min(camY, ceilingY);
  camX += (shipX - camX) * Math.min(1, dt * 2);
  camera.position.set(camX, camY, z + 22);
  camera.lookAt(shipX, altY * 0.85 + 1, z - 30);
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
  $('v-state').classList.toggle('warn', !!hz.warn);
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
  preview.map = renderWorkoutMap($('wmap'), p, { maxLevel: preview.range.max, hazards: hazardsFor(p) });
  const hz = hazardsFor(p);
  bindTime();
  $('w-sum').textContent = `${fmtT(p.total)} · ${DIFFICULTIES[cfg.diff].label} · levels ${p.minLevel}–${p.maxLevel} · ${hz.filter((h) => h.type === 'canyon').length} canyons · ${hz.filter((h) => h.type === 'cave').length} caves · ${p.glides} glides`;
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
window.addEventListener('resize', () => { if (workout) workout.map = renderWorkoutMap($('wmap'), workout.plan, { maxLevel: workout.range.max, hazards: workout.hazards }); else renderPreview(); });
renderPreview();

$('w-go').onclick = () => {
  if (!machine) { $('w-sum').textContent = 'Connect the machine (or the simulator) first.'; return; }
  if (workout && !workout.finished) {
    if (workout.engine.state === 'running') { workout.engine.pause(); $('w-go').textContent = 'Resume'; }
    else { workout.engine.start(); $('w-go').textContent = 'Pause'; }
    return;
  }
  const w = buildWorkout();
  const engine = new WorkoutEngine(machine);
  engine.load(w.circuit);
  engine.setCeiling(w.ceiling);
  workout = { ...w, engine, finished: false, announced: -1, hazards: hazardsFor(w.plan), map: null };
  workout.map = renderWorkoutMap($('wmap'), w.plan, { maxLevel: w.range.max, hazards: workout.hazards });
  engine.addEventListener('segment', (e) => {
    const { index, level } = e.detail;
    level_ = level; $('r-lvl').textContent = level;
    if (index === workout.announced) return;   // a manual −/+ re-applies the segment: don't announce again
    workout.announced = index;
    const h = workout.hazards.find((x) => x.index === index);
    if (h && !h.band) setBand(h);   // jumped straight into a passage
    callouts.segment({ ...w.plan.segs[index], level }, { isLast: index === w.plan.segs.length - 1, passage: h ? { type: h.type, lo: h.loK, hi: h.hiK } : null });
    speak(callouts.pop(performance.now() / 1000));
  });
  engine.addEventListener('state', (e) => {
    if (e.detail.state === 'finished' && !workout.stopping) {
      workout.finished = true; $('w-go').textContent = 'Fly again';
      machine.setResistance(machine.range.min);
      callouts.finished(); speak(callouts.pop(performance.now() / 1000));
    }
  });
  workout.timer = setInterval(() => engine.update(), 250);
  $('w-skip').hidden = false;
  $('w-go').textContent = 'Pause';
  $('w-stop').hidden = false;
  $('w-pick').hidden = true; $('w-hud').hidden = false;
  engine.start();   // inside the tap, so iOS lets the voice speak
};
$('w-stop').onclick = () => {
  if (!workout) return;
  workout.stopping = true;
  clearInterval(workout.timer); workout.engine.stop();
  workout = null;
  clearPassages();
  $('w-go').textContent = 'Fly this workout'; $('w-stop').hidden = true; $('w-skip').hidden = true; $('w-pick').hidden = false; $('w-hud').hidden = true;
  renderPreview();
};

let level_ = null;
/** Jump to time t in the workout (start of a part). */
function jumpTo(t) {
  if (!workout || workout.finished) return;
  clearPassages();
  for (const h of workout.hazards) {
    Object.assign(h, { band: null, building: false, built: h.end <= t, said10: false, said3: false });
  }
  callouts.reset();
  workout.announced = -1;
  workout.engine.seek(t);
  if (workout.engine.state !== 'running') workout.engine.start();
  $('w-go').textContent = 'Pause';
  log(`⏭ jumped to ${fmtT(t)}`);
}
$('w-skip').onclick = () => { if (workout) { const s = workout.plan.segs[workout.engine.index + 1]; if (s) jumpTo(s.start); } };
$('wmap').addEventListener('click', (e) => {
  if (!workout) return;
  const r = $('wmap').getBoundingClientRect();
  const t = ((e.clientX - r.left) / r.width) * workout.plan.total;
  const s = workout.plan.segs.find((x) => t >= x.start && t < x.end);
  if (s) jumpTo(s.start);
});
function updateWorkoutHud() {
  const { engine, plan } = workout;
  const t = engine.elapsed, i = Math.max(0, engine.index);
  const sg = plan.segs[i];
  workout.map.setProgress(t);
  $('w-phase').textContent = `${PHASES[sg.phase].icon} ${PHASES[sg.phase].label}`;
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
const DECOS = { canyon: ['arch', 'camp', 'climber', 'waterfall', 'bridge'], cave: ['bats', 'ring', 'bats', 'ring'] };
function buildChunk(h, zFront) {
  const g = new THREE.Group();
  const cave = h.type === 'cave', W = cave ? 9 : 11, b = h.band;
  const lo = GROUND_Y + b.lo, hi = cave ? GROUND_Y + b.hi : null;
  const top = cave ? hi + 34 : Math.max(lo + 80, cfg.maxalt + 40);
  const wall = cave ? M.cave : M.canyon, dark = cave ? M.caveDark : M.canyonDark;
  const wob = () => (Math.random() - 0.5) * 2;
  const k = h.chunks = (h.chunks ?? 0) + 1;
  for (const s of [-1, 1]) {
    g.add(rock(chunkN % 2 ? wall : dark, 10, top, CH + 1, s * (W + 5 + wob() * 0.6), top / 2 - 1, 0));
    g.add(rock(dark, 4, top * 0.6, CH * 0.6, s * (W + 1 + Math.random()), top * 0.3, wob() * 4));
    const l = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.5, CH * 0.7), M.low); l.position.set(s * (W - 0.2), lo, 0); g.add(l);
    if (cave) { const u = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.5, CH * 0.7), M.high); u.position.set(s * (W - 0.2), hi, 0); g.add(u); }
  }
  g.add(rock(dark, 2 * W + 4, lo - 1.5, CH + 1, 0, (lo - 1.5) / 2 - 1, 0));
  for (let i = 0; i < 4; i++) {
    const sp = new THREE.Mesh(spikeGeo, wall); const hh = 2 + Math.random() * 4;
    sp.scale.set(1.2 + Math.random(), hh, 1.2 + Math.random()); sp.position.set(wob() * (W - 2), lo - 1.5 + hh / 2 - 0.5, wob() * CH / 2); g.add(sp);
  }
  if (cave) {
    g.add(rock(dark, 2 * W + 6, 34, CH + 1, 0, hi + 1.5 + 17, 0));
    for (let i = 0; i < 4; i++) {
      const st = new THREE.Mesh(spikeGeo, wall); const hh = 2 + Math.random() * 4;
      st.scale.set(1 + Math.random(), -hh, 1 + Math.random()); st.position.set(wob() * (W - 2), hi + 1.5 - hh / 2 + 0.5, wob() * CH / 2); g.add(st);
    }
    for (let i = 0; i < 2; i++) { const c = new THREE.Mesh(crystalGeo, M.crystal); c.scale.set(0.6, 1.6, 0.6); c.position.set((i ? 1 : -1) * (W - 0.8), lo + Math.random() * (hi - lo), wob() * CH / 2); c.rotation.z = (i ? 1 : -1) * 0.5; g.add(c); }
  }
  // something to see every 5th chunk
  let deco = null;
  if (k % 8 === 3) {
    const list = DECOS[h.type]; deco = list[(h.decoN = (h.decoN ?? Math.floor(Math.random() * list.length)) + 1) % list.length];
    const side = Math.random() < 0.5 ? -1 : 1;
    const y = lo + 14 + Math.random() * 18;
    let d;
    if (deco === 'arch') d = LIFE.arch(W, GROUND_Y + cfg.maxalt + 10);
    if (deco === 'camp') { d = LIFE.camp(side, y); d.position.x = side * (W - 2.5); }
    if (deco === 'climber') { d = LIFE.climber(side, y, top); d.position.x = side * (W - 0.6); }
    if (deco === 'waterfall') { d = LIFE.waterfall(side, top - 5, lo - 1); d.position.x = side * (W - 0.4); }
    if (deco === 'bridge') d = LIFE.bridge(W, GROUND_Y + cfg.maxalt + 6);
    if (deco === 'bats') d = LIFE.bats((lo + hi) / 2);
    if (deco === 'ring') d = LIFE.crystalGate(W, lo, hi);
    if (d) { g.add(d); if (d.userData.animate) animated.push({ obj: d, chunk: g }); }
  }
  // the passage bends: ramps in over the first chunks
  const x = Math.min(1, (k - 1) / 4) * (cave ? 8 : 13) * Math.sin(zFront / 115);
  g.position.set(x, 0, zFront + CH / 2);
  scene.add(g);
  chunks.push({ g, z0: zFront, z1: zFront + CH, h, x, deco, seen: false });
}
/** The safe window of a passage, around your recent average speed. */
function setBand(h, kmh = smoothKmh) {
  const ref = avgKmh ?? (kmh > 0.5 ? kmh : cfg.full * 0.6);
  h.band = bandFor(h.type, altFor(ref), { difficulty: cfg.diff, minAlt: MIN_CRUISE, maxAlt: cfg.maxalt });
  h.loK = kmhFor(h.band.lo); h.hiK = Number.isFinite(h.band.hi) ? kmhFor(h.band.hi) : null;
  h.target = h.hiK != null ? half((h.loK + h.hiK) / 2) : half(h.loK + 1);
}
function clearPassages() {
  for (const c of chunks) scene.remove(c.g);
  chunks.length = 0; nextChunkZ = null;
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
    if (!h.band && clock >= h.start - HEADS_UP) {
      setBand(h, kmh);
      if (h.start - clock > 12) { callouts.ahead(h.type, h.loK, h.hiK); speak(callouts.pop(t)); }
    }
    if (h.band && !h.said10 && clock >= h.start - 10.5 && clock < h.start - 4) { h.said10 = true; callouts.countdown(h.type, levelOf(h), h.target); speak(callouts.pop(t)); }
    if (h.band && !h.said3 && clock >= h.start - 3.2 && clock < h.start) { h.said3 = true; callouts.go(); speak(callouts.pop(t)); }
  }
  // build the passage ahead of the ship
  if (nextChunkZ == null || nextChunkZ > z) nextChunkZ = z - 10;
  const v = Math.max(plane.speed, 20);
  while (z - nextChunkZ < AHEAD) {
    const tAt = clock + (z - nextChunkZ) / v;
    for (const x of list) if (x.building && tAt >= x.end) { x.building = false; x.built = true; }
    const h = list.find((x) => x.band && !x.built && (x.building || (tAt >= x.start && tAt < x.end)));
    if (h && (workout ? workout.engine.state === 'running' : true)) { h.building = true; buildChunk(h, nextChunkZ - CH); }
    nextChunkZ -= CH;
  }
  for (let i = chunks.length - 1; i >= 0; i--) if (chunks[i].z0 > z + 40) {
    const g = chunks[i].g; scene.remove(g); chunks.splice(i, 1);
    for (let j = animated.length - 1; j >= 0; j--) if (animated[j].chunk === g) animated.splice(j, 1);
  }
  const inside = chunks.find((c) => z <= c.z1 && z > c.z0);
  const band = inside ? inside.h.band : null;
  if (band && !plane.onGround) {
    if (plane.flight.alt < band.lo - 3) { plane.flight.alt = band.lo - 3; plane.flight.vy = Math.max(0, plane.flight.vy); }
    if (plane.flight.alt > band.hi + 3) { plane.flight.alt = band.hi + 3; plane.flight.vy = Math.min(0, plane.flight.vy); }
  }
  ceilingY = band && Number.isFinite(band.hi) ? GROUND_Y + band.hi : null;
  // follow the bends; look at what's coming
  shipX += ((inside ? inside.x : chunks.length && chunks[chunks.length - 1].z0 > z - 60 ? 0 : 0) - shipX) * Math.min(1, dt * 2.5);
  const ahead = chunks.find((c) => c.deco && !c.seen && c.z0 < z && c.z0 > z - 90);
  if (ahead) { ahead.seen = true; callouts.sight(ahead.deco, t); speak(callouts.pop(t)); }
  if (inside && t - lastChatAt > 12 && monitor.status === 'ok' && monitor.inFor > 6) { lastChatAt = t; callouts.chatter(inside.h.type); speak(callouts.pop(t)); }
  for (const e of monitor.step(dt, { band, alt: plane.alt, moving: kmh > 0.5 && !plane.onGround })) {
    if (e === 'respawn') { const a = monitor.respawnAlt(); if (a != null) { plane.flight.alt = a; plane.flight.vy = 0; } }
    if (e === 'crash') { $('flash').classList.remove('on'); void $('flash').offsetWidth; $('flash').classList.add('on'); navigator.vibrate?.([150, 60, 150]); }
    if (e === 'clean' || (e === 'enter' && workout)) continue;     // in a workout the part's announcement covers the entry
    if (e === 'enter') lastChatAt = t;
    callouts.hazard(e, (inside ?? lastInside)?.h.type ?? 'canyon', t, { clean: monitor.runCrashes === 0 });
    speak(callouts.pop(t));
  }
  lastInside = inside ?? lastInside;
  $('score').textContent = monitor.crashes || monitor.cleared ? `passages ${monitor.cleared} · crashes ${monitor.crashes}` : '';
  // the speed to hold: inside a passage, or the next one once announced
  const next = list.find((x) => x.band && !x.built && clock < x.end);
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
  scene.add(f);
  callouts.sight('birds', t);
}
function spawnEagle(t) {
  const e = LIFE.eagle();
  const side = eagleN++ % 2 ? 1 : -1;
  const t0 = t;
  scene.add(e);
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

// ---------- big speed readout + speed tape ----------
function updateSpeedHud(fresh, kmh) {
  const sp = $('v-speed');
  sp.textContent = fresh ? kmh.toFixed(1) : '–';
  const tg = target;
  const inRange = tg && (kmh >= tg.lo && (tg.hi == null || kmh <= tg.hi));
  sp.parentElement.classList.toggle('ok', !!tg && fresh && inRange);
  sp.parentElement.classList.toggle('bad', !!tg && fresh && !inRange);
  $('v-target').textContent = !tg ? (avgKmh != null && workout ? `avg ${avgKmh.toFixed(1)}` : '')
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
  $('g-me').style.bottom = pct(fresh ? kmh : 0);
  $('g-me').classList.toggle('out', !!tg && !inRange);
}
const tape = { max: 0 };

window.__lab = { monitor, plane, jet, chunks, get target() { return target; }, get jetState() { return jetState; } };   // for debugging in the browser console
