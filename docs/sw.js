// Offline cache for Snapshot Safari. Bump VERSION whenever any file below changes.
const VERSION = 'safari-v5';
const THREE_URL = 'https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js';
const FILES = ['./', 'index.html', 'game.js', 'safari.wasm', 'manifest.webmanifest',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/maskable-512.png', 'icons/apple-touch-icon.png'];
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(FILES).then(() => c.add(new Request(THREE_URL, { mode: 'cors' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
// Network first, so a new version shows up when online; the cache keeps it playable offline.
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || (new URL(e.request.url).origin !== location.origin && e.request.url !== THREE_URL)) return;
  e.respondWith(fetch(e.request).then((res) => {
    const copy = res.clone();
    caches.open(VERSION).then((c) => c.put(e.request, copy));
    return res;
  }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
