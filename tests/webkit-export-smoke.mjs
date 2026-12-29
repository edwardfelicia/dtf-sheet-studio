import assert from 'node:assert/strict';
import {webkit} from 'playwright';
import {readFile} from 'node:fs/promises';
const browser=await webkit.launch({headless:true});
const context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,acceptDownloads:true});
const page=await context.newPage();
const errors=[];
page.on('pageerror',e=>errors.push(e.message));
page.on('dialog',dialog=>dialog.accept());
try{
  await page.goto('http://127.0.0.1:4173/',{waitUntil:'networkidle'});
  assert.match(await page.locator('#releaseVersion').innerText(),/^v\d+\.\d+\.\d+$/);
  assert.equal(await page.locator('#releaseMarker').isVisible(),true);
  const data=await page.evaluate(()=>{
    const canvas=document.createElement('canvas');canvas.width=canvas.height=300;
    const ctx=canvas.getContext('2d');ctx.fillStyle='#335577';ctx.fillRect(10,10,280,280);
    return canvas.toDataURL('image/png').split(',')[1];
  });
  await page.locator('#uploadInput').setInputFiles({name:'synthetic.png',mimeType:'image/png',buffer:Buffer.from(data,'base64')});
  await page.waitForFunction(()=>document.querySelectorAll('.design').length===1);
  // Small physical sheet, full PPI, WebKit engine. Full-size integrity is covered by Chromium.
  await page.locator('[data-field="width"]').first().fill('1');
  await page.locator('[data-field="width"]').first().dispatchEvent('change');
  await page.locator('[data-field="qty"]').first().fill('1');
  await page.locator('[data-field="qty"]').first().dispatchEvent('change');
  await page.locator('#printerOptions').evaluate(el=>el.open=true);
  await page.locator('#sheetW').fill('3');await page.locator('#sheetW').dispatchEvent('change');
  await page.locator('#sheetH').fill('3');await page.locator('#sheetH').dispatchEvent('change');
  await page.waitForFunction(()=>!document.querySelector('#downloadPng')?.disabled);
  await page.locator('#downloadPng').click();
  await page.locator('#preparedFile').waitFor({state:'visible',timeout:90000});
  const wait=page.waitForEvent('download',{timeout:30000});
  await page.locator('#savePrepared').click();
  const download=await wait;
  const png=await readFile(await download.path());
  assert.equal(png.subarray(1,4).toString(),'PNG');
  assert.equal(png.readUInt32BE(16),900);
  assert.equal(png.readUInt32BE(20),900);
  assert.equal(png[25],6);
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({webkit:true,ppi:300,width:900,height:900,download:true}));
}finally{await browser.close();}
