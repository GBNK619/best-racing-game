// render.js: everything the player sees. The world (track, gates, cars,
// particles) is drawn in world space under a following camera; the HUD is drawn
// in screen space on top, in digits big enough to read when the screenshot is
// shrunk to a 768 by 480 contact sheet cell.

import { CAR_LENGTH, CAR_WIDTH } from './cars.js';

export const VIEW_W = 1280;
export const VIEW_H = 720;

function text(ctx, str, x, y, size, color, align, weight) {
  ctx.font = `${weight || 800} ${size}px "Arial Black", "Segoe UI", Arial, sans-serif`;
  ctx.textAlign = align || 'left';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = 'rgba(4, 6, 14, 0.9)';
  ctx.lineWidth = Math.max(3, size / 7);
  ctx.strokeText(str, x, y);
  ctx.fillStyle = color;
  ctx.fillText(str, x, y);
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function trackPath(ctx, track) {
  ctx.beginPath();
  const pts = track.samples;
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.closePath();
}

function drawStartLine(ctx, track) {
  const p = track.pointAt(0);
  const nx = Math.cos(p.angle + Math.PI / 2);
  const ny = Math.sin(p.angle + Math.PI / 2);
  const half = track.halfWidth - 4;
  const rows = 2;
  const cols = 8;
  const cellW = (half * 2) / cols;
  const cellH = 9;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const along = (r - 0.5) * cellH;
      const across = -half + c * cellW;
      const cx = p.x + Math.cos(p.angle) * along + nx * (across + cellW / 2);
      const cy = p.y + Math.sin(p.angle) * along + ny * (across + cellW / 2);
      ctx.fillStyle = (r + c) % 2 === 0 ? '#f2f5ff' : '#0b0e18';
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(p.angle);
      ctx.fillRect(-cellH / 2, -cellW / 2, cellH, cellW);
      ctx.restore();
    }
  }
}

function drawGateTicks(ctx, track) {
  ctx.save();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.20)';
  ctx.lineWidth = 3;
  ctx.setLineDash([14, 18]);
  for (const gate of track.gates) {
    if (gate === 0) continue;
    const p = track.pointAt(gate);
    const nx = Math.cos(p.angle + Math.PI / 2);
    const ny = Math.sin(p.angle + Math.PI / 2);
    const half = track.halfWidth - 6;
    ctx.beginPath();
    ctx.moveTo(p.x - nx * half, p.y - ny * half);
    ctx.lineTo(p.x + nx * half, p.y + ny * half);
    ctx.stroke();
  }
  ctx.restore();
}

function drawCar(ctx, car) {
  ctx.save();
  ctx.translate(car.x, car.y);
  // Soft shadow under the car, offset down and right.
  ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
  ctx.beginPath();
  ctx.ellipse(3, 5, CAR_LENGTH * 0.55, CAR_WIDTH * 0.62, car.angle, 0, Math.PI * 2);
  ctx.fill();
  ctx.rotate(car.angle);
  // Headlight cone ahead of the car.
  const grad = ctx.createLinearGradient(CAR_LENGTH / 2, 0, CAR_LENGTH / 2 + 70, 0);
  grad.addColorStop(0, 'rgba(255, 244, 190, 0.20)');
  grad.addColorStop(1, 'rgba(255, 244, 190, 0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(CAR_LENGTH / 2, -7);
  ctx.lineTo(CAR_LENGTH / 2 + 70, -26);
  ctx.lineTo(CAR_LENGTH / 2 + 70, 26);
  ctx.lineTo(CAR_LENGTH / 2, 7);
  ctx.closePath();
  ctx.fill();
  // Body: nose to the right, tail to the left.
  ctx.fillStyle = car.color;
  roundRect(ctx, -CAR_LENGTH / 2, -CAR_WIDTH / 2, CAR_LENGTH, CAR_WIDTH, 6);
  ctx.fill();
  ctx.strokeStyle = 'rgba(4, 6, 14, 0.8)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  // Nose wedge, windshield, roof stripe: the silhouette tells cars apart.
  ctx.fillStyle = car.accent;
  ctx.beginPath();
  ctx.moveTo(CAR_LENGTH / 2 - 2, -CAR_WIDTH / 2 + 2);
  ctx.lineTo(CAR_LENGTH / 2 + 4, 0);
  ctx.lineTo(CAR_LENGTH / 2 - 2, CAR_WIDTH / 2 - 2);
  ctx.lineTo(CAR_LENGTH / 2 - 10, 0);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = 'rgba(8, 12, 24, 0.85)';
  roundRect(ctx, -2, -CAR_WIDTH / 2 + 3, 10, CAR_WIDTH - 6, 3);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(-CAR_LENGTH / 2 + 4, -2, CAR_LENGTH - 14, 4);
  if (car.isPlayer) {
    // The player car carries a rear spoiler.
    ctx.fillStyle = '#0b0e18';
    ctx.fillRect(-CAR_LENGTH / 2 - 3, -CAR_WIDTH / 2 - 2, 4, CAR_WIDTH + 4);
  }
  // Headlights.
  ctx.fillStyle = '#fff6c8';
  ctx.beginPath();
  ctx.arc(CAR_LENGTH / 2 - 1, -6, 2.2, 0, Math.PI * 2);
  ctx.arc(CAR_LENGTH / 2 - 1, 6, 2.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

export function drawWorld(ctx, state) {
  const { track, cars, particles, skidMarks, camera, bgDots } = state;
  ctx.fillStyle = '#070a12';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);

  ctx.save();
  const shakeX = (Math.random() - 0.5) * camera.shake;
  const shakeY = (Math.random() - 0.5) * camera.shake;
  ctx.translate(VIEW_W / 2 - camera.x + shakeX, VIEW_H / 2 - camera.y + shakeY);

  // Faint background dots, far outside the asphalt, for depth.
  ctx.fillStyle = 'rgba(120, 150, 220, 0.16)';
  for (const d of bgDots) {
    ctx.fillRect(d.x, d.y, 2, 2);
  }

  // Neon edge glow, then the edge itself, then the asphalt.
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  trackPath(ctx, track);
  ctx.strokeStyle = 'rgba(25, 227, 255, 0.06)';
  ctx.lineWidth = track.halfWidth * 2 + 34;
  ctx.stroke();
  trackPath(ctx, track);
  ctx.strokeStyle = '#19e3ff';
  ctx.lineWidth = track.halfWidth * 2 + 8;
  ctx.stroke();
  trackPath(ctx, track);
  ctx.strokeStyle = '#1c2536';
  ctx.lineWidth = track.halfWidth * 2;
  ctx.stroke();
  // Centre dashes, so speed reads from the road rushing past.
  trackPath(ctx, track);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
  ctx.lineWidth = 3;
  ctx.setLineDash([26, 34]);
  ctx.stroke();
  ctx.setLineDash([]);

  drawGateTicks(ctx, track);
  drawStartLine(ctx, track);

  // Skid marks left by drifting cars, fading with time.
  for (const mark of skidMarks) {
    ctx.save();
    ctx.translate(mark.x, mark.y);
    ctx.rotate(mark.angle);
    ctx.fillStyle = `rgba(6, 8, 14, ${0.5 * mark.life})`;
    ctx.fillRect(-7, -3, 14, 6);
    ctx.restore();
  }

  // Rivals first, player last, so the player stays on top in a pack.
  const ordered = [...cars].sort((a, b) => (a.isPlayer ? 1 : 0) - (b.isPlayer ? 1 : 0));
  for (const car of ordered) drawCar(ctx, car);

  // Particles: sparks additive, smoke plain.
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (const p of particles) {
    if (p.kind !== 'spark') continue;
    ctx.fillStyle = p.color;
    ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
  for (const p of particles) {
    if (p.kind !== 'smoke') continue;
    ctx.fillStyle = 'rgba(200, 205, 220, 0.20)';
    ctx.globalAlpha = Math.max(0, p.life / p.maxLife) * 0.5;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.size * (1.6 - p.life / p.maxLife), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  ctx.restore();
}

function formatTime(ms) {
  const total = Math.max(0, ms);
  const minutes = Math.floor(total / 60000);
  const seconds = Math.floor((total % 60000) / 1000);
  const centis = Math.floor((total % 1000) / 10);
  const pad = (v, n) => String(v).padStart(n, '0');
  return `${pad(minutes, 2)}:${pad(seconds, 2)}.${pad(centis, 2)}`;
}

export function drawHUD(ctx, state) {
  const { player, cars, raceTime, phase, countdownText, showHints, totalLaps } = state;
  const position = cars.filter((c) => c.totalU > player.totalU).length + 1;

  // LAP, top left, with checkpoint dots beneath it.
  text(ctx, `LAP ${Math.min(player.lap, totalLaps)}/${totalLaps}`, 28, 44, 46, '#ffffff', 'left');
  const dotY = 82;
  for (let g = 0; g < 8; g++) {
    ctx.beginPath();
    ctx.arc(40 + g * 22, dotY, 6, 0, Math.PI * 2);
    ctx.fillStyle = g < player.gateIndex ? '#19e3ff' : 'rgba(255, 255, 255, 0.25)';
    ctx.fill();
  }

  // TIME, top centre.
  text(ctx, formatTime(raceTime), VIEW_W / 2, 44, 42, '#ffffff', 'center');

  // POSITION, top right.
  const posColor = position === 1 ? '#ffd23f' : '#ffffff';
  text(ctx, `P${position}`, VIEW_W - 28, 48, 58, posColor, 'right');
  text(ctx, '/4', VIEW_W - 28, 92, 24, 'rgba(255, 255, 255, 0.75)', 'right');

  // SPEED, bottom right, in the largest digits on screen.
  const kmh = Math.round(Math.abs(player.speed) * 0.42);
  text(ctx, String(kmh), VIEW_W - 28, VIEW_H - 58, 74, '#ffffff', 'right');
  text(ctx, 'km/h', VIEW_W - 28, VIEW_H - 14, 20, 'rgba(255, 255, 255, 0.75)', 'right');
  if (player.drifting) {
    text(ctx, 'DRIFT', VIEW_W - 28, VIEW_H - 118, 30, '#ffb020', 'right');
  }

  // Controls hint, early in the race only.
  if (showHints) {
    text(ctx, 'Arrows or WASD to drive, SPACE to drift, R to restart', 28, VIEW_H - 24, 20, 'rgba(255, 255, 255, 0.8)', 'left', 700);
  }

  // Countdown, upper centre, so it never covers the player's car.
  if (phase === 'countdown' && countdownText) {
    const big = countdownText === 'GO' ? '#7CFC3a' : '#ffffff';
    text(ctx, countdownText, VIEW_W / 2, 200, 150, big, 'center');
  }

  // Finish screen.
  if (phase === 'finished') {
    ctx.fillStyle = 'rgba(5, 8, 18, 0.82)';
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    const pw = 620;
    const ph = 380;
    const px = (VIEW_W - pw) / 2;
    const py = (VIEW_H - ph) / 2;
    ctx.fillStyle = '#0d1322';
    roundRect(ctx, px, py, pw, ph, 14);
    ctx.fill();
    ctx.strokeStyle = '#19e3ff';
    ctx.lineWidth = 3;
    ctx.stroke();
    text(ctx, 'FINISH', VIEW_W / 2, py + 62, 64, '#ffd23f', 'center');
    text(ctx, `TOTAL TIME  ${formatTime(state.finishTime)}`, VIEW_W / 2, py + 140, 34, '#ffffff', 'center');
    text(ctx, `POSITION  P${state.finishPosition} of 4`, VIEW_W / 2, py + 196, 34, '#ffffff', 'center');
    const best = player.lapTimes.length ? Math.min(...player.lapTimes) : 0;
    text(ctx, `BEST LAP  ${formatTime(best)}`, VIEW_W / 2, py + 246, 26, '#19e3ff', 'center');
    text(ctx, 'Press R to race again', VIEW_W / 2, py + 312, 24, 'rgba(255, 255, 255, 0.8)', 'center');
  }
}

export { formatTime };
