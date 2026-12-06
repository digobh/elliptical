import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GameRules } from '../game/rules.js';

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
