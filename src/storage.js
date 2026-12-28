import { DEFAULTS, VERSION, ROLES, sheetValid } from './engine.js';
const DB = 'dtf-sheet-studio-v2';
const STORE = 'projects';
const TEMPLATES = 'templates';
// Keep at most one earlier revision per small layout, without duplicating huge artwork.
export const CHECKPOINT_LIMIT = 8 * 1024 * 1024;
const safeKey = key => typeof key === 'string' && key.length > 0 && key.length <= 180 && !['__proto__','constructor','prototype'].includes(key);
export const makeId = () => 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 9);
export function newProject() {
  return { version: VERSION, id: makeId(), title: 'My DTF order', settings: { ...DEFAULTS },
    assets: {}, bundles: [], checks: {}, modifiedAt: Date.now() };
}
function openDb() {
  return new Promise((resolve, reject) => {
    if (!('indexedDB' in window)) { reject(Error('Local database unavailable')); return; }
    const req = indexedDB.open(DB, 2);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE, { keyPath: 'id' });
      if (!req.result.objectStoreNames.contains(TEMPLATES)) req.result.createObjectStore(TEMPLATES, { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || Error('IndexedDB unavailable'));
  });
}
async function transaction(mode, task, target = STORE) {
  const db = await openDb();
  return await new Promise((resolve, reject) => {
    const tx = db.transaction(target, mode);
    const store = tx.objectStore(target);
    const req = task(store);
    let result;
    req.onsuccess = () => { result = req.result; };
    req.onerror = () => reject(req.error || Error('Database request failed'));
    tx.onerror = () => reject(tx.error || Error('Database transaction failed'));
    tx.oncomplete = () => { db.close(); resolve(result); };
    tx.onabort = () => { db.close(); reject(tx.error || Error('Transaction aborted')); };
  });
}
// Stable serialized layout: timestamps belong to the database record. A no-op
// autosave must not overwrite the previous genuinely different checkpoint.
export function snapshotLocal(project) {
  return {id:project.id,title:String(project.title || 'DTF order').slice(0,140),
    modifiedAt:Date.now(),project:JSON.stringify({...project,modifiedAt:0})};
}
export function checkpointRecord(entry, previous, keepCheckpoint = true) {
  if (previous?.project === entry.project && keepCheckpoint) return previous;
  const candidate = previous?.project === entry.project ? previous?.previousProject : previous?.project;
  const eligible = keepCheckpoint && typeof candidate === 'string' &&
    candidate.length <= CHECKPOINT_LIMIT && entry.project.length <= CHECKPOINT_LIMIT;
  return {...entry,...(eligible ? {previousProject:candidate,
    previousModifiedAt:previous.project === entry.project ? previous.previousModifiedAt : previous.modifiedAt} : {})};
}
async function writeSnapshot(entry, keepCheckpoint) {
  const db = await openDb();
  return new Promise((resolve,reject) => {
    const tx = db.transaction(STORE,'readwrite'), store = tx.objectStore(STORE);
    let failure, record;
    const read = store.get(entry.id);
    read.onsuccess = () => {
      try {
        record = checkpointRecord(entry,read.result,keepCheckpoint);
        if (record !== read.result) {
          const write = store.put(record);
          write.onerror = () => {failure = write.error;};
        }
      } catch (error) {failure=error;tx.abort();}
    };
    read.onerror = () => {failure=read.error;};
    tx.oncomplete = () => {db.close();resolve({modifiedAt:record.modifiedAt,hasPrevious:!!record.previousProject});};
    tx.onabort = () => {db.close();reject(failure || tx.error || Error('Database transaction aborted'));};
  });
}
export async function saveSnapshot(entry) {
  try {return await writeSnapshot(entry,true);}
  catch (error) {
    // A checkpoint is optional; never sacrifice saving the current layout for it.
    if (error?.name !== 'QuotaExceededError') throw error;
    return writeSnapshot(entry,false);
  }
}
export async function saveLocal(project) {
  const entry = snapshotLocal(project);
  project.modifiedAt = entry.modifiedAt;
  return saveSnapshot(entry);
}
export async function openLocal(id, previous = false) {
  const entry = await transaction('readonly', store => store.get(id));
  const data = previous ? entry?.previousProject : entry?.project;
  return typeof data === 'string' ? parseProject(data) : null;
}
export async function removeLocal(id) {
  await transaction('readwrite', store => store.delete(id));
}
export async function listLocal() {
  const db=await openDb();
  return new Promise((resolve,reject)=>{
    const tx=db.transaction(STORE,'readonly'), req=tx.objectStore(STORE).openCursor(), entries=[];
    req.onsuccess=()=>{
      const cursor=req.result;
      if (!cursor) return;
      const p=cursor.value;
      entries.push({id:p.id,title:p.title,modifiedAt:p.modifiedAt,
        hasPrevious:typeof p.previousProject==='string',previousModifiedAt:p.previousModifiedAt});
      cursor.continue();
    };
    tx.oncomplete=()=>{db.close();resolve(entries.sort((a,b)=>b.modifiedAt-a.modifiedAt));};
    tx.onabort=()=>{db.close();reject(tx.error || Error('Cannot list saved layouts'));};
  });
}
export function parseProject(text) {
  const obj = JSON.parse(text);
  if (!obj || obj.version !== VERSION || !obj.settings || !obj.assets || !Array.isArray(obj.bundles) ||
    obj.bundles.length > 60 || !sheetValid(obj.settings)) throw Error('Unsupported or invalid project file.');
  if (Object.keys(obj.assets).length > 120) throw Error('Project contains too many image assets.');
  const assets = {};
  for (const [key, a] of Object.entries(obj.assets)) {
    if (!safeKey(key) || !a || typeof a.src !== 'string' || !/^data:image\/(png|jpeg|webp);base64,/.test(a.src) ||
      a.src.length > 80000000 || !Number.isFinite(a.pixelW) || !Number.isFinite(a.pixelH) ||
      a.pixelW < 1 || a.pixelH < 1 || a.pixelW > 40000 || a.pixelH > 40000) throw Error('Invalid image asset.');
    if (a.crop != null) {
      const {x,y,w,h}=a.crop;
      if (![x,y,w,h].every(Number.isFinite) || x<0 || y<0 || w<=0 || h<=0 ||
          x+w>a.pixelW+1e-6 || y+h>a.pixelH+1e-6) throw Error('Invalid artwork crop.');
    }
    assets[key] = a;
  }
  const bundleIds=new Set();
  for (const b of obj.bundles) {
    if (!b || !safeKey(b.id) || bundleIds.has(b.id) || typeof b.name !== 'string' || b.name.length > 180 ||
      !Number.isInteger(b.qty) || b.qty < 1 || b.qty > 200 ||
      !b.parts || typeof b.parts !== 'object') throw Error('Invalid garment bundle.');
    bundleIds.add(b.id);
    for (const role of ROLES) {
      const p = b.parts[role];
      if (p?.assetId && (!safeKey(p.assetId) || !Object.hasOwn(assets,p.assetId) || !Number.isFinite(p.widthIn) || p.widthIn <= 0 || p.widthIn > 80))
        throw Error('Invalid '+role+' artwork.');
    }
  }
  return { version: VERSION, id: safeKey(obj.id) ? obj.id : makeId(),
    title: String(obj.title || 'Imported order').slice(0, 140),
    settings: { ...DEFAULTS, ...obj.settings }, assets, bundles: obj.bundles,
    checks: obj.checks && typeof obj.checks === 'object' ? obj.checks : {},
    checksSignature: typeof obj.checksSignature === 'string' ? obj.checksSignature : '',
    manuals: obj.manuals && typeof obj.manuals === 'object' ? obj.manuals : {},
    modifiedAt: Date.now() };
}
async function toDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(Error('Cannot read ' + file.name));
    reader.readAsDataURL(file);
  });
}
async function decode(src) {
  const img = new Image(); img.src = src;
  if (img.decode) await img.decode();
  else await new Promise((resolve, reject) => { img.onload = resolve; img.onerror = reject; });
  return img;
}
export async function importArtwork(file) {
  if (!file || !['image/png','image/jpeg','image/webp'].includes(file.type)) throw Error('Upload PNG, JPG or WebP artwork.');
  if (file.size > 35 * 1024 * 1024) throw Error('Image is larger than 35 MB. Compress it before uploading.');
  const src = await toDataUrl(file);
  const img = await decode(src), W = img.naturalWidth, H = img.naturalHeight;
  if (!W || !H || W > 40000 || H > 40000) throw Error('Artwork dimensions are unsupported.');
  const factor = Math.min(1, 900 / Math.max(W, H));
  const cw = Math.max(1, Math.round(W * factor)), ch = Math.max(1, Math.round(H * factor));
  const canvas = document.createElement('canvas'); canvas.width = cw; canvas.height = ch;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw Error('Image inspection is unsupported in this browser.');
  ctx.clearRect(0, 0, cw, ch); ctx.drawImage(img, 0, 0, cw, ch);
  const data = ctx.getImageData(0, 0, cw, ch).data;
  let minX = cw, minY = ch, maxX = -1, maxY = -1, hasTransparency = false;
  for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
    const alpha = data[(y * cw + x) * 4 + 3];
    if (alpha < 250) hasTransparency = true;
    if (alpha <= 8) continue;
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  canvas.width = canvas.height = 0;
  if (maxX < minX) throw Error('Artwork is completely transparent.');
  const pad = 2;
  minX = Math.max(0, minX - pad); minY = Math.max(0, minY - pad);
  maxX = Math.min(cw - 1, maxX + pad); maxY = Math.min(ch - 1, maxY + pad);
  const crop = {
    x: Math.floor(minX * W / cw), y: Math.floor(minY * H / ch),
    w: Math.min(W, Math.ceil((maxX + 1) * W / cw)) - Math.floor(minX * W / cw),
    h: Math.min(H, Math.ceil((maxY + 1) * H / ch)) - Math.floor(minY * H / ch)
  };
  return { id: makeId(), name: file.name, src, pixelW: W, pixelH: H,
    hasTransparency, crop: hasTransparency ? crop : { x: 0, y: 0, w: W, h: H } };
}


// Reusable shirt design sets stay local as separate templates, not cloud uploads.
export async function saveTemplate(bundle, allAssets) {
  if (!bundle || !bundle.parts) throw Error('No design set to save.');
  const assets = {};
  for (const part of Object.values(bundle.parts)) {
    if (!part?.assetId || !allAssets[part.assetId]) continue;
    assets[part.assetId] = allAssets[part.assetId];
  }
  const template = { id: makeId(), name: bundle.name, createdAt: Date.now(),
    bundle: structuredClone(bundle), assets };
  await transaction('readwrite', store => store.put(template), TEMPLATES);
  return template.id;
}
export async function listTemplates() {
  const data = await transaction('readonly', store => store.getAll(), TEMPLATES);
  return data.map(t => ({ id:t.id, name:t.name, createdAt:t.createdAt }))
    .sort((a,b)=>b.createdAt-a.createdAt);
}
export async function openTemplate(id) {
  return await transaction('readonly', store => store.get(id), TEMPLATES);
}
export async function removeTemplate(id) {
  await transaction('readwrite', store => store.delete(id), TEMPLATES);
}
