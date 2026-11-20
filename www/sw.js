// Cache semua file app supaya tetap bisa dibuka tanpa internet (di lab).
const VERSION = 'teer-mobile-v1';
const FILES = ['./', 'index.html', 'extras.css', 'extras.js', 'mobile.css', 'mobile.js', 'localdb.js', 'manifest.webmanifest',
  'vendor/chart.umd.js', 'vendor/xlsx.full.min.js', 'vendor/fonts.css',
  'vendor/fonts/dm-mono-latin-400-normal.woff2', 'vendor/fonts/dm-mono-latin-500-normal.woff2',
  'vendor/fonts/dm-sans-latin-400-normal.woff2', 'vendor/fonts/dm-sans-latin-500-normal.woff2', 'vendor/fonts/dm-sans-latin-600-normal.woff2',
  'ebentar.png', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/maskable-512.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES))); self.skipWaiting(); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
// Jaringan dulu (supaya update langsung terpakai), cache kalau offline.
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request).then(r => {
    if (r.ok) { const copy = r.clone(); caches.open(VERSION).then(c => c.put(e.request, copy)); }
    return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match('index.html'))));
});
