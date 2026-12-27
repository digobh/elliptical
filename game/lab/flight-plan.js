// Flight plan: a workout seen as a flight. Pure logic – unit-tested.
//
// Every workout segment becomes a phase of the flight, from its resistance
// level compared with the one before:
//   first segment         → TAKE-OFF  (runway roll, lift-off, climb-out)
//   level goes up         → CLIMB     (harder: you push to hold your height)
//   level goes down       → DESCENT   (easier)
//   level stays the same  → CRUISE
//   recovery segment      → GLIDE     (rest)
//   cool-down at the end  → LANDING   (bring her home)
// This is the base map; obstacles and scenery for each phase come later.

export const PHASES = {
  takeoff: { label: 'Take-off', icon: '🛫', color: '#7fd3ff' },
  climb: { label: 'Climb', icon: '↗', color: '#ff7a3d' },
  cruise: { label: 'Cruise', icon: '→', color: '#ffd23f' },
  descend: { label: 'Descent', icon: '↘', color: '#3ddc97' },
  glide: { label: 'Glide', icon: '〰', color: '#3ddc97' },
  landing: { label: 'Landing', icon: '🛬', color: '#b48cff' },
};

/** levels: the planned machine level of each segment. */
export function flightPlan(circuit, levels) {
  const segs = [];
  let t = 0;
  circuit.segments.forEach((s, i) => {
    const kind = s.kind ?? 'work';
    const prev = levels[i - 1];
    const last = i === circuit.segments.length - 1;
    const phase = i === 0 ? 'takeoff'
      : last && kind === 'cooldown' ? 'landing'
      : kind === 'recover' ? 'glide'
      : levels[i] > prev ? 'climb'
      : levels[i] < prev ? 'descend'
      : 'cruise';
    segs.push({ index: i, start: t, end: t + s.duration, duration: s.duration, level: levels[i], kind, label: s.label, phase, change: i === 0 ? 0 : levels[i] - prev });
    t += s.duration;
  });
  // consecutive segments with the same phase form one block on the map
  const blocks = [];
  for (const s of segs) {
    const b = blocks[blocks.length - 1];
    if (b && b.phase === s.phase && s.phase !== 'climb') b.end = s.end;
    else blocks.push({ phase: s.phase, start: s.start, end: s.end });
  }
  const work = segs.filter((s) => s.kind === 'work');
  return {
    total: t, segs, blocks,
    maxLevel: Math.max(...levels), minLevel: Math.min(...levels),
    climbs: segs.filter((s) => s.phase === 'climb').length,
    glides: segs.filter((s) => s.phase === 'glide').length,
    hardS: work.reduce((a, s) => a + s.duration, 0),
  };
}

/** Which plan segment is active at time t. */
export const segAt = (plan, t) => plan.segs.find((s) => t >= s.start && t < s.end) ?? plan.segs[plan.segs.length - 1];
