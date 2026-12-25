// Offline shell. All image assets and orders stay in IndexedDB on the device.
const CACHE='dtf-sheet-studio-shell-v2.0.0';
const ASSETS=[
  './','./index.html','./style.css','./src/app.js','./src/engine.js',
  './src/export.js','./src/storage.js','./manifest.webmanifest','./icon.svg'
];
self.addEventListener('install',event=>{
  event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(ASSETS)));
  self.skipWaiting();
});
self.addEventListener('activate',event=>{
  event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k!==CACHE).map(k=>caches.delete(k)))));
  self.clients.claim();
});
self.addEventListener('fetch',event=>{
  if(event.request.method!=='GET')return;
  const u=new URL(event.request.url);
  if(u.origin!==self.location.origin)return;
  event.respondWith(fetch(event.request).then(response=>{
    if(response.ok && ASSETS.some(path=>u.pathname.endsWith(path.slice(1)))){
      const copy=response.clone();
      caches.open(CACHE).then(cache=>cache.put(event.request,copy)).catch(()=>{});
    }
    return response;
  }).catch(()=>caches.match(event.request)));
});
