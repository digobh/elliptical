// Canyon Jet theme for Quiver Raid: an original 80s-style pixel-art river canyon.
// Draws only – all game logic lives in rules.js.
//
// view (per frame) = {
//   speed (0..~2, scroll factor from your pedalling), paused, chasing, gap, maxGap, invulnerable,
//   segIndex, zone: { biome, width (0..1 narrowness), kind },  // segment you're in
//   next:  { biome, width, kind, inS } | null,            // next segment, shown ahead of you
//   enemies: rules.enemies, shooting: bool }
// event(e) = game events from rules.step()

const W = 180, H = 320;
const JET_Y = 222;
const AHEAD = JET_Y;              // screen pixels ahead of the jet

// Five terrains: meadows, desert, snow, volcano, lagoon (recovery)
const BIOMES = [
  { name: 'MEADOWS', land: ['#2f7d32', '#3c9a3f'], bank: '#1d4f20', sand: '#c9a86a', water: ['#2b62c9', '#3d78e0'], foam: '#9cc3ff', props: ['tree', 'tree', 'house', 'rock'] },
  { name: 'DESERT', land: ['#c98b3c', '#d99a48'], bank: '#8a5a22', sand: '#efd28a', water: ['#1f8f9a', '#28a7b3'], foam: '#a8f0f0', props: ['cactus', 'cactus', 'mesa', 'rock'] },
  { name: 'SNOW PEAKS', land: ['#dfe7f2', '#f4f8ff'], bank: '#8899b0', sand: '#ffffff', water: ['#5f9fd8', '#7db7ea'], foam: '#ffffff', props: ['pine', 'pine', 'cabin', 'rock'] },
  { name: 'VOLCANO', land: ['#3a2a2e', '#4a3438'], bank: '#ff6a1a', sand: '#8c3b1f', water: ['#5a1d2a', '#6e2433'], foam: '#ff9d2e', props: ['vent', 'rock', 'rock', 'vent'] },
  { name: 'LAGOON', land: ['#e9d79a', '#f2e2aa'], bank: '#c9b06a', sand: '#fff3c4', water: ['#19b5b0', '#2ccac4'], foam: '#e6fffd', props: ['palm', 'palm', 'hut', 'rock'] },
];

// Pixel sprites: one character per pixel, '.' transparent.
const SP = {
  jet: ['.....w.....', '.....w.....', '....wyw....', '....www....', '...wwwww...', '.wwwwwwwww.', 'wwddwwwddww', '....www....', '...wwwww...', '...d.w.d...'],
  drone: ['..r.....r..', '.rrr...rrr.', 'rrrrrrrrrrr', '.rkkkekkkr.', '..rrrrrrr..', '...r...r...'],
  tree: ['..t..', '.ttt.', 'ttttt', '.ttt.', '..b..'],
  pine: ['..g..', '.ggg.', '.gwg.', 'ggggg', '..b..'],
  palm: ['tt.tt', '.ttt.', '..b..', '..b..', '.bbb.'],
  cactus: ['..c..', 'c.c..', 'ccc.c', '..ccc', '..c..'],
  rock: ['.ss.', 'ssss', '.ss.'],
  house: ['..rr..', '.rrrr.', 'rrrrrr', '.wwww.', '.wbbw.'],
  cabin: ['.bbbb.', 'bbbbbb', 'wwwwww', 'b.bb.b'],
  hut: ['..yy..', '.yyyy.', 'yyyyyy', '.b..b.'],
  mesa: ['.oooo.', 'oooooo', 'oooooo'],
  vent: ['.r.r.', '..o..', '.ooo.', 'ooooo'],
  boat: ['.w.', 'www', 'bbb', 'bbb'],
  // enemies per terrain
  e0: ['g...g', '.ggg.', 'gglgg', '.g.g.'],                     // meadow hornet drone
  e1: ['wwwwwww', '...k...', '.kkkkk.', 'kkyyykk', '.kkkkk.', '..k.k..'], // desert gunship
  e2: ['...b...', '..bbb..', 'bbbbbbb', '..bbb..', '.b...b.'],  // ice interceptor
  e3: ['o.....o', 'oo.r.oo', '.orrro.', '..rrr..', '...r...'], // fire bat
};
const COL = { w: '#f4f4f4', y: '#f2c14e', d: '#7a8aa0', r: '#e03b3b', k: '#3a3f4a', e: '#ffe066', t: '#174d1a', b: '#5b3a1e', g: '#1f5a2a', c: '#2f8a3a', s: '#7b7b85', o: '#ff7a1a', l: '#9cff6a' };
const ENEMY_COL = [{ g: '#9cff6a', l: '#ffffff' }, { k: '#3a3f4a', y: '#ffd23f' }, { b: '#bfe6ff' }, { o: '#ff7a1a', r: '#ffd23f' }];

function sprite(ctx, rows, x, y, palette, flip) {
  const ox = Math.round(x - rows[0].length / 2), oy = Math.round(y - rows.length / 2);
  for (let j = 0; j < rows.length; j++) {
    const row = flip ? rows[rows.length - 1 - j] : rows[j];
    for (let i = 0; i < row.length; i++) {
      const ch = row[i];
      if (ch === '.') continue;
      ctx.fillStyle = palette?.[ch] ?? COL[ch] ?? palette?.all;
      ctx.fillRect(ox + i, oy + j, 1, 1);
    }
  }
}

const wave = (y) => Math.sin(y * 0.011) * 26 + Math.sin(y * 0.027 + 1.3) * 12 + Math.sin(y * 0.061 + 4.1) * 4;
const hash = (n) => { const x = Math.sin(n * 127.1 + 3.7) * 43758.5453; return x - Math.floor(x); };
const widthFor = (narrow) => 118 - 70 * Math.max(0, Math.min(1, narrow)); // 118 px (easy) → 48 px (max)
const mix = (a, b, t) => a + (b - a) * t;

export function createCanyonJet(canvas) {
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;

  let scroll = 0;                   // world y at the bottom of the screen
  let jetX = W / 2;
  let shake = 0, flash = 0, flashColor = '255,255,255';
  let droneY = H + 40;
  let cur = { biome: 0, width: 0, kind: 'warmup' };
  let prevZone = null;              // the zone behind us, below the jet
  let zoneStart = 0;                // world y where the current zone began
  let nextStart = null;             // world y where the next zone begins (ahead)
  let pxs = 0;                      // current scroll speed px/s
  let lastSeg = null;
  const particles = [], clouds = [], tracers = [], bridges = [];
  const enemyPos = new Map();
  for (let i = 0; i < 4; i++) clouds.push({ x: Math.random() * W, y: Math.random() * H, w: 20 + Math.random() * 30, s: 0.4 + Math.random() * 0.4 });

  const jetWorld = () => scroll + (H - JET_Y);
  const center = (wy) => W / 2 + wave(wy);
  /** Zone properties for a world y: past, current or upcoming. */
  function zoneAt(wy, next) {
    if (next && nextStart != null && wy >= nextStart) return next;
    if (prevZone && wy < zoneStart) return prevZone;
    return cur;
  }
  /** River width at a world y, blending smoothly over 40 px around boundaries. */
  function riverWidth(wy, next) {
    const z = zoneAt(wy, next);
    let w = widthFor(z.width);
    if (next && nextStart != null && Math.abs(wy - nextStart) < 40) {
      const t = (wy - (nextStart - 40)) / 80;
      w = mix(widthFor(cur.width), widthFor(next.width), Math.max(0, Math.min(1, t)));
    } else if (prevZone && Math.abs(wy - zoneStart) < 40) {
      const t = (wy - (zoneStart - 40)) / 80;
      w = mix(widthFor(prevZone.width), widthFor(cur.width), Math.max(0, Math.min(1, t)));
    }
    return w;
  }

  function boom(x, y, color, n = 24, speed = 60) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, v = 15 + Math.random() * speed;
      particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.5 + Math.random() * 0.6, color });
    }
  }

  function event(e) {
    if (e.type === 'hit') { shake = 0.5; flash = 0.3; flashColor = '255,80,80'; boom(jetX, JET_Y + 4, '#ff9d2e', 34); }
    if (e.type === 'enemy-hit') { shake = Math.max(shake, 0.25); boom(jetX, JET_Y - 2, '#ffd23f', 14); }
    if (e.type === 'enemy-down') {
      const p = enemyPos.get(e.enemy.id);
      if (p) { boom(p.x, p.y, ENEMY_COL[e.enemy.biome]?.o ?? '#ffd23f', 22, 70); tracers.push({ x: jetX, y: JET_Y - 8, tx: p.x, ty: p.y, life: 0.15 }); }
    }
    if (e.type === 'shield-up') { flash = Math.max(flash, 0.15); flashColor = '120,255,170'; }
    if (e.type === 'challenge-win') { flash = 0.2; flashColor = '255,230,90'; boom(jetX, 60, '#ffd23f', 40); }
  }

  /** Called when the workout moves to a new segment: the boundary is now under the jet. */
  function segmentChanged(zone) {
    prevZone = cur;
    cur = zone;
    zoneStart = jetWorld();
    nextStart = null;
    for (const b of bridges) if (b.tied) { b.tied = false; b.wy = zoneStart; }
  }

  function frame(dt, v) {
    // Scroll speed follows your pedalling.
    const target = v.paused ? 0 : 50 + 110 * Math.max(0, v.speed);
    pxs += (target - pxs) * Math.min(1, dt * 2);
    scroll += pxs * dt;
    if (v.zone) {
      if (v.segIndex !== lastSeg) {
        if (lastSeg == null) { cur = v.zone; zoneStart = jetWorld(); } else segmentChanged(v.zone);
        lastSeg = v.segIndex;
      } else cur = v.zone;           // e.g. the max level changed mid-segment
    }
    // Where the next segment starts, ahead of the jet (keeps landing on the jet at the change).
    if (v.next && v.next.inS != null && pxs > 1) {
      const y = jetWorld() + v.next.inS * pxs;
      if (y - jetWorld() < AHEAD + 120) {
        nextStart = nextStart == null ? y : mix(nextStart, y, Math.min(1, dt * 1.5));
        if (!bridges.some((b) => Math.abs(b.wy - nextStart) < 60)) bridges.push({ wy: nextStart, tied: true });
        for (const b of bridges) if (b.tied) b.wy = nextStart;
      } else nextStart = null;
    }
    const next = v.next;

    ctx.save();
    if (shake > 0) { shake -= dt; ctx.translate(Math.round((Math.random() - 0.5) * 6), Math.round((Math.random() - 0.5) * 6)); }

    // Terrain rows
    for (let y = 0; y < H; y += 2) {
      const wy = scroll + (H - y);
      const z = BIOMES[zoneAt(wy, next).biome] ?? BIOMES[0];
      const c = center(wy), half = riverWidth(wy, next) / 2;
      ctx.fillStyle = z.land[Math.floor(wy / 16) % 2]; ctx.fillRect(0, y, W, 2);
      ctx.fillStyle = z.sand; ctx.fillRect(c - half - 4, y, half * 2 + 8, 2);
      ctx.fillStyle = z.bank; ctx.fillRect(c - half - 6, y, 2, 2); ctx.fillRect(c + half + 4, y, 2, 2);
      ctx.fillStyle = z.water[Math.floor(wy / 10) % 3 ? 0 : 1]; ctx.fillRect(c - half, y, half * 2, 2);
      if (hash(Math.floor(wy / 6)) > 0.9) { ctx.fillStyle = z.foam; ctx.fillRect(c - half + hash(wy) * half * 2, y, 3, 1); }
    }

    // Scenery on the land, and boats on the river (fixed world spots → real sense of motion)
    const first = Math.floor(scroll / 18);
    for (let k = first; k < first + H / 18 + 2; k++) {
      const wy = k * 18, y = H - (wy - scroll);
      const z = BIOMES[zoneAt(wy, next).biome] ?? BIOMES[0];
      const c = center(wy), half = riverWidth(wy, next) / 2;
      for (const side of [-1, 1]) {
        if (hash(k * 2 + side) < 0.45) continue;
        const x = c + side * (half + 12 + hash(k + side * 7) * 46);
        if (x < 3 || x > W - 3) continue;
        const prop = z.props[Math.floor(hash(k * 3 + side) * z.props.length)];
        sprite(ctx, SP[prop], x, y);
        if (prop === 'vent' && Math.random() < 0.04) particles.push({ x, y: y - 3, vx: (Math.random() - 0.5) * 6, vy: -14, life: 0.8, color: '#777' });
      }
      if (hash(k * 5) > 0.93) sprite(ctx, SP.boat, c + (hash(k * 9) - 0.5) * half, y);
    }

    // Bridges at segment changes (pass one = you made it over the hump)
    for (let i = bridges.length - 1; i >= 0; i--) {
      const b = bridges[i];
      const y = H - (b.wy - scroll);
      if (y > H + 10) { bridges.splice(i, 1); continue; }
      if (y < -10) continue;
      const c = center(b.wy), half = riverWidth(b.wy, next) / 2;
      ctx.fillStyle = '#6b4a2b'; ctx.fillRect(c - half - 8, y - 3, half * 2 + 16, 6);
      ctx.fillStyle = '#b08a5a'; ctx.fillRect(c - half - 8, y - 2, half * 2 + 16, 1); ctx.fillRect(c - half - 8, y + 1, half * 2 + 16, 1);
      ctx.fillStyle = '#9a9a9a'; ctx.fillRect(0, y - 2, c - half - 8, 4); ctx.fillRect(c + half + 8, y - 2, W, 4);
    }

    // Headwind streaks (narrower canyon = more)
    const nStreaks = Math.round((cur.width ?? 0) * 22);
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    for (let i = 0; i < nStreaks; i++) {
      const sx = (hash(i * 13) * W + scroll * 0.3) % W, sy = ((hash(i * 7) * H + scroll * 1.6) % H);
      ctx.fillRect(Math.round(sx), Math.round(sy), 1, 5);
    }

    // Enemies coming at you
    enemyPos.clear();
    for (const e of v.enemies ?? []) {
      const c = center(jetWorld() + Math.max(0, e.d) * (AHEAD - 20));
      const half = riverWidth(jetWorld(), next) / 2;
      let x = c + e.lane * half * 0.6, y = JET_Y - Math.max(-0.3, e.d) * (AHEAD - 20);
      if (e.resolved === 'miss') x += (e.lane >= 0 ? 1 : -1) * (0.35 - e.d) * 160;
      if (e.resolved === 'down' || y > H + 10) continue;
      enemyPos.set(e.id, { x, y });
      const pal = ENEMY_COL[e.biome] ?? ENEMY_COL[0];
      const rows = SP[`e${Math.min(3, e.biome)}`];
      const flap = Math.floor(performance.now() / 150) % 2;
      sprite(ctx, flap && e.biome === 3 ? rows.map((r) => r.replace(/o/g, '.')) : rows, x, y, pal);
      if (e.biome === 1) { ctx.fillStyle = '#ddd'; ctx.fillRect(Math.round(x) - (flap ? 4 : 1), Math.round(y) - 4, flap ? 8 : 2, 1); }
    }
    // Your guns (when you're on pace and something is in range)
    if (v.shooting && !v.paused && Math.floor(performance.now() / 90) % 2) {
      ctx.fillStyle = '#ffe066';
      ctx.fillRect(Math.round(jetX) - 4, JET_Y - 14, 1, 5);
      ctx.fillRect(Math.round(jetX) + 4, JET_Y - 14, 1, 5);
    }
    for (let i = tracers.length - 1; i >= 0; i--) {
      const t = tracers[i];
      t.life -= dt; if (t.life <= 0) { tracers.splice(i, 1); continue; }
      ctx.strokeStyle = '#ffe066'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(t.x, t.y); ctx.lineTo(t.tx, t.ty); ctx.stroke();
    }

    // The jet steers itself down the river
    const targetX = center(jetWorld());
    jetX += (targetX - jetX) * Math.min(1, dt * 4);
    const blink = v.invulnerable > 0 && Math.floor(performance.now() / 120) % 2;
    if (v.flight === 'deck') {           // the carrier, until you take off
      ctx.fillStyle = '#6c7480'; ctx.fillRect(Math.round(jetX) - 8, JET_Y - 30, 16, 52);
      ctx.fillStyle = '#3b4048'; ctx.fillRect(Math.round(jetX) - 6, JET_Y - 28, 12, 48);
      ctx.fillStyle = '#f2f2f2'; for (let k = -24; k < 18; k += 6) ctx.fillRect(Math.round(jetX), JET_Y + k, 1, 3);
    }
    if (v.flight === 'water') {          // splashed down: ripples around the jet
      const r = 6 + (performance.now() / 120) % 8;
      ctx.strokeStyle = 'rgba(255,255,255,0.7)'; ctx.beginPath(); ctx.arc(jetX, JET_Y, r, 0, Math.PI * 2); ctx.stroke();
    }
    if (!blink) {
      if (v.flight === 'flying' && v.alt != null) {       // shadow offset grows with altitude
        ctx.fillStyle = 'rgba(0,0,0,0.3)';
        ctx.fillRect(Math.round(jetX + v.alt * 8) - 4, JET_Y + Math.round(v.alt * 10), 9, 3);
      }
      sprite(ctx, SP.jet, jetX, JET_Y);
      if (!v.paused) {
        ctx.fillStyle = Math.random() > 0.5 ? '#ff9d2e' : '#f2c14e';
        ctx.fillRect(Math.round(jetX) - 1, JET_Y + 6, 2, 2 + Math.round(Math.random() * (2 + v.speed * 4)));
      }
    }

    // The pursuer: on-screen distance = the real gap
    const gapPx = 14 + (v.gap / v.maxGap) * 80;
    const wantY = v.chasing ? JET_Y + gapPx : H + 40;
    droneY += (wantY - droneY) * Math.min(1, dt * 3);
    if (droneY < H + 8) {
      const dx = center(scroll + (H - droneY)) + Math.sin(performance.now() / 500) * 8;
      const danger = v.gap < v.maxGap * 0.3 && Math.floor(performance.now() / 200) % 2;
      sprite(ctx, SP.drone, dx, droneY, danger ? { r: '#ffffff', k: '#ff4b4b' } : undefined);
    }

    // Speed lines when you're flying fast
    if (v.speed > 1.05 && !v.paused) {
      ctx.fillStyle = 'rgba(255,255,255,0.5)';
      for (let i = 0; i < 10; i++) {
        const x = hash(i * 31 + Math.floor(scroll / 40)) * W, y = (hash(i * 17) * H + scroll * 3) % H;
        ctx.fillRect(Math.round(x), Math.round(y), 1, 8 + Math.round((v.speed - 1) * 30));
      }
    }

    // Particles
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.life -= dt; if (p.life <= 0) { particles.splice(i, 1); continue; }
      p.x += p.vx * dt; p.y += p.vy * dt + pxs * dt * 0.3;
      ctx.fillStyle = p.color; ctx.fillRect(Math.round(p.x), Math.round(p.y), 2, 2);
    }

    // Clouds drift past faster than the ground (parallax)
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    for (const cl of clouds) {
      cl.y += pxs * cl.s * 1.6 * dt;
      if (cl.y > H + 20) { cl.y = -30; cl.x = Math.random() * W; cl.w = 20 + Math.random() * 30; }
      ctx.fillRect(Math.round(cl.x), Math.round(cl.y), Math.round(cl.w), 8);
      ctx.fillRect(Math.round(cl.x + cl.w * 0.2), Math.round(cl.y - 4), Math.round(cl.w * 0.5), 4);
    }
    ctx.restore();

    if (flash > 0) { flash -= dt; ctx.fillStyle = `rgba(${flashColor},${Math.min(0.6, flash * 2.5)})`; ctx.fillRect(0, 0, W, H); }
    if (v.paused) { ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.fillRect(0, 0, W, H); }
  }

  return { frame, event, name: 'Canyon Jet', biomeName: (b) => BIOMES[b]?.name ?? '' };
}
