import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const browser=await chromium.launch({headless:true,args:['--no-sandbox']});
const context=await browser.newContext({viewport:{width:390,height:844},acceptDownloads:true});
const page=await context.newPage();
const errors=[];
page.on('pageerror',error=>errors.push(error.message));
page.on('dialog',dialog=>dialog.accept());
try{
  await page.route('**/cache-seed.html',route=>route.fulfill({contentType:'text/html',body:'<html><title>Cache test</title></html>'}));
  await page.goto('http://127.0.0.1:4173/cache-seed.html');
  await page.evaluate(async()=>{
    await caches.open('other-site-cache');
    await caches.open('dtf-isnet-int8-v1');
    await caches.open('dtf-sheet-studio-phone-install-v00-test');
  });
  await page.unroute('**/cache-seed.html');
  await page.goto('http://127.0.0.1:4173/',{waitUntil:'networkidle'});
  await page.waitForFunction(()=>!!navigator.serviceWorker?.controller);
  const cacheNames=await page.evaluate(()=>caches.keys());
  assert.ok(cacheNames.includes('other-site-cache'));
  assert.ok(cacheNames.includes('dtf-isnet-int8-v1'));
  assert.ok(!cacheNames.includes('dtf-sheet-studio-phone-install-v00-test'));
  const data=await page.evaluate(()=>{
    const c=document.createElement('canvas');c.width=c.height=300;
    const ctx=c.getContext('2d');ctx.fillStyle='#282859';ctx.fillRect(0,0,300,300);
    return c.toDataURL('image/png').split(',')[1];
  });
  await page.locator('#uploadInput').setInputFiles({name:'private-artwork.png',mimeType:'image/png',buffer:Buffer.from(data,'base64')});
  await page.waitForFunction(()=>document.querySelector('#localSaveStatus')?.textContent.startsWith('Saved on this device'));
  const original=await page.evaluate(()=>localStorage.getItem('dtf-simple-current-project'));
  const originalQuantity=await page.locator('[data-field="qty"]').first().inputValue();
  await page.locator('[data-field="qty"]').first().fill(String(Number(originalQuantity)+1));
  await page.locator('[data-field="qty"]').first().dispatchEvent('change');
  await page.waitForFunction(()=>document.querySelector('#localSaveStatus')?.textContent.includes('previous checkpoint available'));
  await page.locator('#recoveryDetails').evaluate(el=>el.open=true);
  await page.locator('#refreshRecovery').click();
  await page.waitForFunction(()=>Array.from(document.querySelector('#recoverySelect').options).some(o=>o.textContent.includes('Previous checkpoint')));
  const checkpoint=await page.locator('#recoverySelect option').filter({hasText:'Previous checkpoint'}).getAttribute('value');
  await page.locator('#recoverySelect').selectOption(checkpoint);
  await page.locator('#recoverButton').click();
  await page.waitForFunction(()=>document.querySelector('#recoveryStatus')?.textContent.includes('Recovered copy opened'));
  const current=await page.evaluate(()=>localStorage.getItem('dtf-simple-current-project'));
  assert.notEqual(current,original,'Recovery must not overwrite original');
  assert.equal(await page.locator('[data-field="qty"]').first().inputValue(),originalQuantity,'Checkpoint should restore the previous quantity');
  await page.locator('#supportDetails').evaluate(el=>el.open=true);
  await page.locator('#copyDiagnostics').click();
  const report=await page.locator('#diagnosticReport').inputValue();
  assert.match(report,/2\.2\.0/);
  assert.match(report,/recovery-opened/);
  assert.doesNotMatch(report,/private-artwork|data:image|My DTF order/);
  // Corrupt the current record, then ensure startup does not overwrite the pointer.
  await page.evaluate(async id=>{
    const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('dtf-sheet-studio-v2',2);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
    await new Promise((resolve,reject)=>{const tx=db.transaction('projects','readwrite');const store=tx.objectStore('projects');const r=store.get(id);
      r.onsuccess=()=>store.put({...r.result,project:'invalid json'});tx.oncomplete=resolve;tx.onabort=reject;});
    db.close();
  },current);
  await page.reload({waitUntil:'networkidle'});
  await page.waitForFunction(()=>document.querySelector('#localSaveStatus')?.textContent.includes('could not be opened'));
  await page.waitForTimeout(1200);
  assert.equal(await page.evaluate(()=>localStorage.getItem('dtf-simple-current-project')),current);
  await page.locator('#refreshRecovery').click();
  await page.waitForFunction(()=>document.querySelector('#recoverySelect').options.length>2);
  // Unrelated cache must survive normal offline usage.
  await page.evaluate(()=>caches.open('other-site-cache'));
  await context.setOffline(true);
  await page.reload({waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>document.querySelector('#localSaveStatus')?.textContent.includes('could not be opened'));
  assert.equal(await page.locator('#uploadInput').count(),1);
  assert.ok(await page.evaluate(async()=> (await caches.keys()).includes('other-site-cache')));
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({ok:true,checkpoint:true,restoreFailurePreservesPointer:true,diagnosticsPrivate:true,offline:true}));
}finally{await browser.close();}
