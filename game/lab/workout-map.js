// Workout map: the whole workout as one picture, like the classic app's chart,
// with the flight phase of each part on top.
//   bars        = resistance level per segment (height), width = time
//   bar colour  = warm-up / work / recovery / cool-down (like the classic app)
//   top strip   = flight phase: take-off, climb, cruise, descent, glide, landing
//   white line  = where you are now

import { PHASES } from './flight-plan.js?v=70';

const NS = 'http://www.w3.org/2000/svg';
const el = (name, attrs = {}, text) => {
  const n = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  if (text != null) n.textContent = text;
  return n;
};
const KIND = { warmup: '#4aa8ff', work: '#ff7a3d', recover: '#3ddc97', cooldown: '#9b7bff' };
const fmt = (s) => `${Math.floor(s / 60)}′`;

export function renderWorkoutMap(svg, plan, { maxLevel = 16, hazards = [], villains = [] } = {}) {
  svg.replaceChildren();
  const W = Math.max(280, Math.round(svg.clientWidth || svg.parentElement?.clientWidth || 600));
  // height follows the element (tall in the planner, compact while flying)
  const H = Math.max(70, Math.round(svg.clientHeight || 170));
  const small = H < 120;
  if (small) maxLevel = Math.min(maxLevel, plan.maxLevel + 1);   // compact: use the height for this workout's own levels
  const stripH = small ? 15 : 26, rowH = small ? 6 : 10, top = stripH + rowH + 6, bottom = small ? 12 : 18;
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  const x = (t) => (t / plan.total) * W;
  const y = (l) => H - bottom - (l / maxLevel) * (H - top - bottom);

  // grid lines every 4 levels
  for (let l = 4; l <= maxLevel; l += 4) {
    svg.append(el('line', { x1: 0, x2: W, y1: y(l), y2: y(l), stroke: '#ffffff18' }));
    if (!small) svg.append(el('text', { x: W - 2, y: y(l) - 2, fill: '#ffffff55', 'font-size': 9, 'text-anchor': 'end' }, `L${l}`));
  }
  // bars
  for (const s of plan.segs) {
    const x0 = x(s.start), w = Math.max(1, x(s.end) - x0 - 1);
    const r = el('rect', { x: x0 + 0.5, y: y(s.level), width: w, height: H - bottom - y(s.level), fill: KIND[s.kind] ?? KIND.work, rx: 2, opacity: 0.85 });
    r.dataset.index = s.index;
    svg.append(r);
    if (w >= 16) svg.append(el('text', { x: x0 + w / 2, y: y(s.level) - 2, fill: '#fff', 'font-size': small ? 8 : 10, 'font-weight': 700, 'text-anchor': 'middle' }, s.level));
  }
  // flight phase strip
  for (const b of plan.blocks) {
    const ph = PHASES[b.phase], x0 = x(b.start), w = Math.max(1, x(b.end) - x0 - 1);
    svg.append(el('rect', { x: x0 + 0.5, y: 0, width: w, height: stripH, fill: ph.color, opacity: 0.9, rx: 3 }));
    const label = w > 70 && !small ? `${ph.icon} ${ph.label}` : w > 16 ? ph.icon : '';
    if (label) svg.append(el('text', { x: x0 + w / 2, y: stripH / 2 + (small ? 3 : 4), fill: '#10131f', 'font-size': small ? 9 : 11, 'font-weight': 700, 'text-anchor': 'middle' }, label));
  }
  // canyons & caves (row under the phase strip)
  for (const h of hazards) {
    const x0 = x(h.start), w = Math.max(1, x(h.end) - x0 - 1);
    svg.append(el('rect', { x: x0 + 0.5, y: stripH + 2, width: w, height: rowH, rx: 2, fill: h.type === 'cave' ? '#7a4fd0' : '#c0703a' }));
    if (w > 34 && !small) svg.append(el('text', { x: x0 + w / 2, y: stripH + 11, fill: '#fff', 'font-size': 8, 'font-weight': 700, 'text-anchor': 'middle' }, h.type === 'cave' ? 'CAVE' : 'CANYON'));
  }
  // villain encounters (same row, crimson)
  for (const v of villains) {
    const x0 = x(v.start), w = Math.max(1, x(v.end) - x0 - 1);
    svg.append(el('rect', { x: x0 + 0.5, y: stripH + 2, width: w, height: rowH, rx: 2, fill: '#d8324a' }));
    if (w > 40 && !small) svg.append(el('text', { x: x0 + w / 2, y: stripH + 11, fill: '#fff', 'font-size': 8, 'font-weight': 700, 'text-anchor': 'middle' }, 'VILLAINS'));
  }
  // time ticks
  const mins = Math.floor(plan.total / 60), step = Math.max(1, Math.ceil(mins / Math.max(3, Math.floor(W / 60))));
  for (let m = 0; m <= mins; m += step) svg.append(el('text', { x: Math.min(W - 14, x(m * 60) + 2), y: H - 4, fill: '#ffffff99', 'font-size': small ? 8 : 10 }, fmt(m * 60)));
  // "you are here"
  const head = el('rect', { x: 0, y: 0, width: 2.5, height: H - bottom, fill: '#fff', visibility: 'hidden' });
  svg.append(head);
  return {
    setProgress(t) {
      head.setAttribute('x', Math.min(W - 2.5, x(t)));
      head.setAttribute('visibility', 'visible');
      for (const r of svg.querySelectorAll('rect[data-index]')) {
        const s = plan.segs[r.dataset.index];
        r.setAttribute('opacity', t >= s.end ? 0.4 : t >= s.start ? 1 : 0.85);
      }
    },
  };
}
