// What you see (and hear) of a dogfight: the villains, laser bolts, hits on our
// ship, the loop, the explosion, the wreck falling to the ground ahead of you,
// the heart of clouds – and the damage on our ship, which stays until repaired.
// The rules live in dogfight.js; lab.js passes its events here.

import { THREE } from '../assets/kit.js?v=70';
import { AIRCRAFT } from '../assets/aircraft.js?v=70';
import { puff, cloudHeart } from './world-life.js?v=70';

const RAIDER = AIRCRAFT.find((a) => a.id === 'raider');
const ease = (u) => (u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u));
const v3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const TAIL = (side) => v3(side * 4.2, 2.4, 6);      // sitting on our tail (between us and the camera)
const AHEAD = (side) => v3(side * 4, -0.5, -18);    // where they end up after our loop
const LOOP_R = 9;

export class DogfightView {
  constructor({ scene, sfx, jet }) {
    Object.assign(this, { scene, sfx, jet });
    this.villains = []; this.bolts = []; this.fx = []; this.wrecks = []; this.heart = null;
    this.loop = null; this.shoot = null; this.t = 0; this.shake = 0; this.hitFlash = 0; this.hull = 100; this.smokeAcc = 0;
    this.onHeart = null;    // called when we fly through the heart
    this.ship = v3();
    // damage you can see: scorch marks on the hull (more and more), smoke, sparks
    const body = jet.userData.body, sm = new THREE.MeshBasicMaterial({ color: 0x17120f });
    this.scorch = [[-1.8, 0.06, 0.7], [1.7, 0.06, 1.0], [0, 0.42, 0.3], [-1, 0.06, -0.4], [2.7, 0.06, 1.7], [0.45, 0.3, 1.6], [-2.8, 0.06, 1.8], [1, 0.06, -0.6], [-0.4, 0.3, -1.6], [2.2, 0.06, 0.4]]
      .map(([x, y, z], i) => {
        const m = new THREE.Mesh(new THREE.CircleGeometry(0.32 + (i % 3) * 0.12, 6), sm);
        m.rotation.x = -Math.PI / 2; m.position.set(x, y, z); m.visible = false; m.userData.orig = sm;
        body.add(m); return m;
      });
    this.light = new THREE.PointLight(0xffa040, 0, 160, 1.4); scene.add(this.light);
  }

  get busy() { return this.villains.length > 0 || this.wrecks.length > 0 || !!this.heart; }

  // ------------------------------------------------------------------ events
  event(e, df) {
    const S = this.sfx;
    if (e === 'approach') {
      for (const side of [-1, 1]) {
        const g = RAIDER.build(); g.scale.setScalar(0.85);
        this.scene.add(g);
        this.villains.push({ g, side, rel: v3(side * 20, 12, 75), from: v3(side * 20, 12, 75), state: 'fly', t: 0, mode: 'approach', fireN: 0 });
      }
    }
    if (e === 'tail') for (const v of this.villains) { v.mode = 'tail'; S?.whoosh({ pan: v.side * 0.8, near: 1, speed: 1, kind: 'rock' }); }
    if (e === 'hit') {
      const v = this.villains[this.fireN = ((this.fireN ?? 0) + 1) % Math.max(1, this.villains.length)];
      if (v) {
        S?.laser({ pan: v.side * 0.6, enemy: true });
        this._bolt(v.rel.clone().add(v3(0, 0, -2.4)), v3((Math.random() - 0.5) * 1.2, 0.2, 0), true, () => this._hitUs(df.hull));
      }
    }
    if (e === 'loop') {
      this.loop = { u: 0, dur: df.loopS };
      for (const v of this.villains) { v.mode = 'overshoot'; v.from = v.rel.clone(); v.t = 0; v.dur = df.loopS; v.state = 'chase'; }
      S?.roar();
    }
    if (e === 'shoot') this.shoot = { t: 0, dur: df.shootS, n: 0 };
    if (e === 'kill') this._kill();
    if (e === 'gone') for (const v of this.villains) { v.mode = 'leave'; v.from = v.rel.clone(); v.t = 0; v.dur = 2.5; v.state = 'chase'; S?.whoosh({ pan: v.side, near: 0.6, kind: 'rock' }); }
    if (e === 'heal' || e === 'repaired') this.setDamage(df.hull, true);
    if (e === 'missed') this._dropHeart();
  }

  /** Jumped in the workout / stopped: clear the scene, keep the damage. */
  clear() {
    for (const v of this.villains) this.scene.remove(v.g);
    for (const b of this.bolts) this.scene.remove(b.m);
    for (const f of this.fx) this.scene.remove(f.o);
    for (const w of this.wrecks) { this.scene.remove(w.g); w.fire.forEach((p) => this.scene.remove(p)); }
    this._dropHeart();
    this.villains = []; this.bolts = []; this.fx = []; this.wrecks = []; this.loop = null; this.shoot = null;
    this.light.intensity = 0;
  }

  /** Damage you can see: scorch marks appear one by one; smoke and sparks once it's bad. */
  setDamage(hull, healed = false) {
    this.hull = hull;
    const n = Math.round(((100 - hull) / 100) * this.scorch.length);
    this.scorch.forEach((m, i) => { m.visible = i < n; });
    if (healed) for (let i = 0; i < 16; i++) {
      const p = puff(new THREE.Color().setHSL(0.5 + Math.random() * 0.4, 0.9, 0.7), 0.9, true);
      this._particle(p, this.ship.clone().add(v3((Math.random() - 0.5) * 6, (Math.random() - 0.5) * 3, (Math.random() - 0.5) * 6)), v3((Math.random() - 0.5) * 6, 3 + Math.random() * 4, (Math.random() - 0.5) * 6), { life: 1.2, s0: 1.2, s1: 0.2 });
    }
  }

  // ------------------------------------------------------------------ per frame
  /** ctx: { x, y, z (our ship), speedU (units/s), ground (y) }. Returns { loop, lookY, shake, flash }. */
  update(dt, t, ctx) {
    this.t = t;
    this.ship.set(ctx.x, ctx.y, ctx.z);
    const ship = this.ship;
    // our loop: a vertical circle in the moving frame, nose following the path
    let loop = null;
    if (this.loop) {
      const L = this.loop; L.u += dt / L.dur;
      const th = Math.PI * 2 * ease(L.u);
      loop = { y: LOOP_R * (1 - Math.cos(th)), z: -LOOP_R * Math.sin(th), pitch: th };
      if (L.u >= 1) this.loop = null;
    }
    // villains
    for (const v of this.villains) {
      v.t += dt;
      if (v.mode === 'approach') v.rel.lerpVectors(v.from, TAIL(v.side), ease(v.t / 4));
      else if (v.mode === 'tail') v.rel.copy(TAIL(v.side)).add(v3(Math.sin(t * 0.9 + v.side) * 1.4, Math.sin(t * 1.3 + v.side * 2) * 0.9, Math.sin(t * 0.7) * 1.5));
      else if (v.mode === 'overshoot') v.rel.lerpVectors(v.from, AHEAD(v.side), ease(v.t / v.dur));
      else if (v.mode === 'ahead') v.rel.copy(AHEAD(v.side)).add(v3(Math.sin(t * 3 + v.side) * 0.8, Math.sin(t * 2.2) * 0.5, 0));
      else if (v.mode === 'leave') v.rel.lerpVectors(v.from, v3(v.side * 50, 35, -160), ease(v.t / v.dur));
      if (v.mode === 'overshoot' && v.t >= v.dur) v.mode = 'ahead';
      v.g.position.copy(ship).add(v.rel);
      v.g.rotation.z = v.mode === 'leave' ? v.side * -0.9 : Math.sin(t * 1.1 + v.side) * 0.2;
      RAIDER.animate(v.g, t, dt, v.state);
    }
    this.villains = this.villains.filter((v) => { if (v.mode === 'leave' && v.t >= v.dur) { this.scene.remove(v.g); return false; } return true; });
    // our cannons
    if (this.shoot) {
      const S = this.shoot; S.t += dt;
      while (S.n < Math.floor(S.t / 0.14) && this.villains.length) {
        const v = this.villains[S.n % this.villains.length]; S.n++;
        this.sfx?.laser({ pan: v.side * 0.3 });
        this._bolt(v3(S.n % 2 ? -1 : 1, 0, -3), v.rel.clone().add(v3((Math.random() - 0.5) * 0.8, 0, 0)), false, () => this._sparks(v.g.position, 0xffd27a, 5));
      }
      if (S.t >= S.dur) this.shoot = null;
    }
    // bolts fly in our moving frame
    for (const b of this.bolts) {
      b.u += dt / b.dur;
      const p = b.from.clone().lerp(b.to, Math.min(1, b.u));
      b.m.position.copy(ship).add(p);
      b.m.lookAt(ship.clone().add(b.to));
    }
    this.bolts = this.bolts.filter((b) => { if (b.u >= 1) { this.scene.remove(b.m); b.done?.(); return false; } return true; });
    // explosions, smoke, sparks (world space)
    for (const f of this.fx) {
      f.t += dt; const k = f.t / f.life;
      f.o.position.addScaledVector(f.v, dt); f.v.multiplyScalar(1 - Math.min(1, dt * f.drag)); f.v.y += f.lift * dt;
      const s = f.s0 + (f.s1 - f.s0) * Math.sqrt(Math.min(1, k)); f.o.scale.set(s, s, 1);
      f.o.material.opacity = f.op * (1 - k);
    }
    this.fx = this.fx.filter((f) => { if (f.t >= f.life) { this.scene.remove(f.o); f.o.material.dispose(); return false; } return true; });
    this.light.intensity *= Math.max(0, 1 - dt * 3);
    // wrecks: keep their speed, fall, smoke, hit the ground ahead of us, burn, vanish once passed
    let lookY = null;
    for (const w of this.wrecks) {
      w.t += dt;
      if (!w.down) {
        // still faster than us: it pulls ahead while it falls, so it hits the ground in front of us
        w.v.y -= 14 * dt;
        w.rel *= 1 - dt * 0.12;
        w.v.z = -(ctx.speedU + w.rel);
        w.g.position.addScaledVector(w.v, dt);
        w.g.rotation.x += w.spin.x * dt; w.g.rotation.z += w.spin.z * dt;
        if ((w.smokeAcc += dt) > 0.035) { w.smokeAcc = 0; this._smoke(w.g.position, 0x2a2624, 3, 6); this._fire(w.g.position, 2.2); }
        if (w.g.position.y <= ctx.ground + 0.8) {
          w.down = true; w.g.position.y = ctx.ground + 0.6; w.g.rotation.set(0.25, w.g.rotation.y, w.side * 0.4);
          this.sfx?.thump(Math.max(-1, Math.min(1, (w.g.position.x - ship.x) / 30)));
          for (let i = 0; i < 10; i++) this._fire(w.g.position.clone().add(v3((Math.random() - 0.5) * 6, 0, (Math.random() - 0.5) * 6)), 5, 1.2);
          for (let i = 0; i < 6; i++) { const p = puff(0xffb060, 0.9, true); p.scale.set(3, 3, 1); w.fire.push(p); this.scene.add(p); }
        }
      } else {
        w.fire.forEach((p, i) => { p.position.copy(w.g.position).add(v3(Math.sin(i * 2.1) * 1.8, 1 + Math.abs(Math.sin(t * 7 + i)) * 2.5, Math.cos(i * 1.7) * 1.8)); const s = 2.5 + Math.sin(t * 11 + i) * 0.8; p.scale.set(s, s * 1.4, 1); });
        if ((w.smokeAcc += dt) > 0.12) { w.smokeAcc = 0; this._smoke(w.g.position.clone().add(v3(0, 2, 0)), 0x302a28, 4, 6, 4); }
      }
      if (w.down && !w.passed && w.g.position.z > ship.z) { w.passed = true; this.sfx?.whoosh({ pan: (w.g.position.x - ship.x) / 20, near: 0.8, kind: 'rock' }); }
      if (w.g.position.z < ship.z + 10 && w.g.position.z > ship.z - 260) lookY = w.g.position.y;
    }
    this.wrecks = this.wrecks.filter((w) => {
      if (w.g.position.z > ship.z + 30 || w.t > 25) { this.scene.remove(w.g); w.fire.forEach((p) => this.scene.remove(p)); return false; }
      return true;
    });
    // the heart: waits across our path at our height; flying through it repairs the ship
    if (this.heart) {
      const h = this.heart;
      if (!h.passed) {
        h.g.position.x += (ship.x - h.g.position.x) * Math.min(1, dt * 2);
        h.g.position.y += (ship.y + 3 - h.g.position.y) * Math.min(1, dt * 1.5);
        h.g.rotation.z = Math.sin(t * 1.5) * 0.06;
        const pulse = 1 + Math.sin(t * 4) * 0.05; h.g.scale.setScalar(pulse);
        if (ship.z < h.g.position.z) { h.passed = true; h.t = 0; this.onHeart?.(); }
      } else {
        h.t += dt;
        for (const p of h.g.children) { p.position.copy(p.userData.home).multiplyScalar(1 + h.t * 2.5); p.material.opacity = Math.max(0, 0.85 * (1 - h.t / 1.2)); }
        if (h.t > 1.2) this._dropHeart();
      }
    }
    // our damage: smoke trail and sparks
    if (this.hull < 90) {
      this.smokeAcc += dt * (4 + ((90 - this.hull) / 90) * 18);
      while (this.smokeAcc > 1) {
        this.smokeAcc -= 1;
        const dark = 0.55 - ((90 - this.hull) / 90) * 0.45;
        this._smoke(ship.clone().add(v3((Math.random() - 0.5) * 2.5, 0.2, 2.5)), new THREE.Color(dark, dark, dark).getHex(), 0.8, 3.2, 1.6, 0.7);
      }
      if (this.hull < 45 && Math.random() < dt * 6) this._sparks(ship.clone().add(v3((Math.random() - 0.5) * 5, 0.3, (Math.random() - 0.5) * 3)), 0xffc040, 3);
    }
    this.hitFlash = Math.max(0, this.hitFlash - dt);
    this.shake = Math.max(0, this.shake - dt * 1.5);
    return { loop, lookY, shake: this.shake, flash: this.hitFlash > 0 };
  }

  // ------------------------------------------------------------------ helpers
  _bolt(from, to, enemy, done) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.18, 2.6), new THREE.MeshBasicMaterial({ color: enemy ? 0xff3040 : 0x60f6ff }));
    this.scene.add(m);
    this.bolts.push({ m, from, to, u: 0, dur: enemy ? 0.2 : 0.22, done });
  }
  _hitUs(hull) {
    this.sfx?.hit();
    this.hitFlash = 0.45; this.shake = Math.min(1, this.shake + 0.5);
    this._sparks(this.ship.clone().add(v3((Math.random() - 0.5) * 3, 0.5, 0)), 0xffa040, 10);
    this._smoke(this.ship.clone().add(v3(0, 0.5, 1)), 0x333333, 1.5, 4, 1.2);
    this.setDamage(hull);
  }
  _kill() {
    this.light.position.copy(this.ship).add(v3(0, 4, -20)); this.light.intensity = 500;
    this.shake = 1;
    this.villains.forEach((v, i) => {
      const at = v.g.position.clone();
      this.sfx?.boom({ pan: v.side * 0.5 });
      this._explosion(at, i * 0.12);
      // the wreck keeps flying fast, so it falls ahead of us, not behind
      v.state = 'wreck';
      this.wrecks.push({ g: v.g, side: v.side, rel: 26, v: v3(v.side * 2.5, 4, 0), spin: v3(2 + Math.random() * 2, 0, v.side * (3 + Math.random() * 2)), t: 0, down: false, smokeAcc: 0, fire: [] });
    });
    this.villains = [];
    setTimeout(() => this._spawnHeart(), 900);
  }
  _spawnHeart() {
    this._dropHeart();
    const g = cloudHeart(13);
    g.position.set(this.ship.x, this.ship.y + 3, this.ship.z - 230);
    this.scene.add(g);
    this.heart = { g, passed: false, t: 0 };
  }
  _dropHeart() { if (this.heart) { this.scene.remove(this.heart.g); this.heart.g.children.forEach((p) => p.material.dispose()); this.heart = null; } }
  _particle(o, pos, v, { life = 1, s0 = 1, s1 = 3, op = 0.9, drag = 1, lift = 0 } = {}) {
    o.position.copy(pos); o.scale.set(s0, s0, 1); this.scene.add(o);
    this.fx.push({ o, v, t: 0, life, s0, s1, op, drag, lift });
  }
  _smoke(pos, col, s0, s1, life = 3, op = 0.75) {
    this._particle(puff(col, op), pos.clone(), v3((Math.random() - 0.5) * 1.5, 1 + Math.random(), (Math.random() - 0.5) * 1.5), { life, s0, s1, op, drag: 0.5, lift: 0.6 });
  }
  _fire(pos, s = 2, life = 0.5) {
    const c = new THREE.Color().setHSL(0.03 + Math.random() * 0.1, 1, 0.55);
    this._particle(puff(c.getHex(), 0.95, true), pos.clone(), v3((Math.random() - 0.5) * 3, 2 + Math.random() * 3, (Math.random() - 0.5) * 3), { life, s0: s, s1: s * 0.3, op: 0.95, drag: 1 });
  }
  _sparks(pos, col, n) {
    for (let i = 0; i < n; i++) this._particle(puff(col, 1, true), pos.clone(), v3((Math.random() - 0.5) * 18, (Math.random() - 0.2) * 14, (Math.random() - 0.5) * 18), { life: 0.35 + Math.random() * 0.3, s0: 0.7, s1: 0.1, op: 1, drag: 2 });
  }
  _explosion(at, delay = 0) {
    const go = () => {
      // white flash, then a fireball that blooms and rolls into thick smoke
      this._particle(puff(0xfff2c0, 0.8, true), at, v3(), { life: 0.25, s0: 5, s1: 16, op: 0.8 });
      for (let i = 0; i < 14; i++) {
        const c = new THREE.Color().setHSL(0.02 + Math.random() * 0.12, 1, 0.5 + Math.random() * 0.2);
        const dir = v3(Math.random() - 0.5, Math.random() - 0.3, Math.random() - 0.5).normalize();
        this._particle(puff(c.getHex(), 1, true), at.clone().addScaledVector(dir, 1.5), dir.multiplyScalar(10 + Math.random() * 14), { life: 0.8 + Math.random() * 0.6, s0: 3, s1: 8 + Math.random() * 5, op: 0.9, drag: 2.5 });
      }
      for (let i = 0; i < 10; i++) {
        const dir = v3(Math.random() - 0.5, Math.random() * 0.6, Math.random() - 0.5).normalize();
        this._particle(puff(0x2b2522, 0.8), at.clone(), dir.multiplyScalar(5 + Math.random() * 6), { life: 3 + Math.random() * 1.5, s0: 4, s1: 16, op: 0.8, drag: 0.8, lift: 1 });
      }
      this._sparks(at, 0xffe08a, 24);
      // a few chunks of hull flying off
      for (let i = 0; i < 7; i++) {
        const m = new THREE.Mesh(new THREE.TetrahedronGeometry(0.3 + Math.random() * 0.4), new THREE.MeshLambertMaterial({ color: i % 2 ? 0x24222a : 0x8a1a2a, flatShading: true, transparent: true }));
        const f = { o: m, v: v3((Math.random() - 0.5) * 30, 8 + Math.random() * 14, (Math.random() - 0.5) * 30 - 30), t: 0, life: 2.5, s0: 1, s1: 1, op: 1, drag: 0.2, lift: -22 };
        m.position.copy(at); this.scene.add(m); this.fx.push(f);
      }
    };
    if (delay) setTimeout(go, delay * 1000); else go();
  }
}
