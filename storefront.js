// MorionMarket — Phase 1 Smart Digital Storefront.
// Uses the existing store record (one store = one storefront) and the existing
// products list. No duplicate catalog, no separate seller or admin system.

const SF_STATUSES = ['draft', 'published', 'unpublished', 'suspended'];
const SF_LABEL = { draft: 'Draft', published: 'Published', unpublished: 'Unpublished', suspended: 'Suspended' };
const SF_BADGE = { draft: 'pending', published: 'approved', unpublished: 'pending', suspended: 'bad' };

/* ---------- helpers: slug, status, defaults ---------- */

function sfSlugify(text) {
  return String(text || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/g, '');
}

// Short, deterministic code from the existing store id. The same store always
// gets the same suffix, so the URL survives reloads, edits and other devices.
function sfIdCode(id) {
  let h = 5381;
  const s = String(id || '');
  for (let i = 0; i < s.length; i++) h = (((h * 33) ^ s.charCodeAt(i)) >>> 0);
  return h.toString(36).slice(-4).padStart(4, '0');
}

function ensureStoreSlug(store) {
  if (!store) return '';
  if (store.slug && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(store.slug)) return store.slug;
  const base = sfSlugify(store.name) || 'store';
  const code = sfIdCode(store.id || store.name);
  let candidate = base + '-' + code;
  let n = 2;
  while (state.stores.some(s => s !== store && String(s.slug || '').toLowerCase() === candidate.toLowerCase())) {
    candidate = base + '-' + code + '-' + (n++);
  }
  store.slug = candidate;
  return store.slug;
}

function sfRawStatus(store) {
  const st = store && store.storefront && store.storefront.status;
  if (SF_STATUSES.includes(st)) return st;
  return store && store.hidden ? 'draft' : 'published';
}

// Effective status shown everywhere. A store hidden by the admin is never public.
function sfStatus(store) {
  if (!store) return 'draft';
  const raw = sfRawStatus(store);
  if (raw === 'published' && store.hidden) return 'unpublished';
  return raw;
}

// Fill missing storefront fields on the existing store record. Additive only.
function ensureStorefront(store) {
  if (!store) return {};
  if (!store.storefront || typeof store.storefront !== 'object') store.storefront = {};
  const sf = store.storefront;
  if (!SF_STATUSES.includes(sf.status)) sf.status = store.hidden ? 'draft' : 'published';
  if (typeof sf.description !== 'string') sf.description = String(store.tagline || '');
  if (typeof sf.cover !== 'string') sf.cover = '';
  if (typeof sf.announcement !== 'string') sf.announcement = '';
  if (typeof sf.promo !== 'string') sf.promo = '';
  if (typeof sf.email !== 'string') sf.email = '';
  if (typeof sf.facebook !== 'string') sf.facebook = '';
  if (!Array.isArray(sf.sections)) sf.sections = [];
  sf.sections = sf.sections.map(x => String(x || '').trim()).filter(Boolean).slice(0, 8).map(x => x.slice(0, 32));
  return sf;
}

function initStorefrontForStore(store) {
  if (!store) return;
  ensureStoreSlug(store);
  ensureStorefront(store);
}

function backfillStorefronts() {
  if (typeof state === 'undefined' || !state || !Array.isArray(state.stores)) return false;
  let changed = false;
  state.stores.forEach(s => {
    if (!s) return;
    const before = JSON.stringify([s.slug, s.storefront]);
    initStorefrontForStore(s);
    if (typeof qrEnsure === 'function') qrEnsure(s);
    if (JSON.stringify([s.slug, s.storefront]) !== before) changed = true;
  });
  if (changed) save();
  return changed;
}

function sfFindStore(slug) {
  const key = String(slug || '').trim().toLowerCase();
  if (!key) return null;
  return state.stores.find(s => String(s.slug || '').toLowerCase() === key) || null;
}

// Stable public URL. Based on the permanent slug only, never on internal ids.
function sfUrl(store, preview) {
  if (!store) return '';
  const slug = ensureStoreSlug(store);
  const base = location.origin + location.pathname.replace(/[^/]*$/, '');
  return base + '#/storefront/' + encodeURIComponent(slug) + (preview ? '?preview=1' : '');
}

function sfHeaderLink() {
  const store = typeof myStore === 'function' ? myStore() : null;
  if (!store) return '';
  return '<a href="#/storefront/' + encodeURIComponent(ensureStoreSlug(store)) + '">My Storefront</a>';
}

function sfSafeHttp(url) {
  const u = String(url || '').trim();
  if (!u) return '';
  const full = /^https?:\/\//i.test(u) ? u : (/^[\w.-]+\.[a-z]{2,}([/?#].*)?$/i.test(u) ? 'https://' + u : '');
  return full && /^https?:\/\//i.test(full) ? full : '';
}

function sfSafeEmail(email) {
  const e = String(email || '').trim();
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e) ? e : '';
}

function sfStats(store) {
  const list = store.products || [];
  return { total: list.length, available: list.filter(p => p[4] !== false).length, soldOut: list.filter(p => p[4] === false).length };
}

function sfOpenReports() {
  return (state.storefrontReports || []).filter(r => r && r.status === 'open');
}

async function copyText(text) {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch (e) { /* fall through */ }
  try {
    const ta = document.createElement('textarea');
    ta.value = text; ta.setAttribute('readonly', '');
    ta.style.position = 'fixed'; ta.style.left = '-9999px';
    document.body.appendChild(ta); ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch (e) { return false; }
}

/* ---------- public storefront page ---------- */

let sfView = { q: '', section: 'all', limit: 12, storeId: '' };

function sfProductEntries(store) {
  return (store.products || []).map((p, i) => ({ p, i })).filter(x => x.p && x.p[0]);
}

function sfSectionList(store) {
  const sf = ensureStorefront(store);
  const seen = new Set();
  const out = [];
  const add = name => {
    const k = String(name || '').trim();
    if (!k) return;
    const key = k.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key); out.push(k.slice(0, 32));
  };
  sf.sections.forEach(add);
  (store.products || []).forEach(p => { if (p && p[5]) add(p[5]); });
  return out;
}

function sfFilteredEntries(store) {
  const q = sfView.q.trim().toLowerCase();
  const section = sfView.section;
  return sfProductEntries(store).filter(({ p }) => {
    const sec = String(p[5] || '').trim();
    if (section !== 'all') {
      if (section === '__other') { if (sec) return false; }
      else if (sec.toLowerCase() !== section.toLowerCase()) return false;
    }
    if (!q) return true;
    const hay = [p[0], p[3] || '', sec, catOf(store.cat).name, store.name].join(' ').toLowerCase();
    return hay.includes(q);
  });
}

function sfChipsHtml(store) {
  const all = sfSectionList(store);
  if (!all.length) return '';
  const hasOther = (store.products || []).some(p => p && p[0] && !String(p[5] || '').trim());
  const chips = [['all', 'All products']].concat(all.map(x => [x, x]));
  if (hasOther) chips.push(['__other', 'Other']);
  return chips.map(([key, label]) => {
    const on = sfView.section.toLowerCase() === key.toLowerCase();
    return `<button type="button" class="sf-chip${on ? ' on' : ''}" data-sf-chip="${esc(key)}">${esc(label)}</button>`;
  }).join('');
}

function sfProductCard(store, p, i) {
  const src = p[2] ? safeImgSrc(p[2]) : '';
  const ico = catOf(store.cat).ico;
  const soldOut = p[4] === false;
  const sec = String(p[5] || '').trim();
  return `<article class="sf-pcard${soldOut ? ' soldout' : ''}">
    <div class="sf-pimg">
      ${src ? `<img src="${esc(src)}" alt="${esc(p[0])}" loading="lazy" decoding="async">` : `<span class="sf-pemoji">${ico}</span>`}
      ${sec ? `<span class="sf-ptag">${esc(sec)}</span>` : ''}
      ${soldOut ? '<span class="sf-soldout">Sold out</span>' : ''}
    </div>
    <div class="sf-pbody">
      <h3>${esc(p[0])}</h3>
      ${p[3] ? `<p class="sf-pdesc">${esc(p[3])}</p>` : ''}
      <div class="sf-pfoot">
        <b class="sf-price">${peso(p[1])}</b>
        <div class="sf-pacts">
          <button type="button" class="btn sm line" data-sf-view="${i}">Details</button>
          ${soldOut ? '' : `<a class="btn sm" href="#/deliver?store=${encodeURIComponent(store.id)}&product=${i}">Order</a>`}
        </div>
      </div>
    </div>
  </article>`;
}

function sfGridHtml(store) {
  const list = sfFilteredEntries(store);
  if (!list.length) {
    const any = (store.products || []).length > 0;
    return any
      ? '<p class="sf-empty">No product matches your search. Try another word or category.</p>'
      : '<p class="sf-empty">This seller has not added a product yet. Check back soon.</p>';
  }
  const shown = list.slice(0, sfView.limit);
  return `<div class="sf-grid">${shown.map(({ p, i }) => sfProductCard(store, p, i)).join('')}</div>
    ${list.length > shown.length
      ? `<div class="sf-more"><button type="button" class="btn line" data-sf-more="1">Show more products (${list.length - shown.length} left)</button></div>`
      : ''}`;
}

function viewStorefront(slug, params) {
  const store = sfFindStore(slug);
  if (!store) {
    return `<section class="block wrap"><div class="panel sf-missing">
      <p class="sf-big">🔍</p>
      <h2>Storefront not found</h2>
      <p>That storefront link is not valid. Browse the published storefronts of Marinduque instead.</p>
      <div class="split-actions" style="justify-content:center">
        <a class="btn" href="#/storefronts">Browse storefronts</a>
        <a class="btn line" href="#/stores">All stores</a>
      </div>
    </div></section>`;
  }
  initStorefrontForStore(store);
  if (typeof qrEnsure === 'function') qrEnsure(store);
  const sf = store.storefront;
  const isQr = !!(params && params.get('src') === 'qr');
  // QR scans must never bypass visibility or publication rules. A revoked or
  // tampered QR code never exposes storefront content.
  if (isQr) {
    const token = params.get('k') || '';
    const qr = sf.qr || {};
    const qrOk = qr.status === 'active' && !!qr.token && token === qr.token;
    if (!qrOk && typeof qrUnavailablePage === 'function') {
      return qrUnavailablePage(store, qr);
    }
  }
  const status = sfStatus(store);
  const canManage = canEditStore(store);
  const preview = !!(params && params.get('preview') === '1' && canManage);
  if (status !== 'published' && !preview) {
    return `<section class="block wrap"><div class="panel sf-missing">
      <p class="sf-big">🚧</p>
      <h2>This storefront is not published</h2>
      <p>The seller has not published this storefront right now. Try again later or browse the other stores of MorionMarket.</p>
      <div class="split-actions" style="justify-content:center">
        <a class="btn" href="#/storefronts">Browse storefronts</a>
        <a class="btn line" href="#/stores">All stores</a>
        ${canManage ? '<a class="btn line" href="#/seller">Manage my storefront</a>' : ''}
      </div>
    </div></section>`;
  }

  const c = catOf(store.cat);
  const rating = storeRating(store);
  const rs = storeReviews(store);
  const st = sfStats(store);
  const logo = store.photo ? safeImgSrc(store.photo) : '';
  const cover = (sf.cover && safeImgSrc(sf.cover)) || logo || '';
  const coverStyle = cover ? `style="background-image:linear-gradient(180deg,rgba(20,10,10,.15),rgba(20,10,10,.62)),url('${esc(safeCssUrl(cover))}')"` : '';
  const phone = String(store.phone || '').trim();
  const email = sfSafeEmail(sf.email);
  const fb = sfSafeHttp(sf.facebook);
  const desc = sf.description || store.tagline || '';
  const previewNote = preview && status !== 'published'
    ? `<div class="sf-preview-note">👁️ Preview mode — this storefront is <b>${esc(SF_LABEL[status] || status)}</b>. Only you and the admin can see it${sf.suspendedReason ? ` · Reason: ${esc(sf.suspendedReason)}` : ''}. <a href="#/seller">Back to Storefront Management</a></div>`
    : preview ? `<div class="sf-preview-note">👁️ Preview mode. <a href="#/seller">Back to Storefront Management</a></div>` : '';
  const publicUrl = sfUrl(store);
  const qrNote = isQr
    ? `<div class="qr-scan-note">📱 You opened this storefront by scanning its MorionMarket QR code. Prices and availability come straight from the seller.</div>`
    : '';

  return `<section class="sf-page">
    <div class="wrap sf-topbar">
      <a href="#/storefronts" class="sf-back">← Storefronts</a>
      <div class="sf-topacts">
        <button type="button" class="btn sm line" data-sf-copy="${esc(store.id)}">🔗 Copy link</button>
        <button type="button" class="btn sm line" data-sf-share="${esc(store.id)}">↗ Share</button>
        ${canManage ? '<a class="btn sm line" href="#/seller">Manage storefront</a>' : ''}
      </div>
    </div>
    ${previewNote}
    ${qrNote}
    <div class="sf-hero" ${coverStyle}>
      ${cover ? '' : `<span class="sf-hero-fallback">${c.ico}</span>`}
      <div class="wrap sf-hero-inner">
        <div class="sf-logo">${logo ? `<img src="${esc(logo)}" alt="${esc(store.name)} logo">` : `<span>${c.ico}</span>`}</div>
        <div class="sf-hero-text">
          <div class="sf-herotags">
            <span class="tag">${esc(c.name)}</span>
            ${isVerified(store) ? verifyBadge(store, 'Verified seller') : ''}
            <span class="badge ${SF_BADGE[status] || 'pending'}">${esc(SF_LABEL[status] || status)}</span>
          </div>
          <h1>${esc(store.name)}</h1>
          <p class="sf-desc">${esc(desc)}</p>
          <div class="sf-meta">
            <span>📍 ${esc(store.barangay)}, ${esc(store.town)}, Marinduque</span>
            <span data-hours-store="${esc(store.id)}" data-hours-mode="page">${renderHoursMarkup(store, 'page')}</span>
            <span class="stars">${stars(rating)} <span>${rating ? rating.toFixed(1) : 'New'} · ${rs.length} review${rs.length === 1 ? '' : 's'}</span></span>
          </div>
          <div class="sf-hero-btns">
            <button type="button" class="btn" data-sf-contact="${esc(store.id)}">💬 Contact seller</button>
            ${phone ? `<a class="btn line" href="tel:${esc(phone.replace(/[^\d+]/g, ''))}">📞 Call</a>` : ''}
            <a class="btn line" href="#/store/${encodeURIComponent(store.id)}">Reviews &amp; Q&amp;A</a>
          </div>
        </div>
      </div>
    </div>

    <div class="wrap sf-body">
      ${sf.announcement ? `<div class="sf-announce" role="note"><b>📢 Announcement</b><span>${esc(sf.announcement)}</span></div>` : ''}
      ${sf.promo ? `<div class="sf-promo" role="note"><b>🏷️ Promotion</b><span>${esc(sf.promo)}</span></div>` : ''}
      ${(() => {
        const ap = (typeof MMPromotions === 'object') ? MMPromotions.activePromotions(store.id) : [];
        if (!ap.length) return '';
        return `<div class="sf-promo" role="note"><b>🎯 Active promotions</b><span>${ap.map(p => `${esc(p.name)} — ${p.discountType === 'percentage' ? p.discountValue + '% off' : '₱' + p.discountValue + ' off'}`).join(' · ')}</span></div>`;
      })()}

      <div class="sf-layout">
        <main class="sf-main">
          <div class="sf-products-head">
            <div>
              <h2>Products</h2>
              <p>${st.total ? `${st.total} item${st.total === 1 ? '' : 's'} · ${st.available} available${st.soldOut ? ` · ${st.soldOut} sold out` : ''}` : 'No products yet'}</p>
            </div>
          </div>
          ${st.total ? `<div class="sf-tools">
            <input type="search" id="sfSearch" placeholder="Search products in this storefront…" value="${esc(sfView.q)}" aria-label="Search products">
            <div class="sf-chips" id="sfChips">${sfChipsHtml(store)}</div>
          </div>` : ''}
          <div id="sfGridWrap">${sfGridHtml(store)}</div>
        </main>

        <aside class="sf-side">
          <div class="panel sf-info">
            <h3>Store information</h3>
            <p><b>Business</b><br>${esc(store.name)}</p>
            <p><b>Category</b><br>${esc(c.name)} · ${esc(c.fil)}</p>
            <p><b>Location</b><br>${esc(store.barangay)}, ${esc(store.town)}, Marinduque</p>
            <p><b>Hours</b><br>${renderHoursMarkup(store, 'page')}</p>
            ${phone ? `<p><b>Mobile</b><br><a href="tel:${esc(phone.replace(/[^\d+]/g, ''))}">${esc(phone)}</a></p>` : ''}
            ${email ? `<p><b>Email</b><br><a href="mailto:${esc(email)}">${esc(email)}</a></p>` : ''}
            ${fb ? `<p><b>Facebook</b><br><a href="${esc(fb)}" target="_blank" rel="noopener noreferrer">${esc(fb.replace(/^https?:\/\/(www\.)?/i, '').slice(0, 48))}</a></p>` : ''}
            <p><b>Store link</b><br><span class="sf-url" title="${esc(publicUrl)}">${esc(publicUrl.replace(/^https?:\/\//, ''))}</span></p>
            <p class="formnote">Prices and availability come straight from the seller's MorionMarket product list, so what you see is current.</p>
            <button type="button" class="btn sm line" data-sf-report-open="${esc(store.id)}">🚩 Report this storefront</button>
          </div>
          ${(() => {
            const sid = store.id;
            const camps = (typeof MMSuki === 'object') ? MMSuki.allCampaigns().filter(c => c.storeId === sid && c.status === 'active') : [];
            const vchs = (typeof MMSuki === 'object') ? MMSuki.allVouchers().filter(v => v.storeId === sid && v.status === 'active') : [];
            if (!camps.length && !vchs.length) return '';
            return `<div class="panel sf-loyalty">
              <h3>Suki Rewards</h3>
              ${camps.map(c => `<p style="margin:0 0 4px"><b>${esc(c.name)}</b><br><small style="color:var(--muted)">${esc(c.description || '')}</small></p>`).join('')}
              ${vchs.length ? `<div style="margin-top:6px">${vchs.map(v => `<span class="badge">${esc(v.title)}</span>`).join(' ')}</div>` : ''}
              <p class="formnote">Sign in to earn points and claim rewards.</p>
            </div>`;
          })()}
          <div class="panel sf-trust">
            <h3>Trust &amp; verification</h3>
            ${isVerified(store)
              ? `${verifyBadge(store, 'Verified seller')}<p class="formnote">MorionMarket checked this seller's documents.</p>`
              : `<p class="formnote" style="margin:0">This seller has not completed verification yet. Ask in the message window before you pay.</p>`}
            <p class="formnote">${verifySummary(store) ? 'Full document summary is on the store page.' : ''}</p>
            <a class="btn sm line" href="#/store/${encodeURIComponent(store.id)}">Open full store page</a>
          </div>
        </aside>
      </div>
    </div>
  </section>`;
}

function mountStorefront(store, params) {
  if (!store) return;
  if (params && params.get('src') === 'qr' && typeof qrRecordVisit === 'function') {
    qrRecordVisit(store, params.get('k'));
  }
  // Phase 6: record a storefront view event (dedup per session per store).
  try {
    if (typeof MMAnalytics === 'object' && typeof MMAnalytics.recordEvent === 'function') {
      const key = 'mm_sf_view_' + store.id;
      if (!sessionStorage.getItem(key)) {
        sessionStorage.setItem(key, '1');
        MMAnalytics.recordEvent(store.id, 'storefront_view', { source: (params && params.get('src')) || 'direct' });
      }
    }
  } catch (e) {}
  const preview = !!(params && params.get('preview') === '1' && canEditStore(store));
  if (preview || sfView.storeId !== store.id) {
    sfView = { q: '', section: 'all', limit: 12, storeId: store.id };
  }
  const main = $('#sfGridWrap');
  if (!main) return;
  const paint = () => {
    const wrap = $('#sfGridWrap');
    if (wrap) wrap.innerHTML = sfGridHtml(store);
    const chips = $('#sfChips');
    if (chips) chips.innerHTML = sfChipsHtml(store);
  };
  const search = $('#sfSearch');
  if (search) search.addEventListener('input', () => {
    sfView.q = search.value; sfView.limit = 12; paint();
  });
  const page = main.closest('.sf-main');
  if (page) page.addEventListener('click', e => {
    const chip = e.target.closest('[data-sf-chip]');
    if (chip) { sfView.section = chip.dataset.sfChip; sfView.limit = 12; paint(); return; }
    const more = e.target.closest('[data-sf-more]');
    if (more) { sfView.limit += 12; paint(); return; }
    const view = e.target.closest('[data-sf-view]');
    if (view) { e.preventDefault(); openSfProduct(store.id, Number(view.dataset.sfView)); }
  });
}

function openSfProduct(storeId, i) {
  const store = state.stores.find(x => x.id === storeId);
  const p = store && (store.products || [])[i];
  if (!store || !p) return;
  const src = p[2] ? safeImgSrc(p[2]) : '';
  const soldOut = p[4] === false;
  const sec = String(p[5] || '').trim();
  openModal(`<div class="modal-body sf-product-modal">
    <div class="sf-pm-img">${src
      ? `<img src="${esc(src)}" alt="${esc(p[0])}" loading="lazy">`
      : `<span class="sf-pemoji">${catOf(store.cat).ico}</span>`}</div>
    <div class="sf-pm-info">
      <h3 style="margin:0 0 4px">${esc(p[0])}</h3>
      <p class="sub" style="margin:0 0 8px">${esc(store.name)} · 📍 ${esc(store.barangay)}, ${esc(store.town)}</p>
      <p class="sf-price" style="font-size:20px;margin:.2em 0">${peso(p[1])}</p>
      <div class="sf-herotags" style="margin-bottom:8px">
        ${sec ? `<span class="tag">${esc(sec)}</span>` : ''}
        ${soldOut ? '<span class="badge bad">Sold out</span>' : '<span class="badge approved">Available</span>'}
        ${isVerified(store) ? verifyBadge(store, 'Verified seller') : ''}
      </div>
      ${p[3] ? `<p style="margin:.4em 0">${esc(p[3])}</p>` : '<p class="formnote">No description added for this product.</p>'}
      <div id="sfProdReviews" style="margin-top:12px"></div>
      <div class="modal-actions" style="margin-top:12px">
        <button class="btn line" type="button" id="sfProdFull">Open store page</button>
        ${soldOut
          ? '<button class="btn" type="button" disabled>Sold out</button>'
          : '<button class="btn" type="button" id="sfOrderBtn">Order with COM Rider →</button>'}
      </div>
    </div>
  </div>`);
  $('#sfProdFull')?.addEventListener('click', () => { closeModal(); go('#/store/' + encodeURIComponent(store.id)); });
  $('#sfOrderBtn')?.addEventListener('click', () => { closeModal(); go('#/deliver?store=' + encodeURIComponent(store.id) + '&product=' + i); });
  // Product reviews
  const productId = p[6] || null;
  const revBox = $('#sfProdReviews');
  if (revBox && typeof MMReviews === 'object') {
    const rlist = MMReviews.productReviews(productId);
    const avg = MMReviews.avgStars(rlist.filter(r => r.status === 'published'));
    const pub = rlist.filter(r => r.status === 'published');
    revBox.innerHTML = `<div class="panel" style="padding:10px">
      <h4 style="margin:0 0 6px">Reviews ${pub.length ? '(' + pub.length + ' · ' + avg.toFixed(1) + '★)' : ''}</h4>
      ${pub.length ? pub.slice(0,5).map(r => `<div style="border-bottom:1px solid var(--line);padding:6px 0">
        <div><b>${esc(r.customerName || r.customerEmail)}</b> · ${'★'.repeat(r.stars)}${'☆'.repeat(5-r.stars)} ${r.verifiedPurchase ? '<span class="badge approved" style="font-size:10px">Verified</span>' : ''}</div>
        ${r.title ? `<div style="font-weight:600;font-size:13px">${esc(r.title)}</div>` : ''}
        <div style="font-size:13px">${esc(r.text)}</div>
        <div style="font-size:11px;color:var(--muted)">${new Date(r.createdAt).toLocaleDateString()} ${currentUser() ? '<button class="btn sm line" style="font-size:10px;padding:1px 6px" data-reportreview="product:' + esc(r.id) + '">Report</button>' : ''}</div>
        ${MMReviews.replies('product', r.id).map(rp => `<div style="margin-left:12px;padding:4px 8px;background:var(--bg2,#f5f5f5);border-radius:6px;margin-top:4px;font-size:12px"><b>Seller:</b> ${esc(rp.text)}</div>`).join('')}
        ${canEditStore(store) ? `<details style="margin-top:4px"><summary style="cursor:pointer;font-size:11px">Reply</summary><form data-sellerreply="${esc(r.id)}" style="margin-top:4px;display:grid;gap:4px"><textarea name="text" class="input" rows="2" required></textarea><button class="btn sm" type="submit">Send reply</button></form></details>` : ''}
      </div>`).join('') : '<p style="color:var(--muted);font-size:13px">No reviews yet.</p>'}
      ${!productId ? '<p style="font-size:12px;color:var(--muted);margin-top:6px">Reviews are not available for this product yet.</p>' : currentUser() ? `<details style="margin-top:8px"><summary style="cursor:pointer;font-size:13px">Write a review</summary>
        <form id="sfProdReviewForm" style="margin-top:8px;display:grid;gap:6px">
          <select name="stars" class="input" style="max-width:120px"><option value="5">5 ★</option><option value="4">4 ★</option><option value="3">3 ★</option><option value="2">2 ★</option><option value="1">1 ★</option></select>
          <input name="title" class="input" placeholder="Title (optional)">
          <textarea name="text" class="input" placeholder="Your review" required rows="3"></textarea>
          <button class="btn sm" type="submit">Submit review</button>
        </form></details>` : '<p style="font-size:12px;color:var(--muted);margin-top:6px">Sign in to write a review.</p>'}
    </div>`;
    const form = $('#sfProdReviewForm');
    if (form) form.addEventListener('submit', e => {
      e.preventDefault();
      const fd = new FormData(form);
      const u = currentUser();
      const r = MMReviews.submitProductReview({
        productId, storeId: store.id, customerEmail: u.email, customerName: u.name || u.email,
        stars: Number(fd.get('stars')), title: fd.get('title'), text: fd.get('text')
      });
      if (r) { toast('Review submitted', 'ok'); closeModal(); openSfProduct(store.id, i); }
      else toast('Could not submit review (maybe already reviewed)', 'bad');
    });
  }
}

/* ---------- storefront directory ---------- */

function sfPublicStores() {
  return state.stores.filter(s => s && sfStatus(s) === 'published')
    .sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
}

function sfDirectoryCard(s) {
  initStorefrontForStore(s);
  const sf = s.storefront;
  const c = catOf(s.cat);
  const logo = s.photo ? safeImgSrc(s.photo) : '';
  const cover = (sf.cover && safeImgSrc(sf.cover)) || logo || '';
  const style = cover ? `style="background-image:linear-gradient(180deg,rgba(20,10,10,.1),rgba(20,10,10,.55)),url('${esc(safeCssUrl(cover))}')"` : '';
  const count = (s.products || []).length;
  return `<a class="sf-dcard" href="#/storefront/${encodeURIComponent(s.slug)}">
    <div class="sf-dcover" ${style}>${cover ? '' : `<span>${c.ico}</span>`}</div>
    <div class="sf-dbody">
      <div class="sf-dlogo">${logo ? `<img src="${esc(logo)}" alt="" loading="lazy">` : `<span>${c.ico}</span>`}</div>
      <h3>${esc(s.name)}</h3>
      <p class="sf-dmeta">${esc(c.name)} · 📍 ${esc(s.town)}</p>
      <div class="sf-herotags">${isVerified(s) ? verifyBadge(s, 'Verified') : ''}<span class="tag">${count} product${count === 1 ? '' : 's'}</span></div>
      <p class="sf-ddesc">${esc(sf.description || s.tagline || '')}</p>
      <span class="btn sm sf-dbtn">Visit storefront →</span>
    </div>
  </a>`;
}

function sfDirectoryHtml(q) {
  const term = String(q || '').trim().toLowerCase();
  let list = sfPublicStores();
  if (term) {
    list = list.filter(s => {
      const sf = ensureStorefront(s);
      const hay = [s.name, sf.description, s.tagline, s.town, s.barangay, catOf(s.cat).name,
        ...(s.products || []).map(p => p && p[0])].join(' ').toLowerCase();
      return hay.includes(term);
    });
  }
  if (!list.length) {
    return `<div class="panel sf-missing" style="grid-column:1/-1">
      <h2>No published storefront yet</h2>
      <p>${term ? 'No storefront matches your search. Try another word or town.' : 'Storefronts appear here once sellers publish them. Check the full marketplace in the meantime.'}</p>
      <a class="btn line" href="#/stores">Browse all stores</a>
    </div>`;
  }
  return list.map(sfDirectoryCard).join('');
}

function viewStorefronts(params) {
  const q = params && params.get('q') ? params.get('q') : '';
  return `<section class="block wrap sf-dir-page">
    <div class="block-head">
      <h2>Digital storefronts</h2>
      <p>Explore the published storefronts of Marinduque sellers. Every link is permanent and opens in any mobile or desktop browser.</p>
    </div>
    <div class="filters">
      <input type="search" id="sfdQ" placeholder="Search storefront, product, category or town…" value="${esc(q)}" aria-label="Search storefronts">
      <button type="button" class="btn sm line" id="sfdClear">Clear</button>
    </div>
    <div class="sf-dir-grid" id="sfdList">${sfDirectoryHtml(q)}</div>
  </section>`;
}

function mountStorefronts() {
  const q = $('#sfdQ');
  if (!q) return;
  const paint = () => { const l = $('#sfdList'); if (l) l.innerHTML = sfDirectoryHtml(q.value); };
  q.addEventListener('input', paint);
  $('#sfdClear')?.addEventListener('click', () => { q.value = ''; paint(); q.focus(); });
}

/* ---------- seller dashboard: Storefront Management ---------- */

function renderSellerStorefrontPanel(store) {
  initStorefrontForStore(store);
  const sf = store.storefront;
  const status = sfStatus(store);
  const raw = sfRawStatus(store);
  const slug = store.slug;
  const url = sfUrl(store);
  const suspended = raw === 'suspended';
  const st = sfStats(store);
  const logo = store.photo ? safeImgSrc(store.photo) : '';
  const cover = sf.cover ? safeImgSrc(sf.cover) : '';
  return `<div class="panel sf-manage" id="sellerStorefront">
    <div class="block-head row" style="margin-bottom:8px">
      <div>
        <span class="kicker">Smart Digital Storefront</span>
        <h2 style="margin:2px 0 0">Storefront Management</h2>
        <p>Your public business page. It reads your store and product records automatically.</p>
      </div>
      <span class="badge ${SF_BADGE[status] || 'pending'}">${esc(SF_LABEL[status] || status)}</span>
    </div>

    ${suspended ? `<div class="sf-suspend-note">🚫 <b>Your storefront is suspended by the admin.</b>${sf.suspendedReason ? ` Reason: ${esc(sf.suspendedReason)}` : ''}${sf.suspendedAt ? ` (${esc(sf.suspendedAt)})` : ''} You can still edit details, but you cannot publish until the admin restores it.</div>` : ''}
    ${store.hidden && !suspended ? '<div class="sf-suspend-note">🙈 Your store is hidden by the admin. The storefront stays off the public site until the store is restored.</div>' : ''}

    <div class="sf-urlrow">
      <div class="sf-urlbox">
        <small>Permanent public link (QR-ready)</small>
        <span class="sf-url" id="sfUrlText">${esc(url)}</span>
        <small class="formnote">Slug: <b>${esc(slug)}</b> · stays the same even if you rename your store or change products.</small>
      </div>
      <div class="sf-urlacts">
        <button type="button" class="btn sm line" data-sf-copy="${esc(store.id)}">Copy URL</button>
        <button type="button" class="btn sm line" data-sf-share="${esc(store.id)}">Share Store</button>
        ${status === 'published' ? `<a class="btn sm" href="#/storefront/${encodeURIComponent(slug)}">View My Store</a>` : ''}
        <a class="btn sm line" href="#/storefront/${encodeURIComponent(slug)}?preview=1">Preview</a>
        ${suspended
          ? '<button type="button" class="btn sm" disabled>Publish (suspended)</button>'
          : status === 'published'
            ? `<button type="button" class="btn sm line" data-sf-action="unpublish" data-store="${esc(store.id)}">Unpublish storefront</button>`
            : `<button type="button" class="btn sm" data-sf-action="publish" data-store="${esc(store.id)}"${store.hidden ? ' disabled' : ''}>Publish storefront</button>`}
      </div>
    </div>

    <div class="sf-brand-row">
      <div class="sf-brand-item">
        <span class="sf-brand-prev sf-brand-logo">${logo ? `<img src="${esc(logo)}" alt="Logo preview">` : `<span>${catOf(store.cat).ico}</span>`}</span>
        <div>
          <b>Business logo</b>
          <p class="formnote">Also used as your store photo across MorionMarket.</p>
          <button type="button" class="btn sm line" data-sf-upload="logo" data-store="${esc(store.id)}">${logo ? 'Change logo' : 'Upload logo'}</button>
        </div>
      </div>
      <div class="sf-brand-item">
        <span class="sf-brand-prev sf-brand-cover">${cover ? `<img src="${esc(cover)}" alt="Cover preview">` : '<span class="formnote">No cover yet</span>'}</span>
        <div>
          <b>Storefront cover image</b>
          <p class="formnote">Wide photo at the top of your storefront. JPG or PNG, up to 12 MB.</p>
          <div class="sf-brand-btns">
            <button type="button" class="btn sm line" data-sf-upload="cover" data-store="${esc(store.id)}">${cover ? 'Change cover' : 'Upload cover'}</button>
            ${cover ? `<button type="button" class="btn sm line" data-sf-clear="cover" data-store="${esc(store.id)}">Remove cover</button>` : ''}
          </div>
        </div>
      </div>
    </div>

    <form id="storefrontForm" data-store="${esc(store.id)}">
      <label class="field"><span>Business description</span>
        <textarea name="description" rows="3" maxlength="600" placeholder="Tell buyers what your store sells, how you prepare orders, and where to find you.">${esc(sf.description)}</textarea></label>
      <div class="grid2">
        <label class="field"><span>Store announcement (optional)</span>
          <input name="announcement" maxlength="160" value="${esc(sf.announcement)}" placeholder="e.g. Open on Sunday for pre-orders"></label>
        <label class="field"><span>Promotion (optional)</span>
          <input name="promo" maxlength="160" value="${esc(sf.promo)}" placeholder="e.g. 5% off on orders above ₱500"></label>
        <label class="field"><span>Business email (optional)</span>
          <input name="email" type="email" maxlength="120" value="${esc(sf.email)}" placeholder="store@example.com"></label>
        <label class="field"><span>Facebook page link (optional)</span>
          <input name="facebook" maxlength="200" value="${esc(sf.facebook)}" placeholder="https://facebook.com/yourstore"></label>
      </div>
      <label class="field"><span>Product categories / sections (one per line, up to 8)</span>
        <textarea name="sections" rows="3" maxlength="300" placeholder="Sulit Meals&#10;Drinks&#10;Snacks">${esc((sf.sections || []).join('\n'))}</textarea></label>
      <p class="formnote">These sections become the category filters on your storefront. Assign each product to a section in <b>Products &amp; prices → Edit</b>. Products, prices, photos, availability and sold-out status sync automatically from your existing product list — no duplicate catalog.</p>
      <div class="split-actions">
        <button class="btn" type="submit">Save storefront</button>
        <button type="button" class="btn line" data-manage="${esc(store.id)}">Manage products (${st.total})</button>
        <a class="btn line" href="#/store/${encodeURIComponent(store.id)}">Open public store page</a>
      </div>
    </form>
  </div>`;
}

/* ---------- admin dashboard: storefronts tab ---------- */

let sfAdmin = { q: '', town: '', cat: '', status: '' };

function sfAdminRows() {
  const q = sfAdmin.q.trim().toLowerCase();
  return state.stores.map(s => ({ s, status: sfStatus(s), reports: sfOpenReports().filter(r => r.storeId === s.id).length }))
    .filter(({ s, status }) => {
      if (sfAdmin.town && s.town !== sfAdmin.town) return false;
      if (sfAdmin.cat && s.cat !== sfAdmin.cat) return false;
      if (sfAdmin.status && status !== sfAdmin.status) return false;
      if (q) {
        const hay = [s.name, s.slug, s.ownerEmail, s.town, s.barangay, catOf(s.cat).name,
          ...(s.products || []).map(p => p && p[0])].join(' ').toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    })
    .sort((a, b) => String(a.s.name || '').localeCompare(String(b.s.name || '')));
}

function sfAdminListHtml() {
  const rows = sfAdminRows();
  if (!rows.length) {
    return `<p class="sf-empty">${state.stores.length ? 'No storefront matches these filters.' : 'No store registered yet. Approve a store request to create the first storefront.'}</p>`;
  }
  return `<div class="sf-adm-list">${rows.map(({ s, status, reports }) => {
    initStorefrontForStore(s);
    const sf = s.storefront;
    const logo = s.photo ? safeImgSrc(s.photo) : '';
    const url = sfUrl(s);
    const raw = sfRawStatus(s);
    return `<div class="sf-adm-item">
      <span class="sf-adm-logo">${logo ? `<img src="${esc(logo)}" alt="">` : catOf(s.cat).ico}</span>
      <div class="sf-adm-info">
        <b>${esc(s.name)}</b>
        <span class="badge ${SF_BADGE[status] || 'pending'}">${esc(SF_LABEL[status] || status)}</span>
        ${isVerified(s) ? verifyBadge(s, 'Verified') : ''}
        ${reports ? `<span class="badge bad">${reports} open report${reports === 1 ? '' : 's'}</span>` : ''}
        ${s.hidden ? '<span class="badge pending">Store hidden</span>' : ''}
        <p class="sf-adm-meta">${esc(catOf(s.cat).name)} · 📍 ${esc(s.town)}, ${esc(s.barangay)} · 👤 ${esc(s.ownerEmail || 'no owner email')}</p>
        <p class="sf-adm-meta">🔗 <code>#/storefront/${esc(s.slug)}</code> · ${(s.products || []).length} product${(s.products || []).length === 1 ? '' : 's'}</p>
        ${raw === 'suspended' && sf.suspendedReason ? `<p class="sf-adm-meta">🚫 ${esc(sf.suspendedReason)}${sf.suspendedAt ? ` · ${esc(sf.suspendedAt)}` : ''}${sf.suspendedBy ? ` · by ${esc(sf.suspendedBy)}` : ''}</p>` : ''}
      </div>
      <div class="sf-adm-acts">
        ${status === 'published' ? `<a class="btn sm line" href="#/storefront/${encodeURIComponent(s.slug)}" target="_blank" rel="noopener">View public</a>` : ''}
        <a class="btn sm line" href="#/storefront/${encodeURIComponent(s.slug)}?preview=1" target="_blank" rel="noopener">Inspect</a>
        <button type="button" class="btn sm line" data-sf-copy="${esc(s.id)}">Copy URL</button>
        <button type="button" class="btn sm line" data-sf-adminact="details" data-id="${esc(s.id)}">Details</button>
        ${status === 'suspended'
          ? `<button type="button" class="btn sm ok" data-sf-adminact="restore" data-id="${esc(s.id)}">Restore</button>`
          : `<button type="button" class="btn sm bad" data-sf-adminact="suspend" data-id="${esc(s.id)}">Suspend</button>`}
      </div>
    </div>`;
  }).join('')}</div>`;
}

function sfAdminReportsHtml() {
  const list = (state.storefrontReports || []).slice().sort((a, b) => {
    const ao = a.status === 'open' ? 0 : 1, bo = b.status === 'open' ? 0 : 1;
    return ao - bo || String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
  });
  if (!list.length) return '<p class="sf-empty">No storefront report yet.</p>';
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

function admStorefronts() {
  const statuses = state.stores.map(s => sfStatus(s));
  const open = sfOpenReports().length;
  const count = st => statuses.filter(x => x === st).length;
  return `<div class="stats">
      <div class="statbox"><b>${state.stores.length}</b><small>storefronts</small></div>
      <div class="statbox"><b>${count('published')}</b><small>published</small></div>
      <div class="statbox"><b>${count('draft')}</b><small>draft</small></div>
      <div class="statbox"><b>${count('unpublished')}</b><small>unpublished</small></div>
      <div class="statbox"><b>${count('suspended')}</b><small>suspended</small></div>
      <div class="statbox"><b>${open}</b><small>open reports</small></div>
    </div>
    <div class="panel">
      <div class="block-head row" style="margin-bottom:10px">
        <div><h2 style="margin:0">Storefronts</h2><p>Search, filter, inspect, suspend and restore seller storefronts. Actions are recorded on the storefront record.</p></div>
      </div>
      <div class="filters sf-adm-filters">
        <input type="search" id="sfAdminQ" placeholder="Search storefront, slug, seller or product…" value="${esc(sfAdmin.q)}" aria-label="Search storefronts">
        <select id="sfAdminTown" aria-label="Filter by municipality">
          <option value="">All municipalities</option>
          ${TOWNS.map(t => `<option value="${esc(t)}" ${sfAdmin.town === t ? 'selected' : ''}>${esc(t)}</option>`).join('')}
        </select>
        <select id="sfAdminCat" aria-label="Filter by business category">
          <option value="">All categories</option>
          ${CATS.map(c => `<option value="${c.key}" ${sfAdmin.cat === c.key ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}
        </select>
        <select id="sfAdminStatus" aria-label="Filter by publishing status">
          <option value="">All statuses</option>
          ${SF_STATUSES.map(s => `<option value="${s}" ${sfAdmin.status === s ? 'selected' : ''}>${SF_LABEL[s]}</option>`).join('')}
        </select>
      </div>
      <div id="sfAdminList">${sfAdminListHtml()}</div>
    </div>
    <div class="panel">
      <h2>Reported storefronts</h2>
      <div id="sfAdminReports">${sfAdminReportsHtml()}</div>
    </div>`;
}

/* ---------- events ---------- */

document.addEventListener('input', e => {
  const t = e.target;
  if (!t) return;
  if (t.id === 'sfAdminQ') {
    sfAdmin.q = t.value;
    const el = $('#sfAdminList'); if (el) el.innerHTML = sfAdminListHtml();
  } else if (t.id === 'sfdQ') {
    const el = $('#sfdList'); if (el) el.innerHTML = sfDirectoryHtml(t.value);
  }
});

document.addEventListener('change', e => {
  const t = e.target;
  if (!t) return;
  if (t.id === 'sfAdminTown' || t.id === 'sfAdminCat' || t.id === 'sfAdminStatus') {
    sfAdmin.town = $('#sfAdminTown')?.value || '';
    sfAdmin.cat = $('#sfAdminCat')?.value || '';
    sfAdmin.status = $('#sfAdminStatus')?.value || '';
    const el = $('#sfAdminList'); if (el) el.innerHTML = sfAdminListHtml();
  }
});

document.addEventListener('submit', e => {
  const form = e.target;
  if (!form || form.id !== 'storefrontForm') return;
  e.preventDefault();
  const store = state.stores.find(x => x.id === form.dataset.store);
  if (!store) return;
  if (!canEditStore(store)) { toast('You can edit only your own storefront.', 'bad'); return; }
  const fd = new FormData(form);
  const sf = ensureStorefront(store);
  const desc = String(fd.get('description') || '').trim();
  const announcement = String(fd.get('announcement') || '').trim();
  const promo = String(fd.get('promo') || '').trim();
  const email = String(fd.get('email') || '').trim();
  const facebook = String(fd.get('facebook') || '').trim();
  if (desc.length > 600 || announcement.length > 160 || promo.length > 160) {
    toast('Please shorten the text. Some fields are over the limit.', 'bad'); return;
  }
  if (email && !sfSafeEmail(email)) { toast('Enter a valid business email, or leave it empty.', 'bad'); return; }
  if (facebook && !sfSafeHttp(facebook)) { toast('Enter a valid Facebook link (https://facebook.com/yourstore).', 'bad'); return; }
  const sections = String(fd.get('sections') || '').split(/[\n,]+/).map(x => x.trim()).filter(Boolean);
  const clean = [];
  sections.forEach(x => {
    const v = x.slice(0, 32);
    if (!clean.some(y => y.toLowerCase() === v.toLowerCase())) clean.push(v);
  });
  if (clean.length > 8) { toast('Up to 8 product categories only. Remove some first.', 'bad'); return; }
  sf.description = desc;
  sf.announcement = announcement;
  sf.promo = promo;
  sf.email = email;
  sf.facebook = sfSafeHttp(facebook);
  sf.sections = clean;
  sf.updatedAt = new Date().toISOString();
  save(); render();
  toast('Storefront saved. Changes are live on your public page.', 'ok');
});

document.addEventListener('click', async e => {
  const t = e.target;
  if (!t || !t.closest) return;

  const copyBtn = t.closest('[data-sf-copy]');
  if (copyBtn) {
    e.preventDefault();
    const store = state.stores.find(x => x.id === copyBtn.dataset.sfCopy);
    if (!store) return;
    const ok = await copyText(sfUrl(store));
    toast(ok ? 'Storefront URL copied.' : 'Could not copy. Copy the link from the box.', ok ? 'ok' : 'bad');
    return;
  }

  const shareBtn = t.closest('[data-sf-share]');
  if (shareBtn) {
    e.preventDefault();
    const store = state.stores.find(x => x.id === shareBtn.dataset.sfShare);
    if (!store) return;
    const url = sfUrl(store);
    const title = store.name + ' · MorionMarket Storefront';
    try {
      if (navigator.share) { await navigator.share({ title, text: 'Check out ' + store.name + ' on MorionMarket', url }); return; }
    } catch (err) { if (err && err.name === 'AbortError') return; }
    const ok = await copyText(url);
    toast(ok ? 'Share link copied.' : 'Could not copy the link.', ok ? 'ok' : 'bad');
    return;
  }

  const contactBtn = t.closest('[data-sf-contact]');
  if (contactBtn) {
    e.preventDefault();
    if (typeof openContact === 'function') openContact(contactBtn.dataset.sfContact);
    return;
  }

  const reportOpen = t.closest('[data-sf-report-open]');
  if (reportOpen) {
    e.preventDefault();
    openSfReportModal(reportOpen.dataset.sfReportOpen);
    return;
  }

  const up = t.closest('[data-sf-upload]');
  if (up) {
    e.preventDefault();
    const store = state.stores.find(x => x.id === up.dataset.store);
    if (!store) { toast('Open this from your seller dashboard.', 'bad'); return; }
    if (!canEditStore(store)) { toast('You can edit only your own storefront.', 'bad'); return; }
    const what = up.dataset.sfUpload;
    initStorefrontForStore(store);
    const file = await pickImage(what === 'cover' ? 'environment' : '');
    if (!file) return;
    if (!/^image\//i.test(file.type || '')) { toast('Please choose an image file (JPG or PNG).', 'bad'); return; }
    if (file.size > 12 * 1024 * 1024) { toast('That image is over 12 MB. Choose a smaller photo.', 'bad'); return; }
    try {
      const data = await saveImage(file, {
        maxW: what === 'cover' ? 1400 : 600,
        quality: what === 'cover' ? 0.64 : 0.72,
        folder: 'storefront'
      });
      if (what === 'cover') {
        const old = store.storefront.cover;
        store.storefront.cover = data;
        store.storefront.updatedAt = new Date().toISOString();
        save();
      render();
        if (old && old !== data) dropImage(old);
        toast('Storefront cover saved.', 'ok');
      } else {
        const old = store.photo;
        store.photo = data;
        store.storefront.updatedAt = new Date().toISOString();
        save();
      render();
        if (old && old !== data) dropImage(old);
        toast('Business logo saved.', 'ok');
      }
    } catch (err) {
      toast(err.message || 'That image could not be saved (it may be too large).', 'bad');
    }
    return;
  }

  const clear = t.closest('[data-sf-clear]');
  if (clear) {
    e.preventDefault();
    const store = state.stores.find(x => x.id === clear.dataset.store);
    if (!store || !canEditStore(store)) { toast('You can edit only your own storefront.', 'bad'); return; }
    const sf = ensureStorefront(store);
    if (clear.dataset.sfClear === 'cover') {
      const old = sf.cover;
      sf.cover = ''; sf.updatedAt = new Date().toISOString();
      save();
      render();
      if (old) dropImage(old);
      toast('Cover image removed.');
    }
    return;
  }

  const act = t.closest('[data-sf-action]');
  if (act) {
    e.preventDefault();
    const store = state.stores.find(x => x.id === act.dataset.store);
    if (!store) return;
    if (!canEditStore(store)) { toast('You can edit only your own storefront.', 'bad'); return; }
    const sf = ensureStorefront(store);
    const raw = sfRawStatus(store);
    if (raw === 'suspended') { toast('This storefront is suspended by the admin. It cannot be published yet.', 'bad'); return; }
    if (act.dataset.sfAction === 'publish') {
      if (store.hidden) { toast('This store is hidden by the admin. Ask the admin to restore the store first.', 'bad'); return; }
      if (!store.ownerEmail) { toast('This store has no owner account yet, so it cannot be published.', 'bad'); return; }
      if (!String(store.name || '').trim()) { toast('Add a store name first.', 'bad'); return; }
      sf.status = 'published';
      if (!sf.publishedAt) sf.publishedAt = new Date().toISOString();
      sf.updatedAt = new Date().toISOString();
      if (typeof qrEnsure === 'function') qrEnsure(store);
      save();
      render();
      toast('Storefront published. Your public link is live.', 'ok');
    } else if (act.dataset.sfAction === 'unpublish') {
      sf.status = 'unpublished';
      sf.updatedAt = new Date().toISOString();
      save();
      render();
      toast('Storefront unpublished. The public link is now hidden; your marketplace store stays as is.');
    } else if (act.dataset.sfAction === 'draft') {
      sf.status = 'draft';
      sf.updatedAt = new Date().toISOString();
      save();
      render();
      toast('Storefront moved to draft.');
    }
    return;
  }

  const admAct = t.closest('[data-sf-adminact]');
  if (admAct) {
    if (!isAdmin()) { toast('Admin access only.', 'bad'); return; }
    e.preventDefault();
    openSfAdminAction(admAct.dataset.sfAdminact, admAct.dataset.id);
  }
});

/* ---------- admin actions ---------- */

function openSfAdminAction(act, id) {
  const u = currentUser();
  const adminEmail = u ? u.email : '';
  const today = new Date().toISOString().slice(0, 10);
  if (act === 'suspend') {
    const store = state.stores.find(x => x.id === id);
    if (!store) return;
    openModal(`<div class="modal-body">
      <h3>Suspend storefront?</h3>
      <p class="sub">${esc(store.name)} will be hidden from the public storefront. The marketplace store listing and products are not changed.</p>
      <form id="sfSuspendForm">
        <label class="field"><span>Reason (shown to the seller and recorded for audit)</span>
          <textarea name="reason" rows="3" maxlength="300" required placeholder="e.g. Reported for misleading product information"></textarea></label>
        <div class="modal-actions">
          <button class="btn line" type="button" id="sfSuspCancel">Cancel</button>
          <button class="btn bad" type="submit">Suspend storefront</button>
        </div>
      </form>
    </div>`);
    $('#sfSuspCancel')?.addEventListener('click', closeModal);
    $('#sfSuspendForm')?.addEventListener('submit', ev => {
      ev.preventDefault();
      const reason = String(new FormData(ev.target).get('reason') || '').trim();
      if (!reason) { toast('Add a reason for the suspension.', 'bad'); return; }
      const sf = ensureStorefront(store);
      sf.status = 'suspended';
      sf.suspendedReason = reason;
      sf.suspendedBy = adminEmail;
      sf.suspendedAt = today;
      sf.updatedAt = new Date().toISOString();
      save(); closeModal(); paintAdmin(); renderHeader();
      toast(store.name + ' storefront suspended.');
    });
    return;
  }
  if (act === 'restore') {
    const store = state.stores.find(x => x.id === id);
    if (!store) return;
    openConfirmModal('Restore storefront?', `Restore ${store.name} to ${store.hidden ? 'draft (the store itself is hidden)' : 'published'}?`, () => {
      const sf = ensureStorefront(store);
      sf.status = store.hidden ? 'draft' : 'published';
      sf.suspendedReason = '';
      sf.suspendedBy = '';
      sf.suspendedAt = '';
      sf.restoredBy = adminEmail;
      sf.restoredAt = today;
      sf.updatedAt = new Date().toISOString();
      save(); paintAdmin(); renderHeader();
      toast(store.name + ' storefront restored.', 'ok');
    }, 'Restore');
    return;
  }
  if (act === 'details') {
    const store = state.stores.find(x => x.id === id);
    if (!store) return;
    initStorefrontForStore(store);
    const sf = store.storefront;
    const status = sfStatus(store);
    openModal(`<div class="modal-body">
      <h3>${esc(store.name)} — storefront details</h3>
      <p class="sub">${esc(catOf(store.cat).name)} · ${esc(store.barangay)}, ${esc(store.town)}</p>
      <div class="product"><span>Status</span><b>${esc(SF_LABEL[status] || status)}${sfRawStatus(store) === 'suspended' && store.hidden ? ' · store hidden' : ''}</b></div>
      <div class="product"><span>Permanent URL</span><b><code>${esc(sfUrl(store))}</code></b></div>
      <div class="product"><span>Slug</span><b>${esc(store.slug)}</b></div>
      <div class="product"><span>Seller account</span><b>${esc(store.ownerEmail || '—')}</b></div>
      <div class="product"><span>Verified</span><b>${isVerified(store) ? 'Yes' : 'No'}</b></div>
      <div class="product"><span>Products</span><b>${(store.products || []).length} (${sfStats(store).soldOut} sold out)</b></div>
      <div class="product"><span>Sections</span><b>${esc((sf.sections || []).join(', ') || '—')}</b></div>
      <div class="product"><span>Contact</span><b>${esc([store.phone, sf.email, sf.facebook].filter(Boolean).join(' · ') || '—')}</b></div>
      <div class="product"><span>Updated</span><b>${esc(sf.updatedAt || sf.publishedAt || '—')}</b></div>
      ${sf.suspendedReason ? `<div class="product"><span>Suspended</span><b>${esc(sf.suspendedReason)} · ${esc(sf.suspendedAt || '')} · ${esc(sf.suspendedBy || '')}</b></div>` : ''}
      <p style="margin-top:10px"><b>Description</b><br>${esc(sf.description || '—')}</p>
      <p><b>Announcement</b><br>${esc(sf.announcement || '—')}</p>
      <p><b>Promotion</b><br>${esc(sf.promo || '—')}</p>
      <div class="modal-actions">
        <a class="btn line" href="#/storefront/${encodeURIComponent(store.slug)}?preview=1" target="_blank" rel="noopener">Open preview</a>
        <button class="btn" type="button" id="sfDetClose">Close</button>
      </div>
    </div>`);
    $('#sfDetClose')?.addEventListener('click', closeModal);
    return;
  }
  if (act === 'resolve' || act === 'dismiss') {
    const r = (state.storefrontReports || []).find(x => x.id === id);
    if (!r) return;
    r.status = act === 'resolve' ? 'resolved' : 'dismissed';
    r.resolvedBy = adminEmail;
    r.resolvedAt = today;
    save(); paintAdmin();
    toast('Report ' + (r.status === 'resolved' ? 'marked as reviewed.' : 'dismissed.'), 'ok');
  }
}

/* ---------- customer report ---------- */

function openSfReportModal(storeId) {
  const store = state.stores.find(x => x.id === storeId);
  if (!store) return;
  const u = currentUser();
  if (!u) {
    toast('Sign in first to report a storefront.', 'bad');
    if (typeof openAuth === 'function') openAuth('Sign in to report a storefront');
    return;
  }
  openModal(`<div class="modal-body">
    <h3>Report this storefront</h3>
    <p class="sub">${esc(store.name)} · the admin will review your report.</p>
    <form id="sfReportForm">
      <label class="field"><span>Reason</span>
        <select name="reason" required>
          <option value="">Choose a reason…</option>
          <option>Misleading or fake business information</option>
          <option>Prohibited or illegal items</option>
          <option>Wrong contact or location details</option>
          <option>Impersonation or scam concern</option>
          <option>QR code problem (wrong store, spam or tampered)</option>
          <option>Other concern</option>
        </select></label>
      <label class="field"><span>Details (optional)</span>
        <textarea name="details" rows="3" maxlength="400" placeholder="Tell the admin what you noticed."></textarea></label>
      <p class="formnote">Your email is shared only with the MorionMarket admin for this report.</p>
      <div class="modal-actions">
        <button class="btn line" type="button" id="sfRepCancel">Cancel</button>
        <button class="btn bad" type="submit">Send report</button>
      </div>
    </form>
  </div>`);
  $('#sfRepCancel')?.addEventListener('click', closeModal);
  $('#sfReportForm')?.addEventListener('submit', ev => {
    ev.preventDefault();
    const fd = new FormData(ev.target);
    const reason = String(fd.get('reason') || '').trim();
    if (!reason) { toast('Choose a reason for the report.', 'bad'); return; }
    if (!Array.isArray(state.storefrontReports)) state.storefrontReports = [];
    state.storefrontReports.push({
      id: uid('sfr'),
      storeId,
      reporterEmail: u.email,
      reason,
      details: String(fd.get('details') || '').trim(),
      status: 'open',
      createdAt: new Date().toISOString().slice(0, 10),
      resolvedBy: '',
      resolvedAt: ''
    });
    save(); closeModal();
    toast('Report sent. The admin will review it.', 'ok');
  });
}
