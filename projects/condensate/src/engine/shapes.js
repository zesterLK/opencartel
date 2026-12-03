// Turns anything into a cloud of target points for the curtain to condense into.
// Every sampler returns { points, normals }: Float32Array(count * 4) each.
//   points:  x, y, z in a unit box centred on the origin, w = a random number per particle
//   normals: surface normal xyz, w = how deep the point sits under the form's top surface (for shading)
import * as THREE from 'three/webgpu';
import { MeshSurfaceSampler } from 'three/addons/math/MeshSurfaceSampler.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const TAU = Math.PI * 2;
const alloc = (n) => ({ points: new Float32Array(n * 4), normals: new Float32Array(n * 4) });
const put = (a, i, x, y, z, w) => { a[i * 4] = x; a[i * 4 + 1] = y; a[i * 4 + 2] = z; a[i * 4 + 3] = w; };
const soft = () => (Math.random() + Math.random() + Math.random() - 1.5) / 1.5;

// ---------- built-in forms ----------
export function knot(n, { p = 2, q = 3, tube = 0.085 } = {}) {
  const o = alloc(n), c = new THREE.Vector3(), c2 = new THREE.Vector3(), t = new THREE.Vector3(), b = new THREE.Vector3(), nn = new THREE.Vector3();
  const at = (u, v) => { const r = 0.5 * (2 + Math.cos(q * u)); v.set(r * Math.cos(p * u), r * Math.sin(p * u), -Math.sin(q * u) * 0.9); return v; };
  for (let i = 0; i < n; i++) {
    const u = Math.random() * TAU, a = Math.random() * TAU, rr = tube * Math.sqrt(Math.random()) * 3;
    at(u, c); at(u + 0.01, c2); t.subVectors(c2, c).normalize();
    b.set(0, 0, 1).cross(t).normalize(); nn.crossVectors(t, b);
    const dx = b.x * Math.cos(a) + nn.x * Math.sin(a), dy = b.y * Math.cos(a) + nn.y * Math.sin(a), dz = b.z * Math.cos(a) + nn.z * Math.sin(a);
    put(o.points, i, c.x + dx * rr, c.y + dy * rr, c.z + dz * rr, Math.random());
    put(o.normals, i, dx, dy, dz, 0);
  }
  return o;
}

// a core with tilted orbit rings
export function orbits(n, { rings = 3 } = {}) {
  const o = alloc(n), v = new THREE.Vector3(), nn = new THREE.Vector3(), e = new THREE.Euler();
  for (let i = 0; i < n; i++) {
    const pick = Math.random();
    if (pick < 0.3) {
      v.randomDirection(); nn.copy(v); v.multiplyScalar(0.2 * (1 - Math.random() * 0.08));
    } else {
      const k = Math.floor(Math.random() * rings), a = Math.random() * TAU, R = 0.32 + k * 0.085, w = soft() * 0.022, hgt = soft() * 0.012;
      v.set(Math.cos(a) * (R + w), hgt, Math.sin(a) * (R + w)); nn.set(Math.cos(a), hgt > 0 ? 0.6 : -0.6, Math.sin(a)).normalize();
      e.set(0.5 + k * 0.9, k * 1.3, 0.35 * k); v.applyEuler(e); nn.applyEuler(e);
    }
    put(o.points, i, v.x, v.y, v.z, Math.random()); put(o.normals, i, nn.x, nn.y, nn.z, 0);
  }
  return o;
}

// a column of stacked, slowly twisting plates
export function stack(n, { plates = 9 } = {}) {
  const o = alloc(n);
  for (let i = 0; i < n; i++) {
    const k = Math.floor(Math.random() * plates), y = (k + 0.5) / plates - 0.5, tw = k * 0.32, s = 0.2 + 0.14 * Math.sin((k / (plates - 1)) * Math.PI);
    let x, z, nx = 0, ny = 0, nz = 0;
    const face = Math.random();
    if (face < 0.55) { x = (Math.random() * 2 - 1) * s; z = (Math.random() * 2 - 1) * s; ny = Math.random() < 0.7 ? 1 : -1; }
    else { const side = Math.floor(Math.random() * 4), u = (Math.random() * 2 - 1) * s; x = side < 2 ? (side ? s : -s) : u; z = side < 2 ? u : (side === 2 ? s : -s); nx = side < 2 ? (side ? 1 : -1) : 0; nz = side < 2 ? 0 : (side === 2 ? 1 : -1); }
    const yy = y + (ny ? ny * 0.018 : soft() * 0.018);
    const c = Math.cos(tw), sn = Math.sin(tw);
    put(o.points, i, x * c + z * sn, yy, z * c - x * sn, Math.random());
    put(o.normals, i, nx * c + nz * sn, ny, nz * c - nx * sn, 0);
  }
  return o;
}

// a disc of terrain with ridges
export function relief(n) {
  const o = alloc(n);
  const hgt = (x, z) => 0.16 * Math.exp(-(x * x + z * z) * 9) * (1.2 + Math.sin(x * 14) * Math.cos(z * 11) * 0.5) + 0.045 * Math.sin(x * 9 + 1) * Math.sin(z * 7) + 0.02 * Math.sin(x * 31) * Math.sin(z * 27);
  for (let i = 0; i < n; i++) {
    const r = 0.5 * Math.sqrt(Math.random()), a = Math.random() * TAU, x = Math.cos(a) * r, z = Math.sin(a) * r, y = hgt(x, z);
    const e = 0.004, dx = (hgt(x + e, z) - y) / e, dz = (hgt(x, z + e) - y) / e, l = Math.hypot(dx, 1, dz);
    put(o.points, i, x, y - 0.06, z, Math.random()); put(o.normals, i, -dx / l, 1 / l, -dz / l, 0);
  }
  return o;
}

// ---------- your own shapes ----------
// Any filled 2D picture (text, logo, photo) becomes a slab: bright / opaque pixels hold more particles.
function fromPixels(n, data, w, h, { depth = 0.12, relief = 0, weight } = {}) {
  const cdf = new Float32Array(w * h); let sum = 0;
  for (let i = 0; i < w * h; i++) { sum += weight(data, i * 4); cdf[i] = sum; }
  if (sum <= 0) throw new Error('Nothing to sample: the picture is empty.');
  const o = alloc(n), lum = (i) => (data[i * 4] + data[i * 4 + 1] + data[i * 4 + 2]) / 765, s = 1 / Math.max(w, h);
  const filled = (x, y) => x >= 0 && y >= 0 && x < w && y < h && weight(data, (y * w + x) * 4) > 0.2;
  for (let i = 0; i < n; i++) {
    const r = Math.random() * sum; let lo = 0, hi = w * h - 1;
    while (lo < hi) { const m = (lo + hi) >> 1; if (cdf[m] < r) lo = m + 1; else hi = m; }
    const px = lo % w, py = (lo / w) | 0, x = (px + Math.random() - w / 2) * s, y = -(py + Math.random() - h / 2) * s;
    const front = Math.random() < 0.5 ? 1 : -1, bump = relief * lum(lo);
    // pixels on the outline get a sideways normal so the slab reads as solid
    const ex = (filled(px + 2, py) ? 0 : 1) - (filled(px - 2, py) ? 0 : 1), ey = (filled(px, py - 2) ? 0 : 1) - (filled(px, py + 2) ? 0 : 1);
    const onEdge = ex !== 0 || ey !== 0, z = onEdge ? (Math.random() - 0.5) * depth : front * (depth / 2 + bump * (front > 0 ? 1 : 0));
    put(o.points, i, x, y, z, Math.random());
    const l = Math.hypot(ex, ey, onEdge ? 0.3 : 1); put(o.normals, i, ex / l, ey / l, (onEdge ? 0.3 : 1) * front / l, 0);
  }
  return o;
}

export function text(n, str, { font = '700 220px "Anybody", "Arial Black", Arial, sans-serif', depth = 0.1 } = {}) {
  const lines = String(str || '?').slice(0, 40).split('\n'), c = document.createElement('canvas'), g = c.getContext('2d', { willReadFrequently: true });
  g.font = font; const lh = 230, w = Math.ceil(Math.max(...lines.map((l) => g.measureText(l).width))) + 40, h = lines.length * lh + 40;
  const k = Math.min(1, 640 / Math.max(w, h)); c.width = Math.max(8, Math.round(w * k)); c.height = Math.max(8, Math.round(h * k));
  g.scale(k, k); g.font = font; g.fillStyle = '#fff'; g.textBaseline = 'middle'; g.textAlign = 'center';
  lines.forEach((l, i) => g.fillText(l, w / 2, 20 + lh * (i + 0.5)));
  return fromPixels(n, g.getImageData(0, 0, c.width, c.height).data, c.width, c.height, { depth, weight: (d, i) => d[i + 3] / 255 });
}

export async function image(n, src, { depth = 0.06, relief = 0.12 } = {}) {
  const img = new Image(); img.crossOrigin = 'anonymous'; img.src = src; await img.decode();
  const k = Math.min(1, 512 / Math.max(img.naturalWidth, img.naturalHeight)), c = document.createElement('canvas');
  c.width = Math.max(8, Math.round(img.naturalWidth * k)); c.height = Math.max(8, Math.round(img.naturalHeight * k));
  const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0, c.width, c.height);
  const d = g.getImageData(0, 0, c.width, c.height).data;
  let opaque = true; for (let i = 3; i < d.length; i += 4) if (d[i] < 250) { opaque = false; break; }
  // a cut-out uses its alpha; a full photo uses brightness
  const weight = opaque ? (p, i) => Math.pow((p[i] + p[i + 1] + p[i + 2]) / 765, 1.6) : (p, i) => p[i + 3] / 255;
  return fromPixels(n, d, c.width, c.height, { depth, relief: opaque ? relief : 0, weight });
}

function fromGeometry(n, geometry) {
  const sampler = new MeshSurfaceSampler(new THREE.Mesh(geometry)).build(), o = alloc(n), p = new THREE.Vector3(), nn = new THREE.Vector3();
  for (let i = 0; i < n; i++) { sampler.sample(p, nn); put(o.points, i, p.x, p.y, p.z, Math.random()); put(o.normals, i, nn.x, nn.y, nn.z, 0); }
  return o;
}

export async function svg(n, source, { depth = 0.1 } = {}) {
  const { SVGLoader } = await import('three/addons/loaders/SVGLoader.js');
  const markup = /^\s*</.test(source) ? source : await (await fetch(source)).text();
  const shapes = new SVGLoader().parse(markup).paths.flatMap((p) => p.toShapes());
  if (!shapes.length) throw new Error('This SVG has no filled shapes.');
  const box = new THREE.Box2(); for (const s of shapes) for (const pt of s.getPoints()) box.expandByPoint(pt);
  const size = box.getSize(new THREE.Vector2()), g = new THREE.ExtrudeGeometry(shapes, { depth: depth * Math.max(size.x, size.y), curveSegments: 6, bevelEnabled: false }).rotateX(Math.PI);
  const o = fromGeometry(n, g); g.dispose(); return o;
}

export async function model(n, url) {
  const [{ GLTFLoader }] = await Promise.all([import('three/addons/loaders/GLTFLoader.js')]);
  const gltf = await new GLTFLoader().loadAsync(url); gltf.scene.updateMatrixWorld(true);
  const parts = [];
  gltf.scene.traverse((m) => {
    if (!m.isMesh) return;
    const g = new THREE.BufferGeometry(); g.setAttribute('position', m.geometry.getAttribute('position').clone());
    if (m.geometry.index) g.setIndex(m.geometry.index.clone());
    g.applyMatrix4(m.matrixWorld); parts.push(g.index ? g.toNonIndexed() : g);
  });
  if (!parts.length) throw new Error('This model has no meshes.');
  const merged = mergeGeometries(parts); merged.computeVertexNormals();
  const o = fromGeometry(n, merged); merged.dispose(); parts.forEach((g) => g.dispose()); return o;
}

// raw xyz (and optional normals) you already have
export function points(n, xyz, nrm) {
  const o = alloc(n), m = xyz.length / 3;
  for (let i = 0; i < n; i++) {
    const j = i % m; put(o.points, i, xyz[j * 3], xyz[j * 3 + 1], xyz[j * 3 + 2], Math.random());
    if (nrm) put(o.normals, i, nrm[j * 3], nrm[j * 3 + 1], nrm[j * 3 + 2], 0); else put(o.normals, i, 0, 1, 0, 0);
  }
  return o;
}

// ---------- shared finishing ----------
// Centre and scale to a unit box, then measure how far each point sits below the form's top surface.
export function finish(o, rotation) {
  const { points: P, normals: N } = o, n = P.length / 4, v = new THREE.Vector3(), box = new THREE.Box3(), e = rotation ? new THREE.Euler(...rotation) : null;
  for (let i = 0; i < n; i++) {
    v.set(P[i * 4], P[i * 4 + 1], P[i * 4 + 2]); if (e) v.applyEuler(e); P[i * 4] = v.x; P[i * 4 + 1] = v.y; P[i * 4 + 2] = v.z; box.expandByPoint(v);
    if (e) { v.set(N[i * 4], N[i * 4 + 1], N[i * 4 + 2]).applyEuler(e); N[i * 4] = v.x; N[i * 4 + 1] = v.y; N[i * 4 + 2] = v.z; }
  }
  const c = box.getCenter(new THREE.Vector3()), s = box.getSize(new THREE.Vector3()), k = 1 / Math.max(s.x, s.y, s.z, 1e-6);
  for (let i = 0; i < n; i++) { P[i * 4] = (P[i * 4] - c.x) * k; P[i * 4 + 1] = (P[i * 4 + 1] - c.y) * k; P[i * 4 + 2] = (P[i * 4 + 2] - c.z) * k; }
  const G = 48, cell = (a) => Math.min(G - 1, Math.max(0, Math.floor((a + 0.5) * G))), top = new Float32Array(G * G).fill(-1);
  for (let i = 0; i < n; i++) { const k2 = cell(P[i * 4 + 2]) * G + cell(P[i * 4]); top[k2] = Math.max(top[k2], P[i * 4 + 1]); }
  for (let i = 0; i < n; i++) {
    const cx = cell(P[i * 4]), cz = cell(P[i * 4 + 2]); let m = -1;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const x = cx + a, z = cz + b; if (x >= 0 && z >= 0 && x < G && z < G) m = Math.max(m, top[z * G + x]); }
    N[i * 4 + 3] = Math.max(0, m - P[i * 4 + 1] - 0.03);
  }
  o.extent = s.multiplyScalar(k);
  return o;
}

// Give every form the same particle ordering along one axis, so a morph moves as a coherent sweep
// instead of every grain crossing the whole shape. axis: 0 = none, 1 = bottom to top, 2 = side to side.
let perm = null;
export function pair(o, axis = 2) {
  if (!axis) return o;
  const { points: P, normals: N } = o, n = P.length / 4, key = axis === 1 ? 1 : 0;
  const order = Uint32Array.from({ length: n }, (_, i) => i).sort((a, b) => P[a * 4 + key] - P[b * 4 + key]);
  if (!perm || perm.length !== n) {
    perm = Uint32Array.from({ length: n }, (_, i) => i); let s = 2654435769;
    for (let i = n - 1; i > 0; i--) { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; const j = s % (i + 1); [perm[i], perm[j]] = [perm[j], perm[i]]; }
  }
  const p2 = new Float32Array(n * 4), n2 = new Float32Array(n * 4);
  for (let r = 0; r < n; r++) { const from = order[r] * 4, to = perm[r] * 4; for (let k = 0; k < 4; k++) { p2[to + k] = P[from + k]; n2[to + k] = N[from + k]; } }
  o.points = p2; o.normals = n2; return o;
}

const BUILT_IN = { knot, orbits, stack, relief };
// source: { kind: 'knot' | 'orbits' | 'stack' | 'relief' | 'text' | 'svg' | 'image' | 'model' | 'points', ... }
export async function sample(source, count, pairing = 2) {
  let o;
  if (BUILT_IN[source.kind]) o = BUILT_IN[source.kind](count, source);
  else if (source.kind === 'text') { await document.fonts?.load('700 220px "Anybody"').catch(() => {}); o = text(count, source.text, source); }
  else if (source.kind === 'svg') o = await svg(count, source.markup || source.url, source);
  else if (source.kind === 'image') o = await image(count, source.url, source);
  else if (source.kind === 'model') o = await model(count, source.url);
  else if (source.kind === 'points') o = points(count, source.positions, source.normals);
  else throw new Error(`Unknown shape kind: ${source.kind}`);
  return pair(finish(o, source.rotation), pairing);
}
