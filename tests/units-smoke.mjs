import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';

const browser=await chromium.launch({headless:true,args:['--no-sandbox']});
const page=await browser.newPage({viewport:{width:1120,height:880},acceptDownloads:true});
const errors=[];
page.on('pageerror',e=>errors.push(e.message));
page.on('dialog',d=>d.accept().catch(()=>{}));
function near(actual,expected){assert.ok(Math.abs(actual-expected)<0.00002,'Expected '+expected+' in, got '+actual+' in');}
async function backup(){
  const download=page.waitForEvent('download',{timeout:30000});
  await page.locator('#saveBackup').click();
  return JSON.parse(await readFile(await (await download).path(),'utf8'));
}
try{
  await page.goto('http://127.0.0.1:4173/',{waitUntil:'networkidle'});
  assert.equal(await page.locator('header #unitSelect').count(),0);
  assert.equal(await page.locator('#uploadSection select').count(),0);
  assert.equal(await page.locator('#previewSection #unitSelect').count(),1);
  assert.equal(await page.locator('#previewSection #printerOptions').count(),1);
  assert.equal(await page.locator('#downloadSection #printerOptions').count(),0);
  const art=await page.evaluate(()=>{
    const c=document.createElement('canvas');c.width=640;c.height=600;
    const ctx=c.getContext('2d');
    ctx.fillStyle='#7348cf';ctx.fillRect(20,20,600,560);
    return c.toDataURL('image/png');
  });
  const buffer=Buffer.from(art.split(',')[1],'base64');
  await page.locator('#uploadInput').setInputFiles([
    {name:'first-art.png',mimeType:'image/png',buffer},
    {name:'second-art.png',mimeType:'image/png',buffer}
  ]);
  await page.waitForFunction(()=>document.querySelectorAll('.design').length===2);
  await page.locator('#printerOptions').evaluate(el=>el.open=true);
  await page.locator('#designUnitOptions').evaluate(el=>el.open=true);
  await page.locator('#saveBackup').evaluate(el=>el.closest('details').open=true);
  await page.locator('#unitSelect').selectOption('cm');
  assert.equal(await page.locator('#sheetW').inputValue(),'55.88');
  assert.equal(await page.locator('#sheetH').inputValue(),'99.06');
  assert.equal(await page.locator('[data-field=width]').first().inputValue(),'27.94');
  assert.equal(await page.locator('[data-field=width]').nth(1).inputValue(),'12.7');
  await page.locator('#sheetWUnit').selectOption('mm');
  await page.locator('#marginUnit').selectOption('mm');
  await page.locator('[data-design-unit]').first().selectOption('mm');
  assert.equal(await page.locator('#sheetW').inputValue(),'558.8');
  assert.equal(await page.locator('#margin').inputValue(),'6.35');
  assert.equal(await page.locator('[data-field=width]').first().inputValue(),'279.4');
  assert.equal(await page.locator('[data-field=width]').nth(1).inputValue(),'12.7');
  assert.match(await page.locator('#sheetSubtitle').innerText(),/558.8 mm × 99.06 cm/);
  // Editing one measurement must not convert other fields or drift their values.
  await page.locator('#sheetW').fill('533.4'); // 21 in
  await page.locator('#sheetW').dispatchEvent('change');
  // Set and commit in the same browser event: asynchronous contour updates
  // cannot replace a user input between entering a value and its change event.
  await page.locator('[data-field=width]').first().evaluate(el=>{
    el.value='254'; el.dispatchEvent(new Event('change',{bubbles:true}));
  }); // 10 in
  const saved=await backup();
  near(saved.settings.sheetW,21);near(saved.settings.sheetH,39);
  near(saved.settings.margin,.25);near(saved.settings.gap,.18);
  near(saved.bundles[0].parts.front.widthIn,10);
  near(saved.bundles[1].parts.front.widthIn,5);
  assert.equal(saved.settings.unit,'cm');
  assert.equal(saved.settings.fieldUnits.sheetW,'mm');
  assert.equal(saved.settings.fieldUnits.margin,'mm');
  assert.equal(saved.settings.fieldUnits['width:'+saved.bundles[0].id],'mm');
  assert.equal(saved.settings.fieldUnits['width:'+saved.bundles[1].id],undefined);
  await page.waitForTimeout(1200);
  await page.reload({waitUntil:'networkidle'});
  await page.waitForFunction(()=>document.querySelectorAll('.design').length===2);
  await page.locator('#printerOptions').evaluate(el=>el.open=true);
  await page.locator('#designUnitOptions').evaluate(el=>el.open=true);
  assert.equal(await page.locator('#unitSelect').inputValue(),'cm');
  assert.equal(await page.locator('#sheetWUnit').inputValue(),'mm');
  assert.equal(await page.locator('#marginUnit').inputValue(),'mm');
  assert.equal(await page.locator('[data-design-unit]').first().inputValue(),'mm');
  assert.equal(await page.locator('[data-field=width]').first().inputValue(),'254');
  await page.locator('#unitSelect').selectOption('mm');
  assert.equal(await page.locator('#sheetWUnit').inputValue(),'mm');
  assert.equal(await page.locator('#sheetHUnit').inputValue(),'mm');
  assert.equal(await page.locator('#marginUnit').inputValue(),'mm');
  assert.equal(await page.locator('[data-design-unit]').nth(1).inputValue(),'mm');
  assert.equal(await page.locator('#sheetW').inputValue(),'533.4');
  assert.equal(await page.locator('#sheetH').inputValue(),'990.6');
  await page.locator('#unitSelect').selectOption('in');
  assert.equal(await page.locator('#sheetW').inputValue(),'21');
  assert.equal(await page.locator('#sheetH').inputValue(),'39');
  assert.equal(await page.locator('[data-field=width]').first().inputValue(),'10');
  assert.equal(await page.locator('[data-field=width]').nth(1).inputValue(),'5');
  await page.setViewportSize({width:390,height:844});
  await page.screenshot({path:'test-units-mobile.png',fullPage:true});
  const dims=await page.evaluate(()=>({page:document.documentElement.scrollWidth,viewport:innerWidth}));
  assert.ok(dims.page<=dims.viewport+2, 'Mobile horizontal scroll: '+JSON.stringify(dims));
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({ok:true,unitControls:'Step 2 only',global:['in','cm','mm'],
    perField:true,physicalSizesPreserved:true,backup:true,mobile:true}));
}finally{await browser.close()}
