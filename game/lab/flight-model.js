// Flight model: turns a noisy machine reading (it wobbles with every stride) into
// smooth, game-like flight. Pure logic – unit-tested.
//
//   machine value ─▶ SignalFilter ─▶ target altitude ─▶ FlightModel ─▶ altitude, climb rate, pitch
//
// SignalFilter: median of the last few readings (drops single-stride spikes),
//   then an exponential average with time constant `tau`, plus a dead band so
//   tiny wobbles don't move anything. A clear drop towards zero is let through
//   quickly so stopping still feels responsive.
// FlightModel: a critically-damped spring towards the target height with a
//   limited climb rate, sink rate and acceleration (eases in and out, no
//   overshoot); pitch follows the actual vertical speed, itself smoothed.

export class SignalFilter {
  constructor({ window = 5, tau = 1.4, deadBand = 0.06 } = {}) {
    this.window = window;
    this.tau = tau;            // seconds
    this.deadBand = deadBand;  // fraction of the value's range considered "no change"
    this.buf = [];
    this.value = null;         // smoothed output
    this.held = null;          // output after the dead band
  }

  /** Feed a reading (call on every machine update). `range` = value at full altitude. */
  push(v, dt, range = 1) {
    if (v == null || Number.isNaN(v)) return this.held;
    this.buf.push(v);
    if (this.buf.length > this.window) this.buf.shift();
    const med = [...this.buf].sort((a, b) => a - b)[Math.floor(this.buf.length / 2)];
    if (this.value == null) this.value = med;
    // falling to (near) zero = you stopped: follow 3× faster
    const tau = med < this.value * 0.35 ? this.tau / 3 : this.tau;
    this.value += (med - this.value) * (1 - Math.exp(-dt / Math.max(0.05, tau)));
    if (this.held == null || Math.abs(this.value - this.held) > this.deadBand * range || this.value < this.deadBand * range) this.held = this.value;
    return this.held;
  }

  reset() { this.buf = []; this.value = null; this.held = null; }
}

export class FlightModel {
  constructor({ maxClimb = 20, maxSink = 45, accel = 28, stiffness = 1.6 } = {}) {
    Object.assign(this, { maxClimb, maxSink, accel, stiffness });
    this.alt = 0;      // metres above the runway
    this.vy = 0;       // m/s
    this.pitch = 0;    // radians (nose up positive)
  }

  /** Advance towards `target` metres. `forward` = forward speed (m/s) for the pitch angle. */
  step(target, dt, forward = 20) {
    // critically damped spring → desired vertical speed, then rate/accel limits
    const want = Math.max(-this.maxSink, Math.min(this.maxClimb, (target - this.alt) * this.stiffness));
    const dv = Math.max(-this.accel * dt, Math.min(this.accel * dt, want - this.vy));
    this.vy += dv;
    this.alt = Math.max(0, this.alt + this.vy * dt);
    if (this.alt === 0 && this.vy < 0) this.vy = 0;
    // pitch from the real climb angle, limited to ±18° and eased
    const angle = Math.atan2(this.vy, Math.max(6, forward));
    const wantPitch = Math.max(-0.32, Math.min(0.32, angle));
    this.pitch += (wantPitch - this.pitch) * Math.min(1, dt * 3);
    return this;
  }
}
