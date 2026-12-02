// track.js: the Neon Grand Prix circuit. One closed loop built from a Catmull-Rom
// spline through control points, sampled into a dense centerline. Every other
// system (cars, checkpoints, rendering, lap counting) reads the track through
// the small API below: pointAt, nearest, and the gate positions.

export const TRACK_HALF_WIDTH = 58;

// Control points of the loop, in world pixels. The shape is deliberate: a long
// start straight along the bottom, a sweeping right hander, a tight hairpin at
// the top right, then S-curves across the top back to the straight.
const CONTROL_POINTS = [
  { x: 350, y: 1450 },
  { x: 1000, y: 1450 },
  { x: 1650, y: 1450 },
  { x: 2050, y: 1380 },
  { x: 2250, y: 1100 },
  { x: 2200, y: 750 },
  { x: 1950, y: 560 },
  { x: 1600, y: 640 },
  { x: 1350, y: 900 },
  { x: 1050, y: 700 },
  { x: 750, y: 520 },
  { x: 450, y: 650 },
  { x: 300, y: 950 },
  { x: 280, y: 1200 },
];

export const GATE_COUNT = 8;

function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return {
    x:
      0.5 *
      (2 * p1.x +
        (-p0.x + p2.x) * t +
        (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 +
        (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
    y:
      0.5 *
      (2 * p1.y +
        (-p0.y + p2.y) * t +
        (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 +
        (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3),
  };
}

export function buildTrack() {
  const n = CONTROL_POINTS.length;
  const samples = [];
  const SEGMENTS = 28;
  for (let i = 0; i < n; i++) {
    const p0 = CONTROL_POINTS[(i - 1 + n) % n];
    const p1 = CONTROL_POINTS[i];
    const p2 = CONTROL_POINTS[(i + 1) % n];
    const p3 = CONTROL_POINTS[(i + 2) % n];
    for (let s = 0; s < SEGMENTS; s++) {
      samples.push(catmullRom(p0, p1, p2, p3, s / SEGMENTS));
    }
  }
  const count = samples.length;
  // Cumulative arc length, so pointAt can walk by distance, not by sample index.
  const cumulative = new Array(count + 1).fill(0);
  for (let i = 0; i < count; i++) {
    const a = samples[i];
    const b = samples[(i + 1) % count];
    cumulative[i + 1] = cumulative[i] + Math.hypot(b.x - a.x, b.y - a.y);
  }
  const length = cumulative[count];
  const spacing = length / count;

  // Tangent angle at each sample, from the next sample, for car headings.
  const angles = samples.map((p, i) => {
    const q = samples[(i + 1) % count];
    return Math.atan2(q.y - p.y, q.x - p.x);
  });

  // Gate arc positions, evenly spaced, gate 0 sitting on the start line.
  const gates = [];
  for (let g = 0; g < GATE_COUNT; g++) gates.push((g * length) / GATE_COUNT);

  function pointAt(distance) {
    let d = ((distance % length) + length) % length;
    let lo = 0;
    let hi = count;
    while (lo < hi - 1) {
      const mid = (lo + hi) >> 1;
      if (cumulative[mid] <= d) lo = mid;
      else hi = mid;
    }
    const segLen = cumulative[lo + 1] - cumulative[lo] || 1;
    const t = (d - cumulative[lo]) / segLen;
    const a = samples[lo];
    const b = samples[(lo + 1) % count];
    return {
      x: a.x + (b.x - a.x) * t,
      y: a.y + (b.y - a.y) * t,
      angle: angles[lo],
      index: lo,
    };
  }

  // Nearest centerline sample to a world point. Brute force over the samples is
  // cheap at this count (392 samples, 4 cars) and has no grid to go stale.
  function nearest(x, y) {
    let best = 0;
    let bestD = Infinity;
    for (let i = 0; i < count; i++) {
      const dx = samples[i].x - x;
      const dy = samples[i].y - y;
      const d = dx * dx + dy * dy;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    return { index: best, distance: Math.sqrt(bestD), arc: cumulative[best] };
  }

  // World bounds of the whole loop, for the camera clamp and the page.
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of samples) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }

  return {
    samples,
    count,
    length,
    spacing,
    gates,
    halfWidth: TRACK_HALF_WIDTH,
    bounds: { minX, minY, maxX, maxY },
    pointAt,
    nearest,
  };
}
