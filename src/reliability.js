// Local, intentionally low-cardinality diagnostics. No telemetry endpoint.
export const APP_VERSION='2.2.1';
const events=[];
const allowedCodes=new Set(['startup-failed','runtime-error','promise-rejection','save-failed','restore-failed',
  'recovery-failed','recovery-opened','artwork-import-failed','backup-import-failed','export-failed',
  'share-failed','ai-failed','offline-cache-failed','update-waiting','attachment-ready',
  'attachment-unavailable','attachment-stage-failed','attachment-expired','attachment-save-requested',
  'blob-save-requested','picker-save-requested','picker-save-complete','picker-save-failed',
  'export-started','export-blocked','export-cancelled','export-ready','share-requested','share-complete',
  'share-cancelled','share-unavailable','picker-save-cancelled','attachment-worker-missing',
  'attachment-worker-unsupported','attachment-cache-unavailable','attachment-scope-missing',
  'attachment-controller-changed','attachment-probe-ok','attachment-probe-invalid','attachment-probe-failed',
  'attachment-response-issued','attachment-response-error','attachment-response-not-observed',
  'save-gesture-missing','download-problem-reported','download-security-blocked','version-mismatch','backup-save-requested']);
const allowedTypes=new Set(['Error','TypeError','RangeError','SyntaxError','QuotaExceededError','AbortError',
  'NotAllowedError','NotSupportedError','InvalidStateError','DataError','SecurityError','NetworkError','UnknownError',
  'NotReadableError','NotFoundError','TimeoutError','OperationError','DataCloneError','InvalidAccessError','InvalidModificationError']);
export function diagnosticEvent(code,error) {
  if (!allowedCodes.has(code)) return null;
  const type=allowedTypes.has(error?.name)?error.name:(error?'OtherError':null);
  return {code,...(type?{type}:{})};
}
export function recordDiagnostic(code,error) {
  const event=diagnosticEvent(code,error);
  if (!event) return;
  events.push({...event,elapsedSeconds:typeof performance!=='undefined'?Math.round(performance.now()/1000):0});
  if (events.length>60) events.shift();
}
// Only fixed categories and numeric print metadata enter the support report.
const choices={
  format:['PNG','ZIP'],primaryRoute:['blob','attachment','unavailable'],
  attachment:['pending','ready','unavailable','error','expired'],
  probe:['ok','invalid','failed','not-run'],
  share:['available','unsupported','rejected','error'],lastRoute:['blob','attachment','picker','share'],
  lastOutcome:['preparing','ready','blocked','cancelled','error','requested','response-issued','response-error','not-observed','write-complete','share-complete'],
  userGesture:['active','inactive','unknown']
};
let downloadInfo={},storageInfo=null,workerVersion=null,versionProbe=0,workerChecked=null;
export function updateDownloadDiagnostics(patch){
  for(const [key,value] of Object.entries(patch||{})){
    if(choices[key]?.includes(value))downloadInfo[key]=value;
    else if(['fileBytes','widthPx','heightPx','ppi','sheetCount','attempts','responseStatus'].includes(key)&&Number.isSafeInteger(value)&&value>=0)
      downloadInfo[key]=value;
    else if(['picker','trustedClick'].includes(key)&&typeof value==='boolean')downloadInfo[key]=value;
  }
}
export function startDownloadDiagnostics(info){
  downloadInfo={attempts:0,lastOutcome:'preparing',probe:'not-run',attachment:'pending'};
  updateDownloadDiagnostics(info);
  recordDiagnostic('export-started');
  readStorageEstimate();
}
export function recordSaveAttempt(route,event){
  const activation=navigator.userActivation;
  const userGesture=activation?(activation.isActive?'active':'inactive'):'unknown';
  updateDownloadDiagnostics({lastRoute:route,lastOutcome:'requested',attempts:(downloadInfo.attempts||0)+1,userGesture,
    ...(event?{trustedClick:event.isTrusted===true}:{})});
  if(userGesture==='inactive')recordDiagnostic('save-gesture-missing');
}
function readStorageEstimate(){
  try{navigator.storage?.estimate?.().then(info=>{
    const rounded=n=>Number.isFinite(n)?Math.round(n/1048576):null;
    storageInfo={originUsageMiB:rounded(info.usage),originQuotaMiB:rounded(info.quota)};
  }).catch(()=>{});}catch(_){}
}
export function browserSummary(ua='',platform='',touch=0){
  const ios=/iPhone|iPad|iPod/i.test(ua)||(platform==='MacIntel'&&touch>1);
  const android=/Android/i.test(ua);
  const os=ios?'iOS/iPadOS':android?'Android':/Windows/i.test(ua)?'Windows':/Macintosh|Mac OS/i.test(ua)?'macOS':/Linux/i.test(ua)?'Linux':'Unknown';
  const embedded=/FBAN|FBAV|FB_IAB|Instagram|MicroMessenger|Line\/|Snapchat|TikTok/i.test(ua)?'In-app browser':android&&(/; wv\b|Version\/4\.0.*Chrome\//i.test(ua))?'Android WebView':'Not detected';
  const patterns=[['Edge',/(?:EdgA|EdgiOS|Edg)\/(\d+)/i],['Samsung Internet',/SamsungBrowser\/(\d+)/i],
    ['Opera',/(?:OPR|OPiOS)\/(\d+)/i],['Firefox',/(?:Firefox|FxiOS)\/(\d+)/i],
    ['Chrome',/(?:Chrome|CriOS)\/(\d+)/i],['Safari',/Version\/(\d+).*Safari\//i]];
  const match=patterns.map(([family,re])=>({family,m:ua.match(re)})).find(x=>x.m);
  return {os,family:match?.family||(ios?'WebKit/unknown':'Unknown'),major:match?Number(match.m[1]):null,embedded};
}
function updateReleaseState(){
  const state=document.getElementById('releaseState');
  if(!state)return;
  const mismatch=workerVersion&&workerVersion!==APP_VERSION;
  state.textContent=offlineStatus==='waiting'?'Update ready':mismatch?'Cache differs':'';
  state.hidden=!state.textContent;
}
function inspectControllerVersion(){
  const controller=navigator.serviceWorker?.controller||null;
  if(controller===workerChecked)return;
  workerChecked=controller;
  workerVersion=null;
  const probe=++versionProbe;
  updateReleaseState();
  if(!controller)return;
  const channel=new MessageChannel();
  const timer=setTimeout(()=>channel.port1.close(),1500);
  channel.port1.onmessage=event=>{
    clearTimeout(timer);channel.port1.close();
    if(probe!==versionProbe)return;
    const version=event.data?.version;
    if(typeof version==='string'&&/^\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(version)){
      workerVersion=version;
      if(version!==APP_VERSION)recordDiagnostic('version-mismatch');
      updateReleaseState();
    }
  };
  try{controller.postMessage({type:'DTF_RELEASE_INFO_V1'},[channel.port2]);}
  catch(_){clearTimeout(timer);channel.port1.close();}
}
let saveState='new', savedAt=null, checkpoint=false;
export function setSaveState(status,modifiedAt=null,hasPrevious=false) {
  saveState=status;savedAt=modifiedAt;checkpoint=hasPrevious;
  const el=document.getElementById('localSaveStatus');
  if (!el) return;
  const labels={
    new:'No changes saved yet.',
    pending:'Saving changes on this device…',
    saved:'Saved on this device'+(hasPrevious?' · previous checkpoint available':'')+
      (Number.isFinite(modifiedAt)?' · '+new Date(modifiedAt).toLocaleTimeString():'')+'.',
    restored:'Last saved layout restored.',
    error:'Autosave failed. Export an editable JSON backup before closing.',
    'restore-error':'Last saved layout could not be opened. Use recovery or a JSON backup.'
  };
  el.textContent=labels[status] || labels.new;
}
let offlineStatus='not-checked';
function health(status) {
  offlineStatus=status;
  updateReleaseState();
  const el=document.getElementById('appHealthStatus');
  if (!el) return;
  const states={ 'not-checked':'Checking offline support…',
    ready:'Core app cached for offline use.',
    installing:'Preparing offline app cache…',
    waiting:'An update is ready. Save your layout, close all DTF Layout tabs/windows, then reopen online.',
    unavailable:'Offline cache unavailable. Online editing may still work.',
    unsupported:'Offline installation is not supported in this browser.' };
  el.textContent=(navigator.onLine?'Online · ':'Offline · ')+(states[status]||states['not-checked']);
}
export async function watchServiceWorker() {
  if (!('serviceWorker' in navigator)){health('unsupported');return;}
  try {
    health('installing');
    const registration=await navigator.serviceWorker.register('./sw.js');
    const inspect=()=>{
      inspectControllerVersion();
      if (registration.waiting && navigator.serviceWorker.controller) {
        if(offlineStatus!=='waiting')recordDiagnostic('update-waiting');
        health('waiting');
      } else if (navigator.serviceWorker.controller) health('ready');
      else health('installing');
    };
    inspect();
    const observeInstalling=()=>{
      const worker=registration.installing;
      worker?.addEventListener('statechange',()=>{
        if(worker.state==='redundant'&&!navigator.serviceWorker.controller){
          recordDiagnostic('offline-cache-failed');health('unavailable');
        } else inspect();
      });
    };
    observeInstalling();
    registration.addEventListener('updatefound',observeInstalling);
    navigator.serviceWorker.addEventListener('controllerchange',inspect);
    window.addEventListener('online',inspect);
    window.addEventListener('offline',inspect);
  } catch(error){recordDiagnostic('offline-cache-failed',error);health('unavailable');}
}
export function buildDiagnosticReport() {
  const shellVersion=document.getElementById('releaseVersion')?.dataset.shellVersion;
  return JSON.stringify({app:'DTF Layout',version:APP_VERSION,
    shellVersion:/^\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(shellVersion||'')?shellVersion:null,
    serviceWorkerVersion:workerVersion,
    browser:browserSummary(navigator.userAgent||'',navigator.platform||'',navigator.maxTouchPoints||0),
    online:navigator.onLine,standalone:!!(window.matchMedia?.('(display-mode: standalone)').matches||navigator.standalone),
    capabilities:{indexedDB:'indexedDB' in window,compressionStream:'CompressionStream' in window,
      secureContext:window.isSecureContext,embeddedFrame:window.top!==window.self,
      serviceWorker:'serviceWorker' in navigator,fileShare:typeof navigator.share==='function',
      canShare:typeof navigator.canShare==='function',downloadAttribute:'download' in document.createElement('a'),
      userActivation:!!navigator.userActivation,cacheStorage:'caches' in window,
      localAttachment:!!navigator.serviceWorker?.controller&&'caches' in window,
      filePicker:typeof window.showSaveFilePicker==='function'},
    offlineCache:offlineStatus,saveState,checkpointAvailable:checkpoint,
    storageEstimate:storageInfo,download:{...downloadInfo},
    note:'Browser download requests and attachment responses do not confirm a saved file. Only a completed native picker write confirms an app-observed write.',
    events:events.slice()},null,2);
}
if(typeof window!=='undefined' && typeof document!=='undefined'){
  window.addEventListener('error',event=>recordDiagnostic('runtime-error',event.error));
  window.addEventListener('unhandledrejection',event=>recordDiagnostic('promise-rejection',event.reason));
  for(const id of ['appVersion','releaseVersion']){
    const version=document.getElementById(id);
    if(version)version.textContent='v'+APP_VERSION;
  }
  window.addEventListener('securitypolicyviolation',event=>{
    // Do not collect blocked URLs or policy text; report only a known category.
    if(['navigate-to','connect-src','default-src','form-action','sandbox'].includes(event.effectiveDirective))
      recordDiagnostic('download-security-blocked');
  });
  async function showDiagnostics(problem=false){
    if(problem){
      recordDiagnostic('download-problem-reported');
      document.getElementById('supportDetails').open=true;
    }
    const output=document.getElementById('diagnosticReport'),status=document.getElementById('diagnosticStatus');
    output.value=buildDiagnosticReport();output.hidden=false;
    if(problem)output.scrollIntoView({block:'nearest'});
    try{
      if(!navigator.clipboard?.writeText)throw Error('Clipboard unavailable');
      await navigator.clipboard.writeText(output.value);status.textContent='Report copied. Send it to support if you choose.';
    }catch(_){output.focus();output.select();status.textContent='Select and copy the report manually.';}
  }
  document.getElementById('copyDiagnostics')?.addEventListener('click',()=>showDiagnostics());
  document.getElementById('reportDownloadProblem')?.addEventListener('click',()=>showDiagnostics(true));
}
