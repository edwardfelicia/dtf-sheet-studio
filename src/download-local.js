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
async function supportingController(note){
  if(!('caches' in globalThis)){note('attachment-cache-unavailable');return null;}
  if(!('serviceWorker' in navigator)||!navigator.serviceWorker.controller){note('attachment-worker-missing');return null;}
  const controller=navigator.serviceWorker.controller;
  return new Promise(resolve=>{
    const channel=new MessageChannel();
    const finish=value=>{clearTimeout(timer);channel.port1.close();resolve(value);};
    const fail=()=>{note('attachment-worker-unsupported');finish(null);};
    const timer=setTimeout(fail,1200);
    channel.port1.onmessage=event=>event.data===protocol?finish(controller):fail();
    try{controller.postMessage({type:protocol},[channel.port2]);}catch(_){fail();}
  });
}
export async function stageLocalDownload(blob,name,note=()=>{}){
  const controller=await supportingController(note);
  if(!controller)return null;
  const scope=(await navigator.serviceWorker.getRegistration())?.scope;
  if(!scope){note('attachment-scope-missing');return null;}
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
  if(navigator.serviceWorker.controller!==controller){note('attachment-controller-changed');await cache.delete(url);return null;}
  return {url,expires};
}
// A HEAD request verifies that the controlling worker can resolve this exact
// local attachment and its length without reading the large file into memory.
export async function probeLocalDownload(entry,bytes){
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),5000);
  try{
    const response=await fetch(entry.url,{method:'HEAD',cache:'no-store',signal:controller.signal});
    return response.ok&&Number(response.headers.get('Content-Length'))===bytes&&
      response.headers.get('Content-Disposition')?.startsWith('attachment;')?'ok':'invalid';
  }catch(_){return 'failed';}
  finally{clearTimeout(timer);}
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
