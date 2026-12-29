// Local-only temporary attachment route. No print data is sent to a server.
export const DOWNLOAD_CACHE='dtf-sheet-studio-local-download-v1';
export const DOWNLOAD_PATH='__dtf-local-download/';
export const DOWNLOAD_TTL=60*60*1000;
export const DOWNLOAD_LIMIT=512*1024*1024;
export const LARGE_FILE_BYTES=50*1024*1024;
const protocol='DTF_LOCAL_DOWNLOAD_V1';
export function attachmentHeaders(blob,name,expires){
  if(!(blob instanceof Blob)||!blob.size||blob.size>DOWNLOAD_LIMIT)
    throw new RangeError('File exceeds local attachment storage limit.');
  if(!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,179}\.(png|zip|json)$/.test(name))
    throw new TypeError('Invalid attachment filename.');
  return {'Content-Type':'application/octet-stream','Content-Length':String(blob.size),
    'Content-Disposition':'attachment; filename="'+name+'"','Cache-Control':'no-store',
    'X-Content-Type-Options':'nosniff','Accept-Ranges':'none','X-DTF-Expires':String(expires)};
}
export async function pruneLocalDownloads(now=Date.now()){
  if(!('caches' in globalThis))return;
  const cache=await caches.open(DOWNLOAD_CACHE);
  for(const key of await cache.keys()){
    const response=await cache.match(key);
    const expires=Number(response?.headers.get('X-DTF-Expires'));
    if(!Number.isFinite(expires)||expires<=now)await cache.delete(key);
  }
}
async function supportingController(){
  if(!('serviceWorker' in navigator)||!('caches' in globalThis))return null;
  const controller=navigator.serviceWorker.controller;
  if(!controller)return null;
  return new Promise(resolve=>{
    const channel=new MessageChannel();
    const finish=value=>{clearTimeout(timer);channel.port1.close();resolve(value);};
    const timer=setTimeout(()=>finish(null),1200);
    channel.port1.onmessage=event=>finish(event.data===protocol?controller:null);
    try{controller.postMessage({type:protocol},[channel.port2]);}catch(_){finish(null);}
  });
}
export async function stageLocalDownload(blob,name){
  const controller=await supportingController();
  if(!controller)return null;
  const scope=(await navigator.serviceWorker.getRegistration())?.scope;
  if(!scope)return null;
  const token=Array.from(crypto.getRandomValues(new Uint8Array(24)),n=>n.toString(16).padStart(2,'0')).join('');
  const url=new URL(DOWNLOAD_PATH+token,scope).href;
  const expires=Date.now()+DOWNLOAD_TTL;
  const headers=attachmentHeaders(blob,name,expires);
  await pruneLocalDownloads();
  const cache=await caches.open(DOWNLOAD_CACHE);
  const write=cache.put(url,new Response(blob,{headers}));
  let timer;
  try{
    await Promise.race([write,new Promise((_,reject)=>{
      timer=setTimeout(()=>reject(new Error('Local download staging timed out.')),45000);
    })]);
  }catch(error){
    write.then(()=>cache.delete(url)).catch(()=>{});
    throw error;
  }finally{clearTimeout(timer);}
  if(navigator.serviceWorker.controller!==controller){await cache.delete(url);return null;}
  return {url,expires};
}
export async function releaseLocalDownload(entry){
  if(!entry)return;
  try{const cache=await caches.open(DOWNLOAD_CACHE);await cache.delete(entry.url);}catch(_){}
}
export function canPickFile(){
  return typeof window!=='undefined'&&window.isSecureContext&&typeof window.showSaveFilePicker==='function';
}
export async function saveWithPicker(blob,name){
  // Invoke directly from the user gesture before awaiting anything.
  const ext=name.endsWith('.zip')?'.zip':name.endsWith('.json')?'.json':'.png';
  const mime=ext==='.zip'?'application/zip':ext==='.json'?'application/json':'image/png';
  const handle=await window.showSaveFilePicker({suggestedName:name,types:[{description:'DTF file',accept:{[mime]:[ext]}}]});
  const writable=await handle.createWritable();
  try{await blob.stream().pipeTo(writable);}
  catch(error){try{await writable.abort(error);}catch(_){}throw error;}
}
