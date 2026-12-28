// Villain dogfights on the easy stretches. Pure logic – unit-tested.
//
// On a steady, easy part of the workout (a glide, cruise or easy descent in the
// open, long enough), two villain ships catch up from behind and sit on your tail.
//   • Keep ABOVE the minimum speed: drop below it and they open fire. Every hit
//     damages the ship and costs points. Damage stays for the whole flight.
//   • Push UP to the attack speed and hold it for a moment: the ship pulls a
//     loop, comes out behind them, and the cannons take both of them down.
//   • A heart of clouds appears ahead; fly through it to repair the ship and
//     win points back.
// If the easy part ends while they're still on your tail, they break off.
//
// Speeds are set from your own recent pace when they arrive, like the canyons.

const half = (v) => Math.round(v * 2) / 2;

/** Easy open stretches of a flight plan where villains can show up. */
export function plateausFor(plan, hazards = [], { minS = 40 } = {}) {
  const busy = (s) => hazards.some((h) => h.index === s.index);
  const span = Math.max(1, plan.maxLevel - plan.minLevel);
  return plan.segs.filter((s, i) => i > 0 && i < plan.segs.length - 1 && !busy(s) && s.duration >= minS
    && (s.phase === 'glide' || ((s.phase === 'cruise' || s.phase === 'descend') && (s.level - plan.minLevel) / span <= 0.5)))
    .map((s) => ({ index: s.index, start: s.start, end: s.end }));
}

/** The two speeds of an encounter, from your average pace (km/h). */
export function dogfightSpeeds(avgKmh, { floor = 2 } = {}) {
  const a = Math.max(floor + 0.5, avgKmh || 0);
  const minK = half(Math.max(floor, a * 0.85));
  const attackK = half(Math.max(minK + 2, a + 1.5));
  return { minK, attackK };
}

export class Dogfight {
  constructor({ approachS = 4, fireEveryS = 1.1, firstShotS = 1.2, damage = 8, hitPts = 10, attackHoldS = 1.5, loopS = 2.8, shootS = 1.2, killPts = 100, healPts = 50 } = {}) {
    Object.assign(this, { approachS, fireEveryS, firstShotS, damage, hitPts, attackHoldS, loopS, shootS, killPts, healPts });
    this.hull = 100;     // carries over the whole flight
    this.points = 0;
    this.kills = 0;
    this.reset();
  }

  /** Back to calm, hull and points kept (after a jump, or when stopping). */
  reset() { this.state = 'idle'; this.t = 0; this.hold = 0; this.firing = false; this.fireT = 0; this.minK = null; this.attackK = null; }
  /** A new flight: fresh ship, no points. */
  newFlight() { this.hull = 100; this.points = 0; this.kills = 0; this.reset(); }

  get active() { return this.state !== 'idle'; }
  /** They're behind you and you can still lose them by running out of easy time. */
  get tailing() { return this.state === 'approach' || this.state === 'tail'; }

  start({ minK, attackK }) {
    if (this.active) return [];
    Object.assign(this, { state: 'approach', t: 0, hold: 0, firing: false, fireT: 0, minK, attackK });
    return ['approach'];
  }

  /** The easy stretch is over: if they're still behind you, they break off. */
  abort() {
    if (!this.tailing) return [];
    this.reset();
    return ['gone'];
  }

  /** You flew through the heart. */
  passHeart() {
    if (this.state !== 'heart') return [];
    const was = this.hull;
    this.hull = 100; this.points += this.healPts;
    this.reset();
    return was < 100 ? ['heal', 'repaired'] : ['heal'];
  }

  step(dt, { kmh }) {
    const out = [];
    if (!this.active) return out;
    this.t += dt;
    if (this.state === 'approach' && this.t >= this.approachS) { this.state = 'tail'; this.t = 0; out.push('tail'); }
    else if (this.state === 'tail') {
      const slow = kmh < this.minK;
      if (slow && !this.firing) { this.firing = true; this.fireT = this.firstShotS; out.push('firing'); }
      if (!slow && this.firing) { this.firing = false; out.push('ceasefire'); }
      if (this.firing) {
        this.fireT -= dt;
        if (this.fireT <= 0) {
          this.fireT += this.fireEveryS;
          const before = this.hull;
          this.hull = Math.max(0, this.hull - this.damage);
          this.points -= this.hitPts;
          out.push('hit');
          if (before > 25 && this.hull <= 25) out.push('critical');
        }
      }
      this.hold = kmh >= this.attackK ? this.hold + dt : 0;
      if (this.hold >= this.attackHoldS) { this.state = 'loop'; this.t = 0; this.firing = false; out.push('loop'); }
    } else if (this.state === 'loop' && this.t >= this.loopS) { this.state = 'shoot'; this.t = 0; out.push('shoot'); }
    else if (this.state === 'shoot' && this.t >= this.shootS) {
      this.state = 'heart'; this.t = 0; this.points += this.killPts; this.kills += 1;
      out.push('kill');
    } else if (this.state === 'heart' && this.t >= 15) { this.reset(); out.push('missed'); }   // safety: the heart never got reached
    return out;
  }
}
