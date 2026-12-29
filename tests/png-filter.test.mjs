import assert from 'node:assert/strict';
import test from 'node:test';
import {deflateSync} from 'node:zlib';
import {filterPngStripe} from '../src/export.js';
function paeth(a,b,c){const p=a+b-c,pa=Math.abs(p-a),pb=Math.abs(p-b),pc=Math.abs(p-c);return pa<=pb&&pa<=pc?a:pb<=pc?b:c;}
function decodeRows(raw,width){
  const stride=width*4+1,rows=raw.length/stride,out=Buffer.alloc(rows*(stride-1));
  for(let y=0;y<rows;y++){
    const t=raw[y*stride];assert.ok([0,1,2,4].includes(t));
    for(let x=0;x<stride-1;x++){
      const i=y*(stride-1)+x,a=x>=4?out[i-4]:0,b=y?out[i-stride+1]:0,c=y&&x>=4?out[i-stride-3]:0;
      out[i]=(raw[y*stride+x+1]+(t===1?a:t===2?b:t===4?paeth(a,b,c):0))&255;
    }
  }return out;
}
test('filters preserve all RGBA bytes across stripe boundaries',()=>{
  const w=513,h=24,stride=w*4+1,raw=Buffer.alloc(h*stride),expected=Buffer.alloc(h*w*4);
  let seed=123456789;
  for(let y=0;y<h;y++)for(let x=0;x<w*4;x++){
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    const v=y<5?0:y<10?(x>>2)&255:y<15?Math.floor(x/16+y/2)&255:seed>>>24;
    raw[y*stride+x+1]=expected[y*w*4+x]=v;
  }
  const previous=new Uint8Array(w*4),scratch=new Uint8Array(w*4);
  for(let y=0;y<h;y+=5)filterPngStripe(raw.subarray(y*stride,Math.min(y+5,h)*stride),w,previous,scratch);
  assert.deepEqual(decodeRows(raw,w),expected);
  assert.ok(Array.from({length:h},(_,y)=>raw[y*stride]).some(t=>t!==0));
});
test('predictors materially reduce a smooth synthetic RGBA gradient',()=>{
  const w=1024,h=120,stride=w*4+1,raw=Buffer.alloc(h*stride);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const i=y*stride+1+x*4;raw[i]=(x+y)&255;raw[i+1]=(x+2*y)&255;raw[i+2]=(x*2+y)&255;raw[i+3]=255;
  }
  const filtered=Buffer.from(raw);filterPngStripe(filtered,w,new Uint8Array(w*4));
  assert.ok(deflateSync(filtered).length<deflateSync(raw).length*0.8);
});
