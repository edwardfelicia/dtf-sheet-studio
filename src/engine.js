// DTF Sheet Studio - deterministic, dependency-free layout engine (MIT).
// All sizes are physical inches. Packing uses visible-image bounding rectangles,
// not actual colored pixels. Each garment kit is kept complete on one sheet.
export const VERSION = 2;
export const ROLES = ['front', 'back', 'sleeve', 'label'];
export const DEFAULTS = {
  sheetW: 22, sheetH: 39, margin: .25, gap: .18, ppi: 300,
  rotate: true, sheetCost: 180, sellingPrice: 350,
  shirtCost: 100, pressCost: 15, extrasCost: 5, previousLayoutFee: 100
};
const EPS = 1e-7;
const num = (value, fallback = 0) => Number.isFinite(Number(value)) ? Number(value) : fallback;
const round = (value, digits = 3) => Number(value.toFixed(digits));
export const safeNumber = num;

export function sheetValid(settings) {
  const s = settings || {};
  const w = num(s.sheetW), h = num(s.sheetH), m = num(s.margin), g = num(s.gap);
  return w > 0 && h > 0 && w <= 100 && h <= 160 && m >= 0 && g >= 0 &&
    w > 2 * m && h > 2 * m && [150, 300].includes(num(s.ppi));
}
export function cropFor(asset, trim = true) {
  const W = Math.max(1, num(asset?.pixelW, 1)), H = Math.max(1, num(asset?.pixelH, 1));
  const crop = asset?.crop;
  if (!trim || !crop || !num(crop.w) || !num(crop.h)) return { x: 0, y: 0, w: W, h: H };
  let x = Math.max(0, Math.min(W - 1, num(crop.x)));
  let y = Math.max(0, Math.min(H - 1, num(crop.y)));
  return { x, y, w: Math.max(1, Math.min(W - x, num(crop.w))), h: Math.max(1, Math.min(H - y, num(crop.h))) };
}
export function physicalSize(part, assets) {
  const asset = assets?.[part?.assetId];
  if (!asset) return null;
  const crop = cropFor(asset, part.trim !== false);
  const w = num(part.widthIn);
  if (w <= 0 || w > 80) return null;
  const h = w * crop.h / crop.w;
  if (h <= 0 || h > 160) return null;
  return { w: round(w), h: round(h), crop, ppi: Math.min(crop.w / w, crop.h / h) };
}
export function buildKits(project) {
  const errors = [], kits = [];
  const bundles = project?.bundles || [], assets = project?.assets || {};
  for (const b of bundles) {
    if (!b || !b.id) continue;
    const qty = Math.floor(num(b.qty));
    if (qty < 1 || qty > 200) { errors.push(b.name + ': quantity must be between 1 and 200.'); continue; }
    const pieces = [];
    for (const role of ROLES) {
      const part = b.parts?.[role];
      if (!part?.assetId) continue;
      const size = physicalSize(part, assets);
      if (!size) { errors.push(b.name + ': invalid ' + role + ' artwork or size.'); continue; }
      pieces.push({ key: b.id + ':' + role, bundleId: b.id, role, assetId: part.assetId,
        w: size.w, h: size.h, crop: size.crop, ppi: size.ppi });
    }
    if (!pieces.length) { errors.push(b.name + ': no artwork.'); continue; }
    for (let i = 0; i < qty; i++) {
      kits.push({ id: b.id + '#' + (i + 1), bundleId: b.id, name: b.name,
        index: i + 1, pieces: pieces.map(p => ({ ...p, key: b.id + '#' + (i + 1) + ':' + p.role })) });
    }
  }
  if (kits.length > 400) errors.push('Too many garments (maximum 400 per project). Reduce quantities.');
  return { kits: kits.slice(0, 400), errors };
}
const area = kit => kit.pieces.reduce((sum, p) => sum + p.w * p.h, 0);
function reorder(kits, order) {
  const sorted = [...kits];
  if (order === 'large') sorted.sort((a, b) => area(b) - area(a) || a.id.localeCompare(b.id));
  if (order === 'small') sorted.sort((a, b) => area(a) - area(b) || a.id.localeCompare(b.id));
  if (order === 'tall') sorted.sort((a, b) =>
    Math.max(...b.pieces.map(p => Math.max(p.w, p.h))) -
    Math.max(...a.pieces.map(p => Math.max(p.w, p.h))) || area(b) - area(a));
  if (order === 'mixed') {
    sorted.sort((a, b) => area(b) - area(a) || a.id.localeCompare(b.id));
    const mixed = [];
    while (sorted.length) {
      mixed.push(sorted.shift());
      if (sorted.length) mixed.push(sorted.pop());
    }
    return mixed;
  }
  return sorted;
}
function inside(r, f) {
  return r.x >= f.x - EPS && r.y >= f.y - EPS &&
    r.x + r.w <= f.x + f.w + EPS && r.y + r.h <= f.y + f.h + EPS;
}
function splitFree(free, rect) {
  const next = [];
  for (const f of free) {
    if (rect.x >= f.x + f.w - EPS || rect.x + rect.w <= f.x + EPS ||
        rect.y >= f.y + f.h - EPS || rect.y + rect.h <= f.y + EPS) {
      next.push(f); continue;
    }
    if (rect.x > f.x + EPS) next.push({ x: f.x, y: f.y, w: rect.x - f.x, h: f.h });
    if (rect.x + rect.w < f.x + f.w - EPS) next.push({ x: rect.x + rect.w, y: f.y, w: f.x + f.w - rect.x - rect.w, h: f.h });
    if (rect.y > f.y + EPS) next.push({ x: f.x, y: f.y, w: f.w, h: rect.y - f.y });
    if (rect.y + rect.h < f.y + f.h - EPS) next.push({ x: f.x, y: rect.y + rect.h, w: f.w, h: f.y + f.h - rect.y - rect.h });
  }
  return next.filter((f, i) => f.w > EPS && f.h > EPS &&
    !next.some((other, j) => i !== j && inside(f, other) &&
      (j < i || !inside(other, f))));
}
function choosePosition(free, piece, settings, metric) {
  const gap = num(settings.gap), canRotate = settings.rotate !== false;
  let best = null;
  for (const f of free) for (const rotated of (canRotate ? [false, true] : [false])) {
    if (rotated && Math.abs(piece.w - piece.h) < EPS) continue;
    const w = (rotated ? piece.h : piece.w) + gap;
    const h = (rotated ? piece.w : piece.h) + gap;
    if (w > f.w + EPS || h > f.h + EPS) continue;
    const dw = f.w - w, dh = f.h - h;
    const scores = metric === 'area' ? [f.w * f.h - w * h, Math.min(dw, dh), f.y, f.x] :
      metric === 'top' ? [f.y, f.x, Math.min(dw, dh), Math.max(dw, dh)] :
      metric === 'long' ? [Math.max(dw, dh), Math.min(dw, dh), f.y, f.x] :
      [Math.min(dw, dh), Math.max(dw, dh), f.y, f.x];
    if (!best || scores.some((score, j) => score !== best.scores[j] &&
      scores.slice(0, j).every((value, k) => value === best.scores[k]) && score < best.scores[j])) {
      best = { x: f.x, y: f.y, w: w - gap, h: h - gap, paddedW: w, paddedH: h, rotated, scores };
    }
  }
  return best;
}
function emptySheet(settings) {
  return { free: [{ x: 0, y: 0, w: settings.sheetW - 2 * settings.margin + settings.gap,
    h: settings.sheetH - 2 * settings.margin + settings.gap }], placements: [], kitIds: [] };
}
function tryKit(sheet, kit, settings, metric, pieceOrder) {
  const working = { free: sheet.free.map(f => ({ ...f })), placements: [...sheet.placements],
    kitIds: [...sheet.kitIds] };
  let pieces = [...kit.pieces];
  if (pieceOrder === 'largest') pieces.sort((a, b) => b.w * b.h - a.w * a.h || a.key.localeCompare(b.key));
  if (pieceOrder === 'tall') pieces.sort((a, b) => Math.max(b.w, b.h) - Math.max(a.w, a.h));
  if (pieceOrder === 'smallest') pieces.sort((a, b) => a.w * a.h - b.w * b.h);
  for (const piece of pieces) {
    const location = choosePosition(working.free, piece, settings, metric);
    if (!location) return null;
    const rect = { x: location.x, y: location.y, w: location.paddedW, h: location.paddedH };
    working.free = splitFree(working.free, rect);
    working.placements.push({
      key: piece.key, kitId: kit.id, bundleId: kit.bundleId, garmentIndex: kit.index,
      role: piece.role, assetId: piece.assetId, crop: piece.crop, ppi: piece.ppi,
      originalW: piece.w, originalH: piece.h,
      w: location.w, h: location.h,
      x: round(settings.margin + location.x), y: round(settings.margin + location.y),
      rotated: location.rotated
    });
  }
  working.kitIds.push(kit.id);
  return working;
}
function buildAttempt(kits, settings, spec) {
  const pages = [], errors = [];
  for (const kit of reorder(kits, spec.order)) {
    let placed = false;
    for (let j = 0; j < pages.length; j++) {
      const attempt = tryKit(pages[j], kit, settings, spec.metric, spec.pieceOrder);
      if (attempt) { pages[j] = attempt; placed = true; break; }
    }
    if (!placed) {
      const next = tryKit(emptySheet(settings), kit, settings, spec.metric, spec.pieceOrder);
      if (next) pages.push(next);
      else errors.push(kit.name + ' #' + kit.index + ': front/back kit cannot fit on one sheet at requested sizes.');
    }
  }
  const usableArea = (settings.sheetW - 2 * settings.margin) * (settings.sheetH - 2 * settings.margin);
  const sheetArea = settings.sheetW * settings.sheetH;
  let totalLength = 0, totalCoverage = 0;
  const finalPages = pages.map((p, i) => {
    const occupied = p.placements.reduce((sum, r) => sum + r.w * r.h, 0);
    const usedLength = Math.max(0, ...p.placements.map(r => r.y + r.h)) + settings.margin;
    totalLength += usedLength;
    totalCoverage += occupied;
    return { index: i, placements: p.placements, kitIds: p.kitIds,
      occupiedIn2: round(occupied, 2), utilization: round(occupied / usableArea * 100, 1),
      usedLength: round(usedLength, 2), availableArea: round(usableArea, 2),
      sheetArea: round(sheetArea, 2) };
  });
  return { id: spec.id, label: spec.label, pages: finalPages, errors,
    completedSets: finalPages.reduce((n, p) => n + p.kitIds.length, 0),
    pageCount: finalPages.length, totalCoverage: round(totalCoverage, 2),
    meanUtilization: pages.length ? round(totalCoverage / (usableArea * pages.length) * 100, 1) : 0,
    totalUsedLength: round(totalLength, 2),
    rotations: finalPages.reduce((n, p) => n + p.placements.filter(r => r.rotated).length, 0) };
}
export function optimize(project) {
  const settings = { ...DEFAULTS, ...project.settings };
  if (!sheetValid(settings)) return { plans: [], errors: ['Invalid sheet dimensions, margins or PPI.'] };
  const { kits, errors } = buildKits(project);
  if (kits.length === 0) return { plans: [], errors: [...errors, 'Add a garment design to begin.'] };
  const specs = [
    { id: 'best', label: 'Best fit', metric: 'short', order: 'large', pieceOrder: 'largest' },
    { id: 'area', label: 'Space saver', metric: 'area', order: 'mixed', pieceOrder: 'tall' },
    { id: 'top', label: 'Top-first', metric: 'top', order: 'tall', pieceOrder: 'largest' },
    { id: 'long', label: 'Long-side', metric: 'long', order: 'small', pieceOrder: 'smallest' }
  ];
  const plans = specs.map(spec => buildAttempt(kits, settings, spec));
  plans.sort((a, b) => a.errors.length - b.errors.length ||
    a.pageCount - b.pageCount || a.totalUsedLength - b.totalUsedLength ||
    a.rotations - b.rotations);
  return { plans, errors, requestedSets: kits.length };
}

// Optional extra transfers: fit copies of uploaded artwork into the leftover
// rectangles of existing sheets. Never change requested quantities or add a sheet.
// This is opt-in and includes a hard cap so very small art cannot flood the file.
export function fillRemaining(project, originalPlan, maxPerSheet = 100) {
  if (!originalPlan?.pages?.length || originalPlan.errors?.length) return { plan: originalPlan, extraCounts: {}, added: 0 };
  const settings = { ...DEFAULTS, ...project.settings };
  const gap = settings.gap, margin = settings.margin;
  const candidates = [];
  for (const bundle of project.bundles || []) {
    for (const role of ROLES) {
      const part = bundle.parts?.[role];
      if (!part?.assetId) continue;
      const size = physicalSize(part, project.assets);
      if (!size) continue;
      candidates.push({ bundleId: bundle.id, assetId: part.assetId, role,
        w: size.w, h: size.h, crop: size.crop, ppi: size.ppi });
    }
  }
  const extraCounts = {};
  let added = 0;
  const pages = originalPlan.pages.map((page, pageIndex) => {
    let free = emptySheet(settings).free;
    for (const p of page.placements) {
      free = splitFree(free, { x: p.x - margin, y: p.y - margin,
        w: p.w + gap, h: p.h + gap });
    }
    const extras = [];
    const cap = Math.max(0, Math.min(200, Math.floor(num(maxPerSheet, 100))));
    for (let n = 0; n < cap; n++) {
      let best = null;
      for (const c of candidates) {
        const choice = choosePosition(free, c, settings, 'short');
        if (!choice) continue;
        const a = choice.w * choice.h;
        const score = [a, -(choice.scores?.[0] || 0), -(choice.scores?.[1] || 0)];
        if (!best || score[0] > best.score[0] + EPS ||
          (Math.abs(score[0] - best.score[0]) < EPS && score[1] > best.score[1])) {
          best = { piece: c, choice, score };
        }
      }
      if (!best) break;
      const { piece, choice } = best;
      free = splitFree(free, { x: choice.x, y: choice.y, w: choice.paddedW, h: choice.paddedH });
      const id = 'extra:' + pageIndex + ':' + (n + 1);
      extras.push({ key: id, kitId: id, bundleId: piece.bundleId, garmentIndex: null,
        role: piece.role, assetId: piece.assetId, crop: piece.crop, ppi: piece.ppi,
        originalW: piece.w, originalH: piece.h, w: choice.w, h: choice.h,
        x: round(margin + choice.x), y: round(margin + choice.y),
        rotated: choice.rotated, isExtra: true });
      extraCounts[piece.assetId] = (extraCounts[piece.assetId] || 0) + 1;
      added++;
    }
    const placements = [...page.placements, ...extras];
    const usable = (settings.sheetW - 2 * margin) * (settings.sheetH - 2 * margin);
    const occupied = placements.reduce((sum, p) => sum + p.w * p.h, 0);
    const usedLength = Math.max(0, ...placements.map(p => p.y + p.h)) + margin;
    return { ...page, placements, extras: extras.length,
      occupiedIn2: round(occupied, 2),
      utilization: round(occupied / usable * 100, 1),
      usedLength: round(usedLength, 2) };
  });
  const totalCoverage = pages.reduce((sum, page) => sum + page.occupiedIn2, 0);
  return {
    plan: { ...originalPlan, pages, extraCount: added,
      totalCoverage: round(totalCoverage, 2),
      meanUtilization: round(totalCoverage / ((settings.sheetW - 2 * margin) *
        (settings.sheetH - 2 * margin) * pages.length) * 100, 1),
      totalUsedLength: round(pages.reduce((sum, p) => sum + p.usedLength, 0), 2) },
    extraCounts, added
  };
}

export function preflight(project, plan, pageIndex = 0) {
  const settings = { ...DEFAULTS, ...project.settings };
  const page = plan?.pages?.[pageIndex];
  if (!page) return { blockers: ['No sheet available.'], warnings: [] };
  const blockers = [], warnings = [];
  const { margin: m, gap: g, sheetW: W, sheetH: H, ppi } = settings;
  const placements = page.placements;
  for (const p of placements) {
    if (p.x < m - .005 || p.y < m - .005 || p.x + p.w > W - m + .005 || p.y + p.h > H - m + .005) {
      blockers.push('Artwork outside safe margins: ' + p.role + ' (shirt ' + p.garmentIndex + ').');
    }
    const asset = project.assets[p.assetId];
    if (!asset) { blockers.push('Missing artwork: ' + p.assetId); continue; }
    const effectivePpi = Math.min(p.crop.w / p.originalW, p.crop.h / p.originalH);
    if (effectivePpi < 150) warnings.push('Low source resolution (' + Math.floor(effectivePpi) + ' PPI): ' + asset.name + '.');
    else if (effectivePpi < ppi - 1) warnings.push('Below selected output resolution (' + Math.floor(effectivePpi) + ' PPI): ' + asset.name + '.');
    if (!asset.hasTransparency) warnings.push('Opaque image/background will print: ' + asset.name + '.');
  }
  // Shape-aware pages have been checked against dilated opaque-image masks.
  // Their image rectangles can overlap safely where the artwork is transparent.
  // The browser editor rechecks the masks before accepting manual changes.
  if (!page.maskVerified) for (let i = 0; i < placements.length; i++) for (let j = i + 1; j < placements.length; j++) {
    const a = placements[i], b = placements[j];
    const intersect = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
    const vertical = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
    if (intersect > .005 && vertical > .005) blockers.push('Artwork overlaps: ' + a.key + ' and ' + b.key + '.');
    else {
      const horizontalGap = Math.max(b.x - (a.x + a.w), a.x - (b.x + b.w), 0);
      const verticalGap = Math.max(b.y - (a.y + a.h), a.y - (b.y + b.h), 0);
      if (horizontalGap < g - .005 && verticalGap < g - .005) blockers.push('Not enough cutting space: ' + a.key + ' and ' + b.key + '.');
    }
  }
  return { blockers: [...new Set(blockers)], warnings: [...new Set(warnings)] };
}
export function financials(project, plan) {
  const s = { ...DEFAULTS, ...project.settings };
  const completed = {};
  for (const page of plan?.pages || []) for (const key of page.kitIds) {
    const id = key.slice(0, key.lastIndexOf('#'));
    completed[id] = (completed[id] || 0) + 1;
  }
  let revenue = 0, garmentCosts = 0, garments = 0;
  const distinctPrintedArtwork = new Set();
  for (const b of project.bundles || []) {
    const qty = completed[b.id] || 0;
    garments += qty;
    revenue += qty * num(b.price, num(s.sellingPrice));
    garmentCosts += qty * (num(b.shirtCost, num(s.shirtCost)) + num(s.pressCost) + num(s.extrasCost));
    if (qty) for (const p of Object.values(b.parts || {})) {
      if (p?.assetId) distinctPrintedArtwork.add(p.assetId);
    }
  }
  const printCost = (plan?.pageCount || 0) * num(s.sheetCost);
  const totalCost = printCost + garmentCosts;
  const profit = revenue - totalCost;
  return { revenue: round(revenue, 2), printCost: round(printCost, 2),
    garmentCosts: round(garmentCosts, 2), totalCost: round(totalCost, 2),
    profit: round(profit, 2), garments, costPerGarment: garments ? round(totalCost / garments, 2) : 0,
    profitPerGarment: garments ? round(profit / garments, 2) : 0,
    margin: revenue ? round(profit / revenue * 100, 1) : 0,
    potentialFeesAvoided: round(distinctPrintedArtwork.size * num(s.previousLayoutFee), 2) };
}
