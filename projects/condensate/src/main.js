import './style.css'; import './ui.css'; import './cursor.css'; import './motion.css'; import './markdown-panel.css';
import { createLab, DEFAULT_FORMS } from './lab.js';
import { mountCursor } from './cursor.js';
import { mountPageMotion, openDialog, closeDialog } from './motion.js';
import { mountMarkdownPanel } from './markdown-panel.js';

const $ = (s) => document.querySelector(s);
const query = new URLSearchParams(location.search);
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const composed = import.meta.env.VITE_OPENCARTEL_COMPOSED === '1';
if (query.has('capture')) document.body.classList.add('capture');

// ----- page chrome shared by the collection -----
const guide = mountMarkdownPanel($('#guide-panel'), { url: `${import.meta.env.BASE_URL}integrate.md`, filename: 'INTEGRATE.md', validate: (t) => t.startsWith('# Integrate Condensate') });
const notices = mountMarkdownPanel($('#notices-panel'), { url: `${import.meta.env.BASE_URL}licenses/THIRD-PARTY-NOTICES.txt`, filename: 'THIRD-PARTY-NOTICES.txt' });
for (const kind of ['info', 'guide']) {
  const dialog = $(`#${kind}-dialog`), button = $(`#${kind}-button`);
  button.addEventListener('click', () => { openDialog(dialog); if (kind === 'guide') void guide.load(); });
  $(`#close-${kind}`).addEventListener('click', () => closeDialog(dialog));
  dialog.addEventListener('click', (e) => { if (e.target === dialog) closeDialog(dialog); });
}
$('#third-party-notices').addEventListener('toggle', (e) => { if (e.target.open) void notices.load(); });
$('#source-download').href = composed ? '/downloads/condensate.zip' : `${import.meta.env.BASE_URL}condensate-source.zip`;
if (composed) { $('#origin-link').href = '/'; $('#origin-link').hidden = false; }
const cursor = mountCursor(), motion = mountPageMotion();

// ----- loading -----
const percent = $('#percent'), status = $('#gate-status'), holdButton = $('#hold'), arc = $('#hold-arc');
let shown = 0, goal = 0, counting = true;
(function count() { shown += (goal - shown) * 0.12; percent.textContent = String(Math.round(shown)); if (counting || shown < 99.5) requestAnimationFrame(count); else percent.textContent = '100'; })();

let lab;
try {
  lab = await createLab($('#scene'), {
    forms: DEFAULT_FORMS, quality: query.get('q') || 'auto', forceWebGL: query.has('webgl'), reducedMotion: reduceMotion,
    onProgress: (p, label) => { goal = p * 100; status.textContent = label; },
  });
} catch (error) {
  counting = false; $('.gate-count').hidden = true; status.hidden = true;
  const box = $('#fallback'); box.hidden = false;
  box.textContent = 'This needs WebGPU or WebGL 2 with float render targets, and this browser did not start either. Try a current Chrome, Edge, Safari or Firefox on a device with a graphics card.';
  console.error(error);
  throw error;
}
counting = false; goal = 100; window.condensate = lab;
document.body.classList.add('ready'); status.textContent = lab.backend === 'webgpu' ? 'Ready' : 'Ready, WebGL 2'; holdButton.hidden = false;

// ----- hold to enter -----
let held = 0, pressing = false, entered = false, lastTick = performance.now();
const press = (on) => { if (entered) return; pressing = on; holdButton.classList.toggle('holding', on); };
holdButton.addEventListener('pointerdown', (e) => { holdButton.setPointerCapture?.(e.pointerId); press(true); });
for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) holdButton.addEventListener(type, () => press(false));
holdButton.addEventListener('contextmenu', (e) => e.preventDefault());
holdButton.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); press(true); } });
holdButton.addEventListener('keyup', (e) => { if (e.key === 'Enter') press(false); });
(function tick() {
  const now = performance.now(), dt = Math.min((now - lastTick) / 1000, 0.05); lastTick = now;
  held = Math.min(1, Math.max(0, held + (pressing ? dt / (reduceMotion ? 0.35 : 1.25) : -dt / 0.7)));
  arc.style.strokeDashoffset = String(119.4 * (1 - held)); lab.hold(held);
  if (held >= 1 && !entered) { entered = true; holdButton.classList.remove('holding'); document.body.classList.remove('loading'); void lab.enter(); return; }
  if (!entered) requestAnimationFrame(tick);
})();
if (query.has('enter')) { entered = true; document.body.classList.remove('loading'); void lab.enter(); }

// ----- live controls -----
const dock = $('.dock'), nameEl = $('#form-name'), indexEl = $('#form-index'), totalEl = $('#form-total'), scanButton = $('#scan');
const two = (n) => String(n).padStart(2, '0');
function caption({ index, form }) {
  indexEl.textContent = two(index + 1); totalEl.textContent = `/ ${two(lab.forms.length)}`;
  nameEl.textContent = form.name; nameEl.classList.remove('swap'); void nameEl.offsetWidth; nameEl.classList.add('swap');
}
lab.on('enter', () => { entered = true; document.body.classList.remove('loading'); });   // also when a page calls lab.enter() itself
lab.on('live', (d) => { dock.hidden = false; caption(d); $('#scene').focus({ preventScroll: true }); });
lab.on('change', caption);
lab.on('scan', ({ on }) => { scanButton.setAttribute('aria-pressed', String(on)); scanButton.textContent = on ? 'Solid' : 'Scan'; });
$('#prev').addEventListener('click', () => void lab.prev());
$('#next').addEventListener('click', () => void lab.next());
scanButton.addEventListener('click', () => lab.toggleScan());

addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement || document.querySelector('dialog[open]')) return;
  if (e.code === 'Space' && !entered) { e.preventDefault(); press(true); return; }
  if (lab.phase !== 'live') return;
  if (e.key === 'ArrowRight') void lab.next(); else if (e.key === 'ArrowLeft') void lab.prev(); else if (e.key.toLowerCase() === 's') lab.toggleScan();
});
addEventListener('keyup', (e) => { if (e.code === 'Space') press(false); });
// a quick sideways swipe on the scene changes the shape
let swipe = null;
const scene = $('#scene');
scene.addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch') swipe = { x: e.clientX, y: e.clientY, t: performance.now() }; });
scene.addEventListener('pointerup', (e) => {
  if (!swipe) return; const dx = e.clientX - swipe.x, dy = e.clientY - swipe.y, quick = performance.now() - swipe.t < 450; swipe = null;
  if (quick && Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.8) void (dx < 0 ? lab.next() : lab.prev());
});

// ----- your own shape -----
const ownButton = $('#own'), panel = $('#own-panel'), note = $('#own-note'), textInput = $('#own-text'), fileInput = $('#own-file');
const openPanel = (on) => { panel.hidden = !on; ownButton.setAttribute('aria-expanded', String(on)); if (on) textInput.focus(); };
ownButton.addEventListener('click', () => openPanel(panel.hidden));
addEventListener('pointerdown', (e) => { if (!panel.hidden && !e.target.closest('.own-wrap')) openPanel(false); });
addEventListener('keydown', (e) => { if (e.key === 'Escape' && !panel.hidden) { openPanel(false); ownButton.focus(); } });
const say = (text, warn = false) => { note.textContent = text; note.classList.toggle('warn', warn); };
async function add(form) {
  if (lab.phase !== 'live') return;
  say('Sampling…');
  try { await lab.addForm(form); say('Files stay in this tab.'); openPanel(false); }
  catch (error) { console.error(error); say('That one could not be read. Try a simpler SVG, a picture with a clear subject, or a GLB with meshes.', true); }
}
panel.addEventListener('submit', (e) => {
  e.preventDefault(); const word = textInput.value.trim().slice(0, 12); if (!word) { say('Type a word first.', true); return; }
  void add({ name: word, source: { kind: 'text', text: word.toUpperCase() } });
});
fileInput.addEventListener('change', async () => {
  const file = fileInput.files?.[0]; fileInput.value = ''; if (!file) return;
  if (file.size > 30 * 1024 * 1024) { say('Keep the file under 30 MB.', true); return; }
  const name = file.name.replace(/\.[^.]+$/, '').slice(0, 18) || 'Yours', ext = file.name.split('.').pop().toLowerCase();
  if (ext === 'svg' || file.type === 'image/svg+xml') await add({ name, source: { kind: 'svg', markup: await file.text() } });
  else if (ext === 'glb' || file.type.startsWith('image/')) { const url = URL.createObjectURL(file); await add({ name, source: { kind: ext === 'glb' ? 'model' : 'image', url } }); URL.revokeObjectURL(url); }
  else say('Use an SVG, PNG, JPG, WebP or GLB file.', true);
});

if (import.meta.hot) import.meta.hot.dispose(() => { lab.destroy(); guide.dispose(); notices.dispose(); cursor(); motion(); });
