// Local, intentionally low-cardinality diagnostics. No telemetry endpoint.
export const APP_VERSION='2.2.0';
const events=[];
const allowedCodes=new Set(['startup-failed','runtime-error','promise-rejection','save-failed','restore-failed',
  'recovery-failed','recovery-opened','artwork-import-failed','backup-import-failed','export-failed',
  'share-failed','ai-failed','offline-cache-failed','update-waiting','attachment-ready',
  'attachment-unavailable','attachment-stage-failed','attachment-expired','attachment-save-requested',
  'blob-save-requested','picker-save-requested','picker-save-complete','picker-save-failed']);
const allowedTypes=new Set(['Error','TypeError','RangeError','SyntaxError','QuotaExceededError','AbortError',
  'NotAllowedError','NotSupportedError','InvalidStateError','DataError','SecurityError','NetworkError','UnknownError']);
export function diagnosticEvent(code,error) {
  if (!allowedCodes.has(code)) return null;
  const type=allowedTypes.has(error?.name)?error.name:(error?'OtherError':null);
  return {code,...(type?{type}:{})};
}
export function recordDiagnostic(code,error) {
  const event=diagnosticEvent(code,error);
  if (!event) return;
  events.push(event);
  if (events.length>30) events.shift();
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
  return JSON.stringify({app:'DTF Layout',version:APP_VERSION,
    online:navigator.onLine,standalone:!!(window.matchMedia?.('(display-mode: standalone)').matches||navigator.standalone),
    capabilities:{indexedDB:'indexedDB' in window,compressionStream:'CompressionStream' in window,
      serviceWorker:'serviceWorker' in navigator,fileShare:typeof navigator.share==='function',
      localAttachment:!!navigator.serviceWorker?.controller&&'caches' in window,
      filePicker:typeof window.showSaveFilePicker==='function'},
    offlineCache:offlineStatus,saveState,checkpointAvailable:checkpoint,
    events:events.slice()},null,2);
}
if(typeof window!=='undefined' && typeof document!=='undefined'){
  window.addEventListener('error',event=>recordDiagnostic('runtime-error',event.error));
  window.addEventListener('unhandledrejection',event=>recordDiagnostic('promise-rejection',event.reason));
  const version=document.getElementById('appVersion');
  if(version)version.textContent='v'+APP_VERSION;
  document.getElementById('copyDiagnostics')?.addEventListener('click',async()=>{
    const output=document.getElementById('diagnosticReport'),status=document.getElementById('diagnosticStatus');
    output.value=buildDiagnosticReport();output.hidden=false;
    try{
      if(!navigator.clipboard?.writeText)throw Error('Clipboard unavailable');
      await navigator.clipboard.writeText(output.value);status.textContent='Report copied. Share it only if you choose.';
    }catch(_){output.focus();output.select();status.textContent='Select and copy the report manually.';}
  });
}
