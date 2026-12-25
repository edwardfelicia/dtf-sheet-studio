// Browser-only foreground extraction for simple backgrounds.
// MIT licensed. For complex scenes, use the optional BiRefNet Lite AI engine.
// This algorithm removes only connected border pixels, preserving enclosed
// light-colored regions inside a logo (such as white letters).
const clamp=(x,min,max)=>Math.min(max,Math.max(min,x));
export function dominantBorder(imageData) {
  const {width:w,height:h,data} = imageData;
  if(w<2||h<2||data.length<w*h*4) throw Error('Invalid picture.');
  const hist = new Map();
  const samples=[];
  const add=(x,y)=>{
    const i=(y*w+x)*4;
    const a=data[i+3];
    if(a<220)return;
    const r=data[i],g=data[i+1],b=data[i+2];
    const key=(r>>4)*256+(g>>4)*16+(b>>4);
    hist.set(key,(hist.get(key)||0)+1);
    samples.push({r,g,b,key});
  };
  const step=Math.max(1,Math.floor(Math.max(w,h)/130));
  for(let x=0;x<w;x+=step){add(x,0);add(x,h-1)}
  for(let y=0;y<h;y+=step){add(0,y);add(w-1,y)}
  if(!samples.length)return {reliable:false,confidence:0,color:[255,255,255]};
  const dominant=[...hist.entries()].sort((a,b)=>b[1]-a[1])[0][0];
  const chosen=samples.filter(p=>p.key===dominant);
  const mean=channel=>Math.round(chosen.reduce((sum,p)=>sum+p[channel],0)/chosen.length);
  const confidence=chosen.length/samples.length;
  return {reliable:confidence>=.52,confidence,color:[mean('r'),mean('g'),mean('b')]};
}
export function removeSolidBackground(imageData,{tolerance=48,force=false}={}) {
  const {width:w,height:h,data}=imageData;
  const edge=dominantBorder(imageData);
  if(!edge.reliable&&!force)throw Error('The background is not a single color. Use AI removal instead.');
  tolerance=clamp(Number(tolerance)||48,8,130);
  const limit=tolerance*tolerance;
  const [br,bg,bb]=edge.color;
  const total=w*h,visited=new Uint8Array(total);
  const queue=new Int32Array(total);
  let head=0,tail=0;
  const isBackground=index=>{
    const k=index*4;
    if(data[k+3]<18)return true;
    const dr=data[k]-br,dg=data[k+1]-bg,db=data[k+2]-bb;
    return dr*dr+dg*dg+db*db <=limit;
  };
  const queueIf=index=>{
    if(index<0||index>=total||visited[index])return;
    visited[index]=1;
    if(isBackground(index))queue[tail++]=index;
  };
  for(let x=0;x<w;x++){queueIf(x);queueIf((h-1)*w+x)}
  for(let y=0;y<h;y++){queueIf(y*w);queueIf(y*w+w-1)}
  while(head<tail){
    const idx=queue[head++],x=idx%w,y=Math.floor(idx/w);
    if(x>0)queueIf(idx-1);
    if(x<w-1)queueIf(idx+1);
    if(y>0)queueIf(idx-w);
    if(y<h-1)queueIf(idx+w);
  }
  if(tail<Math.max(1,total*.007))throw Error('The background is not clearly identifiable. Try the AI option.');
  if(tail>total*.985)throw Error('Almost the entire image would disappear. Try AI or manual touch-up.');
  const alpha=new Uint8ClampedArray(total);
  for(let i=0;i<total;i++)alpha[i]=data[i*4+3];
  for(let i=0;i<head;i++)alpha[queue[i]]=0;
  return {alpha,removed:tail,removedRatio:tail/total,edgeConfidence:edge.confidence,backgroundColor:edge.color};
}
export function alphaToImageData(alpha,width,height) {
  if(alpha.length!==width*height)throw Error('Mask does not match image dimensions.');
  const data=new Uint8ClampedArray(alpha.length*4);
  for(let i=0;i<alpha.length;i++){
    const offset=i*4;
    data[offset]=255;data[offset+1]=255;data[offset+2]=255;data[offset+3]=alpha[i];
  }
  return {data,width,height};
}
export function alphaBounds(alpha,width,height) {
  if(alpha.length!==width*height)throw Error('Invalid mask size.');
  let minX=width,minY=height,maxX=-1,maxY=-1;
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    if(alpha[y*width+x]<=8)continue;
    minX=Math.min(minX,x);minY=Math.min(minY,y);
    maxX=Math.max(maxX,x);maxY=Math.max(maxY,y);
  }
  if(maxX<0)throw Error('The image became fully transparent.');
  return {x:minX,y:minY,w:maxX-minX+1,h:maxY-minY+1};
}
