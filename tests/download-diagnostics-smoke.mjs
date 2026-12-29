import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const browser=await chromium.launch({headless:true,args:['--no-sandbox']});
const context=await browser.newContext({viewport:{width:320,height:700},acceptDownloads:true});
const page=await context.newPage(),errors=[];
page.on('pageerror',error=>errors.push(error.message));
page.on('dialog',dialog=>dialog.accept());
try{
  await page.goto('http://127.0.0.1:4173/',{waitUntil:'networkidle'});
  await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
  const expectedVersion=await page.evaluate(async()=> (await import('/src/reliability.js')).APP_VERSION);
  assert.equal(await page.locator('#releaseVersion').innerText(),'v'+expectedVersion);
  await page.evaluate(()=>window.scrollTo(0,document.body.scrollHeight));
  const box=await page.locator('#releaseMarker').boundingBox();
  assert.ok(box.y>=0&&box.y<80&&box.x+box.width<=320&&box.x>200,'Version stays top-right after scrolling');
  await page.screenshot({path:'test-version-mobile.png'});
  // An unsupported share method and a rejected native picker must be visible
  // without exposing the private error text, full UA, or generated file URL.
  await page.evaluate(()=>{
    Object.defineProperty(navigator,'share',{configurable:true,value:async()=>{}});
    Object.defineProperty(navigator,'canShare',{configurable:true,value:()=>false});
    Object.defineProperty(window,'showSaveFilePicker',{configurable:true,value:async()=>{throw new DOMException('private-device-path.png','NotAllowedError');}});
  });
  const art=await page.evaluate(()=>{
    const c=document.createElement('canvas');c.width=c.height=300;
    const ctx=c.getContext('2d');ctx.fillStyle='#113355';ctx.fillRect(0,0,300,300);
    return c.toDataURL('image/png').split(',')[1];
  });
  await page.locator('#uploadInput').setInputFiles({name:'private-artwork.png',mimeType:'image/png',buffer:Buffer.from(art,'base64')});
  await page.waitForFunction(()=>document.querySelectorAll('.design').length===1);
  await page.locator('[data-field="width"]').first().fill('1');
  await page.locator('[data-field="width"]').first().dispatchEvent('change');
  await page.locator('[data-field="qty"]').first().fill('1');
  await page.locator('[data-field="qty"]').first().dispatchEvent('change');
  await page.locator('#printerOptions').evaluate(el=>el.open=true);
  await page.locator('#sheetW').fill('3');await page.locator('#sheetW').dispatchEvent('change');
  await page.locator('#sheetH').fill('3');await page.locator('#sheetH').dispatchEvent('change');
  await page.locator('#downloadPng').click();
  await page.locator('#preparedFile').waitFor({state:'visible',timeout:90000});
  assert.equal(await page.locator('#sharePrepared').isVisible(),false);
  assert.equal(await page.locator('#saveAlternate').isVisible(),true);
  await page.locator('#pickPrepared').click();
  await page.waitForFunction(()=>document.querySelector('#preparedStatus').textContent.includes('Could not save'));
  const wait=page.waitForEvent('download',{timeout:30000});
  await page.locator('#saveAlternate').click();
  const download=await wait;
  assert.equal(await download.failure(),null);
  await page.waitForFunction(()=>document.querySelector('#preparedStatus').textContent.includes('Local attachment served'));
  await page.locator('#reportDownloadProblem').click();
  const text=await page.locator('#diagnosticReport').inputValue(),report=JSON.parse(text);
  assert.equal(report.version,expectedVersion);
  assert.equal(report.serviceWorkerVersion,expectedVersion);
  assert.equal(report.shellVersion,expectedVersion);
  assert.equal(report.download.format,'PNG');
  assert.equal(report.download.widthPx,900);assert.equal(report.download.heightPx,900);assert.equal(report.download.ppi,300);
  assert.ok(report.download.fileBytes>0);
  assert.equal(report.download.share,'rejected');
  assert.equal(report.download.probe,'ok');
  assert.equal(report.download.lastRoute,'attachment');
  assert.equal(report.download.lastOutcome,'response-issued');
  assert.ok(report.events.some(e=>e.code==='picker-save-failed'&&e.type==='NotAllowedError'));
  assert.ok(report.events.some(e=>e.code==='attachment-response-issued'));
  assert.ok(report.events.some(e=>e.code==='download-problem-reported'));
  assert.doesNotMatch(text,/private-artwork|private-device-path|__dtf-local-download|Mozilla\/5\.0|data:image/);
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({ok:true,version:expectedVersion,localAttachmentResponse:true,blockedPickerCaptured:true,privateReport:true}));
}finally{await browser.close();}
