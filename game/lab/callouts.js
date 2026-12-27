// Flight callouts: what the coach says during a flight. Pure logic – unit-tested.
// For now these are spoken with the phone's own voice (speechSynthesis); once
// the lines settle they can be recorded with Jessica like the classic app.
//
// Priorities: take-off / landing moments and workout changes first, then the
// 10-second warning before resistance goes up, then altitude feedback, then a
// motivation line every minute or so. Never two lines within a few seconds.

import { spokenDuration } from '../../src/ui/voice.js?v=57';

export const LINES = {
  ready: ['Engines on. Start pedalling and build up speed down the runway.'],
  roll: ['Here we go, rolling. Keep building speed.', "We're rolling. Nice and steady, let the speed build."],
  rolling: ['Picking up speed. Keep it coming.', 'Almost there. Keep pushing.'],
  rotate: ['Rotate!'],
  liftoff: ["And we're airborne! Beautiful take-off.", 'Wheels up! Lovely take-off.', "Lift-off! We're flying."],
  cruising: ['Cruising altitude. Nice work.', "We're up at cruising height. Looking good."],
  sinking: ["We're losing height. Pick up the pace to stay up!", 'Dropping a bit. Push those legs and climb back up.', 'Getting low. A little more speed, please.'],
  recovered: ["That's it, climbing back up.", 'Back up where we belong. Nice.'],
  touchdown: ['Touchdown. Pedal up again to take off.'],
  upSoon: (l) => [`Ten seconds. Resistance going up to ${l}. Get ready.`, `Climb coming in ten seconds. Level ${l}.`],
  phase: {
    takeoff: (l, d) => [`Warm-up, level ${l}. Start pedalling and let's roll down the runway.`],
    climb: (l, d) => [`Climb! Resistance up to level ${l} for ${d}. Hold your speed and keep her up.`, `Pull up! Level ${l}, ${d}. Keep the speed and you'll keep the height.`, `Here comes the climb. Level ${l} for ${d}. You've got this.`],
    cruise: (l, d) => [`Steady cruise at level ${l} for ${d}.`, `Holding level ${l}. Nice and steady.`],
    descend: (l, d) => [`Easing off to level ${l}. Nice and smooth.`, `Descending to level ${l}. Enjoy it, ${d}.`],
    glide: (l, d) => [`Recovery. Level ${l}. Glide and breathe.`, `Nice work. Ease off to level ${l} and glide for ${d}.`, `Rest time. Level ${l}. Let the plane glide.`],
    landing: (l, d) => ['Cool-down. Time to bring her home.', `Cool-down at level ${l}. Let's head back to the runway.`],
  },
  ahead: {
    canyon: (lo) => [`Canyon in ten seconds! Keep above ${lo} kilometres an hour.`, `Canyon ahead. Don't drop below ${lo}.`],
    cave: (lo, hi) => [`Cave ahead! Keep between ${lo} and ${hi} kilometres an hour.`, `Cave in ten seconds. Speed window ${lo} to ${hi}. Steady!`],
  },
  enter: { canyon: ['Into the canyon. Hold it steady.', 'Canyon run. Keep that speed up.'], cave: ['Entering the cave. Nice and steady.', "We're in the cave. Hold your window."] },
  low: ['Pull up! More speed!', 'Too low! Push!', 'Speed up, speed up!'],
  high: ['Too fast! Ease off!', 'Watch the ceiling! Back off a little.'],
  crash: ["Crashed! Shake it off, hold your pace.", 'Ouch! Back in, find your speed.'],
  clean: ['Clean run! Brilliant flying.', 'Not a scratch. Superb!', "Through without a scratch. You're a natural."],
  cleared: ["We're out. Smoother next time.", 'Made it through.'],
  halfway: ['Halfway through the flight. Keep going.', "We're halfway there, captain."],
  lastOne: ['Last leg of the flight. Give it everything.'],
  finished: ["That's the workout done! Ease off and bring her in to land.", 'Workout complete! Slow down and let her land.'],
  landedEnd: ['Smooth landing. Great flight, captain!', 'And we are down. What a flight. Well done!'],
  motivate: [
    'Looking good up there, captain.', 'Smooth flying. Keep that rhythm.', 'Strong legs, strong engines.',
    "You're doing great. Keep the throttle open.", 'Steady hands, steady pace.', 'This is your sky. Own it.',
    'Every stride keeps us flying.', 'Nice and steady. Perfect cruising.', "Breathe in, breathe out. You've got this.",
    'The valley looks beautiful from up here.', "Keep pushing, we're making great time.", "Fuel's good, pace is good. Let's keep going.",
  ],
};

/** Shuffled deck so lines don't repeat until all have been used. */
class Deck {
  constructor(rng) { this.rng = rng; this.left = new Map(); }
  draw(key, list) {
    let left = this.left.get(key);
    if (!left || !left.length) {
      left = [...list];
      for (let i = left.length - 1; i > 0; i--) { const j = Math.floor(this.rng() * (i + 1)); [left[i], left[j]] = [left[j], left[i]]; }
      this.left.set(key, left);
    }
    return left.pop();
  }
}

export class Callouts {
  constructor({ rng = Math.random, gapS = 5, motivateEvery = [60, 90], sinkAfterS = 4, sinkRepeatS = 25 } = {}) {
    Object.assign(this, { rng, gapS, motivateEvery, sinkAfterS, sinkRepeatS });
    this.deck = new Deck(rng);
    this.queue = [];               // [{ text, prio }]
    this.lastAt = -Infinity;
    this.nextMotivate = null;
    this.sinkFor = 0; this.sinkSaidAt = -Infinity; this.sinking = false;
    this.said = new Set();
    this.warned = -1;
  }

  _say(key, list, prio = 1) { this.queue.push({ key, text: this.deck.draw(key, list), prio }); }

  /** Flight events from Aircraft.step: 'roll' | 'rotate' | 'liftoff' | 'touchdown'. */
  event(e, { finished = false } = {}) {
    if (e === 'roll' && !this.said.has('roll')) { this.said.add('roll'); this._say('roll', LINES.roll, 2); }
    if (e === 'rotate') { this.queue = this.queue.filter((q) => q.key !== 'roll' && q.key !== 'rolling'); this._say('rotate', LINES.rotate, 3); }
    if (e === 'liftoff') this._say('liftoff', LINES.liftoff, 3);
    if (e === 'touchdown') {
      if (finished) this._say('landedEnd', LINES.landedEnd, 3);
      else this._say('touchdown', LINES.touchdown, 3);
    }
  }

  /** The workout moved to a new segment (seg from flightPlan). */
  segment(seg, { isLast = false } = {}) {
    const lines = LINES.phase[seg.phase](seg.level, spokenDuration(seg.duration));
    this._say(`phase-${seg.phase}`, lines, 2);
    if (isLast && seg.phase !== 'landing') this._say('lastOne', LINES.lastOne, 2);
  }

  /** A canyon/cave is 10 s away; lo/hi in km/h (hi null for a canyon). */
  ahead(type, lo, hi) { this._say(`ahead-${type}`, LINES.ahead[type](lo, hi), 2); }

  /** Passage events from HazardMonitor.step. */
  hazard(e, type, t, { clean = false } = {}) {
    if (e === 'enter') this._say(`enter-${type}`, LINES.enter[type], 2);
    if ((e === 'low' || e === 'high') && t - (this.warnAt ?? -Infinity) > 4) { this.warnAt = t; this._say(e, LINES[e], 3); }
    if (e === 'crash') { this.queue = this.queue.filter((q) => q.key !== 'low' && q.key !== 'high'); this._say('crash', LINES.crash, 3); }
    if (e === 'clear') this._say(clean ? 'clean' : 'cleared', clean ? LINES.clean : LINES.cleared, 2);
  }

  finished() { this._say('finished', LINES.finished, 3); }

  /**
   * Once a second. s: { t (s, wall clock), running, airborne, sinking (wanted height < height for a while),
   *   cruising (at full height), rollFrac (runway speed / lift-off speed), t0 (workout elapsed), total, next: { level, inS, up } | null }
   * Returns the line to say now, or null.
   */
  tick(s) {
    if (s.running && this.nextMotivate == null) this.nextMotivate = s.t + this._gap();
    if (s.running && s.next?.up && s.next.inS <= 10.5 && s.next.inS > 6 && this.warned !== s.next.index) {
      this.warned = s.next.index; this._say('up', LINES.upSoon(s.next.level), 2);
    }
    if (s.running && s.total && !this.said.has('half') && s.t0 >= s.total / 2) { this.said.add('half'); this._say('half', LINES.halfway, 1); }
    if (!s.airborne && s.rollFrac > 0.6 && s.rollFrac < 1 && !this.said.has('rolling')) { this.said.add('rolling'); this._say('rolling', LINES.rolling, 2); }
    if (s.airborne && s.cruising && !this.said.has('cruise')) { this.said.add('cruise'); this._say('cruising', LINES.cruising, 1); }
    // altitude feedback: losing height because the pace dropped
    this.sinkFor = s.airborne && s.sinking && !s.inHazard ? this.sinkFor + 1 : 0;
    if (this.sinkFor >= this.sinkAfterS && s.t - this.sinkSaidAt >= this.sinkRepeatS) {
      this.sinkSaidAt = s.t; this.sinking = true; this._say('sinking', LINES.sinking, 1);
    } else if (this.sinking && s.airborne && !s.sinking) {
      this.sinking = false; this._say('recovered', LINES.recovered, 1);
    }
    if (s.running && s.airborne && this.nextMotivate != null && s.t >= this.nextMotivate) {
      this.nextMotivate = s.t + this._gap();
      if (!this.queue.length) this._say('motivate', LINES.motivate, 0);
    }
    return this.pop(s.t);
  }

  _gap() { const [a, b] = this.motivateEvery; return a + this.rng() * (b - a); }

  pop(t) {
    if (!this.queue.length) return null;
    this.queue.sort((a, b) => b.prio - a.prio);
    const top = this.queue[0];
    if (top.prio < 3 && t - this.lastAt < this.gapS) return null;
    this.queue.shift();
    this.queue = this.queue.filter((q) => q.prio >= 2);   // stale low-priority lines are dropped
    this.lastAt = t;
    return top;
  }
}
