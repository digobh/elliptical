// Quiver Raid – game rules. Theme-independent and pure (no DOM), so every
// theme shares them and they are unit-tested.
//
// The rider's legs are the only controller. `pace` = cadence ÷ the rider's own
// target cadence (1.0 = on pace). The pursuer flies at the pace the circuit
// asks for; the gap between you grows when you're faster and shrinks when
// you're slower. When it reaches zero you lose a shield, the pursuer is
// knocked back and the chase restarts. The game never ends the workout.

export const GAME_NAME = 'Quiver Raid';

export const CONFIG = {
  baseSpeed: 30,          // world units/s at pace 1.0 (scrolling and score)
  gapRate: 12,            // gap change per second per 100 % pace difference
  deadBand: 0.05,         // within ±5 % of the target counts as on pace
  startGap: 70,
  maxGap: 120,
  knockback: 55,          // gap after being hit
  invulnerableS: 4,
  maxShields: 3,
  fuelDrain: 1,           // %/s
  fuelRefill: 2.5,        // %/s while on pace
  stationRefill: 12,      // %/s at a fuel station (recovery segments)
  emptyFuelPenalty: 0.92, // speed factor with an empty tank
  comboEveryS: 10,        // seconds on pace per combo step
  maxCombo: 5,
  offPaceResetS: 3,
  hitPenalty: 2000,       // points lost per hit when out of shields
  challengeBonus: 3000,   // × combo
  challengeGapS: [120, 180],
  // enemies: thrown at you ahead of (and during) a resistance climb
  enemyLookaheadS: 12,    // start throwing enemies this long before a harder segment
  enemyWaveS: [4, 6],     // seconds between waves
  enemyTravelS: 4,        // time for an enemy to reach the jet
  shootPace: 0.95,        // at or above: your guns shoot it down
  safePace: 0.9,          // between safe and shoot: it veers off; below safe: it hits you
  enemyDamage: 15,        // armour lost per enemy hit (armour 0 → a shield is lost)
  enemyScore: 250,        // × combo
  // altitude (0 = water, 1 = cruising height): your pace is your height
  climbRate: 0.22,        // altitude per second going up
  sinkRate: 0.18,         // altitude per second going down
  takeoffPace: 0.9,       // pace needed to take off again after a splash
  crashCooldownS: 3,
  // ridges across the canyon: clear them by being high enough
  ridgeTravelS: 8,        // a ridge appears this long before it reaches you
  ridgeNeed: 0.6,         // altitude needed to clear it
  ridgeDamage: 30,
  ridgeScore: 500,        // × combo
  ridgeEveryS: 25,        // extra ridges during hard segments…
  minRidgeSegS: 45,       // …that last at least this long
  // pursuer speed (relative to the required pace) by segment type; the circuit's
  // cadence target already asks more in sprints, so hard ≈ work
  chase: { warmup: 0, work: 1.0, hard: 1.02, recover: 0.8, cooldown: 0 },
  aggression: { beginner: 0.92, intermediate: 1.0, advanced: 1.06 },
};

export const CHALLENGES = {
  burst: { title: 'Burst!', text: 'Go 20 % over pace for 10 s', limitS: 25 },
  steady: { title: 'Gorge', text: 'Stay right on pace for 30 s', limitS: 45 },
  escape: { title: 'Escape', text: 'Open the gap to the max', limitS: 40 },
  climb: { title: 'Storm', text: 'Hold your pace through the climb for 20 s', limitS: 35 },
};

/**
 * Terrain band for a resistance level: 0 meadows · 1 desert · 2 snow · 3 volcano;
 * recovery segments are the lagoon (4). Each band has its own enemies in the theme.
 */
/** Target altitude for a pace: on pace = cruising height, slower = lower, much slower = the water. */
export function altitudeFor(pace, moving) {
  if (!moving) return 0;
  if (pace == null) return 0.85;            // still learning your pace (warm-up): cruise
  if (pace >= 0.95) return 1;
  if (pace >= 0.9) return 0.85;
  if (pace >= 0.8) return 0.45 + (pace - 0.8) * 4;     // 0.45 → 0.85
  if (pace >= 0.6) return 0.05 + (pace - 0.6) * 2;     // 0.05 → 0.45
  return 0;
}

/** Sprints, all-outs, max efforts and anything at 70 %+ effort (same rule as the coach's "hard"). */
export const isHardSeg = (seg) => (seg.kind ?? 'work') === 'work' && (seg.pct >= 70 || /sprint|all-out|max|peak|summit/i.test(seg.label ?? ''));

export function biomeFor(level, range, kind) {
  if (kind === 'recover' || kind === 'cooldown') return 4;
  const f = (level - range.min) / Math.max(1, range.max - range.min);
  return Math.min(3, Math.floor(f * 4));
}

export class GameRules {
  constructor({ difficulty = 'intermediate', rng = Math.random, config = CONFIG } = {}) {
    this.c = config;
    this.rng = rng;
    this.aggression = config.aggression[difficulty] ?? 1;
    this.gap = config.startGap;
    this.shields = config.maxShields;
    this.fuel = 100;
    this.score = 0;
    this.combo = 1;
    this.bestCombo = 1;
    this.distance = 0;
    this.hits = 0;
    this.time = 0;
    this.onPaceFor = 0;
    this.offPaceFor = 0;
    this.invulnerable = 0;
    this.challenge = null;
    this.challengesWon = 0;
    this.challengesLost = 0;
    this.nextChallengeAt = this._nextGap(0);
    this.segIndex = -1;
    this.stationShieldGiven = false;
    this.playerSpeed = 0;
    this.chaserSpeed = 0;
    this.recentHits = [];
    this.armor = 100;
    this.enemies = [];
    this.nextWaveAt = 0;
    this.enemyId = 0;
    this.enemiesDown = 0;
    this.enemyHits = 0;
    this.altitude = 0;
    this.flight = 'deck';     // 'deck' → 'flying' ↔ 'water'
    this.crashes = 0;
    this.lastCrashAt = -Infinity;
    this.ridges = [];
    this.ridgeId = 0;
    this.ridgesCleared = 0;
    this.ridgeHits = 0;
    this.ridgeForSeg = -1;
    this.nextRidgeAt = 0;
  }

  /** Armour damage; empty armour costs a shield. */
  _damage(amount, by, ev) {
    this.armor -= amount;
    if (this.armor > 0) return;
    this.armor = 100;
    this.hits++;
    this.recentHits.push(this.time);
    if (this.shields > 0) this.shields--;
    this.combo = 1;
    this.invulnerable = this.c.invulnerableS;
    ev.push({ type: 'hit', shields: this.shields, by });
  }

  /** Altitude, take-off from the carrier, splashes and take-offs from the water. */
  _flight(dt, s, ev) {
    const c = this.c;
    const moving = s.moving ?? true;
    if (this.flight === 'deck') {
      if (moving) { this.flight = 'flying'; ev.push({ type: 'takeoff', from: 'deck' }); }
      return;
    }
    if (this.flight === 'water') {
      if (moving && (s.pace == null || s.pace >= c.takeoffPace) && this.time - this.lastCrashAt >= c.crashCooldownS) {
        this.flight = 'flying';
        ev.push({ type: 'takeoff', from: 'water' });
      }
      return;
    }
    const target = altitudeFor(s.pace, moving);
    const rate = target > this.altitude ? c.climbRate : c.sinkRate;
    this.altitude += Math.max(-rate * dt, Math.min(rate * dt, target - this.altitude));
    if (this.altitude <= 0.01 && target === 0) {
      this.altitude = 0;
      this.flight = 'water';
      this.crashes++;
      this.lastCrashAt = this.time;
      this.combo = 1;
      ev.push({ type: 'splash' });
      if (this.invulnerable === 0) {
        this.hits++;
        this.recentHits.push(this.time);
        if (this.shields > 0) this.shields--;
        this.invulnerable = c.invulnerableS;
        ev.push({ type: 'hit', shields: this.shields, by: 'splash' });
      }
    }
  }

  /** Rock ridges across the canyon: before a climb, and now and then during hard segments. */
  _ridges(dt, s, kind, ev) {
    const c = this.c;
    const nxt = s.next;
    const climbAhead = nxt && nxt.level > (s.level ?? 0) && (nxt.kind ?? 'work') === 'work';
    if (climbAhead && nxt.inS <= c.ridgeTravelS && this.ridgeForSeg !== s.segIndex) {
      this.ridgeForSeg = s.segIndex;
      this.ridges.push({ id: ++this.ridgeId, d: Math.max(0.05, nxt.inS / c.ridgeTravelS), need: c.ridgeNeed, atBoundary: true });
      ev.push({ type: 'ridge-ahead' });
    } else if (kind === 'work' && s.hard && (s.seg.duration ?? 0) >= c.minRidgeSegS && s.segRemaining > c.ridgeTravelS + 2) {
      // Fixed schedule inside hard segments (so the mission map can show them):
      // spawned 2 s, 27 s, 52 s… into the segment, reaching you 8 s later.
      if (this.hardRidgeSeg !== s.segIndex) { this.hardRidgeSeg = s.segIndex; this.hardRidgeN = 0; }
      const segElapsed = (s.seg.duration ?? 0) - s.segRemaining;
      if (segElapsed >= 2 + c.ridgeEveryS * this.hardRidgeN) {
        this.hardRidgeN++;
        this.ridges.push({ id: ++this.ridgeId, d: 1, need: c.ridgeNeed + 0.1 });
        ev.push({ type: 'ridge-ahead' });
      }
    }
    for (const r of this.ridges) {
      r.d -= dt / c.ridgeTravelS;
      if (r.resolved || r.d > 0) continue;
      if (this.flight === 'water') { r.resolved = 'over'; continue; }   // it passes over you
      if (this.altitude >= r.need) {
        r.resolved = 'clear';
        this.ridgesCleared++;
        const bonus = c.ridgeScore * this.combo;
        this.score += bonus;
        ev.push({ type: 'ridge-clear', ridge: r, bonus });
      } else {
        r.resolved = 'hit';
        this.ridgeHits++;
        ev.push({ type: 'ridge-hit', ridge: r });
        if (this.invulnerable === 0) this._damage(c.ridgeDamage, 'ridge', ev);
      }
    }
    this.ridges = this.ridges.filter((r) => r.d > -0.2);
  }

  _nextGap(t) { const [a, b] = this.c.challengeGapS; return t + a + this.rng() * (b - a); }

  /** Pursuer speed for a segment, with gentle rubber-banding. */
  chaserFactor(seg, hard) {
    const kind = seg.kind ?? 'work';
    let f = kind === 'work' ? (hard ? this.c.chase.hard : this.c.chase.work) : this.c.chase[kind] ?? 1;
    if (f === 0) return 0;
    f *= this.aggression;
    if (this.gap > this.c.maxGap * 0.75) f *= 1.03;          // far ahead: it pushes a little harder
    if (this.recentHits.filter((t) => this.time - t < 120).length >= 2) f *= 0.95; // struggling: ease off
    return f;
  }

  /**
   * Advance the game by dt seconds.
   * s: { pace (number|null), seg, segIndex, hard, levelUp (bool, resistance just went up), segRemaining }
   * Returns a list of events: { type: 'hit'|'shield-up'|'combo'|'challenge-start'|'challenge-win'|'challenge-fail'|'fuel-low'|'station' }
   */
  step(dt, s) {
    const ev = [];
    const c = this.c;
    this.time += dt;
    const kind = s.seg.kind ?? 'work';
    const pace = s.pace ?? 1;                         // unknown pace (still learning) = neutral
    const onPace = s.pace != null && pace >= 0.9;

    if (s.segIndex !== this.segIndex) {
      this.segIndex = s.segIndex;
      this.stationShieldGiven = false;
      if (kind === 'recover') ev.push({ type: 'station' });
      if (s.levelUp && kind === 'work' && !this.challenge && this.time > 60 && this.rng() < 0.5) this._startChallenge('climb', ev);
    }

    // Fuel
    const fuelBefore = this.fuel;
    if (kind === 'recover') this.fuel += c.stationRefill * dt;
    else if (onPace) this.fuel += (c.fuelRefill - c.fuelDrain) * dt;
    else this.fuel -= c.fuelDrain * dt;
    this.fuel = Math.max(0, Math.min(100, this.fuel));
    if (fuelBefore >= 20 && this.fuel < 20) ev.push({ type: 'fuel-low' });

    if (kind === 'recover') this.armor = Math.min(100, this.armor + 20 * dt);
    // Recovery station repairs one shield
    if (kind === 'recover' && !this.stationShieldGiven && pace >= 0.8 && this.shields < c.maxShields) {
      this.stationShieldGiven = true;
      this.shields++;
      ev.push({ type: 'shield-up', reason: 'station' });
    }

    this._flight(dt, s, ev);
    if (this.flight !== 'deck') this._ridges(dt, s, kind, ev);

    // Speeds and the gap (a small dead band: roughly on pace holds the gap)
    const fuelF = this.fuel <= 0 ? c.emptyFuelPenalty : 1;
    const effPace = Math.abs(pace - 1) <= c.deadBand ? 1 : pace;
    const chase = this.chaserFactor(s.seg, s.hard);
    this.playerSpeed = c.baseSpeed * pace * fuelF;
    this.chaserSpeed = c.baseSpeed * chase;
    if (chase === 0) this.gap = Math.min(c.maxGap, this.gap + 9 * dt); // nobody chasing: drift away
    else if (this.flight === 'water') { /* splashed down: the drone circles until you take off */ }
    else this.gap = Math.max(0, Math.min(c.maxGap, this.gap + (effPace * fuelF - chase) * c.gapRate * dt));
    this.distance += (this.playerSpeed * dt) / 10;

    // Hit
    this.invulnerable = Math.max(0, this.invulnerable - dt);
    if (this.gap <= 0 && this.invulnerable === 0) {
      this.hits++;
      this.recentHits.push(this.time);
      if (this.shields > 0) this.shields--;
      else this.score = Math.max(0, this.score - c.hitPenalty);
      this.combo = 1;
      this.onPaceFor = 0;
      this.gap = c.knockback;
      this.invulnerable = c.invulnerableS;
      ev.push({ type: 'hit', shields: this.shields });
    }

    // Combo
    if (onPace) {
      this.onPaceFor += dt;
      this.offPaceFor = 0;
      if (this.onPaceFor >= c.comboEveryS && this.combo < c.maxCombo) {
        this.onPaceFor = 0;
        this.combo++;
        this.bestCombo = Math.max(this.bestCombo, this.combo);
        ev.push({ type: 'combo', combo: this.combo });
      }
    } else if (s.pace != null) {
      this.offPaceFor += dt;
      if (this.offPaceFor >= c.offPaceResetS) { this.combo = 1; this.onPaceFor = 0; }
    }

    // Score: distance × combo (≈ 30 points a second on pace at ×1)
    this.score += this.playerSpeed * dt * this.combo;

    // Enemies ahead of / during a climb
    this._enemies(dt, s, kind, pace, ev);

    // Challenges
    this._challenges(dt, s, kind, pace, ev);
    return ev;
  }

  /** Is a harder segment coming up (or are we on one)? */
  _hill(s, kind) {
    const nxt = s.next;
    const climbingSoon = nxt && nxt.level > (s.level ?? 0) && (nxt.kind ?? 'work') === 'work' && nxt.inS <= this.c.enemyLookaheadS;
    const onHill = kind === 'work' && (s.hard || (s.level ?? 0) > (s.prevLevel ?? Infinity));
    return climbingSoon || onHill;
  }

  _enemies(dt, s, kind, pace, ev) {
    const c = this.c;
    if (this._hill(s, kind) && s.pace != null && this.time >= this.nextWaveAt) {
      const n = 1 + Math.floor(this.rng() * (this.aggression > 1 ? 3 : 2)); // 1–2 (advanced 1–3)
      for (let i = 0; i < n; i++) {
        this.enemies.push({ id: ++this.enemyId, d: 1 + i * 0.12, lane: this.rng() * 2 - 1, biome: biomeFor(s.next?.level ?? s.level ?? 1, s.range ?? { min: 1, max: 16 }, 'work'), resolved: false });
      }
      const [a, b] = c.enemyWaveS;
      this.nextWaveAt = this.time + a + this.rng() * (b - a);
      ev.push({ type: 'enemy-wave', count: n });
    }
    for (const e of this.enemies) {
      e.d -= dt / c.enemyTravelS;
      if (e.resolved) continue;
      if (e.d <= 0.35 && pace >= c.shootPace) {
        e.resolved = 'down';
        this.enemiesDown++;
        this.score += c.enemyScore * this.combo;
        ev.push({ type: 'enemy-down', enemy: e, bonus: c.enemyScore * this.combo });
      } else if (e.d <= 0) {
        if (this.flight === 'water') { e.resolved = 'miss'; ev.push({ type: 'enemy-miss', enemy: e }); continue; }
        if (pace < c.safePace && this.invulnerable === 0 && this.time >= (this.enemyGraceUntil ?? 0)) {
          this.enemyGraceUntil = this.time + 1.5;      // one hit per wave at most
          e.resolved = 'hit';
          this.enemyHits++;
          ev.push({ type: 'enemy-hit', enemy: e, armor: Math.max(0, this.armor - c.enemyDamage) });
          this._damage(c.enemyDamage, 'enemy', ev);
        } else {
          e.resolved = 'miss';
          ev.push({ type: 'enemy-miss', enemy: e });
        }
      }
    }
    this.enemies = this.enemies.filter((e) => e.d > -0.3);
  }

  _startChallenge(type, ev) {
    const def = CHALLENGES[type];
    this.challenge = { type, ...def, elapsed: 0, progress: 0, need: type === 'steady' ? 30 : type === 'climb' ? 20 : type === 'burst' ? 10 : this.c.maxGap * 0.95 };
    ev.push({ type: 'challenge-start', challenge: this.challenge });
  }

  _challenges(dt, s, kind, pace, ev) {
    const ch = this.challenge;
    if (!ch) {
      if (this.time >= this.nextChallengeAt && (kind === 'work' || kind === 'recover') && s.segRemaining > 20 && s.pace != null) {
        const types = kind === 'recover' ? ['steady'] : s.hard ? ['burst', 'escape'] : ['burst', 'steady', 'escape'];
        this._startChallenge(types[Math.floor(this.rng() * types.length)], ev);
      }
      return;
    }
    ch.elapsed += dt;
    if (ch.type === 'burst') ch.progress = pace >= 1.2 ? ch.progress + dt : ch.progress;
    if (ch.type === 'steady') ch.progress = Math.abs(pace - 1) <= 0.07 ? ch.progress + dt : 0;
    if (ch.type === 'climb') ch.progress = pace >= 0.95 ? ch.progress + dt : Math.max(0, ch.progress - dt);
    if (ch.type === 'escape') ch.progress = this.gap;
    if (ch.progress >= ch.need) {
      this.challengesWon++;
      const bonus = this.c.challengeBonus * this.combo;
      this.score += bonus;
      if (this.shields < this.c.maxShields) { this.shields++; ev.push({ type: 'shield-up', reason: 'challenge' }); }
      ev.push({ type: 'challenge-win', challenge: ch, bonus });
      this.challenge = null;
      this.nextChallengeAt = this._nextGap(this.time);
    } else if (ch.elapsed >= ch.limitS) {
      this.challengesLost++;
      ev.push({ type: 'challenge-fail', challenge: ch });
      this.challenge = null;
      this.nextChallengeAt = this._nextGap(this.time);
    }
  }

  summary() {
    return {
      score: Math.round(this.score), hits: this.hits, bestCombo: this.bestCombo,
      challengesWon: this.challengesWon, challengesLost: this.challengesLost,
      shieldsLeft: this.shields, distance: Math.round(this.distance),
      enemiesDown: this.enemiesDown, enemyHits: this.enemyHits,
      crashes: this.crashes, ridgesCleared: this.ridgesCleared, ridgeHits: this.ridgeHits,
    };
  }
}
