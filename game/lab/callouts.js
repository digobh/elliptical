// Flight callouts: what the coach says during a flight. Pure logic – unit-tested.
// For now these are spoken with the phone's own voice (speechSynthesis); once
// the lines settle they can be recorded with Jessica like the classic app.
//
// Priorities: take-off / landing moments and workout changes first, then the
// 10-second warning before resistance goes up, then altitude feedback, then a
// motivation line every minute or so. Never two lines within a few seconds.

import { spokenDuration } from '../../src/ui/voice.js?v=70';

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
  // before every resistance change in the open (15 s ahead), with the speed to hold
  upSoon: (l, v) => [`Heads up! In fifteen seconds the resistance goes up to level ${l}. Keep your speed around ${v}.`, `Climb coming in fifteen seconds, level ${l}. Hold ${v} kilometres an hour and you'll stay up there.`, `Get ready, level ${l} in fifteen. Push to keep ${v}.`],
  downSoon: (l) => [`Good news! In fifteen seconds it eases off to level ${l}.`, `Relief is coming. Level ${l} in fifteen seconds.`],
  phase: {
    takeoff: (l, d) => [`Warm-up, level ${l}. Start pedalling and let's roll down the runway.`],
    climb: (l, d) => [`Climb! Resistance up to level ${l} for ${d}. Hold your speed and keep her up.`, `Pull up! Level ${l}, ${d}. Keep the speed and you'll keep the height.`, `Here comes the climb. Level ${l} for ${d}. You've got this.`],
    cruise: (l, d) => [`Steady cruise at level ${l} for ${d}.`, `Holding level ${l}. Nice and steady.`],
    descend: (l, d) => [`Easing off to level ${l}. Nice and smooth.`, `Descending to level ${l}. Enjoy it, ${d}.`],
    glide: (l, d) => [`Recovery. Level ${l}. Glide and breathe.`, `Nice work. Ease off to level ${l} and glide for ${d}.`, `Rest time. Level ${l}. Let the plane glide.`],
    landing: (l, d) => ['Cool-down. Time to bring her home.', `Cool-down at level ${l}. Let's head back to the runway.`],
  },
  // 25 s before a passage: what's coming and the speed to be at
  ahead: {
    canyon: (lo) => [`Buckle up! Canyon ahead in twenty seconds. It's a narrow passage, keep above ${lo} kilometres an hour.`, `Heads up, captain! Canyon coming up. The walls are tight, get your speed above ${lo} and keep it there.`, `Canyon in twenty! Don't let your speed drop below ${lo}, or we'll scrape the rocks.`],
    cave: (lo, hi) => [`Buckle up! Cave ahead in twenty seconds. Low ceiling, rocky floor. Hold between ${lo} and ${hi} kilometres an hour.`, `Cave coming up! Find your speed between ${lo} and ${hi}, and lock it in.`, `Here comes a cave, captain. Too slow, we hit the floor. Too fast, the ceiling. Stay between ${lo} and ${hi}.`],
  },
  // 10 s before: the resistance and the exact speed
  countdown: {
    canyon: (l, v) => [`Ten seconds. Resistance going up to level ${l}. Get to ${v} and hold it!`, `Ten seconds! Level ${l} coming. Lock in ${v}.`],
    cave: (l, v) => [`Ten seconds. Level ${l} in the cave. Sit right at ${v}.`, `Ten seconds! Level ${l}. Aim for ${v}, right in the middle of the window.`],
  },
  go: ['Three, two, one. In we go!', 'Here we go. Steady!', 'Hold it, hold it. And in!'],
  inside: {
    canyon: (lo) => [`Into the canyon! Level {L} for {D}. It's narrow, keep above ${lo}!`, `Canyon run! Level {L}, {D}. Don't drop below ${lo}!`],
    cave: (lo, hi) => [`Into the cave! Level {L} for {D}. Hold between ${lo} and ${hi}!`, `Cave time! Level {L}, {D}. Stay in your window, ${lo} to ${hi}!`],
  },
  chatter: {
    canyon: ['Steady. Nice line.', 'Walls are close. Keep that speed!', 'Looking good in here!', "Lovely flying. Don't let it drop.", 'Bend coming. Hold your speed.', 'Rock arch ahead, straight through!'],
    cave: ['Easy. Hold the window.', 'Mind the stalactites!', 'Perfect, right in the middle.', 'Smooth and steady in the dark.', 'Crystals everywhere. Keep it steady!', "Don't chase it, just hold it."],
  },
  sights: {
    eagle: ['Look! An eagle, right beside us!', 'Eagle on the wing! Say hello.'],
    birds: ['Birds ahead. Flying with the flock!', 'A flock of birds, keeping us company.'],
    lake: ['Beautiful lake below us.', 'Look at that lake down there.'],
    camp: ['Campers on the ledge! Give them a wave.', 'Someone is camping up there. What a view they have!'],
    climber: ['Look, a climber on the wall. Respect!', "There's a climber hanging on the cliff!"],
    bridge: ['Rope bridge overhead!', 'Under the bridge we go!'],
    waterfall: ['Waterfall on the right. Gorgeous.', 'Look at that waterfall!'],
    arch: ['Through the rock arch!', 'Thread the arch!'],
    bats: ['Bats! Hold steady!', 'Whoa, bats! Stay calm, stay steady.'],
    ring: ['Through the crystal gate!', 'Gate ahead, right through the middle!'],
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
  // villains on the easy stretches
  dogfight: {
    approach: (lo, hi) => [`Bandits on our tail! Two of them. Keep above ${lo} or they'll open fire. Push to ${hi} and we'll loop behind them!`, `Heads up, captain, we've got company! Stay above ${lo}. Hit ${hi} to flip the tables on them!`, `Villains closing in from behind! Don't drop below ${lo}. Ready to turn the tables? Push to ${hi}!`],
    firing: (lo) => [`They're firing! Speed up, above ${lo}!`, `We're taking fire! Get above ${lo}!`, `Shots incoming! More speed, more speed!`],
    ceasefire: ['Good, they lost their aim. Now push for the loop!', "That's better, they can't hit us. Want to take them out?"],
    attack: (hi) => [`Push to ${hi} and hold it, we'll loop right behind them!`, `Come on, ${hi}! Let's give them a surprise.`],
    loop: ['Hang on! Looping over!', 'Full power! Over the top we go!', 'Pull up, pull up! Loop!'],
    shoot: ["We're behind them! Fire!", 'Got them in our sights! Fire!'],
    kill: ['Direct hit! Both down!', 'Boom! Splash two!', "Got 'em! Look at them go down!"],
    heart: ['Fly through the heart to repair the ship!', 'A cloud heart! Straight through it for repairs!'],
    heal: ['Ship repaired, good as new!', 'All systems green. Lovely!'],
    bonus: ['Not a scratch, bonus points!'],
    gone: ['They gave up. Cowards!', "They've broken off. Lucky them."],
    critical: ['Hull critical! Keep your speed up, captain!', 'We are badly damaged! Speed up!'],
  },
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
  segment(seg, { isLast = false, passage = null } = {}) {
    const d = spokenDuration(seg.duration);
    if (passage) {
      const text = this.deck.draw(`inside-${passage.type}`, LINES.inside[passage.type](passage.lo, passage.hi)).replace('{L}', seg.level).replace('{D}', d);
      this.queue.push({ key: 'inside', text, prio: 2 });
    } else this._say(`phase-${seg.phase}`, LINES.phase[seg.phase](seg.level, d), 2);
    if (isLast && seg.phase !== 'landing') this._say('lastOne', LINES.lastOne, 2);
  }

  /** A canyon/cave is ~25 s away; lo/hi in km/h (hi null for a canyon). */
  ahead(type, lo, hi) { this._say(`ahead-${type}`, LINES.ahead[type](lo, hi), 2); }
  /** 10 s before a passage: level and the speed to aim for. */
  countdown(type, level, target) { this._say(`count-${type}`, LINES.countdown[type](level, target), 2); }
  go() { this._say('go', LINES.go, 3); }
  /** Something to say inside a passage (call every ~12 s). */
  chatter(type) { if (!this.queue.length) this._say(`chat-${type}`, LINES.chatter[type], 1); }
  /** React to something in the world (eagle, campers…); at most one every 6 s. */
  sight(name, t) {
    if (!LINES.sights[name] || t - (this.sightAt ?? -Infinity) < 6) return;
    this.sightAt = t; this._say(`sight-${name}`, LINES.sights[name], 1);
  }
  /** After a jump in the workout: forget what was queued and warned. */
  reset() { this.queue = []; this.warned = -1; }

  /** Passage events from HazardMonitor.step. */
  hazard(e, type, t, { clean = false } = {}) {
    if (e === 'enter') this._say(`enter-${type}`, LINES.enter[type], 2);
    if ((e === 'low' || e === 'high') && t - (this.warnAt ?? -Infinity) > 4) { this.warnAt = t; this._say(e, LINES[e], 3); }
    if (e === 'crash') { this.queue = this.queue.filter((q) => q.key !== 'low' && q.key !== 'high'); this._say('crash', LINES.crash, 3); }
    if (e === 'clear') this._say(clean ? 'clean' : 'cleared', clean ? LINES.clean : LINES.cleared, 2);
  }

  /** Villain encounter events (see Dogfight). */
  dogfight(e, { minK, attackK } = {}) {
    const L = LINES.dogfight;
    if (e === 'approach') { this.queue = this.queue.filter((q) => q.prio >= 3); this._say('df-approach', L.approach(minK, attackK), 3); }
    if (e === 'firing') this._say('df-firing', L.firing(minK), 3);
    if (e === 'ceasefire') this._say('df-cease', L.ceasefire, 2);
    if (e === 'attack') this._say('df-attack', L.attack(attackK), 2);
    if (e === 'critical') this._say('df-critical', L.critical, 3);
    if (e === 'loop') { this.queue = []; this._say('df-loop', L.loop, 3); }
    if (e === 'shoot') this._say('df-shoot', L.shoot, 3);
    if (e === 'kill') this._say('df-kill', L.kill, 3);
    if (e === 'heart') this._say('df-heart', L.heart, 3);
    if (e === 'repaired' || e === 'heal') this.queue = this.queue.filter((q) => q.key !== 'df-heart');
    if (e === 'repaired') this._say('df-heal', L.heal, 3);
    if (e === 'heal') this._say('df-bonus', L.bonus, 2);
    if (e === 'gone') this._say('df-gone', L.gone, 2);
  }

  finished() { this._say('finished', LINES.finished, 3); }

  /**
   * Once a second. s: { t (s, wall clock), running, airborne, sinking (wanted height < height for a while),
   *   cruising (at full height), rollFrac (runway speed / lift-off speed), t0 (workout elapsed), total,
   *   next: { index, level, cur (current level), inS, passage (bool), speed (km/h to hold) } | null }
   * Returns the line to say now, or null.
   */
  tick(s) {
    if (s.running && this.nextMotivate == null) this.nextMotivate = s.t + this._gap();
    // heads-up before a resistance change in the open (passages get their own, longer warning)
    const n = s.next;
    if (s.running && n && !n.passage && n.level !== n.cur && n.inS <= 15.5 && n.inS > 9 && this.warned !== n.index) {
      this.warned = n.index;
      if (n.level > n.cur) this._say('up', LINES.upSoon(n.level, n.speed), 2);
      else this._say('down', LINES.downSoon(n.level), 2);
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
