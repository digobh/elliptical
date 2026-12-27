// Canyons and caves: narrow passages where your speed has to stay in a window.
// Pure logic – unit-tested.
//
//   CANYON  rock walls and a jagged rocky floor: slow down too much and you
//           sink into the rocks. Keep ABOVE a speed.
//   CAVE    floor AND ceiling: too slow hits the floor, too fast the ceiling.
//           Keep your speed INSIDE a window.
//
// The window is set 10 s before the entrance, around the height you're flying
// at then – so "hold your pace while the resistance goes up" is the challenge.
// Width depends on the difficulty. Leaving the window gives a warning; staying
// out for over a second is a crash: the ship explodes and respawns in the middle
// of the passage, protected for a few seconds.

/** Half-width of the safe height window (m), per difficulty. */
export const BANDS = {
  canyon: { beginner: 40, intermediate: 30, advanced: 22 },
  cave: { beginner: 30, intermediate: 22, advanced: 16 },
};

/** What a workout segment becomes: 'open' | 'canyon' | 'cave'. */
export function featureFor(seg, plan) {
  if (seg.kind !== 'work' || !['climb', 'cruise', 'descend'].includes(seg.phase)) return 'open';
  const span = Math.max(1, plan.maxLevel - plan.minLevel);
  const hard = (seg.level - plan.minLevel) / span;
  if (seg.phase === 'descend') return hard >= 0.5 ? 'canyon' : 'open';
  return hard > 0.8 ? 'cave' : 'canyon';
}

/** The passages of a flight plan, in workout time. */
export function hazardsFor(plan) {
  return plan.segs.map((s) => ({ type: featureFor(s, plan), start: s.start, end: s.end, index: s.index, band: null }))
    .filter((h) => h.type !== 'open');
}

/** Safe heights {lo, hi} for a passage, built around the current height. */
export function bandFor(type, alt, { difficulty = 'intermediate', minAlt = 15, maxAlt = 120 } = {}) {
  const half = (BANDS[type] ?? BANDS.canyon)[difficulty] ?? BANDS[type].intermediate;
  if (type === 'canyon') return { lo: Math.round(Math.max(minAlt + 5, Math.min(maxAlt - 20, alt - half))), hi: Infinity };
  const c = Math.max(minAlt + half + 3, Math.min(maxAlt - half - 3, alt));
  return { lo: Math.round(c - half), hi: Math.round(c + half) };
}

export class HazardMonitor {
  constructor({ graceS = 2.5, crashAfterS = 1, shieldS = 3, respawnS = 1.6 } = {}) {
    Object.assign(this, { graceS, crashAfterS, shieldS, respawnS });
    this.band = null;          // current passage's band, null when in the open
    this.inFor = 0; this.outFor = 0; this.shield = 0; this.exploding = 0;
    this.status = 'open';      // 'open' | 'ok' | 'low' | 'high' | 'crashed'
    this.crashes = 0; this.cleared = 0; this.runCrashes = 0;
  }

  /**
   * band: the passage you're in ({lo, hi, type}) or null. alt: height (m).
   * moving: false while you're stopped (no crash checks then).
   * Returns events: 'enter' | 'low' | 'high' | 'ok' | 'crash' | 'respawn' | 'clear' | 'clean'
   */
  step(dt, { band, alt, moving = true }) {
    const ev = [];
    if (band && !this.band) { this.inFor = 0; this.outFor = 0; this.runCrashes = 0; this.status = 'ok'; ev.push('enter'); }
    if (!band && this.band) { this.cleared++; ev.push('clear'); if (!this.runCrashes) ev.push('clean'); this.status = 'open'; }
    this.band = band;
    if (this.exploding > 0) {
      this.exploding -= dt;
      if (this.exploding <= 0) { this.shield = this.shieldS; ev.push('respawn'); this.status = band ? 'ok' : 'open'; }
      return ev;
    }
    this.shield = Math.max(0, this.shield - dt);
    if (!band) return ev;
    this.inFor += dt;
    const side = alt < band.lo ? 'low' : alt > band.hi ? 'high' : 'ok';
    if (side !== this.status && this.status !== 'crashed') ev.push(side);
    this.status = side;
    const safe = this.inFor < this.graceS || this.shield > 0 || !moving;
    this.outFor = side !== 'ok' && !safe ? this.outFor + dt : 0;
    if (this.outFor > this.crashAfterS) {
      this.crashes++; this.runCrashes++; this.outFor = 0; this.exploding = this.respawnS; this.status = 'crashed';
      ev.push('crash');
    }
    return ev;
  }

  /** Height to put the ship back at after a crash. */
  respawnAlt() { const b = this.band; return b ? (Number.isFinite(b.hi) ? (b.lo + b.hi) / 2 : b.lo + 20) : null; }
}
