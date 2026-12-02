// game.js: the race itself. Owns the state machine (countdown, racing, finished),
// keyboard input, the camera, particles, lap timing, and the screenshot presets
// (?shot=start|play|end, ?auto=1, ?seed=N) the maker uses to stage real renders.

import { buildTrack, GATE_COUNT } from './track.js';
import { createCar, updateCar, aiInput, mulberry32 } from './cars.js';
import { createAudio } from './audio.js';
import { drawWorld, drawHUD, VIEW_W, VIEW_H, formatTime } from './render.js';

const TOTAL_LAPS = 3;
const COUNTDOWN_MS = 3000;

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
canvas.width = VIEW_W;
canvas.height = VIEW_H;

const params = new URLSearchParams(window.location.search);
const seed = Number(params.get('seed') || '7');
const rng = mulberry32(seed);
const audio = createAudio();

const track = buildTrack();
const startPoint = track.pointAt(0);

// Background dots outside the asphalt, placed once with the seeded random.
const bgDots = [];
for (let i = 0; i < 260; i++) {
  const x = track.bounds.minX - 260 + rng() * (track.bounds.maxX - track.bounds.minX + 520);
  const y = track.bounds.minY - 260 + rng() * (track.bounds.maxY - track.bounds.minY + 520);
  if (track.nearest(x, y).distance > track.halfWidth + 60) bgDots.push({ x, y });
}

// The grid: rivals ahead, player at the back, so the race starts as a chase.
const RIVALS = [
  { name: 'Nova', color: '#19e3ff', accent: '#0b6e80', pace: 0.97, offset: -24 },
  { name: 'Vex', color: '#ff2ea6', accent: '#7d104f', pace: 0.94, offset: 22 },
  { name: 'Jolt', color: '#7CFC3a', accent: '#3f7d12', pace: 0.99, offset: 0 },
];

let cars = [];
let player = null;
let phase = 'countdown';
let countdownLeft = COUNTDOWN_MS;
let countdownText = '3';
let raceTime = 0;
let raceStart = 0;
let finishTime = 0;
let finishPosition = 4;
let lastLapMark = 0;
let camera = { x: startPoint.x, y: startPoint.y, shake: 0 };
let particles = [];
let skidMarks = [];
let showHints = true;
let hintTimer = 0;
let lastBeep = '';
let lapFlash = 0;
let lapFlashText = '';
let stagedUntil = 0;

const keys = {};

function placeOnGrid(car, slot) {
  // Slots sit behind the start line, two abreast, staggered.
  const back = 46 + Math.floor(slot / 2) * 52;
  const side = slot % 2 === 0 ? -26 : 26;
  const p = track.pointAt(track.length - back);
  const nx = Math.cos(p.angle + Math.PI / 2);
  const ny = Math.sin(p.angle + Math.PI / 2);
  car.x = p.x + nx * side;
  car.y = p.y + ny * side;
  car.angle = p.angle;
  car.totalU = track.length - back;
  car.lap = 1;
  car.gateIndex = 0;
}

function setupRace() {
  cars = [];
  RIVALS.forEach((r, i) => {
    const car = createCar({
      name: r.name,
      color: r.color,
      accent: r.accent,
      maxSpeed: 540,
      aiOffset: r.offset,
      aiPace: r.pace,
    });
    placeOnGrid(car, i);
    cars.push(car);
  });
  player = createCar({
    name: 'You',
    color: '#ff9f1c',
    accent: '#b25e00',
    isPlayer: true,
    maxSpeed: 545,
  });
  placeOnGrid(player, 3);
  cars.push(player);

  phase = 'countdown';
  countdownLeft = COUNTDOWN_MS;
  countdownText = '3';
  raceTime = 0;
  raceStart = 0;
  finishTime = 0;
  finishPosition = 4;
  lastLapMark = 0;
  lapFlash = 0;
  lapFlashText = '';
  particles = [];
  skidMarks = [];
  showHints = true;
  hintTimer = 0;
  lastBeep = '';
  camera.x = player.x;
  camera.y = player.y;
  camera.shake = 0;
}

function addSparks(x, y, angle) {
  for (let i = 0; i < 6; i++) {
    const a = angle + Math.PI + (rng() - 0.5) * 1.6;
    const sp = 120 + rng() * 220;
    particles.push({
      kind: 'spark',
      x,
      y,
      vx: Math.cos(a) * sp,
      vy: Math.sin(a) * sp,
      life: 0.35 + rng() * 0.25,
      maxLife: 0.6,
      size: 1.5 + rng() * 2,
      color: rng() > 0.4 ? '#ffd23f' : '#ff7a1a',
    });
  }
}

function addSmoke(x, y) {
  particles.push({
    kind: 'smoke',
    x: x + (rng() - 0.5) * 8,
    y: y + (rng() - 0.5) * 8,
    vx: (rng() - 0.5) * 20,
    vy: (rng() - 0.5) * 20,
    life: 0.7,
    maxLife: 0.7,
    size: 7 + rng() * 6,
    color: '#c8cddc',
  });
}

function step(dt) {
  // Countdown: cars hold still, the numbers fall, beeps mark each step.
  if (phase === 'countdown') {
    countdownLeft -= dt * 1000;
    const shown = countdownLeft > 2000 ? '3' : countdownLeft > 1000 ? '2' : countdownLeft > 0 ? '1' : 'GO';
    if (shown !== countdownText) {
      countdownText = shown;
      audio.beep(shown === 'GO' ? 990 : 660, 0.14);
      lastBeep = shown;
    }
    if (countdownLeft <= -450) {
      phase = 'racing';
      raceStart = performance.now();
      for (const car of cars) car.lapStartTime = 0;
    }
    updateParticles(dt);
    return;
  }

  if (phase === 'racing') {
    raceTime += dt * 1000;
    hintTimer += dt;
    if (hintTimer > 7) showHints = false;

    const input = readPlayerInput();
    const events = {};
    updateCar(player, input, dt, track, events);
    if (events.scrape) {
      addSparks(player.x, player.y, player.angle);
      camera.shake = Math.min(9, camera.shake + 5);
    }
    if (events.lap && events.lap > 1) {
      const lapMs = raceTime - lastLapMark;
      lastLapMark = raceTime;
      player.lapTimes.push(lapMs);
      lapFlash = 1.4;
      lapFlashText = `LAP ${events.lap - 1} DONE  ${formatTime(lapMs)}`;
      audio.beep(880, 0.12);
    }
    if (player.drifting) {
      const bx = player.x - Math.cos(player.angle) * 14;
      const by = player.y - Math.sin(player.angle) * 14;
      addSmoke(bx, by);
      skidMarks.push({ x: bx, y: by, angle: player.angle, life: 1 });
      if (skidMarks.length > 220) skidMarks.shift();
    }

    for (const car of cars) {
      if (car.isPlayer) continue;
      const ev = {};
      updateCar(car, aiInput(car, track, dt), dt, track, ev);
    }

    // Finish: the player crossing the line after lap 3 ends the race.
    if (player.lap > TOTAL_LAPS && !player.finished) {
      player.finished = true;
      finishTime = raceTime;
      finishPosition = cars.filter((c) => c.totalU > player.totalU).length + 1;
      phase = 'finished';
      audio.beep(1180, 0.3);
    }

    // Engine and drift sound follow the player.
    audio.engine(Math.abs(player.speed) / player.maxSpeed, player.drifting, true);
  }

  if (phase === 'finished') {
    audio.engine(0, false, false);
  }

  // Camera chases the player, shake decays.
  const tx = player.x + Math.cos(player.angle) * 60;
  const ty = player.y + Math.sin(player.angle) * 60;
  camera.x += (tx - camera.x) * Math.min(1, 5 * dt);
  camera.y += (ty - camera.y) * Math.min(1, 5 * dt);
  camera.shake = Math.max(0, camera.shake - 26 * dt);
  if (lapFlash > 0) lapFlash -= dt;

  updateParticles(dt);
  for (const mark of skidMarks) mark.life -= dt * 0.25;
  skidMarks = skidMarks.filter((m) => m.life > 0);
}

function updateParticles(dt) {
  for (const p of particles) {
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vx *= 1 - 2.4 * dt;
    p.vy *= 1 - 2.4 * dt;
    p.life -= dt;
  }
  particles = particles.filter((p) => p.life > 0);
}

function readPlayerInput() {
  // A staged screenshot holds the drift for a few seconds after load.
  if (performance.now() < stagedUntil) {
    return { throttle: 1, steer: -0.4, drift: true };
  }
  if (params.get('auto') === '1') {
    return aiInput(player, track, 0.016);
  }
  const up = keys['ArrowUp'] || keys['KeyW'];
  const down = keys['ArrowDown'] || keys['KeyS'];
  const left = keys['ArrowLeft'] || keys['KeyA'];
  const right = keys['ArrowRight'] || keys['KeyD'];
  return {
    throttle: up ? 1 : down ? -1 : 0,
    steer: left ? -1 : right ? 1 : 0,
    drift: !!keys['Space'],
  };
}

function draw() {
  drawWorld(ctx, { track, cars, particles, skidMarks, camera, bgDots });
  drawHUD(ctx, {
    player,
    cars,
    raceTime,
    phase,
    countdownText,
    showHints,
    totalLaps: TOTAL_LAPS,
    finishTime,
    finishPosition,
  });
  if (lapFlash > 0 && phase === 'racing') {
    ctx.save();
    ctx.globalAlpha = Math.min(1, lapFlash);
    ctx.font = '800 34px "Arial Black", "Segoe UI", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(4, 6, 14, 0.9)';
    ctx.lineWidth = 6;
    ctx.strokeText(lapFlashText, VIEW_W / 2, 150);
    ctx.fillStyle = '#7CFC3a';
    ctx.fillText(lapFlashText, VIEW_W / 2, 150);
    ctx.restore();
  }
}

let last = performance.now();
function frame(now) {
  const dt = Math.min(1 / 30, Math.max(0.001, (now - last) / 1000));
  last = now;
  step(dt);
  draw();
  requestAnimationFrame(frame);
}

window.addEventListener('keydown', (e) => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
    e.preventDefault();
  }
  keys[e.code] = true;
  audio.resume();
  if (e.code === 'KeyR' && (phase === 'finished' || phase === 'racing')) setupRace();
  if (e.code === 'KeyM') audio.toggleMute();
});
window.addEventListener('keyup', (e) => {
  keys[e.code] = false;
});
window.addEventListener('pointerdown', () => audio.resume());

// Screenshot presets: stage a real render of the game's own code, no compositing.
// ?shot=start shows the grid at the countdown; ?shot=play stages lap 2 mid-drift
// with the rivals close; ?shot=end shows the finish screen with a total time.
function applyShotPreset() {
  const shot = params.get('shot');
  if (!shot) return;
  if (shot === 'start') {
    countdownLeft = 2600;
    countdownText = '3';
    return;
  }
  if (shot === 'play') {
    phase = 'racing';
    raceTime = 74230;
    lastLapMark = 41180;
    player.lapTimes = [41180];
    // Player mid-drift on the hairpin approach, rivals tucked in behind.
    // Unwrapped positions sit in lap 2's span, so gates and progress agree.
    const hairpinU = track.length * 2 + track.length * 0.36;
    const rivalsU = [hairpinU + 80, hairpinU - 110, hairpinU - 220];
    const spots = [player, ...cars.filter((c) => !c.isPlayer)];
    const us = [hairpinU, ...rivalsU];
    spots.forEach((car, i) => {
      const p = track.pointAt(us[i]);
      const side = i === 0 ? 28 : i === 1 ? -20 : i === 2 ? 22 : -26;
      const nx = Math.cos(p.angle + Math.PI / 2);
      const ny = Math.sin(p.angle + Math.PI / 2);
      car.x = p.x + nx * side;
      car.y = p.y + ny * side;
      car.angle = p.angle + (i === 0 ? 0.12 : 0);
      car.totalU = us[i];
      car.lap = 2;
      car.gateIndex = 3;
      car.speed = 430 - i * 18;
      car.lapStartTime = 0;
    });
    player.drifting = true;
    player.slide = 0.55;
    player.driftTime = 0.6;
    stagedUntil = performance.now() + 5000;
    for (let i = 0; i < 14; i++) {
      const p = track.pointAt(hairpinU - 30 - i * 14);
      skidMarks.push({ x: p.x, y: p.y, angle: p.angle, life: 0.9 });
    }
    addSmoke(player.x - 20, player.y + 8);
    addSmoke(player.x - 30, player.y - 6);
    camera.x = player.x;
    camera.y = player.y;
    showHints = false;
    return;
  }
  if (shot === 'end') {
    phase = 'finished';
    raceTime = 167310;
    finishTime = 167310;
    finishPosition = 2;
    player.lap = 4;
    player.lapTimes = [52140, 58420, 56750];
    player.totalU = track.length * 3 + 40;
    // One rival crossed just ahead, so the dimmed HUD behind the panel agrees
    // with the finish position instead of contradicting it.
    const rivals = cars.filter((c) => !c.isPlayer);
    rivals[0].totalU = player.totalU + 180;
    rivals[1].totalU = player.totalU - 320 - rng() * 200;
    rivals[2].totalU = player.totalU - 640 - rng() * 200;
    return;
  }
}

// Small debug handle for the screenshot driver: stage states without new code.
window.__apex = {
  state: () => ({
    phase,
    lap: player.lap,
    time: raceTime,
    speed: player.speed,
    cars: cars.map((c) => ({ name: c.name, totalU: Math.round(c.totalU), lap: c.lap, x: Math.round(c.x), y: Math.round(c.y) })),
  }),
  setupRace,
};

setupRace();
applyShotPreset();
requestAnimationFrame(frame);
