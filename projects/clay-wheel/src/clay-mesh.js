// Builds and updates the clay surface from the clay profiles.
// One fixed-size indexed grid (profile points × angular columns) is rewritten in place,
// so the GPU buffers are never reallocated while throwing.
import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ROWS, DY, RING_WAVELENGTH, topRow } from './clay.js';

const RIM = 12, FLOOR = 8;
// Slowly varying phase so ring spacing is irregular, like hand-made throwing lines.
const ringJitter = (y) => 1.4 * Math.sin(y * 31) + 0.8 * Math.sin(y * 83 + 1.3);
const PROFILE = ROWS + RIM + ROWS + FLOOR;

export function createClayGeometry(segments = 168) {
  const cols = segments + 1;
  const count = PROFILE * cols;
  const geometry = new THREE.BufferGeometry();
  const position = new THREE.BufferAttribute(new Float32Array(count * 3), 3).setUsage(THREE.DynamicDrawUsage);
  const normal = new THREE.BufferAttribute(new Float32Array(count * 3), 3).setUsage(THREE.DynamicDrawUsage);
  const uv = new THREE.BufferAttribute(new Float32Array(count * 2), 2).setUsage(THREE.DynamicDrawUsage);
  const color = new THREE.BufferAttribute(new Float32Array(count * 3), 3).setUsage(THREE.DynamicDrawUsage);
  const index = [];
  for (let p = 0; p < PROFILE - 1; p++) {
    for (let j = 0; j < segments; j++) {
      const a = p * cols + j, b = a + 1, c = a + cols, d = c + 1;
      index.push(a, c, b, b, c, d);
    }
  }
  geometry.setIndex(index);
  const outerIndexCount = (ROWS - 1 + Math.floor(RIM / 2)) * segments * 6;
  geometry.setAttribute('position', position);
  geometry.setAttribute('normal', normal);
  geometry.setAttribute('uv', uv);
  geometry.setAttribute('color', color);
  geometry.userData = { segments, cols, profileR: new Float32Array(PROFILE), profileY: new Float32Array(PROFILE),
    profileSide: new Float32Array(PROFILE), profileShade: new Float32Array(PROFILE), profileSlip: new Float32Array(PROFILE),
    profileRing: new Float32Array(PROFILE), cos: new Float32Array(cols), sin: new Float32Array(cols), outerIndexCount };
  for (let j = 0; j < cols; j++) {
    const a = (j / segments) * Math.PI * 2;
    geometry.userData.cos[j] = Math.cos(a);
    geometry.userData.sin[j] = Math.sin(a);
  }
  return geometry;
}

function buildProfile(clay, ud) {
  const { profileR: R, profileY: Y, profileSide: S, profileShade: SH, profileSlip: SL, profileRing: RG } = ud;
  const top = topRow(clay), height = clay.height;
  let k = 0;
  const push = (r, y, side, shade, slip, ring) => { R[k] = Math.max(0, r); Y[k] = y; S[k] = side; SH[k] = shade; SL[k] = slip; RG[k] = ring; k++; };
  const outerTop = clay.outer[top];
  const innerTop = clay.opened ? clay.inner[top] : 0;

  // 1. Outer wall, bottom to top. A slight slurry foot where the clay meets the wheel.
  for (let i = 0; i < ROWS; i++) {
    const y = Math.min(i * DY, height);
    const ii = Math.min(i, top);
    const foot = i < 2 ? (2 - i) * 0.0006 : 0;
    // A solid lump closes over its crown: rows above the last full row taper to the axis.
    if (!clay.opened && i > top) { push(0, height, 1, 1, 0, 0); continue; }
    push(clay.outer[ii] + foot, y, 1, 1, Math.min(1, clay.slip[ii] + (i < 6 ? (6 - i) * 0.12 : 0)), i <= top ? clay.rings[ii] : 0);
  }
  // 2. Rim: a rounded lip from the outer wall over to the inner wall (or a dome cap when solid).
  const wall = Math.max(outerTop - innerTop, 0.002);
  for (let s = 1; s <= RIM; s++) {
    const t = s / (RIM + 1);
    const a = t * Math.PI;
    if (clay.opened) {
      const mid = (outerTop + innerTop) * 0.5, half = wall * 0.5;
      const lift = Math.min(half, 0.004);
      push(mid + Math.cos(a) * half, height + Math.sin(a) * lift, 0, 1, 0.4, 0);
    } else {
      const cap = Math.min(outerTop * 0.35, 0.02);
      const rr = outerTop * Math.cos(t * Math.PI * 0.5);
      // The outer wall has already closed over the crown to the axis; keep the rim there too.
      push(0, height, 0, 1, 0.3, 0);
    }
  }
  // 3. Inner wall, top down to the floor.
  for (let i = ROWS - 1; i >= 0; i--) {
    const y = Math.min(i * DY, height);
    if (!clay.opened) { push(0, height, -1, 1, 0, 0); continue; }
    const ii = Math.min(i, top);
    const below = y < clay.floor;
    const yy = below ? clay.floor : y;
    const r = below ? clay.inner[Math.max(0, Math.round(clay.floor / DY))] : clay.inner[ii];
    // Cavity darkening: deeper inside a narrow pot receives less light.
    const depth = (height - yy) / Math.max(0.02, innerTop * 2.2);
    push(r, yy, -1, 1 - Math.min(0.42, depth * 0.22), clay.slip[ii] * 0.6, clay.rings[ii] * 0.7);
  }
  // 4. Floor, from the inside corner to the axis.
  const fr = clay.opened ? clay.inner[Math.max(0, Math.round(clay.floor / DY))] : 0;
  const floorY = clay.opened ? clay.floor : height;
  for (let s = 1; s <= FLOOR; s++) {
    const t = s / FLOOR;
    push(fr * (1 - t), floorY - Math.sin(t * Math.PI) * 0.0006, -1, clay.opened ? 0.62 : 1, 0.7, 0);
  }
  return k;
}

export function updateClayGeometry(geometry, clay) {
  const ud = geometry.userData;
  buildProfile(clay, ud);
  const { segments, cols, profileR: R, profileY: Y, profileSide: S, profileShade: SH, profileSlip: SL, profileRing: RG, cos, sin } = ud;
  const pos = geometry.attributes.position.array, uv = geometry.attributes.uv.array, col = geometry.attributes.color.array;
  const ox = Math.cos(clay.offsetAngle) * clay.offset, oz = Math.sin(clay.offsetAngle) * clay.offset;
  const lumps = clay.lumps, h = Math.max(clay.height, 0.01);
  const nrm = geometry.attributes.normal.array;
  const K = (Math.PI * 2) / RING_WAVELENGTH;
  let arc = 0;
  for (let p = 0; p < PROFILE; p++) {
    if (p > 0) arc += Math.hypot(R[p] - R[p - 1], Y[p] - Y[p - 1]);
    const y = Y[p], side = S[p];
    const lumpWeight = 0.6 + 0.4 * (1 - y / h);
    // Profile normal from neighbouring points: tangent (dr, dy) rotated to (dy, -dr).
    const reach = ud.ringNormals === false ? 3 : 1;
    const pa = Math.max(0, p - reach), pb = Math.min(PROFILE - 1, p + reach);
    let tr = R[pb] - R[pa], ty = Y[pb] - Y[pa];
    if (Math.abs(tr) + Math.abs(ty) < 1e-9) { tr = 0; ty = side >= 0 ? 1 : -1; }
    let nr0 = ty, ny0 = -tr;
    const nl = Math.hypot(nr0, ny0) || 1; nr0 /= nl; ny0 /= nl;
    for (let j = 0; j < cols; j++) {
      const theta = (j / segments) * Math.PI * 2;
      let r = R[p];
      if (r > 0) {
        // Helical throwing rings: one wavelength of rise per revolution keeps the seam continuous.
        if (RG[p] > 0) r += side * RG[p] * Math.sin(((y + (theta / (Math.PI * 2)) * RING_WAVELENGTH) / RING_WAVELENGTH) * Math.PI * 2 + ringJitter(y));
        const rs = Math.min(1, r / 0.05), lumpScale = lumpWeight * rs * rs * (3 - 2 * rs) * (1 - Math.max(0, (y / h - 0.85) / 0.15) * (clay.opened ? 0 : 1));
        for (const l of lumps) r += l.amp * lumpScale * Math.cos(l.k * theta + l.phase);
        r = Math.max(0, r);
      }
      const v = (p * cols + j) * 3;
      let nr = nr0, ny = ny0;
      if (RG[p] > 0 && ud.ringNormals !== false) {
        const g = side * RG[p] * K * Math.cos(((y + (theta / (Math.PI * 2)) * RING_WAVELENGTH) / RING_WAVELENGTH) * Math.PI * 2 + ringJitter(y));
        ny -= Math.max(-0.6, Math.min(0.6, g * 0.75)) * nr;
        const l2 = Math.hypot(nr, ny) || 1; nr /= l2; ny /= l2;
      }
      nrm[v] = nr * cos[j]; nrm[v + 1] = ny; nrm[v + 2] = nr * sin[j];
      // Collapse: buckling folds in the failed band and an oval, wavering rim (inner and outer together).
      if (clay.buckle > 0 && r > 0 && y > clay.droopY - 0.03) {
        const band = Math.exp(-Math.pow((y - clay.droopY) / 0.018, 2));
        const up = Math.min(1, Math.max(0, (y - clay.droopY) / Math.max(0.02, h - clay.droopY)));
        r += clay.buckle * (band * 0.006 * Math.sin(6 * theta + clay.droopAngle) + up * up * (0.012 * Math.cos(2 * (theta - clay.droopAngle)) + 0.004 * Math.sin(3 * theta + 1.7)));
      }
      // Collapse: the wall above the failed band leans and sags as one piece.
      let lx = 0, lz = 0, sag = 0;
      if (clay.droop > 0 && y > clay.droopY) { const d = y - clay.droopY; const lean = clay.droop * d * d * 5.5; lx = Math.cos(clay.droopAngle) * lean; lz = Math.sin(clay.droopAngle) * lean; sag = clay.droop * d * d * 1.6 * (1 + 0.6 * Math.cos(theta - clay.droopAngle)); }
      pos[v] = r * cos[j] + ox + lx;
      pos[v + 1] = y - sag;
      pos[v + 2] = r * sin[j] + oz + lz;
      const u = (p * cols + j) * 2;
      uv[u] = j / segments;
      uv[u + 1] = arc * 6;
      // Vertex colour: cavity shade and lighter, creamier slip.
      const slip = ud.ringNormals === false ? 0 : SL[p], shade = SH[p] * (ud.ringNormals === false && side < 0 ? 0.72 : 1);
      col[v] = shade * (1 + slip * 0.3);
      col[v + 1] = shade * (1 + slip * 0.28);
      col[v + 2] = shade * (1 + slip * 0.25);
    }
  }
  geometry.attributes.position.needsUpdate = true;
  geometry.attributes.normal.needsUpdate = true;
  geometry.attributes.uv.needsUpdate = true;
  geometry.attributes.color.needsUpdate = true;
  if (!geometry.boundingSphere) geometry.boundingSphere = new THREE.Sphere();
  geometry.boundingSphere.set(new THREE.Vector3(0, h * 0.5, 0), Math.hypot(h * 0.6, 0.3));
}

// A clean, watertight, centred copy for export: the profile is closed at the axis at the
// bottom (base) and at the floor, revolved, and its seam welded.
export function exportGeometry(clay, segments = 128) {
  const ud = { profileR: new Float32Array(PROFILE), profileY: new Float32Array(PROFILE), profileSide: new Float32Array(PROFILE),
    profileShade: new Float32Array(PROFILE), profileSlip: new Float32Array(PROFILE), profileRing: new Float32Array(PROFILE) };
  buildProfile(clay, ud);
  const pts = [new THREE.Vector2(0, 0)];
  for (let p = 0; p < PROFILE; p++) {
    const v = new THREE.Vector2(Math.max(0, ud.profileR[p]), ud.profileY[p]);
    const last = pts[pts.length - 1];
    if (Math.abs(v.x - last.x) + Math.abs(v.y - last.y) > 1e-5) pts.push(v);
  }
  const end = pts[pts.length - 1];
  if (end.x > 1e-5) pts.push(new THREE.Vector2(0, end.y));
  const lathe = new THREE.LatheGeometry(pts, segments);
  lathe.deleteAttribute('uv'); lathe.deleteAttribute('normal'); // weld on position only
  const welded = mergeVertices(lathe, 1e-6);
  const src = welded.index.array, kept = [];
  for (let t = 0; t < src.length; t += 3) { const a = src[t], b = src[t + 1], c = src[t + 2]; if (a !== b && b !== c && a !== c) kept.push(a, b, c); }
  welded.setIndex(kept);
  welded.computeVertexNormals();
  lathe.dispose();
  return welded;
}
