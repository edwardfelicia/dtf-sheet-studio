import { recordDiagnostic } from './reliability.js';
// Background cutout editor (MIT). Everything happens locally in the browser.
// Simple flat backgrounds use flood fill; optional complex-scene AI uses a
// separate Worker loading the open-source ISNet model. No image uploads.
import { removeSolidBackground, alphaToImageData } from './background-utils.js';
import { importArtwork } from './storage.js';
const $=id=>document.getElementById(id);
function canvasOf(w,h){const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;return canvas}
function decode(src){return new Promise((ok,bad)=>{const img=new Image();img.onload=()=>ok(img);img.onerror=()=>bad(Error('Cannot open artwork.'));img.src=src})}
function encodePng(canvas){return new Promise((ok,bad)=>canvas.toBlob(b=>b?ok(b):bad(Error('Cannot create PNG.')),'image/png'))}
export function setupBackgroundEditor({getProject,onApply,onToast,autoEnabled=()=>false}){
  const dialog=$('bgDialog'),preview=$('bgCanvas'),selector=$('bgDesignSelect');
  let bundleId=null,image=null,source=null,mask=null,dirty=false,busy=false,worker=null;
  let workerReject=null,requestId=0,loadToken=0,stroke=null,mode='erase',history=[];
  let zoom=1,originalShown=false;
  const designs=()=>getProject().bundles.filter(b=>!!getProject().assets[b.parts?.front?.assetId]?.src);
  const bundle=()=>designs().find(b=>b.id===bundleId);
  const asset=()=>getProject().assets[bundle()?.parts?.front?.assetId];
  const status=(value,tone='')=>{$('bgStatus').textContent=value;$('bgStatus').className='bg-status'+(tone?' '+tone:'')};
  function busySet(value){
    busy=value;
    for(const id of ['bgAuto','bgAi','bgApply','bgDesignSelect','bgErase','bgRestore','bgUndo'])
      $(id).disabled=value;
    if(!value){$('bgApply').disabled=!dirty||originalShown;$('bgUndo').disabled=history.length===0}
  }
  function modeSet(next){
    mode=next;
    for(const v of ['erase','restore']){
      const btn=$(v==='erase'?'bgErase':'bgRestore');
      btn.classList.toggle('active',next===v);
      btn.setAttribute('aria-pressed',String(next===v));
    }
  }
  function sizePreview(){
    if(!source)return;
    const area=$('bgCanvasViewport');
    const maxW=Math.max(170,area.clientWidth-20);
    const maxH=Math.max(160,Math.min(340,window.innerHeight*.37));
    const fit=Math.min(1,maxW/source.width,maxH/source.height);
    preview.style.width=Math.max(1,Math.round(source.width*fit*zoom))+'px';
    preview.style.height=Math.max(1,Math.round(source.height*fit*zoom))+'px';
    preview.classList.toggle('manual-edit',$('bgTouchup').open&&!originalShown&&!busy);
    $('bgZoomLabel').textContent=zoom===1?'Fit':Math.round(zoom*100)+'%';
    $('bgZoomOut').disabled=zoom<=1;
    $('bgZoomIn').disabled=zoom>=5;
    $('bgZoomFit').disabled=zoom===1;
    $('bgCompare').textContent=originalShown?'👁 Show edited (after)':'👁 Show original (before)';
    $('bgCompare').setAttribute('aria-pressed',String(originalShown));
    // An old/unedited view must never be mistaken for what will be applied.
    $('bgApply').disabled=busy||!dirty||originalShown;
  }
  function redraw(){
    if(!source||!mask)return;
    if(preview.width!==source.width||preview.height!==source.height){preview.width=source.width;preview.height=source.height}
    sizePreview();
    const ctx=preview.getContext('2d');ctx.clearRect(0,0,preview.width,preview.height);
    ctx.drawImage(source,0,0);
    if(originalShown)return; // compare the untouched source without modifying the mask
    ctx.save();ctx.globalCompositeOperation='destination-in';ctx.drawImage(mask,0,0);ctx.restore();
  }
  function setZoom(value){
    const target=Math.max(1,Math.min(5,Math.round(Number(value)*100)/100));
    if(!Number.isFinite(target)||target===zoom||!source)return;
    const viewport=$('bgCanvasViewport'),before=preview.getBoundingClientRect();
    const view=viewport.getBoundingClientRect(),x=viewport.clientWidth/2,y=Math.min(viewport.clientHeight/2,180);
    const rx=Math.max(0,Math.min(1,(view.left+x-before.left)/Math.max(1,before.width)));
    const ry=Math.max(0,Math.min(1,(view.top+y-before.top)/Math.max(1,before.height)));
    zoom=target;redraw();
    const after=preview.getBoundingClientRect();
    viewport.scrollLeft+=(after.left+rx*after.width)-(view.left+x);
    viewport.scrollTop+=(after.top+ry*after.height)-(view.top+y);
  }
  function remember(){
    if(!mask)return;
    const ctx=mask.getContext('2d',{willReadFrequently:true});
    history.push(ctx.getImageData(0,0,mask.width,mask.height));
    if(history.length>5)history.shift();
    $('bgUndo').disabled=busy||history.length===0;
  }
  function reset(){
    const ctx=mask.getContext('2d',{willReadFrequently:true});
    ctx.globalCompositeOperation='source-over';ctx.clearRect(0,0,mask.width,mask.height);
    ctx.fillStyle='white';ctx.fillRect(0,0,mask.width,mask.height);redraw();
  }
  function setAlpha(alpha,w=mask.width,h=mask.height){
    if(w!==mask.width||h!==mask.height||alpha.length!==w*h)throw Error('Cutout size mismatch.');
    let shown=0;for(let i=0;i<alpha.length;i++)if(alpha[i]>16)shown++;
    if(shown<alpha.length*.003)throw Error('Almost all artwork would disappear; use another method.');
    remember();
    originalShown=false;
    mask.getContext('2d',{willReadFrequently:true}).putImageData(
      new ImageData(alphaToImageData(alpha,w,h).data,w,h),0,0);
    dirty=true;$('bgApply').disabled=false;redraw();
  }
  function stopAI(){
    if(worker){worker.terminate();worker=null}
    if(workerReject){const reject=workerReject;workerReject=null;reject(Error('AI processing cancelled.'))}
  }
  function close(){
    ++loadToken;stopAI();image=null;source=null;mask=null;bundleId=null;
    dirty=false;busy=false;stroke=null;history=[];zoom=1;originalShown=false;
    $('bgTouchup').open=false;
    if(dialog.open)dialog.close();
  }
  async function load(id,tryAuto=false){
    const choice=designs().find(b=>b.id===id);if(!choice)return;
    const token=++loadToken;stopAI();
    bundleId=id;dirty=false;stroke=null;history=[];zoom=1;originalShown=false;
    $('bgTouchup').open=false;
    source=null;mask=null;busySet(true);
    status('Opening original image…');
    try{
      const a=asset(),img=await decode(a.src);
      if(token!==loadToken||!dialog.open)return;
      image=img;
      const scale=Math.min(1,1400/Math.max(img.naturalWidth,img.naturalHeight));
      const w=Math.max(1,Math.round(img.naturalWidth*scale));
      const h=Math.max(1,Math.round(img.naturalHeight*scale));
      source=canvasOf(w,h);source.getContext('2d',{willReadFrequently:true}).drawImage(img,0,0,w,h);
      mask=canvasOf(w,h);reset();busySet(false);
      status(a.hasTransparency?
        'This image already contains transparency. The original is unchanged; edit only if needed.':
        tryAuto?
          'Auto-remove is ON. Showing a preview for review; nothing changes until Use this image.':
          'Auto-remove is OFF. Original artwork is unchanged. Tap Auto remove to try a cutout.');
      if(tryAuto&&!a.hasTransparency)await automatic();
    }catch(error){if(token===loadToken){busySet(false);status(error.message||String(error),'error')}}
  }
  async function open(id=null){
    const available=designs();if(!available.length)return false;
    selector.replaceChildren();
    for(const b of available)selector.add(new Option(getProject().assets[b.parts.front.assetId].name,b.id));
    const defaultBundle=available.find(b=>b.id===id) ||
      available.find(b=>!getProject().assets[b.parts.front.assetId].hasTransparency) || available[0];
    dialog.showModal();selector.value=defaultBundle.id;await load(defaultBundle.id,autoEnabled());
    return true;
  }
  async function automatic(){
    if(busy||!source)return;
    busySet(true);status('Removing background automatically…');
    try{
      const img=source.getContext('2d',{willReadFrequently:true})
        .getImageData(0,0,source.width,source.height);
      const result=removeSolidBackground(img);
      setAlpha(result.alpha);
      status('Cutout preview ready. Compare Before / After, zoom in and restore missing details before applying.','good');
    }catch(error){
      // Do not automatically launch AI, spend mobile data or modify the artwork.
      status('Plain-background removal did not work. Nothing was applied. Choose Improve with AI or fix manually.','error');
    }finally{busySet(false)}
  }
  async function ai(){
    if(busy||!source)return;
    if(!navigator.onLine){
      status('AI needs internet on first use to download its model. Plain-color removal and manual editing work without it.','error');return;
    }
    if(!confirm('Use free AI for this image? First use downloads about 47 MB of model data (plus the AI runtime) and may use mobile data. Your artwork stays on this device.'))return;
    busySet(true);status('Loading free background-removal AI…');
    try{
      if(!worker)worker=new Worker('./src/bg-ai-worker.js',{type:'module'});
      const id=++requestId;
      // Preprocess into the model's 1024px RGB tensor input without sending
      // image bytes over the network: pixels cross only the local Worker boundary.
      const small=canvasOf(1024,1024);
      const smallCtx=small.getContext('2d',{willReadFrequently:true});
      smallCtx.drawImage(source,0,0,1024,1024);
      const input=smallCtx.getImageData(0,0,1024,1024).data;
      small.width=small.height=0;
      const response=await new Promise((resolve,reject)=>{
        workerReject=reject;
        worker.onmessage=event=>{
          const m=event.data||{};
          if(m.type==='progress'){status(m.message+(m.percent!=null?' '+m.percent+'%':''));return}
          if(m.id!==id)return;
          workerReject=null;
          if(m.type==='error')reject(Error(m.message||'AI failed.'));
          else if(m.type==='mask')resolve(m);
        };
        worker.onerror=()=>{
          workerReject=null;reject(Error('This browser could not start the AI model.'));
        };
        worker.postMessage({type:'remove',id,rgba:input.buffer,sourceWidth:1024,sourceHeight:1024,
          width:source.width,height:source.height},[input.buffer]);
      });
      setAlpha(new Uint8ClampedArray(response.buffer),response.width,response.height);
      status('AI cutout ready! Check letters and edges. Use Restore if anything is missing.','good');
    }catch(error){
      recordDiagnostic('ai-failed',error);
      status('AI could not finish: '+(error?.message||String(error))+
        '. Try the plain background remover, manual brush or another browser.','error');
      stopAI();
    }finally{busySet(false)}
  }
  function point(event){
    const rect=preview.getBoundingClientRect();
    return {x:(event.clientX-rect.left)*preview.width/Math.max(1,rect.width),
      y:(event.clientY-rect.top)*preview.height/Math.max(1,rect.height)};
  }
  function paint(to,from=null){
    const rect=preview.getBoundingClientRect(),c=mask.getContext('2d',{willReadFrequently:true});
    const radius=(Number($('bgBrushSize').value)||30)*mask.width/Math.max(1,rect.width)/2;
    c.save();c.globalCompositeOperation=mode==='erase'?'destination-out':'source-over';
    c.fillStyle=c.strokeStyle='white';c.lineWidth=Math.max(1,radius*2);
    c.lineCap='round';c.lineJoin='round';
    if(from){c.beginPath();c.moveTo(from.x,from.y);c.lineTo(to.x,to.y);c.stroke()}
    c.beginPath();c.arc(to.x,to.y,Math.max(1,radius),0,Math.PI*2);c.fill();c.restore();
    redraw();
  }
  function down(e){
    // Inspecting or scrolling must never accidentally erase artwork. Brush
    // gestures are available only after deliberately opening Fix manually.
    if(busy||!source||e.button!==0||!$('bgTouchup').open)return;
    e.preventDefault();
    if(originalShown){originalShown=false;redraw();}
    remember();
    const p=point(e);stroke={id:e.pointerId,last:p};
    preview.setPointerCapture(e.pointerId);paint(p);
    dirty=true;$('bgApply').disabled=false;$('bgTouchup').open=true;
  }
  function move(e){
    if(!stroke||stroke.id!==e.pointerId)return;
    const p=point(e);paint(p,stroke.last);stroke.last=p;
  }
  function up(e){
    if(!stroke||stroke.id!==e.pointerId)return;
    stroke=null;status('Touch-up updated. Check the preview before applying.','good');
  }
  function undo(){
    if(busy||!mask||!history.length)return;
    mask.getContext('2d',{willReadFrequently:true}).putImageData(history.pop(),0,0);
    dirty=true;$('bgApply').disabled=false;$('bgUndo').disabled=!history.length;
    redraw();status('Last edit undone.','good');
  }
  async function apply(){
    if(!dirty||!image||!mask||busy||originalShown)return;
    busySet(true);status('Creating your full-resolution transparent PNG…');
    try{
      const w=image.naturalWidth,h=image.naturalHeight;
      if(w*h>80000000)throw Error('This image is too large for phone editing. Use a PC.');
      const output=canvasOf(w,h),ctx=output.getContext('2d');
      if(!ctx)throw Error('Cannot create the full-resolution cutout.');
      ctx.drawImage(image,0,0);
      ctx.globalCompositeOperation='destination-in';
      ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';
      ctx.drawImage(mask,0,0,w,h);ctx.globalCompositeOperation='source-over';
      const blob=await encodePng(output);
      output.width=output.height=0;
      if(blob.size>35*1024*1024)throw Error('The output is over 35 MB. Try smaller source artwork.');
      const filename=(asset()?.name||'design').replace(/\.[^.]+$/,'')+'-transparent.png';
      const clean=await importArtwork(new File([blob],filename,{type:'image/png'}));
      if(!clean.hasTransparency)throw Error('No transparent area was detected; erase more background first.');
      const target=bundle()?.parts.front.assetId;
      if(!target)throw Error('The design was removed from the order.');
      await onApply(target,clean);
      close();
      onToast('Background removed! The sheet has been rearranged.');
    }catch(error){
      status('Could not apply: '+(error.message||String(error)),'error');
      busySet(false);
    }
  }
  $('bgClose').onclick=close;$('bgCancel').onclick=close;
  dialog.addEventListener('cancel',e=>{e.preventDefault();close()});
  $('bgAuto').onclick=automatic;$('bgAi').onclick=ai;$('bgApply').onclick=apply;
  $('bgErase').onclick=()=>modeSet('erase');$('bgRestore').onclick=()=>modeSet('restore');
  $('bgUndo').onclick=undo;
  $('bgZoomIn').onclick=()=>setZoom(zoom+.5);
  $('bgZoomOut').onclick=()=>setZoom(zoom-.5);
  $('bgZoomFit').onclick=()=>setZoom(1);
  $('bgCompare').onclick=()=>{
    if(!source||busy)return;
    originalShown=!originalShown;
    redraw();
  };
  $('bgTouchup').addEventListener('toggle',()=>{
    if($('bgTouchup').open && originalShown) originalShown=false;
    redraw();
  });
  selector.onchange=()=>load(selector.value,autoEnabled());
  preview.addEventListener('pointerdown',down);
  preview.addEventListener('pointermove',move);
  preview.addEventListener('pointerup',up);
  preview.addEventListener('pointercancel',up);
  modeSet('erase');
  return {open,close,isOpen:()=>dialog.open};
}
