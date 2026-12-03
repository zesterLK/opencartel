// One scalar field drives every reveal in the room. For a world position p:
//   d(p) = horizontal distance from the centre + height difference + a little noise
// A front is a threshold on d that grows from the centre to past the walls. Wire lines, real surfaces,
// the change pulse and the point-cloud scan are all fronts on this same field, so they stay in step.
import * as THREE from 'three/webgpu';
import { Fn, uniform, vec2, vec3, float, length, abs, mix, pow, smoothstep, max, min, sin, fract, dot, mx_noise_float, time, floor } from 'three/tsl';

const u = (v) => uniform(v);
export const F = {
  center: u(new THREE.Vector3(0, 0.4, 0)), room: u(32), noiseScale: u(0.14), noiseAmount: u(1.6), curve: u(2.1), descent: u(0.9),
  lines: u(0), surface: u(0), wire: u(0),               // 0..1 fronts; wire = lines kept visible everywhere (loader)
  trail: u(34), trailFloor: u(0.16), lineOpacity: u(1.3), lineGlow: u(0.6), pulseSpeed: u(5), pulseAmount: u(0.55),
  bandWidth: u(3.2), bandGlow: u(0.42), bandColor: u(new THREE.Color('#ffb454')), lineColor: u(new THREE.Color('#b9c4dc')),
  pulseFront: u(1), pulseTail: u(1), pulseFade: u(0), pulseShift: u(new THREE.Vector2()), pulseBand: u(4), pulseFlash: u(1),
  scan: u(0), scanWidth: u(2.2), scanGlow: u(0.28), scanColor: u(new THREE.Color('#9fd0ff')),
  pointer: u(0),                                         // how strongly the pointer trail uncovers wire and points
};

export const fieldDistance = Fn(([p]) => {
  const n = mx_noise_float(vec3(p.x.add(p.y.mul(0.7)), p.y.mul(0.5), p.z.sub(p.y.mul(0.4))).mul(F.noiseScale)).mul(F.noiseAmount);
  return length(p.xz.sub(F.center.xz)).add(abs(p.y.sub(F.center.y)).mul(F.descent)).add(n);
});
// turn a 0..1 progress into a distance threshold; the curve makes fronts start slowly and race outward
export const front = (t, extra = 0) => mix(F.noiseAmount.negate().sub(0.5), F.room.add(F.noiseAmount).add(extra), pow(t, F.curve));

const dither = (p) => fract(sin(dot(floor(p.mul(34)), vec3(12.9898, 78.233, 37.719))).mul(43758.5453));

// for real surfaces: x = keep this fragment (0/1), y = glow riding the reveal front, z = glow riding the scan front
export const bandGlow = (r) => F.bandColor.mul(r.y).add(F.scanColor.mul(r.z));
export const surfaceReveal = Fn(([p]) => {
  const d = fieldDistance(p), th = front(F.surface), sc = front(F.scan);
  const shown = smoothstep(th, th.sub(0.08), d);
  const band = pow(smoothstep(th.sub(F.bandWidth), th, d), 2).mul(shown).mul(F.surface.lessThan(0.999).select(1, 0));
  // the scan eats surfaces from the centre outward through a dithered edge
  const kept = smoothstep(sc.sub(F.scanWidth), sc, d.add(dither(p).sub(0.5).mul(F.scanWidth)));
  const scanBand = pow(smoothstep(sc.add(F.scanWidth.mul(1.6)), sc, d), 2).mul(kept).mul(min(F.scan.mul(F.scan.oneMinus()).mul(30), 1)); // fades in and out with the scan, so it never pops on
  return vec3(shown.mul(kept), band.mul(F.bandGlow), scanBand.mul(F.scanGlow));
});

// how much of the point cloud shows here (the part the scan has passed)
export const scanned = (p) => { const sc = front(F.scan); return smoothstep(sc.add(0.5), sc.sub(1.5), fieldDistance(p)); };

// for wire edges: brightness of a segment at centroid p
export const wireLevel = Fn(([p, rnd]) => {
  const d = fieldDistance(p), a = front(F.lines), s = front(F.surface);
  const lit = smoothstep(a, a.sub(0.6), d);
  const tail = smoothstep(a.sub(F.trail), a, d);
  // lines lead the surface front and fade where the real surface has arrived
  const reveal = lit.mul(mix(F.trailFloor, 1, tail)).mul(max(smoothstep(s.sub(1), s.add(0.2), d), F.wire));
  // change pulse: a band of wire sweeping across the finished room
  const shift = length(F.pulseShift), dp = d.sub(length(p.xz.sub(F.center.xz))).add(length(p.xz.sub(F.center.xz).sub(F.pulseShift)));
  const pf = front(F.pulseFront, shift), pb = pf.sub(F.pulseBand);
  const head = smoothstep(pb, pf, dp), behind = smoothstep(min(front(F.pulseTail, shift), pb.sub(0.01)), pb, dp);
  const pulse = smoothstep(pf, pf.sub(0.6), dp).mul(max(head, pow(behind, 3).mul(0.8))).mul(F.pulseFade).mul(F.pulseFlash);
  const sc = scanned(p).mul(0.4);
  const flicker = mix(1, sin(time.mul(F.pulseSpeed).add(rnd.mul(13))).mul(0.5).add(0.5), F.pulseAmount);
  return max(max(reveal, pulse), sc).mul(flicker);
});
