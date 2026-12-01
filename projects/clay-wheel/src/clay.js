// Clay Wheel — clay state and throwing operations.
// The pot is a surface of revolution described by two radius profiles sampled on a fixed
// height grid: `outer[i]` and `inner[i]` (0 where the clay is solid). Units are metres.
// Every operation is followed by volume conservation, so pulling a wall up thins it and
// pressing the top down spreads the lump, the way real clay behaves.

export const ROWS = 220;          // height samples
export const MAX_HEIGHT = 0.44;   // tallest pot the grid can hold
export const DY = MAX_HEIGHT / (ROWS - 1);
export const MIN_WALL = 0.0032;   // thinnest wall before it tears
export const MIN_FLOOR = 0.007;   // thinnest floor the open tool leaves
export const RING_WAVELENGTH = 0.0085;

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const smooth = (x) => x * x * (3 - 2 * x);

export function createClay(seed = 1) {
  const clay = {
    outer: new Float32Array(ROWS),
    inner: new Float32Array(ROWS),
    rings: new Float32Array(ROWS),   // throwing-ring amplitude per row
    slip: new Float32Array(ROWS),    // wet slip build-up per row (0..1)
    height: 0,                       // continuous top height
    floor: 0,                        // floor height once opened
    opened: false,
    volume: 0,
    offset: 0.012,                   // off-centre distance (wobble)
    offsetAngle: 0,
    lumps: [],                       // low-order radial harmonics, decay as the clay is centred
    strain: 0,                       // accumulates while pulling at minimum thickness
    droop: 0, droopY: 0, droopAngle: 0, // collapse: lean and sag of the wall above the failed band
    collapsed: 0,                    // collapse animation amount (0..1)
    version: 0,
  };
  reset(clay, seed);
  return clay;
}

export function reset(clay, seed = Math.random() * 1e6) {
  let s = Math.floor(seed) % 2147483647 || 1;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const radius = 0.078, h0 = 0.105;
  clay.height = h0;
  for (let i = 0; i < ROWS; i++) {
    const y = i * DY;
    const t = clamp(y / h0, 0, 1);
    // A slapped-down ball: wide, slightly squat dome with a soft foot.
    clay.outer[i] = y <= h0 ? radius * Math.pow(Math.max(0, 1 - Math.pow(t, 3.2)), 0.5) : 0;
    clay.inner[i] = 0;
    clay.rings[i] = 0;
    clay.slip[i] = 0.15 * (1 - t);
  }
  clay.floor = 0;
  clay.opened = false;
  clay.offset = 0.011 + rnd() * 0.004;
  clay.offsetAngle = rnd() * Math.PI * 2;
  clay.lumps = [[2, 0.0035], [3, 0.0022], [4, 0.0012]].map(([k, a]) => ({ k, amp: a * (0.7 + rnd() * 0.6), phase: rnd() * Math.PI * 2 }));
  clay.strain = 0;
  clay.collapsed = 0;
  clay.droop = 0; clay.droopY = 0; clay.droopAngle = rnd() * Math.PI * 2; clay.buckle = 0;
  clay.volume = measureVolume(clay);
  clay.version++;
}

export function measureVolume(clay) {
  let v = 0;
  const top = clay.height;
  for (let i = 0; i < ROWS; i++) {
    const y = i * DY;
    if (y > top) break;
    const w = Math.min(1, (top - y) / DY);
    const o = clay.outer[i], n = clay.inner[i];
    v += Math.PI * (o * o - n * n) * DY * w;
  }
  return v;
}

export const rowAt = (y) => clamp(Math.round(y / DY), 0, ROWS - 1);
export const topRow = (clay) => clamp(Math.floor(clay.height / DY), 0, ROWS - 1);
export function radiusAt(clay, y) {
  if (y < 0 || y > clay.height) return 0;
  const f = y / DY, i = Math.floor(f), t = f - i;
  const a = clay.outer[clamp(i, 0, ROWS - 1)], b = clay.outer[clamp(i + 1, 0, ROWS - 1)];
  return a + (b - a) * t;
}
export function innerAt(clay, y) {
  if (y < clay.floor || y > clay.height) return 0;
  return clay.inner[rowAt(y)];
}
export const centredness = (clay) => 1 - clamp(clay.offset / 0.012, 0, 1);

// Bring the clay volume back to its starting value by changing height (opened pots, or
// lumps being coned up) or by scaling the radius (when the top is being pressed down).
function conserve(clay, mode = 'height') {
  const target = clay.volume;
  const current = measureVolume(clay);
  const diff = target - current;
  if (Math.abs(diff) < 1e-9) return;
  if (mode === 'wall' && clay.opened) {
    // Opening: clay displaced from the middle thickens the wall outward; the rim height holds.
    // Weighted toward the floor so the rim stays thin; pulls carry this clay up the wall.
    const fr = rowAt(clay.floor), top = topRow(clay);
    let wsum = 0;
    // Include the solid base below the floor so the pot widens as one form, with no undercut.
    const wt = (i) => (i < fr ? 1 : 1 - 0.5 * (i - fr) / Math.max(1, top - fr));
    for (let i = 0; i <= top; i++) wsum += wt(i);
    for (let i = 0; i <= top; i++) {
      const w = wt(i) / Math.max(wsum, 1e-6);
      clay.outer[i] = Math.sqrt(Math.max(1e-8, clay.outer[i] * clay.outer[i] + (diff * w / DY) / Math.PI));
    }
    return;
  }
  if (mode === 'radius') {
    const scale = Math.sqrt(Math.max(0.2, target / Math.max(current, 1e-9)));
    const top = topRow(clay);
    for (let i = 0; i <= top; i++) {
      const wall = clay.outer[i] - clay.inner[i];
      clay.outer[i] *= scale;
      if (clay.inner[i] > 0) clay.inner[i] = Math.max(0, clay.outer[i] - wall * scale);
    }
    return;
  }
  if (!clay.opened) {
    // A solid lump grows or shrinks as a whole: stretch the profile vertically.
    const oldH = clay.height;
    const newH = clamp(oldH * target / Math.max(current, 1e-9), 0.03, 0.3);
    const src = clay.outer.slice();
    for (let i = 0; i < ROWS; i++) {
      const y = i * DY;
      if (y > newH + DY) { clay.outer[i] = 0; continue; }
      const f = clamp((y / newH) * oldH / DY, 0, ROWS - 1), a = Math.floor(f), t = f - a;
      clay.outer[i] = src[a] + (src[Math.min(ROWS - 1, a + 1)] - src[a]) * t;
    }
    clay.height = newH;
    return;
  }
  const top = topRow(clay);
  const o = clay.outer[top] || 0.002, n = clay.inner[top];
  const ring = Math.max(1e-7, Math.PI * (o * o - n * n));
  let newHeight = clamp(clay.height + diff / ring, 0.012, MAX_HEIGHT - DY * 2);
  // Rows newly added above the old top inherit the top wall.
  const from = top, to = clamp(Math.floor(newHeight / DY) + 1, 0, ROWS - 1);
  for (let i = from + 1; i <= to; i++) {
    clay.outer[i] = clay.outer[from];
    clay.inner[i] = clay.inner[from];
    clay.rings[i] = clay.rings[from] * 0.9;
  }
  clay.height = newHeight;
}

function relax(clay, from, to, amount) {
  // Light smoothing keeps the profile continuous where tools act.
  const o = clay.outer, n = clay.inner;
  for (let pass = 0; pass < 2; pass++) {
    for (let i = Math.max(1, from); i < Math.min(topRow(clay), to); i++) {
      o[i] += ((o[i - 1] + o[i + 1]) * 0.5 - o[i]) * amount;
      if (n[i] > 0 && n[i - 1] > 0 && n[i + 1] > 0) n[i] += ((n[i - 1] + n[i + 1]) * 0.5 - n[i]) * amount;
    }
  }
}

function clampWalls(clay) {
  const top = topRow(clay);
  for (let i = 0; i < ROWS; i++) {
    if (i > top + 1) { clay.outer[i] = 0; clay.inner[i] = 0; continue; }
    clay.outer[i] = clamp(clay.outer[i], 0.006, 0.26);
    if (clay.inner[i] > 0) {
      clay.inner[i] = clamp(clay.inner[i], 0, clay.outer[i] - MIN_WALL);
    }
  }
}

/**
 * Apply one tool step.
 * @param tool 'centre' | 'open' | 'pull' | 'shape'
 * @param hand {r, y, dy, pressure} pointer position in the axis plane (metres), vertical speed (m/s), 0..1
 * @param dt seconds; spin 0..1 relative wheel speed (tools need the wheel turning)
 * @returns {string|null} a status hint
 */
export function applyTool(clay, tool, hand, dt, spin) {
  if (clay.collapsed > 0.02) return 'collapsed';
  if (spin < 0.05) return 'stopped';
  const rate = dt * clamp(spin, 0.2, 1.4) * (0.6 + hand.pressure * 0.8);
  const r = Math.abs(hand.r), y = clamp(hand.y, 0, clay.height + 0.01);
  const outerHere = radiusAt(clay, Math.min(y, clay.height));
  let hint = null;

  if (tool === 'centre') {
    const touching = r < outerHere + 0.006 || y > clay.height - 0.01;
    if (!touching) return 'reach';
    const depth = clamp((outerHere - r) / 0.02, 0, 1);
    clay.offset *= Math.exp(-rate * (1.6 + 3 * depth));
    for (const l of clay.lumps) l.amp *= Math.exp(-rate * (1.8 + 3 * depth));
    const nearTop = y > clay.height - 0.015 && r < outerHere * 0.85;
    if (nearTop) {
      // Press the dome down: lower the top and let the lump spread outward.
      const target = Math.max(0.035, y - 0.004);
      if (target < clay.height) {
        clay.height += (target - clay.height) * clamp(rate * 3, 0, 0.5);
        reshapeSolidTop(clay);
        conserve(clay, 'radius');
      }
    } else {
      // Squeeze the side: cone the clay up.
      const centre = rowAt(y), span = Math.round(0.05 / DY);
      for (let i = Math.max(0, centre - span); i <= Math.min(topRow(clay), centre + span); i++) {
        const fall = smooth(1 - Math.abs(i - centre) / span);
        const want = Math.min(clay.outer[i], r + 0.002);
        clay.outer[i] += (want - clay.outer[i]) * clamp(rate * 2.4 * fall, 0, 0.4);
        if (clay.opened && clay.inner[i] > 0) clay.inner[i] = Math.min(clay.inner[i], clay.outer[i] - MIN_WALL * 2);
      }
      conserve(clay, 'height');
    }
    relax(clay, 0, topRow(clay), 0.25);
    hint = clay.offset < 0.0012 ? 'centred' : 'centring';
  }

  else if (tool === 'open') {
    if (clay.offset > 0.004) hint = 'uncentred';
    const top = clay.height;
    const upper = clay.outer.slice(Math.max(0, topRow(clay) - Math.round(0.06 / DY)), topRow(clay) + 1);
    const outerTop = Math.max(...upper, 0.01);
    if (r > outerTop * 0.85 || hand.y < 0) return 'reach-centre';
    const wantFloor = clamp(hand.y, MIN_FLOOR, top - 0.01);
    if (!clay.opened) { clay.opened = true; clay.floor = top - 0.004; }
    clay.floor += (Math.min(clay.floor, wantFloor) - clay.floor) * clamp(rate * 2.2, 0, 0.4);
    const hole = clamp(r + 0.008, 0.012, outerTop - 0.012);
    const floorRow = rowAt(clay.floor);
    for (let i = floorRow; i <= topRow(clay) + 1; i++) {
      const want = hole;
      // A rounded inside corner at the floor.
      const corner = smooth(clamp((i - floorRow) / 6, 0, 1));
      const target = Math.max(clay.inner[i], want * (0.55 + 0.45 * corner));
      clay.inner[i] += (target - clay.inner[i]) * clamp(rate * 2.5, 0, 0.5);
      // Opening pushes clay outward: a fresh wall is thick, and the domed shoulder squares up.
      clay.outer[i] = Math.max(clay.outer[i], clay.inner[i] + 0.012);
    }
    for (let i = 0; i < floorRow; i++) clay.inner[i] = 0;
    conserve(clay, 'wall');
    hint = hint || 'opening';
  }

  else if (tool === 'pull') {
    if (!clay.opened) return 'open-first';
    const row = rowAt(y);
    if (row < rowAt(clay.floor) || y > clay.height) return 'reach-wall';
    const touching = r > clay.inner[row] - 0.012 && r < clay.outer[row] + 0.012;
    if (!touching) return 'reach-wall';
    const lifting = hand.dy > 0.004;
    if (clay.height >= MAX_HEIGHT - DY * 4 && lifting) {
      // Nowhere left to go: keep pulling and the over-stretched wall gives way.
      clay.strain += rate * 0.9;
      if (clay.strain > 1) collapse(clay, clay.height * 0.55);
      clay.version++;
      return clay.collapsed > 0.02 ? 'collapsed' : 'tall';
    }
    const span = Math.round(0.016 / DY);
    const throughRim = lifting && y > clay.height - 0.02;
    let thinnest = Infinity, thinRow = row;
    // Pulling low on the wall draws the base in toward the wall instead of leaving a wide disc.
    const floorRow = rowAt(clay.floor);
    if (row < floorRow + Math.round(0.03 / DY)) {
      // Draw the solid base in to meet the wall exactly at the floor: no wide disc, no undercut.
      const wallFoot = clay.outer[Math.min(topRow(clay), floorRow + 1)] + 0.002;
      for (let i = 0; i < floorRow; i++) clay.outer[i] += (Math.min(clay.outer[i], wallFoot) - clay.outer[i]) * clamp(rate * 1.6, 0, 0.3);
    }
    for (let i = Math.max(rowAt(clay.floor) + 1, row - span); i <= Math.min(topRow(clay), throughRim ? topRow(clay) : row + span); i++) {
      const rimZone = throughRim && i > row && i * DY > clay.height - 0.02;
      const fall = rimZone ? 0.55 : smooth(1 - Math.min(1, Math.abs(i - row) / span));
      if (fall <= 0) continue;
      const wall = clay.outer[i] - clay.inner[i];
      const squeeze = lifting ? 0.9 : 0.25;
      const newWall = Math.max(MIN_WALL, wall - wall * clamp(rate * squeeze * fall, 0, 0.2));
      // A pull thins the wall about its middle; radius changes belong to Shape.
      const mid = (clay.outer[i] + clay.inner[i]) * 0.5;
      clay.outer[i] = mid + newWall * 0.5;
      clay.inner[i] = Math.max(0.004, mid - newWall * 0.5);
      if (newWall < thinnest) { thinnest = newWall; thinRow = i; }
      // Each pull leaves its own ring depth: vary by row so the rings are not machine-regular.
      const jitter = 0.55 + 0.9 * Math.abs(Math.sin(i * 12.9898 + clay.version * 0.001) * 43758.5453 % 1);
      if (lifting) clay.rings[i] = Math.min(0.0005, clay.rings[i] + rate * 0.0005 * fall * jitter);
      clay.slip[i] = Math.min(1, clay.slip[i] + rate * 0.5 * fall);
    }
    conserve(clay, 'height');
    if (thinnest <= MIN_WALL * 1.06 && lifting) {
      clay.strain += rate * 0.8;
      hint = 'thin';
      if (clay.strain > 1) collapse(clay, thinRow * DY);
    } else {
      clay.strain = Math.max(0, clay.strain - dt * 0.4);
      hint = 'pulling';
    }
  }

  else if (tool === 'shape') {
    const row = rowAt(y);
    if (row > topRow(clay) || y < 0) return 'reach-wall';
    const span = Math.round(0.055 / DY);
    const target = clamp(r, 0.012, 0.24);
    for (let i = Math.max(1, row - span); i <= Math.min(topRow(clay), row + span); i++) {
      const d = (i - row) / span, fall = Math.exp(-d * d * 4.5);
      const o = clay.outer[i], n = clay.inner[i];
      const wall = o - n;
      const mid = (o + n) * 0.5;
      const k = clamp(rate * 1.8 * fall, 0, 0.3);
      // A hand can only move clay so fast: cap the radial change per step (about 3 cm/s at full speed).
      const maxStep = dt * 0.03 * clamp(spin, 0.2, 1.4);
      const midTarget = clay.opened && n > 0 ? target - wall * 0.5 : target;
      const newMid = mid + clamp((midTarget - mid) * k, -maxStep, maxStep);
      // Keep the cross-section area: wall thickness scales with 1/radius.
      const newWall = clay.opened ? Math.max(MIN_WALL, wall * mid / Math.max(newMid, 1e-4)) : wall;
      if (clay.opened && n > 0) {
        clay.outer[i] = newMid + newWall * 0.5;
        clay.inner[i] = Math.max(0.004, newMid - newWall * 0.5);
      } else {
        clay.outer[i] += (target - o) * k;
      }
      clay.rings[i] *= 1 - k * 0.15; // a rib smooths the throwing rings slightly
    }
    relax(clay, row - span, row + span, 0.35);
    conserve(clay, 'height');
    hint = 'shaping';
  }

  clampWalls(clay);
  clay.version++;
  return hint;
}

function reshapeSolidTop(clay) {
  // Keep the dome rounded while its top is pressed down.
  const top = clay.height, maxR = Math.max(...clay.outer.slice(0, Math.max(1, topRow(clay))));
  for (let i = 0; i <= topRow(clay); i++) {
    const t = clamp(i * DY / top, 0, 1);
    const dome = maxR * Math.pow(1 - Math.pow(t, 5), 0.35);
    clay.outer[i] = Math.min(clay.outer[i] * 1.02, Math.max(dome, 0.006));
  }
}

export function collapse(clay, atY = clay.height * 0.45) {
  clay.collapsed = 0.03;
  clay.strain = 0;
  clay.droopY = clamp(atY, clay.floor + 0.01, clay.height - 0.02);
  clay.droop = 0;
}

// Advance non-interactive animation (collapse sag, slip drying). Returns true if changed.
export function step(clay, dt) {
  let changed = false;
  if (clay.collapsed > 0 && clay.collapsed < 1) {
    const prev = clay.collapsed;
    clay.collapsed = Math.min(1, clay.collapsed + dt * 1.6);
    const k = clay.collapsed - prev;
    // The wall above the failed band slumps: it folds down toward the band, flares outward,
    // and leans to one side. Inner and outer walls move together so they never cross.
    const above = Math.max(0.01, clay.height - clay.droopY);
    const ease = k * (1 - prev) * 2.2;
    clay.height = Math.max(clay.droopY + 0.015, clay.height - above * ease * 0.75);
    const b = rowAt(clay.droopY), top = topRow(clay);
    for (let i = b; i <= top; i++) {
      const t = (i - b) / Math.max(1, top - b);
      const wall = clay.outer[i] - clay.inner[i];
      const mid = (clay.outer[i] + clay.inner[i]) * 0.5 * (1 + ease * 0.9 * t * t);
      clay.outer[i] = clamp(mid + wall * 0.5, 0.01, 0.26);
      if (clay.inner[i] > 0) clay.inner[i] = clamp(mid - wall * 0.5, 0.003, clay.outer[i] - MIN_WALL);
    }
    clay.droop = Math.min(1, clay.droop + k * 1.1);
    clay.buckle = Math.min(1, (clay.buckle || 0) + k * 1.3);
    clay.volume = measureVolume(clay);
    changed = true;
  }
  if (changed) clay.version++;
  return changed;
}

// Snapshot/restore for undo.
export function snapshot(clay) {
  return {
    outer: clay.outer.slice(), inner: clay.inner.slice(), rings: clay.rings.slice(), slip: clay.slip.slice(),
    height: clay.height, floor: clay.floor, opened: clay.opened, volume: clay.volume, offset: clay.offset,
    offsetAngle: clay.offsetAngle, lumps: clay.lumps.map((l) => ({ ...l })), strain: clay.strain, collapsed: clay.collapsed,
    droop: clay.droop, droopY: clay.droopY, droopAngle: clay.droopAngle, buckle: clay.buckle || 0,
  };
}
export function restore(clay, s) {
  clay.outer.set(s.outer); clay.inner.set(s.inner); clay.rings.set(s.rings); clay.slip.set(s.slip);
  Object.assign(clay, { height: s.height, floor: s.floor, opened: s.opened, volume: s.volume, offset: s.offset,
    offsetAngle: s.offsetAngle, lumps: s.lumps.map((l) => ({ ...l })), strain: s.strain, collapsed: s.collapsed,
    droop: s.droop ?? 0, droopY: s.droopY ?? 0, droopAngle: s.droopAngle ?? 0, buckle: s.buckle ?? 0 });
  clay.version++;
}
