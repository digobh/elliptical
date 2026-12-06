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

    // Recovery station repairs one shield
    if (kind === 'recover' && !this.stationShieldGiven && pace >= 0.8 && this.shields < c.maxShields) {
      this.stationShieldGiven = true;
      this.shields++;
      ev.push({ type: 'shield-up', reason: 'station' });
    }

    // Speeds and the gap (a small dead band: roughly on pace holds the gap)
    const fuelF = this.fuel <= 0 ? c.emptyFuelPenalty : 1;
    const effPace = Math.abs(pace - 1) <= c.deadBand ? 1 : pace;
    const chase = this.chaserFactor(s.seg, s.hard);
    this.playerSpeed = c.baseSpeed * pace * fuelF;
    this.chaserSpeed = c.baseSpeed * chase;
    if (chase === 0) this.gap = Math.min(c.maxGap, this.gap + 9 * dt); // nobody chasing: drift away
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

    // Challenges
    this._challenges(dt, s, kind, pace, ev);
    return ev;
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
    };
  }
}
