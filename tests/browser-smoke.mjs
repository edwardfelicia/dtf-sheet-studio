import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { inflateSync } from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';

const browser = await chromium.launch({headless: true, args: ['--no-sandbox']});
const page = await browser.newPage({ viewport: {width: 1100, height: 900}, acceptDownloads: true });
const exceptions = [];
page.on('pageerror', error => exceptions.push(error.message));
page.on('dialog', dialog => dialog.accept().catch(() => {}));

function dataToBuffer(value) { return Buffer.from(value.split(',')[1], 'base64'); }
try {
  await page.goto('http://127.0.0.1:4173/', {waitUntil: 'networkidle'});
  assert.equal(await page.title(), 'DTF Layout | Arrange Your 1-Meter Sheet');
  assert.equal(await page.locator('#uploadInput').count(), 1);
  assert.equal(await page.locator('[id*=Profit]').count(), 0);
  assert.equal(await page.locator('#downloadPng').isDisabled(), true);

  const artwork = await page.evaluate(() => {
    const paint = (width, height, text, color) => {
      const canvas = document.createElement('canvas');
      canvas.width = width;canvas.height = height;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = color;
      ctx.beginPath();ctx.ellipse(width/2,height/2,width*.4,height*.38,0,0,Math.PI*2);ctx.fill();
      ctx.font = 'bold ' + (width*.13) + 'px sans-serif';
      ctx.fillStyle = '#ffffff';ctx.textAlign = 'center';
      ctx.fillText(text,width/2,height/2);
      return canvas.toDataURL('image/png');
    };
    return [paint(3600,2900,'LARGE ART','#202b59'),paint(2000,2500,'SMALL ART','#96326a')];
  });
  await page.locator('#uploadInput').setInputFiles([
    {name:'large-logo.png',mimeType:'image/png',buffer:dataToBuffer(artwork[0])},
    {name:'small-character.png',mimeType:'image/png',buffer:dataToBuffer(artwork[1])}
  ]);
  await page.waitForFunction(() => document.querySelectorAll('.design').length === 2,
    { timeout: 45000 });
  assert.equal(await page.locator('.design').count(), 2);
  assert.match(await page.locator('#layoutStatus').innerText(), /6 copies arranged/);
  const initialSheets = await page.locator('#layoutStatus').innerText();
  assert.ok((await page.locator('#sheetCanvas').evaluate(node => node.width)) >= 240);
  // Magnifying the preview must not modify film dimensions or required copies.
  const fitPixels=await page.locator('#sheetCanvas').evaluate(el=>el.width);
  const fitStatus=await page.locator('#layoutStatus').innerText();
  assert.equal(await page.locator('#zoomLabel').innerText(),'Fit');
  await page.locator('#zoomIn').click();
  assert.equal(await page.locator('#zoomLabel').innerText(),'150%');
  assert.ok(await page.locator('#sheetCanvas').evaluate(el=>el.width)>fitPixels);
  await page.locator('#zoomIn').click();
  await page.locator('#zoomIn').click();
  assert.ok(await page.locator('#sheetViewport').evaluate(el=>el.scrollWidth>el.clientWidth));
  await page.locator('#zoomFit').click();
  assert.equal(await page.locator('#sheetCanvas').evaluate(el=>el.width),fitPixels);
  assert.equal(await page.locator('#layoutStatus').innerText(),fitStatus);
  assert.equal(await page.locator('#zoomLabel').innerText(),'Fit');

  // Switching between inches and centimeters must never change real print size.
  const originalWidth=await page.locator('[data-field="width"]').first().inputValue();
  const originalHeading=await page.locator('#sheetSubtitle').innerText();
  await page.locator('#unitSelect').selectOption('cm');
  assert.equal(await page.locator('[data-field="width"]').first().inputValue(),'27.94');
  assert.match(await page.locator('#sheetSubtitle').innerText(),/55.88 × 99.06 cm/);
  await page.locator('#printerOptions').evaluate(el=>el.open=true);
  assert.equal(await page.locator('#sheetW').inputValue(),'55.88');
  assert.equal(await page.locator('#sheetH').inputValue(),'99.06');
  await page.locator('#unitSelect').selectOption('in');
  assert.equal(await page.locator('[data-field="width"]').first().inputValue(),originalWidth);
  assert.equal(await page.locator('#sheetSubtitle').innerText(),originalHeading);

  // User can adjust individual copy counts; no profit UI is shown.
  await page.locator('[data-field="qty"]').nth(1).fill('6');
  await page.locator('[data-field="qty"]').nth(1).dispatchEvent('change');
  await page.waitForFunction(() => document.querySelector('#layoutStatus')?.textContent?.includes('9 copies arranged'));
  assert.equal(await page.locator('#designList .design').count(), 2);

  // Extra copies require confirmation and cannot change the requested quantity or sheet count.
  const originalStatus=await page.locator('#layoutStatus').innerText();
  const originalSheetCount=(originalStatus.match(/\d+ sheets?/) || [])[0];
  assert.equal(await page.locator('#fillExtraButton').innerText(),'＋ Fill empty space');
  await page.locator('#fillExtraButton').click();
  assert.match(await page.locator('#layoutStatus').innerText(),/optional extras/);
  assert.equal((await page.locator('#layoutStatus').innerText()).match(/\d+ sheets?/)[0],originalSheetCount);
  assert.equal(await page.locator('#extraSummary').isVisible(),true);
  assert.equal(await page.locator('[data-field="qty"]').first().inputValue(),'3');
  assert.equal(await page.locator('[data-field="qty"]').nth(1).inputValue(),'6');
  await page.screenshot({path:'test-desktop.png',fullPage:true});
  await page.locator('#fillExtraButton').click();
  assert.match(await page.locator('#layoutStatus').innerText(),/9 copies arranged/);
  assert.doesNotMatch(await page.locator('#layoutStatus').innerText(),/optional extras/);
  assert.equal(await page.locator('#extraSummary').isVisible(),false);

  // Full-resolution PNG on a phone-sized viewport; require a real Save click.
  await page.setViewportSize({width:390,height:844});
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'canShare', {configurable:true,value:({files}) => files[0] instanceof File});
    Object.defineProperty(navigator, 'share', {configurable:true,value:async ({files}) => {
      window.sharedPrint = {name:files[0].name,size:files[0].size,active:navigator.userActivation?.isActive};
    }});
  });
  let downloadCount=0;
  page.on('download',()=>downloadCount++);
  await page.locator('#downloadPng').click();
  await page.locator('#preparedFile').waitFor({state:'visible',timeout:180000});
  assert.equal(downloadCount,0,'Preparing must not trigger a download');
  const readyUrl=await page.locator('#savePrepared').getAttribute('href');
  await page.locator('#sharePrepared').click();
  assert.match(await page.locator('#preparedStatus').innerText(),/Share action completed/);
  assert.match(await page.evaluate(()=>window.sharedPrint.name),/300PPI\.png$/);
  assert.equal(await page.evaluate(()=>window.sharedPrint.active),true);
  const pngWait = page.waitForEvent('download', {timeout: 180000});
  await page.locator('#savePrepared').click();
  const png = await pngWait;
  const image = await readFile(await png.path());
  assert.equal(image.subarray(1,4).toString(), 'PNG');
  assert.equal(image.readUInt32BE(16), 6600);
  assert.equal(image.readUInt32BE(20), 11700);
  assert.equal(image[25],6,'RGBA transparency must be preserved');
  const retryWait=page.waitForEvent('download');
  await page.locator('#savePrepared').click();
  const retry=await retryWait;
  assert.equal(await page.locator('#savePrepared').getAttribute('href'),readyUrl);
  assert.deepEqual(await readFile(await retry.path()),image);
  let off = 8, phys = 0; const payload = [];
  while (off < image.length) {
    const length = image.readUInt32BE(off);
    const type = image.subarray(off+4, off+8).toString();
    if (type === 'IDAT') payload.push(image.subarray(off+8, off+8+length));
    if (type === 'pHYs') phys = image.readUInt32BE(off+8);
    off += length + 12;
  }
  assert.equal(phys, 11811);
  const pixels=inflateSync(Buffer.concat(payload));
  assert.equal(pixels.length, 11700 * (1 + 6600 * 4));
  // Reconstruct scanlines before inspecting pixels: PNG row filters are reversible.
  let prev=new Uint8Array(6600*4),nonzeroAlpha=false;
  const paeth=(a,b,c)=>{const p=a+b-c,pa=Math.abs(p-a),pb=Math.abs(p-b),pc=Math.abs(p-c);return pa<=pb&&pa<=pc?a:pb<=pc?b:c;};
  for(let y=0;y<11700;y++){
    const start=y*(1+6600*4),type=pixels[start],row=pixels.subarray(start+1,start+1+6600*4);
    assert.ok([0,1,2,4].includes(type));
    for(let i=0;i<row.length;i++){
      const a=i>=4?row[i-4]:0,b=prev[i],c=i>=4?prev[i-4]:0;
      row[i]+=type===1?a:type===2?b:type===4?paeth(a,b,c):0;
      if(i%4===3&&row[i])nonzeroAlpha=true;
    }
    if(y===0)assert.equal(row[3],0,'Film corner remains transparent');
    prev=row;
  }
  assert.ok(nonzeroAlpha,'Artwork is present');
  // Make a lower-resolution ZIP only after checking the actual 300 PPI PNG.
  await page.setViewportSize({width:1100,height:900});
  await page.locator('#printerOptions').evaluate(el => el.open = true);
  await page.locator('#ppi').selectOption('150');
  await page.waitForFunction(() => document.querySelector('#downloadHint')?.textContent?.includes('150 PPI'));
  assert.equal(await page.locator('#preparedFile').isVisible(),false,'Changed print settings invalidate the prepared file');

  // Increase quantity to span multiple sheets; ZIP must be extractable.
  await page.locator('[data-field="qty"]').first().fill('12');
  await page.locator('[data-field="qty"]').first().dispatchEvent('change');
  await page.waitForFunction(() => {
    const label=document.querySelector('#layoutStatus')?.textContent || '';
    return label.includes('18 copies arranged') && !label.includes('· 1 sheet ·');
  }, {timeout:15000});
  await page.locator('#downloadZip').click();
  await page.locator('#preparedFile').waitFor({state:'visible',timeout:240000});
  assert.equal(await page.locator('#savePrepared').innerText(),'↓ Save ZIP');
  const zipWait=page.waitForEvent('download',{timeout:240000});
  await page.locator('#savePrepared').click();
  const zip=await zipWait;
  assert.ok(zip.suggestedFilename().endsWith('.zip'));
  assert.match(execFileSync('unzip',['-t',await zip.path()],{encoding:'utf8'}),/No errors detected/);

  // Portable backup, reload and mobile layout.
  // Unit choice also survives local autosave and refresh.
  await page.locator('#unitSelect').selectOption('cm');
  await page.locator('#saveBackup').evaluate(el => { el.closest('details').open = true; });
  const backupWait=page.waitForEvent('download');
  await page.locator('#saveBackup').click();
  const backup=await backupWait;
  assert.ok(backup.suggestedFilename().endsWith('.json'));
  await page.waitForTimeout(1100);
  await page.reload({waitUntil:'networkidle'});
  await page.waitForFunction(() => document.querySelectorAll('.design').length===2);
  assert.equal(await page.locator('#unitSelect').inputValue(),'cm');
  assert.match(await page.locator('#sheetSubtitle').innerText(),/55.88 × 99.06 cm/);
  assert.match(await page.locator('#layoutStatus').innerText(),/18 copies arranged/);
  await page.setViewportSize({width:390,height:844});
  // Responsive redraw occurs on requestAnimationFrame after the resize event.
  await page.waitForFunction(()=>window.innerWidth===390 &&
    document.querySelector('#sheetCanvas')?.getBoundingClientRect().width<280);
  const mobileFit=await page.locator('#sheetCanvas').evaluate(el=>el.width);
  await page.locator('#zoomIn').click();
  await page.locator('#zoomIn').click();
  assert.ok(await page.locator('#sheetCanvas').evaluate(el=>el.width)>mobileFit);
  assert.ok(await page.locator('#sheetViewport').evaluate(el=>el.scrollWidth>el.clientWidth));
  await page.locator('#sheetViewport').evaluate(el=>{el.scrollLeft=100;el.scrollTop=100;});
  assert.ok(await page.locator('#sheetViewport').evaluate(el=>el.scrollLeft)>0);
  await page.screenshot({path:'test-mobile-zoom.png',fullPage:true});
  await page.locator('#zoomFit').click();
  assert.equal(await page.locator('#sheetCanvas').evaluate(el=>el.width),mobileFit);
  await page.screenshot({path:'test-mobile.png',fullPage:true});
  const mobileWidth=await page.evaluate(()=>({scroll:document.documentElement.scrollWidth,view:innerWidth}));
  assert.ok(mobileWidth.scroll<=mobileWidth.view+2,'Unexpected horizontal scrolling: '+JSON.stringify(mobileWidth));
  assert.equal(await page.locator('#downloadPng').isVisible(),true);
  if(exceptions.length)throw Error('Browser exception: '+exceptions.join(' | '));
  console.log(JSON.stringify({ok:true,initialSheets,png:png.suggestedFilename(),
    zip:zip.suggestedFilename(),backup:backup.suggestedFilename(),mobileWidth}));
} finally { await browser.close(); }
