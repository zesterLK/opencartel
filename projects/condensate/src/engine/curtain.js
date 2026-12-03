// The curtain: one GPU buffer of particles that fall as rain from a ceiling emitter and,
// on request, are pulled out of the rain by springs to condense into a shape.
//   pos = xyz + bind (0 = rain, 1 = part of the form)       vel = xyz + splash life
//   tgt / tgtPrev = where the particle belongs in the current / previous form (unit box + random)
//   nrm / nrmPrev = the form's surface normal there + depth under the top surface
//   aux = what the renderer needs: lit normal + depth
import * as THREE from 'three/webgpu';
import { setGlow } from './glow.js';
import {
  Fn, If, uniform, instancedArray, instanceIndex, hash, uint, float, vec2, vec3, vec4, mix, smoothstep, clamp, max, min, sqrt, sin, cos,
  length, normalize, dot, pow, exp, select, time, uv, varying, positionGeometry, cameraViewMatrix, cameraProjectionMatrix, mrt, floor, abs, textureLoad, ivec2, int,
} from 'three/tsl';

const TAU = Math.PI * 2;

export const CURTAIN_DEFAULTS = {
  // emitter and rain
  span: 6.4, top: 10.4, bottom: 0.36, fallSpeed: 0.8, gravity: 3, terminal: 4, speedVariation: 0.5, jitter: 0.1, swayAmount: 0, swaySpeed: 0.5, stiffness: 60,
  splashChance: 0.45, splashSpeed: 1.1, splashUp: 1.6, splashLife: 0.7,
  // form placement and life
  formSize: 5.6, formHeight: 5.0, facing: 0.06, spin: 0.012, swing: 0.12, swingSpeed: 0.6, breathe: 0.1, breatheSpeed: 1.4, breatheScale: 4,
  // condensing
  stagger: 0.7, sweep: 0.7, formStiffness: 58, returnSnap: 12, returnVariation: 0.1, formDamping: 0.43, assemblyDamping: 0.95,
  // morph path
  morphStagger: 0.6, morphLead: 0.8, morphEase: 3.5, arcLift: 0.2, arcSide: 1.2, arcBurst: 1, arcScatter: 0.6, morphNoise: 1.5, morphNoiseScale: 2.3,
  // air
  rainInfluence: 0.42, gustPush: 15, release: 0.8, releaseThreshold: 0.5, formNoise: 0.75, rainNoise: 0.08, noiseScale: 1.7, noiseSpeed: 3,
  // look
  particleSize: 0.038, sizeVariation: 0.55, glint: 1.9, sphereShading: 0.5, heightShade: 8, topIntensity: 1.95, warmIntensity: 0.4, bounce: 0.05, matterGlow: 0.3, depthShade: 0.62, rim: 0.9, flash: 2.2,
  fastMin: 3, fastMax: 7,
  rainWidth: 0.006, rainMinPixels: 1.6, rainStretch: 0.05, rainMinLength: 0.02, rainOpacity: 0.3, rainGlow: 1.0, fadeTop: 0.6, fadeBottom: 0.5,
  mistIntensity: 0.34, mistBreakup: 0.7,
};
export const CURTAIN_COLORS = { albedo: '#b4bcc8', dark: '#07090c', top: '#e6ecf2', warm: '#ffc48a', fast: '#ffb454', rain: '#dfe8f5', flash: '#ffd9a6', mist: '#93a9c4' };

// A divergence-free vector field made of a few travelling waves: each term is (d × k) cos(k·p + ωt),
// which has zero divergence, so particles swirl without bunching up.
const WAVES = [
  [[0.82, 0.31, -0.48], [0.2, 1, 0.3], 0.0, 1, 1], [[-0.27, 0.91, 0.36], [1, 0.1, -0.4], 1.7, 1, 1], [[0.44, -0.39, 0.81], [-0.3, 0.5, 1], 3.1, 1, 1],
  [[-1.52, 0.97, 0.63], [0.4, 0.2, 1], 2.3, 0.5, 1.6], [[1.21, 0.48, -1.47], [1, -0.6, 0.1], 0.4, 0.5, 1.6], [[0.39, -1.68, -0.92], [0.7, 0.3, -1], 5.2, 0.5, 1.6],
  [[2.9, -1.8, 1.1], [0.1, 1, 0.6], 4.4, 0.25, 2.3], [[-0.9, -2.7, 2.2], [1, 0.2, 0.2], 2.9, 0.25, 2.3], [[1.9, 2.4, 2.5], [-0.5, 0.4, 1], 0.8, 0.25, 2.3],
].map(([k, d, ph, amp, sp]) => {
  const a = new THREE.Vector3(...d).cross(new THREE.Vector3(...k)).normalize();
  return { k, a: a.toArray(), ph, amp, sp };
});
const WAVE_SUM = 1.75;
export const swirl = (p, t) => {
  let v = vec3(0);
  for (const w of WAVES) v = v.add(vec3(...w.a).mul(cos(dot(p, vec3(...w.k)).add(t.mul(w.sp)).add(w.ph)).mul(w.amp)));
  return v.div(WAVE_SUM);
};

const rotY = (v, a) => { const c = cos(a), s = sin(a); return vec3(v.x.mul(c).add(v.z.mul(s)), v.y, v.z.mul(c).sub(v.x.mul(s))); };

export function createCurtain({ rainCount = 40000, formCount = 120000, strands = 900, fluid, params = {}, colors = {} }) {
  const count = rainCount + formCount;
  const P0 = { ...CURTAIN_DEFAULTS, ...params }, C0 = { ...CURTAIN_COLORS, ...colors };
  const U = {};
  for (const k in P0) U[k] = uniform(P0[k]);
  const C = {}; for (const k in C0) C[k] = uniform(new THREE.Color(C0[k]));
  Object.assign(U, {
    dt: uniform(1 / 60), amount: uniform(0), settled: uniform(0), scale: uniform(1), fromScale: uniform(1),
    progress: uniform(1), direction: uniform(1), turn: uniform(0), pixelScale: uniform(0.001), rainLevel: uniform(1),
    warmDir: uniform(new THREE.Vector3(0.7, -0.25, 0.6).normalize()),
  });

  const pos = instancedArray(count, 'vec4'), vel = instancedArray(count, 'vec4'), aux = instancedArray(count, 'vec4');
  // shape data lives in float textures, one texel per form particle: both WebGPU and WebGL 2 read those the same way
  const TW = 512, TH = Math.ceil(formCount / TW);
  const dataTex = () => { const t = new THREE.DataTexture(new Float32Array(TW * TH * 4), TW, TH, THREE.RGBAFormat, THREE.FloatType); t.minFilter = t.magFilter = THREE.NearestFilter; t.generateMipmaps = false; t.needsUpdate = true; return t; };
  const tgtTex = dataTex(), tgtPrevTex = dataTex(), nrmTex = dataTex(), nrmPrevTex = dataTex();
  const formTexel = (tex) => { const j = select(instanceIndex.greaterThanEqual(uint(rainCount)), instanceIndex.sub(uint(rainCount)), uint(0)); return textureLoad(tex, ivec2(int(j.mod(uint(TW))), int(j.div(uint(TW))))); };
  const rnd = (k) => hash(instanceIndex.add(uint(k * 7919)));

  // where this particle's strand hangs from: a sunflower disc of nozzles
  const strand = () => {
    const S = float(strands), s = floor(rnd(1).mul(S)), r = U.span.mul(0.5).mul(sqrt(s.add(0.5).div(S))), a = s.mul(2.39996323);
    const sw = time.mul(U.swaySpeed).add(rnd(6).mul(TAU));
    return vec2(cos(a), sin(a)).mul(r).add(vec2(rnd(2), rnd(3)).sub(0.5).mul(U.jitter)).add(vec2(sin(sw), sin(sw.mul(0.83).add(1.7))).mul(U.swayAmount));
  };
  const launch = () => U.fallSpeed.mul(mix(U.speedVariation.oneMinus(), 1, rnd(4)));

  const angle = () => U.facing.add(U.turn).mul(TAU).add(sin(time.mul(U.swingSpeed)).mul(U.swing));
  const centre = () => vec3(0, U.bottom.add(U.formHeight), 0);
  const formPos = (t, scale) => {
    const s = time.mul(U.breatheSpeed), q = t.xyz.mul(U.breatheScale), ph = t.w.mul(6.283);
    const b = vec3(sin(s.add(q.y).add(ph)), sin(s.mul(1.3).add(q.z).add(ph.mul(1.7))), sin(s.mul(0.7).add(q.x).add(ph.mul(0.6)))).mul(U.breathe);
    return rotY(t.xyz.mul(U.formSize.mul(scale)), angle()).add(b).add(centre());
  };
  // top of the form first, with a random share, so a shape fills in like a pour
  const order = (t) => mix(t.w, clamp(float(0.5).sub(t.y), 0, 1), U.sweep);
  // each grain starts its morph at a different moment, led by its position along the travel direction
  const morphT = (t) => {
    const r = rotY(t.xyz, angle()), lead = clamp(float(0.5).sub(dot(vec2(r.x, r.z), fluid.U.right).mul(U.direction)), 0, 1);
    const o = mix(order(t), lead, U.morphLead), w = max(U.morphStagger.oneMinus(), 0.02);
    return clamp(U.progress.sub(o.mul(w.oneMinus())).div(w), 0, 1);
  };
  const ease = (p) => select(p.lessThan(0.5), pow(p.mul(2), U.morphEase).mul(0.5), float(1).sub(pow(float(2).sub(p.mul(2)), U.morphEase).mul(0.5)));

  const init = Fn(() => {
    const h = strand(), y = mix(U.bottom, U.top, rnd(5));
    pos.element(instanceIndex).assign(vec4(h.x, y, h.y, 0));
    vel.element(instanceIndex).assign(vec4(0, launch().negate().sub(1), 0, 0));
    aux.element(instanceIndex).assign(vec4(0, 1, 0, 0));
  })().compute(count);

  const update = Fn(() => {
    const i = instanceIndex, dt = U.dt;
    const P = pos.element(i).toVar(), V = vel.element(i).toVar();
    const T = formTexel(tgtTex).toVar(), Tp = formTexel(tgtPrevTex).toVar(), Nn = formTexel(nrmTex).toVar(), Np = formTexel(nrmPrevTex).toVar();
    const isForm = i.greaterThanEqual(uint(rainCount));
    const home = strand();

    const win = max(U.stagger.oneMinus(), 0.02);
    const bind = isForm.select(smoothstep(0, 1, clamp(U.amount.sub(order(T).mul(win.oneMinus())).div(win), 0, 1)), 0).toVar();

    const mp = morphT(Tp), e = ease(mp);
    const base = mix(formPos(Tp, U.fromScale), formPos(T, U.scale), e);
    const arc = sin(e.mul(Math.PI)).mul(mix(U.arcScatter.oneMinus(), 1, rnd(12)));
    const side = vec3(fluid.U.right.x, 0, fluid.U.right.y).mul(U.direction.mul(U.arcSide));
    const burst = normalize(base.sub(centre()).add(vec3(0, 1e-4, 0))).mul(U.arcBurst);
    const mid = sqrt(max(sin(mp.mul(Math.PI)), 0));
    const target = base.add(side.add(burst).add(vec3(0, U.arcLift, 0)).mul(arc)).add(swirl(base.mul(U.morphNoiseScale), time.mul(1.5)).mul(U.morphNoise.mul(mid)));

    const flow = fluid.flowAt(P.xyz);
    const drift = swirl(P.xyz.mul(U.noiseScale), time.mul(U.noiseSpeed)).mul(mix(U.rainNoise, U.formNoise, bind)).mul(mix(0.7, 1, rnd(13)));
    const E = flow.mul(U.rainInfluence).add(drift);
    // a strong gust lets go of the springs for a moment, so matter tears away and falls back
    const hold = clamp(float(1).sub(max(length(flow).sub(U.releaseThreshold), 0).mul(U.release)), 0.1, 1);

    // rain: free fall, sprung sideways to its strand (critically damped against the moving air)
    const k = U.stiffness, vxz = vec2(V.x, V.z);
    const axz = home.sub(vec2(P.x, P.z)).mul(k.mul(hold)).sub(vxz.sub(vec2(E.x, E.z)).mul(sqrt(k).mul(2)));
    const rxz = vxz.add(axz.mul(dt));
    const rainV = vec3(rxz.x, max(V.y.sub(U.gravity.mul(dt)), U.terminal.negate()), rxz.y);

    // form: sprung to its target; loose while assembling, livelier once settled
    const kf = U.formStiffness, d = target.sub(P.xyz), dl = length(d);
    const snap = d.div(max(dl, 1e-4)).mul(min(dl.mul(8), 1)).mul(U.returnSnap);
    const damp = mix(U.assemblyDamping, U.formDamping, U.settled);
    const acc = d.mul(kf).add(snap).mul(mix(U.returnVariation.oneMinus(), 1, rnd(11)).mul(hold))
      .sub(V.xyz.sub(drift).mul(sqrt(kf).mul(2).mul(damp))).add(flow.mul(U.gustPush));
    const formV = V.xyz.add(acc.mul(dt));

    const splashing = V.w.greaterThan(0);
    const splashV = vec3(V.x, V.y.sub(U.gravity.mul(3).mul(dt)), V.z);
    const nv = select(splashing, splashV, mix(rainV, formV, bind)).toVar();
    const lift = select(splashing, vec3(0), vec3(0, E.y, 0).mul(bind.oneMinus()));
    const life = max(V.w.sub(dt.div(U.splashLife)), 0).toVar();
    P.assign(vec4(P.xyz.add(nv.add(lift).mul(dt)), bind));

    const respawn = () => { P.assign(vec4(home.x, U.top, home.y, bind)); nv.assign(vec3(0, launch().negate(), 0)); life.assign(0); };
    If(bind.lessThan(0.5), () => {
      If(splashing.and(life.lessThanEqual(0).or(P.y.lessThan(U.bottom.sub(0.05)))), () => { respawn(); })
        .ElseIf(splashing.not().and(P.y.lessThan(U.bottom)), () => {
          If(rnd(9).lessThan(U.splashChance), () => {
            const a = hash(i.add(uint(time.mul(977)))).mul(TAU), s = U.splashSpeed.mul(mix(0.3, 1, hash(i.add(uint(time.mul(613))))));
            P.y.assign(U.bottom.add(0.01));
            nv.assign(vec3(cos(a).mul(s), U.splashUp.mul(mix(0.4, 1, rnd(10))), sin(a).mul(s)));
            life.assign(1);
          }).Else(() => { respawn(); });
        })
        .ElseIf(P.y.greaterThan(U.top.add(0.5)), () => { respawn(); });
    });

    pos.element(i).assign(P);
    vel.element(i).assign(vec4(nv, life));
    const N = normalize(mix(rotY(Np.xyz, angle()), rotY(Nn.xyz, angle()), e).add(vec3(0, 1e-4, 0)));
    aux.element(i).assign(vec4(N, mix(Np.w, Nn.w, e)));
  })().compute(count);

  // ---------- drawing ----------
  const quadGeo = () => {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
    g.setIndex([0, 1, 2, 0, 2, 3]); g.instanceCount = count; return g;
  };
  const aP = pos.toAttribute(), aV = vel.toAttribute(), aA = aux.toAttribute();
  const viewC = cameraViewMatrix.mul(vec4(aP.xyz, 1)).xyz;

  // grains: small lit spheres, opaque so 160k of them need no sorting
  const grains = (() => {
    const m = new THREE.MeshBasicNodeMaterial();
    const size = U.particleSize.mul(mix(U.sizeVariation.oneMinus(), 1, hash(instanceIndex.add(uint(31))))).mul(smoothstep(0.02, 0.35, aP.w));
    m.vertexNode = cameraProjectionMatrix.mul(vec4(viewC.xy.add(positionGeometry.xy.mul(size)), viewC.z, 1));
    const vBind = varying(aP.w), vSpeed = varying(length(aV.xyz)), vDepth = varying(aA.w);
    const vN = varying(cameraViewMatrix.mul(vec4(aA.xyz, 0)).xyz), vUp = varying(cameraViewMatrix.mul(vec4(0, 1, 0, 0)).xyz), vWarm = varying(cameraViewMatrix.mul(vec4(U.warmDir, 0)).xyz);
    const c = uv().sub(0.5).mul(2), r2 = dot(c, c);
    m.maskNode = r2.lessThan(1);
    const nS = vec3(c, sqrt(max(float(1).sub(r2), 0)));
    const N = normalize(mix(normalize(vN), nS, U.sphereShading));
    const shade = exp(vDepth.mul(U.heightShade).negate());
    const topL = pow(max(dot(N, vUp).mul(0.5).add(0.5), 0), 1.6).mul(U.topIntensity).mul(mix(0.15, 1, shade));
    const warmL = max(dot(N, vWarm), 0).mul(U.warmIntensity).mul(mix(0.4, 1, shade));
    // a cool rim where the surface turns away from the viewer keeps the silhouette bright against the dark hall
    const rimL = pow(float(1).sub(max(normalize(vN).z, 0)), 2.5).mul(U.rim).mul(mix(0.35, 1, shade));
    // grains on the far side of the form sit back in the dark, so a strand in front reads against the one behind
    const vBack = varying(smoothstep(U.formSize.mul(0.42), U.formSize.mul(-0.42), viewC.z.sub(cameraViewMatrix.mul(vec4(0, U.bottom.add(U.formHeight), 0, 1)).z)).mul(aP.w));
    const lit = C.dark.add(C.albedo.mul(C.top.mul(topL).add(C.warm.mul(warmL)).add(C.top.mul(rimL)).add(U.bounce))).mul(mix(1, U.depthShade.oneMinus(), vBack));
    const fast = smoothstep(U.fastMin, U.fastMax, vSpeed);
    const flash = vBind.mul(vBind.oneMinus()).mul(4).mul(U.flash);
    const col = mix(lit, C.fast.mul(1.4), fast.mul(fast)).add(C.flash.mul(flash).mul(0.6));
    // a few grains catch the light for a moment, so the settled shape glitters instead of sitting still
    const vGlint = varying(pow(sin(time.mul(hash(instanceIndex.add(uint(71))).mul(1.8).add(0.6)).add(hash(instanceIndex.add(uint(73))).mul(TAU))).mul(0.5).add(0.5), 28).mul(smoothstep(0.6, 1, aP.w)));
    const glint = C.top.mul(vGlint).mul(U.glint).mul(mix(0.3, 1, shade)).mul(mix(1, 0.25, vBack));
    m.colorNode = vec4(col.add(glint), 1);
    setGlow(m, vec4(col.mul(U.matterGlow).add(glint.mul(0.9)).add(C.flash.mul(flash)).add(C.fast.mul(fast.mul(fast).mul(1.5))), 1));
    const mesh = new THREE.Mesh(quadGeo(), m); mesh.frustumCulled = false; mesh.name = 'curtain-grains';
    return mesh;
  })();

  // rain: streaks stretched along their screen-space velocity
  const rain = (() => {
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    m.fog = false;
    const vv = cameraViewMatrix.mul(vec4(aV.xyz, 0)).xyz, sp = length(vv.xy);
    const dir = vv.xy.add(vec2(0, -1e-4)).div(max(sp, 1e-4)), perp = vec2(dir.y.negate(), dir.x);
    const splash = aV.w.greaterThan(0);
    const seedA = hash(instanceIndex.add(uint(53))), show = aP.w.oneMinus().mul(step01(seedA, U.rainLevel));
    const w = max(U.rainWidth, U.rainMinPixels.mul(viewC.z.negate()).mul(U.pixelScale)).mul(select(splash, 1.6, 1));
    const len = select(splash, w.mul(1.5), max(U.rainMinLength, sp.mul(U.rainStretch).mul(mix(0.5, 1.4, seedA)))).mul(show);
    const off = perp.mul(positionGeometry.x.mul(w).mul(show)).add(dir.mul(positionGeometry.y.sub(0.5).mul(len)));
    m.vertexNode = cameraProjectionMatrix.mul(vec4(viewC.xy.add(off), viewC.z, 1));
    const vY = varying(aP.y), vLife = varying(aV.w), vSeed = varying(seedA);
    // clamped: an interpolated uv a hair below 0 would make pow() return NaN, and one NaN pixel blacks out the whole bloom
    const across = max(float(1).sub(abs(uv().x.sub(0.5)).mul(2)), 0), along = clamp(uv().y, 0, 1); // y = 1 at the head
    const fade = smoothstep(U.top, U.top.sub(U.fadeTop), vY).mul(smoothstep(U.bottom, U.bottom.add(U.fadeBottom), vY).mul(0.6).add(0.4));
    const a = across.mul(pow(along, 1.5).mul(0.8).add(smoothstep(0.85, 1, along).mul(1.2))).mul(U.rainOpacity).mul(fade).mul(mix(0.35, 1, vSeed))
      .mul(select(vLife.greaterThan(0), vLife.mul(3), 1));
    m.colorNode = vec4(C.rain.mul(a), 1);
    setGlow(m, vec4(C.rain.mul(a).mul(U.rainGlow), 1));
    const mesh = new THREE.Mesh(quadGeo(), m); mesh.frustumCulled = false; mesh.renderOrder = 3; mesh.name = 'curtain-rain';
    return mesh;
  })();

  // mist: the fluid's scalar drawn on its own plane
  const mist = (() => {
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    m.fog = false;
    const st = uv(), d = fluid.mist.sample(st).x;
    const br = sin(st.x.mul(37).add(time.mul(0.3))).mul(sin(st.y.mul(29).sub(time.mul(0.21)))).mul(0.5).add(0.5);
    const edge = smoothstep(0, 0.3, st.x).mul(smoothstep(1, 0.7, st.x)).mul(smoothstep(1, 0.6, st.y)).mul(smoothstep(0, 0.03, st.y));
    const a = float(1).sub(exp(d.negate())).mul(U.mistIntensity).mul(mix(1, br, U.mistBreakup.mul(0.5))).mul(edge);
    m.colorNode = vec4(C.mist.mul(a), 1);
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(fluid.width, fluid.height), m); mesh.renderOrder = 4; mesh.frustumCulled = false; mesh.name = 'curtain-mist';
    return mesh;
  })();

  // ---------- CPU side: shapes in, morphs out ----------
  const cur = { points: new Float32Array(formCount * 4), normals: new Float32Array(formCount * 4) };
  const write = (tex, data) => { tex.image.data.set(data); tex.needsUpdate = true; };
  let hasForm = false;
  function setForm(shape, { scale = 1, morph = true } = {}) {
    if (hasForm && morph) { write(tgtPrevTex, cur.points); write(nrmPrevTex, cur.normals); U.fromScale.value = U.scale.value; U.progress.value = 0; }
    else { write(tgtPrevTex, shape.points); write(nrmPrevTex, shape.normals); U.fromScale.value = scale; U.progress.value = 1; }
    cur.points.set(shape.points); cur.normals.set(shape.normals);
    write(tgtTex, shape.points); write(nrmTex, shape.normals); U.scale.value = scale; hasForm = true;
  }

  // the form turns slowly; flat shapes (words, logos, pictures) come round to face the viewer and stay there
  let started = false, flat = false;
  const setFlat = (v) => { flat = !!v; };
  function step(renderer, dt) {
    U.dt.value = dt;
    if (flat) { const goal = Math.round(U.turn.value + U.facing.value) - U.facing.value + 0.02; U.turn.value += (goal - U.turn.value) * (1 - Math.exp(-dt * 2.2)); }
    else U.turn.value += U.spin.value * dt;
    if (!started) { renderer.compute(init); started = true; }
    renderer.compute(update);
  }
  function place() { // keep the mist on the fluid plane
    const o = fluid.U.origin.value, r = fluid.U.right.value;
    mist.position.set(o.x, o.y + fluid.height / 2, o.z); mist.rotation.y = Math.atan2(-r.y, r.x);
  }

  return { count, rainCount, formCount, U, C, pos, vel, aux, grains, rain, mist, objects: [grains, rain, mist], setForm, setFlat, step, place, kernels: [init, update] };
}

function step01(seed, level) { return smoothstep(level, level.sub(0.02), seed); }
