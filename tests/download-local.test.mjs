import assert from 'node:assert/strict';
import test from 'node:test';
import {attachmentHeaders,DOWNLOAD_LIMIT} from '../src/download-local.js';
test('attachment headers preserve exact size and filename and reject injection',()=>{
  const blob=new Blob([new Uint8Array(128)],{type:'image/png'});
  const h=attachmentHeaders(blob,'DTF-sheet-1-300PPI.png',123456);
  assert.equal(h['Content-Length'],'128');assert.equal(h['Content-Disposition'],'attachment; filename="DTF-sheet-1-300PPI.png"');
  assert.equal(h['Cache-Control'],'no-store');assert.equal(h['X-DTF-Expires'],'123456');
  assert.throws(()=>attachmentHeaders(blob,'bad"\n.png',123456),TypeError);
  assert.throws(()=>attachmentHeaders(new Blob([]),'empty.png',123456),RangeError);
  assert.ok(DOWNLOAD_LIMIT>=100*1024*1024);
});
