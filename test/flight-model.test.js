import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SignalFilter, FlightModel } from '../game/lab/flight-model.js';

const rngFrom = (seed = 1) => () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

/** Simulate a rider: readings at 4 Hz with stride wobble and occasional spikes. */
function ride(filter, model, secs, valueAt, { full = 10, maxAlt = 120, rng = rngFrom(3) } = {}) {
  const out = [];
  const dt = 1 / 60;
  let nextReading = 0;
  let filtered = 0;
  for (let t = 0; t < secs; t += dt) {
    if (t >= nextReading) {
      nextReading += 0.25;
      let v = valueAt(t) * (1 + (rng() - 0.5) * 0.25);          // ±12 % stride wobble
      if (rng() < 0.05) v *= 1.8;                                 // occasional spike
      filtered = filter.push(v, 0.25, full);
    }
    const target = Math.max(0, Math.min(1, (filtered - 1.5) / (full - 1.5))) * maxAlt;
    model.step(target, dt, 20);
    out.push({ t, alt: model.alt, pitch: model.pitch });
  }
  return out;
}

test('steady pace with noisy readings → steady altitude (no jumping)', () => {
  const out = ride(new SignalFilter(), new FlightModel(), 30, () => 6);
  const settled = out.filter((s) => s.t > 15).map((s) => s.alt);
  const spread = Math.max(...settled) - Math.min(...settled);
  assert.ok(spread < 6, `altitude wobble ${spread.toFixed(1)} m`);   // raw readings swing ±12 % (≈ ±10 m)
});

test('no snapping: pitch changes gradually and stays within ±18°', () => {
  const out = ride(new SignalFilter(), new FlightModel(), 40, (t) => (t < 10 ? 2 : t < 25 ? 9 : 3));
  for (let i = 1; i < out.length; i++) assert.ok(Math.abs(out[i].pitch - out[i - 1].pitch) < 0.02);
  assert.ok(Math.max(...out.map((s) => Math.abs(s.pitch))) <= 0.33);
});

test('climbs smoothly without overshoot; stopping lands within a few seconds', () => {
  const m = new FlightModel();
  const f = new SignalFilter();
  const up = ride(f, m, 20, () => 10);
  const peak = Math.max(...up.map((s) => s.alt));
  assert.ok(peak <= 125, `overshoot to ${peak.toFixed(1)}`);
  assert.ok(up[up.length - 1].alt > 100);
  const down = ride(f, m, 15, () => 0);
  const landed = down.find((s) => s.alt === 0);
  assert.ok(landed && landed.t < 10, `landed after ${landed?.t?.toFixed(1)} s`);
});
