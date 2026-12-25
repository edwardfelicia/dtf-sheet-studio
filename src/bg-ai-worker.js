// Optional, on-device AI cutout. Licensed third-party components:
// Hugging Face Transformers.js 3.8.1 (Apache-2.0)
// onnx-community/BiRefNet_lite-ONNX (MIT, 115 MB fp16 weights).
// Download occurs only after the user explicitly selects AI processing.
// No user artwork is sent to Hugging Face or the CDN; inference runs locally.
const LIBRARY = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1';
const MODEL_ID = 'onnx-community/BiRefNet_lite-ONNX';
let enginePromise = null;
function progress(message,percent) {
  self.postMessage({type:'progress',message,percent:Number.isFinite(percent)?Math.round(percent):null});
}
async function engine() {
  if(!enginePromise)enginePromise=(async()=>{
    progress('Loading open-source background remover…',null);
    const { AutoModel, AutoProcessor, RawImage, env } = await import(LIBRARY);
    env.allowRemoteModels = true;
    env.allowLocalModels = false;
    env.useBrowserCache = true;
    if(env.backends?.onnx?.wasm)env.backends.onnx.wasm.numThreads=1;
    const callback = event => {
      const done = event.status === 'progress' && typeof event.progress === 'number'
        ? event.progress : null;
      if(event.status==='initiate')progress('Downloading AI model (about 115 MB once)…',null);
      if(done!==null)progress('Downloading AI model (about 115 MB once)…',done);
    };
    const model=await AutoModel.from_pretrained(MODEL_ID,{
      dtype:'fp16', device:'wasm', progress_callback:callback
    });
    const processor=await AutoProcessor.from_pretrained(MODEL_ID);
    progress('AI model ready. Processing image on this device…',null);
    return {model,processor,RawImage};
  })().catch(error=>{enginePromise=null;throw error});
  return enginePromise;
}
self.onmessage=async event=>{
  const request=event.data || {};
  if(request.type!=='remove'||typeof request.source!=='string')return;
  const requestId=request.id;
  try {
    const {model,processor,RawImage}=await engine();
    progress('Separating subject from background…',null);
    const source = await RawImage.fromURL(request.source);
    const {pixel_values}=await processor(source);
    const {output_image}=await model({input_image:pixel_values});
    if(!output_image?.[0])throw Error('AI returned no foreground mask.');
    const tensor=output_image[0].sigmoid().mul(255).to('uint8');
    const resized=await RawImage.fromTensor(tensor).resize(request.width,request.height);
    const raw=resized.data;
    const channels=resized.channels || Math.max(1,Math.round(raw.length/(resized.width*resized.height)));
    if(!raw || !resized.width || !resized.height)throw Error('AI mask output was invalid.');
    // Compact transfer; data never leaves the browser.
    const alpha=new Uint8ClampedArray(resized.width*resized.height);
    for(let i=0;i<alpha.length;i++)alpha[i]=raw[i*channels];
    self.postMessage({type:'mask',id:requestId,width:resized.width,height:resized.height,buffer:alpha.buffer},[alpha.buffer]);
  }catch(error){
    self.postMessage({type:'error',id:requestId,message:error?.message||String(error)});
  }
};
