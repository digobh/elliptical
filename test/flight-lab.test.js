import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Aircraft } from '../game/lab/flight-model.js';
import { flightPlan, segAt } from '../game/lab/flight-plan.js';
import { Callouts } from '../game/lab/callouts.js';
import { CIRCUITS, pctToLevel } from '../src/workout/circuits.js';

const rngFrom = (seed = 1) => () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

function run(a, secs, input, dt = 1 / 60) {
  const log = [];
  for (let t = 0; t < secs; t += dt) for (const e of a.step(dt, input(t))) log.push({ t, e, speed: a.speed });
  return log;
}

test('take-off like a real plane: roll, build speed, rotate, lift off – never instantly', () => {
  const a = new Aircraft({ vr: 27 });
  const ev = run(a, 20, () => ({ speed: 72, alt: 100 }));   // pedalling hard from the start
  const names = ev.map((x) => x.e);
  assert.deepEqual(names.slice(0, 3), ['roll', 'rotate', 'liftoff']);
  const rotate = ev.find((x) => x.e === 'rotate'), lift = ev.find((x) => x.e === 'liftoff');
  assert.ok(rotate.t > 4 && rotate.t < 12, `rotated after ${rotate.t.toFixed(1)} s`);
  assert.ok(lift.t - rotate.t >= 1.1, 'nose comes up before the wheels leave');
  assert.ok(a.alt > 50 && a.state === 'airborne');
});

test('pedalling too slowly keeps you rolling on the runway; stopping brings you to a halt', () => {
  const a = new Aircraft({ vr: 27 });
  run(a, 30, () => ({ speed: 20, alt: 40 }));
  assert.equal(a.state, 'rolling');
  assert.equal(a.alt, 0);
  run(a, 10, () => ({ speed: 0, alt: 0 }));
  assert.equal(a.state, 'parked');
});

test('slowing down in the air glides down and lands, then you can take off again', () => {
  const a = new Aircraft({ vr: 27 });
  run(a, 25, () => ({ speed: 72, alt: 100 }));
  const down = run(a, 20, () => ({ speed: 0, alt: 0 }));
  const td = down.find((x) => x.e === 'touchdown');
  assert.ok(td && td.t < 12, `touched down after ${td?.t?.toFixed(1)} s`);
  const again = run(a, 25, () => ({ speed: 72, alt: 100 }));
  assert.ok(again.some((x) => x.e === 'liftoff'));
});

test('flight plan: take-off first, landing at the cool-down, climbs where the level rises', () => {
  const r = { min: 1, max: 16, step: 1 };
  const pyr = CIRCUITS.find((c) => c.id === 'pyramid');
  const levels = pyr.segments.map((s) => pctToLevel(s.pct, { ...r, max: 10 }));
  const p = flightPlan(pyr, levels);
  assert.equal(p.segs[0].phase, 'takeoff');
  assert.equal(p.segs.at(-1).phase, 'landing');
  assert.equal(p.climbs, levels.filter((l, i) => i > 0 && l > levels[i - 1] && pyr.segments[i].kind === 'work').length);
  assert.ok(p.segs.some((s) => s.phase === 'descend'));
  assert.equal(p.blocks.reduce((a, b) => a + b.end - b.start, 0), p.total);
  assert.equal(segAt(p, 0).phase, 'takeoff');
  const hiit = CIRCUITS.find((c) => c.id === 'hiit-30-30');
  const hp = flightPlan(hiit, hiit.segments.map((s) => pctToLevel(s.pct, { ...r, max: 10 })));
  assert.equal(hp.glides, 10);
});

test('callouts: take-off lines in order, a warning before resistance goes up, no chatter overlap', () => {
  const c = new Callouts({ rng: rngFrom(2) });
  c.event('roll'); assert.match(c.pop(0).text, /rolling/i);
  c.event('rotate'); c.event('liftoff');
  assert.equal(c.pop(1).text, 'Rotate!');
  assert.match(c.pop(1.2).text, /airborne|wheels up|lift-off/i);   // priority 3 lines are not held back
  const s = { t: 10, running: true, airborne: true, t0: 50, total: 600, next: { index: 3, level: 8, cur: 5, inS: 15, passage: false, speed: 7 } };
  assert.match(c.tick(s).text, /fifteen.*7|7.*fifteen/i);
  assert.equal(c.tick({ ...s, t: 11 }), null);                         // said once, and not again
  // losing height for a while → feedback, then praise when back
  let said = [];
  for (let t = 20; t < 30; t++) { const l = c.tick({ t, running: true, airborne: true, sinking: true, t0: 60, total: 600 }); if (l) said.push(l.text); }
  assert.ok(said.some((x) => /height|low|Dropping/i.test(x)));
  const back = c.tick({ t: 40, running: true, airborne: true, sinking: false, t0: 70, total: 600 });
  assert.match(back.text, /back up|climbing back/i);
});

test('callouts: a motivation line roughly every minute while flying', () => {
  const c = new Callouts({ rng: rngFrom(9) });
  let n = 0;
  for (let t = 0; t < 600; t++) if (c.tick({ t, running: true, airborne: true, t0: t, total: 10000 })) n++;
  assert.ok(n >= 6 && n <= 11, `${n} lines in 10 minutes`);
});

import { featureFor, hazardsFor, bandFor, HazardMonitor } from '../game/lab/hazards.js';

test('hazards: hardest work becomes caves, other work canyons, rests stay open', () => {
  const r = { min: 1, max: 16, step: 1 };
  const hiit = CIRCUITS.find((c) => c.id === 'hiit-30-30');
  const p = flightPlan(hiit, hiit.segments.map((s) => pctToLevel(s.pct, { ...r, max: 10 })));
  const hz = hazardsFor(p);
  assert.equal(hz.length, 10);
  assert.ok(hz.every((h) => h.type === 'cave'));
  assert.equal(featureFor(p.segs[0], p), 'open');
  const hills = CIRCUITS.find((c) => c.id === 'rolling-hills');
  const hp = flightPlan(hills, hills.segments.map((s) => pctToLevel(s.pct, { ...r, max: 10 })));
  const types = hazardsFor(hp).map((h) => h.type);
  assert.ok(types.includes('canyon') && types.includes('cave'));
});

test('bands: built around your height, narrower when harder, always inside the sky', () => {
  const b = bandFor('cave', 70, { difficulty: 'intermediate' });
  assert.deepEqual(b, { lo: 48, hi: 92 });
  const adv = bandFor('cave', 70, { difficulty: 'advanced' });
  assert.ok(adv.hi - adv.lo < b.hi - b.lo);
  const top = bandFor('cave', 120, { maxAlt: 120 });
  assert.ok(top.hi < 120, 'flat out at full height would hit the ceiling');
  assert.equal(bandFor('canyon', 80).hi, Infinity);
});

test('monitor: warning first, crash only after a second outside, shield after respawn', () => {
  const m = new HazardMonitor();
  const band = { lo: 40, hi: 80 };
  const ev = [];
  const run = (secs, alt, b = band) => { for (let t = 0; t < secs; t += 0.1) ev.push(...m.step(0.1, { band: b, alt })); };
  run(3, 60);                                   // inside, past the entry grace
  assert.deepEqual(ev, ['enter']);
  run(0.5, 30);                                 // dip below briefly
  assert.ok(ev.includes('low') && !ev.includes('crash'));
  run(0.5, 60);
  run(1.5, 95);                                 // too fast for too long
  assert.ok(ev.includes('high') && ev.includes('crash'));
  assert.equal(m.respawnAlt(), 60);
  ev.length = 0; run(2, 95);                    // respawn, then shielded
  assert.ok(ev.includes('respawn') && !ev.includes('crash'));
  ev.length = 0; run(1, 60, null);
  assert.deepEqual(ev, ['clear']);              // made it out (not clean: one crash)
  assert.equal(m.crashes, 1);
});

test('monitor: no crash checks while you are stopped', () => {
  const m = new HazardMonitor();
  for (let t = 0; t < 10; t += 0.1) m.step(0.1, { band: { lo: 40, hi: 80 }, alt: 10, moving: false });
  assert.equal(m.crashes, 0);
});

test('callouts: passages get a heads-up with the speed, a countdown, a go and chatter inside', () => {
  const c = new Callouts({ rng: rngFrom(4) });
  c.ahead('cave', 6, 9);
  assert.match(c.pop(0).text, /6 and 9/);
  c.countdown('canyon', 8, 7.5);
  assert.match(c.pop(10).text, /level 8.*7\.5/i);
  c.go(); assert.ok(c.pop(10.5));                        // priority: never held back
  c.segment({ phase: 'climb', level: 8, duration: 90 }, { passage: { type: 'canyon', lo: 6 } });
  assert.match(c.pop(20).text, /Level 8,? (for )?1 minute 30 seconds.*below 6|above 6/);
  c.chatter('canyon'); assert.ok(c.pop(30));
  c.sight('eagle', 40); assert.match(c.pop(40).text, /eagle/i);
  c.sight('camp', 44); assert.equal(c.pop(50), null);      // sights are throttled
  // no open-air heads-up for a passage (it has its own)
  assert.equal(c.tick({ t: 60, running: true, airborne: true, next: { index: 5, level: 9, cur: 4, inS: 15, passage: true, speed: 7 } }), null);
});
