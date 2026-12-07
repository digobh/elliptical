// Asset viewer: review each low-poly asset on its own (rotate, zoom, trigger states),
// or all of them together to judge the overall style.
import { THREE, PAL } from '../assets/kit.js?v=51';
import { ASSETS } from '../assets/index.js?v=51';

const $ = (id) => document.getElementById(id);
const canvas = $('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
renderer.shadowMap.enabled = true;
const scene = new THREE.Scene();
scene.background = new THREE.Color(PAL.sky);
scene.fog = new THREE.Fog(PAL.sky, 120, 260);
const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 1000);
scene.add(new THREE.HemisphereLight(0xffffff, 0x8a7a5a, 1.1));
const sun = new THREE.DirectionalLight(0xfff2dd, 1.6);
sun.position.set(-30, 50, 30);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
Object.assign(sun.shadow.camera, { left: -40, right: 40, top: 40, bottom: -40, near: 1, far: 150 });
scene.add(sun);
const ground = new THREE.Mesh(new THREE.CircleGeometry(60, 10), new THREE.MeshLambertMaterial({ color: PAL.grass, flatShading: true }));
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);

let current = [];          // [{ asset, obj }]
let state = null;
let yaw = 0.6, pitch = 0.35, dist = 12, spin = true;
const target = new THREE.Vector3();

function show(list) {
  for (const c of current) scene.remove(c.obj);
  current = list.map((asset, i) => {
    const obj = asset.build();
    obj.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    scene.add(obj);
    return { asset, obj };
  });
  // lay out several assets in a row, scaled to a similar size
  if (current.length > 1) {
    const cols = 6, gap = 9;
    current.forEach(({ asset, obj }, i) => {
      obj.scale.setScalar(6 / asset.size);
      const air = asset.category === 'Hero' || asset.category.startsWith('Enemies');
      obj.position.set((i % cols) * gap, air ? 2 : 0, Math.floor(i / cols) * gap);
    });
    const rows = Math.ceil(current.length / cols);
    target.set(((cols - 1) * gap) / 2, 1, ((rows - 1) * gap) / 2);
    dist = cols * gap * 1.05;
    pitch = 0.75;
  } else {
    const a = current[0].asset;
    const box = new THREE.Box3().setFromObject(current[0].obj);
    const lift = Math.max(0, -box.min.y) + (a.category === 'Hero' || a.category.startsWith('Enemies') ? 3 : 0);
    current[0].obj.position.y = lift;
    target.set(0, lift + (box.min.y + box.max.y) / 2, 0);
    dist = a.size * 1.8;
  }
  state = list.length === 1 ? list[0].states[0] : null;
  renderStates();
  const one = list.length === 1 ? list[0] : null;
  $('a-name').textContent = one ? one.name : `All assets (${list.length})`;
  $('a-status').textContent = one ? one.status.toUpperCase() : '';
  $('a-status').className = one ? `badge ${one.status}` : '';
  $('a-note').textContent = one?.kenney ? 'Could be swapped for the Kenney Nature Kit version.' : '';
  if (one) history.replaceState(null, '', `#${one.id}`);
}

function renderStates() {
  const box = $('states');
  box.replaceChildren();
  if (current.length !== 1) return;
  for (const s of current[0].asset.states) {
    const b = document.createElement('button');
    b.textContent = s;
    b.className = s === state ? 'on' : '';
    b.onclick = () => { state = s; renderStates(); };
    box.append(b);
  }
}

function renderList() {
  const cats = [...new Set(ASSETS.map((a) => a.category))];
  $('list').replaceChildren(...cats.flatMap((cat) => {
    const h = document.createElement('div'); h.className = 'cat'; h.textContent = cat;
    const row = document.createElement('div'); row.className = 'items';
    for (const a of ASSETS.filter((x) => x.category === cat)) {
      const b = document.createElement('button');
      b.innerHTML = `${a.name}<span class="badge ${a.status}">${a.status === 'locked' ? '✓' : '·'}</span>`;
      b.onclick = () => { show([a]); window.scrollTo({ top: 0, behavior: 'smooth' }); };
      row.append(b);
    }
    return [h, row];
  }));
}

// orbit controls (drag to rotate, wheel/pinch to zoom)
const pointers = new Map();
let pinch = null;
canvas.addEventListener('pointerdown', (e) => { canvas.setPointerCapture(e.pointerId); pointers.set(e.pointerId, [e.clientX, e.clientY]); spin = false; $('spin').classList.remove('on'); });
canvas.addEventListener('pointermove', (e) => {
  if (!pointers.has(e.pointerId)) return;
  const [px, py] = pointers.get(e.pointerId);
  pointers.set(e.pointerId, [e.clientX, e.clientY]);
  if (pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
    if (pinch) dist = Math.max(2, Math.min(300, dist * (pinch / d)));
    pinch = d;
    return;
  }
  yaw -= (e.clientX - px) * 0.01;
  pitch = Math.max(-0.2, Math.min(1.3, pitch + (e.clientY - py) * 0.01));
});
const up = (e) => { pointers.delete(e.pointerId); if (pointers.size < 2) pinch = null; };
canvas.addEventListener('pointerup', up);
canvas.addEventListener('pointercancel', up);
canvas.addEventListener('wheel', (e) => { e.preventDefault(); dist = Math.max(2, Math.min(300, dist * (1 + Math.sign(e.deltaY) * 0.1))); }, { passive: false });

$('spin').onclick = () => { spin = !spin; $('spin').classList.toggle('on', spin); };
$('ground').onclick = () => { ground.visible = !ground.visible; $('ground').classList.toggle('on', ground.visible); };
$('all').onclick = () => show(ASSETS);

function resize() {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (canvas.width !== Math.round(w * renderer.getPixelRatio())) { renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); }
}

let last = performance.now();
function loop(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  const t = now / 1000;
  resize();
  if (spin) yaw += dt * 0.4;
  camera.position.set(target.x + Math.sin(yaw) * Math.cos(pitch) * dist, target.y + Math.sin(pitch) * dist, target.z + Math.cos(yaw) * Math.cos(pitch) * dist);
  camera.lookAt(target);
  for (const { asset, obj } of current) asset.animate?.(obj, t, dt, current.length === 1 ? state : asset.states[0]);
  renderer.render(scene, camera);
  requestAnimationFrame(loop);
}

window.addEventListener('hashchange', () => { const a = ASSETS.find((x) => x.id === location.hash.slice(1)); if (a && (current.length !== 1 || current[0].asset !== a)) show([a]); });
renderList();
const fromHash = ASSETS.find((a) => a.id === location.hash.slice(1));
show([fromHash ?? ASSETS[0]]);
requestAnimationFrame(loop);
