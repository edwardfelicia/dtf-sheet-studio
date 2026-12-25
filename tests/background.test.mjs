import test from 'node:test';
import assert from 'node:assert/strict';
import { dominantBorder, removeSolidBackground, alphaToImageData, alphaBounds } from '../src/background-utils.js';

function artwork(w=20,h=20) {
  const data=new Uint8ClampedArray(w*h*4);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const k=(y*w+x)*4;
    const inside=x>=5&&x<15&&y>=5&&y<15;
    data[k]=inside?210:255;
    data[k+1]=inside?35:255;
    data[k+2]=inside?60:255;
    data[k+3]=255;
  }
  return {width:w,height:h,data};
}
test('automatically detects a solid white outer background',()=>{
  const input=artwork();
  const b=dominantBorder(input);
  assert.equal(b.reliable,true);
  assert.deepEqual(b.color,[255,255,255]);
  const result=removeSolidBackground(input);
  assert.equal(result.alpha[0],0);
  assert.equal(result.alpha[10*20+10],255);
  assert.ok(result.removed>0);
});
test('connected background removal preserves white holes inside designs',()=>{
  const input=artwork();
  const i=(10*input.width+10)*4;
  input.data[i]=input.data[i+1]=input.data[i+2]=255;
  const result=removeSolidBackground(input);
  assert.equal(result.alpha[10*20+10],255);
  assert.equal(result.alpha[3*20+3],0);
});
test('background detection declines complex competing edge colors',()=>{
  const input=artwork();
  for(let x=0;x<input.width;x++){
    const k=x*4;
    input.data[k]=input.data[k+1]=input.data[k+2]=0;
  }
  // Avoid an ambiguous top edge being considered a perfect single-color border.
  const border=dominantBorder(input);
  assert.ok(border.confidence<1);
});
test('automatically declines an image that would become empty',()=>{
  const w=12,h=12,data=new Uint8ClampedArray(w*h*4);
  for(let i=0;i<w*h;i++){data.set([255,255,255,255],i*4)}
  assert.throws(()=>removeSolidBackground({width:w,height:h,data}),/Almost the entire image/);
});
test('mask stays correctly aligned when converted to PNG alpha pixels',()=>{
  const alpha=new Uint8ClampedArray([0,255,128,230]);
  const rgba=alphaToImageData(alpha,2,2);
  assert.deepEqual([rgba.data[3],rgba.data[7],rgba.data[11],rgba.data[15]],[0,255,128,230]);
  assert.deepEqual(alphaBounds(alpha,2,2),{x:0,y:0,w:2,h:2});
});
