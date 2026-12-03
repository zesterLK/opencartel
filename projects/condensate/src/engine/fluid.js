// 2D stable-fluids solver on a vertical plane that always faces the camera through the curtain.
// Fragment passes into half-float targets, so it runs the same on WebGPU and WebGL2.
// Velocity is in world units per second. A mist scalar is advected through the same field.
import * as THREE from 'three/webgpu';
import { Fn, uniform, texture, uv, vec2, vec3, vec4, float, length, dot, max, min, mix, exp, abs, clamp, smoothstep, sign } from 'three/tsl';

const target = (w, h) => {
  const t = new THREE.RenderTarget(w, h, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false });
  t.texture.minFilter = t.texture.magFilter = THREE.LinearFilter;
  t.texture.generateMipmaps = false;
  t.texture.wrapS = t.texture.wrapT = THREE.ClampToEdgeWrapping;
  return t;
};

const gauss = (p, c, r) => { const d = p.sub(c); return exp(dot(d, d).div(r.mul(r)).negate()); };
// falloff around the segment a→b, so fast pointer moves leave a continuous stroke
export const capsule = (p, a, b, r) => {
  const ab = b.sub(a);
  const t = clamp(dot(p.sub(a), ab).div(max(dot(ab, ab), 1e-6)), 0, 1);
  return gauss(p, a.add(ab.mul(t)), r);
};

export function createFluid({ nx = 96, ny = 128, width = 10, height = 11 } = {}) {
  const U = {
    size: uniform(new THREE.Vector2(width, height)),
    origin: uniform(new THREE.Vector3()), // world point at the bottom centre of the plane
    right: uniform(new THREE.Vector2(1, 0)), // plane's horizontal axis in world xz
    pointer: uniform(new THREE.Vector2(-100, -100)),
    pointerPrev: uniform(new THREE.Vector2(-100, -100)),
    pointerVel: uniform(new THREE.Vector2()),
    ambient: uniform(new THREE.Vector2(-100, -100)),
    ambientVel: uniform(new THREE.Vector2()),
    dt: uniform(1 / 60),
    dissipation: uniform(1.5), vorticity: uniform(0.05),
    pointerStrength: uniform(2.4), pointerRadius: uniform(0.5),
    ambientStrength: uniform(0.18), ambientRadius: uniform(0.66),
    pointerMist: uniform(2.9), floorMist: uniform(0.25), floorBand: uniform(0.8), mistDecay: uniform(0.5), mistRise: uniform(0.25),
    depthFalloff: uniform(8.4),
  };
  const texel = vec2(1 / nx, 1 / ny);
  const h = U.size.mul(texel); // cell size in world units

  let velA = target(nx, ny), velB = target(nx, ny), prsA = target(nx, ny), prsB = target(nx, ny);
  let mistA = target(nx, ny), mistB = target(nx, ny);
  const aux = target(nx, ny); // r = curl, g = divergence

  const tVel = texture(velA.texture), tPrs = texture(prsA.texture), tAux = texture(aux.texture), tMist = texture(mistA.texture);
  const at = (t, dx, dy) => t.sample(uv().add(texel.mul(vec2(dx, dy))));

  const quad = new THREE.QuadMesh();
  const make = (fn) => { const m = new THREE.NodeMaterial(); m.fragmentNode = Fn(fn)(); m.depthTest = false; m.depthWrite = false; return m; };

  const curlMat = make(() => {
    const c = at(tVel, 1, 0).y.sub(at(tVel, -1, 0).y).div(h.x.mul(2)).sub(at(tVel, 0, 1).x.sub(at(tVel, 0, -1).x).div(h.y.mul(2)));
    return vec4(c, 0, 0, 1);
  });

  const advectMat = make(() => {
    const p = uv().mul(U.size);
    const v0 = tVel.sample(uv()).xy;
    const v = tVel.sample(uv().sub(v0.mul(U.dt).div(U.size))).xy.toVar();
    // vorticity confinement keeps the small swirls alive on a coarse grid
    const g = vec2(abs(at(tAux, 1, 0).x).sub(abs(at(tAux, -1, 0).x)).div(h.x), abs(at(tAux, 0, 1).x).sub(abs(at(tAux, 0, -1).x)).div(h.y));
    const n = g.div(max(length(g), 1e-5));
    const c = tAux.sample(uv()).x;
    v.addAssign(vec2(n.y.mul(c), n.x.mul(c).negate()).mul(U.vorticity).mul(min(h.x, h.y)).mul(U.dt));
    const k = float(1).sub(exp(U.dt.mul(-8)));
    const stir = capsule(p, U.pointerPrev, U.pointer, U.pointerRadius).mul(k).mul(min(length(U.pointerVel), 1));
    v.assign(mix(v, U.pointerVel.mul(U.pointerStrength), stir));
    const amb = gauss(p, U.ambient, U.ambientRadius).mul(k).mul(min(U.ambientStrength, 1));
    v.assign(mix(v, U.ambientVel.mul(U.ambientStrength), amb));
    v.mulAssign(exp(U.dissipation.mul(U.dt).negate()));
    const sp = length(v);
    v.mulAssign(min(float(1), float(12).div(max(sp, 1e-5))));
    // closed side walls and floor, open top
    const edge = smoothstep(0, 0.03, uv().x).mul(smoothstep(1, 0.97, uv().x));
    return vec4(v.x.mul(edge), v.y, 0, 1);
  });

  const divMat = make(() => {
    const d = at(tVel, 1, 0).x.sub(at(tVel, -1, 0).x).div(h.x.mul(2)).add(at(tVel, 0, 1).y.sub(at(tVel, 0, -1).y).div(h.y.mul(2)));
    return vec4(0, d, 0, 1);
  });

  const jacobiMat = make(() => {
    const ix = float(1).div(h.x.mul(h.x)), iy = float(1).div(h.y.mul(h.y));
    const s = at(tPrs, 1, 0).x.add(at(tPrs, -1, 0).x).mul(ix).add(at(tPrs, 0, 1).x.add(at(tPrs, 0, -1).x).mul(iy));
    return vec4(s.sub(tAux.sample(uv()).y).div(ix.add(iy).mul(2)), 0, 0, 1);
  });
  const dampMat = make(() => vec4(tPrs.sample(uv()).x.mul(0.8), 0, 0, 1));

  const projectMat = make(() => {
    const gx = at(tPrs, 1, 0).x.sub(at(tPrs, -1, 0).x).div(h.x.mul(2));
    const gy = at(tPrs, 0, 1).x.sub(at(tPrs, 0, -1).x).div(h.y.mul(2));
    return vec4(tVel.sample(uv()).xy.sub(vec2(gx, gy)), 0, 1);
  });

  const mistMat = make(() => {
    const p = uv().mul(U.size);
    const v = tVel.sample(uv()).xy.add(vec2(0, U.mistRise));
    const m = tMist.sample(uv().sub(v.mul(U.dt).div(U.size))).x;
    const src = capsule(p, U.pointerPrev, U.pointer, U.pointerRadius).mul(min(length(U.pointerVel), 6)).mul(U.pointerMist)
      .add(smoothstep(U.floorBand, 0, p.y).mul(U.floorMist));
    return vec4(min(m.add(src.mul(U.dt)).mul(exp(U.mistDecay.mul(U.dt).negate())), 4), 0, 0, 1);
  });

  const draw = (renderer, mat, to) => { quad.material = mat; renderer.setRenderTarget(to); quad.render(renderer); };

  function step(renderer, iterations = 6, withMist = true) {
    const prevTarget = renderer.getRenderTarget(), prevMRT = renderer.getMRT ? renderer.getMRT() : null;
    if (renderer.setMRT) renderer.setMRT(null);
    tVel.value = velA.texture; draw(renderer, curlMat, aux);
    draw(renderer, advectMat, velB); [velA, velB] = [velB, velA]; tVel.value = velA.texture;
    draw(renderer, divMat, aux);
    tPrs.value = prsA.texture; draw(renderer, dampMat, prsB); [prsA, prsB] = [prsB, prsA];
    for (let i = 0; i < iterations; i++) { tPrs.value = prsA.texture; draw(renderer, jacobiMat, prsB); [prsA, prsB] = [prsB, prsA]; }
    tPrs.value = prsA.texture; draw(renderer, projectMat, velB); [velA, velB] = [velB, velA]; tVel.value = velA.texture;
    if (withMist) { tMist.value = mistA.texture; draw(renderer, mistMat, mistB); [mistA, mistB] = [mistB, mistA]; tMist.value = mistA.texture; }
    renderer.setRenderTarget(prevTarget); if (renderer.setMRT) renderer.setMRT(prevMRT);
  }

  // plane coordinates (world units from the bottom-left corner) of a world position
  const planeOf = (p) => vec2(dot(p.xz.sub(U.origin.xz), U.right).add(U.size.x.mul(0.5)), p.y.sub(U.origin.y));
  // flow felt by a particle: fades with distance in front of / behind the plane
  const flowAt = (p) => {
    const q = planeOf(p);
    const st = q.div(U.size);
    const inside = st.x.greaterThanEqual(0).and(st.x.lessThanEqual(1)).and(st.y.greaterThanEqual(0)).and(st.y.lessThanEqual(1));
    const depth = dot(p.xz.sub(U.origin.xz), vec2(U.right.y.negate(), U.right.x));
    const fall = exp(depth.div(U.depthFalloff).pow(2).negate());
    const v = tVel.sample(st).xy.mul(fall).mul(inside.select(1, 0));
    return vec3(U.right.x.mul(v.x), v.y, U.right.y.mul(v.x));
  };

  return { U, step, flowAt, planeOf, velocity: tVel, mist: tMist, nx, ny, width, height };
}
