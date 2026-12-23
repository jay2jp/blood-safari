// Runs web/game.js (3D) in Node with headless WebGL + a Skia canvas for the HUD, drives it
// with keyboard input and saves screenshots. Run under xvfb-run. Usage: node harness3d.js plan.json
const fs = require('fs'), path = require('path'), vm = require('vm');
const { createCanvas, ImageData } = require('@napi-rs/canvas');
const plan = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const WEB = path.resolve(__dirname, '../web');
const W = plan.width || 1100, H = plan.height || 508;
const gl = require('gl')(W, H, { preserveDrawingBuffer: true, antialias: true });
const origTex = gl.texImage2D.bind(gl);
gl.texImage2D = function (...a) {
  if (a.length === 6 && a[5] && a[5]._c) {
    const c = a[5]._c, d = c.getContext('2d').getImageData(0, 0, c.width, c.height);
    return origTex(a[0], a[1], a[2], c.width, c.height, 0, a[3], a[4], new Uint8Array(d.data.buffer));
  }
  return origTex(...a);
};
function cls(hidden) { return { s: new Set(hidden ? ['hidden'] : []), add(c) { this.s.add(c); }, remove(c) { this.s.delete(c); }, toggle(c, on) { if (on === undefined ? !this.s.has(c) : on) this.s.add(c); else this.s.delete(c); }, contains(c) { return this.s.has(c); } }; }
function mkCanvas(w, h) { const c = createCanvas(w, h); const o = { _c: c, style: {}, addEventListener() {}, removeEventListener() {}, getContext: () => c.getContext('2d'), toDataURL: (t) => c.toDataURL(t) }; Object.defineProperty(o, 'width', { get: () => c.width, set: (v) => { c.width = v; } }); Object.defineProperty(o, 'height', { get: () => c.height, set: (v) => { c.height = v; } }); return o; }
const els = {};
try { Object.defineProperty(gl, 'canvas', { value: null, writable: true }); } catch (e) {}
function el(id) {
  if (id === 'world') { const w = { id, style: {}, width: W, height: H, clientWidth: W, clientHeight: H, addEventListener() {}, removeEventListener() {}, getContext: () => gl }; gl.canvas = w; return w; }
  if (id === 'hud') { const o = mkCanvas(W, H); o.id = id; return o; }
  return { id, innerHTML: '', textContent: '', style: {}, classList: cls(['book', 'goal', 'hint', 'toast', 'diag'].includes(id)), addEventListener() {} };
}
const winListeners = {}; let rafs = [];
const document = { getElementById: (id) => (els[id] ||= el(id)), createElement: () => mkCanvas(300, 150), createElementNS: () => mkCanvas(300, 150) };
const sandbox = { console, Math, JSON, Date, Array, Float32Array, Float64Array, Uint8Array, Uint16Array, Uint32Array, Int32Array, Int16Array, Int8Array, Uint8ClampedArray, ArrayBuffer, DataView, Set, Map, WeakMap, Promise, Object, String, Number, Symbol, Error, TypeError, RangeError, parseInt, parseFloat, isFinite, isNaN,
  setTimeout: () => 0, document, location: { href: 'https://x/' }, localStorage: { getItem: () => null, setItem() {} },
  navigator: { getGamepads: () => [], userAgent: 'node' }, performance: { now: () => 0 }, self: null,
  innerWidth: W, innerHeight: H, devicePixelRatio: 1, __safariGL: gl,
  addEventListener: (t, f) => { (winListeners[t] ||= []).push(f); }, requestAnimationFrame: (f) => rafs.push(f), cancelAnimationFrame() {},
  fetch: async (u) => { const b = fs.readFileSync(path.join(WEB, u.split('?')[0])); return { ok: true, arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) }; },
  WebAssembly };
sandbox.window = sandbox; sandbox.self = sandbox;
vm.createContext(sandbox);
function key(code, down) { for (const f of winListeners[down ? 'keydown' : 'keyup'] || []) f({ code, preventDefault() {} }); }
function stripTags(h) { return h.replace(/<span class="btn b(\w)">\w<\/span>/g, '[$1]').replace(/<\/div>/g, '\n').replace(/<\/p>/g, '\n').replace(/<\/h\d>/g, '\n').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/\n+/g, '\n').trim(); }
function wrapText(c, text, maxW) { const out = []; for (const para of text.split('\n')) { let line = ''; for (const w of para.split(' ')) { const t = line ? line + ' ' + w : w; if (c.measureText(t).width > maxW && line) { out.push(line); line = w; } else line = t; } out.push(line); } return out; }
function shot(file) {
  const px = new Uint8Array(W * H * 4); gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px);
  const flip = new Uint8ClampedArray(W * H * 4); for (let y = 0; y < H; y++) flip.set(px.subarray((H - 1 - y) * W * 4, (H - y) * W * 4), y * W * 4);
  const out = createCanvas(W, H); const c = out.getContext('2d');
  c.putImageData(new ImageData(flip, W, H), 0, 0); c.drawImage(els.hud._c, 0, 0);
  const box = (x, y, w, h, r) => { c.beginPath(); c.roundRect(x, y, w, h, r); c.fill(); };
  for (const id of ['card', 'hint', 'toast', 'goal']) {
    const e = els[id]; if (!e || e.classList.contains('hidden')) continue;
    const text = id === 'goal' ? (els.goaltext.textContent + '  ' + (els.pics.innerHTML.match(/got/g) || []).length + '/' + ((els.pics.innerHTML.match(/<span/g) || []).length)) : id === 'hint' ? e.textContent : stripTags(e.innerHTML);
    c.font = '16px sans-serif'; const maxW = id === 'card' ? Math.min(520, W - 60) : W * 0.6;
    const lines = wrapText(c, text, maxW); const lh = 22;
    const bw = Math.min(maxW, Math.max(...lines.map((l) => c.measureText(l).width))) + 36, bh = lines.length * lh + 22;
    const bx = id === 'goal' ? 16 : (W - bw) / 2, by = id === 'card' ? (H - bh) / 2 : id === 'hint' ? 16 : id === 'goal' ? H - bh - 12 : H * 0.58;
    c.fillStyle = 'rgba(255,250,240,.94)'; box(bx, by, bw, bh, 18);
    c.textAlign = id === 'goal' ? 'left' : 'center';
    lines.forEach((l, i) => { c.font = (i === 0 && id === 'card' ? 'bold 21px' : '16px') + ' sans-serif'; c.fillStyle = id === 'toast' && i === 0 ? '#f0b400' : '#3b2f4a'; c.fillText(l, id === 'goal' ? bx + 16 : W / 2, by + 27 + i * lh); });
  }
  fs.writeFileSync(file, out.toBuffer('image/png'));
}
(async () => {
  vm.runInContext(fs.readFileSync(path.join(__dirname, 'node_modules/three/build/three.min.js'), 'utf8'), sandbox, { filename: 'three.min.js' });
  if (process.env.DEBUG3D) { try { new sandbox.THREE.WebGLRenderer({ canvas: document.getElementById('world'), context: gl }); console.log('renderer ok'); } catch (e) { console.log(e.stack); } }
  vm.runInContext(fs.readFileSync(path.join(WEB, 'game.js'), 'utf8'), sandbox, { filename: 'game.js' });
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 50));
  let now = 0;
  const run = (n) => { for (let i = 0; i < n; i++) { now += 1000 / 60; const f = rafs; rafs = []; f.forEach((g) => g(now)); } };
  for (const s of plan.steps) {
    if (s.down) key(s.down, true);
    if (s.up) key(s.up, false);
    if (s.frames) run(s.frames);
    if (s.shot) { shot(s.shot); console.log('shot', s.shot); }
  }
})().catch((e) => { console.error('harness error', e); process.exit(1); });
