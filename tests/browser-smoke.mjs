import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const base='http://127.0.0.1:4173/';
const browser=await chromium.launch({headless:true,args:['--no-sandbox']});
const page=await browser.newPage({viewport:{width:1365,height:930},acceptDownloads:true});
const exceptions=[];
page.on('pageerror',err=>exceptions.push(err.message));
page.on('dialog',dialog=>dialog.accept().catch(()=>{}));
try{
  await page.goto(base,{waitUntil:'networkidle'});
  assert.equal(await page.title(),'DTF Sheet Studio | Free Gang Sheet & Profit Planner');
  assert.equal(await page.locator('#editSubmit').count(),1);
  await page.locator('#loadDemo').click();
  await page.waitForFunction(()=>document.querySelector('#totalShirts')?.textContent?.includes('6 / 6'),{timeout:20000});
  assert.ok((await page.locator('#bundleList .bundle').count())===1);
  assert.ok((await page.locator('.plan-choice').count())>=3);
  assert.ok((await page.locator('#sheetCanvas').evaluate(el=>el.width))>200);
  await page.screenshot({path:'test-desktop.png',fullPage:true});
  await page.locator('#ppi').selectOption('150');
  await page.waitForFunction(()=>document.querySelector('#pixels')?.textContent?.includes('3,300'),{timeout:12000});
  const proofPromise=page.waitForEvent('download',{timeout:120000});
  await page.locator('#exportProof').click();
  const proof=await proofPromise;
  assert.ok(proof.suggestedFilename().includes('PROOF-ONLY'));
  // Check print export from a streaming PNG.
  const pngPromise=page.waitForEvent('download',{timeout:120000});
  await page.locator('#exportPNG').click();
  const png=await pngPromise;
  assert.ok(png.suggestedFilename().includes('150PPI'));
  const pngPath=await png.path();
  const {readFile}=await import('node:fs/promises');
  const data=await readFile(pngPath);
  assert.equal(data.subarray(1,4).toString(),'PNG');
  // Two-sheet jobs are bundled as a ZIP with ordinary, extractable PNG files.
  const sheetCount=Number(await page.locator('#totalSheets').innerText());
  assert.ok(sheetCount>=2);
  const zipPromise=page.waitForEvent('download',{timeout:240000});
  await page.locator('#exportAll').click();
  const zip=await zipPromise;
  assert.ok(zip.suggestedFilename().endsWith('.zip'));
  // Save a re-usable art template, then insert it into a new order.
  await page.locator('button[data-action=template]').first().click();
  await page.waitForFunction(()=>document.querySelector('#savedTemplates')?.options?.length>1,{timeout:20000});
  await page.locator('#newOrder').click();
  await page.locator('#savedTemplates').selectOption({index:1});
  await page.locator('#insertTemplate').click();
  await page.waitForFunction(()=>document.querySelector('#totalShirts')?.textContent?.includes('6 / 6'),{timeout:20000});
  await page.setViewportSize({width:390,height:844});
  await page.screenshot({path:'test-mobile.png',fullPage:true});
  assert.ok(await page.locator('#bundleQty').isVisible());
  if(exceptions.length)throw Error('Browser errors: '+exceptions.join(' | '));
  console.log(JSON.stringify({success:true,sheetCount,proof:proof.suggestedFilename(),png:png.suggestedFilename(),zip:zip.suggestedFilename()}));
}finally{await browser.close();}
