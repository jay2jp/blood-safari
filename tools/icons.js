// Draws the app icons (a round capybara peeking over a camera) for the Home Screen.
const fs = require('fs'), path = require('path');
const { createCanvas } = require('@napi-rs/canvas');
const out = path.resolve(__dirname, '../web/icons'); fs.mkdirSync(out, { recursive: true });
function draw(size, maskable) {
  const c = createCanvas(size, size), x = c.getContext('2d'), s = size / 512;
  const g = x.createLinearGradient(0, 0, 0, size); g.addColorStop(0, '#9fd6ff'); g.addColorStop(0.62, '#d9f1ff'); g.addColorStop(0.625, '#a8d98a'); g.addColorStop(1, '#8cc96e');
  x.fillStyle = g; x.fillRect(0, 0, size, size);
  const k = maskable ? 0.8 : 1; x.translate(size / 2, size / 2); x.scale(k * s, k * s); x.translate(-256, -256);
  const ell = (cx, cy, rx, ry, col) => { x.beginPath(); x.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2); x.fillStyle = col; x.fill(); };
  ell(256, 300, 150, 110, '#b98a5e'); ell(256, 240, 110, 95, '#c49468'); ell(256, 280, 62, 48, '#a87c55');
  ell(176, 160, 26, 26, '#a87c55'); ell(336, 160, 26, 26, '#a87c55');
  ell(256, 140, 40, 40, '#ff9f43'); ell(270, 100, 16, 8, '#5aa55a');
  for (const d of [-1, 1]) { ell(256 + d * 48, 225, 13, 15, '#2d2433'); ell(256 + d * 48 + 5, 219, 5, 5, '#fff'); ell(256 + d * 80, 262, 18, 11, 'rgba(255,128,150,.6)'); }
  ell(240, 285, 6, 7, '#4a3527'); ell(272, 285, 6, 7, '#4a3527');
  x.fillStyle = '#3b2f4a'; x.beginPath(); x.roundRect(146, 330, 220, 130, 26); x.fill();
  x.fillStyle = '#3b2f4a'; x.beginPath(); x.roundRect(200, 310, 70, 30, 10); x.fill();
  ell(256, 395, 48, 48, '#fff'); ell(256, 395, 34, 34, '#5fb8e6'); ell(244, 383, 10, 10, '#fff');
  ell(336, 352, 10, 10, '#ff7a8a');
  return c.toBuffer('image/png');
}
for (const [name, size, mask] of [['icon-1024.png', 1024, false], ['icon-192.png', 192, false], ['icon-512.png', 512, false], ['maskable-512.png', 512, true], ['apple-touch-icon.png', 180, false]]) fs.writeFileSync(path.join(out, name), draw(size, mask));
console.log('icons written');
