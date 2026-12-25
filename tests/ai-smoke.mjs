import assert from 'node:assert/strict';
import { chromium } from 'playwright';
const browser=await chromium.launch({headless:true,args:['--no-sandbox']});
const page=await browser.newPage({viewport:{width:1100,height:900}});
page.on('dialog',d=>d.accept().catch(()=>{}));
const errors=[];
page.on('pageerror',e=>errors.push(e.message));
try{
  await page.goto('http://127.0.0.1:4173/',{waitUntil:'networkidle'});
  const data=await page.evaluate(()=>{
    const c=document.createElement('canvas');c.width=400;c.height=400;
    const x=c.getContext('2d');
    x.fillStyle='#f8f8f8';x.fillRect(0,0,400,400);
    x.fillStyle='#e625b5';x.beginPath();x.arc(200,200,115,0,Math.PI*2);x.fill();
    return c.toDataURL('image/png');
  });
  await page.locator('#uploadInput').setInputFiles([{name:'complex-photo.png',mimeType:'image/png',
    buffer:Buffer.from(data.split(',')[1],'base64')}]);
  await page.waitForFunction(()=>document.querySelectorAll('.design').length===1);
  await page.locator('#bgOpenButton').click();
  await page.waitForFunction(()=>!document.querySelector('#bgAi')?.disabled,null,{timeout:60000});
  await page.locator('#bgAi').click();
  await page.waitForFunction(()=>{
    const status=document.querySelector('#bgStatus')?.textContent||'';
    return status.includes('AI cutout ready')||status.includes('AI could not finish');
  },null,{timeout:420000});
  const status=await page.locator('#bgStatus').innerText();
  if(!status.includes('AI cutout ready'))throw Error('Open-source AI failed: '+status);
  assert.equal(await page.locator('#bgApply').isDisabled(),false);
  const mask=await page.locator('#bgCanvas').evaluate(canvas=>{
    const ctx=canvas.getContext('2d');
    const read=(x,y)=>ctx.getImageData(Math.floor(canvas.width*x),Math.floor(canvas.height*y),1,1).data[3];
    return {center:read(.5,.5),corner:read(.05,.05),edge:read(.5,.14)};
  });
  assert.ok(mask.center>mask.corner+60,'AI mask should preserve the subject and remove the white background: '+JSON.stringify(mask));
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({aiSuccess:true,status,mask}));
}finally{await browser.close();}
