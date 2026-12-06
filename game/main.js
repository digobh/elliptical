// Quiver Raid – the elliptical workout as an 80s arcade chase.
// Reuses the main app's modules (machine drivers, workout engine, circuits,
// coach voice, history) read-only; game logic is in rules.js and the look in
// themes/. Workouts played here are saved to the same history.

import { pickAndConnect } from '../src/ble/connect.js?v=34';
import { FtmsMachine } from '../src/ble/ftms-device.js?v=34';
import { SimulatedMachine } from '../src/ble/simulator.js?v=34';
import { CIRCUITS, totalDuration } from '../src/workout/circuits.js?v=34';
import { WorkoutEngine } from '../src/workout/engine.js?v=34';
import { DIFFICULTIES, DIFFICULTY_KEYS, applyDifficulty, ceilingFor } from '../src/workout/difficulty.js?v=34';
import { CadenceCoach, MovementWatcher } from '../src/workout/coach.js?v=34';
import { WorkoutRecorder } from '../src/workout/recorder.js?v=34';
import { saveWorkout } from '../src/workout/history.js?v=34';
import { CoachAudio } from '../src/ui/coach-audio.js?v=34';
import { CoachTalk, isHard } from '../src/workout/talk.js?v=34';
import { Voice } from '../src/ui/voice.js?v=34';
import { describeError } from '../src/errors.js?v=34';
import { segClipId } from '../tools/voice-script.mjs?v=34';
import { GameRules, GAME_NAME } from './rules.js?v=34';
import { createCanyonJet } from './themes/canyon-jet.js?v=34';

const $ = (id) => document.getElementById(id);
const fmt = (s) => { s = Math.max(0, Math.ceil(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const levelClip = (l) => `level-${Math.max(1, Math.min(16, Math.round(l)))}`;
const show = (id) => ['title', 'missions', 'play', 'debrief'].forEach((x) => { $(x).hidden = x !== id; });
const log = (m) => { const l = $('g-log'); l.textContent = `${new Date().toLocaleTimeString()} ${m}\n${l.textContent}`.slice(0, 4000); };
// Shared preferences with Elliptical Circuits (same storage keys).
const pref = (k, d) => { try { const v = localStorage.getItem(`pref-${k}`); return v == null ? d : JSON.parse(v); } catch { return d; } };
const setPref = (k, v) => { try { localStorage.setItem(`pref-${k}`, JSON.stringify(v)); } catch { /* ignore */ } };
const HS_KEY = 'quiver-raid-highscores';
const highScores = () => { try { return JSON.parse(localStorage.getItem(HS_KEY) || '{}'); } catch { return {}; } };

let machine = null;
let lastData = {};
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
}

// ---------- Connect ----------
if (!FtmsMachine.isSupported()) {
  $('g-ble').disabled = true;
  $('g-warn').hidden = false;
  $('g-warn').textContent = 'No Bluetooth in this browser – use Bluefy (iPhone) or Chrome. Simulator works anywhere.';
}
async function useMachine(m, connected) {
  m.addEventListener('data', (e) => { lastData = { ...lastData, ...e.detail }; });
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
function renderMissions() {
  const diff = pref('diff', 'intermediate');
  $('g-diff').replaceChildren(...DIFFICULTY_KEYS.map((k) => {
    const b = document.createElement('button');
    b.textContent = DIFFICULTIES[k].label.toUpperCase();
    b.className = k === diff ? 'on' : '';
    b.onclick = () => { setPref('diff', k); renderMissions(); };
    return b;
  }));
  const hs = highScores();
  $('g-list').replaceChildren(...CIRCUITS.map((base) => {
    const c = applyDifficulty(base, diff);
    const btn = document.createElement('button');
    btn.className = 'mission';
    btn.innerHTML = '<span class="t"></span><span class="d"></span><span class="hs"></span>';
    btn.querySelector('.t').textContent = base.name.toUpperCase();
    btn.querySelector('.d').textContent = `${fmt(totalDuration(c))} · ${base.description}`;
    const best = hs[`${base.id}/${diff}`];
    btn.querySelector('.hs').textContent = best ? `HI-SCORE ${best.toLocaleString()}` : 'NO SCORE YET';
    btn.onclick = () => startMission(base, diff);
    return btn;
  }));
}

// ---------- Mission ----------
const canvas = $('g-canvas');
const theme = createCanyonJet(canvas);

function startMission(base, difficulty) {
  unlockAudio();
  const circuit = applyDifficulty(base, difficulty);
  const engine = new WorkoutEngine(machine);
  engine.load(circuit);
  engine.setCeiling(ceilingFor(difficulty, machine.range));
  game = {
    base, circuit, difficulty, engine,
    rules: new GameRules({ difficulty }),
    coach: new CadenceCoach(),
    watcher: new MovementWatcher(),
    talk: new CoachTalk({ chattiness: { quiet: [1e9, 1e9], normal: [120, 180], chatty: [60, 90] }[pref('chatty', 'chatty')] ?? [60, 90] }),
    recorder: new WorkoutRecorder({ circuit: { ...circuit, name: `${GAME_NAME}: ${circuit.name}` }, difficulty, machineKind: machine.kind }),
    lastLevel: null, levelUp: false, autoPaused: false, pace: null,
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
  const { engine, rules } = game;
  const running = engine.state === 'running';
  const idx = Math.max(0, engine.index);
  const seg = game.circuit.segments[idx];
  if (running) {
    const segStart = game.circuit.segments.slice(0, idx).reduce((a, x) => a + x.duration, 0);
    const events = rules.step(dt, { pace: game.pace, seg, segIndex: idx, hard: isHard(seg), levelUp: game.levelUp, segRemaining: seg.duration - (engine.elapsed - segStart) });
    game.levelUp = false;
    events.forEach(onGameEvent);
  }
  const level = engine.levelFor(idx);
  theme.frame(dt, {
    playerSpeed: running ? rules.playerSpeed || 30 : 0, gap: rules.gap, maxGap: rules.c.maxGap,
    levelFrac: (level - machine.range.min) / Math.max(1, machine.range.max - machine.range.min),
    chasing: running && rules.chaserSpeed > 0, invulnerable: rules.invulnerable, paused: !running,
  });
  renderHud(level, seg);
  requestAnimationFrame(loop);
}

function onGameEvent(e) {
  theme.event(e);
  if (e.type === 'hit') { sfx('hit'); banner(e.shields > 0 ? 'SHIELD LOST!' : 'HIT!', 'bad'); navigator.vibrate?.(200); }
  if (e.type === 'combo') sfx('combo');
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

function renderHud(level, seg) {
  const { rules, engine } = game;
  $('h-score').textContent = Math.round(rules.score).toLocaleString();
  $('h-combo').textContent = `×${rules.combo}`;
  $('h-shields').textContent = '♥'.repeat(rules.shields) + '♡'.repeat(rules.c.maxShields - rules.shields);
  $('h-fuel').style.width = `${rules.fuel}%`;
  $('h-fuel').style.background = rules.fuel < 20 ? 'var(--red)' : 'var(--green)';
  const gp = Math.round((rules.gap / rules.c.maxGap) * 100);
  $('h-gap').style.height = `${gp}%`;
  $('h-gap').style.background = gp < 30 ? 'var(--red)' : gp < 60 ? 'var(--yellow)' : 'var(--green)';
  const idx = Math.max(0, engine.index);
  const segStart = game.circuit.segments.slice(0, idx).reduce((a, x) => a + x.duration, 0);
  $('h-seg').textContent = engine.state === 'idle' ? 'READY' : seg.label.toUpperCase();
  $('h-left').textContent = fmt(seg.duration - (engine.elapsed - segStart));
  $('h-level').textContent = level;
  $('g-time').textContent = `${fmt(engine.elapsed)} / ${fmt(engine.total)}`;
  const p = game.pace;
  const pe = $('h-pace');
  if (p == null) { pe.textContent = game.coach.learning && engine.state === 'running' ? 'LEARNING' : '–'; pe.className = 'pace'; }
  else { pe.textContent = p < 0.9 ? `▲ ${Math.round(p * 100)}%` : p > 1.15 ? `▼ ${Math.round(p * 100)}%` : `✓ ${Math.round(p * 100)}%`; pe.className = `pace ${p < 0.9 ? 'up' : p > 1.15 ? 'down' : 'ok'}`; }
  const ch = rules.challenge;
  if (ch) $('h-ch-prog').style.width = `${Math.min(100, (ch.progress / ch.need) * 100)}%`;
}

/** Once a second: pace, coach voice, recording, auto-pause. */
function everySecond() {
  if (!game) return;
  const { engine, coach, watcher, talk, recorder } = game;
  const idx = Math.max(0, engine.index);
  const seg = game.circuit.segments[idx];
  const status = watcher.update(lastData, Date.now());
  if (engine.state === 'running' && status === 'stopped' && pref('autopause', true)) {
    engine.pause(); game.autoPaused = true; banner('PAUSED', ''); speak(['paused'], 2);
  } else if (game.autoPaused && engine.state === 'paused' && status === 'moving') {
    game.autoPaused = false; engine.start(); speak(['resumed'], 2);
  }
  if (engine.state !== 'running') return;
  const moving = MovementWatcher.isMoving(lastData);
  if (moving && (seg.kind === 'warmup' || engine.elapsed < 60)) coach.learn(lastData.cadence);
  const target = coach.targetFor(seg) ?? (coach.baseline ?? null);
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
