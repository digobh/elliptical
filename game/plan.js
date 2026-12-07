// Mission plan: where the obstacles are, derived from the circuit's structure
// (not random), so the mission map shows exactly what you'll fly through and
// the game can raise the resistance for take-off and before each ridge.

import { CONFIG, biomeFor, isHardSeg } from './rules.js?v=53';

/** Take-off resistance: level 6 on a 16-level machine, scaled for others, within the difficulty cap. */
export function takeoffLevel(range, ceiling = range.max) {
  const l = Math.round(range.min + ((range.max - range.min) * 5) / 15);
  return Math.min(ceiling, Math.max(range.min, l));
}
export const TAKEOFF_BOOST_S = 20;   // seconds after the start with take-off resistance
export const RIDGE_BOOST = 2;        // extra levels while climbing to clear a ridge

/**
 * circuit: segments with duration/kind/label/pct; levels: planned level per segment;
 * range: machine range; ceiling: difficulty cap.
 */
export function missionPlan(circuit, levels, range, ceiling = range.max, c = CONFIG) {
  const segs = [];
  let t = 0;
  circuit.segments.forEach((s, i) => {
    segs.push({ start: t, end: t + s.duration, level: levels[i], kind: s.kind ?? 'work', label: s.label, hard: isHardSeg(s), biome: biomeFor(levels[i], range, s.kind ?? 'work') });
    t += s.duration;
  });
  const total = t;
  const ridges = [], enemyZones = [], stations = [], gorges = [], bridges = [];
  segs.forEach((s, i) => {
    if (i > 0) bridges.push(s.start);
    const prev = segs[i - 1];
    const climb = prev && s.level > prev.level && s.kind === 'work';
    if (climb) {
      ridges.push({ t: s.start, boundary: true });
      enemyZones.push([Math.max(0, s.start - c.enemyLookaheadS), s.end]);
    } else if (s.kind === 'work' && s.hard) {
      enemyZones.push([s.start, s.end]);
    }
    if (s.kind === 'work' && s.hard) {
      gorges.push([s.start, s.end]);
      for (let k = 0; s.end - s.start >= c.minRidgeSegS; k++) {
        const spawn = s.start + 2 + c.ridgeEveryS * k;
        if (s.end - spawn <= c.ridgeTravelS + 2) break;
        ridges.push({ t: spawn + c.ridgeTravelS, boundary: false });
      }
    }
    if (s.kind === 'recover') stations.push([s.start, s.end]);
  });
  ridges.sort((a, b) => a.t - b.t);

  // Resistance you'll get: the circuit, plus take-off effort and +2 on the way up to each ridge.
  const tl = takeoffLevel(range, ceiling);
  const levelAt = (x) => {
    const s = segs.find((g) => x >= g.start && x < g.end) ?? segs[segs.length - 1];
    let l = s.level;
    if (x < TAKEOFF_BOOST_S) l = Math.max(l, tl);
    // climbing to a ridge: +2 – but never during a recovery/rest, which stays a rest
    if (s.kind !== 'recover' && ridges.some((r) => x >= r.t - c.ridgeTravelS && x < r.t)) l = Math.min(range.max, Math.max(l, s.level + RIDGE_BOOST));
    return l;
  };
  const resistance = [];
  for (let x = 0; x <= total; x += 1) {
    const l = levelAt(Math.min(x, total - 0.001));
    if (!resistance.length || resistance[resistance.length - 1][1] !== l) resistance.push([x, l]);
  }
  resistance.push([total, levelAt(total - 0.001)]);
  return { total, segs, ridges, enemyZones, stations, gorges, bridges, takeoff: [0, TAKEOFF_BOOST_S], resistance, takeoffLevel: tl,
    maxLevel: Math.max(...resistance.map((r) => r[1])), minLevel: Math.min(...resistance.map((r) => r[1])) };
}
