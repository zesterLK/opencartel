// The cistern: a round concrete hall built in code (no model files): a ring of columns round the plinth, an arcade
// of piers behind it, a dark aisle and the outer wall, so the room recedes in layers. The same geometry gives
// its solid surfaces, its wire edges and its point cloud. Swap this module to stage the curtain elsewhere.
import * as THREE from 'three/webgpu';
import { setGlow } from './glow.js';
import { MeshSurfaceSampler } from 'three/addons/math/MeshSurfaceSampler.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  uniform, attribute, varying, atan, vec2, vec3, vec4, float, mix, smoothstep, max, min, abs, fract, sin, cos, pow, dot, length, normalize, time, hash, uint,
  positionWorld, normalWorld, normalView, cameraPosition, screenUV, uv, mrt, mx_noise_float, reflector, instancedBufferAttribute, instanceIndex, floor, step,
} from 'three/tsl';
import { F, surfaceReveal, wireLevel, scanned, bandGlow } from './field.js';

const TAU = Math.PI * 2;
export const ROOM = { radius: 15.2, outer: 22.5, piers: 16, aisleRadius: 19, height: 12.5, plinthTop: 0.36, plinthRadius: 4.6, emitterY: 10.4, emitterRadius: 3.4, columns: 8, columnRadius: 9 };

function build() {
  const parts = { concrete: [], emitter: [], lampCool: [], lampWarm: [] };
  const add = (g, kind = 'concrete') => { parts[kind].push(g.index ? g.toNonIndexed() : g); return g; };
  const box = (w, h, d, x, y, z, ry = 0, kind) => add(new THREE.BoxGeometry(w, h, d).rotateY(ry).translate(x, y, z), kind);
  const polar = (r, a) => [Math.cos(a) * r, Math.sin(a) * r];
  const inward = (g) => { g.scale(-1, 1, 1); const n = g.getAttribute('normal'); for (let i = 0; i < n.count; i++) n.setXYZ(i, -n.getX(i), -n.getY(i), -n.getZ(i)); return g; };
  const { radius: R, outer: RO, height: H } = ROOM;

  // plinth and its step, the walkway in from the entrance
  add(new THREE.CylinderGeometry(ROOM.plinthRadius, ROOM.plinthRadius, ROOM.plinthTop, 48).translate(0, ROOM.plinthTop / 2, 0));
  add(new THREE.CylinderGeometry(5.5, 5.5, 0.18, 48).translate(0, 0.09, 0));
  box(2.4, 0.18, 17.2, 0, 0.09, 13.8);
  // outer wall, faceted so it reads as cast panels
  add(inward(new THREE.CylinderGeometry(RO, RO, H, 48, 5, true).translate(0, H / 2, 0)));
  // the arcade: piers with capitals carrying a lintel ring, then a row of slender columns in the aisle behind
  for (let k = 0; k < ROOM.piers; k++) {
    const a = ((k + 0.5) / ROOM.piers) * TAU, [x, z] = polar(R, a), [ax, az] = polar(ROOM.aisleRadius, (k / ROOM.piers) * TAU);
    box(1.3, 10.2, 1.3, x, 5.1, z, -a); box(1.7, 0.4, 1.7, x, 0.2, z, -a); box(1.9, 0.5, 1.9, x, 9.95, z, -a);
    box(0.62, H, 0.62, ax, H / 2, az, -(k / ROOM.piers) * TAU);
  }
  add(new THREE.LatheGeometry([[14.5, 10.2], [15.9, 10.2], [15.9, 11.6], [14.5, 11.6], [14.5, 10.2]].map(([x, y]) => new THREE.Vector2(x, y)), 32));
  // columns with bases and capitals, and the ring beam they carry
  const lampSpots = [];
  for (let k = 0; k < ROOM.columns; k++) {
    const a = ((k + 0.5) / ROOM.columns) * TAU, [x, z] = polar(ROOM.columnRadius, a);
    box(0.95, 10.2, 0.95, x, 5.1, z, -a); box(1.35, 0.5, 1.35, x, 0.25, z, -a); box(1.55, 0.5, 1.55, x, 9.95, z, -a);
    // an uplight on a kerb at the foot of each column, on the side that faces the plinth
    const [lx, lz] = polar(ROOM.columnRadius - 1.05, a); box(0.62, 0.46, 0.62, lx, 0.23, lz, -a); box(0.36, 0.05, 0.36, lx, 0.485, lz, -a, 'lampWarm');
    lampSpots.push({ kind: 'warm', x: polar(ROOM.columnRadius - 1.3, a)[0], y: 1.25, z: polar(ROOM.columnRadius - 1.3, a)[1] });
  }
  add(new THREE.LatheGeometry([[8.3, 10.2], [9.7, 10.2], [9.7, 11.3], [8.3, 11.3], [8.3, 10.2]].map(([x, y]) => new THREE.Vector2(x, y)), 16));
  // ceiling slab with radial ribs, and the drum the rain falls from
  add(new THREE.RingGeometry(ROOM.emitterRadius, RO, 48, 1).rotateX(Math.PI / 2).translate(0, H, 0));
  for (let k = 0; k < 16; k++) { const a = (k / 16) * TAU, [x, z] = polar(12.95, a); box(18.7, 0.9, 0.42, x, H - 0.45, z, -a); }
  add(new THREE.CylinderGeometry(ROOM.emitterRadius, ROOM.emitterRadius, H - ROOM.emitterY, 40, 1, true).translate(0, (H + ROOM.emitterY) / 2, 0));
  add(new THREE.CylinderGeometry(ROOM.emitterRadius + 0.25, ROOM.emitterRadius + 0.25, 0.3, 40, 1, true).translate(0, ROOM.emitterY + 0.15, 0));
  add(new THREE.CircleGeometry(ROOM.emitterRadius, 40).rotateX(Math.PI / 2).translate(0, ROOM.emitterY, 0), 'emitter');
  // thin light slots in the outer wall; from inside they are glimpsed between piers and aisle columns
  for (let k = 0; k < ROOM.piers; k++) {
    const a = ((k + 0.5) / ROOM.piers) * TAU, [x, z] = polar(RO - 0.1, a);   // in line with the piers, so none sits straight behind the curtain
    box(0.08, 7.2, 0.2, x, 4.9, z, -a, 'lampCool');
  }
  // a stair up the far side
  for (let i = 0; i < 7; i++) { const a = TAU * 0.69, [x, z] = polar(11.2 + i * 0.55, a); box(0.55, 0.26 * (i + 1), 3.2, x, 0.13 * (i + 1), z, -a); }
  return { parts, lampSpots };
}

export function createRoom({ trail, pointCount = 140000, reflection = true, reflectionScale = 0.4, motes = 2400 }) {
  const group = new THREE.Group(); group.name = 'room';
  const { parts, lampSpots } = build();
  const U = { shafts: uniform(1), lamps: uniform(1), emitter: uniform(1), light: uniform(1), motes: uniform(1) };
  const reveal = surfaceReveal(positionWorld);
  const glow = (m, extra) => {
    const band = bandGlow(reveal);
    setGlow(m, vec4(extra ? band.add(extra) : band, 1));
    return band;
  };

  // concrete: tone, streaks, formwork seams and damp near the water, all from world position
  const concrete = new THREE.MeshStandardNodeMaterial({ roughness: 0.9, metalness: 0, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
  {
    const p = positionWorld, big = mx_noise_float(p.mul(0.33)), streak = mx_noise_float(p.mul(vec3(2.6, 0.5, 2.6))), fine = mx_noise_float(p.mul(15));
    const seam = smoothstep(0.035, 0, abs(fract(p.y.div(1.25).add(0.5)).sub(0.5))).mul(step(0.5, abs(normalWorld.y).oneMinus()));
    const damp = smoothstep(2.2, 0.1, p.y.add(streak.mul(0.6)));
    const tone = float(0.8).add(big.mul(0.13)).add(streak.mul(0.08)).add(fine.mul(0.035)).sub(seam.mul(0.18));
    // no baked light here, so shade by hand: darker up under the slab and down at the waterline
    const shade = mix(0.55, 1, smoothstep(ROOM.height, ROOM.height - 4, p.y)).mul(mix(0.7, 1, smoothstep(0, 1.6, p.y)));
    concrete.colorNode = vec3(0.285, 0.285, 0.29).mul(tone).mul(mix(1, 0.5, damp)).mul(shade);
    concrete.roughnessNode = mix(float(0.92), 0.45, damp).add(fine.mul(0.05));
    concrete.maskNode = reveal.x.greaterThan(0.5);
    // the wall slots wash the outer wall and the backs of the aisle columns; whatever faces the plinth stays a silhouette
    const rad = length(p.xz), out = p.xz.div(max(rad, 1e-3)), lobe = pow(cos(atan(p.z, p.x).mul(ROOM.piers).sub(TAU * 0.5)).mul(0.5).add(0.5), 2.5);
    const facing = max(dot(normalWorld.xz, out), 0).mul(smoothstep(ROOM.outer - 6.5, ROOM.outer - 1.5, rad)).mul(0.75).add(step(ROOM.outer - 0.4, rad).mul(mix(0.35, 1, lobe)));
    const wash = vec3(0.5, 0.62, 0.85).mul(facing).mul(smoothstep(0.2, 2.5, p.y)).mul(smoothstep(11.5, 6.5, p.y)).mul(U.lamps).mul(0.1).mul(tone);
    // and the lit emitter throws a little light back onto the ribs and ring beams round it
    const lift = vec3(0.55, 0.66, 0.9).mul(smoothstep(15, ROOM.emitterRadius, rad)).mul(smoothstep(ROOM.height - 3.4, ROOM.height - 0.4, p.y)).mul(U.emitter).mul(0.045).mul(tone);
    concrete.emissiveNode = glow(concrete).add(wash.add(lift).mul(reveal.x));
  }
  const emitter = new THREE.MeshStandardNodeMaterial({ roughness: 0.55, metalness: 0.7, color: '#1a1d22', polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
  {
    const q = positionWorld.xz.mul(4.2), row = floor(q.y), c = vec2(fract(q.x.add(row.mul(0.5))), fract(q.y)).sub(0.5);
    const dots = smoothstep(0.2, 0.08, length(c)).mul(smoothstep(ROOM.emitterRadius, ROOM.emitterRadius - 0.3, length(positionWorld.xz)));
    const lit = vec3(0.75, 0.84, 1).mul(dots).mul(U.emitter).mul(2.2);
    emitter.maskNode = reveal.x.greaterThan(0.5);
    emitter.emissiveNode = glow(emitter, lit.mul(0.6)).add(lit);
  }
  const lamp = (color, power) => {
    const m = new THREE.MeshBasicNodeMaterial(); const c = vec3(...new THREE.Color(color).toArray()).mul(U.lamps).mul(power);
    m.colorNode = c; m.maskNode = reveal.x.greaterThan(0.5); setGlow(m, vec4(c.mul(0.22).add(bandGlow(reveal)), 1)); return m;
  };
  const mats = { concrete, emitter, lampCool: lamp('#cfe2ff', 0.7), lampWarm: lamp('#ffb873', 2.4) };
  const all = [];
  for (const kind in parts) {
    const g = mergeGeometries(parts[kind]); all.push(g);
    const mesh = new THREE.Mesh(g, mats[kind]); mesh.name = `room-${kind}`; group.add(mesh);
  }

  // lights: one cool wash from the emitter and a warm uplight at the foot of each column
  const lights = [];
  const key = new THREE.SpotLight('#dbe8ff', 300, 40, 0.8, 0.9, 1.7); key.position.set(0, ROOM.height - 0.4, 0); key.target.position.set(0, 0, 0); group.add(key, key.target); lights.push([key, 300]);
  const hemi = new THREE.HemisphereLight('#93a0b8', '#1c1f24', 0.11); group.add(hemi); lights.push([hemi, 0.11]);
  for (const s of lampSpots) {
    const l = new THREE.PointLight('#ffac68', 15, 8, 1.8);
    l.position.set(s.x, s.y, s.z); group.add(l); lights.push([l, l.intensity]);
  }

  // still water with a soft mirror
  const waterMat = new THREE.MeshBasicNodeMaterial();
  {
    const p = positionWorld, t = time;
    const rip = vec2(mx_noise_float(vec3(p.x.mul(1.7), p.z.mul(1.7), t.mul(0.35))), mx_noise_float(vec3(p.z.mul(1.7).add(9), p.x.mul(1.7), t.mul(0.31))));
    const r = length(p.xz), rings = sin(r.mul(9).sub(t.mul(5))).mul(smoothstep(8.5, 5.4, r)).mul(smoothstep(4.4, 5.6, r));
    const view = normalize(cameraPosition.sub(p)), fres = mix(0.3, 1, pow(float(1).sub(abs(view.y)), 3));
    let col = vec3(0.012, 0.016, 0.022);
    if (reflection) {
      const refl = reflector({ resolutionScale: reflectionScale }); refl.target.rotateX(-Math.PI / 2); refl.target.position.y = 0.02; group.add(refl.target);
      refl.uvNode = refl.uvNode.add(rip.mul(0.012).add(normalize(p.xz.add(1e-4)).mul(rings.mul(0.009))));
      col = col.add(refl.rgb.mul(fres).mul(0.85));
    } else col = col.add(vec3(0.02, 0.028, 0.04).mul(fres).mul(rip.x.mul(0.5).add(1)));
    waterMat.colorNode = col; waterMat.maskNode = reveal.x.greaterThan(0.5);
    setGlow(waterMat, vec4(bandGlow(reveal).mul(0.6), 1));
  }
  const water = new THREE.Mesh(new THREE.CircleGeometry(ROOM.outer, 64).rotateX(-Math.PI / 2).translate(0, 0.02, 0), waterMat); water.name = 'room-water'; group.add(water);
  const waterEdgeGeo = new THREE.CircleGeometry(ROOM.outer, 8).rotateX(-Math.PI / 2);

  // a cheap light shaft under the emitter
  const shaftMat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }); shaftMat.fog = false;
  {
    const y = uv().y, n = mx_noise_float(vec3(positionWorld.x.mul(0.8), positionWorld.y.mul(0.25).add(time.mul(0.12)), positionWorld.z.mul(0.8))).mul(0.3).add(0.75);
    // beams: the emitter is a grid of holes, so the shaft is streaked round its axis and the streaks drift
    const ang = atan(positionWorld.z, positionWorld.x), beams = mx_noise_float(vec3(ang.mul(7), time.mul(0.05), positionWorld.y.mul(0.06))).mul(0.5).add(0.5);
    const a = pow(abs(normalView.z), 2.2).mul(smoothstep(0, 0.25, y)).mul(smoothstep(1.02, 0.55, y).mul(0.8).add(0.2)).mul(n).mul(mix(0.45, 1.5, smoothstep(0.25, 0.8, beams))).mul(U.shafts).mul(0.1).mul(reveal.x);
    shaftMat.colorNode = vec4(vec3(0.62, 0.74, 1).mul(a), 1);
  }
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(ROOM.emitterRadius - 0.1, ROOM.plinthRadius + 0.6, ROOM.emitterY - 0.2, 40, 1, true).translate(0, (ROOM.emitterY + 0.2) / 2, 0), shaftMat);
  shaft.renderOrder = 2; shaft.name = 'room-shaft'; group.add(shaft);

  // dust in the light: a few thousand slow motes, brightest inside the shaft, so the air has depth
  const moteCount = motes;
  const moteMat = new THREE.SpriteNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true }); moteMat.fog = false;
  {
    const h = (n) => hash(instanceIndex.add(uint(n))), t = time;
    const r0 = pow(h(401), 0.6).mul(8.5), a0 = h(409).mul(TAU).add(t.mul(h(419).sub(0.5).mul(0.02)));
    const y0 = fract(h(421).add(t.mul(mix(0.003, 0.012, h(431))))).mul(ROOM.emitterY - 0.6).add(0.4);
    const drift = vec3(sin(t.mul(0.21).add(h(433).mul(TAU))), sin(t.mul(0.17).add(h(439).mul(TAU))).mul(0.5), cos(t.mul(0.19).add(h(443).mul(TAU)))).mul(0.35);
    const mp = vec3(cos(a0).mul(r0), y0, sin(a0).mul(r0)).add(drift), dist = length(mp.sub(cameraPosition));
    const inShaft = smoothstep(ROOM.plinthRadius + 1.4, ROOM.emitterRadius - 0.6, length(mp.xz)).mul(0.94).add(0.06);
    const tw = sin(t.mul(h(449).mul(1.4).add(0.4)).add(h(457).mul(TAU))).mul(0.5).add(0.5);
    const lvl = varying(inShaft.mul(mix(0.25, 1, tw)).mul(smoothstep(0.6, 3, dist)).mul(smoothstep(30, 14, dist)).mul(smoothstep(0.4, 1.2, y0)).mul(smoothstep(ROOM.emitterY - 0.2, ROOM.emitterY - 1.5, y0)));
    moteMat.positionNode = mp;
    moteMat.scaleNode = mix(0.012, 0.03, h(461));
    const a = smoothstep(0.5, 0.15, length(uv().sub(0.5))).mul(lvl).mul(U.shafts).mul(U.motes);
    moteMat.colorNode = vec4(vec3(0.8, 0.88, 1).mul(a).mul(0.5), 1);
    setGlow(moteMat, vec4(vec3(0.8, 0.88, 1).mul(a).mul(0.25), 1));
  }
  const dust = new THREE.Sprite(moteMat); dust.count = moteCount; dust.frustumCulled = false; dust.renderOrder = 2; dust.name = 'room-motes'; dust.visible = moteCount > 0; group.add(dust);

  // wire: every hard edge of the room, each segment knowing its midpoint and a random number
  const merged = mergeGeometries(all.map((g) => { const c = new THREE.BufferGeometry(); c.setAttribute('position', g.getAttribute('position')); return c; }));
  const edges = new THREE.EdgesGeometry(merged, 30);
  {
    const pos = edges.getAttribute('position'), cen = new Float32Array(pos.count * 3), rnd = new Float32Array(pos.count);
    for (let i = 0; i < pos.count; i += 2) {
      const r = Math.random();
      for (let k = 0; k < 3; k++) { const m = (pos.getComponent(i, k) + pos.getComponent(i + 1, k)) / 2; cen[i * 3 + k] = m; cen[(i + 1) * 3 + k] = m; }
      rnd[i] = rnd[i + 1] = r;
    }
    edges.setAttribute('aCentroid', new THREE.BufferAttribute(cen, 3)); edges.setAttribute('aRandom', new THREE.BufferAttribute(rnd, 1));
  }
  const wireMat = new THREE.LineBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }); wireMat.fog = false;
  const trailAt = trail ? trail.sample(screenUV) : float(0);
  {
    const base = varying(wireLevel(attribute('aCentroid', 'vec3'), attribute('aRandom', 'float')));
    const lvl = max(base, min(trailAt, 1).mul(F.pointer)).mul(F.lineOpacity);
    wireMat.colorNode = vec4(F.lineColor.mul(lvl), 1);
    setGlow(wireMat, vec4(F.lineColor.mul(lvl).mul(F.lineGlow), 1));
  }
  const wire = new THREE.LineSegments(edges, wireMat); wire.renderOrder = 1; wire.frustumCulled = false; wire.name = 'room-wire'; group.add(wire);

  // point cloud: the same surfaces sampled evenly, shown where the scan has passed or the pointer wipes
  const sampler = new MeshSurfaceSampler(new THREE.Mesh(mergeGeometries([merged, waterEdgeGeo.toNonIndexed()].map((g) => { const c = new THREE.BufferGeometry(); c.setAttribute('position', g.getAttribute('position')); return c; })))).build();
  const pts = new Float32Array(pointCount * 3), v = new THREE.Vector3();
  for (let i = 0; i < pointCount; i++) { sampler.sample(v); pts[i * 3] = v.x; pts[i * 3 + 1] = v.y; pts[i * 3 + 2] = v.z; }
  const ptMat = new THREE.SpriteNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true }); ptMat.fog = false;
  const PU = { size: uniform(0.03), twinkle: uniform(0.6), fadeFar: uniform(46), level: uniform(1) };
  {
    const ip = instancedBufferAttribute(new THREE.InstancedBufferAttribute(pts, 3)), dist = length(ip.sub(cameraPosition));
    const tw = mix(1, sin(time.mul(hash(instanceIndex.add(uint(211))).mul(1.6).add(0.5)).add(hash(instanceIndex.add(uint(223))).mul(6.283))).mul(0.5).add(0.5), PU.twinkle);
    const fade = smoothstep(0.8, 5, dist).mul(smoothstep(PU.fadeFar, PU.fadeFar.mul(0.5), dist));
    const presence = varying(scanned(ip).mul(tw).mul(fade)), wipe = varying(fade.mul(mix(0.5, 1, hash(instanceIndex.add(uint(307))))));
    ptMat.positionNode = ip;
    ptMat.scaleNode = PU.size.mul(mix(0.55, 1.3, hash(instanceIndex.add(uint(131))))).mul(min(dist.div(9), 1).mul(0.6).add(0.4));
    const c = uv().sub(0.5), disc = smoothstep(0.5, 0.3, length(c));
    const a = disc.mul(presence.add(wipe.mul(min(trailAt, 1)).mul(F.pointer))).mul(PU.level);
    ptMat.colorNode = vec4(F.scanColor.mul(a).mul(0.8), 1);
    setGlow(ptMat, vec4(F.scanColor.mul(a).mul(0.45), 1));
  }
  const cloud = new THREE.Sprite(ptMat); cloud.count = pointCount; cloud.frustumCulled = false; cloud.renderOrder = 1; cloud.name = 'room-points'; group.add(cloud);

  const setLight = (k) => { for (const [l, base] of lights) l.intensity = base * k; U.lamps.value = 0.25 + 0.75 * k; U.emitter.value = k; };
  return { group, U, PU, wire, cloud, water, shaft, dust, setLight, edgeCount: edges.getAttribute('position').count / 2 };
}
