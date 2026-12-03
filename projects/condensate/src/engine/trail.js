// A screen-space smear that follows the pointer and fades. The room reads it to uncover wire edges
// and point-cloud dots under the cursor, like wiping a fogged window.
import * as THREE from 'three/webgpu';
import { Fn, uniform, texture, uv, vec2, vec4, float, exp, min, length, mix } from 'three/tsl';
import { capsule } from './fluid.js';

export function createTrail({ size = 128 } = {}) {
  const U = { aspect: uniform(1), pointer: uniform(new THREE.Vector2(-9, -9)), prev: uniform(new THREE.Vector2(-9, -9)), speed: uniform(0), dt: uniform(1 / 60), radius: uniform(0.085), decay: uniform(1.1), awake: uniform(0) };
  const mk = () => { const t = new THREE.RenderTarget(size, size, { type: THREE.HalfFloatType, depthBuffer: false }); t.texture.generateMipmaps = false; return t; };
  let a = mk(), b = mk();
  const tex = texture(a.texture), texel = 1 / size;
  const m = new THREE.NodeMaterial(); m.depthTest = false; m.depthWrite = false;
  m.fragmentNode = Fn(() => {
    const s = (dx, dy) => tex.sample(uv().add(vec2(dx * texel, dy * texel))).x;
    const blur = mix(tex.sample(uv()).x, s(1, 0).add(s(-1, 0)).add(s(0, 1)).add(s(0, -1)).mul(0.25), 0.35);
    const p = uv().mul(vec2(U.aspect, 1));
    const add = capsule(p, U.prev.mul(vec2(U.aspect, 1)), U.pointer.mul(vec2(U.aspect, 1)), U.radius).mul(min(U.speed, 1)).mul(U.dt).mul(30);
    return vec4(min(blur.mul(exp(U.decay.mul(U.dt).negate())).add(add), 2), 0, 0, 1);
  })();
  const quad = new THREE.QuadMesh(m);
  let energy = 0;
  function step(renderer, dt) {
    energy = Math.max(energy * Math.exp(-U.decay.value * dt), U.speed.value);
    U.awake.value = energy > 0.01 ? 1 : 0;
    if (energy <= 0.01) return;
    U.dt.value = dt; tex.value = a.texture;
    const rt = renderer.getRenderTarget(), mrt = renderer.getMRT(); renderer.setMRT(null);
    renderer.setRenderTarget(b); quad.render(renderer); renderer.setRenderTarget(rt); renderer.setMRT(mrt);
    [a, b] = [b, a]; tex.value = a.texture;
  }
  return { U, tex, step, sample: (st) => tex.sample(st).x.mul(U.awake) };
}
