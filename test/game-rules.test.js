import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GameRules, biomeFor, altitudeFor } from '../game/rules.js';

const rngFrom = (seed = 1) => () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const seg = (kind, extra = {}) => ({ label: 'x', kind, pct: 50, duration: 600, ...extra });

/** Run `secs` seconds at a given pace function; collect events. */
function run(g, secs, paceAt, s = {}) {
  const events = [];
  for (let i = 0; i < secs; i++) {
    events.push(...g.step(1, { pace: paceAt(i), seg: s.seg ?? seg('work'), segIndex: s.segIndex ?? 1, hard: !!s.hard, segRemaining: 300 }));
  }
  return events;
}

test('on pace: the gap holds, combo builds, score grows, no hits', () => {
  const g = new GameRules({ rng: rngFrom(2) });
  const ev = run(g, 60, () => 1.0);
  assert.equal(g.hits, 0);
  assert.equal(g.gap, 70);
  assert.equal(g.combo, 5);                        // +1 every 10 s, capped
  assert.ok(g.score > 5000, `score ${g.score}`);
  assert.ok(ev.some((e) => e.type === 'combo'));
});

test('falling behind: the pursuer catches you, you lose a shield and get knocked back', () => {
  const g = new GameRules({ rng: rngFrom(2) });
  const ev = run(g, 45, () => 0.85);              // 15 % slow → closes 1.8/s → hit after ~39 s
  const hit = ev.find((e) => e.type === 'hit');
  assert.ok(hit && hit.shields === 2);
  assert.equal(g.hits, 1);
  assert.equal(g.combo, 1);
  assert.ok(g.gap > 0);
});

test('out of shields: the game goes on, score takes a penalty, workout never ends', () => {
  const g = new GameRules({ rng: rngFrom(2) });
  g.shields = 0;
  g.score = 10000;
  g.gap = 1;
  run(g, 1, () => 0.5);
  assert.equal(g.hits, 1);
  assert.equal(g.shields, 0);
  assert.ok(g.score < 10000);
});

test('warm-up and cool-down are calm; recovery is a fuel station that repairs a shield', () => {
  const g = new GameRules({ rng: rngFrom(2) });
  run(g, 120, () => 0.6, { seg: seg('warmup'), segIndex: 0 });
  assert.equal(g.hits, 0);                          // nobody chasing in the warm-up
  g.shields = 1; g.fuel = 10;
  const ev = run(g, 20, () => 0.9, { seg: seg('recover'), segIndex: 2 });
  assert.equal(g.shields, 2);
  assert.ok(ev.some((e) => e.type === 'station'));
  assert.ok(g.fuel > 90);
});

test('hard segments chase faster; advanced is more aggressive than beginner', () => {
  const b = new GameRules({ difficulty: 'beginner' });
  const a = new GameRules({ difficulty: 'advanced' });
  assert.ok(b.chaserFactor(seg('work'), true) < a.chaserFactor(seg('work'), true));
  assert.ok(a.chaserFactor(seg('work'), false) < a.chaserFactor(seg('work'), true));
});

test('challenges start every 2–3 min; a burst is won by going 20 % over pace', () => {
  const g = new GameRules({ rng: rngFrom(4) });
  const ev = run(g, 200, () => 1.0);
  const start = ev.find((e) => e.type === 'challenge-start');
  assert.ok(start, 'a challenge started');
  assert.ok(g.time >= 120);
  // finish whatever challenge it is with a strong, steady effort
  const g2 = new GameRules({ rng: rngFrom(4) });
  run(g2, 119, () => 1.0);
  g2.nextChallengeAt = g2.time;
  g2.challenge = null;
  const ev2 = run(g2, 1, () => 1.0);
  const ch = ev2.find((e) => e.type === 'challenge-start')?.challenge;
  assert.ok(ch);
  const pace = ch.type === 'burst' ? 1.25 : ch.type === 'escape' ? 1.4 : 1.0;
  const shieldsBefore = g2.shields;
  const ev3 = run(g2, 45, () => pace);
  assert.ok(ev3.some((e) => e.type === 'challenge-win'), `won ${ch.type}`);
  assert.equal(g2.challengesWon, 1);
  assert.ok(g2.shields >= shieldsBefore);
});

test('rubber band: repeated hits make the pursuer ease off', () => {
  const g = new GameRules();
  const before = g.chaserFactor(seg('work'), false);
  g.time = 100; g.recentHits = [40, 90];
  assert.ok(g.chaserFactor(seg('work'), false) < before);
});

test('fairness: within 5 % of the target holds the gap; 10 % behind takes about a minute to be caught', () => {
  const near = new GameRules({ rng: rngFrom(2) });
  run(near, 120, () => 0.96);
  assert.equal(near.hits, 0);
  assert.equal(near.gap, 70);
  const behind = new GameRules({ rng: rngFrom(2) });
  const ev = run(behind, 70, () => 0.9);
  const firstHit = ev.findIndex((e) => e.type === 'hit');
  assert.ok(firstHit >= 0);
  assert.ok(behind.time > 55);
});

const hillAhead = { seg: seg('work'), segIndex: 3, hard: false };
function runHill(g, secs, pace) {
  const ev = [];
  for (let i = 0; i < secs; i++) {
    ev.push(...g.step(1, { pace, seg: seg('work'), segIndex: 3, level: 5, prevLevel: 5, range: { min: 1, max: 16 },
      next: { level: 10, kind: 'work', inS: 10 }, hard: false, segRemaining: 200 }));
  }
  return ev;
}

test('a climb coming up throws enemies; on pace your guns shoot them down', () => {
  const g = new GameRules({ rng: rngFrom(3) });
  const ev = runHill(g, 20, 1.0);
  assert.ok(ev.some((e) => e.type === 'enemy-wave'));
  assert.ok(g.enemiesDown >= 3);
  assert.equal(g.enemyHits, 0);
  assert.equal(g.armor, 100);
});

test('slowing down on a climb: enemies hit you, armour drops, then a shield is lost', () => {
  const g = new GameRules({ rng: rngFrom(3) });
  const ev = runHill(g, 60, 0.8);
  assert.ok(g.enemyHits >= 6);
  assert.ok(ev.some((e) => e.type === 'hit' && e.by === 'enemy'));
  assert.ok(g.shields < 3);
});

test('no enemies on the flat (nothing harder coming)', () => {
  const g = new GameRules({ rng: rngFrom(3) });
  for (let i = 0; i < 30; i++) g.step(1, { pace: 1, seg: seg('work'), segIndex: 3, level: 5, prevLevel: 5, next: { level: 4, kind: 'work', inS: 10 }, segRemaining: 200 });
  assert.equal(g.enemyId, 0);
});

test('terrain bands by level', () => {
  const r = { min: 1, max: 16 };
  assert.deepEqual([1, 5, 9, 14, 16].map((l) => biomeFor(l, r, 'work')), [0, 1, 2, 3, 3]);
  assert.equal(biomeFor(10, r, 'recover'), 4);
});

test('slowing on a climb for 40 s costs about one shield from enemies, not all of them', () => {
  const g = new GameRules({ difficulty: 'advanced', rng: rngFrom(3) });
  const ev = runHill(g, 40, 0.8);
  const enemyShieldLosses = ev.filter((e) => e.type === 'hit' && e.by === 'enemy').length;
  assert.ok(enemyShieldLosses <= 1, `lost ${enemyShieldLosses}`);
});

function fly(g, secs, pace, extra = {}) {
  const ev = [];
  for (let i = 0; i < secs; i++) {
    ev.push(...g.step(1, { pace, moving: extra.moving ?? true, seg: extra.seg ?? seg('work'), segIndex: extra.segIndex ?? 1,
      level: extra.level ?? 5, prevLevel: 5, next: extra.next ?? null, hard: !!extra.hard, segRemaining: 300 }));
  }
  return ev;
}

test('take-off from the carrier, cruise on pace, lower when slow', () => {
  const g = new GameRules({ rng: rngFrom(5) });
  fly(g, 3, null, { moving: false, seg: seg('warmup'), segIndex: 0 });
  assert.equal(g.flight, 'deck');
  const ev = fly(g, 10, 1.0);
  assert.ok(ev.some((e) => e.type === 'takeoff' && e.from === 'deck'));
  assert.equal(g.altitude, 1);
  fly(g, 10, 0.85);
  assert.ok(Math.abs(g.altitude - altitudeFor(0.85, true)) < 0.01);
});

test('stopping: the jet sinks, splashes into the river (lose a shield), takes off again with pace', () => {
  const g = new GameRules({ rng: rngFrom(5) });
  fly(g, 10, 1.0);
  const ev = fly(g, 10, 0.3, { moving: false });
  assert.ok(ev.some((e) => e.type === 'splash'));
  assert.equal(g.flight, 'water');
  assert.equal(g.shields, 2);
  fly(g, 2, 0.7);
  assert.equal(g.flight, 'water');                     // not fast enough to take off
  const ev2 = fly(g, 4, 1.0);
  assert.ok(ev2.some((e) => e.type === 'takeoff' && e.from === 'water'));
  fly(g, 6, 1.0);
  assert.ok(g.altitude > 0.9);
});

test('ridge before a climb: high enough clears it, too low hits it', () => {
  const next = { level: 9, kind: 'work', inS: 6 };
  const high = new GameRules({ rng: rngFrom(5) });
  fly(high, 10, 1.0);
  const ev = fly(high, 8, 1.0, { next, segIndex: 2 });
  assert.ok(ev.some((e) => e.type === 'ridge-ahead'));
  assert.ok(ev.some((e) => e.type === 'ridge-clear'));
  const low = new GameRules({ rng: rngFrom(5) });
  fly(low, 10, 1.0);
  const ev2 = fly(low, 12, 0.75, { next, segIndex: 2 });
  assert.ok(ev2.some((e) => e.type === 'ridge-hit'));
  assert.ok(low.armor < 100 || low.shields < 3);
});

test('in the water nothing else hits you: only the splash costs a shield', () => {
  const g = new GameRules({ rng: rngFrom(5) });
  fly(g, 10, 1.0);
  fly(g, 8, 0.3, { moving: false });
  assert.equal(g.flight, 'water');
  const before = g.shields;
  fly(g, 30, 0.3, { moving: false, next: { level: 12, kind: 'work', inS: 6 }, segIndex: 4, hard: true });
  assert.equal(g.shields, before);
});

import { missionPlan, takeoffLevel } from '../game/plan.js';
import { CIRCUITS } from '../src/workout/circuits.js';
import { pctToLevel } from '../src/workout/circuits.js';

test('mission plan: ridges at every climb, stations at recoveries, take-off boost to level 6', () => {
  const r16 = { min: 1, max: 16, step: 1 };
  const pyr = CIRCUITS.find((c) => c.id === 'pyramid');
  const levels = pyr.segments.map((s) => pctToLevel(s.pct, { ...r16, max: 10 }));
  const plan = missionPlan(pyr, levels, r16, 10);
  assert.equal(takeoffLevel(r16), 6);
  const climbs = levels.filter((l, i) => i > 0 && l > levels[i - 1] && (pyr.segments[i].kind ?? 'work') === 'work').length;
  assert.equal(plan.ridges.filter((r) => r.boundary).length, climbs);
  assert.equal(plan.resistance[0][1], 6);                       // take-off effort
  assert.ok(plan.resistance.some(([t, l]) => t > 20 && l < 6));  // then gliding
  const hiit = CIRCUITS.find((c) => c.id === 'hiit-30-30');
  const hp = missionPlan(hiit, hiit.segments.map((s) => pctToLevel(s.pct, { ...r16, max: 10 })), r16, 10);
  assert.equal(hp.stations.length, 10);                         // ten recoveries
});

test('rules spawn hard-segment ridges on the plan schedule', () => {
  const g = new GameRules({ rng: rngFrom(5) });
  const sprint = { label: 'Sprint', kind: 'work', pct: 80, duration: 60 };
  for (let e = 0; e < 60; e++) g.step(1, { pace: 1, moving: true, seg: sprint, segIndex: 3, hard: true, level: 8, prevLevel: 8, segRemaining: 60 - e });
  const plan = missionPlan({ segments: [sprint] }, [8], { min: 1, max: 16 });
  assert.equal(g.ridgeId, plan.ridges.length);
});

test('rests stay rests: no ridge boost during recovery; short all-outs get no extra ridges', () => {
  const r16 = { min: 1, max: 16, step: 1 };
  const tab = CIRCUITS.find((c) => c.id === 'tabata');
  const levels = tab.segments.map((s) => pctToLevel(s.pct, { ...r16, max: 10 }));
  const plan = missionPlan(tab, levels, r16, 10);
  assert.equal(plan.ridges.length, 16);
  let t = 0;
  tab.segments.forEach((s, i) => {
    if (s.kind === 'recover') for (const [x, l] of plan.resistance) if (x > t && x < t + s.duration) assert.equal(l, levels[i]);
    t += s.duration;
  });
});
