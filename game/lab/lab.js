// Flight Lab: the plane and the background only, to tune the core feeling.
// The plane's altitude is locked to a machine value (speed by default):
//   below "take off at" → on the runway; at "full altitude at" → max height.
// Everything is shown on screen so the real machine data can be checked.

import { pickAndConnect } from '../../src/ble/connect.js?v=53';
import { SimulatedMachine } from '../../src/ble/simulator.js?v=53';
import { describeError } from '../../src/errors.js?v=53';
import { THREE, PAL } from '../assets/kit.js?v=53';
import { AIRCRAFT } from '../assets/aircraft.js?v=53';
import { SignalFilter, FlightModel } from './flight-model.js?v=53';
import { VALLEY } from '../assets/valley.js?v=53';

const $ = (id) => document.getElementById(id);
const log = (m) => { $('log').textContent = `${new Date().toLocaleTimeString()} ${m}\n${$('log').textContent}`.slice(0, 5000); };

// ---------- settings (remembered) ----------
const DEFAULTS = { src: 'speedKmh', to: 1.5, full: 10, maxalt: 120, smooth: 1.4 };
const load = () => { try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem('flight-lab') || '{}') }; } catch { return { ...DEFAULTS }; } };
const cfg = load();
// noisy machine readings → smooth flight (see flight-model.js)
const filter = new SignalFilter({ tau: cfg.smooth });
const speedFilter = new SignalFilter({ tau: cfg.smooth, deadBand: 0.02 });
const flight = new FlightModel();
let smoothV = null, smoothKmh = 0;
const save = () => { try { localStorage.setItem('flight-lab', JSON.stringify(cfg)); } catch { /* ignore */ } };
const RANGES = { speedKmh: { to: [0.2, 10, 0.1, 1.5], full: [2, 40, 0.5, 10] }, cadence: { to: [1, 60, 1, 10], full: [10, 200, 1, 60] }, powerW: { to: [1, 100, 1, 10], full: [20, 400, 5, 150] } };
function bindSettings() {
  $('src').value = cfg.src;
  const r = RANGES[cfg.src];
  for (const k of ['to', 'full']) Object.assign($(k), { min: r[k][0], max: r[k][1], step: r[k][2] });
  $('to').value = cfg.to; $('full').value = cfg.full; $('maxalt').value = cfg.maxalt; $('smooth').value = cfg.smooth;
  $('smooth-v').textContent = `${cfg.smooth.toFixed(1)} s`;
  filter.tau = cfg.smooth; speedFilter.tau = cfg.smooth;
  const unit = { speedKmh: 'km/h', cadence: '', powerW: 'W' }[cfg.src];
  $('to-v').textContent = `${cfg.to} ${unit}`; $('full-v').textContent = `${cfg.full} ${unit}`; $('maxalt-v').textContent = `${cfg.maxalt} m`;
}
$('src').onchange = (e) => { filter.reset(); cfg.src = e.target.value; cfg.to = RANGES[cfg.src].to[3]; cfg.full = RANGES[cfg.src].full[3]; save(); bindSettings(); };
for (const k of ['to', 'full', 'maxalt', 'smooth']) $(k).oninput = (e) => { cfg[k] = Number(e.target.value); if (cfg.full <= cfg.to) cfg.full = cfg.to + 1; save(); bindSettings(); };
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
const strip = asset('airstrip').obj; strip.position.set(0, -0.6, -5); scene.add(strip);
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
const jetA = byId(AIRCRAFT, 'hero-jet');
const jet = jetA.build();
// (asset nose points to −z, and we fly towards −z)
scene.add(jet);
const shadow = new THREE.Mesh(new THREE.CircleGeometry(3, 14), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.4, depthWrite: false }));
shadow.rotation.x = -Math.PI / 2; scene.add(shadow);

// ---------- loop ----------
let z = 0, speedU = 0, alt = 0, altY = 1.2, camY = 8, last = performance.now();
const GROUND_Y = 1.2;
function resize() {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (canvas.width !== Math.round(w * renderer.getPixelRatio())) { renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); }
}
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  const t = now / 1000;
  resize();
  const fresh = dataAt && Date.now() - dataAt < 4000;
  // smoothed machine value → target height → flight model (eases, limits, pitch)
  const v = fresh ? smoothV : 0;
  alt = altitudeFrom(v);
  const kmh = fresh ? smoothKmh : 0;
  const speedFrac = Math.min(1, kmh / 14);
  speedU += (kmh * 9 - speedU) * Math.min(1, dt * 1.5);
  z -= speedU * dt;
  flight.step(alt * cfg.maxalt, dt, Math.max(6, speedU));
  const altY_ = GROUND_Y + flight.alt;
  altY = altY_;
  const wantY = altY;
  // the faster, the brighter and the wider the view; flame follows the speed
  renderer.toneMappingExposure += (0.8 + speedFrac * 0.65 - renderer.toneMappingExposure) * Math.min(1, dt * 2);
  const fov = 58 + speedFrac * 22;
  if (Math.abs(camera.fov - fov) > 0.1) { camera.fov += (fov - camera.fov) * Math.min(1, dt * 2); camera.updateProjectionMatrix(); }
  jet.userData.throttle = speedU > 0.5 ? speedFrac : 0;
  const onGround = flight.alt < 0.3;
  jet.position.set(0, altY, z);
  jet.userData.pitch = flight.pitch;
  jet.userData.grounded = onGround;
  jetA.animate(jet, t, dt, 'fly');
  jet.userData.flame.visible = speedU > 0.5;
  jet.userData.core.visible = speedU > 0.5;
  shadow.position.set(0, 0.1, z + 1);
  shadow.material.opacity = Math.max(0.05, 0.45 - (altY / cfg.maxalt) * 0.4);
  shadow.scale.setScalar(Math.max(0.4, 1 - altY / (cfg.maxalt * 1.5)));

  // wind streaks
  streaks.material.opacity = Math.max(0, speedFrac - 0.2) * 0.8;
  for (let i = 0; i < streakN; i++) {
    const sd = seeds[i]; sd.z -= speedU * dt * 1.4; if (sd.z < 0) sd.z += 120;
    const zz = z - sd.z + 25, len = 3 + speedFrac * 18;
    streakPos.set([sd.x, altY + sd.y, zz, sd.x, altY + sd.y, zz + len], i * 6);
  }
  streakGeo.attributes.position.needsUpdate = true;

  // recycle the world around the plane
  for (const g of tiles) if (g.position.z - TILE / 2 > z + 60) g.position.z -= TILE * 2;
  for (const p of props) if (p.position.z > z + 40) p.position.z -= 950;
  for (const c of clouds) if (c.position.z > z + 40) c.position.z -= 950;

  // chase camera, rising with the plane
  camY += (altY + 7 - camY) * Math.min(1, dt * 2);
  camera.position.set(0, camY, z + 22);
  camera.lookAt(0, altY * 0.85 + 1, z - 30);
  renderer.render(scene, camera);

  // HUD
  $('v-speed').textContent = fresh ? smoothKmh.toFixed(1) : '–';
  $('v-raw').textContent = fresh && data.speedKmh != null ? `raw ${data.speedKmh.toFixed(1)}` : '';
  $('v-cad').textContent = fresh && data.cadence != null ? Math.round(data.cadence) : '–';
  $('v-alt').textContent = Math.round((altY - GROUND_Y));
  $('v-state').textContent = !machine ? 'CONNECT A MACHINE OR THE SIMULATOR' : !fresh ? 'WAITING FOR MACHINE DATA…'
    : onGround ? (v != null && v > 0 ? `ROLLING – TAKE OFF AT ${cfg.to} ${cfg.src === 'speedKmh' ? 'km/h' : ''}` : 'ON THE RUNWAY – START PEDALLING')
    : alt >= 0.99 ? 'FULL ALTITUDE' : 'FLYING';
  if (machine) {
    const age = dataAt ? ((Date.now() - dataAt) / 1000).toFixed(1) : '–';
    $('raw').textContent = `${rateHz} updates/s · raw · speed ${data.speedKmh != null ? data.speedKmh.toFixed(2) : '–'} · cadence ${data.cadence ?? '–'} · watts ${data.powerW ?? '–'} · level ${data.resistance ?? '–'} · data ${age}s ago`;
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
