import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const browser=await chromium.launch({headless:true,args:['--no-sandbox']});
const page=await browser.newPage({viewport:{width:390,height:844},acceptDownloads:true});
const errors=[];
page.on('pageerror',err=>errors.push(err.message));
page.on('dialog',d=>d.dismiss().catch(()=>{}));
try{
  await page.goto('http://127.0.0.1:4173/',{waitUntil:'networkidle'});
  assert.equal(await page.locator('#bgOpenButton').isVisible(),false);
  const png=await page.evaluate(()=>{
    const c=document.createElement('canvas');c.width=900;c.height=900;
    const ctx=c.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,900,900);
    ctx.fillStyle='#bf1258';ctx.fillRect(160,160,580,580);
    ctx.fillStyle='white';ctx.fillRect(380,380,110,110); // preserve enclosed white space
    return c.toDataURL('image/png');
  });
  await page.locator('#uploadInput').setInputFiles([{
    name:'logo-white-background.png',mimeType:'image/png',
    buffer:Buffer.from(png.split(',')[1],'base64')
  }]);
  await page.waitForFunction(()=>document.querySelectorAll('.design').length===1);
  assert.match(await page.locator('#designList').innerText(),/Background will print/);
  assert.equal(await page.locator('#bgOpenButton').isVisible(),true);
  await page.locator('#bgOpenButton').click();
  await page.waitForFunction(()=>document.querySelector('#bgApply')?.disabled===false,{timeout:15000});
  assert.equal(await page.locator('#bgDialog').evaluate(el=>el.open),true);
  assert.match(await page.locator('#bgStatus').innerText(),/Background removed/i);
  let mask=await page.locator('#bgCanvas').evaluate(canvas=>{
    const ctx=canvas.getContext('2d');
    return [ctx.getImageData(0,0,1,1).data[3],
      ctx.getImageData(canvas.width/2,canvas.height/2,1,1).data[3],
      ctx.getImageData(canvas.width*.25,canvas.height*.25,1,1).data[3]];
  });
  assert.equal(mask[0],0,'white border should become transparent');
  assert.equal(mask[1],255,'enclosed white area should stay as art');
  assert.equal(mask[2],255,'colored logo must remain');
  // Manual erase and restore are available on the touch editor.
  await page.locator('#bgTouchup').evaluate(el=>el.open=true);
  await page.locator('#bgErase').click();
  const box=await page.locator('#bgCanvas').boundingBox();
  assert.ok(box);
  const sx=box.x+box.width*.25,sy=box.y+box.height*.25;
  await page.mouse.move(sx,sy);await page.mouse.down();await page.mouse.up();
  const afterErase=await page.locator('#bgCanvas').evaluate(c=>c.getContext('2d')
    .getImageData(Math.floor(c.width*.25),Math.floor(c.height*.25),1,1).data[3]);
  assert.equal(afterErase,0);
  await page.locator('#bgRestore').click();
  await page.mouse.move(sx,sy);await page.mouse.down();await page.mouse.up();
  const afterRestore=await page.locator('#bgCanvas').evaluate(c=>c.getContext('2d')
    .getImageData(Math.floor(c.width*.25),Math.floor(c.height*.25),1,1).data[3]);
  assert.equal(afterRestore,255);
  await page.screenshot({path:'test-background-editor.png',fullPage:true});
  await page.locator('#bgApply').click();
  await page.waitForFunction(()=>!document.querySelector('#bgDialog')?.open,{timeout:20000});
  assert.match(await page.locator('#designList').innerText(),/Transparent art/);
  const saved=await page.locator('.design-img').evaluate(async el=>{
    await el.decode();
    const c=document.createElement('canvas');c.width=el.naturalWidth;c.height=el.naturalHeight;
    c.getContext('2d').drawImage(el,0,0);
    const ctx=c.getContext('2d');
    return {width:c.width,height:c.height,alphaBorder:ctx.getImageData(0,0,1,1).data[3],
      alphaArt:ctx.getImageData(220,220,1,1).data[3]};
  });
  assert.deepEqual([saved.width,saved.height],[900,900]);
  assert.equal(saved.alphaBorder,0);
  assert.equal(saved.alphaArt,255);
  // The editor must be dismissible without altering art.
  await page.locator('#bgOpenButton').click();
  await page.waitForFunction(()=>document.querySelector('#bgDialog')?.open);
  await page.locator('#bgCancel').click();
  assert.equal(await page.locator('#bgDialog').evaluate(el=>el.open),false);
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({passed:true,originalResolutionPreserved:true,
    mobile:true,plainColorAuto:true,manualEraseRestore:true}));
}finally{await browser.close()}
