// Condensate: one call builds the whole scene on a canvas and returns a small set of controls.
//   const lab = await createLab(canvas, { forms: [{ name: 'Knot', source: { kind: 'knot' } }] });
//   lab.hold(0.4); lab.enter(); lab.next(); lab.setScan(true); lab.addForm({ name: 'Mine', source: { kind: 'text', text: 'HI' } });
import * as THREE from 'three/webgpu';
import { createFluid } from './engine/fluid.js';
import { createCurtain } from './engine/curtain.js';
import { createPost } from './engine/post.js';
import { createTrail } from './engine/trail.js';
import { createRoom, ROOM } from './engine/room.js';
import { F } from './engine/field.js';
import { glowContext } from './engine/glow.js';
import { sample } from './engine/shapes.js';

export const TIERS = {
  low: { rain: 12000, form: 40000, points: 60000, motes: 900, aa: true, reflection: false, reflectionScale: 0.25, bloomScale: 0.35, dpr: 1, fluid: 4, shadows: false },
  medium: { rain: 24000, form: 80000, points: 110000, motes: 1800, aa: true, reflection: true, reflectionScale: 0.3, bloomScale: 0.5, dpr: 1.25, fluid: 6, shadows: false },
  high: { rain: 40000, form: 120000, points: 170000, motes: 2600, aa: true, reflection: true, reflectionScale: 0.45, bloomScale: 0.5, dpr: 1.5, fluid: 8, shadows: false },
};
export const DEFAULT_FORMS = [
  { name: 'Knot', source: { kind: 'knot' } },
  { name: 'Orbits', source: { kind: 'orbits' } },
  { name: 'Stack', source: { kind: 'stack' } },
  { name: 'Relief', source: { kind: 'relief' } },
];
const ease = { out: (t) => 1 - (1 - t) ** 3, inOut: (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2), lin: (t) => t };

function pickTier(q) {
  if (TIERS[q]) return q;
  const mobile = matchMedia('(pointer: coarse)').matches || Math.min(screen.width, screen.height) < 700;
  const cores = navigator.hardwareConcurrency || 4, mem = navigator.deviceMemory || 4;
  if (mobile) return cores >= 8 ? 'medium' : 'low';
  return cores >= 8 && mem >= 8 ? 'high' : cores >= 4 ? 'medium' : 'low';
}

export async function createLab(canvas, { forms = DEFAULT_FORMS, quality = 'auto', forceWebGL = false, reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches, onProgress = () => {}, curtain: curtainParams = {}, colors = {}, post: postParams = {} } = {}) {
  const tierName = pickTier(quality), tier = TIERS[tierName];
  const listeners = {};
  const emit = (name, detail) => { for (const fn of listeners[name] || []) fn(detail); };
  onProgress(0.05, 'Starting the renderer');

  const renderer = new THREE.WebGPURenderer({ canvas, antialias: false, forceWebGL, powerPreference: 'high-performance' });
  await renderer.init();
  const backend = renderer.backend.isWebGPUBackend ? 'webgpu' : 'webgl2';
  renderer.toneMapping = THREE.AgXToneMapping; glowContext.renderer = renderer;
  let dpr = Math.min(devicePixelRatio || 1, tier.dpr); const dprMax = dpr;
  const scene = new THREE.Scene(); scene.background = new THREE.Color('#040608'); scene.fog = new THREE.FogExp2('#05070a', 0.015);
  const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 120);

  onProgress(0.15, 'Building the room');
  const fluid = createFluid(), trail = createTrail();
  const room = createRoom({ trail, pointCount: tier.points, reflection: tier.reflection, reflectionScale: tier.reflectionScale, motes: tier.motes });
  scene.add(room.group);
  const curtain = createCurtain({ fluid, rainCount: tier.rain, formCount: tier.form, params: { top: ROOM.emitterY, bottom: ROOM.plinthTop, ...curtainParams }, colors });
  scene.add(...curtain.objects);
  if (tierName !== 'high') curtain.U.particleSize.value *= tierName === 'low' ? 1.4 : 1.15;   // fewer grains, slightly larger, same coverage
  const mistFull = curtain.U.mistIntensity.value, formSize = curtain.U.formSize.value;
  const post = createPost(renderer, scene, camera, { bloomScale: tier.bloomScale, antialias: tier.aa, params: { grain: reducedMotion ? 0 : 0.008, fringe: 0.004, ...postParams } });

  // ----- shapes -----
  const list = forms.map((f) => ({ ...f })), cache = new Map();
  const shapeOf = async (f) => { if (!cache.has(f)) cache.set(f, await sample(f.source, curtain.formCount)); return cache.get(f); };
  const isFlat = (f) => f.flat ?? ['text', 'svg', 'image'].includes(f.source.kind);
  onProgress(0.35, 'Sampling the first shape');
  let index = 0;
  curtain.setForm(await shapeOf(list[0]), { scale: list[0].scale || 1, morph: false }); curtain.setFlat(isFlat(list[0]));

  // ----- state the loop animates -----
  const S = { phase: 'loading', hold: 0, holdGoal: 0, amountGoal: 0, light: 0, scan: false, settled: 0, morphing: false, az: 0, azGoal: 0, lift: 0, liftGoal: 0, mx: 0, my: 0 };
  const tweens = new Set();
  const tween = (get, set, to, dur, { delay = 0, fn = ease.inOut } = {}) => new Promise((done) => {
    if (reducedMotion) { dur = Math.min(dur, 0.25); delay = Math.min(delay, 0.1); }
    const t = { get, set, to, dur: Math.max(dur, 1e-3), delay, fn, from: null, time: 0, done }; tweens.add(t);
  });
  const tu = (u, to, dur, o) => { for (const t of tweens) if (t.key === u) tweens.delete(t); const p = tween(() => u.value, (v) => { u.value = v; }, to, dur, o); [...tweens].at(-1).key = u; return p; };
  F.lines.value = 0; F.surface.value = 0; F.scan.value = 0; F.wire.value = 1; F.pointer.value = 0; F.pulseFade.value = 0;
  curtain.U.rainLevel.value = 0; curtain.U.amount.value = 0; curtain.U.mistIntensity.value = 0; room.setLight(0); room.U.shafts.value = 0;

  // ----- size -----
  let W = 1, H = 1;
  function resize() {
    const r = canvas.getBoundingClientRect(); W = Math.max(1, Math.round(r.width)); H = Math.max(1, Math.round(r.height));
    renderer.setPixelRatio(dpr); renderer.setSize(W, H, false);
    camera.aspect = W / H; camera.fov = W < H ? 66 : 50; camera.updateProjectionMatrix();
    trail.U.aspect.value = W / H; curtain.U.formSize.value = formSize * (W < H ? Math.min(1, 0.62 + 0.45 * W / H) : 1);
    curtain.U.pixelScale.value = 2 * Math.tan(camera.fov * Math.PI / 360) / H;
  }
  const ro = new ResizeObserver(resize); ro.observe(canvas); resize();

  // ----- pointer -----
  const ptr = { x: 0, y: 0, has: false, moved: 0, fx: 0, fy: 0, fPrev: false, tx: -9, ty: -9 };
  const onMove = (e) => { const r = canvas.getBoundingClientRect(); ptr.x = e.clientX - r.left; ptr.y = e.clientY - r.top; ptr.has = true; ptr.moved = performance.now(); };
  const onLeave = () => { ptr.has = false; ptr.fPrev = false; };
  canvas.addEventListener('pointermove', onMove); canvas.addEventListener('pointerdown', onMove); canvas.addEventListener('pointerleave', onLeave); canvas.addEventListener('pointercancel', onLeave);

  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), plane = new THREE.Plane(), hit = new THREE.Vector3(), fwd = new THREE.Vector3(), tmp = new THREE.Vector3(), look = new THREE.Vector3();
  function placeCamera(dt) {
    const k = 1 - Math.exp(-dt * 2.2);
    const tx = ptr.has && !reducedMotion ? ptr.x / W * 2 - 1 : 0, ty = ptr.has && !reducedMotion ? ptr.y / H * 2 - 1 : 0;
    S.mx += (tx - S.mx) * k; S.my += (ty - S.my) * k; S.az += (S.azGoal - S.az) * k * 0.6; S.lift += (S.liftGoal - S.lift) * k * 0.5;
    const portrait = W < H, t = performance.now() / 1000, breathe = reducedMotion ? 0 : Math.sin(t * 0.23) * 0.012;
    const a = Math.PI / 2 + S.az - S.mx * 0.09 + breathe, r = (portrait ? 13.4 : 12.0) + S.lift * 1.0, y = 2.5 + S.lift * 3.6 - S.my * 0.35;
    camera.position.set(Math.cos(a) * r, y, Math.sin(a) * r);
    look.set(-S.mx * 0.5, (portrait ? 5.3 : 5.0) - S.lift * 0.9 - S.my * 0.25, 0); camera.lookAt(look);
  }

  function drivePointer(dt) {
    camera.getWorldDirection(fwd); fwd.y = 0; fwd.normalize();
    const rx = -fwd.z, rz = fwd.x;
    fluid.U.right.value.set(rx, rz); fluid.U.origin.value.set(0, curtain.U.bottom.value, 0); fluid.U.dt.value = dt;
    let speed = 0;
    if (ptr.has && S.phase === 'live') {
      plane.setFromNormalAndCoplanarPoint(tmp.copy(fwd).negate(), hit.set(0, 0, 0));
      ndc.set(ptr.x / W * 2 - 1, 1 - ptr.y / H * 2); ray.setFromCamera(ndc, camera);
      if (ray.ray.intersectPlane(plane, hit)) {
        const x = hit.x * rx + hit.z * rz + fluid.width / 2, y = hit.y - curtain.U.bottom.value;
        if (ptr.fPrev) { fluid.U.pointerPrev.value.set(ptr.fx, ptr.fy); fluid.U.pointerVel.value.set((x - ptr.fx) / dt, (y - ptr.fy) / dt).clampLength(0, 12); }
        else { fluid.U.pointerPrev.value.set(x, y); fluid.U.pointerVel.value.set(0, 0); }
        fluid.U.pointer.value.set(x, y); ptr.fx = x; ptr.fy = y; ptr.fPrev = true;
      }
      const u = ptr.x / W, v = ptr.y / H;
      if (ptr.tx > -1) speed = Math.hypot((u - ptr.tx) * W / H, v - ptr.ty) / dt;
      trail.U.prev.value.set(ptr.tx > -1 ? ptr.tx : u, ptr.tx > -1 ? ptr.ty : v); trail.U.pointer.value.set(u, v); ptr.tx = u; ptr.ty = v;
    } else { fluid.U.pointerVel.value.set(0, 0); ptr.tx = -9; }
    trail.U.speed.value = Math.min(speed * 1.5, 1);
    const t = performance.now() / 1000;
    fluid.U.ambient.value.set(fluid.width * (0.5 + 0.34 * Math.sin(t * 0.61)), fluid.height * (0.42 + 0.26 * Math.sin(t * 0.47 + 1)));
    fluid.U.ambientVel.value.set(Math.cos(t * 0.61) * 2.6, Math.cos(t * 0.47 + 1) * 1.8);
  }

  // ----- frame -----
  let last = performance.now(), running = true, frames = 0, acc = 0, slow = 0, fast = 0, regained = 0, fps = 60, hidden = false;
  function frame() {
    if (!running) return;
    const now = performance.now(), raw = (now - last) / 1000, dt = Math.min(Math.max(raw, 1 / 240), 1 / 30); last = now;
    for (const t of tweens) {
      if (t.delay > 0) { t.delay -= dt; continue; }
      if (t.from === null) t.from = t.get();
      t.time += dt; const k = Math.min(t.time / t.dur, 1); t.set(t.from + (t.to - t.from) * t.fn(k));
      if (k >= 1) { tweens.delete(t); t.done(); }
    }
    if (S.phase === 'ready' || S.phase === 'loading') { S.hold += (S.holdGoal - S.hold) * (1 - Math.exp(-dt * 6)); F.lines.value = S.phase === 'ready' ? 0.8 + Math.pow(S.hold, 0.6) * 0.17 : 0; }
    const A = curtain.U.amount; A.value += Math.sign(S.amountGoal - A.value) * Math.min(Math.abs(S.amountGoal - A.value), dt / (reducedMotion ? 0.4 : 1.8));
    S.settled = A.value >= 1 && !S.morphing ? Math.min(1, S.settled + dt / 1.5) : 0; curtain.U.settled.value = S.settled * S.settled;
    placeCamera(dt); camera.updateMatrixWorld(); drivePointer(dt);
    fluid.step(renderer, tier.fluid, true); trail.step(renderer, dt);
    curtain.step(renderer, dt); curtain.place();
    post.render();
    // frame-rate ladder: if the page is visibly slow for a while, render fewer pixels, then thin the rain
    if (S.phase === 'live' && !hidden && raw < 0.25) {
      frames++; acc += raw;
      if (acc >= 2) {
        fps = frames / acc; frames = 0; acc = 0; slow = fps < 42 ? slow + 1 : 0; fast = fps > 57 ? fast + 1 : 0;
        // five smooth windows in a row: give back one step (rain first, then pixels), at most twice so it cannot oscillate
        if (fast >= 5 && regained < 2) { fast = 0; if (curtain.U.rainLevel.value < 1) { curtain.U.rainLevel.value = 1; regained++; emit('quality', { dpr, fps, rain: 1 }); } else if (dpr < dprMax) { dpr = Math.min(dprMax, dpr + 0.25); regained++; resize(); emit('quality', { dpr, fps }); } }
        if (slow >= 2) { slow = 0; if (dpr > 0.76) { dpr = Math.max(0.75, dpr - 0.25); resize(); emit('quality', { dpr, fps }); } else if (curtain.U.rainLevel.value > 0.5) { curtain.U.rainLevel.value = 0.5; emit('quality', { dpr, fps, rain: 0.5 }); } }
      }
    }
  }
  const onVis = () => { hidden = document.hidden; last = performance.now(); frames = 0; acc = 0; };
  document.addEventListener('visibilitychange', onVis);

  // ----- warm-up: build every pipeline before the first visible frame -----
  onProgress(0.5, 'Compiling shaders');
  await new Promise((r) => requestAnimationFrame(r));
  placeCamera(1); frame();                       // the first frame builds every render and compute pipeline
  onProgress(0.85, 'Warming up');
  await new Promise((r) => requestAnimationFrame(r)); frame();
  renderer.setAnimationLoop(frame);
  onProgress(1, 'Ready'); S.phase = 'ready';

  // ----- controls -----
  async function enter() {
    if (S.phase !== 'ready') return; S.phase = 'entering'; emit('enter');
    tu(F.lines, 1, 1.6, { fn: ease.out });
    tu(F.surface, 1, 5.2, { delay: 0.5, fn: ease.inOut });
    tween(() => S.light, (v) => { S.light = v; room.setLight(v); }, 1, 3.4, { delay: 1.2 });
    tu(room.U.shafts, 1, 3, { delay: 2.2 }); tu(curtain.U.rainLevel, 1, 2.6, { delay: 1.4, fn: ease.lin }); tu(curtain.U.mistIntensity, mistFull, 3, { delay: 2.5 });
    await new Promise((r) => setTimeout(r, reducedMotion ? 300 : 3300));
    S.amountGoal = 1; S.phase = 'live'; tu(F.pointer, 1, 1.5); tu(F.wire, 0, 2);
    emit('live', { index, form: list[index] });
  }
  async function go(i, dir = 1) {
    if (S.phase !== 'live' || S.morphing) return false;
    i = ((i % list.length) + list.length) % list.length; if (i === index) return false;
    S.morphing = true; const f = list[i]; let shape;
    try { shape = await shapeOf(f); } catch (error) { S.morphing = false; emit('error', { form: f, error }); throw error; }
    index = i; curtain.U.direction.value = dir; curtain.setForm(shape, { scale: f.scale || 1 }); curtain.setFlat(isFlat(f));
    emit('change', { index, form: f, dir });
    // change pulse: a band of wire sweeps the room from the side the shape leaves towards
    F.pulseShift.value.set(fluid.U.right.value.x * -dir * 3, fluid.U.right.value.y * -dir * 3);
    F.pulseFront.value = 0; F.pulseTail.value = 0; F.pulseFade.value = 1;
    tu(F.pulseFront, 1, 2.3, { fn: ease.out }); tu(F.pulseTail, 1, 2.6, { delay: 0.45, fn: ease.out }).then(() => { F.pulseFade.value = 0; });
    tween(() => S.light, (v) => { S.light = v; room.setLight(v); }, 0.5, 0.45, { fn: ease.out }).then(() => tween(() => S.light, (v) => { S.light = v; room.setLight(v); }, S.scan ? 0.3 : 1, 1.6));
    await tu(curtain.U.progress, 1, 1.5, { fn: ease.lin });
    S.morphing = false; emit('settle', { index, form: f }); return true;
  }
  function setScan(on) {
    if (S.phase !== 'live' || on === S.scan) return; S.scan = on; emit('scan', { on });
    tu(F.scan, on ? 1 : 0, on ? 3.6 : 2.6, { fn: ease.inOut });
    tween(() => S.light, (v) => { S.light = v; room.setLight(v); }, on ? 0.3 : 1, 2.4);
    tu(room.U.shafts, on ? 0.25 : 1, 2); S.liftGoal = on ? 1 : 0;
  }
  async function addForm(f, { show = true } = {}) {
    await shapeOf(f); list.push(f); emit('forms', { forms: list });
    if (show) { while (S.morphing) await new Promise((r) => setTimeout(r, 60)); await go(list.length - 1, 1); }
    return list.length - 1;
  }
  function destroy() {
    running = false; renderer.setAnimationLoop(null); ro.disconnect(); document.removeEventListener('visibilitychange', onVis);
    canvas.removeEventListener('pointermove', onMove); canvas.removeEventListener('pointerdown', onMove); canvas.removeEventListener('pointerleave', onLeave); canvas.removeEventListener('pointercancel', onLeave);
    scene.traverse((o) => { o.geometry?.dispose?.(); for (const m of [].concat(o.material || [])) m.dispose?.(); });
    renderer.dispose(); if (glowContext.renderer === renderer) glowContext.renderer = null;
  }
  return {
    backend, tier: tierName, renderer, scene, camera, room, curtain, fluid, trail, post, field: F,
    get phase() { return S.phase; }, get index() { return index; }, get forms() { return list; }, get scanning() { return S.scan; }, get fps() { return fps; },
    hold: (v) => { S.holdGoal = Math.min(Math.max(v, 0), 1); }, enter, go, next: () => go(index + 1, 1), prev: () => go(index - 1, -1), setScan, toggleScan: () => setScan(!S.scan), addForm,
    on: (name, fn) => { (listeners[name] ||= new Set()).add(fn); return () => listeners[name].delete(fn); }, destroy,
  };
}
