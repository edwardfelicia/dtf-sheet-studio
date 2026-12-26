// Cache only the lightweight public layout tool (no art is sent to servers).
const CACHE = 'dtf-sheet-studio-phone-install-v10';
const ASSETS = [
  './', './index.html', './simple.css',
  './src/simple-app.js', './src/engine.js', './src/shape-engine.js', './src/export.js',
  './src/storage.js', './src/background-utils.js', './src/background-editor.js',
  './src/bg-ai-worker.js', './src/install.js', './icon.svg',
  './icon-180.png', './icon-192.png', './icon-512.png', './manifest.webmanifest'
];
self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(ASSETS)));
  self.skipWaiting();
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys =>
    Promise.all(keys.filter(key => key !== CACHE).map(key => caches.delete(key)))));
  self.clients.claim();
});
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  event.respondWith(fetch(event.request).then(response => {
    if (response.ok && ['index.html', 'simple.css', 'simple-app.js', 'engine.js', 'shape-engine.js', 'export.js',
       'storage.js', 'background-utils.js', 'background-editor.js', 'bg-ai-worker.js',
       'install.js', 'icon.svg', 'icon-180.png', 'icon-192.png', 'icon-512.png', 'manifest.webmanifest'].some(file => url.pathname.endsWith(file))) {
      const copy = response.clone();
      caches.open(CACHE).then(cache => cache.put(event.request, copy)).catch(() => {});
    }
    return response;
  }).catch(() => caches.match(event.request)));
});
