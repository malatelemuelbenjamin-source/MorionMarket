// MorionMarket — Phase 2 Smart QR Code & NFC.
// Builds on the Phase 1 storefront (one store = one storefront). QR metadata
// lives inside stores.storefront.qr (jsonb). Scans go to storefront_qr_scans.
// QR encoding uses the vendored MIT library qrcode-generator (vendor/qrcode.js).

const QR_LAYOUTS = [
  { key: 'counter', label: 'Counter stand' },
  { key: 'poster', label: 'Poster' },
  { key: 'flyer', label: 'Flyer' },
  { key: 'card', label: 'Business card' },
  { key: 'plain', label: 'Plain QR (sticker / packaging)' }
];

const QR_DEFAULT_DESIGN = {
  fg: '#1a0d0d',
  bg: '#ffffff',
  layout: 'counter',
  instruction: 'Scan to view our storefront',
  showLogo: true,
  showName: true,
  showBrand: true
};

const QR_BRAND = 'MorionMarket';

/* ---------- small helpers ---------- */

function qrRandom(n) {
  const chars = 'abcdefghijkmnpqrstuvwxyz23456789';
  let out = '';
  try {
    const buf = new Uint8Array(n);
    crypto.getRandomValues(buf);
    for (let i = 0; i < n; i++) out += chars[buf[i] % chars.length];
  } catch (e) {
    for (let i = 0; i < n; i++) out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

function qrBaseUrl() {
  return location.origin + location.pathname.replace(/[^/]*$/, '');
}

// Permanent storefront URL (used by NFC tags). Never contains internal ids.
function qrPermanentUrl(store) {
  return store ? sfUrl(store) : '';
}

// QR destination: the permanent storefront URL plus a short public token.
function qrUrl(store) {
  if (!store) return '';
  const qr = qrEnsure(store);
  return sfUrl(store) + '?src=qr&k=' + encodeURIComponent(qr.token || '');
}

function qrValidStorefrontUrl(u) {
  const s = String(u || '');
  return s.startsWith(qrBaseUrl() + '#/storefront/') && !/\s/.test(s);
}

function qrDesign(store) {
  const qr = store && store.storefront && store.storefront.qr;
  const d = Object.assign({}, QR_DEFAULT_DESIGN, (qr && qr.design) || {});
  if (!QR_LAYOUTS.some(l => l.key === d.layout)) d.layout = 'counter';
  if (!/^#[0-9a-f]{6}$/i.test(d.fg)) d.fg = QR_DEFAULT_DESIGN.fg;
  if (!/^#[0-9a-f]{6}$/i.test(d.bg)) d.bg = QR_DEFAULT_DESIGN.bg;
  d.instruction = String(d.instruction || '').slice(0, 80);
  d.showLogo = d.showLogo !== false;
  d.showName = d.showName !== false;
  d.showBrand = d.showBrand !== false;
  return d;
}

/* ---------- QR record lifecycle (auto activation, no admin approval) ---------- */

function qrEligible(store) {
  return !!store && sfStatus(store) === 'published' && !store.hidden && sfRawStatus(store) !== 'suspended';
}

function qrEnsure(store) {
  if (!store) return null;
  if (typeof initStorefrontForStore === 'function') initStorefrontForStore(store);
  const sf = store.storefront;
  if (!sf.qr || typeof sf.qr !== 'object') sf.qr = {};
  const qr = sf.qr;
  if (!qr.id) qr.id = 'qr_' + qrRandom(10);
  if (!qr.token) qr.token = qrRandom(8);
  if (!qr.status) qr.status = 'active';
  if (!qr.createdAt) qr.createdAt = new Date().toISOString();
  if (!qr.version) qr.version = 1;
  if (!qr.design || typeof qr.design !== 'object') qr.design = Object.assign({}, QR_DEFAULT_DESIGN);
  return qr;
}

function qrRegenerate(store) {
  const qr = qrEnsure(store);
  qr.token = qrRandom(8);
  qr.version = (Number(qr.version) || 1) + 1;
  qr.regeneratedAt = new Date().toISOString();
  qr.status = 'active';
  qr.revokedReason = '';
  qr.revokedAt = '';
  qr.revokedBy = '';
  return qr;
}

function qrStatusLabel(store) {
  const qr = store && store.storefront && store.storefront.qr;
  if (!qr || !qr.token) return 'Not generated';
  if (qr.status === 'revoked') return 'Revoked';
  if (!qrEligible(store)) return 'Waiting for storefront';
  return 'Active';
}

/* ---------- QR matrix + contrast ---------- */

function qrMatrix(text, ec) {
  if (typeof qrcode !== 'function') throw new Error('QR library is not loaded.');
  const qr = qrcode(0, ec || 'H');
  qr.addData(String(text || ''));
  qr.make();
  const count = qr.getModuleCount();
  return { count, isDark: (r, c) => qr.isDark(r, c) };
}

function qrHexRgb(hex) {
  const h = String(hex || '').replace('#', '');
  const full = h.length === 3 ? h.split('').map(x => x + x).join('') : h;
  const n = parseInt(full, 16);
  if (isNaN(n)) return [0, 0, 0];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function qrLuminance(hex) {
  const [r, g, b] = qrHexRgb(hex).map(v => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function qrContrast(fg, bg) {
  const a = qrLuminance(fg), b = qrLuminance(bg);
  const hi = Math.max(a, b), lo = Math.min(a, b);
  return (hi + 0.05) / (lo + 0.05);
}

// A QR code needs a dark foreground on a light background with strong contrast.
function qrDesignCheck(fg, bg) {
  const ratio = qrContrast(fg, bg);
  const darkOnLight = qrLuminance(fg) < qrLuminance(bg);
  if (!darkOnLight) return { ok: false, ratio, reason: 'The QR color must be darker than the background.' };
  if (ratio < 4.5) return { ok: false, ratio, reason: 'Contrast is too low (' + ratio.toFixed(1) + ':1). Use a darker QR color or a lighter background.' };
  return { ok: true, ratio, reason: '' };
}

/* ---------- canvas drawing ---------- */

function qrRoundRect(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

const qrLogoCache = new Map();
function qrLoadLogo(store) {
  const src = store && store.photo ? safeImgSrc(store.photo) : '';
  if (!src) return Promise.resolve(null);
  if (qrLogoCache.has(src)) return qrLogoCache.get(src);
  const p = new Promise(resolve => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
  qrLogoCache.set(src, p);
  return p;
}

function qrDrawMatrix(ctx, m, x, y, size, fg, bg, logoImg) {
  const n = m.count;
  const quiet = 4;
  const total = n + quiet * 2;
  const cell = size / total;
  ctx.fillStyle = bg;
  ctx.fillRect(x, y, size, size);
  ctx.fillStyle = fg;
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (m.isDark(r, c)) {
        ctx.fillRect(x + (c + quiet) * cell, y + (r + quiet) * cell, Math.ceil(cell), Math.ceil(cell));
      }
    }
  }
  if (logoImg) {
    // Logo covers about 4% of the QR area. Error correction H recovers up to 30%.
    const box = size * 0.19;
    const bx = x + (size - box) / 2;
    const by = y + (size - box) / 2;
    ctx.fillStyle = bg;
    qrRoundRect(ctx, bx - cell * 1.5, by - cell * 1.5, box + cell * 3, box + cell * 3, cell * 3);
    ctx.fill();
    ctx.save();
    qrRoundRect(ctx, bx, by, box, box, cell * 2);
    ctx.clip();
    ctx.drawImage(logoImg, bx, by, box, box);
    ctx.restore();
  }
}

function qrLayoutSize(layout) {
  if (layout === 'plain') return { w: 1000, h: 1000 };
  if (layout === 'card') return { w: 1400, h: 900 };
  if (layout === 'poster' || layout === 'flyer') return { w: 1000, h: 1400 };
  return { w: 1000, h: 1240 };
}

function qrFitText(ctx, text, maxW) {
  let t = String(text || '');
  if (ctx.measureText(t).width <= maxW) return t;
  while (t.length > 1 && ctx.measureText(t + '…').width > maxW) t = t.slice(0, -1);
  return t + '…';
}

function qrDrawComposed(canvas, store, opts) {
  const design = qrDesign(store);
  const url = qrUrl(store);
  const m = qrMatrix(url, 'H');
  const layout = design.layout;
  const dims = qrLayoutSize(layout);
  const scale = (opts && opts.scale) || 1;
  canvas.width = Math.round(dims.w * scale);
  canvas.height = Math.round(dims.h * scale);
  const ctx = canvas.getContext('2d');
  ctx.scale(scale, scale);
  const W = dims.w, H = dims.h;
  const fg = design.fg, bg = design.bg;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  const logo = design.showLogo && opts && opts.logo ? opts.logo : null;
  const name = String(store.name || 'MorionMarket store').slice(0, 46);
  const instr = design.instruction || '';

  if (layout === 'plain') {
    qrDrawMatrix(ctx, m, 60, 60, 880, fg, bg, logo);
    return;
  }

  if (layout === 'card') {
    const qrSize = 700;
    qrDrawMatrix(ctx, m, 70, 100, qrSize, fg, bg, logo);
    const tx = 830, maxW = 500;
    ctx.fillStyle = fg;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    let y = 250;
    if (design.showName) {
      ctx.font = '800 54px Poppins, Arial, sans-serif';
      const lines = qrWrapLines(ctx, name, maxW, 2);
      lines.forEach(line => { ctx.fillText(line, tx, y); y += 64; });
      y += 14;
    }
    if (instr) {
      ctx.font = '500 30px Poppins, Arial, sans-serif';
      const lines = qrWrapLines(ctx, instr, maxW, 3);
      lines.forEach(line => { ctx.fillText(line, tx, y); y += 40; });
    }
    if (design.showBrand) {
      ctx.font = '700 26px Poppins, Arial, sans-serif';
      ctx.fillStyle = fg;
      ctx.globalAlpha = 0.72;
      ctx.fillText('🎭 ' + QR_BRAND, tx, H - 110);
      ctx.font = '500 22px Poppins, Arial, sans-serif';
      ctx.fillText('morionmarketph.vercel.app', tx, H - 74);
      ctx.globalAlpha = 1;
    }
    return;
  }

  // counter / poster / flyer: stacked layout
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = fg;
  let y = layout === 'counter' ? 96 : 110;
  if (design.showName) {
    ctx.font = '800 58px Poppins, Arial, sans-serif';
    const lines = qrWrapLines(ctx, name, W - 140, 2);
    lines.forEach(line => { ctx.fillText(line, W / 2, y); y += 68; });
  }
  if (instr) {
    ctx.font = '500 32px Poppins, Arial, sans-serif';
    ctx.globalAlpha = 0.86;
    const lines = qrWrapLines(ctx, instr, W - 160, 2);
    lines.forEach(line => { ctx.fillText(line, W / 2, y + 6); y += 42; });
    ctx.globalAlpha = 1;
  }
  const footerH = design.showBrand ? 120 : 40;
  const top = y + 24;
  const availH = H - top - footerH;
  const qrSize = Math.min(W - 160, availH);
  const qx = (W - qrSize) / 2;
  const qy = top + Math.max(0, (availH - qrSize) / 2);
  qrDrawMatrix(ctx, m, qx, qy, qrSize, fg, bg, logo);
  if (design.showBrand) {
    ctx.fillStyle = fg;
    ctx.globalAlpha = 0.72;
    ctx.font = '700 30px Poppins, Arial, sans-serif';
    ctx.fillText('🎭 ' + QR_BRAND, W / 2, H - 62);
    ctx.globalAlpha = 1;
  }
}

function qrWrapLines(ctx, text, maxW, maxLines) {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  const lines = [];
  let cur = '';
  words.forEach(w => {
    const next = cur ? cur + ' ' + w : w;
    if (ctx.measureText(next).width <= maxW || !cur) cur = next;
    else { lines.push(cur); cur = w; }
  });
  if (cur) lines.push(cur);
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines);
    kept[maxLines - 1] = qrFitText(ctx, kept[maxLines - 1] + ' …', maxW);
    return kept;
  }
  return lines;
}

/* ---------- SVG output ---------- */

function qrSvg(store) {
  const design = qrDesign(store);
  const m = qrMatrix(qrUrl(store), 'H');
  const layout = design.layout;
  const dims = qrLayoutSize(layout);
  const W = dims.w, H = dims.h;
  const fg = design.fg, bg = design.bg;
  const quiet = 4;
  const total = m.count + quiet * 2;
  const name = String(store.name || 'MorionMarket store').slice(0, 46);
  const instr = design.instruction || '';
  const escXml = s => String(s || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  let qx, qy, qsize;
  if (layout === 'plain') { qx = 60; qy = 60; qsize = 880; }
  else if (layout === 'card') { qx = 70; qy = 100; qsize = 700; }
  else { qsize = Math.min(W - 160, H - 380); qx = (W - qsize) / 2; qy = 280; }

  const cell = qsize / total;
  let rects = '';
  for (let r = 0; r < m.count; r++) {
    for (let c = 0; c < m.count; c++) {
      if (m.isDark(r, c)) {
        rects += `<rect x="${(qx + (c + quiet) * cell).toFixed(2)}" y="${(qy + (r + quiet) * cell).toFixed(2)}" width="${Math.ceil(cell * 100) / 100}" height="${Math.ceil(cell * 100) / 100}"/>`;
      }
    }
  }
  let text = '';
  if (layout !== 'plain') {
    const cx = layout === 'card' ? 1080 : W / 2;
    const anchor = layout === 'card' ? 'start' : 'middle';
    let ty = layout === 'card' ? 250 : 110;
    if (design.showName) {
      text += `<text x="${cx}" y="${ty}" text-anchor="${anchor}" font-family="Poppins, Arial, sans-serif" font-weight="800" font-size="${layout === 'card' ? 54 : 58}" fill="${fg}">${escXml(name)}</text>`;
      ty += layout === 'card' ? 78 : 78;
    }
    if (instr) {
      text += `<text x="${cx}" y="${ty}" text-anchor="${anchor}" font-family="Poppins, Arial, sans-serif" font-weight="500" font-size="${layout === 'card' ? 30 : 32}" fill="${fg}" opacity="0.86">${escXml(instr)}</text>`;
    }
    if (design.showBrand) {
      text += `<text x="${layout === 'card' ? cx : W / 2}" y="${H - 62}" text-anchor="${anchor}" font-family="Poppins, Arial, sans-serif" font-weight="700" font-size="${layout === 'card' ? 26 : 30}" fill="${fg}" opacity="0.72">${escXml(QR_BRAND)}</text>`;
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="QR code for ${escXml(name)}">` +
    `<rect width="${W}" height="${H}" fill="${bg}"/>` +
    `<g fill="${fg}">${rects}</g>${text}</svg>`;
}

/* ---------- downloads + print ---------- */

function qrDownloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function qrFileBase(store) {
  return 'morionmarket-qr-' + String(store.slug || store.id || 'store').replace(/[^a-z0-9-]/gi, '-');
}

async function qrDownloadPng(store, scale, suffix) {
  const design = qrDesign(store);
  const check = qrDesignCheck(design.fg, design.bg);
  if (!check.ok) { toast(check.reason, 'bad'); return; }
  const logo = design.showLogo ? await qrLoadLogo(store) : null;
  const canvas = document.createElement('canvas');
  qrDrawComposed(canvas, store, { scale, logo });
  canvas.toBlob(blob => {
    if (!blob) { toast('Could not create the PNG file.', 'bad'); return; }
    qrDownloadBlob(blob, qrFileBase(store) + (suffix || '') + '.png');
    toast('QR image downloaded.', 'ok');
  }, 'image/png');
}

function qrDownloadSvg(store) {
  const design = qrDesign(store);
  const check = qrDesignCheck(design.fg, design.bg);
  if (!check.ok) { toast(check.reason, 'bad'); return; }
  const svg = qrSvg(store);
  qrDownloadBlob(new Blob([svg], { type: 'image/svg+xml' }), qrFileBase(store) + '.svg');
  toast('QR SVG downloaded.', 'ok');
}

async function qrPrintLayout(store) {
  const design = qrDesign(store);
  const check = qrDesignCheck(design.fg, design.bg);
  if (!check.ok) { toast(check.reason, 'bad'); return; }
  const logo = design.showLogo ? await qrLoadLogo(store) : null;
  const canvas = document.createElement('canvas');
  qrDrawComposed(canvas, store, { scale: 1.4, logo });
  const dataUrl = canvas.toDataURL('image/png');
  const win = window.open('', '_blank');
  if (!win) { toast('Allow pop-ups to open the print layout.', 'bad'); return; }
  win.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(store.name)} — QR print layout</title>
  <style>
    @page { size: A4; margin: 14mm; }
    body { margin: 0; font-family: Poppins, Arial, sans-serif; background: #fff; color: #1a0d0d; }
    .sheet { max-width: 180mm; margin: 0 auto; text-align: center; padding: 8mm 0; }
    .sheet img { width: 100%; max-width: 150mm; height: auto; display: block; margin: 0 auto; }
    .hint { margin-top: 6mm; font-size: 12pt; color: #555; }
    @media print { .noprint { display: none; } }
  </style></head><body>
  <div class="sheet">
    <img src="${dataUrl}" alt="QR code for ${esc(store.name)}">
    <p class="hint">Point your phone camera at the QR code to open the storefront of ${esc(store.name)} on MorionMarket.</p>
    <p class="noprint"><button onclick="window.print()" style="padding:10px 18px;font-size:14px;cursor:pointer">Print this page</button></p>
  </div>
  <script>window.addEventListener('load', function(){ setTimeout(function(){ try { window.print(); } catch(e){} }, 300); });<\/script>
  </body></html>`);
  win.document.close();
}

/* ---------- analytics (real recorded scans only) ---------- */

function qrDayKey(d) {
  const x = d instanceof Date ? d : new Date(d);
  if (isNaN(x)) return '';
  const y = x.getFullYear();
  const m = String(x.getMonth() + 1).padStart(2, '0');
  const day = String(x.getDate()).padStart(2, '0');
  return y + '-' + m + '-' + day;
}

function qrVisitorId() {
  let v = '';
  try { v = localStorage.getItem('mm_qr_vid') || ''; } catch (e) { /* ignore */ }
  if (!v) {
    v = qrRandom(16);
    try { localStorage.setItem('mm_qr_vid', v); } catch (e) { /* ignore */ }
  }
  return v;
}

// Privacy-conscious visitor id: a one-way hash of a random local id + store id.
// No email, name, IP or device id is stored.
function qrVisitorHash(storeId) {
  const s = qrVisitorId() + '|' + String(storeId || '');
  let h1 = 0xdeadbeef ^ s.length, h2 = 0x41c6ce57 ^ s.length;
  for (let i = 0; i < s.length; i++) {
    const ch = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(36) + (h1 >>> 0).toString(36);
}

function qrDevice() {
  const ua = (navigator && navigator.userAgent) || '';
  if (/iPad|Tablet/i.test(ua) || (/Android/i.test(ua) && !/Mobile/i.test(ua))) return 'tablet';
  if (/Mobi|Android|iPhone|iPod/i.test(ua)) return 'mobile';
  return 'desktop';
}

// Record one real QR-originated visit. One visit per visitor, store and day.
function qrRecordVisit(store, token) {
  if (!store || !token) return;
  const qr = store.storefront && store.storefront.qr;
  if (!qr || qr.status !== 'active' || !qr.token || qr.token !== token) return;
  if (sfStatus(store) !== 'published') return;
  const day = qrDayKey(new Date());
  const key = 'mm_qr_seen_' + store.id + '_' + qr.token + '_' + day;
  try {
    if (localStorage.getItem(key)) return;
    localStorage.setItem(key, '1');
  } catch (e) { /* storage blocked: still record once per page view */ }
  const row = {
    id: 'qrs_' + qrRandom(12),
    storeId: store.id,
    slug: store.slug || '',
    scannedAt: new Date().toISOString(),
    visitorHash: qrVisitorHash(store.id),
    device: qrDevice(),
    source: 'qr'
  };
  if (!Array.isArray(state.qrScans)) state.qrScans = [];
  state.qrScans.push(row);
  saveLocal();
  if (window.MMDB && MMDB.online && typeof MMDB.recordQrScan === 'function') {
    MMDB.recordQrScan(row).catch(() => {});
  }
}

function qrScansFor(storeId) {
  return (state.qrScans || []).filter(r => r && r.storeId === storeId);
}

function qrStats(storeId) {
  const rows = qrScansFor(storeId);
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const week = new Date(today); week.setDate(week.getDate() - 6);
  const month = new Date(today); month.setDate(month.getDate() - 29);
  const inRange = (r, from) => {
    const t = new Date(r.scannedAt);
    return !isNaN(t) && t >= from;
  };
  const uniq = new Set(rows.map(r => r.visitorHash).filter(Boolean));
  const devices = { mobile: 0, tablet: 0, desktop: 0 };
  rows.forEach(r => {
    const d = r.device === 'tablet' ? 'tablet' : r.device === 'desktop' ? 'desktop' : 'mobile';
    devices[d]++;
  });
  const days = [];
  for (let i = 13; i >= 0; i--) {
    const d = new Date(today);
    d.setDate(d.getDate() - i);
    const key = qrDayKey(d);
    days.push({
      key,
      label: d.toLocaleDateString('en-PH', { month: 'short', day: 'numeric' }),
      count: rows.filter(r => qrDayKey(new Date(r.scannedAt)) === key).length
    });
  }
  return {
    total: rows.length,
    today: rows.filter(r => inRange(r, today)).length,
    week: rows.filter(r => inRange(r, week)).length,
    month: rows.filter(r => inRange(r, month)).length,
    unique: uniq.size,
    devices,
    days
  };
}

/* ---------- QR unavailable landing page ---------- */

function qrUnavailablePage(store, qr) {
  const revoked = !!(qr && qr.status === 'revoked');
  return `<section class="block wrap"><div class="panel sf-missing qr-unavailable">
    <p class="sf-big">${revoked ? '🚫' : '🔍'}</p>
    <h2>${revoked ? 'This QR code is no longer active' : 'This QR code is not valid'}</h2>
    <p>${revoked
      ? 'The seller or the MorionMarket admin turned off this QR code. It no longer opens a storefront. Ask the seller for their current storefront link or QR code.'
      : 'The QR code link is incomplete or does not match a MorionMarket storefront. Scan the code again, or ask the seller for their storefront link.'}</p>
    <div class="split-actions" style="justify-content:center">
      <a class="btn" href="#/storefronts">Browse storefronts</a>
      <a class="btn line" href="#/stores">All stores</a>
    </div>
  </div></section>`;
}

/* ---------- seller dashboard: QR Code Management ---------- */

function qrPreviewHtml(store) {
  return `<div class="qr-preview-wrap">
    <canvas id="qrPreviewCanvas" class="qr-preview-canvas" aria-label="QR code preview for ${esc(store.name)}"></canvas>
  </div>`;
}

function qrStatsHtml(store) {
  const st = qrStats(store.id);
  const max = Math.max(1, ...st.days.map(d => d.count));
  return `<div class="qr-stats">
    <div class="qr-stat"><b>${st.total}</b><small>QR visits (recorded)</small></div>
    <div class="qr-stat"><b>${st.today}</b><small>today</small></div>
    <div class="qr-stat"><b>${st.week}</b><small>last 7 days</small></div>
    <div class="qr-stat"><b>${st.month}</b><small>last 30 days</small></div>
    <div class="qr-stat"><b>${st.unique}</b><small>est. unique visitors</small></div>
  </div>
  <div class="qr-trend" aria-label="QR visits in the last 14 days">
    ${st.days.map(d => `<div class="qr-bar" title="${esc(d.label)}: ${d.count} visit${d.count === 1 ? '' : 's'}">
      <span class="qr-bar-fill" style="height:${Math.round((d.count / max) * 100)}%"></span>
      <small>${esc(d.label.split(' ')[1] || '')}</small>
    </div>`).join('')}
  </div>
  <p class="formnote">QR visits are real recorded scans that opened your storefront. Repeated visits from the same device on the same day count once. Unique visitors are estimated from a one-way hash of a random local id; no customer name, email or IP is stored. Devices: 📱 ${st.devices.mobile} mobile · 💻 ${st.devices.desktop} desktop · 📟 ${st.devices.tablet} tablet.</p>`;
}

function renderSellerQrPanel(store) {
  initStorefrontForStore(store);
  const qr = qrEnsure(store);
  const design = qrDesign(store);
  const eligible = qrEligible(store);
  const revoked = qr.status === 'revoked';
  const statusText = revoked ? 'Revoked by admin' : (eligible ? 'Active' : 'Waiting for storefront publish');
  const badge = revoked ? 'bad' : (eligible ? 'approved' : 'pending');
  const url = qrUrl(store);
  const nfcUrl = qrPermanentUrl(store);
  const nfcSupported = typeof window !== 'undefined' && 'NDEFReader' in window;
  const nfc = qr.nfc || {};
  return `<div class="panel qr-panel" id="qrPanel" data-store="${esc(store.id)}">
    <div class="block-head row" style="margin-bottom:8px">
      <div>
        <span class="kicker">Smart QR &amp; NFC</span>
        <h2 style="margin:2px 0 0">QR Code Management</h2>
        <p>Your storefront QR code is created automatically when your storefront is published. No admin approval is needed.</p>
      </div>
      <span class="badge ${badge}">${esc(statusText)}</span>
    </div>

    ${revoked ? `<div class="sf-suspend-note">🚫 <b>This QR code was revoked by the admin.</b>${qr.revokedReason ? ` Reason: ${esc(qr.revokedReason)}` : ''}${qr.revokedAt ? ` (${esc(String(qr.revokedAt).slice(0, 10))})` : ''} Printed codes no longer open your storefront. Ask the admin to restore it, or regenerate a new code after it is restored.</div>` : ''}
    ${!eligible && !revoked ? '<div class="sf-suspend-note">⏳ Publish your storefront in Storefront Management to activate your QR code. The code below is ready and becomes usable as soon as the storefront is live.</div>' : ''}

    <div class="qr-grid">
      <div class="qr-left">
        ${qrPreviewHtml(store)}
        <div class="qr-urlbox">
          <small>QR destination (permanent storefront link + QR marker)</small>
          <span class="sf-url" id="qrUrlText">${esc(url)}</span>
        </div>
        <div class="qr-actions">
          <button type="button" class="btn sm" data-qr-download="png" data-store="${esc(store.id)}">⬇ Download PNG</button>
          <button type="button" class="btn sm line" data-qr-download="hires" data-store="${esc(store.id)}">⬇ High-res PNG</button>
          <button type="button" class="btn sm line" data-qr-download="svg" data-store="${esc(store.id)}">⬇ SVG</button>
          <button type="button" class="btn sm line" data-qr-print data-store="${esc(store.id)}">🖨 Print layout</button>
          <button type="button" class="btn sm line" data-qr-copy data-store="${esc(store.id)}">🔗 Copy storefront URL</button>
          <button type="button" class="btn sm line" data-qr-share data-store="${esc(store.id)}">↗ Share storefront</button>
        </div>
        <p class="formnote">Formats: counter stand, poster, flyer, business card and plain QR for stickers, packaging and product displays. The QR keeps a 4-module quiet zone and error correction H.</p>
      </div>

      <div class="qr-right">
        <form id="qrDesignForm" data-store="${esc(store.id)}" class="qr-design">
          <h3>QR Design Studio</h3>
          <div class="grid2">
            <label class="field"><span>QR color</span>
              <input type="color" name="fg" value="${esc(design.fg)}"></label>
            <label class="field"><span>Background color</span>
              <input type="color" name="bg" value="${esc(design.bg)}"></label>
          </div>
          <label class="field"><span>Layout</span>
            <select name="layout">${QR_LAYOUTS.map(l => `<option value="${l.key}" ${design.layout === l.key ? 'selected' : ''}>${esc(l.label)}</option>`).join('')}</select></label>
          <label class="field"><span>Short scanning instruction</span>
            <input name="instruction" maxlength="80" value="${esc(design.instruction)}" placeholder="Scan to view our storefront"></label>
          <div class="qr-checks">
            <label><input type="checkbox" name="showLogo" ${design.showLogo ? 'checked' : ''}> Business logo in the center</label>
            <label><input type="checkbox" name="showName" ${design.showName ? 'checked' : ''}> Business name</label>
            <label><input type="checkbox" name="showBrand" ${design.showBrand ? 'checked' : ''}> MorionMarket branding</label>
          </div>
          <p class="qr-warn" id="qrContrastWarn" hidden></p>
          <div class="split-actions">
            <button type="button" class="btn sm line" data-qr-save-design data-store="${esc(store.id)}">Save design</button>
            <button type="button" class="btn sm line" data-qr-regen data-store="${esc(store.id)}">♻ Regenerate QR code</button>
          </div>
          <p class="formnote">Regenerating creates a new QR code. Old printed codes stop working. Your storefront link stays the same.</p>
        </form>
      </div>
    </div>

    <div class="qr-analytics">
      <h3>QR Analytics</h3>
      ${qrStatsHtml(store)}
    </div>

    <div class="qr-nfc">
      <h3>NFC Smart Storefront</h3>
      <p>Write your permanent storefront link to an NFC card, sticker or tag. A customer taps their phone on the tag and your storefront opens in the browser. No app is needed.</p>
      <div class="qr-urlbox">
        <small>Permanent NFC link (no QR token, stays the same)</small>
        <span class="sf-url" id="qrNfcUrl">${esc(nfcUrl)}</span>
      </div>
      <div class="qr-actions">
        <button type="button" class="btn sm" data-qr-nfc-write data-store="${esc(store.id)}" ${nfcSupported ? '' : 'disabled'}>📲 Write NFC tag</button>
        <button type="button" class="btn sm line" data-qr-nfc-copy data-store="${esc(store.id)}">Copy NFC link</button>
      </div>
      <p class="formnote">${nfcSupported
        ? 'This browser supports Web NFC. Tap the button, then hold a blank writable NFC tag (NTAG213/215/216) near the back of your phone.'
        : 'This browser or device does not support Web NFC writing. Use the manual instructions below with any NFC writing app.'}${nfc.writtenAt ? ` Last tag written: ${esc(String(nfc.writtenAt).slice(0, 10))}.` : ''}</p>
      <details class="qr-nfc-help">
        <summary>Manual NFC tag programming instructions</summary>
        <ol class="steps">
          <li><b>Get a writable NFC tag.</b> NTAG213, NTAG215 or NTAG216 cards and stickers work with most phones. MorionMarket does not sell NFC hardware.</li>
          <li><b>Install an NFC writing app.</b> On Android, use a free app such as NFC Tools. On iPhone, use the Shortcuts app (Automation → NFC) or a compatible writer app.</li>
          <li><b>Choose "Write URL" or "Write record → URL".</b> Paste the permanent NFC link above exactly as shown.</li>
          <li><b>Hold the tag near the phone</b> until the app confirms the write. Test it with another phone's camera or NFC reader.</li>
          <li><b>Lock the tag (optional).</b> Locking prevents overwriting, but it cannot be undone.</li>
        </ol>
        <p class="formnote">Web NFC works on Android Chrome and some Chromium browsers over HTTPS. iPhone and most desktop browsers cannot write NFC tags; use the manual steps. Customers do not need an app: iPhone and Android open NFC URL tags with the built-in reader. Keep a printed QR code as a fallback for phones without NFC.</p>
      </details>
    </div>
  </div>`;
}

function qrPaintPreview(store) {
  const canvas = $('#qrPreviewCanvas');
  if (!canvas || !store) return;
  const design = qrDesign(store);
  const warn = $('#qrContrastWarn');
  const check = qrDesignCheck(design.fg, design.bg);
  if (warn) {
    warn.hidden = check.ok;
    warn.textContent = check.ok ? '' : '⚠ ' + check.reason + ' Downloads are blocked until the contrast is safe.';
  }
  const draw = logo => {
    try { qrDrawComposed(canvas, store, { scale: 0.6, logo }); } catch (e) { /* library not ready */ }
  };
  draw(null);
  if (design.showLogo) {
    qrLoadLogo(store).then(logo => { if (logo) draw(logo); });
  }
}

function qrReadDesignForm(form, store) {
  const qr = qrEnsure(store);
  const fd = new FormData(form);
  const fg = String(fd.get('fg') || QR_DEFAULT_DESIGN.fg).toLowerCase();
  const bg = String(fd.get('bg') || QR_DEFAULT_DESIGN.bg).toLowerCase();
  qr.design = {
    fg: /^#[0-9a-f]{6}$/.test(fg) ? fg : QR_DEFAULT_DESIGN.fg,
    bg: /^#[0-9a-f]{6}$/.test(bg) ? bg : QR_DEFAULT_DESIGN.bg,
    layout: QR_LAYOUTS.some(l => l.key === fd.get('layout')) ? String(fd.get('layout')) : 'counter',
    instruction: String(fd.get('instruction') || '').trim().slice(0, 80),
    showLogo: !!fd.get('showLogo'),
    showName: !!fd.get('showName'),
    showBrand: !!fd.get('showBrand')
  };
  return qr.design;
}

/* ---------- admin dashboard: QR & NFC tab ---------- */

let qrAdmin = { q: '', town: '', status: '' };

function qrAdminRows() {
  const q = qrAdmin.q.trim().toLowerCase();
  return state.stores.map(s => {
    const qr = s.storefront && s.storefront.qr;
    const status = qrStatusLabel(s);
    const scans = qrScansFor(s.id).length;
    return { s, qr, status, scans };
  }).filter(({ s, status }) => {
    if (qrAdmin.town && s.town !== qrAdmin.town) return false;
    if (qrAdmin.status === 'active' && status !== 'Active') return false;
    if (qrAdmin.status === 'revoked' && status !== 'Revoked') return false;
    if (qrAdmin.status === 'none' && status !== 'Not generated' && status !== 'Waiting for storefront') return false;
    if (q) {
      const hay = [s.name, s.slug, s.ownerEmail, s.town, s.barangay, catOf(s.cat).name].join(' ').toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  }).sort((a, b) => String(a.s.name || '').localeCompare(String(b.s.name || '')));
}

function qrAdminListHtml() {
  const rows = qrAdminRows();
  if (!rows.length) {
    return `<p class="sf-empty">${state.stores.length ? 'No QR code matches these filters.' : 'No store yet. QR codes are created automatically when a storefront is published.'}</p>`;
  }
  return `<div class="sf-adm-list">${rows.map(({ s, qr, status, scans }) => {
    const logo = s.photo ? safeImgSrc(s.photo) : '';
    const badge = status === 'Active' ? 'approved' : status === 'Revoked' ? 'bad' : 'pending';
    return `<div class="sf-adm-item">
      <span class="sf-adm-logo">${logo ? `<img src="${esc(logo)}" alt="">` : catOf(s.cat).ico}</span>
      <div class="sf-adm-info">
        <b>${esc(s.name)}</b>
        <span class="badge ${badge}">${esc(status)}</span>
        ${isVerified(s) ? verifyBadge(s, 'Verified') : ''}
        <p class="sf-adm-meta">${esc(catOf(s.cat).name)} · 📍 ${esc(s.town)}, ${esc(s.barangay)} · 👤 ${esc(s.ownerEmail || 'no owner email')}</p>
        <p class="sf-adm-meta">🔗 <code>#/storefront/${esc(s.slug)}</code> · QR ${qr && qr.token ? 'v' + esc(String(qr.version || 1)) + ' · created ' + esc(String(qr.createdAt || '').slice(0, 10)) : 'not generated'} · 📱 ${scans} QR visit${scans === 1 ? '' : 's'}</p>
        ${qr && qr.status === 'revoked' ? `<p class="sf-adm-meta">🚫 ${esc(qr.revokedReason || 'Revoked')}${qr.revokedAt ? ` · ${esc(String(qr.revokedAt).slice(0, 10))}` : ''}${qr.revokedBy ? ` · by ${esc(qr.revokedBy)}` : ''}</p>` : ''}
      </div>
      <div class="sf-adm-acts">
        ${qr && qr.token ? `<button type="button" class="btn sm line" data-qr-admin="view" data-id="${esc(s.id)}">View QR</button>` : ''}
        ${status === 'Revoked'
          ? `<button type="button" class="btn sm ok" data-qr-admin="restore" data-id="${esc(s.id)}">Restore QR</button>`
          : (qr && qr.token ? `<button type="button" class="btn sm bad" data-qr-admin="revoke" data-id="${esc(s.id)}">Revoke QR</button>` : '')}
        ${sfStatus(s) === 'published' ? `<a class="btn sm line" href="#/storefront/${encodeURIComponent(s.slug)}" target="_blank" rel="noopener">View storefront</a>` : ''}
      </div>
    </div>`;
  }).join('')}</div>`;
}

function qrAbuseReports() {
  return (state.storefrontReports || []).filter(r => r && /^QR code problem/i.test(String(r.reason || '')));
}

function qrAbuseHtml() {
  const list = qrAbuseReports().slice().sort((a, b) => {
    const ao = a.status === 'open' ? 0 : 1, bo = b.status === 'open' ? 0 : 1;
    return ao - bo || String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
  });
  if (!list.length) return '<p class="sf-empty">No QR abuse report yet.</p>';
  return `<div class="admin-list">${list.map(r => {
    const s = state.stores.find(x => x.id === r.storeId);
    return `<div class="admin-item">
      <div class="info">
        <b>${esc(s ? s.name : 'Deleted store')}</b>
        <span class="badge ${r.status === 'open' ? 'bad' : 'approved'}">${esc(r.status)}</span>
        <p>${esc(r.reason)}${r.details ? ' — ' + esc(r.details) : ''}</p>
        <p class="sf-adm-meta">By ${esc(r.reporterEmail || 'unknown')} · ${esc(r.createdAt || '')}${r.resolvedBy ? ` · ${esc(r.status)} by ${esc(r.resolvedBy)} (${esc(r.resolvedAt || '')})` : ''}</p>
      </div>
      <div class="acts">
        ${r.status === 'open' ? `<button type="button" class="btn sm ok" data-sf-adminact="resolve" data-id="${esc(r.id)}">Mark reviewed</button>
        <button type="button" class="btn sm line" data-sf-adminact="dismiss" data-id="${esc(r.id)}">Dismiss</button>` : ''}
      </div>
    </div>`;
  }).join('')}</div>`;
}

function admQrCodes() {
  const rows = state.stores.map(s => ({ s, status: qrStatusLabel(s), scans: qrScansFor(s.id).length }));
  const active = rows.filter(r => r.status === 'Active').length;
  const revoked = rows.filter(r => r.status === 'Revoked').length;
  const totalScans = rows.reduce((a, r) => a + r.scans, 0);
  const openAbuse = qrAbuseReports().filter(r => r.status === 'open').length;
  return `<div class="stats">
      <div class="statbox"><b>${rows.length}</b><small>storefronts</small></div>
      <div class="statbox"><b>${active}</b><small>active QR codes</small></div>
      <div class="statbox"><b>${revoked}</b><small>revoked QR codes</small></div>
      <div class="statbox"><b>${totalScans}</b><small>recorded QR visits</small></div>
      <div class="statbox"><b>${openAbuse}</b><small>open QR reports</small></div>
    </div>
    <div class="panel">
      <div class="block-head row" style="margin-bottom:10px">
        <div><h2 style="margin:0">Storefront QR codes</h2><p>Monitor QR codes, view scan activity, revoke a QR code when needed and restore it later. QR codes are created automatically; no approval step is added.</p></div>
      </div>
      <div class="filters sf-adm-filters">
        <input type="search" id="qrAdminQ" placeholder="Search business, seller, slug or town…" value="${esc(qrAdmin.q)}" aria-label="Search QR codes">
        <select id="qrAdminTown" aria-label="Filter by municipality">
          <option value="">All municipalities</option>
          ${TOWNS.map(t => `<option value="${esc(t)}" ${qrAdmin.town === t ? 'selected' : ''}>${esc(t)}</option>`).join('')}
        </select>
        <select id="qrAdminStatus" aria-label="Filter by QR status">
          <option value="">All QR statuses</option>
          <option value="active" ${qrAdmin.status === 'active' ? 'selected' : ''}>Active</option>
          <option value="revoked" ${qrAdmin.status === 'revoked' ? 'selected' : ''}>Revoked</option>
          <option value="none" ${qrAdmin.status === 'none' ? 'selected' : ''}>Not generated / waiting</option>
        </select>
      </div>
      <div id="qrAdminList">${qrAdminListHtml()}</div>
    </div>
    <div class="panel">
      <h2>Reported QR abuse</h2>
      <div id="qrAdminReports">${qrAbuseHtml()}</div>
    </div>`;
}

function qrAdminRefresh() {
  const el = $('#qrAdminList');
  if (el) el.innerHTML = qrAdminListHtml();
}

function openQrAdminView(storeId) {
  const store = state.stores.find(x => x.id === storeId);
  if (!store) return;
  const qr = qrEnsure(store);
  const st = qrStats(store.id);
  openModal(`<div class="modal-body qr-admin-modal">
    <h3>${esc(store.name)} — QR code</h3>
    <p class="sub">${esc(catOf(store.cat).name)} · ${esc(store.barangay)}, ${esc(store.town)} · ${esc(store.ownerEmail || 'no owner email')}</p>
    <div class="qr-preview-wrap"><canvas id="qrAdminCanvas" class="qr-preview-canvas"></canvas></div>
    <div class="product"><span>QR status</span><b>${esc(qrStatusLabel(store))}</b></div>
    <div class="product"><span>Storefront status</span><b>${esc(SF_LABEL[sfStatus(store)] || sfStatus(store))}</b></div>
    <div class="product"><span>QR destination</span><b><code>${esc(qrUrl(store))}</code></b></div>
    <div class="product"><span>QR version</span><b>v${esc(String(qr.version || 1))} · created ${esc(String(qr.createdAt || '').slice(0, 10))}${qr.regeneratedAt ? ' · regenerated ' + esc(String(qr.regeneratedAt).slice(0, 10)) : ''}</b></div>
    <div class="product"><span>Recorded QR visits</span><b>${st.total} total · ${st.today} today · ${st.week} last 7 days · ${st.month} last 30 days · ~${st.unique} unique</b></div>
    <div class="product"><span>Devices</span><b>📱 ${st.devices.mobile} mobile · 💻 ${st.devices.desktop} desktop · 📟 ${st.devices.tablet} tablet</b></div>
    <div class="modal-actions">
      <button class="btn line" type="button" id="qrAdmClose">Close</button>
    </div>
  </div>`);
  $('#qrAdmClose')?.addEventListener('click', closeModal);
  const canvas = $('#qrAdminCanvas');
  if (canvas) {
    const design = qrDesign(store);
    const draw = logo => { try { qrDrawComposed(canvas, store, { scale: 0.5, logo }); } catch (e) { /* ignore */ } };
    draw(null);
    if (design.showLogo) qrLoadLogo(store).then(logo => { if (logo) draw(logo); });
  }
}

/* ---------- events ---------- */

document.addEventListener('input', e => {
  const t = e.target;
  if (!t) return;
  if (t.id === 'qrAdminQ') {
    qrAdmin.q = t.value;
    qrAdminRefresh();
    return;
  }
  const form = t.closest && t.closest('#qrDesignForm');
  if (form) {
    const store = state.stores.find(x => x.id === form.dataset.store);
    if (!store || !canEditStore(store)) return;
    qrReadDesignForm(form, store);
    qrPaintPreview(store);
  }
});

document.addEventListener('change', e => {
  const t = e.target;
  if (!t) return;
  if (t.id === 'qrAdminTown' || t.id === 'qrAdminStatus') {
    qrAdmin.town = $('#qrAdminTown')?.value || '';
    qrAdmin.status = $('#qrAdminStatus')?.value || '';
    qrAdminRefresh();
    return;
  }
  const form = t.closest && t.closest('#qrDesignForm');
  if (form) {
    const store = state.stores.find(x => x.id === form.dataset.store);
    if (!store || !canEditStore(store)) return;
    qrReadDesignForm(form, store);
    save();
    qrPaintPreview(store);
  }
});

document.addEventListener('click', async e => {
  const t = e.target;
  if (!t || !t.closest) return;

  const dl = t.closest('[data-qr-download]');
  if (dl) {
    e.preventDefault();
    const store = state.stores.find(x => x.id === dl.dataset.store);
    if (!store || !canEditStore(store)) { toast('You can manage only your own QR code.', 'bad'); return; }
    const kind = dl.dataset.qrDownload;
    if (kind === 'svg') qrDownloadSvg(store);
    else if (kind === 'hires') qrDownloadPng(store, 2.4, '-highres');
    else qrDownloadPng(store, 1, '');
    return;
  }

  const pr = t.closest('[data-qr-print]');
  if (pr) {
    e.preventDefault();
    const store = state.stores.find(x => x.id === pr.dataset.store);
    if (!store || !canEditStore(store)) { toast('You can manage only your own QR code.', 'bad'); return; }
    qrPrintLayout(store);
    return;
  }

  const cp = t.closest('[data-qr-copy]');
  if (cp) {
    e.preventDefault();
    const store = state.stores.find(x => x.id === cp.dataset.store);
    if (!store) return;
    const ok = await copyText(sfUrl(store));
    toast(ok ? 'Storefront URL copied.' : 'Could not copy the link.', ok ? 'ok' : 'bad');
    return;
  }

  const sh = t.closest('[data-qr-share]');
  if (sh) {
    e.preventDefault();
    const store = state.stores.find(x => x.id === sh.dataset.store);
    if (!store) return;
    const url = sfUrl(store);
    try {
      if (navigator.share) { await navigator.share({ title: store.name + ' · MorionMarket Storefront', text: 'Scan or tap to open ' + store.name + ' on MorionMarket', url }); return; }
    } catch (err) { if (err && err.name === 'AbortError') return; }
    const ok = await copyText(url);
    toast(ok ? 'Storefront link copied.' : 'Could not copy the link.', ok ? 'ok' : 'bad');
    return;
  }

  const sd = t.closest('[data-qr-save-design]');
  if (sd) {
    e.preventDefault();
    const store = state.stores.find(x => x.id === sd.dataset.store);
    if (!store || !canEditStore(store)) { toast('You can manage only your own QR code.', 'bad'); return; }
    const form = $('#qrDesignForm');
    if (form) qrReadDesignForm(form, store);
    const design = qrDesign(store);
    const check = qrDesignCheck(design.fg, design.bg);
    if (!check.ok) { toast(check.reason, 'bad'); return; }
    save(); render();
    toast('QR design saved.', 'ok');
    return;
  }

  const rg = t.closest('[data-qr-regen]');
  if (rg) {
    e.preventDefault();
    const store = state.stores.find(x => x.id === rg.dataset.store);
    if (!store || !canEditStore(store)) { toast('You can manage only your own QR code.', 'bad'); return; }
    const qr = qrEnsure(store);
    if (qr.status === 'revoked') { toast('This QR code is revoked by the admin. Ask the admin to restore it first.', 'bad'); return; }
    openConfirmModal('Regenerate QR code?', 'A new QR code is created and the old one stops working. Printed codes must be replaced. Your storefront link stays the same.', () => {
      qrRegenerate(store);
      save(); render();
      toast('New QR code created. Download and print the new one.', 'ok');
    }, 'Regenerate');
    return;
  }

  const nfcW = t.closest('[data-qr-nfc-write]');
  if (nfcW) {
    e.preventDefault();
    const store = state.stores.find(x => x.id === nfcW.dataset.store);
    if (!store || !canEditStore(store)) { toast('You can manage only your own QR code.', 'bad'); return; }
    const url = qrPermanentUrl(store);
    if (!qrValidStorefrontUrl(url)) { toast('The storefront URL is not valid for NFC.', 'bad'); return; }
    if (!('NDEFReader' in window)) { toast('This browser cannot write NFC tags. Follow the manual instructions below.', 'bad'); return; }
    try {
      const writer = new NDEFReader();
      await writer.write({ records: [{ recordType: 'url', data: url }] });
      const qr = qrEnsure(store);
      qr.nfc = Object.assign({}, qr.nfc || {}, { url, writtenAt: new Date().toISOString() });
      save(); render();
      toast('NFC tag written. Tap a phone on the tag to test your storefront.', 'ok');
    } catch (err) {
      toast('NFC write failed: ' + ((err && err.message) || 'hold the tag closer and try again') + '.', 'bad');
    }
    return;
  }

  const nfcC = t.closest('[data-qr-nfc-copy]');
  if (nfcC) {
    e.preventDefault();
    const store = state.stores.find(x => x.id === nfcC.dataset.store);
    if (!store) return;
    const ok = await copyText(qrPermanentUrl(store));
    toast(ok ? 'NFC link copied.' : 'Could not copy the link.', ok ? 'ok' : 'bad');
    return;
  }

  const adm = t.closest('[data-qr-admin]');
  if (adm) {
    e.preventDefault();
    if (!isAdmin()) { toast('Admin access only.', 'bad'); return; }
    const store = state.stores.find(x => x.id === adm.dataset.id);
    if (!store) return;
    const act = adm.dataset.qrAdmin;
    if (act === 'view') { openQrAdminView(store.id); return; }
    if (act === 'revoke') {
      openModal(`<div class="modal-body">
        <h3>Revoke QR code?</h3>
        <p class="sub">The QR code of ${esc(store.name)} stops opening the storefront. The storefront itself and the marketplace store are not changed.</p>
        <form id="qrRevokeForm">
          <label class="field"><span>Reason (recorded for audit)</span>
            <textarea name="reason" rows="3" maxlength="300" required placeholder="e.g. Reported QR abuse or tampered printed code"></textarea></label>
          <div class="modal-actions">
            <button class="btn line" type="button" id="qrRevokeCancel">Cancel</button>
            <button class="btn bad" type="submit">Revoke QR code</button>
          </div>
        </form>
      </div>`);
      $('#qrRevokeCancel')?.addEventListener('click', closeModal);
      $('#qrRevokeForm')?.addEventListener('submit', ev => {
        ev.preventDefault();
        const reason = String(new FormData(ev.target).get('reason') || '').trim();
        if (!reason) { toast('Add a reason for the revocation.', 'bad'); return; }
        const qr = qrEnsure(store);
        qr.status = 'revoked';
        qr.revokedReason = reason;
        qr.revokedBy = (currentUser() && currentUser().email) || '';
        qr.revokedAt = new Date().toISOString();
        save(); closeModal(); paintAdmin();
        toast(store.name + ' QR code revoked.', 'ok');
      });
      return;
    }
    if (act === 'restore') {
      openConfirmModal('Restore QR code?', `Restore the QR code of ${store.name}? The same QR code becomes usable again.`, () => {
        const qr = qrEnsure(store);
        qr.status = 'active';
        qr.revokedReason = '';
        qr.revokedBy = '';
        qr.revokedAt = '';
        qr.restoredAt = new Date().toISOString();
        save(); paintAdmin();
        toast(store.name + ' QR code restored.', 'ok');
      }, 'Restore');
    }
  }
});

// Paint the seller preview after the seller dashboard renders.
if (typeof window !== 'undefined') {
  const qrObserver = new MutationObserver(() => {
    const canvas = document.getElementById('qrPreviewCanvas');
    if (!canvas || canvas.dataset.painted === '1') return;
    const panel = canvas.closest('#qrPanel');
    const store = panel && state.stores.find(x => x.id === panel.dataset.store);
    if (!store) return;
    canvas.dataset.painted = '1';
    qrPaintPreview(store);
  });
  window.addEventListener('DOMContentLoaded', () => {
    const view = document.getElementById('view');
    if (view) qrObserver.observe(view, { childList: true, subtree: true });
  });
}
