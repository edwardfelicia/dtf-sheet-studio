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
export async function exportPng(project, page, onProgress = () => {}) {
  const settings = project.settings;
  const ppi = Number(settings.ppi);
  const width = Math.round(settings.sheetW * ppi);
  const height = Math.round(settings.sheetH * ppi);
  if (!width || !height || width > 30000 || height > 48000) throw Error('Export size is invalid.');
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
  const stripe = Math.max(8, Math.min(64, Math.floor(2500000 / (width * 4))));
  const canvas = document.createElement('canvas');
  canvas.width = width; canvas.height = stripe;
  const ctx = canvas.getContext('2d', { willReadFrequently: true, alpha: true });
  if (!ctx) throw Error('Canvas not available at this resolution.');
  try {
    for (let y = 0; y < height; y += stripe) {
      const rows = Math.min(stripe, height - y);
      if (canvas.height !== rows) canvas.height = rows;
      ctx.clearRect(0, 0, width, rows);
      for (const p of page.placements) {
        const top = p.y * ppi, bottom = (p.y + p.h) * ppi;
        if (bottom < y || top > y + rows) continue;
        drawPlacement(ctx, p, images[p.assetId], ppi, y);
      }
      const image = ctx.getImageData(0, 0, width, rows);
      const scanline = width * 4;
      const raw = new Uint8Array((scanline + 1) * rows);
      for (let row = 0; row < rows; row++)
        raw.set(image.data.subarray(row * scanline, (row + 1) * scanline), row * (scanline + 1) + 1);
      await writer.write(raw);
      onProgress(Math.round((y + rows) / height * 100));
      if ((y / stripe) % 4 === 0) await new Promise(resolve => requestAnimationFrame(resolve));
    }
    await writer.close();
    await readTask;
    parts.push(pngChunk('IEND', new Uint8Array()));
    return new Blob(parts, { type: 'image/png' });
  } catch (error) {
    try { await writer.abort(error); } catch (_) {}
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
