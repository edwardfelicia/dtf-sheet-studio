import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const browser=await chromium.launch({headless:true,args:['--no-sandbox']});
const phoneWidth=390, phoneHeight=844;
const iphoneUA='Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const androidUA='Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
const errors=[];

async function phone(userAgent){
  const context=await browser.newContext({
    viewport:{width:phoneWidth,height:phoneHeight},
    userAgent,isMobile:true,hasTouch:true
  });
  const page=await context.newPage();
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto('http://127.0.0.1:4173/',{waitUntil:'networkidle'});
  return {page,context};
}
async function waitForOffer(page){
  await page.waitForFunction(()=>{
    const banner=document.querySelector('#installCard');
    return banner&&!banner.hidden;
  },null,{timeout:12000});
}
async function closePair(item){await item.context.close()}
try{
  // PWA metadata and actual PNG icons must satisfy Android install checks.
  const android=await phone(androidUA);
  const p=android.page;
  await waitForOffer(p);
  assert.match(await p.locator('#installTitle').innerText(),/Install DTF Layout/);
  assert.equal(await p.locator('#installHelpDialog').evaluate(d=>d.open),false);
  await p.screenshot({path:'test-install-android.png',fullPage:true});
  const manifest=await p.evaluate(async()=>{
    const element=document.querySelector('link[rel=manifest]');
    const response=await fetch(element.href);
    return response.json();
  });
  assert.equal(manifest.display,'standalone');
  assert.equal(manifest.id,'./');
  for(const size of [192,512]){
    const icon=manifest.icons.find(i=>i.sizes===size+'x'+size && i.type==='image/png');
    assert.ok(icon,'Missing required '+size+'px icon');
    const response=await p.request.get(new URL(icon.src,'http://127.0.0.1:4173/manifest.webmanifest').href);
    assert.equal(response.status(),200,'Icon is not served');
    const data=await response.body();
    assert.equal(data.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
    assert.equal(data.readUInt32BE(16),size);
    assert.equal(data.readUInt32BE(20),size);
  }
  const promptConsumed=await p.evaluate(()=>{
    window.__dtfInstallTestCalls=0;
    const event=new Event('beforeinstallprompt',{cancelable:true});
    event.prompt=()=>{
      window.__dtfInstallTestCalls++;
      return Promise.resolve({outcome:'accepted'});
    };
    event.userChoice=Promise.resolve({outcome:'accepted'});
    window.dispatchEvent(event);
    return event.defaultPrevented;
  });
  assert.equal(promptConsumed,true,'Android native event not wired');
  assert.equal(await p.locator('#installAction').innerText(),'Install app');
  await p.locator('#installAction').click();
  assert.equal(await p.evaluate(()=>window.__dtfInstallTestCalls),1);
  await p.waitForFunction(()=>document.querySelector('#installCard')?.hidden);
  // A phone Home Screen app should also reopen its core UI without network.
  await p.waitForFunction(()=>!!navigator.serviceWorker?.controller,null,{timeout:16000});
  await android.context.setOffline(true);
  await p.reload({waitUntil:'domcontentloaded'});
  assert.equal(await p.locator('#uploadInput').count(),1,'App cannot reopen offline');
  assert.equal(await p.locator('#sheetCanvas').count(),1);
  await android.context.setOffline(false);
  await closePair(android);

  // iPhone cannot show a native install popup: give accurate, concise steps.
  const iphone=await phone(iphoneUA);
  await waitForOffer(iphone.page);
  assert.equal(await iphone.page.locator('#installAction').innerText(),'How to add');
  await iphone.page.locator('#installAction').click();
  assert.equal(await iphone.page.locator('#installHelpDialog').evaluate(d=>d.open),true);
  assert.equal(await iphone.page.locator('#installIphoneSteps').isVisible(),true);
  assert.equal(await iphone.page.locator('#installAndroidSteps').isVisible(),false);
  assert.match(await iphone.page.locator('#installIphoneSteps').innerText(),/Add to Home Screen/);
  assert.match(await iphone.page.locator('#installIphoneSteps').innerText(),/Open as Web App/);
  await iphone.page.screenshot({path:'test-install-iphone.png',fullPage:true});
  await iphone.page.locator('#installHelpDone').click();
  assert.equal(await iphone.page.locator('#installHelpDialog').evaluate(d=>d.open),false);
  assert.equal(await iphone.page.locator('#installCard').isVisible(),false);
  await iphone.page.reload({waitUntil:'networkidle'});
  await iphone.page.waitForTimeout(2200);
  assert.equal(await iphone.page.locator('#installCard').isVisible(),false,
    'A dismissed install banner should not return immediately');
  await closePair(iphone);

  // Already-installed iPhone PWAs must never be asked to install again.
  const installedContext=await browser.newContext({
    viewport:{width:phoneWidth,height:phoneHeight},
    userAgent:iphoneUA,isMobile:true,hasTouch:true
  });
  const installed=await installedContext.newPage();
  await installed.addInitScript(()=>{
    Object.defineProperty(navigator,'standalone',{value:true,configurable:true});
  });
  installed.on('pageerror',e=>errors.push(e.message));
  await installed.goto('http://127.0.0.1:4173/',{waitUntil:'networkidle'});
  await installed.waitForTimeout(2200);
  assert.equal(await installed.locator('#installCard').isVisible(),false);
  await installedContext.close();

  // "Not now" dismisses politely without interfering with the artwork flow.
  const later=await phone(androidUA);
  await waitForOffer(later.page);
  await later.page.locator('#installDismiss').click();
  assert.equal(await later.page.locator('#installCard').isVisible(),false);
  await later.page.reload({waitUntil:'networkidle'});
  await later.page.waitForTimeout(2200);
  assert.equal(await later.page.locator('#installCard').isVisible(),false);
  assert.equal(await later.page.locator('#uploadInput').count(),1);
  await closePair(later);

  // Banner must not appear on desktops.
  const desktop=await browser.newPage({viewport:{width:1100,height:900}});
  desktop.on('pageerror',e=>errors.push(e.message));
  await desktop.goto('http://127.0.0.1:4173/',{waitUntil:'networkidle'});
  await desktop.waitForTimeout(2200);
  assert.equal(await desktop.locator('#installCard').isVisible(),false);
  await desktop.close();

  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({ok:true,androidNativePrompt:true,iphoneInstructions:true,
    dismissedCooldown:true,installedPwaHidden:true,desktopHidden:true,
    pngIcons:true,manifestStandalone:true,offlineReopen:true}));
}finally{await browser.close()}
