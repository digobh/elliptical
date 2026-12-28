import test from 'node:test';
import assert from 'node:assert/strict';
import { Dogfight, plateausFor, dogfightSpeeds } from '../game/lab/dogfight.js';
import { flightPlan } from '../game/lab/flight-plan.js';
import { hazardsFor } from '../game/lab/hazards.js';
import { CIRCUITS } from '../src/workout/circuits.js';
import { Callouts } from '../game/lab/callouts.js';

const run = (df, secs, kmh, dt = 0.1) => { const ev = []; for (let t = 0; t < secs; t += dt) ev.push(...df.step(dt, { kmh })); return ev; };

test('speeds: minimum under your pace, attack well above it', () => {
  assert.deepEqual(dogfightSpeeds(4.5), { minK: 4, attackK: 11 });
  assert.deepEqual(dogfightSpeeds(4.5, { attack: 7 }), { minK: 4, attackK: 7 });
  assert.equal(dogfightSpeeds(12).attackK, 12, 'always at least 2 above the minimum (10)');
  const s = dogfightSpeeds(0);
  assert.ok(s.minK >= 2 && s.attackK >= s.minK + 2);
});

test('plateaus: only easy open stretches, never take-off, landing or passages', () => {
  for (const c of CIRCUITS) {
    const levels = c.segments.map((s) => Math.max(1, Math.round((s.pct ?? 50) / 10)));
    const plan = flightPlan(c, levels), hz = hazardsFor(plan);
    for (const p of plateausFor(plan, hz)) {
      const s = plan.segs[p.index];
      assert.ok(p.index > 0 && p.index < plan.segs.length - 1);
      assert.ok(!hz.some((h) => h.index === p.index));
      assert.ok(s.duration >= 30);
    }
  }
  const total = CIRCUITS.reduce((n, c) => { const lv = c.segments.map((s) => Math.max(1, Math.round((s.pct ?? 50) / 10))); const p = flightPlan(c, lv); return n + plateausFor(p, hazardsFor(p)).length; }, 0);
  assert.ok(total > 0, 'some circuit has a plateau');
});

test('dogfight: approach, tail, they fire when slow, damage carries over', () => {
  const df = new Dogfight();
  assert.deepEqual(df.start({ minK: 4, attackK: 6 }), ['approach']);
  assert.ok(run(df, 4.1, 5).includes('tail'));
  const ev = run(df, 3.5, 3);
  assert.ok(ev.includes('firing'));
  const hits = ev.filter((e) => e === 'hit').length;
  assert.ok(hits >= 2, `hits ${hits}`);
  assert.equal(df.hull, 100 - hits * 8);
  assert.equal(df.points, -hits * 10);
  assert.ok(run(df, 0.5, 5).includes('ceasefire'));
  assert.deepEqual(df.abort(), ['gone']);
  assert.equal(df.state, 'idle');
  assert.equal(df.hull, 100 - hits * 8, 'damage stays after they leave');
});

test('dogfight: loop at attack speed, kill, heart repairs', () => {
  const df = new Dogfight();
  df.hull = 60;
  df.start({ minK: 4, attackK: 6 });
  run(df, 4.1, 5);
  assert.ok(!run(df, 1.0, 6.5).includes('loop'), 'needs to hold the speed');
  const ev = run(df, 6, 6.5);
  assert.deepEqual(ev.filter((e) => ['loop', 'shoot', 'kill'].includes(e)), ['loop', 'shoot', 'kill']);
  assert.equal(df.state, 'heart');
  assert.equal(df.points, 100);
  assert.deepEqual(df.abort(), [], "can't escape after the loop");
  assert.deepEqual(df.passHeart(), ['heal', 'repaired']);
  assert.equal(df.hull, 100);
  assert.equal(df.points, 150);
  assert.equal(df.kills, 1);
});

test('dogfight: critical once, hull floors at 0', () => {
  const df = new Dogfight();
  df.start({ minK: 4, attackK: 6 }); run(df, 4.1, 5);
  const ev = run(df, 30, 1);
  assert.equal(ev.filter((e) => e === 'critical').length, 1);
  assert.equal(df.hull, 0);
});

test('dogfight callouts say both speeds', () => {
  const c = new Callouts({ rng: () => 0.3 });
  c.dogfight('approach', { minK: 4, attackK: 6 });
  const l = c.pop(100);
  assert.match(l.text, /4/); assert.match(l.text, /6/);
  c.dogfight('firing', { minK: 4 });
  assert.match(c.pop(100.5).text, /fir|Shots/i);
});
