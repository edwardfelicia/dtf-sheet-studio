// Shape-aware DTF nesting (MIT). Uses conservative sampled alpha masks.
// Everything is processed in the user's browser. It never changes image size,
// prints underneath opaque pixels or adds film sheets automatically.
import { DEFAULTS, buildKits, physicalSize } from './engine.js';

const CELL = 0.10; // inches: geometry search resolution, ~2.54 mm
const EPS = 1e-6;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const round = v => Math.round(v * 10000) / 10000;
const rectKey = p => [p.assetId, p.originalW, p.originalH, p.crop?.x, p.crop?.y,
  p.crop?.w, p.crop?.h].join('|');

async function imageFor(asset) {
  const img = new Image();
  img.src = asset.src;
  if (img.decode) await img.decode();
  else await new Promise((resolve, reject) => {
    img.onload = resolve; img.onerror = reject;
  });
  if (!img.naturalWidth) throw Error('Cannot inspect transparent artwork');
  return img;
}

// A dilated mask creates cutting clearance around the actual *opaque* pixels
// rather than only around the picture's outside rectangle.
function alphaMask(img, piece, gap) {
  const w = Math.ceil(piece.w / CELL), h = Math.ceil(piece.h / CELL);
  const canvas = document.createElement('canvas');
  canvas.width = w;canvas.height = h;
  const ctx = canvas.getContext('2d', {willReadFrequently:true,alpha:true});
  if (!ctx) throw Error('Cannot inspect design opacity');
  ctx.clearRect(0,0,w,h);
  ctx.drawImage(img,piece.crop.x,piece.crop.y,piece.crop.w,piece.crop.h,0,0,w,h);
  const data = ctx.getImageData(0,0,w,h).data;
  canvas.width=canvas.height=0;
  const pad = Math.max(1, Math.ceil(gap / (2 * CELL)) + 1);
  const paddedW = w + 2*pad, paddedH = h + 2*pad;
  const padded = new Uint8Array(paddedW * paddedH);
  let solid=0;
  for (let y=0;y<h;y++) for(let x=0;x<w;x++) {
    if (data[(y*w+x)*4+3] < 2) continue;
    solid++;
    for(let yy=y;yy<y+2*pad+1;yy++) {
      const offset=yy*paddedW+x;
      padded.fill(1,offset,offset+2*pad+1);
    }
  }
  if (!solid) throw Error('Transparent image contains no printable pixels');
  const dx=[],dy=[];
  for(let y=0;y<paddedH;y++)for(let x=0;x<paddedW;x++)if(padded[y*paddedW+x]) {
    dx.push(x-pad);dy.push(y-pad);
  }
  const pointsX=Int16Array.from(dx),pointsY=Int16Array.from(dy);
  return {w,h,pad,pointsX,pointsY,pointCount:dx.length,inkPixels:solid};
}
function rotatePattern(pattern) {
  const allX = new Int16Array(pattern.pointCount), allY = new Int16Array(pattern.pointCount);
  for(let i=0;i<pattern.pointCount;i++){
    allX[i]=pattern.h-1-pattern.pointsY[i];
    allY[i]=pattern.pointsX[i];
  }
  return {w:pattern.h,h:pattern.w,pad:pattern.pad,pointCount:pattern.pointCount,
    inkPixels:pattern.inkPixels,pointsX:allX,pointsY:allY};
}
function occupiedAt(board, pattern, x, y) {
  const W=board.W,H=board.H,data=board.data;
  // The image rectangle itself must stay inside the printer's safe margin.
  if(x<0||y<0||x+pattern.w>W||y+pattern.h>H)return true;
  for(let i=0;i<pattern.pointCount;i++) {
    const tx=x+pattern.pointsX[i],ty=y+pattern.pointsY[i];
    if(tx>=0&&ty>=0&&tx<W&&ty<H&&data[ty*W+tx])return true;
  }
  return false;
}
function mark(board, pattern, x, y) {
  const W=board.W,H=board.H,data=board.data;
  for(let i=0;i<pattern.pointCount;i++){
    const tx=x+pattern.pointsX[i],ty=y+pattern.pointsY[i];
    if(tx>=0&&ty>=0&&tx<W&&ty<H)data[ty*W+tx]=1;
  }
}
function newBoard(W,H) {
  return {W,H,data:new Uint8Array(W*H),placements:[],kitIds:[],used:0};
}
function firstFit(board, piece, deadline, scan='top') {
  const variants=piece.variants;
  let winner=null;
  for (let index=0;index<variants.length;index++){
    const pattern=variants[index].mask;
    const maxX=board.W-pattern.w,maxY=board.H-pattern.h;
    if(maxX<0||maxY<0)continue;
    const test = (x,y) => {
      if (!occupiedAt(board,pattern,x,y)) {
        const end=(y+pattern.h)*CELL;
        const score=[Math.max(board.used,end),y,x,variants[index].rotated?1:0];
        if (!winner || score.some((v,j)=>v<winner.score[j] &&
            score.slice(0,j).every((a,k)=>a===winner.score[k]))) {
          winner={pattern,x,y,rotated:variants[index].rotated,score};
        }
        return true;
      }
      return false;
    };
    if (scan==='left') {
      let found=false;
      for(let x=0;x<=maxX&&!found;x++) {
        for(let y=0;y<=maxY;y++)if(test(x,y)){found=true;break;}
        if((x&31)===0&&Date.now()>deadline)return null;
      }
    } else {
      let found=false;
      for(let y=0;y<=maxY&&!found;y++) {
        for(let x=0;x<=maxX;x++)if(test(x,y)){found=true;break;}
        if((y&31)===0&&Date.now()>deadline)return null;
      }
    }
  }
  return winner;
}
function buildPlan(kits, masks, settings, mode, deadline) {
  const {sheetW, sheetH, margin}=settings;
  const W=Math.floor((sheetW-2*margin)/CELL+EPS);
  const H=Math.floor((sheetH-2*margin)/CELL+EPS);
  const order=[...kits];
  if(mode==='largest')order.sort((a,b)=>b.pieces[0].w*b.pieces[0].h-a.pieces[0].w*a.pieces[0].h);
  else if(mode==='longest')order.sort((a,b)=>Math.max(b.pieces[0].w,b.pieces[0].h)-Math.max(a.pieces[0].w,a.pieces[0].h));
  else if(mode==='mixed'){
    order.sort((a,b)=>b.pieces[0].w*b.pieces[0].h-a.pieces[0].w*a.pieces[0].h);
    const interlaced=[];
    while(order.length){interlaced.push(order.shift());if(order.length)interlaced.push(order.pop());}
    order.splice(0,order.length,...interlaced);
  }
  const boards=[];
  for(const kit of order) {
    if(Date.now()>deadline)return null;
    const p=kit.pieces[0];
    const patterns=masks.get(rectKey({...p,originalW:p.w,originalH:p.h}));
    if(!patterns)return null;
    const variants=[{mask:patterns.normal,rotated:false}];
    if(settings.rotate!==false&&Math.abs(p.w-p.h)>.05)
      variants.push({mask:patterns.rotated,rotated:true});
    const item={...p,variants};
    let best=null,boardIndex=-1;
    for(let i=0;i<boards.length;i++){
      const candidate=firstFit(boards[i],item,deadline,mode==='mixed'?'left':'top');
      if(candidate){best=candidate;boardIndex=i;break;}
    }
    if(!best) {
      const newSheet=newBoard(W,H);
      const candidate=firstFit(newSheet,item,deadline,mode==='mixed'?'left':'top');
      if(!candidate)return null;
      boards.push(newSheet);best=candidate;boardIndex=boards.length-1;
    }
    const board=boards[boardIndex];
    mark(board,best.pattern,best.x,best.y);
    board.used=Math.max(board.used,(best.y+best.pattern.h)*CELL);
    board.kitIds.push(kit.id);
    board.placements.push({
      key:p.key,kitId:kit.id,bundleId:kit.bundleId,garmentIndex:kit.index,
      role:p.role,assetId:p.assetId,crop:p.crop,ppi:p.ppi,originalW:p.w,originalH:p.h,
      w:round(best.rotated?p.h:p.w),h:round(best.rotated?p.w:p.h),
      x:round(margin+best.x*CELL),y:round(margin+best.y*CELL),rotated:best.rotated
    });
  }
  let usedLength=0,covered=0;
  const pages=boards.map((b,index)=>{
    const ink=b.placements.reduce((sum,p)=>{
      const masksFor=masks.get(rectKey(p));
      return sum+(masksFor?.normal.inkPixels||0)*CELL*CELL;
    },0);
    const length=Math.max(0,...b.placements.map(p=>p.y+p.h))+margin;
    covered+=ink;usedLength+=length;
    return {index,placements:b.placements,kitIds:b.kitIds,
      occupiedIn2:round(ink),utilization:round(ink/((sheetW-2*margin)*(sheetH-2*margin))*100),
      usedLength:round(length),availableArea:round((sheetW-2*margin)*(sheetH-2*margin)),
      sheetArea:round(sheetW*sheetH),maskVerified:true};
  });
  return {id:'shapes',label:'Shape-aware fit',shapeAware:true,pages,errors:[],
    completedSets:kits.length,pageCount:pages.length,totalCoverage:round(covered),
    meanUtilization:round(covered/((sheetW-2*margin)*(sheetH-2*margin)*pages.length)*100),
    totalUsedLength:round(usedLength),
    rotations:pages.reduce((sum,p)=>sum+p.placements.filter(x=>x.rotated).length,0)};
}

export async function optimizeContours(project, rectangularPlan, timeoutMs = 3200) {
  const settings={...DEFAULTS,...project.settings};
  const {kits,errors}=buildKits(project);
  // Keep complex/high-volume jobs fast and guarantee correct complete-shirt kits.
  if(errors.length||!kits.length||kits.length>50||kits.some(k=>k.pieces.length!==1)||
    !kits.some(k=>project.assets[k.pieces[0].assetId]?.hasTransparency))return null;
  const masks=new Map(),images=new Map(),deadline=Date.now()+timeoutMs;
  try {
    for(const kit of kits) {
      const p=kit.pieces[0];
      const key=rectKey({...p,originalW:p.w,originalH:p.h});
      if(masks.has(key))continue;
      const asset=project.assets[p.assetId];
      if(!asset) return null;
      let img=images.get(p.assetId);
      if(!img){img=await imageFor(asset);images.set(p.assetId,img);}
      const mask=alphaMask(img,p,settings.gap);
      masks.set(key,{normal:mask,rotated:rotatePattern(mask)});
      if(Date.now()>deadline)return null;
    }
    const plans=[];
    for(const mode of ['largest','longest','mixed']){
      const plan=buildPlan(kits,masks,settings,mode,deadline);
      if(plan)plans.push(plan);
      if(Date.now()>deadline)break;
    }
    plans.sort((a,b)=>a.pageCount-b.pageCount||a.totalUsedLength-b.totalUsedLength);
    const winner=plans[0];
    if(!winner)return null;
    // Prioritize the fewest physical film sheets. If equal, prefer saved film length.
    const improves=winner.pageCount<rectangularPlan.pageCount ||
      (winner.pageCount===rectangularPlan.pageCount &&
        winner.totalUsedLength+0.2<rectangularPlan.totalUsedLength);
    return improves?{plan:winner,masks}:null;
  } catch (_) {
    // Never break the normal rectangular layout when contour processing is unsupported.
    return null;
  }
}
export function validateContours(project,plan,pageIndex,masks) {
  const page=plan.pages[pageIndex],s={...DEFAULTS,...project.settings};
  if(!page)return false;
  const W=Math.floor((s.sheetW-2*s.margin)/CELL+EPS);
  const H=Math.floor((s.sheetH-2*s.margin)/CELL+EPS);
  const board=newBoard(W,H);
  for(const p of page.placements){
    if(p.x < s.margin-.001||p.y<s.margin-.001||
      p.x+p.w>s.sheetW-s.margin+.001||p.y+p.h>s.sheetH-s.margin+.001)return false;
    const pattern=masks.get(rectKey(p));
    if(!pattern)return false;
    const mask=p.rotated?pattern.rotated:pattern.normal;
    const x=Math.round((p.x-s.margin)/CELL),y=Math.round((p.y-s.margin)/CELL);
    if(Math.abs(s.margin+x*CELL-p.x)>.025||Math.abs(s.margin+y*CELL-p.y)>.025)return false;
    if(occupiedAt(board,mask,x,y))return false;
    mark(board,mask,x,y);
  }
  return true;
}

export async function addContourExtras(project,plan,masks,maxPerSheet=60) {
  if(!plan?.shapeAware)return null;
  const s={...DEFAULTS,...project.settings};
  const W=Math.floor((s.sheetW-2*s.margin)/CELL+EPS),H=Math.floor((s.sheetH-2*s.margin)/CELL+EPS);
  const pieces=buildKits(project).kits.filter(k=>k.pieces.length===1).map(k=>k.pieces[0]);
  const sources=new Map();
  pieces.forEach(p=>sources.set(p.assetId,p));
  const candidates=[...sources.values()].sort((a,b)=>b.w*b.h-a.w*a.h);
  const extras={},pages=[],deadline=Date.now()+2500;
  let total=0;
  for(const sourcePage of plan.pages) {
    const board=newBoard(W,H);
    for(const p of sourcePage.placements) {
      const pattern=masks.get(rectKey(p));
      if(!pattern)return null;
      const mask=p.rotated?pattern.rotated:pattern.normal;
      const x=Math.round((p.x-s.margin)/CELL),y=Math.round((p.y-s.margin)/CELL);
      mark(board,mask,x,y);
    }
    const newItems=[],max=Math.max(0,Math.min(120,maxPerSheet));
    for(let n=0;n<max&&Date.now()<deadline;n++) {
      let best=null;
      for(const piece of candidates) {
        const pp=masks.get(rectKey({...piece,originalW:piece.w,originalH:piece.h}));
        if(!pp)continue;
        const variants=[{rotated:false,mask:pp.normal}];
        if(s.rotate!==false&&Math.abs(piece.w-piece.h)>.05)
          variants.push({rotated:true,mask:pp.rotated});
        const found=firstFit(board,{variants},deadline);
        if(found){best={found,piece};break;}
      }
      if(!best)break;
      const {found,piece}=best;
      mark(board,found.pattern,found.x,found.y);
      const id='extra:'+sourcePage.index+':'+(n+1);
      newItems.push({key:id,kitId:id,bundleId:piece.bundleId,garmentIndex:null,
        role:piece.role,assetId:piece.assetId,crop:piece.crop,ppi:piece.ppi,
        originalW:piece.w,originalH:piece.h,
        w:round(found.rotated?piece.h:piece.w),h:round(found.rotated?piece.w:piece.h),
        x:round(s.margin+found.x*CELL),y:round(s.margin+found.y*CELL),
        rotated:found.rotated,isExtra:true});
      extras[piece.assetId]=(extras[piece.assetId]||0)+1;
      total++;
    }
    const placements=[...sourcePage.placements,...newItems];
    const length=Math.max(0,...placements.map(p=>p.y+p.h))+s.margin;
    pages.push({...sourcePage,placements,extras:newItems.length,usedLength:round(length),
      maskVerified:true});
  }
  return {plan:{...plan,pages,extraCount:total,
    totalUsedLength:round(pages.reduce((n,p)=>n+p.usedLength,0))},
    extraCounts:extras,added:total};
}
