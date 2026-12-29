// Streaming PNG export: horizontal stripes keep full 300 PPI jobs off giant canvases.
// PNG contains pHYs (pixels-per-meter) metadata to indicate physical print density.
import { cropFor } from './engine.js';
const enc = new TextEncoder();
const typeBytes = type => enc.encode(type);
const table = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let i = 0; i < 8; i++) c = c & 1 ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  table[n] = c >>> 0;
}
export function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = table[(c ^ bytes[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function u32(n) {
  const bytes = new Uint8Array(4);
  new DataView(bytes.buffer).setUint32(0, n >>> 0, false);
  return bytes;
}
function concat(a, b) {
  const v = new Uint8Array(a.length + b.length);
  v.set(a); v.set(b, a.length);
  return v;
}
export function pngChunk(type, data) {
  const name = typeBytes(type);
  const content = concat(name, data);
  return new Blob([u32(data.length), content, u32(crc32(content))]);
}
export function pngHeader(width, height, ppi) {
  const ihdr = new Uint8Array(13);
  const v = new DataView(ihdr.buffer);
  v.setUint32(0, width); v.setUint32(4, height);
  ihdr[8] = 8; ihdr[9] = 6; // 8-bit RGBA
  const phys = new Uint8Array(9), dv = new DataView(phys.buffer);
  const ppm = Math.round(ppi / 0.0254);
  dv.setUint32(0, ppm); dv.setUint32(4, ppm); phys[8] = 1;
  return [
    new Uint8Array([137,80,78,71,13,10,26,10]),
    pngChunk('IHDR', ihdr),
    pngChunk('pHYs', phys),
    pngChunk('tEXt', enc.encode('Software\0DTF Sheet Studio'))
  ];
}
export async function loadImages(project, placements) {
  const images = {};
  for (const id of new Set(placements.map(p => p.assetId))) {
    const asset = project.assets[id];
    if (!asset?.src) throw Error('Missing image file for ' + id);
    const img = new Image();
    img.src = asset.src;
    if (img.decode) await img.decode();
    else await new Promise((resolve, reject) => { img.onload = resolve; img.onerror = reject; });
    images[id] = img;
  }
  return images;
}
export function drawPlacement(ctx, p, img, pixelsPerInch, offsetY = 0) {
  const c = p.crop || cropFor({ pixelW: img.naturalWidth, pixelH: img.naturalHeight }, false);
  const dpi = pixelsPerInch;
  ctx.save();
  if (p.rotated) {
    ctx.translate((p.x + p.w / 2) * dpi, (p.y + p.h / 2) * dpi - offsetY);
    ctx.rotate(Math.PI / 2);
    ctx.drawImage(img, c.x, c.y, c.w, c.h,
      -p.originalW * dpi / 2, -p.originalH * dpi / 2,
      p.originalW * dpi, p.originalH * dpi);
  } else {
    ctx.drawImage(img, c.x, c.y, c.w, c.h,
      p.x * dpi, p.y * dpi - offsetY, p.w * dpi, p.h * dpi);
  }
  ctx.restore();
}
// PNG row filters are reversible: only the compressed bytes change.
function paeth(a,b,c){
  const p=a+b-c,pa=Math.abs(p-a),pb=Math.abs(p-b),pc=Math.abs(p-c);
  return pa<=pb&&pa<=pc?a:pb<=pc?b:c;
}
const residualCost=n=>{n&=255;return Math.min(n,256-n);};
export function filterPngStripe(raw,width,previous,scratch=new Uint8Array(width*4)){
  const bytes=width*4,stride=bytes+1;
  if(previous.length!==bytes||scratch.length!==bytes||raw.length%stride)
    throw new RangeError('Invalid PNG row buffer.');
  // Sample pixels to select a predictor, then encode only that predictor.
  const step=Math.max(1,Math.floor(width/160))*4;
  for(let offset=0;offset<raw.length;offset+=stride){
    scratch.set(raw.subarray(offset+1,offset+stride));
    let none=0,sub=0,up=0,pa=0;
    for(let x=0;x<bytes;x+=step)for(let j=0;j<4;j++){
      const i=x+j,v=scratch[i],a=i>=4?scratch[i-4]:0,b=previous[i],c=i>=4?previous[i-4]:0;
      none+=residualCost(v);sub+=residualCost(v-a);up+=residualCost(v-b);pa+=residualCost(v-paeth(a,b,c));
    }
    let type=0,best=none;
    if(sub<best){type=1;best=sub;}
    if(up<best){type=2;best=up;}
    if(pa<best)type=4;
    raw[offset]=type;
    if(type===1){
      for(let i=4;i<bytes;i++)raw[offset+1+i]=scratch[i]-scratch[i-4];
    }else if(type===2){
      for(let i=0;i<bytes;i++)raw[offset+1+i]=scratch[i]-previous[i];
    }else if(type===4){
      for(let i=0;i<bytes;i++)raw[offset+1+i]=scratch[i]-paeth(i>=4?scratch[i-4]:0,previous[i],i>=4?previous[i-4]:0);
    }
    previous.set(scratch);
  }
  return raw;
}
export async function exportPng(project, page, onProgress = () => {}) {
  const settings = project.settings;
  const ppi = Number(settings.ppi);
  const width = Math.round(settings.sheetW * ppi);
  const height = Math.round(settings.sheetH * ppi);
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0 || width > 30000 || height > 48000) throw Error('Export size is invalid.');
  if (!('CompressionStream' in window)) throw Error('This browser lacks streaming PNG support. Update Chrome, Safari or Firefox.');
  const images = await loadImages(project, page.placements);
  const cs = new CompressionStream('deflate');
  const writer = cs.writable.getWriter(), reader = cs.readable.getReader();
  const parts = pngHeader(width, height, ppi);
  const readTask = (async () => {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value?.length) parts.push(pngChunk('IDAT', value));
    }
  })();
  // Observe failures immediately, then propagate them when the writer finishes.
  readTask.catch(() => {});
  const stripe = Math.max(8, Math.min(64, Math.floor(2500000 / (width * 4))));
  // Limit both canvas dimensions for mobile WebKit; tiles are stitched into the
  // original full-width PNG scanlines with no change to dimensions or PPI.
  const tileWidth = Math.min(width, 4096);
  const canvas = document.createElement('canvas');
  const scanline = width * 4;
  const previousRow=new Uint8Array(scanline),scratchRow=new Uint8Array(scanline);
  try {
    canvas.width = tileWidth; canvas.height = stripe;
    const ctx = canvas.getContext('2d', { willReadFrequently: true, alpha: true });
    if (!ctx) throw Error('Canvas not available at this resolution.');
    for (let y = 0; y < height; y += stripe) {
      const rows = Math.min(stripe, height - y);
      const raw = new Uint8Array((scanline + 1) * rows);
      const active = page.placements.filter(p => (p.y + p.h) * ppi >= y && p.y * ppi <= y + rows);
      for (let x = 0; active.length && x < width; x += tileWidth) {
        const cols = Math.min(tileWidth, width - x);
        const visible = active.filter(p => (p.x + p.w) * ppi >= x && p.x * ppi <= x + cols);
        if (!visible.length) continue; // empty film is already transparent in raw
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, tileWidth, stripe);
        ctx.setTransform(1, 0, 0, 1, -x, 0);
        for (const p of visible) drawPlacement(ctx, p, images[p.assetId], ppi, y);
        const image = ctx.getImageData(0, 0, cols, rows);
        const tileScan = cols * 4;
        for (let row = 0; row < rows; row++)
          raw.set(image.data.subarray(row * tileScan, (row + 1) * tileScan), row * (scanline + 1) + 1 + x * 4);
      }
      filterPngStripe(raw,width,previousRow,scratchRow);
      await writer.write(raw);
      onProgress(Math.round((y + rows) / height * 100));
      if ((y / stripe) % 4 === 0) await new Promise(resolve => setTimeout(resolve, 0));
    }
    await writer.close();
    await readTask;
    parts.push(pngChunk('IEND', new Uint8Array()));
    return new Blob(parts, { type: 'image/png' });
  } catch (error) {
    try { await writer.abort(error); } catch (_) {}
    try { await reader.cancel(error); } catch (_) {}
    try { await readTask; } catch (_) {}
    throw error;
  } finally {
    canvas.width = canvas.height = 0;
  }
}
export async function exportProof(project, page) {
  const settings = project.settings;
  const dpi = Math.min(72, 1400 / settings.sheetW);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(settings.sheetW * dpi); canvas.height = Math.round(settings.sheetH * dpi);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw Error('Preview canvas unsupported');
  ctx.fillStyle = '#f3f5f9'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  const imgs = await loadImages(project, page.placements);
  for (const p of page.placements) drawPlacement(ctx, p, imgs[p.assetId], dpi);
  ctx.save(); ctx.translate(canvas.width / 2, canvas.height / 2);ctx.rotate(-Math.PI / 5);
  ctx.font = 'bold ' + Math.max(44, canvas.width / 10) + 'px system-ui';
  ctx.textAlign = 'center'; ctx.fillStyle = 'rgba(176,20,20,.28)';
  ctx.fillText('PROOF ONLY — NOT FOR PRINT', 0, 0);ctx.restore();
  const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
  canvas.width = canvas.height = 0;
  if (!blob) throw Error('Could not create proof image');
  return blob;
}
export function download(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 45000);
}


// Multi-sheet download: ZIP "store" format (PNG is already compressed).
// Uses Blob references instead of loading all print files into RAM.
export async function zipPngFiles(files) {
  if (!Array.isArray(files) || !files.length || files.length > 50) throw Error('ZIP must contain 1 to 50 sheets.');
  const localParts = [], directory = [];
  let position = 0, count = 0, dirSize = 0;
  const le16 = (v, p, value) => v.setUint16(p, value, true);
  const le32 = (v, p, value) => v.setUint32(p, value >>> 0, true);
  for (const file of files) {
    if (!(file.blob instanceof Blob) || file.blob.size > 0xffffffff) throw Error('ZIP entry exceeds 4GB.');
    const filename = enc.encode(String(file.name).replace(/[\/\\]/g, '-'));
    if (!filename.length || filename.length > 65535) throw Error('Invalid ZIP filename.');
    const crc = await crc32Blob(file.blob), size = file.blob.size;
    const local = new Uint8Array(30 + filename.length), lh = new DataView(local.buffer);
    le32(lh, 0, 0x04034b50); le16(lh, 4, 20); le16(lh, 6, 0x0800);
    le16(lh, 8, 0); le32(lh, 14, crc);
    le32(lh, 18, size); le32(lh, 22, size);
    le16(lh, 26, filename.length);
    local.set(filename, 30);
    localParts.push(local, file.blob);
    const cd = new Uint8Array(46 + filename.length), cv = new DataView(cd.buffer);
    le32(cv, 0, 0x02014b50); le16(cv, 4, 20); le16(cv, 6, 20);
    le16(cv, 8, 0x0800); le16(cv, 10, 0);
    le32(cv, 16, crc); le32(cv, 20, size); le32(cv, 24, size);
    le16(cv, 28, filename.length); le32(cv, 42, position);
    cd.set(filename, 46);
    directory.push(cd);
    position += local.length + size;
    dirSize += cd.length; count++;
    if (position > 0xffffffff) throw Error('Total ZIP size exceeds 4GB; download one sheet at a time.');
  }
  const end = new Uint8Array(22), e = new DataView(end.buffer);
  le32(e, 0, 0x06054b50); le16(e, 8, count);le16(e, 10, count);
  le32(e, 12, dirSize); le32(e, 16, position);
  return new Blob([...localParts, ...directory, end], { type:'application/zip' });
}
async function crc32Blob(blob) {
  const reader = blob.stream().getReader();
  let crc = 0xffffffff;
  for (;;) {
    const {done, value} = await reader.read();
    if (done) break;
    for (let i = 0; i < value.length; i++) crc = table[(crc ^ value[i]) & 255] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}
