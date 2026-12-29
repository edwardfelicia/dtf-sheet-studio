// DTF Sheet Studio: a focused 1-meter film layout tool.
// Private, dependency-free, and deliberately limited to upload -> arrange -> export.
import { DEFAULTS, optimize, preflight, sheetValid, fillRemaining } from './engine.js';
import { newProject, makeId, importArtwork, snapshotLocal, saveSnapshot, listLocal, openLocal, parseProject } from './storage.js';
import { recordDiagnostic, setSaveState, watchServiceWorker, startDownloadDiagnostics, updateDownloadDiagnostics, recordSaveAttempt } from './reliability.js';
import { drawPlacement, exportPng, zipPngFiles, download } from './export.js';
import { stageLocalDownload, probeLocalDownload, releaseLocalDownload, pruneLocalDownloads, canPickFile, saveWithPicker, LARGE_FILE_BYTES } from './download-local.js';
import { optimizeContours, validateContours, addContourExtras } from './shape-engine.js';
import { setupBackgroundEditor } from './background-editor.js';

const $ = id => document.getElementById(id);
const STORE_KEY = 'dtf-simple-current-project';
let backgroundEditor = null;
const state = {
  project: newProject(), result: { plans: [], errors: [] },
  page: 0, images: new Map(), busy: false, saving: null, toastTimer: null,
  initialized: false, extraCounts: {}, shapeMasks: null,
  manualMode: false, drag: null, selectedKey: null, previewScale: 1, generation: 0,
  shapeTimer: null, zoom: 1, pinch: null, pan: null, hitCanvas: null,
  layoutVersion: 0, prepared: null, exporting: false,
  saveQueue: Promise.resolve(), saveSequence: 0, pendingSave: false
};
const clean = value => String(value ?? '').replace(/[&<>"']/g,
  ch => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[ch]);
const count = () => state.project.bundles.reduce((total, item) => total + item.qty, 0);
const currentPlan = () => state.result.plans[0] || null;
const currentSheet = () => currentPlan()?.pages[state.page] || null;
// All physical geometry is stored in inches. Unit choices are display-only.
const VALID_UNITS = ['in', 'cm', 'mm'];
const safeUnit = value => VALID_UNITS.includes(value) ? value : 'in';
const unit = () => safeUnit(state.project.settings.unit);
const unitFor = field => safeUnit(state.project.settings.fieldUnits?.[field] || unit());
const widthField = id => 'width:' + id;
const shown = (inches, measureUnit = unit()) => {
  const ratio = measureUnit === 'mm' ? 25.4 : measureUnit === 'cm' ? 2.54 : 1;
  return Number((Number(inches) * ratio).toFixed(measureUnit === 'in' ? 4 : measureUnit === 'cm' ? 3 : 2));
};
const inchesFrom = (number, measureUnit = unit()) =>
  Number(number) / (measureUnit === 'mm' ? 25.4 : measureUnit === 'cm' ? 2.54 : 1);
const shownSize = settings => {
  const widthUnit = unitFor('sheetW'), lengthUnit = unitFor('sheetH');
  const width = shown(settings.sheetW, widthUnit), height = shown(settings.sheetH, lengthUnit);
  return widthUnit === lengthUnit ? width + ' × ' + height + ' ' + widthUnit :
    width + ' ' + widthUnit + ' × ' + height + ' ' + lengthUnit;
};
const pxIn = settings => shownSize(settings);
function setUnitFor(field, selectedUnit) {
  const selected = safeUnit(selectedUnit);
  const overrides = {...(state.project.settings.fieldUnits || {})};
  if (selected === unit()) delete overrides[field];
  else overrides[field] = selected;
  state.project.settings.fieldUnits = overrides;
}
const unique = values => [...new Set(values)];

function toast(message, error = false) {
  const node = $('toast');
  node.className = error ? 'toast error' : 'toast';
  node.textContent = message;
  node.hidden = false;
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => { node.hidden = true; }, 5500);
}
function persist() {
  if (!state.initialized) return;
  clearTimeout(state.saving);
  state.pendingSave=true;
  setSaveState('pending');
  state.saving=setTimeout(flushSave,900);
}
function flushSave() {
  clearTimeout(state.saving);
  state.saving=null;
  if (!state.pendingSave) return state.saveQueue;
  state.pendingSave=false;
  const seq=++state.saveSequence, project=state.project;
  let snapshot;
  try {snapshot=snapshotLocal(project);}
  catch (error) {recordDiagnostic('save-failed',error);setSaveState('error');return state.saveQueue;}
  state.saveQueue=state.saveQueue.then(async()=>{
    try {
      const result=await saveSnapshot(snapshot);
      if (state.project===project) localStorage.setItem(STORE_KEY,project.id);
      if (seq===state.saveSequence && state.project===project && !state.pendingSave) {
        setSaveState('saved',result.modifiedAt,result.hasPrevious);
      }
    } catch (error) {
      recordDiagnostic('save-failed',error);
      if (seq===state.saveSequence && state.project===project) {
        setSaveState('error');
        toast('Cannot save on this device. Use "Save editable layout" to keep a backup.',true);
      }
    }
  });
  return state.saveQueue;
}
function isSimpleProject(project) {
  return !!project?.bundles?.every(b=>b.parts?.front?.assetId &&
    Object.values(b.parts).filter(p=>p?.assetId).length===1);
}
function applyProject(project) {
  state.project=project;
  state.images.clear(); state.page=0;
  state.manualMode=false;state.drag=null;state.selectedKey=null;
  recompute();
}
let recoveryOptions=[], recoveryRefresh=0;
async function refreshRecovery() {
  const refresh=++recoveryRefresh;
  const select=$('recoverySelect');
  select.replaceChildren(new Option('Choose a saved layout',''));
  recoveryOptions=[];
  $('recoverButton').disabled=true;
  try {
    await flushSave();
    const entries=await listLocal();
    if(refresh!==recoveryRefresh)return;
    for (const entry of entries.slice(0,100)) {
      for (const previous of entry.hasPrevious ? [false,true] : [false]) {
        const time=previous ? entry.previousModifiedAt : entry.modifiedAt;
        const label=(entry.title || 'Saved layout')+' — '+(previous?'Previous checkpoint':'Saved copy')+
          (Number.isFinite(time)?' · '+new Date(time).toLocaleString():'');
        const index=recoveryOptions.push({id:entry.id,previous})-1;
        select.add(new Option(label,String(index)));
      }
    }
    $('recoveryStatus').textContent=entries.length
      ? 'Choose a saved layout. Recovery opens a new copy; existing saved records are kept.'
      : 'No saved layouts found on this device. You can still open an editable JSON backup.';
  } catch (error) {
    if(refresh!==recoveryRefresh)return;
    recordDiagnostic('recovery-failed',error);
    $('recoveryStatus').textContent='Local storage is unavailable. Try an editable JSON backup.';
  }
}
async function recoverSelected() {
  const value=$('recoverySelect').value;
  const option=value===''?null:recoveryOptions[Number(value)];
  if (!option || state.busy) return;
  if (count() && !confirm('Open a recovered copy? Your current saved layout will be kept. Save an editable backup first if autosave has failed.')) return;
  state.busy=true;
  $('recoverButton').disabled=true;
  try {
    await flushSave();
    const recovered=await openLocal(option.id,option.previous);
    if (!isSimpleProject(recovered)) throw Error('Saved layout is missing, damaged or uses unsupported older shirt parts.');
    recovered.id=makeId();
    applyProject(recovered);
    await flushSave();
    recordDiagnostic('recovery-opened');
    $('recoveryStatus').textContent='Recovered copy opened. Check the layout before printing.';
    toast('Recovered layout opened as a new copy.');
  } catch (error) {
    recordDiagnostic('recovery-failed',error);
    $('recoveryStatus').textContent='Could not recover this record. Try its previous checkpoint or an editable backup.';
  } finally {
    state.busy=false;
    render();
    $('recoverButton').disabled=$('recoverySelect').value==='';
  }
}
function currentProblems() {
  const plan = currentPlan();
  const failures = [...(state.result.errors || []), ...(plan?.errors || [])];
  if (!plan || !plan.pages.length) return {
    blockers: failures.length ? failures : ['No sheet generated.'],
    warnings: []
  };
  const blockers = [...failures];
  const warnings = [];
  plan.pages.forEach((_, index) => {
    const check = preflight(state.project, plan, index);
    blockers.push(...check.blockers);
    warnings.push(...check.warnings);
  });
  return { blockers: unique(blockers), warnings: unique(warnings) };
}
function clearManual() {
  state.project.manuals = {};
  state.manualMode = false;
  state.selectedKey = null;
  state.drag = null;
}
function manualId(plan, page, piece) {
  return plan.id + ':' + page.index + ':' + piece.key;
}
function restoreManual(plan, masks = null) {
  const saved = state.project.manuals || {};
  for (const page of plan.pages) {
    const originals = page.placements.map(p => ({p,x:p.x,y:p.y}));
    for (const p of page.placements) {
      const move = saved[manualId(plan, page, p)];
      if (!move) continue;
      const x = Number(move.x), y = Number(move.y);
      if (Number.isFinite(x) && Number.isFinite(y)) {p.x = x;p.y = y;}
    }
    const valid = plan.shapeAware && masks
      ? validateContours(state.project,plan,page.index,masks)
      : preflight(state.project,plan,page.index).blockers.length === 0;
    if (!valid) {
      for (const old of originals) {old.p.x=old.x;old.p.y=old.y;}
      for (const p of page.placements) delete saved[manualId(plan,page,p)];
    }
  }
}
function applyExtras(rectangularPlan) {
  state.extraCounts = {};
  if (!state.project.settings.fillExtras) return rectangularPlan;
  const extra = fillRemaining(state.project, rectangularPlan, 100);
  if (extra.added) {
    state.extraCounts = extra.extraCounts;
    return extra.plan;
  }
  state.project.settings.fillExtras = false;
  return rectangularPlan;
}
function recompute() {
  invalidatePrepared();
  const generation = ++state.generation;
  clearTimeout(state.shapeTimer);
  const project = state.project;
  const result = optimize(project);
  state.shapeMasks = null;
  state.result = result;
  if (result.plans.length && !result.errors.length) {
    const baseline = result.plans[0];
    state.result.plans[0] = applyExtras(baseline);
    restoreManual(state.result.plans[0]);
    // Transparent PNG silhouettes can interlock where rectangular art cannot.
    // The normal packing remains immediately usable as a safe fallback.
    if (project.bundles.some(b => {
      const id = b.parts?.front?.assetId;
      return !!project.assets[id]?.hasTransparency;
    })) {
      state.shapeTimer = setTimeout(() => {
        if (generation !== state.generation || project !== state.project || state.manualMode) return;
        optimizeContours(project, baseline).then(async enhanced => {
        if (!enhanced || generation !== state.generation || project !== state.project || state.manualMode) return;
        let shapePlan = enhanced.plan, counts = {};
        if (project.settings.fillExtras) {
          const extra = await addContourExtras(project,shapePlan,enhanced.masks,45);
          if (!extra || generation !== state.generation || project !== state.project || state.manualMode) return;
          shapePlan = extra.plan;
          counts = extra.extraCounts;
        }
        // Keep the displayed print layout stable once an export has started.
        if (state.exporting) return;
        invalidatePrepared();
        state.result.plans[0] = shapePlan;
        state.extraCounts = counts;
        state.shapeMasks = enhanced.masks;
        restoreManual(shapePlan,enhanced.masks);
        state.page = Math.min(state.page,shapePlan.pages.length-1);
        render();
        persist();
        }).catch(() => {});
      }, 250);
    }
  } else {
    state.extraCounts = {};
  }
  state.page = Math.max(0, Math.min(state.page, (currentPlan()?.pageCount || 1) - 1));
  render();
  persist();
}
function getDesignSource(bundle) {
  const part = bundle.parts?.front;
  return { part, asset: part && state.project.assets[part.assetId] };
}
function renderList() {
  const root = $('designList');
  // Background contour optimization can finish while someone is typing on
  // their phone. Do not delete/recreate their focused input mid-edit.
  if (root.contains(document.activeElement) &&
      document.activeElement.matches?.('input[data-field]') &&
      root.querySelectorAll('.design').length === state.project.bundles.length) return;
  root.replaceChildren();
  if (!state.project.bundles.length) {
    const empty = document.createElement('div');
    empty.className = 'empty-designs';
    empty.textContent = 'Your uploaded designs will appear here.';
    root.append(empty);
    return;
  }
  for (const [idx, b] of state.project.bundles.entries()) {
    const { part, asset } = getDesignSource(b);
    if (!asset || !part) continue;
    const row = document.createElement('article');
    row.className = 'design';
    row.dataset.id = b.id;
    row.innerHTML =
      '<div class="design-top">' +
        '<img class="design-img" alt="Preview of uploaded design" src="' + clean(asset.src) + '">' +
        '<div style="min-width:0"><div class="design-name" title="' + clean(asset.name) + '">' +
          (idx + 1) + '. ' + clean(asset.name) + '</div>' +
          '<div class="design-sub">' + (asset.hasTransparency ? 'Transparent art' : 'Background will print') + '</div></div>' +
        '<button class="remove" type="button" data-remove="' + clean(b.id) + '" aria-label="Remove ' + clean(asset.name) + '">×</button>' +
      '</div>' +
      '<div class="design-fields">' +
        '<label>Copies<input type="number" inputmode="numeric" min="1" max="200" step="1" data-field="qty" data-id="' + clean(b.id) + '" value="' + b.qty + '"></label>' +
        '<label>Print width (' + unitFor(widthField(b.id)) + ')<input type="number" inputmode="decimal" min=".001" max="' + shown(80, unitFor(widthField(b.id))) + '" step="any" data-field="width" data-id="' + clean(b.id) + '" value="' + shown(part.widthIn, unitFor(widthField(b.id))) + '"></label>' +
      '</div>';
    root.append(row);
  }
}
function renderDesignUnits() {
  const root = $('designUnitList');
  root.replaceChildren();
  if (!state.project.bundles.length) {
    const empty = document.createElement('p');
    empty.className = 'hint';
    empty.textContent = 'Add images first to choose their individual units.';
    root.append(empty);
    return;
  }
  for (const b of state.project.bundles) {
    const {part, asset} = getDesignSource(b);
    if (!part || !asset) continue;
    const name = document.createElement('span');
    name.className = 'design-unit-name';
    name.textContent = asset.name;
    name.title = asset.name;
    const control = document.createElement('select');
    control.dataset.designUnit = b.id;
    control.setAttribute('aria-label', 'Print width unit for ' + asset.name);
    for (const value of VALID_UNITS) {
      const label = value === 'in' ? 'Inches (in)' : value === 'cm' ? 'Centimeters (cm)' : 'Millimeters (mm)';
      control.add(new Option(label, value));
    }
    control.value = unitFor(widthField(b.id));
    const row = document.createElement('div');
    row.className = 'design-unit-row';
    row.append(name, control);
    root.append(row);
  }
}
function imageFor(id) {
  if (state.images.has(id)) return state.images.get(id);
  const source = state.project.assets[id];
  if (!source) return null;
  const image = new Image();
  state.images.set(id, image);
  image.onload = drawPreview;
  image.onerror = () => toast('Could not preview one of the images.', true);
  image.src = source.src;
  return image;
}
function drawPreview() {
  const viewport = $('sheetViewport');
  const canvas = $('sheetCanvas');
  const settings = state.project.settings;
  const viewWidth = Math.max(180, viewport.clientWidth - 36);
  const fitHeight = window.innerWidth <= 840 ?
    Math.min(530, Math.max(225, window.innerHeight * .53)) : 530;
  const fitScale = Math.min(fitHeight / settings.sheetH, viewWidth / settings.sheetW);
  const scale = Math.max(.1, fitScale) * state.zoom;
  const w = Math.max(1, Math.round(settings.sheetW * scale));
  const h = Math.max(1, Math.round(settings.sheetH * scale));
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  state.previewScale = scale;
  viewport.classList.toggle('is-zoomed', state.zoom > 1);
  viewport.classList.toggle('is-panning', !!state.pan);
  canvas.classList.toggle('is-zoomed', state.zoom > 1);
  canvas.classList.toggle('can-move', state.manualMode);
  canvas.classList.toggle('dragging', !!state.drag);
  canvas.style.width = w + 'px';
  canvas.style.height = h + 'px';
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  const margin = settings.margin * scale;
  ctx.lineWidth = 1;
  ctx.strokeStyle = '#e39f91';
  ctx.setLineDash([4, 3]);
  ctx.strokeRect(margin, margin, w - margin * 2, h - margin * 2);
  ctx.setLineDash([]);
  const sheet = currentSheet();
  if (!sheet) {
    ctx.fillStyle = '#6a788b';
    ctx.textAlign = 'center';
    ctx.font = '600 13px system-ui,sans-serif';
    ctx.fillText('Upload images to fill this sheet', w / 2, h / 2);
    return;
  }
  for (const item of sheet.placements) {
    const image = imageFor(item.assetId);
    if (image?.complete && image.naturalWidth > 0) drawPlacement(ctx, item, image, scale);
    else {
      ctx.fillStyle = '#8f9dab6b';
      ctx.fillRect(item.x * scale, item.y * scale, item.w * scale, item.h * scale);
    }
    ctx.strokeStyle = item.key === state.selectedKey ? '#624aff' : '#4f6689';
    ctx.lineWidth = item.key === state.selectedKey ? 2.4 : .75;
    ctx.strokeRect(item.x * scale, item.y * scale, item.w * scale, item.h * scale);
  }
}
// Preview zoom changes only the display canvas, never the print/export PPI.
function setZoom(next,anchor=null) {
  const viewport=$('sheetViewport'),canvas=$('sheetCanvas');
  const target=Math.max(1,Math.min(4,Math.round(Number(next)*100)/100));
  if(!Number.isFinite(target)||target===state.zoom)return;
  const viewportRect=viewport.getBoundingClientRect();
  const focusX=anchor?.x ?? viewport.clientWidth/2;
  const focusY=anchor?.y ?? Math.min(viewport.clientHeight/2,250);
  const oldRect=canvas.getBoundingClientRect();
  const ratioX=Math.max(0,Math.min(1,(viewportRect.left+focusX-oldRect.left)/Math.max(1,oldRect.width)));
  const ratioY=Math.max(0,Math.min(1,(viewportRect.top+focusY-oldRect.top)/Math.max(1,oldRect.height)));
  state.zoom=target;
  drawPreview();
  const nextRect=canvas.getBoundingClientRect();
  viewport.scrollLeft+=(nextRect.left+ratioX*nextRect.width)-(viewportRect.left+focusX);
  viewport.scrollTop+=(nextRect.top+ratioY*nextRect.height)-(viewportRect.top+focusY);
  $('zoomLabel').textContent=target===1?'Fit':Math.round(target*100)+'%';
  $('arrangeHint').textContent=target>1?
    (state.manualMode?
      'Drag visible artwork to move it. Drag empty film to pan on phone or PC.' :
      'Drag with one finger or the mouse to pan around the sheet.') :
    'Zoom to inspect the sheet; print dimensions stay unchanged.';
  $('zoomOut').disabled=target<=1;
  $('zoomIn').disabled=target>=4;
  $('zoomFit').disabled=target===1;
}
// Mouse or one-finger drag pans zoomed film, including in Move designs mode
// when the pointer is NOT on visible ink. Panning never edits print positions.
function stopSheetPan(event=null) {
  const pan=state.pan;
  if(!pan || (event&&event.pointerId!==pan.id))return;
  const viewport=$('sheetViewport');
  if(viewport.hasPointerCapture?.(pan.id)){
    try{viewport.releasePointerCapture(pan.id)}catch(_){}
  }
  state.pan=null;
  viewport.classList.remove('is-panning');
}
function bindSheetPan() {
  const viewport=$('sheetViewport');
  viewport.addEventListener('pointerdown',event=>{
    if(state.zoom<=1||state.busy||state.drag||state.pinch||state.pan)return;
    if(event.button!==0||(event.pointerType==='touch'&&!event.isPrimary))return;
    state.pan={id:event.pointerId,x:event.clientX,y:event.clientY,
      scrollLeft:viewport.scrollLeft,scrollTop:viewport.scrollTop};
    viewport.setPointerCapture(event.pointerId);
    viewport.classList.add('is-panning');
    event.preventDefault();
  });
  viewport.addEventListener('pointermove',event=>{
    const p=state.pan;
    if(!p||p.id!==event.pointerId||state.pinch)return;
    viewport.scrollLeft=p.scrollLeft-(event.clientX-p.x);
    viewport.scrollTop=p.scrollTop-(event.clientY-p.y);
    event.preventDefault();
  });
  viewport.addEventListener('pointerup',stopSheetPan);
  viewport.addEventListener('pointercancel',stopSheetPan);
  viewport.addEventListener('lostpointercapture',event=>{
    if(state.pan?.id===event.pointerId)stopSheetPan(event);
  });
}
function bindSheetPinch() {
  const viewport=$('sheetViewport');
  const distance=(a,b)=>Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY);
  viewport.addEventListener('touchstart',event=>{
    if(event.touches.length!==2)return;
    stopSheetPan();
    if(state.drag) {
      const id=state.drag.id;
      pointerCancel({pointerId:id});
      const canvas=$('sheetCanvas');
      if(canvas.hasPointerCapture?.(id)){
        try{canvas.releasePointerCapture(id)}catch(_){}
      }
    }
    state.pinch={distance:distance(event.touches[0],event.touches[1]),startZoom:state.zoom};
  },{passive:true});
  viewport.addEventListener('touchmove',event=>{
    if(!state.pinch||event.touches.length!==2)return;
    event.preventDefault();
    const d=distance(event.touches[0],event.touches[1]);
    const bounds=viewport.getBoundingClientRect();
    const x=(event.touches[0].clientX+event.touches[1].clientX)/2-bounds.left;
    const y=(event.touches[0].clientY+event.touches[1].clientY)/2-bounds.top;
    setZoom(state.pinch.startZoom*d/Math.max(1,state.pinch.distance),{x,y});
  },{passive:false});
  const stop=event=>{if(event.touches.length<2)state.pinch=null};
  viewport.addEventListener('touchend',stop,{passive:true});
  viewport.addEventListener('touchcancel',stop,{passive:true});
}
function showNotice(messages, type) {
  const note = $('printNotice');
  note.hidden = !messages.length;
  if (!messages.length) return;
  note.className = type === 'good' ? 'notice ok' : 'notice';
  note.textContent = messages.slice(0, 3).join(' · ') +
    (messages.length > 3 ? ' (and ' + (messages.length - 3) + ' more)' : '');
}
function render() {
  renderList();
  const opaqueCount = state.project.bundles.filter(b => {
    const a = state.project.assets[b.parts?.front?.assetId];
    return a && !a.hasTransparency;
  }).length;
  $('bgActionRow').hidden = !state.project.bundles.length;
  $('bgOpenButton').textContent = opaqueCount ? '✂ Remove background' : '✂ Edit background';
  const s = state.project.settings, plan = currentPlan();
  $('bgAutoEnabled').checked = s.autoRemoveBg === true;
  $('bgAutoState').textContent = s.autoRemoveBg === true ? 'On' : 'Off';
  $('unitSelect').value = unit();
  for (const id of ['sheetW','sheetH','margin','gap']) {
    const fieldUnit = unitFor(id);
    $(id).value = shown(s[id], fieldUnit);
    $(id).step = 'any';
    $(id).max = String(shown(({sheetW:100,sheetH:160,margin:10,gap:5})[id], fieldUnit));
    $(id + 'Unit').value = fieldUnit;
    const title = ({sheetW:'Film width',sheetH:'Film length',margin:'Safe edge',gap:'Gap between prints'})[id];
    $(id + 'Label').textContent = title + ' (' + fieldUnit + ')';
  }
  renderDesignUnits();
  $('ppi').value = String(s.ppi); $('rotate').checked = s.rotate !== false;
  $('settingsLabel').textContent = shownSize(s);
  const defaultFilm=Math.abs(s.sheetW-DEFAULTS.sheetW)<.00001 &&
    Math.abs(s.sheetH-DEFAULTS.sheetH)<.00001;
  $('sheetSubtitle').textContent=pxIn(s)+(defaultFilm?' · default size':' · custom size');
  $('resetFilmSize').disabled=defaultFilm;
  const requested = count();
  const check = currentProblems();
  const ready = !!plan?.pageCount && requested > 0 && check.blockers.length === 0;
  const sheetN = plan?.pageCount || 0;
  const coverage = plan?.meanUtilization || 0;
  const extras = plan?.extraCount || 0;
  $('moveButton').disabled = !plan?.pageCount || state.busy;
  $('moveButton').textContent = state.manualMode ? '✓ Done moving' : '✋ Move designs';
  $('moveButton').setAttribute('aria-pressed', String(state.manualMode));
  const extraDescription = Object.entries(state.extraCounts).map(([assetId, number]) =>
    number + ' × ' + (state.project.assets[assetId]?.name || 'design')).join(', ');
  $('extraSummary').hidden = extras === 0;
  $('extraSummary').textContent = extras ? 'Optional extras: ' + extraDescription +
    '. These copies will be included when you download.' : '';
  $('fillExtraButton').disabled = !requested || !plan?.pageCount || state.busy || check.blockers.length > 0;
  $('fillExtraButton').textContent = extras ? '↶ Remove extras' : '＋ Fill empty space';
  if (ready) {
    $('layoutStatus').textContent = requested + ' copies arranged' +
      (extras ? ' + ' + extras + ' optional extras' : '') + ' · ' + sheetN +
      (sheetN === 1 ? ' sheet' : ' sheets') +
      (plan.shapeAware ? ' · fitted around shapes' : ' · ' + coverage + '% filled');
    $('layoutStatus').className = 'layout-status good';
  } else if (requested) {
    $('layoutStatus').textContent = 'Please check the design sizes to fit on the film.';
    $('layoutStatus').className = 'layout-status warn';
  } else {
    $('layoutStatus').textContent = 'Add your designs to see how they fit.';
    $('layoutStatus').className = 'layout-status';
  }
  $('sheetPagination').hidden = sheetN < 2;
  $('pageLabel').textContent = 'Sheet ' + (state.page + 1) + ' of ' + Math.max(sheetN, 1);
  $('prevPage').disabled = state.page <= 0;
  $('nextPage').disabled = state.page >= sheetN - 1;
  $('downloadPng').disabled = !ready || state.busy;
  renderPrepared();
  $('downloadZip').hidden = sheetN < 2;
  $('downloadZip').disabled = !ready || state.busy;
  $('downloadHint').textContent =
    'Transparent PNG · ' + s.ppi + ' PPI · ' + shownSize(s) +
    '. Please confirm this format with the printing shop.';
  $('arrangeHint').textContent = state.manualMode ?
    (state.zoom>1 ?
      'Drag visible artwork to move it. Drag empty film to pan, using a finger or mouse.' :
      'Drag visible artwork to move it. Zoom in to pan around empty film.') :
    state.zoom>1 ?
      'Drag the zoomed film with a finger or mouse to pan. Nothing will move unless you enable Move designs.' :
    ready ? (plan.shapeAware ?
      'Transparent shapes can fit inside each other\'s empty areas. Design sizes are unchanged.' :
      'Auto-arrange fits images efficiently. Enable Move designs only when needed.') :
    'The app will automatically arrange your designs after upload.';
  if (check.blockers.length && requested) {
    showNotice(check.blockers.map(x => x.replace(/front\/back kit/g, 'design').replace(/front\/back/g, 'design')), 'warn');
  } else if (check.warnings.length) {
    showNotice(check.warnings, 'warn');
  } else if (ready) {
    showNotice([], 'good');
  } else showNotice([], 'warn');
  drawPreview();
}
function designWidth(index) {
  // Sensible starting sizes for the two examples in the sample sheet;
  // users must set the real print size requested by their printing shop.
  return index === 0 ? 11 : index === 1 ? 5 : 6;
}
async function addFiles(files) {
  if (state.busy || !files.length) return;
  const valid = files.filter(f => ['image/png','image/jpeg','image/webp'].includes(f.type));
  if (!valid.length) { toast('Please upload PNG, JPG, or WebP images.', true); return; }
  if (state.project.bundles.length + valid.length > 50) {
    toast('Too many images for one layout. Limit is 50 designs.', true); return;
  }
  state.busy = true;
  $('uploadInput').disabled = true;
  try {
    let success = 0;
    for (const file of valid) {
      try {
        const asset = await importArtwork(file);
        const index = state.project.bundles.length;
        state.project.assets[asset.id] = asset;
        state.project.bundles.push({
          id: makeId(), name: file.name, qty: 3, price: 0, shirtCost: 0,
          parts: { front: { assetId: asset.id, widthIn: designWidth(index), trim: true } }
        });
        success++;
      } catch (error) { recordDiagnostic('artwork-import-failed',error);toast('Could not add ' + file.name + ': ' + error.message, true); }
    }
    if (success) {
      state.page = 0;
      clearManual();
      recompute();
      toast(success + (success === 1 ? ' design added.' : ' designs added.') +
        ' Check each print width and quantity.');
    }
  } finally {
    state.busy = false;
    $('uploadInput').disabled = false;
    render();
  }
}
function onDesignChange(event) {
  const el = event.target;
  const id = el.dataset?.id, field = el.dataset?.field;
  if (!id || !field) return;
  const b = state.project.bundles.find(item => item.id === id);
  if (!b) return;
  const value = Number(el.value);
  if (field === 'qty') {
    const others = state.project.bundles.reduce((n, item) => n + (item.id === id ? 0 : item.qty), 0);
    if (!Number.isInteger(value) || value < 1 || value > 200 || others + value > 400) {
      toast('Copies must be 1–200 per design (400 maximum per sheet order).', true);
      render(); return;
    }
    b.qty = value;
  } else {
    const measureUnit = unitFor(widthField(id));
    const width = inchesFrom(value, measureUnit);
    if (!Number.isFinite(width) || width <= 0 || width > 80) {
      toast('Please enter a valid printed width (' + measureUnit + ').', true);
      render(); return;
    }
    // Keep real dimensions in inches internally so changing units never resizes artwork.
    b.parts.front.widthIn = Math.round(width * 1000000) / 1000000;
  }
  state.page = 0;
  clearManual();
  recompute();
}
function removeDesign(id) {
  const index = state.project.bundles.findIndex(b => b.id === id);
  if (index < 0) return;
  const b = state.project.bundles[index];
  const assetId = b.parts.front.assetId;
  state.project.bundles.splice(index, 1);
  if (!state.project.bundles.some(other => other.parts.front.assetId === assetId))
    delete state.project.assets[assetId];
  state.images.delete(assetId);
  if (state.project.settings.fieldUnits) delete state.project.settings.fieldUnits[widthField(id)];
  state.page = 0;
  clearManual();
  recompute();
}
function updateSettings(event) {
  const id = event.target.id;
  const s = { ...state.project.settings };
  if (id === 'rotate') {
    s.rotate = $('rotate').checked;
  } else {
    const typed = event.target.value.trim(), value = Number(typed);
    if (typed === '' || !Number.isFinite(value)) {
      toast('Invalid printer setting.', true);render();return;
    }
    // Convert only the field actually edited: switching units cannot create
    // rounding drift in other print dimensions, gaps, or film margins.
    s[id] = id === 'ppi' ? value :
      Math.round(inchesFrom(value, unitFor(id)) * 1000000) / 1000000;
  }
  if (!sheetValid(s)) {
    toast('The sheet size, resolution, or safe edge is invalid.', true);render();return;
  }
  state.project.settings = s;
  state.page = 0;
  clearManual();
  recompute();
}

function visibleInkAt(p,x,y) {
  if(x<p.x||y<p.y||x>p.x+p.w||y>p.y+p.h)return false;
  // The transparent hole in a star, outline or ring is empty film, not a
  // draggable rectangular picture. Inspect local image alpha at pointer-down.
  if(!state.project.assets[p.assetId]?.hasTransparency)return true;
  const img=imageFor(p.assetId);
  if(!img?.complete||!img.naturalWidth)return true;
  const u=(x-p.x)/p.w,v=(y-p.y)/p.h;
  const su=p.rotated?v:u,sv=p.rotated?1-u:v;
  const c=p.crop||{x:0,y:0,w:img.naturalWidth,h:img.naturalHeight};
  const sx=c.x+Math.max(0,Math.min(1,su))*c.w;
  const sy=c.y+Math.max(0,Math.min(1,sv))*c.h;
  try{
    if(!state.hitCanvas){
      state.hitCanvas=document.createElement('canvas');
      state.hitCanvas.width=3;state.hitCanvas.height=3;
    }
    const ctx=state.hitCanvas.getContext('2d',{willReadFrequently:true});
    ctx.clearRect(0,0,3,3);
    ctx.drawImage(img,sx-1.5,sy-1.5,3,3,0,0,3,3);
    const data=ctx.getImageData(0,0,3,3).data;
    for(let i=3;i<data.length;i+=4)if(data[i]>24)return true;
    return false;
  }catch(_){
    return true; // degrade safely if a browser blocks alpha sampling
  }
}
function targetAt(x,y) {
  const page=currentSheet();
  if(!page)return null;
  return [...page.placements].reverse().find(p=>visibleInkAt(p,x,y))||null;
}
function pointerDown(event) {
  if (!state.manualMode || state.busy || state.drag || state.pinch ||
    event.button!==0 || (event.pointerType==='touch'&&!event.isPrimary) || !currentSheet()) return;
  const canvas=$('sheetCanvas'), bounds=canvas.getBoundingClientRect();
  const x=(event.clientX-bounds.left)/state.previewScale;
  const y=(event.clientY-bounds.top)/state.previewScale;
  const piece=targetAt(x,y);
  state.selectedKey=piece?.key||null;
  if(!piece){drawPreview();return;}
  state.drag={key:piece.key,id:event.pointerId,startX:event.clientX,startY:event.clientY,
    originalX:piece.x,originalY:piece.y};
  canvas.setPointerCapture(event.pointerId);
  event.preventDefault();
  event.stopPropagation(); // never pan the viewport while holding visible art
  drawPreview();
}
function pointerMove(event) {
  if (!state.drag || state.drag.id!==event.pointerId || !state.manualMode) return;
  const p=currentSheet()?.placements.find(p=>p.key===state.drag.key);
  if(!p)return;
  const s=state.project.settings,deltaX=(event.clientX-state.drag.startX)/state.previewScale;
  const deltaY=(event.clientY-state.drag.startY)/state.previewScale;
  const snap=currentPlan()?.shapeAware ? .1 : .05;
  const round=(v)=>Math.round(v*10000)/10000;
  const fromEdge=(v)=>Math.round((v-s.margin)/snap)*snap+s.margin;
  p.x=round(Math.min(s.sheetW-s.margin-p.w,Math.max(s.margin,fromEdge(state.drag.originalX+deltaX))));
  p.y=round(Math.min(s.sheetH-s.margin-p.h,Math.max(s.margin,fromEdge(state.drag.originalY+deltaY))));
  drawPreview();
}
function acceptPosition(p) {
  const plan=currentPlan(),page=currentSheet();
  if (!p||!plan||!page)return false;
  if(plan.shapeAware && state.shapeMasks)
    return validateContours(state.project,plan,state.page,state.shapeMasks);
  return preflight(state.project,plan,state.page).blockers.length===0;
}
function pointerUp(event) {
  const move=state.drag;
  if(!move || (event.pointerId!==undefined && move.id!==event.pointerId))return;
  state.drag=null;
  const piece=currentSheet()?.placements.find(p=>p.key===move.key);
  if (!piece)return;
  if (!acceptPosition(piece)) {
    piece.x=move.originalX;piece.y=move.originalY;
    toast('That position overlaps another print or crosses the safe edge. Try a different spot.',true);
  } else {
    if(!state.project.manuals)state.project.manuals={};
    state.project.manuals[manualId(currentPlan(),currentSheet(),piece)]={x:piece.x,y:piece.y};
    if (piece.x !== move.originalX || piece.y !== move.originalY) invalidatePrepared();
    persist();
  }
  render();
}
function pointerCancel(event){
  if(!state.drag)return;
  const move=state.drag,piece=currentSheet()?.placements.find(p=>p.key===move.key);
  if(piece){piece.x=move.originalX;piece.y=move.originalY;}
  state.drag=null;
  render();
}
function manualKeyDown(event){
  if(state.busy||!state.manualMode||!state.selectedKey)return;
  const offsets={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]};
  if(!offsets[event.key])return;
  const p=currentSheet()?.placements.find(p=>p.key===state.selectedKey);
  if(!p)return;
  event.preventDefault();
  const snap=currentPlan()?.shapeAware ? .1 : .05;
  const before={x:p.x,y:p.y},s=state.project.settings;
  p.x=Math.round(Math.max(s.margin,Math.min(s.sheetW-s.margin-p.w,p.x+snap*offsets[event.key][0]))*10000)/10000;
  p.y=Math.round(Math.max(s.margin,Math.min(s.sheetH-s.margin-p.h,p.y+snap*offsets[event.key][1]))*10000)/10000;
  if(!acceptPosition(p)){
    p.x=before.x;p.y=before.y;
    return;
  }
  if(!state.project.manuals)state.project.manuals={};
  state.project.manuals[manualId(currentPlan(),currentSheet(),p)]={x:p.x,y:p.y};
  if (p.x !== before.x || p.y !== before.y) invalidatePrepared();
  renderPrepared();
  drawPreview();persist();
}

// The file remains available until replaced, dismissed or its print layout changes.
function clearPrepared() {
  const previous = state.prepared;
  state.prepared = null;
  if (previous) {
    // A browser may still be reading the URL after a real save click.
    if(previous.saveRequested){
      setTimeout(()=>URL.revokeObjectURL(previous.url),60000);
      // Keep requested attachments until expiry for in-flight browser requests.
    }else{
      URL.revokeObjectURL(previous.url);
      releaseLocalDownload(previous.local);
    }
  }
  renderPrepared();
}
function invalidatePrepared() {
  state.layoutVersion++;
  clearPrepared();
}
function renderPrepared() {
  const ready = state.prepared;
  const panel=$('preparedFile'),link=$('savePrepared'),alternate=$('saveAlternate');
  panel.hidden=!ready||state.busy;
  if(!ready){
    for(const a of [link,alternate]){a.removeAttribute('href');a.removeAttribute('download');}
    alternate.hidden=true;$('pickPrepared').hidden=true;$('sharePrepared').hidden=true;
    return;
  }
  $('preparedName').textContent=ready.name;
  $('preparedSize').textContent=(ready.blob.size/(1024*1024)).toFixed(2)+' MB · '+ready.description;
  const kind=ready.blob.type==='application/zip'?'ZIP':'PNG';
  const local=ready.local&&ready.local.expires>Date.now()?ready.local:null;
  const preferLocal=!!local&&ready.blob.size>=LARGE_FILE_BYTES;
  link.href=preferLocal?local.url:ready.url;
  if(preferLocal)link.removeAttribute('download');else link.download=ready.name;
  link.textContent='↓ Save '+kind;
  link.dataset.route=preferLocal?'attachment':'blob';
  alternate.hidden=!local;
  if(local){
    alternate.href=preferLocal?ready.url:local.url;
    if(preferLocal)alternate.download=ready.name;else alternate.removeAttribute('download');
    alternate.dataset.route=preferLocal?'blob':'attachment';
    alternate.textContent=preferLocal?'Try direct download instead':'Alternative download (large files)';
  }else{alternate.removeAttribute('href');alternate.removeAttribute('download');}
  $('pickPrepared').hidden=!canPickFile();
  $('pickPrepared').disabled=ready.picking===true;
  $('sharePrepared').hidden=!ready.file;
  $('saveRouteStatus').textContent='Save method: '+(preferLocal?'Local attachment':'Direct browser download')+
    (local?' · Alternative available':' · Local attachment unavailable')+(ready.file?' · Share available':'');
  updateDownloadDiagnostics({primaryRoute:preferLocal?'attachment':'blob',picker:canPickFile()});
}
async function prepareDownload(blob, name, description) {
  let file=null,share='unsupported';
  try{
    if(typeof navigator.share==='function'&&typeof navigator.canShare==='function'&&typeof File==='function'){
      const candidate=new File([blob],name,{type:blob.type});
      if(navigator.canShare({files:[candidate]})){file=candidate;share='available';}
      else share='rejected';
    }
  }catch(error){share='error';recordDiagnostic('share-unavailable',error);}
  if(share!=='available'&&share!=='error')recordDiagnostic('share-unavailable');
  updateDownloadDiagnostics({fileBytes:blob.size,share,picker:canPickFile()});
  clearPrepared();
  const ready={blob,name,description,file,url:URL.createObjectURL(blob),saveRequested:false,local:null,picking:false,attempt:0,attachmentPending:false};
  state.prepared=ready;
  progress(true,100,'Preparing local download options…');
  try{
    const local=await stageLocalDownload(blob,name,recordDiagnostic);
    if(state.prepared!==ready){await releaseLocalDownload(local);return;}
    ready.local=local;
    updateDownloadDiagnostics({attachment:local?'ready':'unavailable'});
    recordDiagnostic(local?'attachment-ready':'attachment-unavailable');
    if(local){
      const probe=await probeLocalDownload(local,blob.size);
      if(state.prepared!==ready){await releaseLocalDownload(local);return;}
      updateDownloadDiagnostics({probe});
      recordDiagnostic('attachment-probe-'+probe);
      if(probe==='invalid'){
        ready.local=null;await releaseLocalDownload(local);
        updateDownloadDiagnostics({attachment:'error'});
      }
    }
  }catch(error){updateDownloadDiagnostics({attachment:'error'});recordDiagnostic('attachment-stage-failed',error);}
  if(state.prepared!==ready)return;
  updateDownloadDiagnostics({lastOutcome:'ready'});
  recordDiagnostic('export-ready');
  $('preparedStatus').textContent=ready.local
    ?(blob.size>=LARGE_FILE_BYTES?'File ready. Save uses the local large-file route. You can retry with the direct link.':'File ready. Save, use the alternative download, or share.')
    :'File ready. Save or use another available option. Local attachment is unavailable in this browser session.';
}
function requestPreparedSave(event){
  const ready=state.prepared,link=event.currentTarget;
  if(!ready||state.busy){event.preventDefault();return;}
  const route=link.dataset.route;
  if(route==='attachment'&&(!ready.local||ready.local.expires<=Date.now())){
    event.preventDefault();recordDiagnostic('attachment-expired');updateDownloadDiagnostics({attachment:'expired',lastOutcome:'error'});renderPrepared();
    $('preparedStatus').textContent='Local attachment expired. Try the direct download, or prepare again.';
    return;
  }
  ready.saveRequested=true;
  const attempt=++ready.attempt;
  ready.attachmentPending=route==='attachment';
  recordSaveAttempt(route,event);
  recordDiagnostic(route==='attachment'?'attachment-save-requested':'blob-save-requested');
  $('preparedStatus').textContent='Download requested. Check Downloads or Files. If nothing saves, try another available option.';
  if(route==='attachment')setTimeout(()=>{
    if(state.prepared!==ready||ready.attempt!==attempt||!ready.attachmentPending)return;
    ready.attachmentPending=false;
    recordDiagnostic('attachment-response-not-observed');
    updateDownloadDiagnostics({lastOutcome:'not-observed'});
    $('preparedStatus').textContent='No local attachment response was observed. The browser may have handled or blocked it. Check Downloads, try direct download, or copy a report.';
  },8000);
}
function observeAttachment(event){
  const ready=state.prepared,message=event.data;
  if(!ready?.local||!ready.attachmentPending||message?.type!=='DTF_ATTACHMENT_RESULT_V1'||
     event.source!==navigator.serviceWorker.controller||message.token!==new URL(ready.local.url).pathname.split('/').pop())return;
  ready.attachmentPending=false;
  const ok=message.status===200;
  recordDiagnostic(ok?'attachment-response-issued':'attachment-response-error');
  updateDownloadDiagnostics({lastOutcome:ok?'response-issued':'response-error',responseStatus:message.status});
  $('preparedStatus').textContent=ok
    ?'Local attachment served to the browser. Check Downloads or Files; the app cannot confirm that the phone saved it.'
    :'Local attachment was unavailable. Try direct download or copy a report.';
}
async function pickPrepared(event){
  const ready=state.prepared;
  if(!ready||state.busy||ready.picking||!canPickFile())return;
  ready.picking=true;$('pickPrepared').disabled=true;
  ready.attempt++;ready.attachmentPending=false;
  recordSaveAttempt('picker',event);
  recordDiagnostic('picker-save-requested');
  try{
    await saveWithPicker(ready.blob,ready.name);
    recordDiagnostic('picker-save-complete');
    if(state.prepared===ready)updateDownloadDiagnostics({lastOutcome:'write-complete'});
    if(state.prepared===ready)$('preparedStatus').textContent='File saved successfully to the location you selected.';
  }catch(error){
    recordDiagnostic(error?.name==='AbortError'?'picker-save-cancelled':'picker-save-failed',error);
    if(state.prepared===ready)updateDownloadDiagnostics({lastOutcome:error?.name==='AbortError'?'cancelled':'error'});
    if(state.prepared===ready)$('preparedStatus').textContent=error?.name==='AbortError'
      ?'Saving cancelled. Your file is still ready.':'Could not save to the selected location. Try another download option.';
  }finally{ready.picking=false;if(state.prepared===ready)renderPrepared();}
}
async function sharePrepared(event) {
  const ready = state.prepared;
  if (!ready?.file || state.busy) return;
  ready.attempt++;ready.attachmentPending=false;
  recordSaveAttempt('share',event);recordDiagnostic('share-requested');
  try {
    // Call from the actual button click, before any asynchronous work.
    await navigator.share({files:[ready.file], title:ready.name});
    recordDiagnostic('share-complete');
    if(state.prepared===ready){updateDownloadDiagnostics({lastOutcome:'share-complete'});$('preparedStatus').textContent='Share action completed. Check your chosen destination.';}
  } catch (error) {
    recordDiagnostic(error?.name==='AbortError'?'share-cancelled':'share-failed',error);
    if (state.prepared !== ready) return;
    updateDownloadDiagnostics({lastOutcome:error?.name==='AbortError'?'cancelled':'error'});
    $('preparedStatus').textContent = error.name === 'AbortError'
      ? 'Sharing cancelled. Your file is still ready.'
      : 'Sharing was unavailable. Use Save PNG / ZIP instead; your file is still ready.';
  }
}
function progress(active, percent = 0, title = 'Preparing print file…') {
  $('exportProgress').hidden = !active;
  $('progressTitle').textContent = title;
  $('progressBar').value = percent;
  $('progressValue').textContent = percent + '%';
}
async function exportSheets(all = false) {
  const plan = currentPlan();
  if (state.busy || !plan?.pages.length) return;
  const settings=state.project.settings;
  startDownloadDiagnostics({format:all?'ZIP':'PNG',ppi:Number(settings.ppi),
    widthPx:Math.round(settings.sheetW*settings.ppi),heightPx:Math.round(settings.sheetH*settings.ppi),
    sheetCount:all?plan.pageCount:1});
  const problems = currentProblems();
  if(problems.blockers.length){recordDiagnostic('export-blocked');updateDownloadDiagnostics({lastOutcome:'blocked'});toast('Please fix the layout issues before downloading.',true);return;}
  if (problems.warnings.length) {
    const short = problems.warnings.slice(0, 3).join('\n');
    if (!confirm('Please check these artwork issues:\n\n' + short +
      '\n\nContinue downloading?')) {recordDiagnostic('export-cancelled');updateDownloadDiagnostics({lastOutcome:'cancelled'});return;}
  }
  if (all && plan.pageCount > 50) {recordDiagnostic('export-blocked');updateDownloadDiagnostics({lastOutcome:'blocked'});toast('Please download each sheet separately.', true);return; }
  // Freeze any pending background contour refinement to the layout the user saw.
  clearTimeout(state.shapeTimer);
  ++state.generation;
  const version = state.layoutVersion, pageIndex = state.page;
  const sheet = currentSheet();
  clearPrepared();
  state.busy = true;
  state.exporting = true;
  render();
  progress(true);
  try {
    const p = state.project;
    const dpi = p.settings.ppi;
    const dimensions = shown(p.settings.sheetW, 'in') + ' × ' + shown(p.settings.sheetH, 'in') + ' in · ' + dpi + ' PPI';
    if (all) {
      const files = [];
      for (let i = 0; i < plan.pages.length; i++) {
        const blob = await exportPng(p, plan.pages[i], value =>
          progress(true, Math.round((i + value / 100) / plan.pageCount * 100),
            'Creating sheet ' + (i + 1) + ' of ' + plan.pageCount + '…'));
        files.push({ blob, name: 'DTF-sheet-' + String(i + 1).padStart(2, '0') +
          '-of-' + plan.pageCount + '-' + dpi + 'PPI.png' });
      }
      progress(true, 100, 'Packaging your sheets…');
      const zip = await zipPngFiles(files);
      if (version !== state.layoutVersion) throw Error('The layout changed; please prepare the files again');
      await prepareDownload(zip, 'DTF-' + plan.pageCount + '-sheets.zip', plan.pageCount + ' sheets · ' + dimensions);
    } else {
      const blob = await exportPng(p, sheet, value =>
        progress(true, value, 'Creating transparent PNG…'));
      if (version !== state.layoutVersion || pageIndex !== state.page) throw Error('The layout changed; please prepare the file again');
      await prepareDownload(blob, 'DTF-sheet-' + (pageIndex + 1) + '-of-' + plan.pageCount +
        '-' + shown(p.settings.sheetW, 'in') + 'x' + shown(p.settings.sheetH, 'in') +
        'in-' + dpi + 'PPI.png', dimensions);
    }
    // prepareDownload sets the status for the available routes.
  } catch (error) {
    recordDiagnostic('export-failed',error);
    updateDownloadDiagnostics({lastOutcome:'error'});
    toast('Could not prepare file: ' + (error.message || String(error)) +
      '. Try Chrome or a PC if the print file is too large.', true);
  } finally {
    state.busy = false;
    state.exporting = false;
    progress(false);
    render();
  }
}
function saveBackup() {
  const data = JSON.stringify(state.project);
  const blob = new Blob([data], { type: 'application/json' });
  recordDiagnostic('backup-save-requested');
  download(blob, 'DTF-editable-layout.json');
  toast('Editable layout download requested. Check your browser downloads.');
}
async function openBackup(file) {
  if (!file) return;
  try {
    if (file.size > 120 * 1024 * 1024) throw Error('File is too large.');
    const project = parseProject(await file.text());
    if (!isSimpleProject(project)) throw Error('This file contains multiple shirt-part designs from an older version.');
    await flushSave();
    // Keep a portable backup import as a separate copy; never replace an
    // existing IndexedDB record just because an imported JSON reused its ID.
    project.id=makeId();
    applyProject(project);
    toast('Saved layout opened as a new copy.');
  } catch (error) { recordDiagnostic('backup-import-failed',error);toast('Cannot open layout: ' + error.message, true); }
}
function bind() {
  backgroundEditor = setupBackgroundEditor({
    getProject: () => state.project,
    onApply: async (assetId,cleanAsset) => {
      if (!state.project.assets[assetId]) throw Error('This design is no longer available.');
      state.project.assets[assetId] = {...cleanAsset,id:assetId};
      state.images.delete(assetId);
      state.page = 0;
      clearManual();
      recompute();
    },
    onToast: (message) => toast(message),
    autoEnabled: () => state.project.settings.autoRemoveBg === true
  });
  $('bgOpenButton').addEventListener('click', () => backgroundEditor.open());
  $('bgAutoEnabled').addEventListener('change', event => {
    state.project.settings.autoRemoveBg = !!event.target.checked;
    $('bgAutoState').textContent = event.target.checked ? 'On' : 'Off';
    persist();
    toast(event.target.checked ?
      'Auto-remove enabled for opening artwork. You must still approve any cutout.' :
      'Auto-remove turned off. Your artwork will be left untouched unless you edit it.');
  });
  $('uploadInput').addEventListener('change', event => {
    addFiles([...event.target.files]);
    event.target.value = '';
  });
  $('designList').addEventListener('change', onDesignChange);
  $('designList').addEventListener('click', event => {
    const button = event.target.closest('button[data-remove]');
    if (button) removeDesign(button.dataset.remove);
  });
  for (const name of ['sheetW', 'sheetH', 'margin', 'gap', 'ppi', 'rotate'])
    $(name).addEventListener('change', updateSettings);
  $('editFilmSize').addEventListener('click',()=>{
    $('printerOptions').open=true;
    $('printerOptions').scrollIntoView({behavior:'smooth',block:'nearest'});
    $('sheetW').focus({preventScroll:true});
  });
  $('resetFilmSize').addEventListener('click',()=>{
    const settings={...state.project.settings,sheetW:DEFAULTS.sheetW,sheetH:DEFAULTS.sheetH};
    if(!sheetValid(settings)){
      toast('Reset needs smaller safe edges. Adjust the printer margins first.',true);
      return;
    }
    state.project.settings=settings;
    state.page=0;clearManual();recompute();
    toast('Film size reset to 22 × 39 inches.');
  });
  $('unitSelect').addEventListener('change', event => {
    const selected = event.target.value;
    if (!VALID_UNITS.includes(selected)) return;
    // 'Units for all' resets previous overrides; no physical inch values change.
    state.project.settings.unit = selected;
    state.project.settings.fieldUnits = {};
    render();
    persist();
  });
  for (const field of ['sheetW','sheetH','margin','gap']) {
    $(field + 'Unit').addEventListener('change', event => {
      setUnitFor(field, event.target.value);
      render();
      persist();
    });
  }
  $('designUnitList').addEventListener('change', event => {
    const fieldId = event.target.dataset?.designUnit;
    if (!fieldId || !state.project.bundles.some(b => b.id === fieldId)) return;
    setUnitFor(widthField(fieldId), event.target.value);
    render();
    persist();
  });
  $('fillExtraButton').addEventListener('click', () => {
    if (state.project.settings.fillExtras) {
      state.project.settings.fillExtras = false;
      recompute();
      toast('Extra copies removed. Your requested quantities are unchanged.');
      return;
    }
    const plan = currentPlan();
    if (!plan?.pageCount || currentProblems().blockers.length) return;
    if (!confirm('Fill remaining film space with OPTIONAL extra copies of your uploaded designs? ' +
        'Your requested quantities and print sizes stay unchanged, and no new sheet will be added. ' +
        'The extra copies will be included in the print file.')) return;
    state.project.settings.fillExtras = true;
    recompute();
    const extras = currentPlan()?.extraCount || 0;
    toast(extras ? extras + ' optional extra copies added without using another sheet.' :
      'No additional copies fit at their current print sizes.');
  });
  $('repackButton').addEventListener('click', () => {
    state.page = 0;
    clearManual();
    recompute();
    toast(count() ? 'Automatically rearranged all designs.' : 'Add images first.');
  });
  $('moveButton').addEventListener('click', () => {
    state.manualMode = !state.manualMode;
    state.pinch = null;
    stopSheetPan();
    state.selectedKey = null;
    render();
    if (state.manualMode) toast('Drag designs in the film preview. Tap Done moving when finished.');
  });
  $('zoomIn').addEventListener('click',()=>setZoom(state.zoom+.5));
  $('zoomOut').addEventListener('click',()=>setZoom(state.zoom-.5));
  $('zoomFit').addEventListener('click',()=>{stopSheetPan();setZoom(1);});
  bindSheetPan();
  bindSheetPinch();
  $('prevPage').addEventListener('click', () => {
    if (state.busy) return;
    if (state.prepared?.blob.type === 'image/png') clearPrepared();
    state.page = Math.max(0, state.page - 1);render();
  });
  $('nextPage').addEventListener('click', () => {
    if (state.busy) return;
    if (state.prepared?.blob.type === 'image/png') clearPrepared();
    state.page = Math.min((currentPlan()?.pageCount || 1) - 1, state.page + 1);render();
  });
  $('sheetCanvas').addEventListener('pointerdown', pointerDown);
  $('sheetCanvas').addEventListener('pointermove', pointerMove);
  $('sheetCanvas').addEventListener('pointerup', pointerUp);
  $('sheetCanvas').addEventListener('pointercancel', pointerCancel);
  $('sheetCanvas').addEventListener('keydown', manualKeyDown);
  $('downloadPng').addEventListener('click', () => exportSheets(false));
  $('downloadZip').addEventListener('click', () => exportSheets(true));
  $('savePrepared').addEventListener('click',requestPreparedSave);
  $('saveAlternate').addEventListener('click',requestPreparedSave);
  $('pickPrepared').addEventListener('click',pickPrepared);
  navigator.serviceWorker?.addEventListener('message',observeAttachment);
  $('sharePrepared').addEventListener('click', sharePrepared);
  $('dismissPrepared').addEventListener('click', clearPrepared);
  $('saveBackup').addEventListener('click', saveBackup);
  $('saveLocallyNow').addEventListener('click',()=>{if(!state.busy){persist();flushSave();}});
  $('openBackup').addEventListener('change', async event => {
    await openBackup(event.target.files?.[0]);
    event.target.value = '';
  });
  $('clearButton').addEventListener('click', async () => {
    if (state.busy || (count() && !confirm('Start a new sheet? Your previous saved layout can be opened from recovery.'))) return;
    await flushSave();
    const previousUnit = unit();
    clearManual();
    state.zoom=1;
    state.pinch=null;
    stopSheetPan();
    $('zoomLabel').textContent='Fit';
    $('zoomOut').disabled=true;
    $('zoomIn').disabled=false;
    $('zoomFit').disabled=true;
    state.project = newProject();
    state.project.settings.unit = previousUnit;
    state.page = 0;state.images.clear();
    recompute();
    toast('New sheet is ready.');
  });
  $('refreshRecovery').addEventListener('click',refreshRecovery);
  $('recoverySelect').addEventListener('change',()=>{$('recoverButton').disabled=$('recoverySelect').value==='';});
  $('recoverButton').addEventListener('click',recoverSelected);
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden')flushSave();});
  window.addEventListener('pagehide',flushSave);
  window.addEventListener('resize', () => requestAnimationFrame(drawPreview));
}
async function init() {
  bind();
  pruneLocalDownloads().catch(()=>{});
  try {
    const id=localStorage.getItem(STORE_KEY);
    if (id) {
      const previous=await openLocal(id);
      if (!isSimpleProject(previous)) throw Error('Saved layout unavailable or unsupported');
      state.project=previous;
      setSaveState('restored');
    }
  } catch (error) {
    recordDiagnostic('restore-failed',error);
    setSaveState('restore-error');
    $('recoveryDetails').open=true;
    $('recoveryStatus').textContent='The last layout could not be restored. Its stored record has not been replaced. Choose a saved copy or checkpoint below.';
    toast('Last layout could not be restored. Use recovery or an editable backup.',true);
  }
  // Recompute without autosaving a blank project over the last known pointer.
  recompute();
  state.initialized=true;
  if ('serviceWorker' in navigator && location.protocol.startsWith('http'))
    watchServiceWorker();
}
init().catch(error => {recordDiagnostic('startup-failed',error);toast('Could not start layout tool: '+error.message,true);});
