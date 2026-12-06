// Mission map: one picture of a mission – terrain, resistance, and every obstacle.
//   coloured bands  = terrain (meadows, desert, snow, volcano, lagoon)
//   mountains       = resistance level per segment
//   yellow line     = resistance you'll get (incl. take-off effort and ridge climbs)
//   ▲ brown         = rock ridge (clear it by keeping your pace = altitude)
//   red band (top)  = enemy zone
//   green +         = fuel station (recovery: shield & armour repair)
//   dark band (low) = narrow gorge
//   ✈               = carrier take-off

const NS = 'http://www.w3.org/2000/svg';
const BAND = ['#3c9a3f', '#d99a48', '#cfe3f7', '#5a2a20', '#19c5be'];
const MOUNTAIN = ['#1f5a2a', '#9c4f22', '#8899b0', '#2a1c1f', '#1f8f8a'];

const el = (name, attrs = {}, text) => {
  const n = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  if (text != null) n.textContent = text;
  return n;
};

export function renderMissionMap(svg, plan, { maxLevel = 16, compact = false } = {}) {
  svg.replaceChildren();
  const W = 1000, H = compact ? 120 : 220;
  const top = compact ? 14 : 26, bottom = compact ? 6 : 26;
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('preserveAspectRatio', 'none');
  const x = (t) => (t / plan.total) * W;
  const y = (lvl) => H - bottom - (lvl / maxLevel) * (H - top - bottom);

  // terrain bands
  for (const s of plan.segs) svg.append(el('rect', { x: x(s.start), y: 0, width: Math.max(1, x(s.end) - x(s.start)), height: H, fill: BAND[s.biome], opacity: 0.28 }));
  // enemy zones (top strip)
  for (const [a, b] of plan.enemyZones) svg.append(el('rect', { x: x(a), y: 0, width: Math.max(2, x(b) - x(a)), height: compact ? 5 : 9, fill: '#ff4b4b', opacity: 0.85 }));
  // mountains = planned segment level
  let d = `M 0 ${H}`;
  for (const s of plan.segs) d += ` L ${x(s.start)} ${y(s.level)} L ${x(s.end)} ${y(s.level)}`;
  d += ` L ${W} ${H} Z`;
  svg.append(el('path', { d, fill: '#000', opacity: 0.25 }));
  for (const s of plan.segs) {
    const peak = (x(s.start) + x(s.end)) / 2;
    svg.append(el('path', { d: `M ${x(s.start)} ${H} L ${x(s.start)} ${y(s.level) + 6} L ${peak} ${y(s.level)} L ${x(s.end)} ${y(s.level) + 6} L ${x(s.end)} ${H} Z`, fill: MOUNTAIN[s.biome], opacity: 0.85 }));
  }
  // gorges (bottom strip)
  for (const [a, b] of plan.gorges) svg.append(el('rect', { x: x(a), y: H - (compact ? 4 : 8), width: Math.max(2, x(b) - x(a)), height: compact ? 4 : 8, fill: '#111', opacity: 0.9 }));
  // fuel stations
  for (const [a, b] of plan.stations) {
    const cx = (x(a) + x(b)) / 2, cy = compact ? H - 16 : H - 40, r = compact ? 6 : 10;
    svg.append(el('circle', { cx, cy, r, fill: '#3ddc97', stroke: '#063', 'stroke-width': 2 }));
    svg.append(el('path', { d: `M ${cx - r * 0.55} ${cy} H ${cx + r * 0.55} M ${cx} ${cy - r * 0.55} V ${cy + r * 0.55}`, stroke: '#063', 'stroke-width': compact ? 2 : 3 }));
  }
  // resistance line (what the machine will do)
  let line = '';
  plan.resistance.forEach(([t, l], i) => { line += `${i ? ' L' : 'M'} ${x(t)} ${i ? y(plan.resistance[i - 1][1]) : y(l)} L ${x(t)} ${y(l)}`; });
  svg.append(el('path', { d: line, fill: 'none', stroke: '#ffd23f', 'stroke-width': compact ? 3 : 4, 'vector-effect': 'non-scaling-stroke' }));
  // ridges
  for (const r of plan.ridges) {
    const s = plan.segs.find((g) => r.t >= g.start && r.t <= g.end) ?? plan.segs[0];
    const cx = x(r.t), base = y(s.level) - 2, h = compact ? 12 : 22, w = compact ? 9 : 16;
    svg.append(el('path', { d: `M ${cx - w} ${base} L ${cx} ${base - h} L ${cx + w} ${base} Z`, fill: '#7a5a3a', stroke: '#ffd23f', 'stroke-width': 2, 'vector-effect': 'non-scaling-stroke' }));
  }
  // take-off
  svg.append(el('text', { x: 6, y: y(plan.takeoffLevel) - 6, fill: '#fff', 'font-size': compact ? 16 : 24 }, '✈'));
  if (!compact) {
    const mins = Math.floor(plan.total / 60);
    const step = Math.max(1, Math.ceil(mins / 8));
    for (let m = 0; m <= mins; m += step) svg.append(el('text', { x: x(m * 60) + 3, y: H - 12, fill: '#ffffffaa', 'font-size': 14 }, `${m}′`));
  }
}

/** One-line counts for the briefing. */
export function planSummary(plan) {
  return {
    ridges: plan.ridges.length,
    enemyZones: plan.enemyZones.length,
    stations: plan.stations.length,
    gorges: plan.gorges.length,
    levels: `${plan.minLevel}–${plan.maxLevel}`,
  };
}
