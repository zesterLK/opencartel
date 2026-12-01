// Clay Wheel — renderer, studio, wheel, clay materials and the two looks (realistic / graphic).
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { createClayGeometry, updateClayGeometry } from './clay-mesh.js';

export const CLAYS = {
  stoneware: { label: 'Stoneware', wet: '#8b8078', graphic: '#b9a58f', dark: '#3a322c' },
  terracotta: { label: 'Terracotta', wet: '#8a4a30', graphic: '#d27d55', dark: '#4a2318' },
  porcelain: { label: 'Porcelain', wet: '#c9c1b4', graphic: '#efe6d6', dark: '#7b7468' },
};

// ---------- procedural textures (replaced by the Blender maps when they are present) ----------
function tileNoise(size, octaves, seed) {
  // Tileable value noise built from periodic lattices.
  let s = seed;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const out = new Float32Array(size * size);
  let amp = 1, total = 0;
  for (let o = 0; o < octaves; o++) {
    const cells = 4 << o;
    const lattice = new Float32Array(cells * cells).map(rnd);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const fx = (x / size) * cells, fy = (y / size) * cells;
      const x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fx - x0, ty = fy - y0;
      const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
      const g = (i, j) => lattice[((j % cells) * cells) + (i % cells)];
      const a = g(x0, y0), b = g(x0 + 1, y0), c = g(x0, y0 + 1), d = g(x0 + 1, y0 + 1);
      out[y * size + x] += amp * (a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy);
    }
    total += amp; amp *= 0.55;
  }
  for (let i = 0; i < out.length; i++) out[i] /= total;
  return out;
}

function clayDetailTextures() {
  const size = 512;
  const grit = tileNoise(size, 6, 7);
  // Horizontal drag streaks: noise stretched along the circumference (u) direction.
  const streak = tileNoise(size, 4, 31);
  const height = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const sx = streak[(Math.floor(y / 1) % size) * size + Math.floor(x / 8) % size];
    height[y * size + x] = grit[y * size + x] * 0.55 + sx * 0.45;
  }
  const nData = new Uint8Array(size * size * 4), rData = new Uint8Array(size * size * 4);
  const H = (x, y) => height[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const dx = (H(x + 1, y) - H(x - 1, y)) * 3.2, dy = (H(x, y + 1) - H(x, y - 1)) * 3.2;
    const len = Math.hypot(dx, dy, 1);
    const i = (y * size + x) * 4;
    nData[i] = ((-dx / len) * 0.5 + 0.5) * 255; nData[i + 1] = ((-dy / len) * 0.5 + 0.5) * 255; nData[i + 2] = (1 / len * 0.5 + 0.5) * 255; nData[i + 3] = 255;
    const r = 0.55 + (grit[y * size + x] - 0.5) * 0.9;
    rData[i] = rData[i + 1] = rData[i + 2] = Math.max(0, Math.min(255, r * 255)); rData[i + 3] = 255;
  }
  const make = (data, srgb) => {
    const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; t.generateMipmaps = true;
    t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.needsUpdate = true; return t;
  };
  const aData = new Uint8Array(size * size * 4);
  const macro = tileNoise(size, 3, 77);
  for (let i = 0; i < size * size; i++) {
    const v = 0.9 + (macro[i] - 0.5) * 0.22 + (grit[i] - 0.5) * 0.08;
    aData[i * 4] = aData[i * 4 + 1] = aData[i * 4 + 2] = Math.max(0, Math.min(255, v * 235)); aData[i * 4 + 3] = 255;
  }
  return { normal: make(nData), roughness: make(rData), albedo: make(aData, true) };
}

function machinedRingsTexture() {
  // Concentric lathe marks for the wheel head (normal map in polar layout).
  const size = 512, data = new Uint8Array(size * size * 4);
  let s = 3; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const bands = new Float32Array(400).map(() => rnd());
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x / size - 0.5, v = y / size - 0.5, r = Math.hypot(u, v) * 2;
    const k = Math.floor(r * 399), slope = (bands[Math.min(399, k + 1)] - bands[k]) * 0.6 + Math.sin(r * 900) * 0.15;
    const nx = (u / (r + 1e-6)) * slope, ny = (v / (r + 1e-6)) * slope, len = Math.hypot(nx, ny, 1);
    const i = (y * size + x) * 4;
    data[i] = (nx / len * 0.5 + 0.5) * 255; data[i + 1] = (ny / len * 0.5 + 0.5) * 255; data[i + 2] = (1 / len * 0.5 + 0.5) * 255; data[i + 3] = 255;
  }
  const t = new THREE.DataTexture(data, size, size); t.needsUpdate = true; t.anisotropy = 8;
  t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
  return t;
}

function toonRamp(levels) {
  const data = new Uint8Array(levels.length * 4);
  levels.forEach((v, i) => { data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = v; data[i * 4 + 3] = 255; });
  const t = new THREE.DataTexture(data, levels.length, 1); t.minFilter = t.magFilter = THREE.NearestFilter; t.needsUpdate = true; return t;
}

function outlineMaterial(color, width) {
  const m = new THREE.MeshBasicMaterial({ color, side: THREE.BackSide });
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>\n transformed += normal * ${width.toFixed(4)};`);
  };
  return m;
}

// ---------- the scene ----------
export function createScene(canvas, { onContextLost } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); onContextLost?.(); });

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, 1, 0.02, 20);
  camera.position.set(0, 0.46, 0.78);
  const controls = new OrbitControls(camera, canvas);
  controls.target.set(0, 0.1, 0);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.enablePan = false;
  controls.minDistance = 0.35; controls.maxDistance = 1.6;
  controls.minPolarAngle = 0.25; controls.maxPolarAngle = 1.42;
  // Primary button / one finger belong to the hands; orbit with right-drag or two fingers.
  controls.mouseButtons = { LEFT: null, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE };
  controls.touches = { ONE: null, TWO: THREE.TOUCH.DOLLY_ROTATE };
  controls.update();
  let userZoomed = false;
  canvas.addEventListener('wheel', () => { userZoomed = true; }, { passive: true });

  // Realistic look: ground-truth ambient occlusion for contact shadows and cavities.
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const gtao = new GTAOPass(scene, camera, 512, 512);
  gtao.updateGtaoMaterial({ radius: 0.06, distanceExponent: 1.5, thickness: 0.04, scale: 1.2, samples: 12 });
  gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 12 });
  gtao.blendIntensity = 0.85;
  composer.addPass(gtao);
  composer.addPass(new OutputPass());
  let useComposer = true;

  const pmrem = new THREE.PMREMGenerator(renderer);
  const roomEnv = pmrem.fromScene(new RoomEnvironment(), 0.035).texture;
  scene.environment = roomEnv;
  scene.environmentIntensity = 0.32;

  // Lights: one large soft key like a studio window, a cool fill and a warm rim.
  const key = new THREE.DirectionalLight('#fff0dc', 1.9);
  key.position.set(-0.55, 1.15, 0.7);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.camera.left = -0.4; key.shadow.camera.right = 0.4; key.shadow.camera.top = 0.5; key.shadow.camera.bottom = -0.3;
  key.shadow.camera.near = 0.2; key.shadow.camera.far = 3;
  key.shadow.bias = -0.0004; key.shadow.normalBias = 0.002; key.shadow.radius = 5;
  const fill = new THREE.HemisphereLight('#c9d6e6', '#3b2e26', 0.35);
  const rim = new THREE.DirectionalLight('#ffd2a6', 1.1);
  rim.position.set(0.7, 0.5, -0.8);
  const ambient = new THREE.AmbientLight('#ffffff', 0);
  scene.add(key, fill, rim, ambient);

  // Wheel head and splash pan (procedural placeholders until the Blender GLB is present).
  const wheel = new THREE.Group();
  const spinner = new THREE.Group(); // spins: wheel head + clay
  wheel.add(spinner);
  scene.add(wheel);
  const headMat = new THREE.MeshPhysicalMaterial({ color: '#8a8e93', metalness: 1, roughness: 0.42, normalMap: machinedRingsTexture(), normalScale: new THREE.Vector2(0.35, 0.35), clearcoat: 0.4, clearcoatRoughness: 0.25 });
  const head = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.148, 0.026, 160), headMat);
  head.position.y = -0.013; head.receiveShadow = true; head.castShadow = true;
  // A film of wet slip on the wheel head around the clay.
  const slipMat = new THREE.MeshPhysicalMaterial({ color: '#8f8579', roughness: 0.25, transparent: true, opacity: 0.55, clearcoat: 1, clearcoatRoughness: 0.08, depthWrite: false });
  const slipDisc = new THREE.Mesh(new THREE.RingGeometry(0.02, 0.135, 96), slipMat);
  slipDisc.rotation.x = -Math.PI / 2; slipDisc.position.y = 0.0004; slipDisc.receiveShadow = true;
  spinner.add(head, slipDisc);
  const panProfile = [[0.155, -0.045], [0.24, -0.048], [0.268, -0.04], [0.275, 0.0], [0.282, 0.035], [0.29, 0.04], [0.292, 0.032], [0.286, -0.005], [0.282, -0.06]].map(([x, y]) => new THREE.Vector2(x, y));
  const panMat = new THREE.MeshPhysicalMaterial({ color: '#a8a39a', roughness: 0.72, clearcoat: 0.1, side: THREE.DoubleSide });
  const pan = new THREE.Mesh(new THREE.LatheGeometry(panProfile, 160), panMat);
  pan.receiveShadow = true; pan.castShadow = true;
  const hubMat = new THREE.MeshStandardMaterial({ color: '#2a2725', roughness: 0.6 });
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.03, 96), hubMat);
  hub.position.y = -0.06;
  const ground = new THREE.Mesh(new THREE.CircleGeometry(3, 64), new THREE.MeshStandardMaterial({ color: '#1d1714', roughness: 0.95 }));
  ground.rotation.x = -Math.PI / 2; ground.position.y = -0.5; ground.receiveShadow = true;
  ground.visible = false; // the backdrop and splash pan frame the scene
  wheel.add(pan, hub, ground);
  // Studio backdrop: a warm pool of light behind the wheel fading to dark.
  const backdropMat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: new THREE.Color('#3a302a') }, glow: { value: new THREE.Color('#5a4838') }, bottom: { value: new THREE.Color('#0d0a08') }, graphic: { value: 0 }, flatCol: { value: new THREE.Color('#efe3cf') } },
    vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
    fragmentShader: `uniform vec3 top, glow, bottom, flatCol; uniform float graphic; varying vec3 vP;
      void main(){ float h = vP.y; vec3 c = mix(bottom, top, smoothstep(-0.3, 0.6, h));
        float g = exp(-pow(length(vec2(vP.x + 0.35, (vP.y - 0.15) * 1.6)) / 0.55, 2.)); c += glow * g * 0.9;
        c = mix(c, flatCol, graphic); gl_FragColor = vec4(c, 1.);
        #include <colorspace_fragment>
      }`,
  });
  const backdrop = new THREE.Mesh(new THREE.SphereGeometry(6, 48, 24), backdropMat);
  backdrop.renderOrder = -1; scene.add(backdrop);
  let wheelGLB = null, glbOutlines = [];

  // Clay
  const detail = clayDetailTextures();
  const clayGeometry = createClayGeometry(168);
  const clayReal = new THREE.MeshPhysicalMaterial({
    color: CLAYS.stoneware.wet, vertexColors: true, roughness: 0.42, metalness: 0,
    map: detail.albedo, roughnessMap: detail.roughness, normalMap: detail.normal, normalScale: new THREE.Vector2(0.18, 0.18),
    clearcoat: 0.75, clearcoatRoughness: 0.2, clearcoatNormalMap: detail.normal, clearcoatNormalScale: new THREE.Vector2(0.05, 0.05),
    sheen: 0.12, sheenColor: new THREE.Color('#d8cbbb'), sheenRoughness: 0.6, side: THREE.DoubleSide,
  });
  detail.normal.repeat.set(10, 3); detail.roughness.repeat.set(10, 3); detail.albedo.repeat.set(3, 1);
  const clay = new THREE.Mesh(clayGeometry, clayReal);
  clay.castShadow = true; clay.receiveShadow = true;
  spinner.add(clay);

  // Graphic look
  const ramp = toonRamp([178, 255]);
  const toon = (c) => new THREE.MeshToonMaterial({ color: c, gradientMap: ramp });
  // Vertex colours carry the cavity shade, so the inside of the pot reads darker than the outside.
  const clayToon = new THREE.MeshToonMaterial({ color: CLAYS.stoneware.graphic, gradientMap: ramp, side: THREE.DoubleSide, vertexColors: true });
  // Ink line around the inner edge of the rim (graphic look).
  const rimInk = new THREE.Mesh(new THREE.TorusGeometry(1, 0.0016, 6, 160), new THREE.MeshBasicMaterial({ color: '#2b211c' }));
  rimInk.rotation.x = Math.PI / 2; rimInk.visible = false;
  // Outline only the outer wall and lip (first part of the index buffer), not the inside of the pot.
  const outlineGeometry = clayGeometry.clone();
  outlineGeometry.setIndex(clayGeometry.getIndex());
  for (const k of Object.keys(clayGeometry.attributes)) outlineGeometry.setAttribute(k, clayGeometry.attributes[k]);
  outlineGeometry.setDrawRange(0, clayGeometry.userData.outerIndexCount);
  const outline = new THREE.Mesh(outlineGeometry, outlineMaterial('#2b211c', 0.0022));
  outline.frustumCulled = false;
  outline.visible = false;
  spinner.add(outline, rimInk);
  const graphicMats = { head: toon('#9fa6ad'), pan: Object.assign(toon('#e9dfcf'), { side: THREE.DoubleSide }), hub: toon('#3f3a36'), ground: toon('#e8d6bb'), slip: toon('#b9a58f') };
  const realMats = { head: headMat, pan: panMat, hub: hubMat, ground: ground.material, slip: slipMat };

  // Slip spray: droplets flung off the clay while a hand presses on the turning wheel.
  const DROPS = 220;
  const dropPos = new Float32Array(DROPS * 3), dropVel = new Float32Array(DROPS * 3), dropLife = new Float32Array(DROPS);
  const dropGeo = new THREE.BufferGeometry();
  dropGeo.setAttribute('position', new THREE.BufferAttribute(dropPos, 3).setUsage(THREE.DynamicDrawUsage));
  const dotCanvas = Object.assign(document.createElement('canvas'), { width: 32, height: 32 });
  { const g = dotCanvas.getContext('2d'); const grad = g.createRadialGradient(16, 16, 0, 16, 16, 16); grad.addColorStop(0, '#fff'); grad.addColorStop(0.55, '#fffffff0'); grad.addColorStop(1, '#ffffff00'); g.fillStyle = grad; g.fillRect(0, 0, 32, 32); }
  const dropMat = new THREE.PointsMaterial({ color: '#b3a796', size: 0.006, sizeAttenuation: true, transparent: true, opacity: 0.9, depthWrite: false, map: new THREE.CanvasTexture(dotCanvas), alphaTest: 0.05 });
  const drops = new THREE.Points(dropGeo, dropMat);
  drops.frustumCulled = false;
  scene.add(drops);
  for (let i = 0; i < DROPS; i++) dropPos[i * 3 + 1] = -10;
  let dropCursor = 0, spawnCarry = 0;
  function updateDrops(dt, contact, rpm, wetness) {
    if (contact && rpm > 0) {
      spawnCarry += dt * (rpm / 150) * wetness * 130;
      const omega = (rpm / 60) * Math.PI * 2;
      while (spawnCarry >= 1) {
        spawnCarry -= 1;
        const i = dropCursor++ % DROPS, k = i * 3;
        const a = Math.atan2(contact.z, contact.x) + (Math.random() - 0.5) * 0.4;
        const r = Math.hypot(contact.x, contact.z);
        dropPos[k] = Math.cos(a) * r; dropPos[k + 1] = contact.y + (Math.random() - 0.5) * 0.01; dropPos[k + 2] = Math.sin(a) * r;
        const tangential = omega * r * (0.6 + Math.random() * 0.6);
        // Counter-clockwise spin seen from above: tangent is (-sin a, cos a) in x/z.
        dropVel[k] = -Math.sin(a) * tangential + Math.cos(a) * 0.25; dropVel[k + 1] = 0.2 + Math.random() * 0.5; dropVel[k + 2] = Math.cos(a) * tangential + Math.sin(a) * 0.25;
        dropLife[i] = 0.6 + Math.random() * 0.6;
      }
    }
    for (let i = 0; i < DROPS; i++) {
      if (dropLife[i] <= 0) continue;
      const k = i * 3;
      dropLife[i] -= dt;
      dropVel[k + 1] -= 9.8 * dt;
      dropPos[k] += dropVel[k] * dt; dropPos[k + 1] += dropVel[k + 1] * dt; dropPos[k + 2] += dropVel[k + 2] * dt;
      if (dropLife[i] <= 0 || dropPos[k + 1] < -0.045 || Math.hypot(dropPos[k], dropPos[k + 2]) > 0.27) { dropLife[i] = 0; dropPos[k + 1] = -10; }
    }
    dropGeo.attributes.position.needsUpdate = true;
  }

  // Contact marker: where the hand presses.
  const marker = new THREE.Mesh(new THREE.RingGeometry(0.006, 0.0085, 40), new THREE.MeshBasicMaterial({ color: '#fff8ee', transparent: true, opacity: 0.85, depthTest: false }));
  marker.renderOrder = 10; marker.visible = false;
  scene.add(marker);

  let realEnv = null;
  let lastVersion = -1;
  const state = { mode: 'realistic', clayKey: 'stoneware', wetness: 0.8, angle: 0 };
  const backgrounds = { realistic: new THREE.Color('#1a1512'), graphic: new THREE.Color('#efe3cf') };
  scene.background = backgrounds.realistic;
  scene.fog = new THREE.Fog('#1a1512', 1.1, 2.6);

  function setWetness(w) {
    state.wetness = w;
    // With a roughness map present (authored 0.16-0.58), the scalar scales it: wet ≈ as authored, dry ≈ matte.
    clayReal.roughness = clayReal.roughnessMap ? 1.15 + (1 - w) * 1.1 : 0.75 - w * 0.25;
    clayReal.clearcoat = 0.05 + w * 0.25;
    clayReal.clearcoatRoughness = 0.14 + (1 - w) * 0.4;
    const c = CLAYS[state.clayKey];
    clayReal.color.set(c.wet).lerp(new THREE.Color(c.graphic), (1 - w) * 0.35);
    slipMat.opacity = 0.25 + w * 0.4;
  }
  function setClay(key) {
    state.clayKey = key;
    clayToon.color.set(CLAYS[key].graphic);
    slipMat.color.set(CLAYS[key].wet).multiplyScalar(1.1);
    graphicMats.slip.color.set(CLAYS[key].graphic);
    setWetness(state.wetness);
  }
  function applyMaterials() {
    const graphic = state.mode === 'graphic';
    clay.material = graphic ? clayToon : clayReal;
    outline.visible = graphic;
    rimInk.visible = graphic;
    glbOutlines.forEach((o) => (o.visible = graphic));
    const set = graphic ? graphicMats : realMats;
    head.material = set.head; pan.material = set.pan; hub.material = set.hub; ground.material = set.ground; slipDisc.material = set.slip;
    const glbRoots = [wheelGLB, spinner.getObjectByName('WheelHead')].filter(Boolean);
    for (const root of glbRoots) root.traverse((o) => {
      if (!o.isMesh || !o.userData.real || o.userData.outline) return;
      if (graphic && !o.userData.toon) {
        // Flatten Blender materials into the graphic palette: metal reads as cool grey, the rest as cream.
        const real = o.userData.real, base = (real.color || new THREE.Color('#bbbbbb')).clone();
        const target = new THREE.Color(real.metalness > 0.5 ? '#9fa6ad' : '#e9dfcf');
        o.userData.toon = Object.assign(toon(base.lerp(target, real.metalness > 0.5 ? 0.6 : 0.92)), { side: real.side });
      }
      o.material = graphic ? o.userData.toon : o.userData.real;
      o.receiveShadow = !graphic;
    });
    scene.background = backgrounds[state.mode];
    backdropMat.uniforms.graphic.value = graphic ? 1 : 0;
    pan.receiveShadow = !graphic; hub.receiveShadow = !graphic; clay.receiveShadow = !graphic;
    clayGeometry.userData.ringNormals = !graphic; lastVersion = -1;
    scene.fog.color.copy(backgrounds[state.mode]);
    scene.environment = graphic ? null : (realEnv || roomEnv);
    renderer.toneMapping = graphic ? THREE.NoToneMapping : THREE.ACESFilmicToneMapping;
    key.intensity = graphic ? 2.2 : 1.9; fill.intensity = graphic ? 0 : 0.35; rim.intensity = graphic ? 0 : 1.1; ambient.intensity = graphic ? 1.15 : 0;
    key.shadow.radius = graphic ? 1 : 5;
    marker.material.color.set(graphic ? '#2b211c' : '#fff8ee');
    dropMat.color.set(graphic ? CLAYS[state.clayKey].graphic : '#b3a796');
    scene.traverse((o) => { if (o.material) { (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => (m.needsUpdate = true)); } });
  }
  function setMode(mode) { state.mode = mode; applyMaterials(); }

  setClay('stoneware');

  // ---------- optional Blender assets ----------
  async function loadStudioAssets(urls = {}) {
    const tasks = [];
    if (urls.wheel) {
      tasks.push(import('three/examples/jsm/loaders/GLTFLoader.js').then(async ({ GLTFLoader }) => {
        const gltf = await new GLTFLoader().loadAsync(urls.wheel);
        wheelGLB = gltf.scene;
        wheelGLB.traverse((o) => { if (o.isMesh) { o.castShadow = o.receiveShadow = true; o.userData.real = o.material; } });
        const glbHead = wheelGLB.getObjectByName('WheelHead');
        if (glbHead) { spinner.add(glbHead); head.visible = false; slipDisc.visible = false; }
        pan.visible = false; hub.visible = false;
        // Graphic look: ink outlines on the large wheel parts too, so the style is consistent.
        const inked = [];
        for (const name of ['WheelHead', 'SplashPan', 'WheelBody']) {
          const node = name === 'WheelHead' ? glbHead : wheelGLB.getObjectByName(name);
          if (!node) continue;
          const meshes = node.isMesh ? [node] : node.children.filter((c) => c.isMesh);
          for (const m of meshes) { const o = new THREE.Mesh(m.geometry, outlineMaterial('#2b211c', 0.0016)); o.visible = state.mode === 'graphic'; o.userData.outline = true; m.add(o); inked.push(o); }
        }
        glbOutlines = inked;
        wheel.add(wheelGLB);
        applyMaterials();
      }));
    }
    if (urls.env) {
      tasks.push(import('three/examples/jsm/loaders/HDRLoader.js').then(async ({ HDRLoader }) => {
        const hdr = await new HDRLoader().loadAsync(urls.env);
        hdr.mapping = THREE.EquirectangularReflectionMapping;
        const env = pmrem.fromEquirectangular(hdr).texture; hdr.dispose();
        realEnv = env; if (state.mode === 'realistic') scene.environment = env;
      }));
    }
    if (urls.normal || urls.roughness || urls.albedo) {
      const loader = new THREE.TextureLoader();
      const swap = async (url, slot, srgb, repeat) => {
        if (!url) return;
        const t = await loader.loadAsync(url);
        t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
        t.repeat.copy(repeat);
        const old = clayReal[slot]; clayReal[slot] = t; if (slot === 'normalMap') clayReal.clearcoatNormalMap = t;
        clayReal.needsUpdate = true; if (old && old !== t) old.dispose();
      };
      tasks.push(swap(urls.normal, 'normalMap', false, new THREE.Vector2(6, 2)), swap(urls.roughness, 'roughnessMap', false, new THREE.Vector2(6, 2)), swap(urls.albedo, 'map', true, new THREE.Vector2(2, 1)));
      tasks.push(Promise.all(tasks.slice(-3)).then(() => setWetness(state.wetness)));
    }
    await Promise.allSettled(tasks);
  }

  // ---------- input mapping ----------
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const plane = new THREE.Plane();
  const hit = new THREE.Vector3();
  function axisPoint(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    ndc.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    const forward = new THREE.Vector3(); camera.getWorldDirection(forward); forward.y = 0; forward.normalize();
    plane.setFromNormalAndCoplanarPoint(forward, new THREE.Vector3(0, 0, 0));
    if (!raycaster.ray.intersectPlane(plane, hit)) return null;
    const right = new THREE.Vector3().crossVectors(forward, new THREE.Vector3(0, 1, 0)).normalize();
    return { r: hit.dot(right), y: hit.y };
  }
  // Raycast the clay itself: where on the surface did the hand land?
  function raycastClay(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    ndc.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    const hits = raycaster.intersectObject(clay, false);
    if (!hits.length) return null;
    const p = hits[0].point;
    const local = clay.worldToLocal(p.clone());
    return { r: Math.hypot(local.x, local.z), y: local.y, world: p, inside: hits[0].face && hits[0].face.normal ? null : null };
  }
  // Screen x of the wheel axis and pixels per metre at a given height (for drag-to-radius mapping).
  function axisScreen(y) {
    const rect = canvas.getBoundingClientRect();
    const a = new THREE.Vector3(0, y, 0).project(camera);
    const forward = new THREE.Vector3(); camera.getWorldDirection(forward); forward.y = 0; forward.normalize();
    const right = new THREE.Vector3().crossVectors(forward, new THREE.Vector3(0, 1, 0)).normalize().multiplyScalar(0.05);
    const b = new THREE.Vector3(right.x, y, right.z).project(camera);
    const ax = rect.left + (a.x + 1) / 2 * rect.width, bx = rect.left + (b.x + 1) / 2 * rect.width;
    return { x: ax, ppm: Math.abs(bx - ax) / 0.05 };
  }
  function contactPoint(point, radius) {
    // World position on the clay surface nearest the hand (facing the camera side it is on).
    const forward = new THREE.Vector3(); camera.getWorldDirection(forward); forward.y = 0; forward.normalize();
    const right = new THREE.Vector3().crossVectors(forward, new THREE.Vector3(0, 1, 0)).normalize();
    const dir = right.multiplyScalar(Math.sign(point.r) || 1);
    return new THREE.Vector3(dir.x * radius, point.y, dir.z * radius);
  }
  function showMarker(point, visible) {
    marker.visible = visible && !!point;
    if (!marker.visible) return;
    const forward = new THREE.Vector3(); camera.getWorldDirection(forward); forward.y = 0; forward.normalize();
    const right = new THREE.Vector3().crossVectors(forward, new THREE.Vector3(0, 1, 0)).normalize();
    if (point.world) marker.position.copy(point.world); else marker.position.copy(right.multiplyScalar(point.r)).setY(point.y);
    marker.quaternion.copy(camera.quaternion);
  }

  // ---------- frame ----------
  let width = 0, height = 0;
  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (w === width && h === height) return;
    width = w; height = h;
    renderer.setSize(w, h, false);
    composer.setSize(w, h);
    camera.aspect = w / Math.max(h, 1);
    // Keep the wheel framed on narrow portrait screens.
    camera.fov = camera.aspect < 0.8 ? 44 : camera.aspect < 1.2 ? 36 : 30;
    camera.updateProjectionMatrix();
  }
  function frame(clayState, dt, rpm, contact = null, holdFrame = false) {
    resize();
    state.angle += (rpm / 60) * Math.PI * 2 * dt;
    spinner.rotation.y = state.angle;
    // Keep tall pots framed: ease the orbit target and distance with the clay height.
    const wantY = Math.max(0.08, clayState.height * 0.46);
    const wantD = Math.max(0.62, clayState.height * 2.9 + 0.1);
    // While a hand is on the clay, follow slowly so the contact does not drift but a rising rim stays in frame.
    const follow = Math.min(1, dt * (holdFrame ? 0.5 : 2.5));
    controls.target.y += (wantY - controls.target.y) * follow;
    const offset = camera.position.clone().sub(controls.target);
    const d = offset.length();
    if (!userZoomed) offset.multiplyScalar(1 + ((wantD - d) / d) * follow);
    camera.position.copy(controls.target).add(offset);
    updateDrops(dt, contact, rpm, state.wetness);
    if (clayState.version !== lastVersion) {
      updateClayGeometry(clayGeometry, clayState); lastVersion = clayState.version;
      const top = Math.min(clayState.inner.length - 1, Math.floor(clayState.height / (0.44 / (clayState.inner.length - 1))));
      const ir = clayState.opened ? clayState.inner[top] : 0;
      rimInk.scale.set(Math.max(ir, 1e-4), Math.max(ir, 1e-4), 1);
      rimInk.position.set(Math.cos(clayState.offsetAngle) * clayState.offset, clayState.height + 0.0005, Math.sin(clayState.offsetAngle) * clayState.offset);
      rimInk.material.visible = ir > 0.003 && clayState.droop < 0.05;
    }
    controls.update();
    if (useComposer && state.mode === 'realistic') composer.render(dt); else renderer.render(scene, camera);
  }

  return {
    renderer, scene, camera, controls, clayMesh: clay, axisPoint, raycastClay, axisScreen, showMarker, contactPoint, frame,
    setMode,
    setClay, setWetness, get state() { return state; },
    loadStudioAssets,
    setQuality(high) { useComposer = high; },
    destroy() { composer.dispose(); controls.dispose(); renderer.dispose(); pmrem.dispose(); clayGeometry.dispose(); },
  };
}
