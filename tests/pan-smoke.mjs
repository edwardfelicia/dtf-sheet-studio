import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';

const browser=await chromium.launch({headless:true,args:['--no-sandbox']});
const errors=[];
const ringSource=async page=>page.evaluate(()=>{
  const c=document.createElement('canvas');c.width=800;c.height=800;
  const ctx=c.getContext('2d');
  ctx.fillStyle='#663bad';ctx.fillRect(0,0,800,800);
  ctx.clearRect(175,175,450,450);
  return c.toDataURL('image/png');
});
async function addRing(page,source){
  await page.locator('#uploadInput').setInputFiles([{
    name:'hollow-transparent-ring.png',mimeType:'image/png',
    buffer:Buffer.from(source.split(',')[1],'base64')
  }]);
  await page.waitForFunction(()=>document.querySelectorAll('.design').length===1);
  // One outline only: the middle and lower film must be truly empty.
  await page.locator('[data-field="qty"]').first().evaluate(el=>{
    el.value='1';el.dispatchEvent(new Event('change',{bubbles:true}));
  });
  await page.waitForFunction(()=>document.querySelector('#layoutStatus')?.textContent?.includes('1 copies arranged'));
  await page.waitForFunction(()=>!document.querySelector('#downloadPng')?.disabled);
}
async function zoom(page,steps=3){
  for(let i=0;i<steps;i++)await page.locator('#zoomIn').click();
  assert.match(await page.locator('#zoomLabel').innerText(),/\d+%/);
  assert.ok(await page.locator('#sheetViewport').evaluate(v=>v.scrollWidth>v.clientWidth));
}
async function scrollStart(page){
  await page.locator('#sheetViewport').evaluate(v=>{
    v.scrollLeft=Math.min(80,v.scrollWidth-v.clientWidth-80);
    v.scrollTop=Math.min(80,v.scrollHeight-v.clientHeight-80);
  });
}
async function measure(page){
  return page.locator('#sheetViewport').evaluate(v=>({
    left:v.scrollLeft,top:v.scrollTop,maxX:v.scrollWidth-v.clientWidth,
    maxY:v.scrollHeight-v.clientHeight
  }));
}
function moved(before,after){
  assert.ok(after.left>before.left+22,'Expected horizontal pan: '+JSON.stringify({before,after}));
  assert.ok(after.top>before.top+18,'Expected vertical pan: '+JSON.stringify({before,after}));
}
async function drag(page,x,y,dx=-70,dy=-52){
  await page.mouse.move(x,y);
  await page.mouse.down();
  await page.mouse.move(x+dx,y+dy,{steps:7});
  await page.mouse.up();
}
try{
  const page=await browser.newPage({viewport:{width:1100,height:900},acceptDownloads:true});
  page.on('pageerror',error=>errors.push(error.message));
  page.on('dialog',d=>d.accept().catch(()=>{}));
  await page.goto('http://127.0.0.1:4173/',{waitUntil:'networkidle'});
  const art=await ringSource(page);
  await addRing(page,art);

  // 22 x 39 is a preset, not a fixed printer requirement.
  assert.match(await page.locator('#sheetSubtitle').innerText(),/default size/);
  await page.locator('#editFilmSize').click();
  assert.equal(await page.locator('#printerOptions').evaluate(el=>el.open),true);
  await page.locator('#sheetW').fill('24');
  await page.locator('#sheetW').dispatchEvent('change');
  assert.match(await page.locator('#sheetSubtitle').innerText(),/custom size/);
  assert.equal(await page.locator('#sheetW').inputValue(),'24');
  await page.locator('#resetFilmSize').click();
  assert.equal(await page.locator('#sheetW').inputValue(),'22');
  assert.match(await page.locator('#sheetSubtitle').innerText(),/default size/);

  await zoom(page);
  await scrollStart(page);
  const vbox=await page.locator('#sheetViewport').boundingBox();
  const before=await measure(page);
  await drag(page,vbox.x+Math.min(190,vbox.width*.5),vbox.y+Math.min(210,vbox.height*.5));
  const after=await measure(page);
  moved(before,after);

  // Manual arrangement must STILL allow panning on empty film.
  await page.locator('#moveButton').click();
  await page.locator('#sheetViewport').scrollIntoViewIfNeeded();
  await scrollStart(page);
  const box2=await page.locator('#sheetViewport').boundingBox();
  // Large blank region well below the only 11-inch design.
  await page.locator('#sheetViewport').evaluate(v=>{
    v.scrollTop=Math.min(v.scrollHeight-v.clientHeight-90,v.scrollHeight*.45);
  });
  const blankStart=await measure(page);
  const blankX=box2.x+Math.min(180,box2.width*.48);
  const blankY=box2.y+Math.min(210,box2.height*.55);
  assert.ok(blankX>0&&blankY>0&&blankY<900,'Manual pan test point is off screen.');
  const hit=await page.evaluate(({x,y})=>document.elementFromPoint(x,y)?.id||'',{x:blankX,y:blankY});
  assert.ok(['sheetCanvas','sheetViewport'].includes(hit),'Blank pan gesture did not hit film: '+hit);
  await drag(page,blankX,blankY);
  const blankAfter=await measure(page);
  moved(blankStart,blankAfter);
  assert.equal(await page.locator('#downloadPng').isDisabled(),false);

  // A fully transparent hole INSIDE a design's bounding rectangle should pan,
  // not accidentally grab/move the ring itself.
  await page.locator('#sheetViewport').evaluate(v=>{v.scrollLeft=0;v.scrollTop=0;});
  const ring=await page.locator('#sheetCanvas').evaluate(canvas=>{
    const {width,height}=canvas;
    const data=canvas.getContext('2d').getImageData(0,0,width,height).data;
    let minX=width,maxX=-1,minY=height,maxY=-1;
    for(let y=0;y<height;y+=2)for(let x=0;x<width;x+=2){
      const k=(y*width+x)*4;
      if(Math.abs(data[k]-102)>12||Math.abs(data[k+1]-59)>12||Math.abs(data[k+2]-173)>12||data[k+3]<150)continue;
      minX=Math.min(minX,x);maxX=Math.max(maxX,x);
      minY=Math.min(minY,y);maxY=Math.max(maxY,y);
    }
    if(maxX<0)throw Error('Could not locate ring ink');
    const rect=canvas.getBoundingClientRect();
    return {x:(minX+maxX)/2*rect.width/width,y:(minY+maxY)/2*rect.height/height};
  });
  const canvasBox=await page.locator('#sheetCanvas').boundingBox();
  const hole={x:canvasBox.x+ring.x,y:canvasBox.y+ring.y};
  const area=await page.locator('#sheetViewport').boundingBox();
  assert.ok(hole.x>area.x+5 && hole.x<area.x+area.width-5);
  assert.ok(hole.y>area.y+5 && hole.y<area.y+area.height-5);
  const holeBefore=await measure(page);
  await drag(page,hole.x,hole.y,-43,-35);
  const holeAfter=await measure(page);
  moved(holeBefore,holeAfter);
  await page.locator('#saveBackup').evaluate(el=>el.closest('details').open=true);
  const dl=page.waitForEvent('download',{timeout:30000});
  await page.locator('#saveBackup').click();
  const backup=JSON.parse(await readFile(await (await dl).path(),'utf8'));
  assert.equal(Object.keys(backup.manuals||{}).length,0,'Blank film pan must not move art or save manual placement');
  assert.equal(backup.settings.sheetW,22);
  assert.equal(backup.settings.sheetH,39);
  await page.screenshot({path:'test-pan-desktop.png',fullPage:true});

  // Genuine touch gestures via CDP, rather than mouse simulation on a phone.
  const phoneContext=await browser.newContext({
    viewport:{width:390,height:844},hasTouch:true,isMobile:true,acceptDownloads:true
  });
  const phone=await phoneContext.newPage();
  phone.on('pageerror',error=>errors.push(error.message));
  await phone.goto('http://127.0.0.1:4173/',{waitUntil:'networkidle'});
  await addRing(phone,art);
  await zoom(phone,3);
  await phone.locator('#sheetViewport').scrollIntoViewIfNeeded();
  await scrollStart(phone);
  const mobileBefore=await measure(phone);
  const phoneBox=await phone.locator('#sheetViewport').boundingBox();
  const startX=phoneBox.x+phoneBox.width*.5;
  const startY=phoneBox.y+Math.min(190,phoneBox.height*.5);
  const cdp=await phoneContext.newCDPSession(phone);
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{id:1,x:startX,y:startY}]});
  for(let i=1;i<=8;i++){
    await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{
      id:1,x:startX-i*9,y:startY-i*7
    }]});
  }
  await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  const mobileAfter=await measure(phone);
  moved(mobileBefore,mobileAfter);
  await phone.locator('#moveButton').click();
  await phone.locator('#sheetViewport').scrollIntoViewIfNeeded();
  await scrollStart(phone);
  // Move to unused lower film so one finger pans instead of grabbing ink.
  await phone.locator('#sheetViewport').evaluate(v=>{
    v.scrollTop=Math.min(v.scrollHeight-v.clientHeight-80,v.scrollHeight*.45);
  });
  const touchManualBefore=await measure(phone);
  const touchBox=await phone.locator('#sheetViewport').boundingBox();
  const manualX=touchBox.x+touchBox.width*.55,manualY=touchBox.y+touchBox.height*.63;
  const phoneHit=await phone.evaluate(({x,y})=>document.elementFromPoint(x,y)?.id||'',
    {x:manualX,y:manualY});
  assert.ok(['sheetCanvas','sheetViewport'].includes(phoneHit),
    'Phone manual pan did not start on the film: '+phoneHit);
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{id:2,x:manualX,y:manualY}]});
  for(let i=1;i<=7;i++)await cdp.send('Input.dispatchTouchEvent',{
    type:'touchMove',touchPoints:[{id:2,x:manualX-i*10,y:manualY-i*8}]
  });
  await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  const touchManualAfter=await measure(phone);
  moved(touchManualBefore,touchManualAfter);
  await phone.screenshot({path:'test-pan-mobile.png',fullPage:true});
  const pageWidth=await phone.evaluate(()=>({scroll:document.documentElement.scrollWidth,inner:innerWidth}));
  assert.ok(pageWidth.scroll<=pageWidth.inner+2,'Unexpected phone horizontal overflow: '+JSON.stringify(pageWidth));
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({passed:true,mousePan:true,phoneTouchPan:true,
    manualBlankPan:true,transparentHolePan:true,customFilmSize:true,printUnchanged:true}));
}finally{await browser.close()}
