import { DEFAULTS, ROLES, optimize, preflight, financials, sheetValid } from './engine.js';
import { newProject, makeId, saveLocal, listLocal, openLocal, removeLocal, parseProject, importArtwork, saveTemplate, listTemplates, openTemplate, removeTemplate } from './storage.js';
import { loadImages, drawPlacement, exportPng, exportProof, zipPngFiles, download } from './export.js';

const $ = id => document.getElementById(id);
const money = n => '₱' + Number(n || 0).toLocaleString('en-PH', { maximumFractionDigits: 2, minimumFractionDigits: 2 });
const dec = n => Number(n || 0).toFixed(2);
const escapeHtml = s => String(s ?? '').replace(/[&<>"']/g, c =>
  ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[c]);
const int = (id, fallback = 0) => Number.isFinite(Number($(id)?.value)) ? Number($(id).value) : fallback;
const cell = (text, cls = '') => '<span class="' + cls + '">' + escapeHtml(text) + '</span>';
const state = {
  project: newProject(), result: { plans: [], errors: [] },
  plan: 0, page: 0, editing: null, selectedPiece: null,
  dragging: null, previewScale: 10, images: new Map(), autosave: null,
  isExporting: false, isInitializing: false, pendingPreviews: {}
};
function toast(message, error = false) {
  const el = $('toast');
  el.textContent = message;
  el.className = error ? 'error' : '';
  el.hidden = false;
  clearTimeout(toast.timeout);
  toast.timeout = setTimeout(() => { el.hidden = true; }, 4800);
}
function currentPlan() { return state.result.plans[state.plan] || null; }
function currentPage() { return currentPlan()?.pages[state.page] || null; }
function layoutSignature() {
  const p = state.project, s = p.settings;
  return JSON.stringify({
    sheet: [s.sheetW, s.sheetH, s.margin, s.gap, s.ppi, s.rotate],
    bundles: p.bundles.map(b => ({ id:b.id,qty:b.qty,
      parts:ROLES.map(role => {
        const part = b.parts?.[role];
        return part?.assetId ? [role,part.assetId,part.widthIn,part.trim] : null;
      })
    }))
  });
}
function manualKey(plan, page, p) { return plan.id + ':' + page.index + ':' + p.key; }
function applyManuals() {
  const saved = state.project.manuals || {};
  for (const plan of state.result.plans) for (const page of plan.pages) for (const p of page.placements) {
    const values = saved[manualKey(plan, page, p)];
    if (!values) continue;
    p.x = Number(values.x); p.y = Number(values.y); p.rotated = !!values.rotated;
    p.w = p.rotated ? p.originalH : p.originalW;
    p.h = p.rotated ? p.originalW : p.originalH;
  }
}
function saveManual(p) {
  const plan = currentPlan(), page = currentPage();
  if (!plan || !page || !p) return;
  if (!state.project.manuals) state.project.manuals = {};
  state.project.manuals[manualKey(plan, page, p)] = { x:p.x, y:p.y, rotated:p.rotated };
  const key = plan.id + ':' + page.index;
  if (Object.values(state.project.checks?.[key] || {}).some(Boolean)) {
    state.project.checks[key] = {};
    toast('Sheet artwork changed. Production checks reset to prevent an outdated print run.');
  }
  renderChecklist();
  scheduleSave();
}
function recompute(resetPage = false) {
  const sig = layoutSignature();
  if (state.project.checksSignature !== sig) {
    state.project.checks = {};
    state.project.manuals = {};
    state.project.checksSignature = sig;
  }
  state.result = optimize(state.project);
  applyManuals();
  if (resetPage) { state.page = 0; state.plan = 0; state.selectedPiece = null; }
  state.plan = Math.min(state.plan, Math.max(0, state.result.plans.length - 1));
  state.page = Math.min(state.page, Math.max(0, (currentPlan()?.pages.length || 1) - 1));
  render();
  scheduleSave();
}
function scheduleSave() {
  if (state.isInitializing) return;
  clearTimeout(state.autosave);
  state.autosave = setTimeout(async () => {
    try {
      await saveLocal(state.project);
      localStorage.setItem('dtf-last-order',state.project.id);
      $('saveState').textContent = 'Saved on this device';
      await populateSaved();
    } catch (_) {
      $('saveState').textContent = 'Device save unavailable; download a backup.';
    }
  }, 1400);
  $('saveState').textContent = 'Saving locally…';
}
async function populateSaved() {
  try {
    const list = await listLocal(), sel = $('savedOrders'), selected = sel.value;
    sel.replaceChildren();
    const first = new Option('Choose saved order', '');
    sel.add(first);
    list.forEach(item => sel.add(new Option(item.title + ' · ' + new Date(item.modifiedAt).toLocaleDateString(), item.id)));
    sel.value = list.some(o => o.id === selected) ? selected : '';
    const templates=await listTemplates(),menu=$('savedTemplates'),was=menu.value;
    menu.replaceChildren(new Option('Choose saved design template',''));
    templates.forEach(t=>menu.add(new Option(t.name,t.id)));
    menu.value=templates.some(t=>t.id===was)?was:'';
  } catch (_) { $('saveState').textContent = 'Local storage unavailable — use backups'; }
}
function fillSettings() {
  for (const id of ['sheetW','sheetH','margin','gap','ppi','sheetCost','sellingPrice','shirtCost','pressCost','extrasCost','previousLayoutFee'])
    $(id).value = state.project.settings[id];
  $('allowRotate').checked = state.project.settings.rotate !== false;
  const s = state.project.settings;
  $('sheetPreset').value = s.sheetW === 22 && s.sheetH === 39 ? '22,39' :
    s.sheetW === 22 && s.sheetH === 40 ? '22,40' : 'custom';
  $('projectName').value = state.project.title;
}
function settingsChanged() {
  const settings = { ...state.project.settings };
  for (const id of ['sheetW','sheetH','margin','gap','ppi','sheetCost','sellingPrice','shirtCost','pressCost','extrasCost','previousLayoutFee'])
    settings[id] = int(id, settings[id]);
  settings.rotate = $('allowRotate').checked;
  if (!sheetValid(settings)) { toast('Check sheet dimensions, margin, spacing, and resolution.', true);return; }
  for (const key of ['sheetCost','sellingPrice','shirtCost','pressCost','extrasCost','previousLayoutFee']) {
    if (settings[key] < 0 || settings[key] > 1000000) { toast('Costs and prices must be between 0 and ₱1,000,000.', true); return; }
  }
  state.project.settings = settings;
  recompute();
}
function gcAssets() {
  const used = new Set();
  for (const b of state.project.bundles) for (const p of Object.values(b.parts || {})) if (p?.assetId) used.add(p.assetId);
  for (const id of Object.keys(state.project.assets)) if (!used.has(id)) {
    delete state.project.assets[id];
    state.images.delete(id);
  }
}
function setPreview(role, asset) {
  const box = $('box-' + role), prev = $('preview-' + role);
  if (!box || !prev) return;
  prev.replaceChildren();
  if (asset) {
    const img = new Image(); img.src = asset.src || asset; img.alt = role + ' artwork preview';
    prev.append(img);
    box.classList.add('has-art');
  } else {
    const span = document.createElement('span');
    span.className = 'hint';
    span.textContent = 'Tap to choose image';
    prev.append(span);
    box.classList.remove('has-art');
  }
}
function clearForm() {
  for (const url of Object.values(state.pendingPreviews)) URL.revokeObjectURL(url);
  state.pendingPreviews = {};
  state.editing = null; $('editHeading').textContent = 'Create shirt design set';
  $('bundleName').value = ''; $('bundleQty').value = 3;
  $('bundlePrice').value = state.project.settings.sellingPrice;
  $('bundleShirtCost').value = state.project.settings.shirtCost;
  $('editSubmit').textContent = '＋ Add set to order';
  $('cancelEdit').hidden = true;
  for (const role of ROLES) {
    $('file-' + role).value = '';
    $('include-' + role).checked = role === 'front' || role === 'back';
    $('width-' + role).value = ({front:4,back:11,sleeve:3,label:2})[role];
    $('trim-' + role).checked = true;
    setPreview(role, null);
  }
}
function editBundle(id) {
  const b = state.project.bundles.find(b => b.id === id);
  if (!b) return;
  state.editing = b.id;
  $('editHeading').textContent = 'Edit ' + b.name;
  $('bundleName').value = b.name; $('bundleQty').value = b.qty;
  $('bundlePrice').value = b.price; $('bundleShirtCost').value = b.shirtCost;
  $('editSubmit').textContent = 'Save changes';
  $('cancelEdit').hidden = false;
  for (const role of ROLES) {
    const part = b.parts?.[role];
    $('file-' + role).value = '';
    $('include-' + role).checked = !!part?.assetId;
    $('width-' + role).value = part?.widthIn || ({front:4,back:11,sleeve:3,label:2})[role];
    $('trim-' + role).checked = part?.trim !== false;
    setPreview(role, part?.assetId ? state.project.assets[part.assetId] : null);
  }
  $('bundleEditor').scrollIntoView({ behavior:'smooth', block:'start' });
}
async function saveBundle(event) {
  event.preventDefault();
  const btn = $('editSubmit'), old = state.project.bundles.find(b => b.id === state.editing);
  const name = $('bundleName').value.trim().slice(0, 120);
  const qty = Math.floor(int('bundleQty'));
  if (!name || qty < 1 || qty > 200) { toast('Enter a name and a quantity from 1 to 200.', true); return; }
  const price = int('bundlePrice'), shirtCost = int('bundleShirtCost');
  if (price < 0 || shirtCost < 0) { toast('Price and shirt cost cannot be negative.', true); return; }
  const parts = {}, assets = {};
  btn.disabled = true; btn.textContent = 'Reading images…';
  try {
    for (const role of ROLES) {
      if (!$('include-' + role).checked) continue;
      const file = $('file-' + role).files?.[0];
      const existing = old?.parts?.[role];
      let assetId = existing?.assetId;
      if (file) {
        const asset = await importArtwork(file);
        assets[asset.id] = asset; assetId = asset.id;
      }
      if (!assetId) continue;
      const width = int('width-' + role);
      if (!(width > 0 && width <= 80)) throw Error(role + ' width must be between 0 and 80 inches.');
      parts[role] = { assetId, widthIn:width, trim:$('trim-' + role).checked };
    }
    if (!Object.keys(parts).length) throw Error('Upload at least a front, back or other design.');
    const total = state.project.bundles.reduce((sum,b) => sum + (b.id === state.editing ? 0 : b.qty),qty);
    if (total > 400) throw Error('For reliable performance, the order cannot exceed 400 shirts.');
    Object.assign(state.project.assets, assets);
    const bundle = { id: old?.id || makeId(), name, qty, price, shirtCost, parts };
    if (old) state.project.bundles.splice(state.project.bundles.findIndex(b => b.id === old.id),1,bundle);
    else state.project.bundles.push(bundle);
    gcAssets();
    clearForm(); recompute(true);
    toast('Design set saved. The optimizer kept each shirt front/back pair together.');
  } catch (error) { toast(error.message || 'Could not save design.', true); }
  finally { btn.disabled = false; btn.textContent = state.editing ? 'Save changes' : '＋ Add set to order'; }
}
function renderBundles() {
  const root = $('bundleList');
  if (!state.project.bundles.length) {
    root.innerHTML = '<div class="empty"><strong>No shirt sets added yet.</strong>Upload front and/or back art above, set quantity, and add your first set.</div>';
    return;
  }
  root.innerHTML = state.project.bundles.map(b => {
    const kinds = ROLES.filter(role => b.parts?.[role]?.assetId);
    const pics = kinds.map(role => {
      const asset = state.project.assets[b.parts[role].assetId];
      return asset ? '<img alt="' + escapeHtml(role) + ' artwork" src="' + escapeHtml(asset.src) + '">' : '';
    }).join('');
    return '<article class="bundle"><div class="row between"><div><div class="bundle-title">' + escapeHtml(b.name) + '</div><div class="bundle-meta">' + b.qty + ' shirts · ' +
      escapeHtml(kinds.join(' + ')) + ' · ' + money(b.price) + ' each</div></div><span class="chip">' + b.qty * kinds.length + ' prints</span></div>' +
      '<div class="bundle-thumbs">' + pics + '</div><div class="bundle-actions"><button data-action="duplicate" data-id="' + escapeHtml(b.id) + '">Copy set</button>' +
      '<button data-action="edit" data-id="' + escapeHtml(b.id) + '">Edit</button><button data-action="template" data-id="' + escapeHtml(b.id) + '">Save template</button><button class="danger quiet" data-action="remove" data-id="' + escapeHtml(b.id) + '">Remove</button></div></article>';
  }).join('');
}
function renderPlanOptions() {
  const root = $('planOptions');
  root.replaceChildren();
  const plans = state.result.plans;
  if (!plans.length) {
    root.innerHTML = '<p class="help">Add artwork to compare three arrangement strategies.</p>';
    return;
  }
  plans.slice(0, 3).forEach((plan, idx) => {
    const button = document.createElement('button');
    button.type = 'button'; button.className = 'plan-choice' + (idx === state.plan ? ' selected' : '');
    button.innerHTML = '<b>' + escapeHtml(idx === 0 ? 'Recommended' : plan.label) + '</b><span>' +
      plan.pageCount + ' sheet' + (plan.pageCount === 1 ? '' : 's') + ' · ' +
      plan.meanUtilization + '% covered</span><span>' + plan.totalUsedLength + ' in occupied length</span>';
    button.onclick = () => { state.plan = idx; state.page = 0; state.selectedPiece = null; render(); };
    root.append(button);
  });
}
function renderCounters() {
  const plan = currentPlan(), stats = financials(state.project, plan);
  const req = state.result.requestedSets || 0, pages = plan?.pageCount || 0;
  $('totalShirts').textContent = stats.garments + ' / ' + req;
  $('totalSheets').textContent = String(pages);
  $('grossProfit').textContent = money(stats.profit);
  $('grossMargin').textContent = stats.margin + '% gross margin';
  $('costPerShirt').textContent = money(stats.costPerGarment);
  $('filmCost').textContent = money(stats.printCost);
  $('garmentCosts').textContent = money(stats.garmentCosts);
  $('revenue').textContent = money(stats.revenue);
  $('potentialSavings').textContent = money(stats.potentialFeesAvoided);
  $('coverageAll').textContent = plan ? plan.meanUtilization + '%' : '—';
  $('profitDisclaimer').textContent = stats.garments ?
    'Gross profit estimate for '+stats.garments+' finished shirts; excludes any unentered taxes, overhead, refunds and fees.' :
    'Add art, quantities and costs for an estimate.';
}
function pageImages() {
  const page = currentPage();
  if (!page) return;
  for (const id of new Set(page.placements.map(p => p.assetId))) {
    const asset = state.project.assets[id];
    if (!asset) continue;
    if (state.images.has(id)) continue;
    const img = new Image();state.images.set(id,img);
    img.onload = () => drawCanvas();
    img.src = asset.src;
  }
}
function drawCanvas() {
  const canvas = $('sheetCanvas'), viewport = $('paperViewport');
  const s = state.project.settings, page = currentPage();
  const maxW = Math.max(220, Math.min(500, viewport.clientWidth - 30));
  const scale = Math.max(1, Math.min(maxW / s.sheetW, 700 / s.sheetH));
  state.previewScale = scale;
  const cssW = Math.round(s.sheetW * scale), cssH = Math.round(s.sheetH * scale);
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.style.width = cssW + 'px'; canvas.style.height = cssH + 'px';
  canvas.width = Math.round(cssW * dpr); canvas.height = Math.round(cssH * dpr);
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cssW, cssH);
  ctx.strokeStyle = '#c24a67'; ctx.setLineDash([4,3]);ctx.lineWidth = 1.1;
  ctx.strokeRect(s.margin * scale, s.margin * scale,
    (s.sheetW - 2*s.margin) * scale, (s.sheetH - 2*s.margin) * scale);
  ctx.setLineDash([]);
  if (!page) {
    ctx.fillStyle='#43536c';ctx.font='bold 15px system-ui';ctx.textAlign='center';
    ctx.fillText('Add designs to start',cssW/2,cssH/2);return;
  }
  pageImages();
  for (const p of page.placements) {
    const image = state.images.get(p.assetId);
    if (image?.complete && image.naturalWidth) {
      drawPlacement(ctx,p,image,scale);
    } else {
      ctx.fillStyle = '#60718e66'; ctx.fillRect(p.x*scale,p.y*scale,p.w*scale,p.h*scale);
    }
    ctx.save();
    ctx.strokeStyle = p.key === state.selectedPiece ? '#4e43ff' : '#53688a';
    ctx.lineWidth = p.key === state.selectedPiece ? 3 : 1;
    ctx.strokeRect(p.x*scale,p.y*scale,p.w*scale,p.h*scale);
    if (p.w*scale > 32 && p.h*scale > 23) {
      ctx.font='bold 10px system-ui';ctx.textAlign='left';
      const label=p.role.toUpperCase()+' '+p.garmentIndex;
      const width=Math.min(p.w*scale,Math.ceil(ctx.measureText(label).width)+8);
      ctx.fillStyle='rgba(10,19,33,.76)'; ctx.fillRect(p.x*scale,p.y*scale,width,17);
      ctx.fillStyle='#fff';ctx.fillText(label,p.x*scale+4,p.y*scale+12);
    }
    ctx.restore();
  }
}
function renderSheet() {
  const plan = currentPlan(), page = currentPage(), s = state.project.settings;
  $('sheetCounter').textContent = plan ? 'Sheet '+(state.page+1)+' of '+plan.pageCount : 'No sheet yet';
  $('pagePrev').disabled = !plan || state.page === 0;
  $('pageNext').disabled = !plan || state.page >= plan.pageCount - 1;
  $('coverageSheet').textContent = page ? page.utilization + '%' : '—';
  $('lengthSheet').textContent = page ? page.usedLength + ' / ' + s.sheetH + ' in' : '—';
  $('sheetDimensions').textContent = s.sheetW + ' × ' + s.sheetH + ' in · '+s.ppi+' PPI';
  $('pixels').textContent = Math.round(s.sheetW*s.ppi).toLocaleString()+' × '+Math.round(s.sheetH*s.ppi).toLocaleString()+' px';
  $('pieceCount').textContent = page ? page.placements.length + ' transfers · ' + page.kitIds.length + ' complete shirts' : 'No artwork';
  $('exportPNG').disabled = !page || state.isExporting;
  $('exportAll').disabled = !plan || plan.pageCount < 2 || state.isExporting;
  $('exportProof').disabled = !page || state.isExporting;
  drawCanvas();
  renderSelected();
}
function selected() { return currentPage()?.placements.find(p => p.key === state.selectedPiece) || null; }
function renderSelected() {
  const p = selected();
  $('selectedInfo').hidden = !p;
  $('selectedEmpty').hidden = !!p;
  if (!p) return;
  $('selectedName').textContent = (state.project.bundles.find(b=>b.id===p.bundleId)?.name || 'Design') +
    ' · '+p.role+' · shirt '+p.garmentIndex;
  $('posX').value = dec(p.x); $('posY').value = dec(p.y);
  $('rotateSelected').textContent = p.rotated ? '↶ Unrotate' : '⤾ Rotate 90°';
}
function renderPreflight() {
  const container = $('preflight'), plan = currentPlan(), page = currentPage();
  if (!page) {
    const problems=[...state.result.errors,...(plan?.errors||[])];
    container.className='alert '+(problems.length?'bad':'');
    container.textContent=problems.length?problems.slice(0,6).join(' | '):
      'Waiting for design sets. Upload front and/or back art and set your shirt quantity.';
    $('unfitWarning').hidden=!problems.length;
    if(problems.length)$('unfitWarning').textContent=problems.slice(0,6).join(' | ');
    return;
  }
  const pf=preflight(state.project,plan,state.page), summary = [];
  if (pf.blockers.length) summary.push('<strong>Must fix before export</strong><ul>'+
    pf.blockers.slice(0,10).map(x=>'<li>'+escapeHtml(x)+'</li>').join('')+'</ul>');
  if (pf.warnings.length) summary.push('<strong>Review before printing</strong><ul>'+
    pf.warnings.slice(0,10).map(x=>'<li>'+escapeHtml(x)+'</li>').join('')+'</ul>');
  if (!summary.length) summary.push('No geometry or resolution warnings found. Still confirm file requirements with your print shop.');
  container.className='alert '+(pf.blockers.length?'bad':pf.warnings.length?'warn':'good');
  container.innerHTML=summary.join('');
  if (plan.errors.length || state.result.errors.length) {
    const problems=[...state.result.errors,...plan.errors];
    $('unfitWarning').hidden=false;
    $('unfitWarning').textContent=problems.slice(0,5).join(' | ');
  } else $('unfitWarning').hidden=true;
}
const steps = [
  ['art','Artwork / dimensions checked'],
  ['printer','Print shop approved sheet settings'],
  ['printed','Film printed'],
  ['cut','Transfers cut and sorted'],
  ['pressed','Heat-pressed onto shirts'],
  ['packed','Order checked and packed']
];
function renderChecklist() {
  const plan=currentPlan(),page=currentPage(),container=$('productionChecks');
  if(!plan||!page){container.innerHTML='<p class="help">Your production checklist appears after adding designs.</p>';return;}
  const id=plan.id+':'+state.page;
  const existing=state.project.checks?.[id] || {};
  container.innerHTML=steps.map(([key,label]) =>
    '<label class="check-row"><input type="checkbox" data-step="'+key+'" '+(existing[key]?'checked':'')+
    '><span>'+escapeHtml(label)+'</span></label>').join('');
  const complete=steps.filter(([key])=>existing[key]).length;
  $('checkProgress').style.width=Math.round(complete/steps.length*100)+'%';
  $('checkPercent').textContent=Math.round(complete/steps.length*100)+'%';
  const counts={};
  for(const kitId of page.kitIds){
    const bid=kitId.substring(0,kitId.lastIndexOf('#'));counts[bid]=(counts[bid]||0)+1;
  }
  $('cuttingNotes').replaceChildren();
  Object.entries(counts).forEach(([id,qty])=>{
    const b=state.project.bundles.find(b=>b.id===id);
    const p=document.createElement('p');
    p.textContent=(b?.name||'Design set')+': '+qty+' shirt sets · '+ROLES.filter(role=>b?.parts?.[role]).join(' + ');
    $('cuttingNotes').append(p);
  });
}
function render() {
  renderBundles();renderPlanOptions();renderCounters();renderSheet();
  renderPreflight();renderChecklist();
  const empty=state.project.bundles.length===0;
  $('emptyHint').hidden=!empty;
  $('planIntro').textContent=empty?'Upload a front/back design set to start.' :
    'Each complete shirt kit is packed together. Choose the plan using the fewest sheets.';
}
function checkCoordsAndUpdate() {
  const p=selected();if(!p)return;
  p.x=Math.round(int('posX',p.x)*100)/100;
  p.y=Math.round(int('posY',p.y)*100)/100;
  saveManual(p);renderSheet();renderPreflight();
}
function rotatePiece() {
  const p=selected();if(!p)return;
  p.rotated=!p.rotated;
  p.w=p.rotated?p.originalH:p.originalW;
  p.h=p.rotated?p.originalW:p.originalH;
  saveManual(p);renderSheet();renderPreflight();
}
function resetPlacement() {
  const p=selected(),plan=currentPlan(),page=currentPage();if(!p)return;
  delete state.project.manuals?.[manualKey(plan,page,p)];
  if(state.project.checks)state.project.checks[plan.id+':'+page.index]={};
  state.result=optimize(state.project);
  applyManuals();render();scheduleSave();
}
function hitTest(x,y) {
  const page=currentPage();
  if(!page)return null;
  return [...page.placements].reverse().find(p=>x>=p.x&&x<=p.x+p.w&&y>=p.y&&y<=p.y+p.h) || null;
}
function canvasPosition(event) {
  const rect=$('sheetCanvas').getBoundingClientRect();
  return { x:(event.clientX-rect.left)/state.previewScale, y:(event.clientY-rect.top)/state.previewScale };
}
function pointerDown(event) {
  if(!currentPage() || event.button!==0)return;
  const point=canvasPosition(event),hit=hitTest(point.x,point.y);
  state.selectedPiece=hit?.key||null;
  renderSelected();drawCanvas();
  if(!hit)return;
  state.dragging={key:hit.key,startX:point.x,startY:point.y,originalX:hit.x,originalY:hit.y};
  $('sheetCanvas').classList.add('dragging');$('sheetCanvas').setPointerCapture(event.pointerId);
  event.preventDefault();
}
function pointerMove(event) {
  const drag=state.dragging,p=selected();
  if(!drag||!p)return;
  const point=canvasPosition(event),s=state.project.settings;
  const snap=v=>Math.round(v*20)/20;
  p.x=snap(Math.max(s.margin,Math.min(s.sheetW-s.margin-p.w,drag.originalX+point.x-drag.startX)));
  p.y=snap(Math.max(s.margin,Math.min(s.sheetH-s.margin-p.h,drag.originalY+point.y-drag.startY)));
  $('posX').value=dec(p.x);$('posY').value=dec(p.y);
  drawCanvas();
}
function pointerUp() {
  if(!state.dragging)return;
  state.dragging=null;$('sheetCanvas').classList.remove('dragging');
  const p=selected();if(p)saveManual(p);
  renderSheet();renderPreflight();
}
function keyboardPlacement(event) {
  const p=selected();if(!p)return;
  const step=event.shiftKey?.25:.05;
  const values={ArrowLeft:[-step,0],ArrowRight:[step,0],ArrowUp:[0,-step],ArrowDown:[0,step]};
  if(!values[event.key])return;
  event.preventDefault();
  p.x=Math.round((p.x+values[event.key][0])*100)/100;
  p.y=Math.round((p.y+values[event.key][1])*100)/100;
  saveManual(p);renderSheet();renderPreflight();
}
function showProgress(visible,percent=0,message='Creating PNG…') {
  $('progressDialog').hidden=!visible;
  $('progressValue').value=percent;$('progressMessage').textContent=message;
  $('progressPercent').textContent=percent+'%';
}
async function exportCurrent(proof=false) {
  const plan=currentPlan(),page=currentPage();
  if(!page||state.isExporting)return;
  const pf=preflight(state.project,plan,state.page);
  if(pf.blockers.length){
    toast('Fix the '+pf.blockers.length+' margin, overlap or spacing issue(s) before exporting.',true);return;
  }
  if(!proof&&pf.warnings.length&&!confirm('Artwork requires review:\n\n'+pf.warnings.slice(0,5).join('\n')+
    '\n\nExport anyway? A print shop test is still necessary.'))return;
  if(!proof&&!confirm('Before printing, confirm with the shop: '+state.project.settings.sheetW+' × '+state.project.settings.sheetH+' inches, transparent RGB PNG, cutting gap, orientation and any RIP mirroring. Export sheet '+(state.page+1)+'?'))return;
  state.isExporting=true;$('exportPNG').disabled=true;$('exportProof').disabled=true;
  showProgress(true,0,proof?'Creating proof…':'Preparing print-resolution PNG…');
  try {
    const blob=proof?await exportProof(state.project,page):await exportPng(state.project,page,
      percent=>showProgress(true,percent,'Exporting transparent PNG ('+state.project.settings.ppi+' PPI)…'));
    const name='DTF-'+String(state.project.title||'order').replace(/[^a-z0-9-]/gi,'-').slice(0,32)+
      '-sheet-'+(state.page+1)+'-of-'+plan.pageCount+(proof?'-PROOF-ONLY':'-'+state.project.settings.ppi+'PPI')+'.png';
    download(blob,name);
    toast((proof?'Proof':'Printable PNG')+' downloaded ('+(blob.size/1048576).toFixed(1)+' MB). Verify with your printing shop.');
  } catch(error) {
    toast('Export failed: '+(error.message||String(error))+'. Try latest Chrome/Safari, or use a PC.',true);
  } finally {
    state.isExporting=false;showProgress(false);$('exportPNG').disabled=false;$('exportProof').disabled=false;
  }
}
async function exportAllSheets() {
  const plan=currentPlan();
  if(!plan||!plan.pageCount)return;
  if(plan.pageCount===1)return exportCurrent(false);
  if(plan.pageCount>50){toast('Large orders must be downloaded in smaller batches, one sheet at a time.',true);return;}
  const problems=plan.pages.flatMap((page,i)=>preflight(state.project,plan,i).blockers.map(x=>'Sheet '+(i+1)+': '+x));
  if(problems.length){toast('Fix print issues first: '+problems.slice(0,2).join(' | '),true);return;}
  const allWarnings=plan.pages.flatMap((page,i)=>preflight(state.project,plan,i).warnings);
  if(allWarnings.length&&!confirm('Some artwork has DPI or background warnings. Continue after reviewing preflight warnings?'))return;
  const s=state.project.settings;
  if(!confirm('Export '+plan.pageCount+' sheets into one ZIP? Confirm '+s.sheetW+' × '+s.sheetH+' in, '+s.ppi+' PPI transparent RGB PNG with your print shop before production.'))return;
  if(plan.pageCount>3&&!confirm('A multi-sheet ZIP can use considerable memory on a phone. Desktop is recommended. Continue?'))return;
  state.isExporting=true;renderSheet();const files=[];
  showProgress(true,0,'Preparing multi-sheet print ZIP…');
  try{
    for(let i=0;i<plan.pageCount;i++){
      const blob=await exportPng(state.project,plan.pages[i],
        percent=>showProgress(true,Math.round((i+percent/100)/plan.pageCount*100),'Exporting sheet '+(i+1)+' of '+plan.pageCount+'…'));
      files.push({name:'sheet-'+String(i+1).padStart(2,'0')+'-'+s.sheetW+'x'+s.sheetH+'in-'+s.ppi+'PPI.png',blob});
    }
    showProgress(true,100,'Packaging sheets…');
    const zipped=await zipPngFiles(files);
    download(zipped,'DTF-'+String(state.project.title||'order').replace(/[^a-z0-9-]/gi,'-').slice(0,32)+'-'+plan.pageCount+'-sheets.zip');
    toast('ZIP downloaded with '+plan.pageCount+' full-size transparent sheet PNGs. Validate with the printing shop.');
  }catch(e){toast('ZIP export failed: '+e.message+'. You can download each sheet individually.',true);}
  finally{state.isExporting=false;showProgress(false);renderSheet();}
}
function downloadBackup() {
  const p=state.project;
  const filename='DTF-project-'+String(p.title||'order').replace(/[^a-z0-9-]/gi,'-').slice(0,40)+'.json';
  download(new Blob([JSON.stringify(p)],{type:'application/json'}),filename);
  toast('Portable project backup downloaded. Import it on another device to continue.');
}
function assignProject(project) {
  state.isInitializing=true;
  clearTimeout(state.autosave);
  state.project=project;
  state.images.clear();state.selectedPiece=null;state.plan=0;state.page=0;
  fillSettings();clearForm();
  state.isInitializing=false;recompute(true);
  localStorage.setItem('dtf-last-order',project.id);
}
async function openProjectFile(file) {
  if(!file)return;
  if(file.size>120*1024*1024){toast('Project backup is too large (120 MB limit).',true);return;}
  try{const p=parseProject(await file.text());assignProject(p);toast('Project imported. Designs stay on this device.');}
  catch(error){toast('Project import failed: '+error.message,true);}
}
function renderDemoImage(role) {
  const canvas=document.createElement('canvas');canvas.width=role==='back'?3000:1400;canvas.height=role==='back'?2400:1100;
  const ctx=canvas.getContext('2d'),w=canvas.width,h=canvas.height;
  ctx.clearRect(0,0,w,h);
  ctx.fillStyle='#f1f6ff';ctx.strokeStyle='#2c718b';ctx.lineWidth=w/95;
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') ctx.roundRect(w*.1,h*.14,w*.8,h*.72,w*.12);
  else ctx.rect(w*.1,h*.14,w*.8,h*.72);
  ctx.stroke();
  ctx.textAlign='center';ctx.fillStyle='#2d86a2';ctx.font='900 '+(w*.13)+'px sans-serif';
  ctx.fillText(role==='back'?'CUSTOM PRINT':'FRONT DESIGN',w/2,h*.49);
  ctx.fillStyle='#6f6bef';ctx.font='bold '+(w*.05)+'px sans-serif';
  ctx.fillText('SAMPLE ARTWORK',w/2,h*.6);
  const src=canvas.toDataURL('image/png');canvas.width=canvas.height=0;return src;
}
async function loadDemo() {
  if(state.project.bundles.length&&!confirm('Replace this order with a demo? The existing order is locally saved.'))return;
  const p=newProject();p.title='Demo front & back shirts';
  for(const role of ['front','back']) {
    const src=renderDemoImage(role),id=makeId();
    p.assets[id]={id,name:role+'-DEMO.png',src,pixelW:role==='back'?3000:1400,
      pixelH:role==='back'?2400:1100,hasTransparency:true,
      crop:{x:0,y:0,w:role==='back'?3000:1400,h:role==='back'?2400:1100}};
  }
  const ids=Object.keys(p.assets);
  p.bundles=[{id:makeId(),name:'Demo Shirt',qty:6,price:350,shirtCost:100,
    parts:{front:{assetId:ids[0],widthIn:4,trim:true},back:{assetId:ids[1],widthIn:11,trim:true}}}];
  assignProject(p);toast('Demo loaded: 6 complete front-and-back shirt sets. Replace them with your actual artwork.');
}
function bind() {
  const watched=['sheetW','sheetH','margin','gap','ppi','allowRotate','sheetCost','sellingPrice','shirtCost','pressCost','extrasCost','previousLayoutFee'];
  watched.forEach(id=>$(id).addEventListener('change',settingsChanged));
  $('sheetPreset').onchange=event=>{
    if(event.target.value==='custom')return;
    const [w,h]=event.target.value.split(',').map(Number);
    $('sheetW').value=w;$('sheetH').value=h;settingsChanged();
  };
  for(const id of ['sheetW','sheetH'])$(id).addEventListener('change',()=>{
    const s=state.project.settings;
    $('sheetPreset').value=s.sheetW===22&&s.sheetH===39?'22,39':s.sheetW===22&&s.sheetH===40?'22,40':'custom';
  });
  $('projectName').addEventListener('change',()=>{state.project.title=$('projectName').value.slice(0,140)||'Untitled DTF order';scheduleSave();});
  $('designForm').addEventListener('submit',saveBundle);
  $('cancelEdit').onclick=clearForm;
  ROLES.forEach(role=>{
    $('file-'+role).addEventListener('change',event=>{
      const file=event.target.files?.[0];if(!file)return;
      const old=state.pendingPreviews[role];if(old)URL.revokeObjectURL(old);
      const url=URL.createObjectURL(file);state.pendingPreviews[role]=url;setPreview(role,{src:url});
      $('include-'+role).checked=true;
    });
  });
  $('bundleList').addEventListener('click',async event=>{
    const button=event.target.closest('button[data-action]');if(!button)return;
    const id=button.dataset.id,action=button.dataset.action;
    const b=state.project.bundles.find(b=>b.id===id);if(!b)return;
    if(action==='edit')editBundle(id);
    if(action==='template') {
      try { await saveTemplate(b,state.project.assets);await populateSaved();toast('Reusable design template saved on this device.'); }
      catch(e) { toast('Could not save template: '+e.message,true); }
    }
    if(action==='remove'&&confirm('Remove '+b.name+' from this order?')){
      state.project.bundles=state.project.bundles.filter(x=>x.id!==id);gcAssets();recompute(true);
    }
    if(action==='duplicate'){
      const total=state.project.bundles.reduce((n,b)=>n+b.qty,0);
      if(total+b.qty>400){toast('Cannot exceed 400 garments in an order.',true);return;}
      state.project.bundles.push({...b,id:makeId(),name:b.name+' copy',parts:structuredClone(b.parts)});
      recompute(true);toast('Set copied. Edit the new set to change its quantity.');
    }
  });
  $('autoArrange').onclick=()=>{state.project.manuals={};state.project.checks={};recompute(true);toast('Layout re-optimized. Manual placements and production checks reset.');};
  $('pagePrev').onclick=()=>{if(state.page>0){state.page--;state.selectedPiece=null;render();}};
  $('pageNext').onclick=()=>{if(state.page<(currentPlan()?.pages.length||0)-1){state.page++;state.selectedPiece=null;render();}};
  $('sheetCanvas').addEventListener('pointerdown',pointerDown);
  $('sheetCanvas').addEventListener('pointermove',pointerMove);
  $('sheetCanvas').addEventListener('pointerup',pointerUp);
  $('sheetCanvas').addEventListener('pointercancel',pointerUp);
  $('sheetCanvas').addEventListener('keydown',keyboardPlacement);
  $('posX').addEventListener('change',checkCoordsAndUpdate);
  $('posY').addEventListener('change',checkCoordsAndUpdate);
  $('rotateSelected').onclick=rotatePiece;
  $('resetSelected').onclick=resetPlacement;
  $('productionChecks').addEventListener('change',event=>{
    const step=event.target.dataset.step,plan=currentPlan();if(!step||!plan)return;
    const id=plan.id+':'+state.page;
    if(!state.project.checks)state.project.checks={};
    if(!state.project.checks[id])state.project.checks[id]={};
    state.project.checks[id][step]=event.target.checked;
    renderChecklist();scheduleSave();
  });
  $('exportPNG').onclick=()=>exportCurrent(false);
  $('exportAll').onclick=exportAllSheets;
  $('exportProof').onclick=()=>exportCurrent(true);
  $('saveNow').onclick=async()=>{try{await saveLocal(state.project);localStorage.setItem('dtf-last-order',state.project.id);$('saveState').textContent='Saved on this device';toast('Order saved on this device.');populateSaved();}catch(e){toast('Could not save here. Download a portable backup.',true);}};
  $('downloadBackup').onclick=downloadBackup;
  $('importBackup').addEventListener('change',event=>{openProjectFile(event.target.files?.[0]);event.target.value='';});
  $('insertTemplate').onclick=async()=>{
    const id=$('savedTemplates').value;
    if(!id)return;
    try {
      const t=await openTemplate(id);if(!t)return;
      const qty=Math.max(1,Math.min(200,Number(t.bundle.qty)||1));
      if(state.project.bundles.reduce((n,b)=>n+b.qty,0)+qty>400)throw Error('Order exceeds 400 shirts.');
      const remapped={};
      for(const [key,asset] of Object.entries(t.assets)) {
        const fresh=makeId();remapped[key]=fresh;
        state.project.assets[fresh]={...asset,id:fresh};
      }
      const bundle={...structuredClone(t.bundle),id:makeId(),qty,
        parts:Object.fromEntries(Object.entries(t.bundle.parts).map(([role,part])=>
          [role,{...part,assetId:remapped[part.assetId]}]))};
      state.project.bundles.push(bundle);recompute(true);toast('Saved template added to this order.');
    }catch(e){toast('Could not insert template: '+e.message,true);}
  };
  $('deleteTemplate').onclick=async()=>{
    const id=$('savedTemplates').value;
    if(!id||!confirm('Delete this saved design template from this device?'))return;
    try{await removeTemplate(id);await populateSaved();toast('Saved design template deleted.');}
    catch(e){toast('Cannot delete template: '+e.message,true);}
  };
  $('loadSaved').onclick=async()=>{
    if(!$('savedOrders').value)return;
    try{const p=await openLocal($('savedOrders').value);if(p){assignProject(p);toast('Saved order opened.');}}
    catch(e){toast('Cannot open saved order: '+e.message,true);}
  };
  $('deleteSaved').onclick=async()=>{
    const id=$('savedOrders').value;if(!id||!confirm('Delete selected local copy? Download a backup first if needed.'))return;
    try{await removeLocal(id);populateSaved();toast('Local saved order deleted.');}
    catch(e){toast('Could not delete this local order.',true);}
  };
  $('newOrder').onclick=()=>{if(state.project.bundles.length&&!confirm('Start a new order? Current order is locally saved (download a backup for safety).'))return;assignProject(newProject());toast('New order ready.');};
  $('loadDemo').onclick=loadDemo;
  window.addEventListener('resize',()=>requestAnimationFrame(drawCanvas));
}
async function init() {
  state.isInitializing=true; bind();
  try {
    const last=localStorage.getItem('dtf-last-order'), saved=last&&await openLocal(last);
    if(saved)state.project=saved;
    else {const list=await listLocal();if(list.length)state.project=await openLocal(list[0].id) || state.project;}
  } catch (_) { /* private mode still works with downloadable backups */ }
  fillSettings();clearForm();state.isInitializing=false;recompute(true);
  await populateSaved();
  if('serviceWorker' in navigator&&location.protocol.startsWith('http'))
    navigator.serviceWorker.register('./sw.js').catch(()=>{});
}
init().catch(error=>toast('App initialization failed: '+error.message,true));
