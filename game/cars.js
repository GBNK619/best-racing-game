// cars.js: car physics, drift, and the AI rivals. One car object per racer, the
// same update step for the player and the AI, so a rival is never a different
// kind of thing from the player, only driven by different inputs.

export const CAR_LENGTH = 34;
export const CAR_WIDTH = 18;

// Seeded random, so a screenshot run with ?seed=1 always stages the same race.
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createCar(opts) {
  return {
    name: opts.name,
    color: opts.color,
    accent: opts.accent,
    isPlayer: !!opts.isPlayer,
    // Race state
    x: opts.x,
    y: opts.y,
    angle: opts.angle,
    speed: 0,
    slide: 0,
    // Progress along the track, unwrapped: totalU grows past the lap line and
    // never wraps, so ranking is a plain descending sort.
    totalU: opts.startU || 0,
    lap: 1,
    gateIndex: 0,
    lapStartTime: 0,
    lapTimes: [],
    finished: false,
    finishTime: 0,
    // Driving feel
    drifting: false,
    driftTime: 0,
    boostTime: 0,
    scrape: false,
    offTrack: false,
    maxSpeed: opts.maxSpeed || 540,
    // AI personality
    aiOffset: opts.aiOffset || 0,
    aiPace: opts.aiPace || 1,
    aiSkill: opts.aiSkill || 1,
  };
}

function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

// One physics step. input: {throttle (-1..1), steer (-1..1), drift (bool)}.
// Returns events the game loop turns into particles, shake and sound.
export function updateCar(car, input, dt, track, events) {
  const MAX_STEER = 2.7;
  const ACCEL = 520;
  const BRAKE = 780;
  const REVERSE_MAX = 170;

  const speedRatio = Math.min(1, Math.abs(car.speed) / car.maxSpeed);

  // Steering bites harder as speed builds, less at a crawl.
  const steerAuthority = 0.35 + 0.65 * Math.min(1, Math.abs(car.speed) / 320);
  let steerRate = MAX_STEER * steerAuthority;
  if (input.drift && Math.abs(car.speed) > 180) steerRate *= 1.75;
  car.angle += input.steer * steerRate * dt * Math.sign(car.speed || 1);

  // Drift: the rear steps out, the car slides sideways, and the corner tightens.
  const wasDrifting = car.drifting;
  car.drifting = input.drift && Math.abs(car.speed) > 180 && input.steer !== 0;
  if (car.drifting) {
    car.driftTime += dt;
    car.slide += input.steer * 2.4 * dt;
    car.slide = Math.max(-0.85, Math.min(0.85, car.slide));
    if (events) events.drift = true;
  } else {
    if (wasDrifting && car.driftTime > 0.45) {
      // A held drift pays off with a short exit boost.
      car.boostTime = 0.7;
    }
    car.driftTime = 0;
    car.slide += (0 - car.slide) * Math.min(1, 7 * dt);
  }
  if (car.boostTime > 0) car.boostTime -= dt;

  // Throttle, brake, reverse, drag.
  if (input.throttle > 0) {
    car.speed += ACCEL * input.throttle * dt;
  } else if (input.throttle < 0) {
    if (car.speed > 12) car.speed -= BRAKE * dt;
    else car.speed += ACCEL * 0.55 * input.throttle * dt;
  } else {
    car.speed -= car.speed * 0.35 * dt;
  }
  const top = car.maxSpeed * (car.boostTime > 0 ? 1.12 : 1);
  if (car.speed > top) car.speed = Math.max(top, car.speed - 900 * dt);
  if (car.speed < -REVERSE_MAX) car.speed = -REVERSE_MAX;

  // Move along heading plus slide, so a drift visibly swings the tail.
  const moveAngle = car.angle + car.slide;
  car.x += Math.cos(moveAngle) * car.speed * dt;
  car.y += Math.sin(moveAngle) * car.speed * dt;

  // Track limits: the nearest centerline point decides if the car is on asphalt.
  const near = track.nearest(car.x, car.y);
  const limit = track.halfWidth - 13;
  car.offTrack = near.distance > track.halfWidth;
  car.scrape = false;
  if (near.distance > limit) {
    const p = track.pointAt(near.arc);
    const nx = (car.x - p.x) / (near.distance || 1);
    const ny = (car.y - p.y) / (near.distance || 1);
    car.x = p.x + nx * limit;
    car.y = p.y + ny * limit;
    if (Math.abs(car.speed) > 120) {
      car.scrape = true;
      if (events) events.scrape = true;
    }
    car.speed *= Math.max(0, 1 - 3.2 * dt);
  }

  // Progress: unwrap the nearest sample index into a continuous distance.
  const prevArc = ((car.totalU % track.length) + track.length) % track.length;
  let delta = near.arc - prevArc;
  if (delta > track.length / 2) delta -= track.length;
  if (delta < -track.length / 2) delta += track.length;
  if (Math.abs(delta) < track.spacing * 6) {
    car.totalU += delta;
  }

  // Gates in order, then the start line: only then does a lap count. A lap's
  // gates live in that lap's own span, lap * length to (lap + 1) * length, so a
  // car staged behind the start line passes none of them early.
  const lapBase = car.lap * track.length;
  while (car.gateIndex < track.gates.length) {
    const gateU = lapBase + track.gates[car.gateIndex];
    if (car.totalU >= gateU) car.gateIndex++;
    else break;
  }
  if (car.gateIndex >= track.gates.length && car.totalU >= lapBase + track.length) {
    car.lap++;
    car.gateIndex = 0;
    if (events) events.lap = car.lap;
  }

  return car;
}

// AI input for one step: chase a point ahead on the centerline, ease off where
// the track bends hard, drift when the bend is sharp and the speed is up.
export function aiInput(car, track, dt) {
  const lookAhead = 70 + Math.abs(car.speed) * 0.38;
  const target = track.pointAt(car.totalU + lookAhead);
  // Each rival holds its own line through the corner.
  const px = target.x + Math.cos(target.angle + Math.PI / 2) * car.aiOffset;
  const py = target.y + Math.sin(target.angle + Math.PI / 2) * car.aiOffset;
  const want = Math.atan2(py - car.y, px - car.x);
  const diff = wrapAngle(want - car.angle);
  const steer = Math.max(-1, Math.min(1, diff * 2.4));

  // Curvature ahead: how much the track turns in the next stretch.
  const ahead = track.pointAt(car.totalU + lookAhead + 130);
  const bend = Math.abs(wrapAngle(ahead.angle - target.angle));
  let targetSpeed = car.maxSpeed * car.aiPace;
  if (bend > 0.35) targetSpeed *= 0.62;
  else if (bend > 0.18) targetSpeed *= 0.82;

  const throttle = car.speed < targetSpeed ? 1 : 0;
  const drift = bend > 0.3 && Math.abs(car.speed) > 260 && Math.abs(diff) > 0.25;
  return { throttle, steer, drift };
}
