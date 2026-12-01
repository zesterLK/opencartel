import './style.css'; import './ui.css'; import './cursor.css'; import './motion.css'; import './markdown-panel.css';
import { createClay, reset, applyTool, step, snapshot, restore, centredness, radiusAt } from './clay.js';
import { createScene } from './scene.js';
import { exportPot } from './export.js';
import { mountCursor } from './cursor.js';
import { mountPageMotion, openDialog, closeDialog } from './motion.js';
import { mountMarkdownPanel } from './markdown-panel.js';

const $ = (s) => document.querySelector(s);
const canvas = $('#wheel');
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

let view;
try { view = createScene(canvas, { onContextLost: () => { $('#fallback').hidden = false; } }); }
catch { $('#fallback').hidden = false; }

const clay = createClay(Math.random() * 1e6);
const history = [];
let tool = 'centre';
let rpm = reduceMotion ? 60 : 150;
let wetness = 0.45; // a fresh lump starts damp and matte; Water makes it slick
view?.setWetness(wetness);

// ---------- hand state (pointer or keyboard) ----------
const hand = { r: 0, y: 0, dy: 0, pressure: 0.6, pressing: false, visible: false, pointer: null, world: null };
let lastY = null, lastT = 0;
let anchor = null; // where the press landed on the clay, and how the drag maps back to radius/height
function pointFromEvent(e) {
  if (anchor) {
    // Dragging away from the axis on screen pushes outward; dragging toward it pulls in.
    const out = (Math.abs(e.clientX - anchor.ax) - Math.abs(anchor.sx - anchor.ax)) / anchor.ppm;
    const press = tool === 'shape' ? 0.004 : 0;
    const y = anchor.y0 - (e.clientY - anchor.sy) / anchor.ppm;
    // Pulling follows the wall as the hand rises: keep the press offset relative to the wall at the current height.
    const base = tool === 'pull' ? radiusAt(clay, Math.max(0, Math.min(y, clay.height))) + (anchor.r0 - anchor.wall0) : anchor.r0;
    return { r: -(base + out - press), y, world: null };
  }
  const hit = view?.raycastClay(e.clientX, e.clientY);
  if (hit) return { r: -hit.r, y: hit.y, world: hit.world };
  const p = view?.axisPoint(e.clientX, e.clientY);
  return p ? { ...p, world: null } : null;
}
function updateHandFrom(e) {
  const p = pointFromEvent(e);
  if (!p) return;
  const now = performance.now();
  if (lastY !== null) {
    const dt = Math.max(1, now - lastT) / 1000;
    hand.dy = hand.dy * 0.6 + ((p.y - lastY) / dt) * 0.4;
  }
  lastY = p.y; lastT = now;
  hand.r = p.r; hand.y = p.y; hand.world = p.world; hand.visible = true;
  hand.pressure = e.pressure && e.pointerType !== 'mouse' ? Math.max(0.3, e.pressure) : 0.6;
}
canvas.addEventListener('pointerdown', (e) => {
  if (e.button !== 0 || hand.pointer !== null) return;
  canvas.focus({ preventScroll: true });
  hand.pointer = e.pointerId; hand.pressing = true; hand.dy = 0; lastY = null;
  const hit = view?.raycastClay(e.clientX, e.clientY);
  // Opening starts as a small hole at the centre and widens as the hand drags outward.
  if (hit) { const a = view.axisScreen(hit.y); anchor = { sx: e.clientX, sy: e.clientY, r0: tool === 'open' ? Math.min(hit.r, 0.02) : hit.r, y0: hit.y, wall0: radiusAt(clay, Math.max(0, Math.min(hit.y, clay.height))), ax: a.x, ppm: a.ppm }; }
  else anchor = null;
  try { canvas.setPointerCapture(e.pointerId); } catch { /* synthetic or already released pointer */ }
  pushHistory();
  updateHandFrom(e);
});
canvas.addEventListener('pointermove', (e) => {
  if (hand.pointer !== null && e.pointerId !== hand.pointer) return;
  updateHandFrom(e);
  // While hovering, only show the contact ring when the pointer is actually over the clay.
  if (!hand.pressing && !hand.world) hand.visible = false;
});
function release(e) { if (e.pointerId === hand.pointer) { hand.pointer = null; hand.pressing = false; hand.dy = 0; anchor = null; if (e.pointerType !== 'mouse' || !hand.world) hand.visible = false; } }
canvas.addEventListener('pointerup', release);
canvas.addEventListener('pointercancel', release);
canvas.addEventListener('lostpointercapture', release);
canvas.addEventListener('pointerleave', () => { if (!hand.pressing) hand.visible = false; });
canvas.addEventListener('contextmenu', (e) => e.preventDefault());

// Keyboard hand: arrows move, Space presses.
const keys = new Set();
canvas.addEventListener('keydown', (e) => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(e.key)) {
    e.preventDefault();
    if (!hand.visible) { hand.r = -0.075; hand.y = 0.05; hand.visible = true; }
    if (e.key === ' ' && !keys.has(' ')) { pushHistory(); hand.pressing = true; }
    keys.add(e.key);
  }
});
canvas.addEventListener('keyup', (e) => { keys.delete(e.key); if (e.key === ' ') { hand.pressing = false; hand.dy = 0; } });
window.addEventListener('keydown', (e) => {
  if (e.target instanceof Element && e.target.closest('dialog,select,input')) return;
  const map = { 1: 'centre', 2: 'open', 3: 'pull', 4: 'shape' };
  if (map[e.key]) setTool(map[e.key]);
  else if (e.key === 'z' || e.key === 'Z') undo();
  else if (e.key === 'w' || e.key === 'W') addWater();
  else if (e.key === 'g' || e.key === 'G') toggleLook();
});
function keyboardHand(dt) {
  if (!keys.size) return;
  const speed = 0.12 * dt;
  let dy = 0;
  if (keys.has('ArrowLeft')) hand.r -= speed;
  if (keys.has('ArrowRight')) hand.r += speed;
  if (keys.has('ArrowUp')) dy += speed;
  if (keys.has('ArrowDown')) dy -= speed;
  hand.world = null;
  hand.y = Math.max(-0.01, Math.min(0.45, hand.y + dy));
  hand.dy = dy / Math.max(dt, 1e-3);
  hand.r = Math.max(-0.26, Math.min(0.26, hand.r));
}

// ---------- tools and controls ----------
function setTool(next) {
  tool = next;
  document.querySelectorAll('.tool').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.tool === next)));
  hintTimer = 0; hintEl.textContent = DEFAULT_HINT; hintEl.classList.remove('warn');
  updateStep(null);
}
document.querySelectorAll('.tool').forEach((b) => b.addEventListener('click', () => setTool(b.dataset.tool)));
const speed = $('#speed');
speed.value = rpm;
function setSpeed(v) { rpm = +v; speed.value = v; $('#speed-value').textContent = reduceMotion && rpm > 60 ? `${v} rpm · shown at 60` : `${v} rpm`; }
speed.addEventListener('input', () => setSpeed(speed.value));
setSpeed(rpm);
$('#clay').addEventListener('change', (e) => view?.setClay(e.target.value));
function addWater() { wetness = 1; view?.setWetness(wetness); flashHint('Fresh water on the clay'); }
$('#water').addEventListener('click', addWater);
function toggleLook() {
  const graphic = view?.state.mode !== 'graphic';
  view?.setMode(graphic ? 'graphic' : 'realistic');
  document.body.classList.toggle('graphic', graphic);
  $('#look').setAttribute('aria-pressed', String(graphic));
  $('#look').textContent = graphic ? 'Realistic' : 'Graphic';
  document.querySelector('meta[name=theme-color]').content = graphic ? '#efe3cf' : '#1a1512';
}
$('#look').addEventListener('click', toggleLook);
function pushHistory() { history.push(snapshot(clay)); if (history.length > 40) history.shift(); }
function undo() { const s = history.pop(); if (s) { restore(clay, s); updateStep(null); } }
$('#undo').addEventListener('click', undo);
$('#new').addEventListener('click', () => { pushHistory(); reset(clay); setTool('centre'); wetness = 0.45; view?.setWetness(wetness); });

const exportButton = $('#export'), exportMenu = $('#export-menu');
exportButton.addEventListener('click', () => {
  const open = exportMenu.hidden;
  exportMenu.hidden = !open; exportButton.setAttribute('aria-expanded', String(open));
  if (open) exportMenu.querySelector('button').focus();
});
exportMenu.addEventListener('click', async (e) => {
  const format = e.target.closest('[data-format]')?.dataset.format;
  if (!format) return;
  exportMenu.hidden = true; exportButton.setAttribute('aria-expanded', 'false');
  try { await exportPot(clay, format, view?.state.clayKey); flashHint(`Saved clay-wheel-pot.${format}`); }
  catch { flashHint('Download failed', true); }
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !exportMenu.hidden) { exportMenu.hidden = true; exportButton.setAttribute('aria-expanded', 'false'); exportButton.focus(); } });

// ---------- guidance ----------
const stepEl = $('#step'), hintEl = $('#hint'), meter = $('#meter-fill');
const DEFAULT_HINT = '';
let hintTimer = 0;
function flashHint(text, warn = false) { hintEl.textContent = text; hintEl.classList.toggle('warn', warn); hintTimer = 2.2; }
const HINTS = {
  // Only warnings appear on screen; the rest of the guidance lives in Help.
  stopped: ['Start the wheel', true],
  'open-first': ['Open it first', true],
  uncentred: ['Still off-centre', true],
  thin: ['Wall is very thin', true],
  collapsed: ['Undo or start with new clay', true],
  tall: ['Too tall · shape it instead', true],
};
let lastStepKey = '';
function updateStep(result) {
  const c = centredness(clay);
  let text;
  if (clay.collapsed > 0.02) text = 'It collapsed · Undo';
  else if (tool === 'centre') text = c > 0.92 ? 'Centred · now Open' : 'Press the clay to centre it';
  else if (tool === 'open') text = clay.opened ? 'Opened · now Pull' : 'Press down in the middle';
  else if (tool === 'pull') text = 'Drag up the wall';
  else text = 'Push in or drag out';
  if (text !== lastStepKey) { stepEl.textContent = text; lastStepKey = text; }
  meter.style.width = `${Math.round((tool === 'centre' ? c : Math.min(1, clay.height / 0.3)) * 100)}%`;
  if (result && HINTS[result] && hintTimer <= 0) { const [t, w] = HINTS[result]; hintEl.textContent = t; hintEl.classList.toggle('warn', w); hintTimer = 1.2; }
}

// ---------- loop ----------
let last = performance.now(), running = true;
function loop(now) {
  if (!running) return;
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  keyboardHand(dt);
  const spin = rpm / 150;
  let result = null;
  if (hand.pressing && hand.visible) result = applyTool(clay, tool, hand, dt, spin);
  step(clay, dt);
  if (rpm > 0 && hand.pressing) { wetness = Math.max(0.25, wetness - dt * 0.012); view?.setWetness(wetness); }
  if (hintTimer > 0) { hintTimer -= dt; if (hintTimer <= 0 && !hand.pressing) { hintEl.textContent = DEFAULT_HINT; hintEl.classList.remove('warn'); } }
  if (clay.collapsed > 0.02 && hintTimer <= 0) { hintEl.textContent = HINTS.collapsed[0]; hintEl.classList.add('warn'); }
  updateStep(result);
  if (hand.pressing && !hand.world && view) {
    const surf = radiusAt(clay, Math.max(0, Math.min(hand.y, clay.height)));
    view.showMarker({ ...hand, world: view.contactPoint(hand, Math.min(Math.abs(hand.r), surf || Math.abs(hand.r))) }, hand.visible);
  } else view?.showMarker(hand, hand.visible);
  let contact = null;
  const touchingClay = hand.pressing && hand.visible && result && !['reach', 'reach-centre', 'reach-wall', 'stopped', 'open-first', 'collapsed'].includes(result);
  if (touchingClay && !reduceMotion) contact = view?.contactPoint(hand, Math.min(Math.abs(hand.r), radiusAt(clay, Math.max(0, Math.min(hand.y, clay.height)))) || Math.abs(hand.r));
  view?.frame(clay, dt, reduceMotion ? Math.min(rpm, 60) : rpm, contact, hand.pressing);
  requestAnimationFrame(loop);
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) running = false;
  else if (!running) { running = true; last = performance.now(); requestAnimationFrame(loop); }
});
requestAnimationFrame(loop);
// Optional studio assets made in Blender (src/assets). Missing files are simply skipped.
const assetUrls = import.meta.glob('./assets/*.{glb,hdr,png}', { query: '?url', import: 'default', eager: true });
const asset = (name) => assetUrls[`./assets/${name}`];
document.body.classList.add('loading');
const revealed = () => document.body.classList.remove('loading');
setTimeout(revealed, 4000);
view?.loadStudioAssets({ wheel: asset('wheel.glb'), env: asset('studio-env.hdr'), normal: asset('clay-normal.png'), roughness: asset('clay-roughness.png'), albedo: asset('clay-albedo-variation.png') }).finally(revealed);

// ---------- collection chrome ----------
const guide = mountMarkdownPanel($('#guide-panel'), { url: `${import.meta.env.BASE_URL}integrate.md`, filename: 'INTEGRATE.md', validate: (t) => t.startsWith('# Integrate Clay Wheel') });
const notices = mountMarkdownPanel($('#notices-panel'), { url: `${import.meta.env.BASE_URL}licenses/THIRD-PARTY-NOTICES.txt`, filename: 'THIRD-PARTY-NOTICES.txt' });
for (const kind of ['info', 'guide']) {
  const dialog = $(`#${kind}-dialog`), button = $(`#${kind}-button`);
  button.addEventListener('click', () => { openDialog(dialog); if (kind === 'guide') void guide.load(); });
  $(`#close-${kind}`).addEventListener('click', () => closeDialog(dialog));
  dialog.addEventListener('cancel', (e) => { e.preventDefault(); closeDialog(dialog); });
  dialog.addEventListener('close', () => button.focus());
}
$('#third-party-notices').addEventListener('toggle', (e) => { if (e.target.open) void notices.load(); });
const composed = import.meta.env.VITE_OPENCARTEL_COMPOSED === '1';
$('#source-download').href = composed ? '/downloads/clay-wheel.zip' : `${import.meta.env.BASE_URL}clay-wheel-source.zip`;
if (composed) { $('#origin-link').href = '/'; $('#origin-link').hidden = false; }
const cursor = mountCursor(), motion = mountPageMotion();
// Expose state for local verification scripts (read-only use).
window.__clayWheel = { clay, view, setTool, hand };
// Development-only capture mode for recording the catalog preview: hides the interface and lets a script drive frames.
if (import.meta.env.DEV && new URLSearchParams(location.search).has('capture')) {
  document.body.classList.add('capture');
  Object.assign(window.__clayWheel, { pause() { running = false; }, toggleLook });
}
if (import.meta.hot) import.meta.hot.dispose(() => { running = false; view?.destroy(); guide.dispose(); notices.dispose(); cursor(); motion(); });
