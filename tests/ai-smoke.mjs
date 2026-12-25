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
    for(let y=0;y<400;y+=8)for(let v=0;v<400;v+=8){
      x.fillStyle='rgb('+((v*3+y*7)%256)+','+((v*9+y*3)%256)+','+((v+y*11)%256)+')';
      x.fillRect(v,y,8,8);
    }
    x.fillStyle='#e625b5';x.beginPath();x.arc(200,200,115,0,Math.PI*2);x.fill();
    return c.toDataURL('image/png');
  });
  await page.locator('#uploadInput').setInputFiles([{name:'complex-photo.png',mimeType:'image/png',
    buffer:Buffer.from(data.split(',')[1],'base64')}]);
  await page.waitForFunction(()=>document.querySelectorAll('.design').length===1);
  await page.locator('#bgOpenButton').click();
  await page.waitForFunction(()=>!document.querySelector('#bgAi')?.disabled,{timeout:30000});
  await page.locator('#bgAi').click();
  await page.waitForFunction(()=>{
    const status=document.querySelector('#bgStatus')?.textContent||'';
    return status.includes('AI cutout ready')||status.includes('AI could not finish');
  },{timeout:360000});
  const status=await page.locator('#bgStatus').innerText();
  if(!status.includes('AI cutout ready'))throw Error('Open-source AI failed: '+status);
  assert.equal(await page.locator('#bgApply').isDisabled(),false);
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({aiSuccess:true,status}));
}finally{await browser.close();}
