// Flight Lab: the plane and the background only, to tune the core feeling.
// The plane's altitude is locked to a machine value (speed by default):
//   below "take off at" → on the runway; at "full altitude at" → max height.
// Everything is shown on screen so the real machine data can be checked.

import { pickAndConnect } from '../../src/ble/connect.js?v=51';
import { SimulatedMachine } from '../../src/ble/simulator.js?v=51';
import { describeError } from '../../src/errors.js?v=51';
import { THREE, PAL } from '../assets/kit.js?v=51';
import { AIRCRAFT } from '../assets/aircraft.js?v=51';
import { VALLEY } from '../assets/valley.js?v=51';

const $ = (id) => document.getElementById(id);
const log = (m) => { $('log').textContent = `${new Date().toLocaleTimeString()} ${m}\n${$('log').textContent}`.slice(0, 5000); };

// ---------- settings (remembered) ----------
const DEFAULTS = { src: 'speedKmh', to: 1.5, full: 10, maxalt: 120 };
const load = () => { try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem('flight-lab') || '{}') }; } catch { return { ...DEFAULTS }; } };
const cfg = load();
const save = () => { try { localStorage.setItem('flight-lab', JSON.stringify(cfg)); } catch { /* ignore */ } };
const RANGES = { speedKmh: { to: [0.2, 10, 0.1, 1.5], full: [2, 40, 0.5, 10] }, cadence: { to: [1, 60, 1, 10], full: [10, 200, 1, 60] }, powerW: { to: [1, 100, 1, 10], full: [20, 400, 5, 150] } };
function bindSettings() {
  $('src').value = cfg.src;
  const r = RANGES[cfg.src];
  for (const k of ['to', 'full']) Object.assign($(k), { min: r[k][0], max: r[k][1], step: r[k][2] });
  $('to').value = cfg.to; $('full').value = cfg.full; $('maxalt').value = cfg.maxalt;
  const unit = { speedKmh: 'km/h', cadence: '', powerW: 'W' }[cfg.src];
  $('to-v').textContent = `${cfg.to} ${unit}`; $('full-v').textContent = `${cfg.full} ${unit}`; $('maxalt-v').textContent = `${cfg.maxalt} m`;
}
$('src').onchange = (e) => { cfg.src = e.target.value; cfg.to = RANGES[cfg.src].to[3]; cfg.full = RANGES[cfg.src].full[3]; save(); bindSettings(); };
for (const k of ['to', 'full', 'maxalt']) $(k).oninput = (e) => { cfg[k] = Number(e.target.value); if (cfg.full <= cfg.to) cfg.full = cfg.to + 1; save(); bindSettings(); };
bindSettings();

// ---------- machine ----------
let machine = null, data = {}, dataAt = 0, level = null;
async function use(m, connected) {
  m.addEventListener('data', (e) => { data = { ...data, ...e.detail }; dataAt = Date.now(); });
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
const groundMat = new THREE.MeshLambertMaterial({ color: PAL.grass, flatShading: true });
const riverMat = new THREE.MeshLambertMaterial({ color: PAL.water, flatShading: true });
const tiles = [0, 1].map((i) => {
  const g = new THREE.Group();
  const geo = new THREE.PlaneGeometry(800, TILE, 16, 12); geo.rotateX(-Math.PI / 2);
  const p = geo.attributes.position;
  for (let k = 0; k < p.count; k++) { const x = p.getX(k); p.setY(k, Math.abs(x) > 60 ? ((Math.sin(k * 12.9) + 1) * 4 + (Math.abs(x) - 60) * 0.12) : -0.3); }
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
for (let i = 0; i < 60; i++) {
  const id = kinds[i % kinds.length];
  const { obj } = asset(id);
  const side = i % 2 ? 1 : -1;
  const far = id === 'mountain' ? 140 + Math.random() * 120 : 18 + Math.random() * 90;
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
  const v = fresh ? data[cfg.src] : null;
  const target = altitudeFrom(v);
  alt += (target - alt) * Math.min(1, dt * 1.2);                  // smooth, but follows the machine
  // forward speed = machine speed (km/h → world units/s, exaggerated for feel)
  const kmh = fresh ? (data.speedKmh ?? 0) : 0;
  speedU += (kmh * 4 - speedU) * Math.min(1, dt * 2);
  z -= speedU * dt;

  const wantY = GROUND_Y + alt * cfg.maxalt;
  altY += (wantY - altY) * Math.min(1, dt * 2);
  const onGround = altY < GROUND_Y + 0.5;
  jet.position.set(0, altY, z);
  jetA.animate(jet, t, dt, onGround ? 'fly' : wantY > altY + 2 ? 'climb' : wantY < altY - 2 ? 'dive' : 'fly');
  if (onGround) jet.userData.body.position.y = 0;                 // no bobbing on the runway
  jet.userData.flame.visible = speedU > 0.5;
  shadow.position.set(0, 0.1, z + 1);
  shadow.material.opacity = Math.max(0.05, 0.45 - (altY / cfg.maxalt) * 0.4);
  shadow.scale.setScalar(Math.max(0.4, 1 - altY / (cfg.maxalt * 1.5)));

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
  $('v-speed').textContent = fresh && data.speedKmh != null ? data.speedKmh.toFixed(1) : '–';
  $('v-cad').textContent = fresh && data.cadence != null ? Math.round(data.cadence) : '–';
  $('v-alt').textContent = Math.round((altY - GROUND_Y));
  $('v-state').textContent = !machine ? 'CONNECT A MACHINE OR THE SIMULATOR' : !fresh ? 'WAITING FOR MACHINE DATA…'
    : onGround ? (v != null && v > 0 ? `ROLLING – TAKE OFF AT ${cfg.to} ${cfg.src === 'speedKmh' ? 'km/h' : ''}` : 'ON THE RUNWAY – START PEDALLING')
    : alt >= 0.99 ? 'FULL ALTITUDE' : 'FLYING';
  if (machine) {
    const age = dataAt ? ((Date.now() - dataAt) / 1000).toFixed(1) : '–';
    $('raw').textContent = `raw · speed ${data.speedKmh != null ? data.speedKmh.toFixed(2) : '–'} · cadence ${data.cadence ?? '–'} · watts ${data.powerW ?? '–'} · level ${data.resistance ?? '–'} · data ${age}s ago`;
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
