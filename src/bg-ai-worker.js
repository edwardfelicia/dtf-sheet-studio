// Optional browser-only AI background remover. ISNet int8 ONNX weights are
// Apache-2.0 licensed (~47 MB); ONNX Runtime Web is MIT licensed. No uploads.
const ORT_CDN='https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/';
const MODEL_URL='https://huggingface.co/chenjindu/isnet-web/resolve/main/isnet-w8.part';
const SIDE=1024;
let runtimePromise=null,sessionPromise=null;
const report=(message)=>self.postMessage({type:'progress',message,percent:null});
async function runtime(){
  if(!runtimePromise)runtimePromise=import(ORT_CDN+'ort.wasm.min.mjs').then(ort=>{
    ort.env.wasm.wasmPaths=ORT_CDN;
    ort.env.wasm.numThreads=1;
    return ort;
  }).catch(e=>{runtimePromise=null;throw e});
  return runtimePromise;
}
const PART_LIMIT=48*1024*1024;
const MODEL_LIMIT=64*1024*1024;
async function readBounded(response,limit){
  if(!response.ok)throw Error('Model download failed: HTTP '+response.status);
  const type=response.headers.get('content-type')||'';
  if(/text\/html|application\/json/i.test(type))throw Error('Model endpoint returned an unexpected document.');
  const length=Number(response.headers.get('content-length'));
  if(length>limit)throw Error('Model part is too large.');
  if(!response.body)throw Error('Model response is empty.');
  const reader=response.body.getReader(),chunks=[];
  let total=0;
  try{
    for(;;){
      const {done,value}=await reader.read();
      if(done)break;
      total+=value.byteLength;
      if(total>limit)throw Error('Model part exceeds size limit.');
      chunks.push(value);
    }
    if(total<1024)throw Error('Model part is incomplete.');
    const data=new Uint8Array(total);
    let offset=0;
    for(const chunk of chunks){data.set(chunk,offset);offset+=chunk.byteLength;}
    return data.buffer;
  }catch(error){try{await reader.cancel();}catch(_){}throw error;}
}
async function fetchPart(i,remaining){
  const limit=Math.min(PART_LIMIT,remaining);
  const url=MODEL_URL+String(i).padStart(2,'0');
  let cache=null;
  try{if('caches' in self)cache=await caches.open('dtf-isnet-int8-v1');}catch(_){}
  if(cache){
    try{
      const saved=await cache.match(url);
      if(saved)return await readBounded(saved,limit);
    }catch(_){try{await cache.delete(url);}catch(_){}}
  }
  const controller=new AbortController();
  const timeout=setTimeout(()=>controller.abort(),120000);
  try{
    const response=await fetch(url,{credentials:'omit',referrerPolicy:'no-referrer',signal:controller.signal});
    const data=await readBounded(response,limit);
    if(cache)try{await cache.put(url,new Response(data,{headers:{'Content-Type':'application/octet-stream'}}));}catch(_){}
    return data;
  }finally{clearTimeout(timeout);}
}
async function session(ort){
  if(!sessionPromise)sessionPromise=(async()=>{
    const parts=[];
    let total=0;
    for(let i=0;i<3;i++){
      report('Downloading free 47 MB AI model: file '+(i+1)+' of 3…');
      const part=await fetchPart(i,MODEL_LIMIT-total);
      total+=part.byteLength;
      parts.push(part);
    }
    report('Preparing AI model on this device…');
    if(total>MODEL_LIMIT)throw Error('AI model exceeds total size limit.');
    const merged=new Uint8Array(total);
    let offset=0;
    for(const part of parts){merged.set(new Uint8Array(part),offset);offset+=part.byteLength;}
    const result=await ort.InferenceSession.create(merged.buffer,{
      executionProviders:['wasm'],graphOptimizationLevel:'all'
    });
    report('AI ready. Removing background…');
    return result;
  })().catch(e=>{sessionPromise=null;throw e});
  return sessionPromise;
}
function stretch(mask,w,h){
  const result=new Uint8ClampedArray(w*h);
  for(let y=0;y<h;y++){
    const v=Math.max(0,(y+.5)*SIDE/h-.5),y0=Math.floor(v),y1=Math.min(SIDE-1,y0+1),fy=v-y0;
    for(let x=0;x<w;x++){
      const u=Math.max(0,(x+.5)*SIDE/w-.5),x0=Math.floor(u),x1=Math.min(SIDE-1,x0+1),fx=u-x0;
      const a=mask[y0*SIDE+x0]*(1-fx)+mask[y0*SIDE+x1]*fx;
      const b=mask[y1*SIDE+x0]*(1-fx)+mask[y1*SIDE+x1]*fx;
      result[y*w+x]=Math.round(a*(1-fy)+b*fy);
    }
  }
  return result;
}
function cleanMask(output){
  const count=SIDE*SIDE;
  if(!output||output.length<count)throw Error('Invalid AI mask output.');
  let min=Infinity,max=-Infinity;
  for(let i=0;i<count;i++){
    const n=Number(output[i]);
    if(Number.isFinite(n)){min=Math.min(min,n);max=Math.max(max,n);}
  }
  if(!(max>min+1e-7))throw Error('AI could not identify a foreground design.');
  const a=new Uint8ClampedArray(count),scale=255/(max-min);
  for(let i=0;i<count;i++){
    const n=Number(output[i]);
    a[i]=Number.isFinite(n)?Math.max(0,Math.min(255,(n-min)*scale)):0;
  }
  return a;
}
self.onmessage=async event=>{
  const q=event.data||{};
  if(q.type!=='remove')return;
  try{
    if(!(q.rgba instanceof ArrayBuffer)||q.sourceWidth!==SIDE||q.sourceHeight!==SIDE)
      throw Error('Invalid AI input image.');
    const rgba=new Uint8ClampedArray(q.rgba);
    if(rgba.length!==SIDE*SIDE*4||q.width<=0||q.height<=0)
      throw Error('Invalid input image dimensions.');
    const ort=await runtime(),model=await session(ort);
    report('Separating design and background…');
    const size=SIDE*SIDE,tensor=new Float32Array(size*3);
    for(let i=0;i<size;i++){
      tensor[i]=rgba[i*4]/255-.5;
      tensor[size+i]=rgba[i*4+1]/255-.5;
      tensor[2*size+i]=rgba[i*4+2]/255-.5;
    }
    const res=await model.run({[model.inputNames[0]]:
      new ort.Tensor('float32',tensor,[1,3,SIDE,SIDE])});
    const alpha=stretch(cleanMask(res[model.outputNames[0]]?.data),q.width,q.height);
    self.postMessage({type:'mask',id:q.id,width:q.width,height:q.height,buffer:alpha.buffer},[alpha.buffer]);
  }catch(error){
    self.postMessage({type:'error',id:q.id,message:error?.message||String(error)});
  }
};
