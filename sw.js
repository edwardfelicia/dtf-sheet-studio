// Coherent, versioned app shell. Never delete unrelated apps or AI model caches.
const PREFIX='dtf-sheet-studio-phone-install-';
const CACHE=PREFIX+'v13-2.1.0';
const ASSETS=[
  './','./index.html','./simple.css','./src/simple-app.js','./src/engine.js',
  './src/shape-engine.js','./src/export.js','./src/storage.js','./src/reliability.js',
  './src/background-utils.js','./src/background-editor.js','./src/bg-ai-worker.js',
  './src/install.js','./icon.svg','./icon-180.png','./icon-192.png','./icon-512.png',
  './manifest.webmanifest'
];
const urls=new Set(ASSETS.map(path=>new URL(path,self.registration.scope).href));
self.addEventListener('install',event=>{
  // Force a fresh complete snapshot. Do not activate an incomplete update.
  event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(
    [...urls].map(url=>new Request(url,{cache:'reload'})))));
  // Updates wait until existing tabs close; do not mix module versions mid-job.
});
self.addEventListener('activate',event=>{
  event.waitUntil((async()=>{
    const keys=await caches.keys();
    await Promise.all(keys.filter(key=>key.startsWith(PREFIX)&&key!==CACHE).map(key=>caches.delete(key)));
    await self.clients.claim();
  })());
});
self.addEventListener('fetch',event=>{
  if(event.request.method!=='GET')return;
  const url=new URL(event.request.url);
  if(url.protocol!=='https:'&&url.protocol!=='http:')return;
  url.search='';url.hash='';
  if(!urls.has(url.href))return;
  event.respondWith((async()=>{
    const cache=await caches.open(CACHE);
    const cached=await cache.match(url.href);
    if(cached)return cached;
    // An evicted individual asset can be fetched online; never cache errors.
    const response=await fetch(event.request);
    if(response.ok){try{await cache.put(url.href,response.clone());}catch(_){}}
    return response;
  })());
});
