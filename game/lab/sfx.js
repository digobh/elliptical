// Sound effects, synthesised with Web Audio (no files to download).
// Browsers only allow sound after a tap: call unlock() from a tap handler
// (it is also hooked to the first touch/click on the page).
//
//   whoosh   something passes close by (panned left/right, louder when closer)
//   laser    our cannons (blue) / the villains' (red, lower)
//   hit      we take a hit: crunch + thud
//   boom     big explosion: noise burst sweeping down + sub drop
//   heal     sparkly chime when flying through the heart
//   alarm    two-tone beep when the hull gets critical
//   roar     engines spool up for the loop

export class Sfx {
  constructor() {
    this.ctx = null; this.enabled = true; this.lastWhoosh = 0;
    const once = () => this.unlock();
    for (const ev of ['pointerdown', 'touchend', 'click', 'keydown']) addEventListener(ev, once, { passive: true });
  }

  unlock() {
    try {
      if (!this.ctx) {
        const AC = globalThis.AudioContext ?? globalThis.webkitAudioContext;
        if (!AC) return;
        this.ctx = new AC();
        this.out = this.ctx.createDynamicsCompressor();
        this.master = this.ctx.createGain(); this.master.gain.value = 0.8;
        this.master.connect(this.out); this.out.connect(this.ctx.destination);
        const len = this.ctx.sampleRate * 2;
        this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
        const d = this.noise.getChannelData(0);
        for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      }
      if (this.ctx.state === 'suspended') this.ctx.resume();
    } catch { /* no audio – the game works without it */ }
  }

  get ready() { return this.enabled && this.ctx && this.ctx.state === 'running'; }

  _chain(pan = 0) {
    const g = this.ctx.createGain();
    let node = g;
    if (this.ctx.createStereoPanner) { const p = this.ctx.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, pan)); g.connect(p); node = p; }
    node.connect(this.master);
    return g;
  }
  _noise(dur) { const s = this.ctx.createBufferSource(); s.buffer = this.noise; s.loop = true; s.loopEnd = 2; return s; }

  /** Something passes close. pan −1 (left) … 1 (right); near 0…1; kind changes the colour. */
  whoosh({ pan = 0, near = 1, speed = 1, kind = 'rock' } = {}) {
    if (!this.ready) return;
    const now = this.ctx.currentTime;
    if (now - this.lastWhoosh < 0.12) return;
    this.lastWhoosh = now;
    const soft = kind === 'cloud', bird = kind === 'bird' || kind === 'eagle';
    const dur = soft ? 1.1 : 0.45 + (1 - near) * 0.35;
    const vol = Math.min(1, (0.25 + near * 0.75) * (0.5 + speed * 0.5)) * (soft ? 0.35 : bird ? 0.5 : 0.7);
    const src = this._noise();
    const bp = this.ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = soft ? 0.6 : 1.4;
    const f0 = soft ? 700 : 2400, f1 = soft ? 250 : 380;
    bp.frequency.setValueAtTime(f0, now); bp.frequency.exponentialRampToValueAtTime(f1, now + dur);
    const g = this._chain(pan);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(vol, now + dur * 0.4);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    src.connect(bp); bp.connect(g);
    src.start(now); src.stop(now + dur + 0.05);
    if (bird) {   // a few wing flaps
      for (let i = 0; i < 4; i++) {
        const s = this._noise(), lp = this.ctx.createBiquadFilter(), gg = this._chain(pan);
        lp.type = 'lowpass'; lp.frequency.value = 900;
        const at = now + 0.05 + i * 0.13;
        gg.gain.setValueAtTime(0.0001, at); gg.gain.exponentialRampToValueAtTime(vol * 0.6, at + 0.02); gg.gain.exponentialRampToValueAtTime(0.0001, at + 0.09);
        s.connect(lp); lp.connect(gg); s.start(at); s.stop(at + 0.1);
      }
    }
  }

  laser({ pan = 0, enemy = false } = {}) {
    if (!this.ready) return;
    const now = this.ctx.currentTime, o = this.ctx.createOscillator(), g = this._chain(pan);
    o.type = enemy ? 'sawtooth' : 'square';
    o.frequency.setValueAtTime(enemy ? 900 : 1800, now);
    o.frequency.exponentialRampToValueAtTime(enemy ? 140 : 300, now + 0.18);
    g.gain.setValueAtTime(enemy ? 0.16 : 0.12, now); g.gain.exponentialRampToValueAtTime(0.0001, now + 0.2);
    o.connect(g); o.start(now); o.stop(now + 0.22);
  }

  hit() {
    if (!this.ready) return;
    const now = this.ctx.currentTime;
    const s = this._noise(), lp = this.ctx.createBiquadFilter(), g = this._chain(0);
    lp.type = 'lowpass'; lp.frequency.setValueAtTime(3000, now); lp.frequency.exponentialRampToValueAtTime(200, now + 0.3);
    g.gain.setValueAtTime(0.7, now); g.gain.exponentialRampToValueAtTime(0.0001, now + 0.35);
    s.connect(lp); lp.connect(g); s.start(now); s.stop(now + 0.4);
    const o = this.ctx.createOscillator(), og = this._chain(0);
    o.frequency.setValueAtTime(120, now); o.frequency.exponentialRampToValueAtTime(40, now + 0.25);
    og.gain.setValueAtTime(0.6, now); og.gain.exponentialRampToValueAtTime(0.0001, now + 0.3);
    o.connect(og); o.start(now); o.stop(now + 0.32);
  }

  boom({ pan = 0, big = true } = {}) {
    if (!this.ready) return;
    const now = this.ctx.currentTime, dur = big ? 2.4 : 1;
    const s = this._noise(), lp = this.ctx.createBiquadFilter(), g = this._chain(pan);
    lp.type = 'lowpass'; lp.frequency.setValueAtTime(4000, now); lp.frequency.exponentialRampToValueAtTime(90, now + dur);
    g.gain.setValueAtTime(0.0001, now); g.gain.exponentialRampToValueAtTime(1, now + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    s.connect(lp); lp.connect(g); s.start(now); s.stop(now + dur + 0.05);
    const o = this.ctx.createOscillator(), og = this._chain(0);
    o.type = 'sine'; o.frequency.setValueAtTime(90, now); o.frequency.exponentialRampToValueAtTime(25, now + 1.2);
    og.gain.setValueAtTime(0.9, now); og.gain.exponentialRampToValueAtTime(0.0001, now + 1.4);
    o.connect(og); o.start(now); o.stop(now + 1.5);
  }

  /** A wreck hits the ground in the distance: a duller, lower thump. */
  thump(pan = 0) {
    if (!this.ready) return;
    const now = this.ctx.currentTime, o = this.ctx.createOscillator(), g = this._chain(pan);
    o.frequency.setValueAtTime(70, now); o.frequency.exponentialRampToValueAtTime(30, now + 0.6);
    g.gain.setValueAtTime(0.5, now); g.gain.exponentialRampToValueAtTime(0.0001, now + 0.7);
    o.connect(g); o.start(now); o.stop(now + 0.75);
    const s = this._noise(), lp = this.ctx.createBiquadFilter(), sg = this._chain(pan);
    lp.type = 'lowpass'; lp.frequency.value = 500;
    sg.gain.setValueAtTime(0.35, now); sg.gain.exponentialRampToValueAtTime(0.0001, now + 0.9);
    s.connect(lp); lp.connect(sg); s.start(now); s.stop(now + 1);
  }

  heal() {
    if (!this.ready) return;
    const now = this.ctx.currentTime;
    [523, 659, 784, 1047, 1319].forEach((f, i) => {
      const o = this.ctx.createOscillator(), g = this._chain((i - 2) * 0.3), at = now + i * 0.08;
      o.type = 'triangle'; o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(0.25, at + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, at + 0.7);
      o.connect(g); o.start(at); o.stop(at + 0.75);
    });
  }

  alarm() {
    if (!this.ready) return;
    const now = this.ctx.currentTime;
    [0, 0.18, 0.36, 0.54].forEach((d, i) => {
      const o = this.ctx.createOscillator(), g = this._chain(0);
      o.type = 'square'; o.frequency.value = i % 2 ? 660 : 880;
      g.gain.setValueAtTime(0.08, now + d); g.gain.setValueAtTime(0.0001, now + d + 0.15);
      o.connect(g); o.start(now + d); o.stop(now + d + 0.16);
    });
  }

  roar() {
    if (!this.ready) return;
    const now = this.ctx.currentTime, dur = 2.6;
    const o = this.ctx.createOscillator(), g = this._chain(0), lp = this.ctx.createBiquadFilter();
    o.type = 'sawtooth'; o.frequency.setValueAtTime(70, now); o.frequency.exponentialRampToValueAtTime(220, now + dur * 0.5); o.frequency.exponentialRampToValueAtTime(90, now + dur);
    lp.type = 'lowpass'; lp.frequency.value = 900;
    g.gain.setValueAtTime(0.0001, now); g.gain.exponentialRampToValueAtTime(0.18, now + 0.3); g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    o.connect(lp); lp.connect(g); o.start(now); o.stop(now + dur);
    this.whoosh({ pan: 0, near: 1, speed: 1, kind: 'cloud' });
  }
}
