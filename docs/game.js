// Snapshot Safari host: loads the Blood game rules (safari.wasm), reads the controller
// through the Gamepad API, and draws the 3D savanna with Three.js. Every rule (walking,
// camera, zoom, focus, photo scoring, levels) lives in Blood; this file only draws.
{
'use strict';

const BUILD_ID = '6';
// On the iPhone's Home Screen the app runs standalone; iOS may only hand the page the
// controller after it has been touched once, so that case gets a tap-to-start screen.
const STANDALONE = !!(navigator.standalone || (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || (window.matchMedia && window.matchMedia('(display-mode: fullscreen)').matches));

// ---- Layout shared with logic/lib.blood (LAYOUT_VERSION 4) ----
const L = {
  VERSION: 4, STATE_LEN: 256, INPUT_LEN: 16,
  CAM_YAW: 0, CAM_PITCH: 1, ZOOM: 4, FOCUS: 5, LEVEL: 8, PHASE: 9, TIME: 10,
  PHOTO_COUNT: 11, PHOTO_ANIMAL: 12, PHOTO_STARS: 13, PHOTO_REASON: 14,
  HINT: 15, NEEDED: 17, DONE: 18, ANALOG_SEEN: 21, DIGITAL_MODE: 22,
  FOV: 25, TOTAL_STARS: 26, TARGET: 27, TARGET_CENTER: 28, IDLE: 29, FOCUS_LOCKED: 31,
  PX: 32, PZ: 33, PHEAD: 34, PMOVE: 35, EYE_X: 36, EYE_Y: 37, EYE_Z: 38, LOOK_X: 39, LOOK_Y: 40, LOOK_Z: 41,
  A_BASE: 48, A_FIELDS: 12, MAX_A: 8,
  F_KIND: 0, F_X: 1, F_Z: 2, F_SIZE: 3, F_ACTIVE: 4, F_VISIBLE: 5, F_HAPPY: 6, F_DONE: 7, F_STARS: 8, F_TIMER: 9, F_WIGGLE: 10, F_UP: 11,
  OB_COUNT: 159, OB_BASE: 160, OB_FIELDS: 4, OB_TREE: 1, OB_ROCK: 2, OB_POND: 3,
  IN_LX: 0, IN_LY: 1, IN_RX: 2, IN_RY: 3, IN_LT: 4, IN_RT: 5, IN_A: 6, IN_B: 7, IN_DT: 10, IN_ASPECT: 13,
  EV_PHOTO: 1, EV_FOCUS_LOCK: 2, EV_LEVEL_CLEAR: 4, EV_POP: 8, EV_NEXT: 16, EV_BUMP: 32,
};
const PH = { INTRO: 0, PLAY: 1, CLEAR: 2, FINISHED: 3 };
const NAMES = { 1: 'Capybara', 2: 'Otter', 3: 'Penguin', 4: 'Bunny', 5: 'Meerkat', 6: 'Baby elephant', 7: 'Panda' };
const REASONS = {
  0: 'Perfect shot!',
  1: 'Nobody in the picture. Look around with the right stick.',
  2: 'Try to put them right in the middle.',
  3: 'Hold LT to zoom in so they fill the frame.',
  4: 'A bit blurry. Squeeze RT halfway until the ring turns green.',
  5: 'Walk a little closer with the left stick.',
};
const HINTS = {
  1: 'Push the right stick to look around',
  2: 'Hold LT (left trigger) to zoom in',
  3: 'Squeeze RT halfway and hold to focus',
  4: 'In this level, the right trigger (RT) is the shutter',
  5: 'Your triggers are on/off only, so I’ll focus for you while you aim',
  6: 'A meerkat popped up! Follow the pink arrow',
  7: 'Focused! Now pull RT all the way',
  8: 'Walk closer with the left stick',
  9: 'This level is just looking. Use the right stick',
};
const LEVELS = {
  1: { title: 'Level 1 · Look around', goal: 'Photograph 3 friends',
       steps: ['<span class="stick">Right stick</span> swings the camera around you', 'One friend is behind you. Spin all the way around', '<span class="btn bA">A</span> take the picture when they’re in the middle'],
       note: 'You stay in one spot. No timer, nothing can go wrong.' },
  2: { title: 'Level 2 · Go for a walk', goal: 'Walk up to 3 friends',
       steps: ['<span class="stick">Left stick</span> walks, <span class="stick">right stick</span> looks', 'Push up to walk where the camera faces', '<span class="btn bA">A</span> snap once you’re close'],
       note: 'Most games use these two sticks the same way. Take your time.' },
  3: { title: 'Level 3 · The zoom lens', goal: 'Zoom in on the island',
       steps: ['Three friends are on the island in the pond', '<span class="trig">LT</span> hold to aim and zoom, let go to zoom out', '<span class="btn bA">A</span> snap when they fill the frame'],
       note: 'Holding LT to aim is the same move as most adventure games.' },
  4: { title: 'Level 4 · Focus and shutter', goal: 'Take 3 sharp photos',
       steps: ['<span class="trig">RT</span> squeeze halfway and hold: the ring fills and turns green', '<span class="trig">RT</span> then pull all the way to snap', '<span class="trig">LT</span> zoom still helps'],
       note: 'Gentle pressure matters here. Watch the RT bar.' },
  5: { title: 'Level 5 · Quick shots', goal: 'Catch 3 meerkats',
       steps: ['Meerkats pop up from their burrows, then hide again', 'Walk near, aim with LT, focus and snap with RT', 'Missed one? They wait a little longer next time'],
       note: 'They get a bit quicker each time you catch one.' },
};

const $ = (id) => document.getElementById(id);
const world = $('world'), hud = $('hud');
const hctx = hud.getContext('2d');
let W = 0, H = 0, DPR = 1;
let renderer = null, scene = null, camera = null;
function resize() {
  DPR = Math.min(window.devicePixelRatio || 1, 2);
  W = window.innerWidth; H = window.innerHeight;
  hud.width = Math.round(W * DPR); hud.height = Math.round(H * DPR);
  hctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  if (renderer) { renderer.setPixelRatio(Math.min(DPR, 1.75)); renderer.setSize(W, H, false); }
  if (camera) { camera.aspect = W / H; camera.updateProjectionMatrix(); }
}
addEventListener('resize', resize);

// ---- Wasm ----
let ex = null, stPtr = 0, inPtr = 0, st = null, inp = null;
const diag = { wasm: 'loading', gl: '', pad: 'none yet', analog: false, rumble: 'unknown', gamepadApi: 'gamepad' in navigator || !!navigator.getGamepads };
function views() {
  if (!st || st.buffer !== ex.memory.buffer) {
    st = new Float64Array(ex.memory.buffer, stPtr, L.STATE_LEN);
    inp = new Float64Array(ex.memory.buffer, inPtr, L.INPUT_LEN);
  }
}
async function loadWasm() {
  const res = await fetch('safari.wasm?v=' + BUILD_ID);
  if (!res.ok) throw new Error('safari.wasm: HTTP ' + res.status);
  const bytes = await res.arrayBuffer();
  const { instance } = await WebAssembly.instantiate(bytes, {});
  ex = instance.exports;
  if (ex.__wasm_call_ctors) ex.__wasm_call_ctors();
  const v = ex.safari_layout();
  if (v !== L.VERSION) throw new Error('layout ' + v + ' does not match ' + L.VERSION);
  stPtr = ex.blood_alloc(L.STATE_LEN * 8, 16) >>> 0;
  inPtr = ex.blood_alloc(L.INPUT_LEN * 8, 16) >>> 0;
  if (!stPtr || !inPtr) throw new Error('could not allocate game memory');
  views();
  diag.wasm = 'Blood Wasm ok (' + (bytes.byteLength / 1024).toFixed(1) + ' KB)';
}
const step = () => ex.safari_step(stPtr, L.STATE_LEN, inPtr, L.INPUT_LEN);
const A = (i, f) => st[L.A_BASE + i * L.A_FIELDS + f];
const OB = (o, f) => st[L.OB_BASE + o * L.OB_FIELDS + f];
const level = () => st[L.LEVEL] | 0;

// ---- Input ----
const keys = new Set();
addEventListener('keydown', (e) => { keys.add(e.code); if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault(); });
addEventListener('keyup', (e) => keys.delete(e.code));
let padIndex = -1, padBlocked = false, lastPad = null;
const prevBtn = {};
// In the iPhone app the controller comes from Apple's GameController framework, passed in
// by the app as window.__nativePad in the standard Gamepad API order.
function nativePad() {
  const n = window.__nativePad;
  if (!n || !Array.isArray(n.axes) || !Array.isArray(n.buttons)) return null;
  return { id: String(n.id || 'Controller (native)'), index: 0, connected: true, mapping: 'standard', axes: n.axes, buttons: n.buttons.map((v) => ({ value: +v || 0, pressed: (+v || 0) > 0.5 })) };
}
function readPad() {
  const native = nativePad();
  if (native) { diag.pad = native.id.slice(0, 60); diag.slots = 'app bridge'; diag.held = native.buttons.map((b, i) => (b.pressed ? i : -1)).filter((i) => i >= 0).join(' ') || 'none'; return native; }
  let pads = [];
  try { pads = navigator.getGamepads ? Array.from(navigator.getGamepads()) : []; }
  catch (e) { padBlocked = true; diag.pad = 'blocked by this page: ' + e.name; return null; }
  let p = pads[padIndex];
  if (!p || !p.connected) { p = pads.find((g) => g && g.connected) || null; padIndex = p ? p.index : -1; }
  if (p) diag.pad = (p.id || 'controller').slice(0, 60) + (p.mapping === 'standard' ? '' : ' (non-standard mapping)');
  diag.slots = pads.length + ' slots, ' + pads.filter((g) => g).length + ' filled';
  diag.held = p ? p.buttons.map((b, i) => ((typeof b === 'object' ? b.pressed || b.value > 0.5 : b > 0.5) ? i : -1)).filter((i) => i >= 0).join(' ') || 'none' : '-';
  return p;
}
const padEvents = { connected: 0, disconnected: 0, touched: 0 };
addEventListener('gamepadconnected', (e) => { padIndex = e.gamepad.index; padEvents.connected++; });
addEventListener('gamepaddisconnected', () => { padEvents.disconnected++; });
// A tap anywhere: unlock sound, take focus (iOS hands gamepads to the focused page) and,
// on a card, act like pressing A so nothing is ever stuck waiting for the controller.
let tapA = 0;
addEventListener('pointerdown', (e) => {
  padEvents.touched++;
  try { window.focus(); } catch (err) { /* ignore */ }
  if (e.target && e.target.closest && e.target.closest('.go')) tapA = 2;
});
const bval = (p, i) => (p && p.buttons[i] ? (typeof p.buttons[i] === 'object' ? p.buttons[i].value : p.buttons[i]) : 0);
const bdown = (p, i) => (p && p.buttons[i] ? (typeof p.buttons[i] === 'object' ? p.buttons[i].pressed || p.buttons[i].value > 0.5 : p.buttons[i] > 0.5) : false);
const raw = { lx: 0, ly: 0, rx: 0, ry: 0, lt: 0, rt: 0, a: 0, b: 0, y: 0, view: 0 };
function gather() {
  const p = readPad(); lastPad = p;
  const k = (c) => keys.has(c);
  const lkx = (k('KeyD') ? 1 : 0) - (k('KeyA') ? 1 : 0), lky = (k('KeyS') ? 1 : 0) - (k('KeyW') ? 1 : 0);
  const rkx = (k('ArrowRight') ? 1 : 0) - (k('ArrowLeft') ? 1 : 0), rky = (k('ArrowDown') ? 1 : 0) - (k('ArrowUp') ? 1 : 0);
  raw.lx = (p ? p.axes[0] || 0 : 0) || lkx; raw.ly = (p ? p.axes[1] || 0 : 0) || lky;
  raw.rx = (p ? p.axes[2] || 0 : 0) || rkx; raw.ry = (p ? p.axes[3] || 0 : 0) || rky;
  if (lkx || lky) { raw.lx = lkx; raw.ly = lky; }
  if (rkx || rky) { raw.rx = rkx; raw.ry = rky; }
  raw.lt = Math.max(bval(p, 6), k('KeyQ') || k('ShiftLeft') ? 1 : 0);
  raw.rt = Math.max(bval(p, 7), k('Space') ? 1 : k('KeyF') ? 0.5 : 0);
  raw.a = bdown(p, 0) || k('Enter') || tapA > 0 ? 1 : 0; if (tapA > 0) tapA--; raw.b = bdown(p, 1) || k('Escape') || k('Backspace') ? 1 : 0;
  raw.y = bdown(p, 3) || k('KeyY') ? 1 : 0; raw.view = bdown(p, 8) || k('KeyI') ? 1 : 0;
  if (raw.rt > 0.06 && raw.rt < 0.94) diag.analog = true;
  if (p && p.vibrationActuator) diag.rumble = 'available' + (p.vibrationActuator.effects ? ' (' + p.vibrationActuator.effects.join(', ') + ')' : '');
  else if (p) diag.rumble = 'not offered by this browser';
}
function pressed(name) { const now = raw[name] > 0.5, was = prevBtn[name]; prevBtn[name] = now; return now && !was; }
function rumble(kind) {
  const act = lastPad && lastPad.vibrationActuator;
  if (!act || !act.playEffect) return;
  const fx = act.effects || [];
  try {
    if (kind === 'focus' && fx.includes('trigger-rumble')) act.playEffect('trigger-rumble', { duration: 70, rightTrigger: 0.6 }).catch(() => {});
    else act.playEffect('dual-rumble', { duration: kind === 'photo' ? 90 : 50, strongMagnitude: kind === 'photo' ? 0.5 : 0.15, weakMagnitude: 0.6 }).catch(() => {});
  } catch (e) { /* ignore */ }
}

// ---- Sound (iOS only allows it after a tap) ----
let actx = null;
function unlockAudio() {
  try { if (!actx) actx = new (window.AudioContext || window.webkitAudioContext)(); if (actx.state === 'suspended') actx.resume(); } catch (e) { actx = null; }
}
addEventListener('pointerdown', unlockAudio); addEventListener('keydown', unlockAudio);
function tone(freq, dur, type = 'sine', vol = 0.15, slide = 0) {
  if (!actx || actx.state !== 'running') return;
  const t = actx.currentTime, o = actx.createOscillator(), g = actx.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t); if (slide) o.frequency.exponentialRampToValueAtTime(freq * slide, t + dur);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g).connect(actx.destination); o.start(t); o.stop(t + dur);
}
const sfx = {
  shutter: () => { tone(1800, 0.04, 'square', 0.06); setTimeout(() => tone(900, 0.05, 'square', 0.05), 45); },
  happy: () => { tone(660, 0.12, 'sine', 0.12, 1.5); setTimeout(() => tone(990, 0.16, 'sine', 0.1, 1.3), 110); },
  focus: () => tone(1320, 0.06, 'sine', 0.08),
  pop: () => tone(420, 0.12, 'triangle', 0.1, 1.8),
  bump: () => tone(180, 0.08, 'sine', 0.06),
  clear: () => [523, 659, 784, 1047].forEach((f, i) => setTimeout(() => tone(f, 0.22, 'sine', 0.12), i * 120)),
};
let stepT = 0;

// ---- Scrapbook ----
let book = [];
try { book = JSON.parse(localStorage.getItem('safari-book') || '[]'); } catch (e) { book = []; }
function saveBook() { try { localStorage.setItem('safari-book', JSON.stringify(book.slice(-36))); } catch (e) { /* full or blocked */ } }
const snap = document.createElement('canvas'); snap.width = 300; snap.height = 200;
function frameRect() { const fw = Math.min(W * 0.76, H * 0.8 * 1.5), fh = fw / 1.5; return [(W - fw) / 2, (H - fh) / 2, fw, fh]; }
function capture(kind, stars, blurry) {
  const [sx, sy, fw, fh] = frameRect();
  const sc = world.width / W;
  const sctx = snap.getContext('2d');
  try { sctx.filter = blurry ? 'blur(2px)' : 'none'; } catch (e) { /* older Safari */ }
  let img = '';
  try { sctx.drawImage(world, sx * sc, sy * sc, fw * sc, fh * sc, 0, 0, 300, 200); img = snap.toDataURL('image/jpeg', 0.72); } catch (e) { return; }
  book.push({ kind, stars, img, at: Date.now() });
  if (book.length > 36) book = book.slice(-36);
  saveBook();
}
function esc(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function renderBook() {
  const items = book.slice().reverse();
  $('book').innerHTML = '<h2>Safari scrapbook</h2><p>' + (items.length ? items.length + ' photos. Press <span class="btn bB">B</span> to go back.' : 'No photos yet. Press <span class="btn bB">B</span> to go back and take some!') + '</p><div class="grid">' +
    items.map((p) => '<figure><img alt="' + esc(NAMES[p.kind] || 'Photo') + '" src="' + (String(p.img).startsWith('data:image/jpeg') ? p.img : '') + '"><figcaption><span>' + esc(NAMES[p.kind] || 'Photo') + '</span><b>' + '★'.repeat(Math.max(0, Math.min(3, p.stars | 0))) + '</b></figcaption></figure>').join('') + '</div>';
}
let bookOpen = false;
function toggleBook(open) { bookOpen = open; $('book').classList.toggle('hidden', !open); if (open) renderBook(); }
$('book').addEventListener('click', () => toggleBook(false));

// ---- 3D world ----
let T = null; // THREE
const mats = {};
const mat = (c) => (mats[c] ||= new T.MeshLambertMaterial({ color: c }));
const flat = (c) => (mats['b' + c] ||= new T.MeshBasicMaterial({ color: c }));
let G = null; // shared geometries
function ball(parent, color, x, y, z, sx, sy = sx, sz = sx, basic = false) {
  const m = new T.Mesh(G.sphere, basic ? flat(color) : mat(color)); m.position.set(x, y, z); m.scale.set(sx, sy, sz); parent.add(m); return m;
}
function rod(parent, color, x, y, z, r, h, rx = 0, rz = 0) {
  const m = new T.Mesh(G.cyl, mat(color)); m.position.set(x, y, z); m.scale.set(r, h, r); m.rotation.set(rx, 0, rz); parent.add(m); return m;
}
function face(parent, y, z, spread, r, opts = {}) {
  const eyes = [];
  for (const d of [-1, 1]) {
    if (opts.patch) ball(parent, opts.patch, d * spread, y, z - 0.01, r * 1.9, r * 2.2, r * 1.2);
    const e = new T.Group(); e.position.set(d * spread, y, z); parent.add(e);
    ball(e, '#2d2433', 0, 0, 0, r, r, r * 0.6, true);
    ball(e, '#ffffff', r * 0.35, r * 0.35, r * 0.45, r * 0.32, r * 0.32, r * 0.2, true);
    eyes.push(e);
    if (!opts.noBlush) ball(parent, '#ff9fb2', d * spread * 1.45, y - r * 2.2, z - r * 0.4, r * 1.3, r * 0.75, r * 0.4, true);
  }
  return eyes;
}
const BUILD = {
  1(g) { // capybara with an orange on its head
    const c = '#b98a5e', d = '#a87c55';
    ball(g, c, 0, 0.42, -0.05, 0.42, 0.33, 0.55);
    ball(g, '#c49468', 0, 0.62, 0.42, 0.27, 0.25, 0.32);
    ball(g, d, 0, 0.58, 0.68, 0.15, 0.13, 0.12);
    ball(g, d, -0.17, 0.85, 0.38, 0.07); ball(g, d, 0.17, 0.85, 0.38, 0.07);
    ball(g, '#ff9f43', 0, 0.93, 0.4, 0.1); ball(g, '#5aa55a', 0.03, 1.03, 0.4, 0.04, 0.02, 0.05);
    for (const [x, z] of [[-0.22, 0.25], [0.22, 0.25], [-0.22, -0.3], [0.22, -0.3]]) rod(g, d, x, 0.1, z, 0.07, 0.2);
    return face(g, 0.7, 0.66, 0.11, 0.045);
  },
  2(g) { // otter holding a pebble
    const c = '#8a5f3c';
    ball(g, c, 0, 0.42, 0, 0.24, 0.42, 0.22); ball(g, '#e8cfa6', 0, 0.42, 0.1, 0.17, 0.33, 0.14);
    ball(g, c, 0, 0.92, 0.02, 0.2); ball(g, '#e8cfa6', 0, 0.87, 0.16, 0.12, 0.09, 0.08);
    ball(g, '#3a2618', 0, 0.9, 0.23, 0.035);
    ball(g, '#7a5233', -0.15, 1.07, 0, 0.05); ball(g, '#7a5233', 0.15, 1.07, 0, 0.05);
    ball(g, '#9aa3b5', 0, 0.56, 0.24, 0.08, 0.06, 0.06); ball(g, c, -0.09, 0.56, 0.22, 0.06); ball(g, c, 0.09, 0.56, 0.22, 0.06);
    rod(g, '#7a5233', 0, 0.08, -0.3, 0.08, 0.45, Math.PI / 2.4);
    return face(g, 0.97, 0.17, 0.075, 0.035);
  },
  3(g) { // penguin
    ball(g, '#2f3340', 0, 0.48, 0, 0.32, 0.48, 0.29); ball(g, '#fdfdfd', 0, 0.45, 0.1, 0.24, 0.4, 0.22);
    ball(g, '#2f3340', -0.3, 0.5, 0, 0.06, 0.24, 0.12).rotation.z = 0.3; ball(g, '#2f3340', 0.3, 0.5, 0, 0.06, 0.24, 0.12).rotation.z = -0.3;
    const beak = new T.Mesh(G.cone, mat('#ffa53d')); beak.position.set(0, 0.72, 0.31); beak.rotation.x = Math.PI / 2; beak.scale.set(0.05, 0.1, 0.05); g.add(beak);
    ball(g, '#ffa53d', -0.1, 0.02, 0.1, 0.08, 0.03, 0.12); ball(g, '#ffa53d', 0.1, 0.02, 0.1, 0.08, 0.03, 0.12);
    return face(g, 0.8, 0.27, 0.085, 0.04);
  },
  4(g) { // bunny
    const c = '#f6f1ee';
    ball(g, c, 0, 0.3, -0.05, 0.3, 0.28, 0.34); ball(g, c, 0, 0.62, 0.15, 0.22);
    for (const d of [-1, 1]) { const e = ball(g, c, d * 0.08, 0.95, 0.08, 0.06, 0.22, 0.04); e.rotation.z = -d * 0.15; ball(g, '#ffc2cf', d * 0.08, 0.95, 0.11, 0.03, 0.16, 0.02).rotation.z = -d * 0.15; }
    ball(g, '#ffffff', 0, 0.32, -0.4, 0.09); ball(g, '#ff8fa6', 0, 0.6, 0.37, 0.025);
    return face(g, 0.68, 0.33, 0.085, 0.035);
  },
  5(g) { // meerkat in its burrow
    const mound = new T.Mesh(G.sphere, mat('#d9b98c')); mound.scale.set(0.5, 0.12, 0.5); g.add(mound);
    const hole = new T.Mesh(G.circle, flat('#6e5038')); hole.rotation.x = -Math.PI / 2; hole.position.y = 0.121; hole.scale.set(0.24, 0.24, 1); g.add(hole);
    const r = new T.Group(); r.name = 'riser'; g.add(r);
    const c = '#d9b27c';
    ball(r, c, 0, 0.42, 0, 0.14, 0.38, 0.13); ball(r, '#f2dcb3', 0, 0.42, 0.06, 0.09, 0.28, 0.08);
    ball(r, c, 0, 0.88, 0.02, 0.14); ball(r, '#e8c896', 0, 0.84, 0.13, 0.07, 0.06, 0.06);
    ball(r, '#c79e68', -0.1, 0.55, 0.08, 0.035, 0.1, 0.035); ball(r, '#c79e68', 0.1, 0.55, 0.08, 0.035, 0.1, 0.035);
    return face(r, 0.9, 0.13, 0.06, 0.028, { patch: '#b88a5a' });
  },
  6(g) { // baby elephant
    const c = '#b7b4c9', d = '#a9a6bd';
    ball(g, c, 0, 0.55, -0.1, 0.45, 0.38, 0.55);
    for (const [x, z] of [[-0.25, 0.2], [0.25, 0.2], [-0.25, -0.35], [0.25, -0.35]]) rod(g, d, x, 0.17, z, 0.12, 0.34);
    ball(g, '#bdbad0', 0, 0.82, 0.42, 0.34);
    for (const s of [-1, 1]) { ball(g, d, s * 0.36, 0.86, 0.34, 0.06, 0.28, 0.24); ball(g, '#f3c6d3', s * 0.38, 0.86, 0.36, 0.03, 0.2, 0.17); }
    rod(g, '#bdbad0', 0, 0.62, 0.74, 0.07, 0.3, -0.35); rod(g, '#bdbad0', 0, 0.45, 0.82, 0.06, 0.18, 0.2);
    return face(g, 0.9, 0.73, 0.13, 0.045);
  },
  7(g) { // panda
    const w = '#fbfbfb', k = '#2f3036';
    ball(g, w, 0, 0.4, 0, 0.38, 0.38, 0.34); ball(g, k, 0, 0.42, 0, 0.4, 0.13, 0.36);
    ball(g, k, -0.3, 0.38, 0.2, 0.1, 0.16, 0.1); ball(g, k, 0.3, 0.38, 0.2, 0.1, 0.16, 0.1);
    ball(g, k, -0.18, 0.08, 0.15, 0.11, 0.08, 0.13); ball(g, k, 0.18, 0.08, 0.15, 0.11, 0.08, 0.13);
    ball(g, w, 0, 0.86, 0.06, 0.28); ball(g, k, -0.19, 1.08, 0.02, 0.08); ball(g, k, 0.19, 1.08, 0.02, 0.08);
    ball(g, k, 0, 0.8, 0.32, 0.035);
    rod(g, '#7fbf6a', 0.22, 0.5, 0.28, 0.025, 0.4, 0.3);
    return face(g, 0.9, 0.3, 0.1, 0.035, { patch: k });
  },
};
function makeHeartTex() {
  const c = document.createElement('canvas'); c.width = 64; c.height = 64; const x = c.getContext('2d');
  x.fillStyle = '#ff7a8a'; x.beginPath(); x.moveTo(32, 56); x.bezierCurveTo(-8, 26, 14, 0, 32, 18); x.bezierCurveTo(50, 0, 72, 26, 32, 56); x.fill();
  return new T.CanvasTexture(c);
}
function makeStarsTex(n) {
  const c = document.createElement('canvas'); c.width = 128; c.height = 64; const x = c.getContext('2d');
  x.font = '600 34px Fredoka, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillStyle = 'rgba(59,47,74,.35)'; x.fillText('★★★', 65, 34); x.fillStyle = '#ffc93c'; x.fillText('★'.repeat(n), 64 - (3 - n) * 17, 32);
  return new T.CanvasTexture(c);
}
let player = null, animals = [], hearts = [], starTex = [], builtLevel = -1, cloudGroup = null;
function buildPlayer() {
  const g = new T.Group();
  const body = ball(g, '#ffb86b', 0, 0.62, 0, 0.3, 0.34, 0.26);
  ball(g, '#fff1d6', 0, 0.6, 0.12, 0.2, 0.24, 0.16);
  const head = new T.Group(); head.position.y = 1.08; g.add(head);
  ball(head, '#ffd9b8', 0, 0, 0, 0.27);
  ball(head, '#7a4e32', 0, 0.06, -0.05, 0.28, 0.24, 0.27);
  rod(head, '#e9d7a5', 0, 0.2, 0, 0.36, 0.035); rod(head, '#e9d7a5', 0, 0.3, 0, 0.2, 0.16);
  rod(head, '#ff7a8a', 0, 0.25, 0, 0.205, 0.04);
  face(head, 0.0, 0.24, 0.1, 0.04);
  const cam = new T.Mesh(G.box, mat('#3b2f4a')); cam.scale.set(0.2, 0.13, 0.09); cam.position.set(0, 0.68, 0.27); g.add(cam);
  rod(g, '#5a5070', 0, 0.68, 0.33, 0.045, 0.06, Math.PI / 2);
  const legs = [];
  for (const d of [-1, 1]) { const leg = new T.Group(); leg.position.set(d * 0.12, 0.32, 0); g.add(leg); rod(leg, '#6b5b95', 0, -0.14, 0, 0.08, 0.28); ball(leg, '#5a4a40', 0, -0.29, 0.04, 0.09, 0.06, 0.12); legs.push(leg); }
  const arms = [];
  for (const d of [-1, 1]) { const arm = new T.Group(); arm.position.set(d * 0.3, 0.78, 0); g.add(arm); ball(arm, '#ffb86b', 0, -0.12, 0, 0.08, 0.15, 0.08); arms.push(arm); }
  const shadow = new T.Mesh(G.circle, new T.MeshBasicMaterial({ color: '#4a6a3a', transparent: true, opacity: 0.18, depthWrite: false })); shadow.rotation.x = -Math.PI / 2; shadow.position.y = 0.01; shadow.scale.set(0.4, 0.4, 1); g.add(shadow);
  g.userData = { legs, arms, head, body, phase: 0 };
  scene.add(g);
  return g;
}
function buildWorld() {
  scene = new T.Scene();
  scene.background = new T.Color('#bfe6ff');
  scene.fog = new T.Fog('#d6efff', 40, 95);
  camera = new T.PerspectiveCamera(60, W / H, 0.1, 200);
  scene.add(new T.HemisphereLight('#ffffff', '#8fbf7f', 0.72));
  const sun = new T.DirectionalLight('#fff1d0', 0.5); sun.position.set(12, 25, 6); scene.add(sun);
  G = { sphere: new T.SphereGeometry(1, 16, 12), cyl: new T.CylinderGeometry(1, 1, 1, 12), cone: new T.ConeGeometry(1, 1, 10), box: new T.BoxGeometry(1, 1, 1), circle: new T.CircleGeometry(1, 28) };
  const ground = new T.Mesh(new T.CircleGeometry(90, 48), mat('#a8d98a')); ground.rotation.x = -Math.PI / 2; scene.add(ground);
  const R = rng(7);
  for (let i = 0; i < 40; i++) { const a = R() * Math.PI * 2, d = 6 + R() * 26; const p = new T.Mesh(G.circle, mat(R() > 0.5 ? '#9fd382' : '#b4e09a')); p.rotation.x = -Math.PI / 2; p.position.set(Math.sin(a) * d, 0.005, Math.cos(a) * d); const s = 1.5 + R() * 3; p.scale.set(s, s * 0.6, 1); scene.add(p); }
  // Hills around the edge, beyond where she can walk.
  for (let i = 0; i < 26; i++) { const a = (i / 26) * Math.PI * 2 + R() * 0.2, d = 46 + R() * 10; const h = ball(scene, i % 2 ? '#a9d69b' : '#b8dcc0', Math.sin(a) * d, -2, Math.cos(a) * d, 9 + R() * 6, 5 + R() * 5, 9 + R() * 6); h.renderOrder = -1; }
  // Fence of soft bushes at the walkable edge (radius 30).
  for (let i = 0; i < 48; i++) { const a = (i / 48) * Math.PI * 2, d = 31 + R() * 1.5; ball(scene, i % 3 ? '#8dca7d' : '#9ad68a', Math.sin(a) * d, 0.4, Math.cos(a) * d, 1.1 + R() * 0.6, 0.8 + R() * 0.4, 1.1 + R() * 0.6); }
  // Flowers.
  const fl = new T.InstancedMesh(G.sphere, new T.MeshLambertMaterial({ color: '#ffffff' }), 160);
  const m4 = new T.Matrix4(), col = new T.Color();
  for (let i = 0; i < 160; i++) { const a = R() * Math.PI * 2, d = 2 + R() * 27; const x = Math.sin(a) * d, z = Math.cos(a) * d; m4.makeScale(0.06, 0.035, 0.06).setPosition(x, 0.05, z); fl.setMatrixAt(i, m4); fl.setColorAt(i, col.set(['#ff9eb5', '#fff3a8', '#ffffff', '#c9b6ff'][(R() * 4) | 0])); }
  scene.add(fl);
  // Clouds and sun.
  cloudGroup = new T.Group(); scene.add(cloudGroup);
  for (let i = 0; i < 9; i++) { const a = (i / 9) * Math.PI * 2, d = 60; const c = new T.Group(); c.position.set(Math.sin(a) * d, 18 + R() * 8, Math.cos(a) * d); for (let k = 0; k < 5; k++) ball(c, '#ffffff', (k - 2) * 2.2, R() * 1.5, R() * 1.5, 2.4 + R(), 1.6 + R() * 0.6, 2 + R(), true); cloudGroup.add(c); }
  ball(scene, '#ffe08a', 30, 40, 55, 4, 4, 4, true);
  // Obstacles from Blood: the pond, trees and rocks.
  const n = st[L.OB_COUNT] | 0;
  for (let o = 0; o < n; o++) {
    const kind = OB(o, 0), x = OB(o, 1), z = OB(o, 2), r = OB(o, 3);
    if (kind === L.OB_POND) {
      const sand = new T.Mesh(G.circle, mat('#f2e2b5')); sand.rotation.x = -Math.PI / 2; sand.position.set(x, 0.01, z); sand.scale.set(r + 0.7, r + 0.7, 1); scene.add(sand);
      const water = new T.Mesh(G.circle, new T.MeshLambertMaterial({ color: '#5fb8e6' })); water.rotation.x = -Math.PI / 2; water.position.set(x, 0.02, z); water.scale.set(r, r, 1); scene.add(water);
      ball(scene, '#cfe8a6', x, -0.05, z, 2.3, 0.3, 2.3);
      for (let k = 0; k < 4; k++) { const a = k * 1.7 + 0.4; const lily = new T.Mesh(G.circle, mat('#7cc47a')); lily.rotation.x = -Math.PI / 2; lily.position.set(x + Math.sin(a) * (r - 1.2), 0.03, z + Math.cos(a) * (r - 1.2)); lily.scale.set(0.45, 0.45, 1); scene.add(lily); }
    } else if (kind === L.OB_TREE) {
      const t = new T.Group(); t.position.set(x, 0, z); scene.add(t);
      rod(t, '#b08968', 0, 1.3, 0, 0.18, 2.6);
      const green = o % 2 ? '#86c97a' : '#9ed28b';
      ball(t, green, 0, 2.85, 0, 2.2, 0.55, 2.0); ball(t, green, -0.9, 3.15, 0.3, 1.2, 0.45, 1.1); ball(t, green, 0.8, 3.1, -0.4, 1.3, 0.45, 1.1);
      const sh = new T.Mesh(G.circle, new T.MeshBasicMaterial({ color: '#4a6a3a', transparent: true, opacity: 0.15, depthWrite: false })); sh.rotation.x = -Math.PI / 2; sh.position.y = 0.012; sh.scale.set(2, 2, 1); t.add(sh);
    } else if (kind === L.OB_ROCK) {
      const rock = new T.Mesh(new T.DodecahedronGeometry(1, 0), mat('#c9c3d6')); rock.position.set(x, r * 0.45, z); rock.scale.set(r, r * 0.75, r); rock.rotation.y = o; scene.add(rock);
    }
  }
  player = buildPlayer();
  const ht = makeHeartTex();
  for (let i = 0; i < 12; i++) { const s = new T.Sprite(new T.SpriteMaterial({ map: ht, transparent: true, depthWrite: false })); s.visible = false; scene.add(s); hearts.push(s); }
  for (let n2 = 0; n2 <= 3; n2++) starTex.push(makeStarsTex(n2));
}
function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
function buildAnimals() {
  for (const a of animals) if (a) { scene.remove(a.g); scene.remove(a.stars); }
  animals = [];
  for (let i = 0; i < L.MAX_A; i++) {
    if (A(i, L.F_ACTIVE) < 0.5) { animals.push(null); continue; }
    const kind = A(i, L.F_KIND), g = new T.Group();
    const eyes = (BUILD[kind] || BUILD[1])(g);
    if (kind !== 5) { const sh = new T.Mesh(G.circle, new T.MeshBasicMaterial({ color: '#4a6a3a', transparent: true, opacity: 0.18, depthWrite: false })); sh.rotation.x = -Math.PI / 2; sh.position.y = 0.01; sh.scale.set(0.5, 0.5, 1); g.add(sh); }
    const s = A(i, L.F_SIZE); g.scale.set(s, s, s);
    g.position.set(A(i, L.F_X), 0, A(i, L.F_Z));
    const stars = new T.Sprite(new T.SpriteMaterial({ map: starTex[0], transparent: true, depthWrite: false })); stars.scale.set(0.9, 0.45, 1); stars.visible = false; scene.add(stars);
    scene.add(g);
    animals.push({ g, eyes, kind, stars, rise: A(i, L.F_UP), riser: g.getObjectByName('riser'), shownStars: -1 });
  }
  builtLevel = level();
}
function updateWorld(dt, now) {
  if (builtLevel !== level() || st[L.TIME] < 0.02) buildAnimals();
  // Player.
  const u = player.userData, mv = st[L.PMOVE];
  player.position.set(st[L.PX], 0, st[L.PZ]);
  player.rotation.y = st[L.PHEAD];
  u.phase += dt * (4 + 7 * mv) * (mv > 0.05 ? 1 : 0);
  const swing = Math.sin(u.phase) * 0.7 * mv;
  u.legs[0].rotation.x = swing; u.legs[1].rotation.x = -swing; u.arms[0].rotation.x = -swing * 0.8; u.arms[1].rotation.x = swing * 0.8;
  u.body.position.y = 0.62 + Math.abs(Math.sin(u.phase)) * 0.04 * mv;
  // Raise the camera to her face while aiming.
  const aim = level() >= 3 ? st[L.ZOOM] : 0;
  u.arms[0].rotation.x -= aim * 1.2; u.arms[1].rotation.x -= aim * 1.2;
  stepT += dt * mv * 2.2; if (stepT > 1) { stepT = 0; tone(220 + Math.random() * 40, 0.03, 'sine', 0.015); }
  // Animals.
  let h = 0;
  for (let i = 0; i < animals.length; i++) {
    const a = animals[i]; if (!a) continue;
    const happy = A(i, L.F_HAPPY), t = A(i, L.F_WIGGLE), s = A(i, L.F_SIZE);
    const toP = Math.atan2(st[L.PX] - A(i, L.F_X), st[L.PZ] - A(i, L.F_Z));
    a.g.rotation.y += ((((toP - a.g.rotation.y + Math.PI) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2) - Math.PI) * Math.min(dt * 2, 1);
    const hop = happy > 0 ? Math.abs(Math.sin(t * 9)) * 0.25 * s : 0;
    const breathe = 1 + Math.sin(t * 2.2) * 0.02;
    if (a.riser) { a.rise += (A(i, L.F_UP) - a.rise) * Math.min(dt * 8, 1); a.riser.position.y = -0.95 * (1 - a.rise) + hop / s; a.riser.visible = a.rise > 0.05; }
    else { a.g.position.y = hop; a.g.scale.set(s, s * breathe, s); }
    a.g.rotation.z = happy > 0 ? Math.sin(t * 9) * 0.08 : 0;
    for (const e of a.eyes) e.scale.y = happy > 0 ? 0.25 : (Math.sin(t * 1.3 + i) > 0.985 ? 0.2 : 1);
    if (happy > 0) for (let k = 0; k < 3 && h < hearts.length; k++, h++) {
      const p = (2.6 - happy + k * 0.4) % 1.6; const hs = hearts[h];
      hs.visible = true; hs.position.set(A(i, L.F_X) + (k - 1) * 0.3 * s, s * (1.2 + p * 0.8), A(i, L.F_Z)); const sc = 0.25 * Math.max(s, 0.7); hs.scale.set(sc, sc, 1); hs.material.opacity = Math.max(0, 1 - p / 1.6);
    }
    const n = A(i, L.F_DONE) > 0.5 ? A(i, L.F_STARS) | 0 : 0;
    a.stars.visible = n > 0 && (!a.riser || a.rise > 0.5);
    if (n !== a.shownStars) { a.stars.material.map = starTex[n]; a.stars.material.needsUpdate = true; a.shownStars = n; }
    a.stars.position.set(A(i, L.F_X), s * 1.35 + 0.2, A(i, L.F_Z));
  }
  for (; h < hearts.length; h++) hearts[h].visible = false;
  cloudGroup.rotation.y += dt * 0.004;
  // Camera from Blood.
  camera.position.set(st[L.EYE_X], st[L.EYE_Y], st[L.EYE_Z]);
  camera.lookAt(st[L.LOOK_X], st[L.LOOK_Y], st[L.LOOK_Z]);
  if (Math.abs(camera.fov - st[L.FOV]) > 0.01 || camera.aspect !== W / H) { camera.fov = st[L.FOV]; camera.aspect = W / H; camera.updateProjectionMatrix(); }
  // Hide the explorer when the camera is right at her shoulder and zoomed in.
  player.visible = aim < 0.85;
  renderer.render(scene, camera);
}

// ---- HUD ----
function rounded(c, x, y, w, h, r) { c.beginPath(); c.roundRect ? c.roundRect(x, y, w, h, r) : c.rect(x, y, w, h); }
function circle(c, x, y, r, fill) { c.beginPath(); c.arc(x, y, Math.max(r, 0.1), 0, Math.PI * 2); c.fillStyle = fill; c.fill(); }
function drawViewfinder(c) {
  const lv = level(); const tc = st[L.TARGET_CENTER]; const focus = st[L.FOCUS];
  const near = st[L.TARGET] >= 0 && tc < 0.4;
  const col = lv >= 4 ? (focus >= 0.95 ? '#7fe0a8' : near ? '#ffe28a' : '#ffffff') : near ? '#ffe28a' : '#ffffff';
  const [x0, y0, fw, fh] = frameRect(), k = Math.min(fw, fh) * 0.08;
  const aim = lv >= 3 ? st[L.ZOOM] : 0;
  if (aim > 0.05) { // a soft lens vignette while aiming
    const g = c.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.max(W, H) * 0.7);
    g.addColorStop(0, 'rgba(40,30,60,0)'); g.addColorStop(1, 'rgba(40,30,60,' + (0.45 * aim).toFixed(2) + ')'); c.fillStyle = g; c.fillRect(0, 0, W, H);
  }
  c.strokeStyle = col; c.lineWidth = 4; c.lineCap = 'round'; c.shadowColor = 'rgba(40,30,60,.35)'; c.shadowBlur = 6;
  c.globalAlpha = 0.55 + 0.45 * Math.max(aim, lv === 1 || lv === 2 ? 0.6 : 0.3);
  for (const [x, y, dx, dy] of [[x0, y0, 1, 1], [x0 + fw, y0, -1, 1], [x0, y0 + fh, 1, -1], [x0 + fw, y0 + fh, -1, -1]]) { c.beginPath(); c.moveTo(x + dx * k, y); c.lineTo(x, y); c.lineTo(x, y + dy * k); c.stroke(); }
  c.globalAlpha = 1;
  const r = Math.min(W, H) * 0.055;
  c.lineWidth = 2.5; c.beginPath(); c.arc(W / 2, H / 2, r, 0, Math.PI * 2); c.stroke();
  c.beginPath(); c.moveTo(W / 2 - 7, H / 2); c.lineTo(W / 2 + 7, H / 2); c.moveTo(W / 2, H / 2 - 7); c.lineTo(W / 2, H / 2 + 7); c.stroke();
  if (lv >= 4 && focus > 0.01) { c.lineWidth = 6; c.strokeStyle = focus >= 0.95 ? '#7fe0a8' : '#ffe28a'; c.beginPath(); c.arc(W / 2, H / 2, r + 7, -Math.PI / 2, -Math.PI / 2 + focus * Math.PI * 2); c.stroke(); }
  c.shadowBlur = 0;
  if (lv >= 3) { c.font = '600 15px Fredoka, sans-serif'; c.fillStyle = '#fff'; c.textAlign = 'right'; c.fillText((60 / st[L.FOV]).toFixed(1) + '×', x0 + fw - 8, y0 + 22); }
}
const tmpV = { x: 0, y: 0, z: 0 };
function drawArrows(c, now) {
  // Soft arrows at the screen's edge toward friends still waiting for a photo.
  for (let i = 0; i < animals.length; i++) {
    if (!animals[i] || A(i, L.F_DONE) > 0.5 || A(i, L.F_VISIBLE) < 0.5) continue;
    const pop = A(i, L.F_KIND) === 5;
    if (st[L.IDLE] < 2.5 && !pop) continue;
    const v = new T.Vector3(A(i, L.F_X), A(i, L.F_SIZE) * 0.55, A(i, L.F_Z)).project(camera);
    let x = v.x, y = -v.y; const behind = v.z > 1;
    if (behind) { x = -x; y = -y; if (Math.abs(x) < 0.01 && Math.abs(y) < 0.01) x = 1; }
    if (!behind && Math.abs(x) < 0.9 && Math.abs(y) < 0.9) continue;
    const ang = Math.atan2(y * H, x * W);
    const ax = W / 2 + Math.cos(ang) * W * 0.44, ay = H / 2 + Math.sin(ang) * H * 0.38;
    c.save(); c.translate(ax, ay); c.rotate(ang); c.globalAlpha = 0.65 + 0.35 * Math.sin(now / 250);
    c.beginPath(); c.moveTo(18, 0); c.lineTo(-10, -13); c.lineTo(-4, 0); c.lineTo(-10, 13); c.closePath(); c.fillStyle = pop ? '#ff7a8a' : '#ffffff'; c.shadowColor = 'rgba(40,30,60,.35)'; c.shadowBlur = 6; c.fill();
    c.restore();
  }
}
function drawGauges(c) {
  // Live picture of what the hands are doing: both sticks, both triggers.
  const lv = st ? level() : 1; const pad = 12;
  const R0 = Math.min(27, H * 0.06), y = H - Math.max(12, 10) - R0 - 22, panelW = R0 * 7.2, x0 = W - panelW - 18;
  c.fillStyle = 'rgba(59,47,74,.42)'; rounded(c, x0 - pad, y - R0 - pad - 16, panelW + pad * 2, R0 * 2 + pad * 2 + 30, 18); c.fill();
  c.font = '500 12px Fredoka, sans-serif'; c.textAlign = 'center'; c.fillStyle = '#fff';
  for (const [cx, label, ax, ay, live] of [[x0 + R0, 'Walk', raw.lx, raw.ly, lv >= 2], [x0 + R0 * 3.3, 'Look', raw.rx, raw.ry, true]]) {
    c.strokeStyle = 'rgba(255,255,255,.6)'; c.lineWidth = 2; c.beginPath(); c.arc(cx, y, R0, 0, Math.PI * 2); c.stroke();
    circle(c, cx + ax * R0 * 0.8, y + ay * R0 * 0.8, R0 * 0.32, live ? '#7fe0a8' : 'rgba(255,255,255,.35)');
    c.fillStyle = '#fff'; c.fillText(label, cx, y - R0 - 6);
  }
  for (const [bx, label, v, live, band] of [[x0 + R0 * 5.1, 'LT', raw.lt, lv >= 3, false], [x0 + R0 * 6.3, 'RT', raw.rt, lv >= 4, lv >= 4]]) {
    const bw = R0 * 0.55, bh = R0 * 2, by = y - R0;
    c.fillStyle = 'rgba(255,255,255,.18)'; rounded(c, bx - bw / 2, by, bw, bh, 8); c.fill();
    if (band) { c.fillStyle = 'rgba(127,224,168,.35)'; c.fillRect(bx - bw / 2, by + bh * (1 - 0.86), bw, bh * (0.86 - 0.12)); c.fillStyle = 'rgba(255,122,138,.55)'; c.fillRect(bx - bw / 2, by, bw, bh * 0.1); }
    c.fillStyle = live ? '#ffe28a' : 'rgba(255,255,255,.4)'; rounded(c, bx - bw / 2, by + bh * (1 - v), bw, bh * v, 8); c.fill();
    c.fillStyle = '#fff'; c.fillText(label, bx, by - 6); c.fillText(Math.round(v * 100) + '%', bx, by + bh + 14);
  }
}
let toastT = 0;
function showToast(html) { const t = $('toast'); t.innerHTML = html; t.classList.remove('hidden'); t.style.opacity = 1; toastT = 2.2; }

// ---- Cards ----
let shownPhase = -1, shownLevel = -1;
function card(html) { const c = $('card'); if (html === null) { c.classList.add('hidden'); return; } c.innerHTML = html; c.classList.remove('hidden'); }
function updateCards() {
  const ph = st[L.PHASE], lv = level();
  if (ph === shownPhase && lv === shownLevel) return;
  shownPhase = ph; shownLevel = lv;
  if (ph !== PH.PLAY) { toastT = 0; $('toast').classList.add('hidden'); }
  const padNote = lastPad ? '' : '<p class="small">No controller yet: tap the screen once, then press any button on the controller. You can also tap Start. Keyboard: WASD walk, arrows look, Q zoom, F half-pull, Space snap, Enter is A.</p>';
  const sound = actx && actx.state === 'running' ? '' : '<p class="small">Tap the screen once to turn on sound.</p>';
  if (ph === PH.INTRO) {
    const d = LEVELS[lv];
    card('<h2>' + d.title + '</h2><div class="steps">' + d.steps.map((s) => '<div>' + s + '</div>').join('') + '</div><p>' + d.note + '</p>' + padNote + sound + '<div class="go"><span class="btn bA">A</span> Start</div>');
  } else if (ph === PH.CLEAR) {
    sfx.clear();
    card('<h2>Level ' + lv + ' done!</h2><p>Every friend got their picture taken. ' + (st[L.TOTAL_STARS] | 0) + ' stars so far.</p><p><span class="btn bY">Y</span> open the scrapbook anytime</p><div class="go"><span class="btn bA">A</span> ' + (lv >= 5 ? 'Finish' : 'Next level') + '</div>');
  } else if (ph === PH.FINISHED) {
    card('<h1>You’re a safari photographer!</h1><p>You looked, walked, zoomed, focused and snapped your way through every level, with ' + (st[L.TOTAL_STARS] | 0) + ' stars.</p><p><span class="btn bY">Y</span> see the scrapbook</p><div class="go"><span class="btn bA">A</span> Play again</div>');
  } else card(null);
  $('goal').classList.toggle('hidden', ph !== PH.PLAY);
  if (LEVELS[lv]) $('goaltext').textContent = LEVELS[lv].goal;
}
function updateGoal() {
  const pics = []; for (let i = 0; i < L.MAX_A; i++) if (A(i, L.F_ACTIVE) > 0.5) pics.push(A(i, L.F_DONE) > 0.5);
  const html = pics.map((g) => '<span class="' + (g ? 'got' : '') + '">' + (g ? '✓' : '') + '</span>').join('');
  if ($('pics').innerHTML !== html) $('pics').innerHTML = html;
}
let lastHint = -1;
function updateHint() {
  const h = st[L.HINT] | 0; if (h === lastHint) return; lastHint = h;
  const el = $('hint'); if (h && HINTS[h]) { el.textContent = HINTS[h]; el.classList.remove('hidden'); } else el.classList.add('hidden');
}
let diagOpen = STANDALONE, fps = 60;
function updateDiag() {
  const el = $('diag'); el.classList.toggle('hidden', !diagOpen); if (!diagOpen) return;
  el.innerHTML = '<b>Check</b> (build ' + BUILD_ID + ', ' + (STANDALONE ? 'Home Screen app' : 'browser') + ')<br>' + esc(diag.wasm) + '<br>3D: ' + esc(diag.gl) + ' · ' + Math.round(fps) + ' fps<br>Gamepad API: ' + (diag.gamepadApi ? (padBlocked ? 'blocked' : 'yes') : 'missing') + '<br>Controller: ' + esc(diag.pad) + '<br>Pads: ' + esc(diag.slots || '-') + ' · connect events ' + padEvents.connected + ' · taps ' + padEvents.touched + '<br>Buttons held: ' + esc(diag.held || '-') + '<br>Analog RT seen: ' + (diag.analog ? 'yes' : 'not yet') + (st && st[L.DIGITAL_MODE] > 0.5 ? ' (auto focus on)' : '') + '<br>Rumble: ' + esc(diag.rumble) + '<br>Sound: ' + (actx && actx.state === 'running' ? 'on' : 'tap the screen') + '<br><span style="opacity:.75">View button or I key hides this</span>';
}

// ---- Loop ----
let last = 0, lastPhotoCount = 0, flash = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = last ? Math.min((now - last) / 1000, 0.1) : 1 / 60; last = now;
  fps += (1 / Math.max(dt, 0.001) - fps) * 0.05;
  gather();
  if (pressed('view')) diagOpen = !diagOpen;
  const y = pressed('y'), b = pressed('b');
  if (bookOpen) { if (b || y) toggleBook(false); pressed('a'); drawHud(now, dt); return; }
  if (y) { toggleBook(true); return; }
  for (const n of [1, 2, 3, 4, 5]) if (keys.has('Digit' + n) && level() !== n) { ex.safari_goto(stPtr, L.STATE_LEN, n); views(); }
  views();
  inp.fill(0);
  inp[L.IN_LX] = raw.lx; inp[L.IN_LY] = raw.ly; inp[L.IN_RX] = raw.rx; inp[L.IN_RY] = raw.ry;
  inp[L.IN_LT] = raw.lt; inp[L.IN_RT] = raw.rt; inp[L.IN_A] = raw.a; inp[L.IN_B] = raw.b;
  inp[L.IN_DT] = dt; inp[L.IN_ASPECT] = W / H;
  pressed('a');
  const ev = step();
  views();
  if (ev & L.EV_FOCUS_LOCK) { sfx.focus(); rumble('focus'); }
  if (ev & L.EV_POP) sfx.pop();
  if (ev & L.EV_BUMP) sfx.bump();
  updateWorld(dt, now);
  const lv = level();
  const blur = lv >= 4 && st[L.PHASE] === PH.PLAY && st[L.DIGITAL_MODE] < 0.5 ? (1 - st[L.FOCUS]) * 3 : 0;
  world.style.filter = blur > 0.2 ? 'blur(' + blur.toFixed(1) + 'px)' : 'none';
  if ((ev & L.EV_PHOTO) && st[L.PHOTO_COUNT] !== lastPhotoCount) {
    lastPhotoCount = st[L.PHOTO_COUNT];
    const stars = st[L.PHOTO_STARS] | 0, who = st[L.PHOTO_ANIMAL];
    const kind = who >= 0 ? A(who | 0, L.F_KIND) : 0;
    if (stars > 0) { capture(kind, stars, (st[L.PHOTO_REASON] | 0) === 4); setTimeout(sfx.happy, 120); }
    flash = 1; sfx.shutter(); rumble('photo');
    const name = kind ? NAMES[kind] : '';
    const line = stars >= 3 ? name + ' loved it!' : stars > 0 ? name + ' says hi! ' + REASONS[st[L.PHOTO_REASON] | 0] : REASONS[st[L.PHOTO_REASON] | 0];
    showToast('<div class="stars">' + '★'.repeat(stars) + '<i>' + '★'.repeat(3 - stars) + '</i></div><div>' + esc(line) + '</div>');
  }
  updateCards(); updateGoal(); updateHint();
  drawHud(now, dt);
}
function drawHud(now, dt) {
  const c = hctx; c.clearRect(0, 0, W, H);
  if (!bookOpen) drawGauges(c);
  if (st && st[L.PHASE] === PH.PLAY && !bookOpen) { drawViewfinder(c); drawArrows(c, now); }
  if (flash > 0) { c.fillStyle = 'rgba(255,255,255,' + flash + ')'; c.fillRect(0, 0, W, H); flash = Math.max(0, flash - dt * 4); }
  if (toastT > 0) { toastT -= dt; if (toastT <= 0.3) $('toast').style.opacity = Math.max(0, toastT / 0.3); if (toastT <= 0) $('toast').classList.add('hidden'); }
  updateDiag();
}
function fail(title, msg) {
  diagOpen = true;
  card('<h2>' + esc(title) + '</h2><p class="small">' + esc(msg) + '</p>');
  updateDiag();
}
async function start(saved) {
  T = window.THREE;
  if (!T) { fail('The 3D library didn’t load', 'three.min.js is missing.'); return; }
  try { await loadWasm(); }
  catch (e) { diag.wasm = 'Blood Wasm failed: ' + (e && e.message ? e.message : e); fail('The safari couldn’t load', diag.wasm); return; }
  ex.safari_init(stPtr, L.STATE_LEN, (Math.random() * 1e9) >>> 0);
  views();
  if (saved && Array.isArray(saved.st) && saved.st.length === L.STATE_LEN) st.set(saved.st);
  try {
    renderer = new T.WebGLRenderer({ canvas: world, antialias: true, powerPreference: 'high-performance', context: window.__safariGL || undefined });
    diag.gl = renderer.capabilities.isWebGL2 ? 'WebGL 2' : 'WebGL 1';
  } catch (e) { fail('3D graphics aren’t available', String(e && e.message ? e.message : e)); return; }
  resize();
  buildWorld();
  resize();
  buildAnimals();
  lastPhotoCount = st[L.PHOTO_COUNT];
  window.claude?.hot?.snapshot?.(() => ({ st: Array.from(st) }));
  requestAnimationFrame(frame);
}
resize();
window.claude?.hot?.ready ? window.claude.hot.ready(start) : start(window.claude?.hot?.data ?? {});
}
