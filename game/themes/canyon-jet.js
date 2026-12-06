// Canyon Jet theme for Quiver Raid: an original 80s-style pixel-art river canyon.
// Draws only – all game logic lives in rules.js. A theme exposes:
//   frame(dt, view)  view = { playerSpeed, gap, maxGap, levelFrac, kind, invulnerable, challenge, paused }
//   event(e)         game events from rules.step() for visual effects

const W = 180, H = 320;          // logical pixels, scaled up crisply
const JET_Y = 214;

const PAL = {
  land: '#2f7d32', land2: '#3c9a3f', bank: '#1d4f20', sand: '#c9a86a',
  water: '#2b62c9', water2: '#3d78e0', foam: '#9cc3ff',
  jet: '#f4f4f4', jetTrim: '#f2c14e', jetDark: '#7a8aa0', flame: '#ff9d2e',
  drone: '#e03b3b', droneDark: '#7d1a1a', droneEye: '#ffe066',
  tree: '#174d1a', trunk: '#5b3a1e', rock: '#7b7b85',
  fuel1: '#e03b3b', fuel2: '#f4f4f4', target: '#ffcc33', white: '#ffffff', streak: 'rgba(255,255,255,0.35)',
};

// Pixel sprites: one character per pixel, '.' = transparent.
const SPRITES = {
  jet: [
    '.....w.....',
    '.....w.....',
    '....wyw....',
    '....www....',
    '...wwwww...',
    '.wwwwwwwww.',
    'wwddwwwddww',
    '....www....',
    '...wwwww...',
    '...d.w.d...',
  ],
  drone: [
    '..r.....r..',
    '.rrr...rrr.',
    'rrrrrrrrrrr',
    '.rkkkekkkr.',
    '..rrrrrrr..',
    '...r...r...',
  ],
  tree: ['..t..', '.ttt.', 'ttttt', '.ttt.', '..b..'],
  rock: ['.gg.', 'gggg', '.gg.'],
  balloon: ['.yyy.', 'yyyyy', 'yyyyy', '.yyy.', '..w..', '..w..'],
};
const COLORS = { w: PAL.jet, y: PAL.jetTrim, d: PAL.jetDark, r: PAL.drone, k: PAL.droneDark, e: PAL.droneEye, t: PAL.tree, b: PAL.trunk, g: PAL.rock };

function drawSprite(ctx, rows, x, y, override) {
  const ox = Math.round(x - rows[0].length / 2), oy = Math.round(y - rows.length / 2);
  rows.forEach((row, j) => {
    for (let i = 0; i < row.length; i++) {
      const ch = row[i];
      if (ch === '.') continue;
      ctx.fillStyle = override ?? (ch === 'y' && rows === SPRITES.balloon ? PAL.target : COLORS[ch]);
      ctx.fillRect(ox + i, oy + j, 1, 1);
    }
  });
}

// Deterministic pseudo-noise for the river's course.
const wave = (y) => Math.sin(y * 0.011) * 28 + Math.sin(y * 0.027 + 1.3) * 14 + Math.sin(y * 0.061 + 4.1) * 5;
const hash = (n) => { const x = Math.sin(n * 127.1) * 43758.5453; return x - Math.floor(x); };

export function createCanyonJet(canvas) {
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;

  let scroll = 0;           // world y of the bottom of the screen
  let width = 110;          // river width (narrows with resistance)
  let jetX = W / 2;
  let shake = 0, flash = 0;
  let droneY = H + 40;
  const particles = [];
  const streaks = [];
  const depots = [];        // world y of fuel depots
  let balloon = null;       // { y (screen), popped }

  const centerAt = (worldY) => W / 2 + wave(worldY);

  function boom(x, y, color, n = 26) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, v = 20 + Math.random() * 60;
      particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.6 + Math.random() * 0.6, color });
    }
  }

  function event(e) {
    if (e.type === 'hit') { shake = 0.5; flash = 0.25; boom(jetX, JET_Y + 6, PAL.flame); }
    if (e.type === 'station') depots.push(scroll + H + 20);
    if (e.type === 'challenge-start') balloon = { y: -10, popped: false };
    if (e.type === 'challenge-win' && balloon) { boom(jetX, balloon.y, PAL.target, 40); balloon = null; }
    if (e.type === 'challenge-fail') balloon = null;
    if (e.type === 'shield-up') flash = Math.max(flash, 0.12);
  }

  function frame(dt, v) {
    const px = v.paused ? 0 : v.playerSpeed * 2.2;  // px/s
    scroll += px * dt;
    width += ((110 - 60 * (v.levelFrac ?? 0)) - width) * Math.min(1, dt * 1.5);

    ctx.save();
    if (shake > 0) { shake -= dt; ctx.translate((Math.random() - 0.5) * 6, (Math.random() - 0.5) * 6); }

    // Land with scrolling stripes
    for (let y = 0; y < H; y += 4) {
      const wy = scroll + (H - y);
      ctx.fillStyle = Math.floor(wy / 16) % 2 ? PAL.land : PAL.land2;
      ctx.fillRect(0, y, W, 4);
    }
    // River (row by row), banks, foam
    for (let y = 0; y < H; y += 2) {
      const wy = scroll + (H - y);
      const c = centerAt(wy), half = width / 2;
      ctx.fillStyle = PAL.sand; ctx.fillRect(c - half - 4, y, width + 8, 2);
      ctx.fillStyle = PAL.bank; ctx.fillRect(c - half - 6, y, 2, 2); ctx.fillRect(c + half + 4, y, 2, 2);
      ctx.fillStyle = Math.floor(wy / 10) % 3 ? PAL.water : PAL.water2; ctx.fillRect(c - half, y, width, 2);
      if (hash(Math.floor(wy / 6)) > 0.93) { ctx.fillStyle = PAL.foam; ctx.fillRect(c - half + hash(wy) * width, y, 3, 1); }
    }
    // Scenery on the land (trees and rocks at fixed world spots)
    const first = Math.floor(scroll / 24);
    for (let k = first; k < first + H / 24 + 2; k++) {
      const wy = k * 24, y = H - (wy - scroll);
      const c = centerAt(wy), side = hash(k) > 0.5 ? 1 : -1;
      const x = c + side * (width / 2 + 14 + hash(k + 7) * 30);
      if (x > 4 && x < W - 4) drawSprite(ctx, hash(k + 3) > 0.3 ? SPRITES.tree : SPRITES.rock, x, y);
    }
    // Fuel depots on the river
    for (let i = depots.length - 1; i >= 0; i--) {
      const y = H - (depots[i] - scroll);
      if (y > H + 20) { depots.splice(i, 1); continue; }
      const c = centerAt(depots[i]);
      for (let j = 0; j < 4; j++) { ctx.fillStyle = j % 2 ? PAL.fuel2 : PAL.fuel1; ctx.fillRect(c - 10, y - 8 + j * 4, 20, 4); }
      ctx.fillStyle = '#000'; ctx.font = '6px monospace'; ctx.fillText('FUEL', c - 8, y + 1);
    }
    // Headwind streaks (harder = more)
    const want = Math.round((v.levelFrac ?? 0) * 26);
    while (streaks.length < want) streaks.push({ x: Math.random() * W, y: Math.random() * H, l: 6 + Math.random() * 10 });
    streaks.length = Math.min(streaks.length, want);
    ctx.strokeStyle = PAL.streak; ctx.lineWidth = 1;
    for (const s of streaks) {
      s.y += (px + 140) * dt; s.x -= 30 * dt;
      if (s.y > H) { s.y = -10; s.x = Math.random() * W; }
      ctx.beginPath(); ctx.moveTo(s.x, s.y); ctx.lineTo(s.x + s.l * 0.4, s.y - s.l); ctx.stroke();
    }
    // Challenge balloon ahead
    if (balloon) {
      balloon.y = Math.min(70, balloon.y + 40 * dt);
      drawSprite(ctx, SPRITES.balloon, centerAt(scroll + H - balloon.y) + Math.sin(performance.now() / 300) * 6, balloon.y);
    }

    // Jet follows the river by itself
    const targetX = centerAt(scroll + (H - JET_Y));
    jetX += (targetX - jetX) * Math.min(1, dt * 4);
    const blink = v.invulnerable > 0 && Math.floor(performance.now() / 120) % 2;
    if (!blink) {
      drawSprite(ctx, SPRITES.jet, jetX, JET_Y);
      if (!v.paused) { ctx.fillStyle = Math.random() > 0.5 ? PAL.flame : PAL.jetTrim; ctx.fillRect(Math.round(jetX) - 1, JET_Y + 6, 2, 2 + Math.round(Math.random() * 3)); }
    }

    // Pursuer: distance on screen = the real gap
    const gapPx = 14 + (v.gap / v.maxGap) * 110;
    const wantY = v.chasing ? JET_Y + gapPx : H + 40;
    droneY += (wantY - droneY) * Math.min(1, dt * 3);
    const droneX = centerAt(scroll + (H - droneY)) + Math.sin(performance.now() / 500) * 8;
    if (droneY < H + 8) {
      const danger = v.gap < v.maxGap * 0.3 && Math.floor(performance.now() / 200) % 2;
      drawSprite(ctx, SPRITES.drone, droneX, droneY, danger ? PAL.white : undefined);
    } else if (v.chasing) {
      ctx.fillStyle = PAL.drone; ctx.fillRect(W / 2 - 3, H - 6, 6, 3);
    }

    // Particles
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.life -= dt; if (p.life <= 0) { particles.splice(i, 1); continue; }
      p.x += p.vx * dt; p.y += p.vy * dt + px * dt * 0.3;
      ctx.fillStyle = p.color; ctx.fillRect(Math.round(p.x), Math.round(p.y), 2, 2);
    }
    ctx.restore();

    if (flash > 0) { flash -= dt; ctx.fillStyle = `rgba(255,255,255,${Math.min(0.7, flash * 3)})`; ctx.fillRect(0, 0, W, H); }
    if (v.paused) { ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.fillRect(0, 0, W, H); }
  }

  return { frame, event, name: 'Canyon Jet' };
}
