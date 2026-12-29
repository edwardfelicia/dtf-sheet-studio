// Coherent, versioned app shell. Never delete unrelated apps or AI model caches.
const PREFIX='dtf-sheet-studio-phone-install-';
const APP_VERSION='2.2.1';
const CACHE=PREFIX+'v15-2.2.1';
const DOWNLOAD_CACHE='dtf-sheet-studio-local-download-v1';
const DOWNLOAD_PATH=new URL('__dtf-local-download/',self.registration.scope).pathname;
const DOWNLOAD_PROTOCOL='DTF_LOCAL_DOWNLOAD_V1';
const ASSETS=[
  './','./index.html','./simple.css','./src/simple-app.js','./src/engine.js',
  './src/shape-engine.js','./src/export.js','./src/storage.js','./src/reliability.js','./src/download-local.js',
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
self.addEventListener('message',event=>{
  if(event.data?.type===DOWNLOAD_PROTOCOL&&event.ports[0])event.ports[0].postMessage(DOWNLOAD_PROTOCOL);
  if(event.data?.type==='DTF_RELEASE_INFO_V1'&&event.ports[0])event.ports[0].postMessage({version:APP_VERSION});
});
async function localAttachment(request,url){
  // Never send this synthetic route to the network when controlled.
  const token=url.pathname.slice(DOWNLOAD_PATH.length);
  const missing=()=>new Response('Local file expired or unavailable. Return to DTF Layout and prepare it again.',
    {status:404,headers:{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store'}});
  if(!/^[a-f0-9]{48}$/.test(token)||!['GET','HEAD'].includes(request.method))return missing();
  try{
    const cache=await caches.open(DOWNLOAD_CACHE);
    const response=await cache.match(url.origin+url.pathname);
    const expires=Number(response?.headers.get('X-DTF-Expires'));
    if(!response||!Number.isFinite(expires)||expires<=Date.now()){
      if(response)await cache.delete(url.origin+url.pathname);
      return missing();
    }
    if(request.method==='HEAD')return new Response(null,{headers:response.headers});
    return response;
  }catch(_){return missing();}
}
async function notifyAttachment(event,url,response){
  if(event.request.method!=='GET')return;
  const token=url.pathname.slice(DOWNLOAD_PATH.length);
  if(!/^[a-f0-9]{48}$/.test(token))return;
  // A navigation download may not have a clientId. Only controlled app
  // windows in this scope receive the transient token; the UI matches it
  // against its own prepared file and never includes it in a copied report.
  const clients=await self.clients.matchAll({type:'window'});
  for(const client of clients){
    if(client.url.startsWith(self.registration.scope))
      client.postMessage({type:'DTF_ATTACHMENT_RESULT_V1',token,status:response.status});
  }
}
self.addEventListener('fetch',event=>{
  const url=new URL(event.request.url);
  if(url.origin===self.location.origin&&url.pathname.startsWith(DOWNLOAD_PATH)){
    const result=localAttachment(event.request,url);
    event.respondWith(result);
    event.waitUntil(result.then(response=>notifyAttachment(event,url,response)).catch(()=>{}));
    return;
  }
  if(event.request.method!=='GET')return;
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
