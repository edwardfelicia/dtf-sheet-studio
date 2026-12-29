import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {createHash} from 'node:crypto';
import {createReadStream} from 'node:fs';
const browser=await chromium.launch({headless:true,args:['--no-sandbox']});
const context=await browser.newContext({viewport:{width:390,height:844},acceptDownloads:true});
const page=await context.newPage();
try{
  await page.goto('http://127.0.0.1:4173/',{waitUntil:'networkidle'});
  await page.waitForFunction(()=>!!navigator.serviceWorker?.controller);
  // Valid 8-bit RGBA 300 PPI PNG with incompressible synthetic pixels.
  const result=await page.evaluate(async()=>{
    const {pngHeader,pngChunk}=await import('/src/export.js');
    const {stageLocalDownload}=await import('/src/download-local.js');
    const w=6600,h=4100,stride=1+w*4,parts=pngHeader(w,h,300);
    const cs=new CompressionStream('deflate'),writer=cs.writable.getWriter(),reader=cs.readable.getReader();
    const reading=(async()=>{for(;;){const {done,value}=await reader.read();if(done)break;parts.push(pngChunk('IDAT',value));}})();
    for(let y=0;y<h;y++){
      const row=new Uint8Array(stride);crypto.getRandomValues(row.subarray(1));await writer.write(row);
    }
    await writer.close();await reading;parts.push(pngChunk('IEND',new Uint8Array()));
    const blob=new Blob(parts,{type:'image/png'});
    const entry=await stageLocalDownload(blob,'DTF-large-test-300PPI.png');
    if(!entry)throw Error('Local attachment unavailable');
    const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer())),n=>n.toString(16).padStart(2,'0')).join('');
    const head=await fetch(entry.url,{method:'HEAD'});
    const unknown=await fetch(new URL('__dtf-local-download/'+'0'.repeat(48),location.href));
    const a=document.createElement('a');a.id='large-test-save';a.href=entry.url;a.textContent='Save large test';document.body.prepend(a);
    return {bytes:blob.size,hash,head:head.headers.get('content-length'),status:head.status,unknown:unknown.status};
  });
  assert.ok(result.bytes>100*1024*1024);
  assert.equal(Number(result.head),result.bytes);assert.equal(result.status,200);assert.equal(result.unknown,404);
  await context.setOffline(true);
  const waiting=page.waitForEvent('download',{timeout:120000});
  await page.locator('#large-test-save').click();
  const download=await waiting;
  assert.equal(download.suggestedFilename(),'DTF-large-test-300PPI.png');
  assert.equal(await download.failure(),null);
  const hash=createHash('sha256');let bytes=0;
  for await(const chunk of createReadStream(await download.path())){hash.update(chunk);bytes+=chunk.length;}
  assert.equal(bytes,result.bytes);assert.equal(hash.digest('hex'),result.hash);
  console.log(JSON.stringify({ok:true,validPng:true,bytes,byteExact:true,offlineAttachment:true}));
}finally{await browser.close();}
