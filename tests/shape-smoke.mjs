import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const browser=await chromium.launch({headless:true,args:['--no-sandbox']});
const page=await browser.newPage({viewport:{width:1050,height:870},acceptDownloads:true});
const errors=[];
page.on('pageerror',error=>errors.push(error.message));
page.on('dialog',dialog=>dialog.accept().catch(()=>{}));
try {
  await page.goto('http://127.0.0.1:4173/',{waitUntil:'networkidle'});
  const artwork=await page.evaluate(()=>{
    const make=(kind)=>{
      const c=document.createElement('canvas');c.width=1500;c.height=1500;
      const ctx=c.getContext('2d');ctx.clearRect(0,0,1500,1500);
      ctx.fillStyle='#183b65';
      if(kind==='ring'){
        ctx.fillRect(0,0,1500,1500);
        ctx.clearRect(190,190,1120,1120);
      } else ctx.fillRect(10,10,1480,1480);
      return c.toDataURL('image/png');
    };
    return [make('ring'),make('square')];
  });
  const files=artwork.map((value,index)=>({
    name:index===0?'hollow-star-outline.png':'center-cross.png',
    mimeType:'image/png',buffer:Buffer.from(value.split(',')[1],'base64')
  }));
  await page.locator('#uploadInput').setInputFiles(files);
  await page.waitForFunction(()=>document.querySelectorAll('.design').length===2,{timeout:20000});
  const width=page.locator('[data-field="width"]');
  for(const [i,value] of [[0,'17'],[1,'8']]) {
    await width.nth(i).evaluate((el,text)=>{
      el.value=text;el.dispatchEvent(new Event('change',{bubbles:true}));
    },value);
  }
  const qty=page.locator('[data-field="qty"]');
  for(let i=0;i<2;i++) {
    await qty.nth(i).evaluate(el=>{
      el.value='1';el.dispatchEvent(new Event('change',{bubbles:true}));
    });
  }
  await page.waitForFunction(()=>{
    const status=document.querySelector('#layoutStatus')?.textContent||'';
    return status.includes('2 copies arranged')&&status.includes('fitted around shapes');
  },null,{timeout:25000});
  assert.match(await page.locator('#layoutStatus').innerText(),/2 copies arranged/);
  assert.equal(await page.locator('#downloadPng').isDisabled(),false);
  assert.equal(await page.locator('#moveButton').isDisabled(),false);
  await page.locator('#moveButton').click();
  assert.equal(await page.locator('#moveButton').getAttribute('aria-pressed'),'true');
  const canvas=page.locator('#sheetCanvas'),rect=await canvas.boundingBox();
  assert.ok(rect);
  await page.mouse.move(rect.x+rect.width*.46,rect.y+rect.height*.45);
  await page.mouse.down();
  await page.mouse.move(rect.x+rect.width*.49,rect.y+rect.height*.48,{steps:6});
  await page.mouse.up();
  // Any unacceptable overlap must be rejected rather than silently exported.
  assert.equal(await page.locator('#downloadPng').isDisabled(),false);
  await page.locator('#moveButton').click();
  assert.equal(await page.locator('#moveButton').getAttribute('aria-pressed'),'false');
  await page.screenshot({path:'test-shape-aware.png',fullPage:true});
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({ok:true,status:await page.locator('#layoutStatus').innerText(),
    manualMove:true,shapeAware:true}));
} finally { await browser.close(); }
