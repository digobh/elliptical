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
  const s = { t: 10, running: true, airborne: true, t0: 50, total: 600, next: { index: 3, level: 8, inS: 10, up: true } };
  assert.match(c.tick(s).text, /Ten seconds|ten seconds/);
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
