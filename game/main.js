// Quiver Raid – the elliptical workout as an 80s arcade chase.
// Reuses the main app's modules (machine drivers, workout engine, circuits,
// coach voice, history) read-only; game logic is in rules.js and the look in
// themes/. Workouts played here are saved to the same history.

import { pickAndConnect } from '../src/ble/connect.js?v=53';
import { FtmsMachine } from '../src/ble/ftms-device.js?v=53';
import { SimulatedMachine } from '../src/ble/simulator.js?v=53';
import { CIRCUITS, totalDuration, pctToLevel } from '../src/workout/circuits.js?v=53';
import { applyDuration, durationLimits } from '../src/workout/duration.js?v=53';
import { WorkoutEngine } from '../src/workout/engine.js?v=53';
import { DIFFICULTIES, DIFFICULTY_KEYS, applyDifficulty, ceilingFor } from '../src/workout/difficulty.js?v=53';
import { CadenceCoach, MovementWatcher } from '../src/workout/coach.js?v=53';
import { WorkoutRecorder } from '../src/workout/recorder.js?v=53';
import { saveWorkout } from '../src/workout/history.js?v=53';
import { CoachAudio } from '../src/ui/coach-audio.js?v=53';
import { CoachTalk, isHard } from '../src/workout/talk.js?v=53';
import { Voice } from '../src/ui/voice.js?v=53';
import { describeError } from '../src/errors.js?v=53';
import { segClipId } from '../tools/voice-script.mjs?v=53';
import { GameRules, GAME_NAME, biomeFor } from './rules.js?v=53';
import { createCanyonJet } from './themes/canyon-jet.js?v=53';
import { createCanyon3D } from './themes/canyon-3d.js?v=53';
import { missionPlan, takeoffLevel, TAKEOFF_BOOST_S, RIDGE_BOOST } from './plan.js?v=53';
import { renderMissionMap, planSummary } from './map.js?v=53';

const $ = (id) => document.getElementById(id);
const fmt = (s) => { s = Math.max(0, Math.ceil(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const levelClip = (l) => `level-${Math.max(1, Math.min(16, Math.round(l)))}`;
const show = (id) => ['title', 'missions', 'briefing', 'play', 'debrief'].forEach((x) => { $(x).hidden = x !== id; });
const log = (m) => { const l = $('g-log'); l.textContent = `${new Date().toLocaleTimeString()} ${m}\n${l.textContent}`.slice(0, 4000); };
// Shared preferences with Elliptical Circuits (same storage keys).
const pref = (k, d) => { try { const v = localStorage.getItem(`pref-${k}`); return v == null ? d : JSON.parse(v); } catch { return d; } };
const setPref = (k, v) => { try { localStorage.setItem(`pref-${k}`, JSON.stringify(v)); } catch { /* ignore */ } };
const HS_KEY = 'quiver-raid-highscores';
const highScores = () => { try { return JSON.parse(localStorage.getItem(HS_KEY) || '{}'); } catch { return {}; } };

let machine = null;
let lastData = {};
let lastDataAt = 0;
let game = null; // everything about the mission in progress

// ---------- Audio: Jessica + 8-bit sound effects ----------
let audio = null;
const APP_VERSION = new URL(import.meta.url).searchParams.get('v') ?? '';
const coachAudio = new CoachAudio({ base: '../assets/voice/jessica', version: APP_VERSION });
coachAudio.load().catch((e) => log(`voice: ${describeError(e)}`));
const voice = new Voice();
function unlockAudio() {
  audio ??= new (window.AudioContext || window.webkitAudioContext)();
  audio.resume?.();
  coachAudio.attach(audio);
}
function speak(ids, priority = 1) {
  if (!pref('voice', true)) return;
  coachAudio.play(ids, { priority, fallback: (t) => voice.say(t) });
  if (game?.talk) game.talk.spoke(game.engine.elapsed);
}
/** Tiny synth for chiptune-style effects. */
function sfx(kind) {
  if (!audio) return;
  const t = audio.currentTime;
  const tone = (f, start, dur, type = 'square', vol = 0.08, to) => {
    const o = audio.createOscillator(), g = audio.createGain();
    o.type = type; o.frequency.setValueAtTime(f, t + start);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t + start + dur);
    g.gain.setValueAtTime(vol, t + start); g.gain.exponentialRampToValueAtTime(0.001, t + start + dur);
    o.connect(g).connect(audio.destination); o.start(t + start); o.stop(t + start + dur);
  };
  if (kind === 'hit') { tone(220, 0, 0.35, 'sawtooth', 0.12, 40); tone(90, 0.05, 0.4, 'square', 0.1, 30); }
  if (kind === 'combo') tone(880, 0, 0.08), tone(1320, 0.08, 0.1);
  if (kind === 'win') [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.09, 0.12));
  if (kind === 'fail') tone(330, 0, 0.25, 'triangle', 0.1, 160);
  if (kind === 'challenge') tone(660, 0, 0.1), tone(660, 0.15, 0.1), tone(990, 0.3, 0.2);
  if (kind === 'shield') tone(523, 0, 0.1, 'triangle'), tone(784, 0.1, 0.15, 'triangle');
  if (kind === 'warn') tone(1200, 0, 0.06, 'square', 0.05);
  if (kind === 'pop') tone(700, 0, 0.08, 'square', 0.06, 120);
  if (kind === 'takeoff') tone(180, 0, 1.2, 'sawtooth', 0.06, 700);
  if (kind === 'splash') { tone(400, 0, 0.6, 'sawtooth', 0.1, 50); tone(120, 0.05, 0.8, 'triangle', 0.1, 40); }
}

// ---------- Connect ----------
if (!FtmsMachine.isSupported()) {
  $('g-ble').disabled = true;
  $('g-warn').hidden = false;
  $('g-warn').textContent = 'No Bluetooth in this browser – use Bluefy (iPhone) or Chrome. Simulator works anywhere.';
}
async function useMachine(m, connected) {
  m.addEventListener('data', (e) => { lastData = { ...lastData, ...e.detail }; lastDataAt = Date.now(); });
  m.addEventListener('disconnect', onDisconnect);
  if (!connected) await m.connect();
  machine = m;
  $('g-status').textContent = m.kind === 'sim' ? 'SIMULATOR' : (m.profile?.name ?? m.name).toUpperCase();
  renderMissions();
  show('missions');
}
$('g-ble').onclick = async () => {
  unlockAudio();
  $('g-ble').disabled = true; $('g-ble').textContent = 'CONNECTING…';
  try {
    await useMachine(await pickAndConnect({ encoding: 'auto', rawLog: false, onLog: log }), true);
  } catch (e) {
    $('g-warn').hidden = false; $('g-warn').textContent = describeError(e);
  } finally { $('g-ble').disabled = false; $('g-ble').textContent = 'CONNECT MACHINE'; }
};
$('g-sim').onclick = () => { unlockAudio(); useMachine(new SimulatedMachine(), false); };

// ---------- Missions ----------
// Difficulty and time per mission, shared with Elliptical Circuits (same keys).
const diffFor = (id) => pref(`diff-${id}`, pref('diff', 'intermediate'));
const timeFactor = (base) => (base.fixedTime ? null : pref(`time-${base.id}`, null));

/** The mission as it will be flown: difficulty + chosen time, with its levels and plan. */
function buildMission(base, difficulty) {
  const withDiff = applyDifficulty(base, difficulty);
  const suggestedS = totalDuration(withDiff);
  const f = timeFactor(base);
  const circuit = { ...applyDuration(withDiff, f == null ? null : Math.round((suggestedS * f) / 60) * 60), suggestedS };
  const range = machine?.range ?? { min: 1, max: 16, step: 1 };
  const ceiling = ceilingFor(difficulty, range);
  const levels = circuit.segments.map((sg) => pctToLevel(sg.pct, { ...range, max: ceiling }));
  return { circuit, ceiling, levels, plan: missionPlan(circuit, levels, range, ceiling), range };
}

function renderMissions() {
  const view = pref('view', '3d');
  $('g-view').replaceChildren(...[['3d', '3D'], ['2d', 'RETRO 2D']].map(([k, label]) => {
    const b = document.createElement('button');
    b.textContent = label;
    b.className = k === view ? 'on' : '';
    b.onclick = () => { setPref('view', k); renderMissions(); };
    return b;
  }));
  const hs = highScores();
  $('g-list').replaceChildren(...CIRCUITS.map((base) => {
    const diff = diffFor(base.id);
    const m = buildMission(base, diff);
    const btn = document.createElement('button');
    btn.className = 'mission';
    btn.innerHTML = '<span class="t"></span><svg class="mmap"></svg><span class="d"></span><span class="hs"></span>';
    btn.querySelector('.t').textContent = base.name.toUpperCase();
    renderMissionMap(btn.querySelector('svg'), m.plan, { maxLevel: m.range.max, compact: true });
    const sum = planSummary(m.plan);
    btn.querySelector('.d').textContent = `${fmt(m.plan.total)} · ${DIFFICULTIES[diff].label.toUpperCase()} · ${sum.ridges} RIDGES · ${sum.stations} STATIONS`;
    const best = hs[`${base.id}/${diff}`];
    btn.querySelector('.hs').textContent = best ? `HI-SCORE ${best.toLocaleString()}` : 'NO SCORE YET';
    btn.onclick = () => openBriefing(base);
    return btn;
  }));
}

// ---------- Briefing: map, difficulty, time, launch ----------
function openBriefing(base) {
  const diff = diffFor(base.id);
  const m = buildMission(base, diff);
  $('b-title').textContent = base.name.toUpperCase();
  $('b-desc').textContent = base.description;
  renderMissionMap($('b-map'), m.plan, { maxLevel: m.range.max });
  const sum = planSummary(m.plan);
  $('b-stats').innerHTML = '';
  for (const [k, v] of [['TIME', fmt(m.plan.total)], ['LEVELS', sum.levels], ['RIDGES', sum.ridges], ['ENEMY ZONES', sum.enemyZones], ['STATIONS', sum.stations], ['GORGES', sum.gorges]]) {
    const d = document.createElement('div'); d.innerHTML = '<b></b><span></span>';
    d.querySelector('b').textContent = v; d.querySelector('span').textContent = k; $('b-stats').append(d);
  }
  $('b-diff').replaceChildren(...DIFFICULTY_KEYS.map((k) => {
    const b = document.createElement('button');
    b.textContent = `${DIFFICULTIES[k].label.toUpperCase()} · MAX ${ceilingFor(k, m.range)}`;
    b.className = k === diff ? 'on' : '';
    b.onclick = () => { setPref(`diff-${base.id}`, k); setPref('diff', k); openBriefing(base); };
    return b;
  }));
  // total time (not for fixed protocols)
  const tb = $('b-time');
  if (base.fixedTime) {
    tb.innerHTML = `<span class="tval">${fmt(m.plan.total)}</span><span class="small dim">FIXED PROTOCOL</span>`;
  } else {
    const { min, max } = durationLimits(m.circuit.suggestedS);
    const minutes = Math.round(m.plan.total / 60);
    const custom = timeFactor(base) != null;
    tb.innerHTML = '<button class="pbtn tbtn">−</button><span class="tval"></span><button class="pbtn tbtn">+</button><button class="pbtn tbtn reset">RESET</button>';
    tb.querySelector('.tval').textContent = custom ? `${fmt(m.plan.total)} (SUGGESTED ${fmt(m.circuit.suggestedS)})` : `${fmt(m.plan.total)} SUGGESTED`;
    const set = (mins) => { setPref(`time-${base.id}`, Math.abs(mins * 60 - m.circuit.suggestedS) < 30 ? null : (mins * 60) / m.circuit.suggestedS); openBriefing(base); };
    const [minus, plus, reset] = tb.querySelectorAll('button');
    minus.disabled = minutes <= min; plus.disabled = minutes >= max; reset.hidden = !custom;
    minus.onclick = () => set(Math.max(min, minutes - 1));
    plus.onclick = () => set(Math.min(max, minutes + 1));
    reset.onclick = () => { setPref(`time-${base.id}`, null); openBriefing(base); };
  }
  $('b-launch').onclick = () => startMission(base, diff);
  show('briefing');
  window.scrollTo(0, 0);
}
$('b-back').onclick = () => { renderMissions(); show('missions'); };

/** Workout engine with the game's resistance boosts (take-off effort, ridge climbs). */
class GameEngine extends WorkoutEngine {
  constructor(m) { super(m); this.boost = { min: null, add: 0 }; }
  levelFor(index) {
    const base = super.levelFor(index);
    if (index !== this.index) return base;
    const r = this.machine.range;
    let l = base + (this.boost.add ?? 0);
    if (this.boost.min != null) l = Math.max(l, this.boost.min);
    return Math.max(r.min, Math.min(r.max, l));
  }
  setBoost(b) {
    if (b.min === this.boost.min && b.add === this.boost.add) return;
    this.boost = b;
    if (this.index >= 0) this._apply();
  }
}

// ---------- Mission ----------
// View: 3D chase camera (default) or the retro 2D top-down. Each needs its own canvas.
let theme = null, themeView = null;
function useView(view) {
  if (theme && themeView === view) return;
  theme?.destroy?.();
  const old = $('g-canvas');
  const canvas = document.createElement('canvas');
  canvas.id = 'g-canvas';
  canvas.className = view === '3d' ? 'view3d' : 'view2d';
  canvas.setAttribute('aria-label', 'Game');
  old.replaceWith(canvas);
  try {
    theme = view === '3d' ? createCanyon3D(canvas) : createCanyonJet(canvas);
    themeView = view;
  } catch (e) {
    log(`3D not available (${describeError(e)}), using retro view`);
    const c2 = document.createElement('canvas'); c2.id = 'g-canvas'; c2.className = 'view2d'; canvas.replaceWith(c2);
    theme = createCanyonJet(c2); themeView = '2d';
  }
}

function startMission(base, difficulty) {
  unlockAudio();
  useView(pref('view', '3d'));
  const mission = buildMission(base, difficulty);
  const circuit = mission.circuit;
  const engine = new GameEngine(machine);
  engine.load(circuit);
  engine.setCeiling(mission.ceiling);
  engine.setBoost({ min: takeoffLevel(machine.range, mission.ceiling), add: 0 });   // take-off effort from the start
  game = {
    base, circuit, difficulty, engine, plan: mission.plan, takeoffAt: null,
    takeoffLevel: takeoffLevel(machine.range, mission.ceiling),
    rules: new GameRules({ difficulty }),
    coach: new CadenceCoach(),
    watcher: new MovementWatcher({ stopAfterS: 15 }),
    talk: new CoachTalk({ chattiness: { quiet: [1e9, 1e9], normal: [120, 180], chatty: [60, 90] }[pref('chatty', 'chatty')] ?? [60, 90] }),
    recorder: new WorkoutRecorder({ circuit: { ...circuit, name: `${GAME_NAME}: ${circuit.name}` }, difficulty, machineKind: machine.kind }),
    lastLevel: null, levelUp: false, autoPaused: false, pace: null, goal: null, biome: null, warnedWave: false, moving: false,
  };
  engine.addEventListener('segment', (e) => {
    const { index, segment, level } = e.detail;
    game.levelUp = game.lastLevel != null && level > game.lastLevel;
    game.lastLevel = level;
    const segs = circuit.segments;
    let ids;
    if (index === 0 && segment.kind === 'warmup') ids = ['start', levelClip(level)];
    else if (segment.kind === 'cooldown') ids = ['cooldown-start', levelClip(level)];
    else ids = [segClipId(segment.label), levelClip(level), ...(index === segs.length - 1 ? ['last-segment'] : [])];
    speak(ids, 2);
  });
  engine.addEventListener('state', (e) => {
    const s = e.detail.state;
    $('g-start').textContent = s === 'running' ? 'PAUSE' : 'GO';
    if (s === 'running') { machine.startWorkout?.(); wake(true); } else wake(false);
    if (s === 'finished') finishMission();
  });
  $('g-start').textContent = 'START';
  $('g-sim-panel').hidden = machine.kind !== 'sim';
  $('h-challenge').hidden = true;
  show('play');
  game.ticker = setInterval(() => engine.update(), 250);
  game.sampler = setInterval(everySecond, 1000);
  game.last = performance.now();
  requestAnimationFrame(loop);
}

/** Animation + game physics, every frame. */
function loop(now) {
  if (!game) return;
  const dt = Math.min(0.1, (now - game.last) / 1000);
  game.last = now;
  const { engine, rules, circuit } = game;
  const running = engine.state === 'running';
  const idx = Math.max(0, engine.index);
  const seg = circuit.segments[idx];
  const segStart = circuit.segments.slice(0, idx).reduce((a, x) => a + x.duration, 0);
  const segRemaining = seg.duration - (engine.elapsed - segStart);
  const range = machine.range;
  const level = engine.levelFor(idx);
  const prevLevel = idx > 0 ? engine.levelFor(idx - 1) : level;
  const nseg = circuit.segments[idx + 1];
  const next = nseg ? { level: engine.levelFor(idx + 1), kind: nseg.kind ?? 'work', inS: segRemaining, hard: isHard(nseg) } : null;
  if (running) {
    const events = rules.step(dt, { pace: game.pace, seg, segIndex: idx, hard: isHard(seg), levelUp: game.levelUp,
      segRemaining, level, prevLevel, range, next, moving: game.moving });
    game.levelUp = false;
    events.forEach(onGameEvent);
    // Resistance boosts: take-off effort (until 20 s after lift-off), +2 while climbing to a ridge.
    const takeoffActive = game.takeoffAt == null || engine.elapsed < game.takeoffAt + TAKEOFF_BOOST_S;
    const ridgeActive = (seg.kind ?? 'work') !== 'recover' && rules.ridges.some((r) => !r.resolved);
    engine.setBoost({ min: takeoffActive ? game.takeoffLevel : null, add: ridgeActive ? RIDGE_BOOST : 0 });
  }
  const frac = (l) => (l - range.min) / Math.max(1, range.max - range.min);
  const gorge = (sg) => (isHard(sg) ? 0.25 : 0);     // hard segments squeeze into a narrow gorge
  const zone = { biome: biomeFor(level, range, seg.kind ?? 'work'), width: Math.min(1, frac(level) + gorge(seg)), kind: seg.kind ?? 'work' };
  if (zone.biome !== game.biome && running) {
    if (game.biome != null) banner(theme.biomeName(zone.biome), 'good');
    game.biome = zone.biome;
  }
  const shooting = (game.pace ?? 0) >= rules.c.shootPace && rules.enemies.some((e) => !e.resolved && e.d < 0.7);
  theme.frame(dt, {
    speed: running ? Math.max(0.2, game.pace ?? 1) : 0, paused: !running,
    segIndex: idx, zone,
    next: next ? { biome: biomeFor(next.level, range, next.kind), width: Math.min(1, frac(next.level) + gorge(nseg)), kind: next.kind, inS: next.inS } : null,
    alt: rules.altitude, flight: rules.flight, ridges: rules.ridges,
    gap: rules.gap, maxGap: rules.c.maxGap, chasing: running && rules.chaserSpeed > 0,
    invulnerable: rules.invulnerable, enemies: rules.enemies, shooting,
  });
  renderHud(level, seg, segRemaining);
  requestAnimationFrame(loop);
}

function onGameEvent(e) {
  theme.event(e);
  if (e.type === 'hit' && e.by !== 'splash') { sfx('hit'); banner(e.shields > 0 ? 'SHIELD LOST!' : 'HIT!', 'bad'); navigator.vibrate?.(200); }
  if (e.type === 'combo') sfx('combo');
  if (e.type === 'takeoff' && e.from === 'deck') game.takeoffAt = game.engine.elapsed;
  if (e.type === 'takeoff') { sfx('takeoff'); banner(e.from === 'deck' ? 'TAKE OFF!' : 'AIRBORNE!', 'good'); }
  if (e.type === 'splash') { sfx('splash'); banner('SPLASH!', 'bad'); navigator.vibrate?.([120, 60, 120]); }
  if (e.type === 'ridge-ahead') { sfx('warn'); banner('RIDGE AHEAD – CLIMB!', 'bad'); }
  if (e.type === 'ridge-clear') { sfx('win'); banner(`CLEARED +${e.bonus.toLocaleString()}`, 'good'); }
  if (e.type === 'ridge-hit') { sfx('hit'); banner('TOO LOW!', 'bad'); }
  if (e.type === 'enemy-wave' && !game.warnedWave) { banner('INCOMING!', 'bad'); sfx('warn'); }
  if (e.type === 'enemy-wave') game.warnedWave = true;
  if (e.type === 'enemy-down') { sfx('pop'); }
  if (e.type === 'enemy-hit') { sfx('hit'); banner(`ARMOUR ${e.armor}%`, 'bad'); navigator.vibrate?.(80); }
  if (e.type === 'shield-up') { sfx('shield'); banner('+1 SHIELD', 'good'); }
  if (e.type === 'station') banner('FUEL STATION', 'good');
  if (e.type === 'fuel-low') { sfx('warn'); banner('LOW FUEL', 'bad'); }
  if (e.type === 'challenge-start') {
    sfx('challenge');
    $('h-ch-title').textContent = e.challenge.title.toUpperCase();
    $('h-ch-text').textContent = e.challenge.text;
    $('h-challenge').hidden = false;
  }
  if (e.type === 'challenge-win') { sfx('win'); $('h-challenge').hidden = true; banner(`+${e.bonus.toLocaleString()}`, 'good'); }
  if (e.type === 'challenge-fail') { sfx('fail'); $('h-challenge').hidden = true; banner('MISSED', 'bad'); }
}

let bannerTimer = null;
function banner(text, cls = '') {
  const b = $('h-banner');
  b.textContent = text; b.className = `banner ${cls}`; b.hidden = false;
  b.style.animation = 'none'; void b.offsetWidth; b.style.animation = '';
  clearTimeout(bannerTimer);
  bannerTimer = setTimeout(() => { b.hidden = true; }, 1600);
}

function renderHud(level, seg, segRemaining) {
  const { rules, engine } = game;
  $('h-score').textContent = Math.round(rules.score).toLocaleString();
  $('h-combo').textContent = `×${rules.combo}`;
  $('h-shields').textContent = '♥'.repeat(rules.shields) + '♡'.repeat(rules.c.maxShields - rules.shields);
  $('h-fuel').style.width = `${rules.fuel}%`;
  $('h-fuel').style.background = rules.fuel < 20 ? 'var(--red)' : 'var(--green)';
  $('h-armor').style.width = `${rules.armor}%`;
  $('h-armor').style.background = rules.armor < 50 ? 'var(--red)' : 'var(--blue)';
  const gp = Math.round((rules.gap / rules.c.maxGap) * 100);
  $('h-gap').style.height = `${gp}%`;
  $('h-gap').style.background = gp < 30 ? 'var(--red)' : gp < 60 ? 'var(--yellow)' : 'var(--green)';
  $('h-seg').textContent = engine.state === 'idle' ? 'READY' : seg.label.toUpperCase();
  $('h-left').textContent = fmt(segRemaining);
  $('h-level').textContent = level;
  $('g-time').textContent = `${fmt(engine.elapsed)} / ${fmt(engine.total)}`;

  // Speed vs goal – the heart of the game
  const cur = lastData.cadence, goal = game.goal;
  $('sp-now').textContent = cur != null ? Math.round(cur) : '–';
  $('sp-goal').textContent = goal != null ? goal : (game.coach.learning && engine.state === 'running' ? '…' : '–');
  const meter = $('sp-meter');
  if (cur != null && goal) {
    const r = cur / goal;
    // scale 70 %…130 % of goal across the bar
    const pos = Math.max(0, Math.min(100, ((r - 0.7) / 0.6) * 100));
    $('sp-mark').style.left = `${pos}%`;
    meter.className = `spmeter ${r < 0.9 ? 'slow' : r < 0.95 ? 'near' : r > 1.3 ? 'fast' : 'ok'}`;
    $('sp-hint').textContent = r < 0.9 ? '▲ FASTER' : r < 0.95 ? 'ALMOST' : r > 1.3 ? 'EASY…' : '✓ ON PACE';
  } else {
    meter.className = 'spmeter';
    $('sp-hint').textContent = game.coach.learning && engine.state === 'running' ? 'LEARNING YOUR PACE' : '';
  }
  $('h-alt').style.height = `${Math.round(rules.altitude * 100)}%`;
  $('h-alt').style.background = rules.altitude < 0.3 ? 'var(--red)' : rules.altitude < 0.6 ? 'var(--yellow)' : 'var(--blue)';
  const ridge = rules.ridges.find((r) => !r.resolved);
  $('h-alt-need').hidden = !ridge;
  if (ridge) $('h-alt-need').style.bottom = `${Math.round(ridge.need * 100)}%`;
  const hint = engine.state === 'idle' ? 'PRESS START, THEN PEDAL TO TAKE OFF'
    : rules.flight === 'deck' ? 'PEDAL TO TAKE OFF'
    : rules.flight === 'water' ? 'SPLASH! PEDAL TO TAKE OFF AGAIN' : '';
  $('h-flight').textContent = hint;
  $('h-flight').hidden = !hint;
  const ch = rules.challenge;
  if (ch) $('h-ch-prog').style.width = `${Math.min(100, (ch.progress / ch.need) * 100)}%`;
  if (!$('g-diag').hidden) {
    const age = lastDataAt ? ((Date.now() - lastDataAt) / 1000).toFixed(1) : '–';
    $('g-diag').textContent = `cad ${lastData.cadence ?? '–'} · ${lastData.speedKmh != null ? lastData.speedKmh.toFixed(1) : '–'} km/h · ${lastData.powerW ?? '–'} W · lvl ${lastData.resistance ?? '–'} · data ${age}s ago · ${game.watchState ?? '–'}`;
  }
}

/** Once a second: pace, coach voice, recording, auto-pause. */
function everySecond() {
  if (!game) return;
  const { engine, coach, watcher, talk, recorder } = game;
  const idx = Math.max(0, engine.index);
  const seg = game.circuit.segments[idx];
  // Auto-pause only on fresh data that keeps showing no movement for 15 s.
  const fresh = lastDataAt && Date.now() - lastDataAt < 4000;
  const status = fresh ? watcher.update(lastData, Date.now()) : 'stale';
  game.watchState = status;
  if (!fresh && engine.state === 'running' && lastDataAt) banner('SIGNAL…', '');
  if (engine.state === 'running' && status === 'stopped' && pref('autopause', true)) {
    log(`auto-pause: cad ${lastData.cadence} speed ${lastData.speedKmh} W ${lastData.powerW}`);
    engine.pause(); game.autoPaused = true; banner('PAUSED', ''); speak(['paused'], 2);
  } else if (game.autoPaused && engine.state === 'paused' && status === 'moving') {
    log('auto-resume');
    game.autoPaused = false; engine.start(); speak(['resumed'], 2);
  }
  if (engine.state !== 'running') return;
  const moving = MovementWatcher.isMoving(lastData);
  game.moving = moving;
  if (moving && (seg.kind === 'warmup' || engine.elapsed < 60)) coach.learn(lastData.cadence);
  const target = coach.targetFor(seg) ?? (coach.baseline ?? null);
  game.goal = target ?? null;
  game.pace = target && lastData.cadence != null ? lastData.cadence / target : null;
  recorder.add(engine.elapsed, engine.levelFor(idx), lastData, { targetCadence: coach.targetFor(seg), moving });
  const segStart = game.circuit.segments.slice(0, idx).reduce((a, x) => a + x.duration, 0);
  const lines = talk.tick({
    t: engine.elapsed, total: engine.total, index: idx, seg, segElapsed: engine.elapsed - segStart,
    segRemaining: seg.duration - (engine.elapsed - segStart), isLast: idx === game.circuit.segments.length - 1,
    feedback: pref('pace', true) && game.pace != null ? CadenceCoach.feedback(lastData.cadence, coach.targetFor(seg)) : null,
    moving: moving && !coachAudio.speaking,
  });
  if (lines) speak(lines, lines[0] === 'ten-seconds' || lines[0] === 'one-minute' ? 2 : 1);
}

// INFO: show what the machine is sending, plus the pause log (for troubleshooting).
$('g-info').onclick = () => { $('g-diag').hidden = !$('g-diag').hidden; $('g-log').hidden = $('g-diag').hidden; };

$('g-start').onclick = () => {
  unlockAudio();
  if (!game) return;
  if (game.engine.state === 'running') game.engine.pause(); else { game.autoPaused = false; game.engine.start(); }
};
$('g-end').onclick = () => { if (game && confirm('End the mission?')) game.engine.stop(); };

function finishMission() {
  const g = game;
  clearInterval(g.ticker); clearInterval(g.sampler);
  machine.endWorkout?.();
  speak(['complete'], 3);
  const result = g.rules.summary();
  const key = `${g.base.id}/${g.difficulty}`;
  const hs = highScores();
  const isBest = result.score > (hs[key] ?? 0);
  if (isBest) { hs[key] = result.score; try { localStorage.setItem(HS_KEY, JSON.stringify(hs)); } catch { /* ignore */ } }
  const sum = g.recorder.summary({ total: g.engine.total });
  if (sum.durationS >= 20) {
    sum.series = g.recorder.series();
    sum.ceiling = g.engine.ceiling;
    sum.maxMachineLevel = machine.range.max;
    sum.game = { name: GAME_NAME, theme: theme.name, ...result };
    saveWorkout(sum);
  }
  $('d-title').textContent = (sum.completion ?? 0) >= 0.99 ? 'MISSION COMPLETE' : 'MISSION ENDED';
  $('d-score').textContent = result.score.toLocaleString();
  $('d-best').textContent = isBest ? '★ NEW HI-SCORE ★' : `HI-SCORE ${(hs[key] ?? 0).toLocaleString()}`;
  const stats = [
    ['TIME', fmt(sum.durationS)], ['KCAL', sum.kcal], ['HITS', result.hits], ['BEST COMBO', `×${result.bestCombo}`],
    ['CHALLENGES', `${result.challengesWon}/${result.challengesWon + result.challengesLost}`], ['SHIELDS LEFT', result.shieldsLeft],
    ['ENEMIES DOWN', result.enemiesDown], ['ENEMY HITS', result.enemyHits],
    ['RIDGES CLEARED', `${result.ridgesCleared}/${result.ridgesCleared + result.ridgeHits}`], ['SPLASHES', result.crashes],
  ];
  $('d-stats').replaceChildren(...stats.map(([k, v]) => { const d = document.createElement('div'); d.innerHTML = '<b></b><span></span>'; d.querySelector('b').textContent = v; d.querySelector('span').textContent = k; return d; }));
  $('d-again').onclick = () => startMission(g.base, g.difficulty);
  game = null;
  show('debrief');
}
$('d-missions').onclick = () => { renderMissions(); show('missions'); };

// ---------- Simulator, connection loss, screen ----------
$('g-sim-cad').oninput = (e) => { $('g-sim-val').textContent = e.target.value; machine?.setCadence?.(Number(e.target.value)); };
async function onDisconnect() {
  if (game?.engine.state === 'running') { game.engine.pause(); game.resumeAfter = true; }
  banner('SIGNAL LOST', 'bad');
  speak(['lost'], 3);
  for (let i = 0; i < 15 && machine && !machine.connected && machine.reconnect; i++) {
    if (document.visibilityState === 'visible') { try { await machine.reconnect(); } catch (e) { log(describeError(e)); } }
    if (!machine.connected) await new Promise((r) => setTimeout(r, 3000));
  }
  if (machine?.connected && game) {
    game.engine.reapply();
    if (game.resumeAfter) { game.resumeAfter = false; game.engine.start(); speak(['reconnected'], 3); }
  }
}
let lock = null;
async function wake(on) {
  try { if (on) lock ??= await navigator.wakeLock?.request('screen'); else { lock?.release?.(); lock = null; } } catch { /* optional */ }
}
document.title = GAME_NAME;
