// MorionMarket — Verified Services Portal frontend module.
// Coexists natively with physical stores and Digital Products Portal.
// Reuses MorionMarket global helpers (esc, toast, openModal, closeModal, go, currentUser, isAdmin, openAuth)
// and MMDigital's verified in-memory session & notification center.

const MMServices = (function () {
  const PROVIDER_SUBVIEWS = new Set([
    'overview', 'services', 'add', 'approvals', 'credits',
    'portfolio', 'inquiries', 'quotes', 'reviews', 'profile', 'notifications'
  ]);

  const STATUS_LABELS = {
    pending: 'Pending',
    under_review: 'Under Review',
    approved: 'Approved',
    rejected: 'Rejected',
    additional_info_required: 'Info Required',
    suspended: 'Suspended',
    draft: 'Draft',
    submitted: 'Submitted',
    pending_review: 'Pending Review',
    revision_required: 'Revision Needed',
    published: 'Published',
    archived: 'Archived',
    new: 'New',
    replied: 'Replied',
    closed: 'Closed',
    quoted: 'Quoted',
    accepted: 'Accepted',
    declined: 'Declined',
    completed: 'Completed',
    fulfilled: 'Fulfilled',
    open: 'Open',
    reviewing: 'Reviewing',
    resolved: 'Resolved',
    dismissed: 'Dismissed'
  };

  let catalogData = null;
  let catalogState = { q: '', cat: 'all', town: 'all', mobile: false, sort: 'featured' };
  let dirState = { q: '', town: 'all', cat: 'all', mobile: false, sort: 'featured' };
  let providerTab = 'overview';
  let providerDash = null;
  let editingServiceId = null;
  let selectedCreditPkg = 5;

  let adminSubTab = 'overview';
  let adminProvFilter = 'pending_group';
  let adminSrvFilter = 'pending_group';
  let adminData = null;

  let pendingAppDocs = [];
  let pendingAppLogo = null;
  let pendingSrvImages = [];
  let activeBlobUrls = [];
  let searchDebounce = null;

  /* ---------- utilities ---------- */
  function safeUrl(u) {
    const s = String(u || '').trim();
    if (!s) return '';
    if (s.startsWith('/api/digital/media/')) return s;
    if (/^https?:\/\//i.test(s)) return s;
    return '';
  }

  function getAuthToken() {
    return typeof MMDigital === 'object' && typeof MMDigital.getToken === 'function'
      ? MMDigital.getToken() : '';
  }

  function authHeaders(extra) {
    const h = Object.assign({ 'X-Requested-With': 'MorionMarket' }, extra || {});
    const tok = getAuthToken();
    if (tok) h.Authorization = 'Bearer ' + tok;
    return h;
  }

  async function ensureSessionReady() {
    if (typeof MMDigital === 'object' && typeof MMDigital.syncSession === 'function' && !getAuthToken()) {
      await MMDigital.syncSession();
    }
  }

  async function api(url, opts) {
    const o = opts || {};
    const headers = authHeaders(o.body !== undefined ? { 'Content-Type': 'application/json' } : {});
    const res = await fetch(url, {
      method: o.method || 'GET',
      headers,
      credentials: 'same-origin',
      body: o.body !== undefined ? JSON.stringify(o.body) : undefined
    });
    const text = await res.text();
    let data = {};
    try { data = text ? JSON.parse(text) : {}; } catch (e) { data = { error: text || 'Unexpected server response.' }; }
    if (!res.ok) {
      const err = new Error(data.error || `Request failed (${res.status}).`);
      err.status = res.status;
      err.data = data;
      throw err;
    }
    return data;
  }

  function fmtDate(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return esc(String(iso).slice(0, 10));
    return d.toLocaleDateString('en-PH', { year: 'numeric', month: 'short', day: 'numeric' });
  }

  function fmtDateTime(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return esc(String(iso).slice(0, 16));
    return d.toLocaleString('en-PH', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
  }

  function fmtBytes(n) {
    const num = Number(n) || 0;
    if (num < 1024) return num + ' B';
    if (num < 1024 * 1024) return (num / 1024).toFixed(1) + ' KB';
    return (num / (1024 * 1024)).toFixed(2) + ' MB';
  }

  function statusPill(st) {
    const key = String(st || 'pending').replace(/[^a-z_]/gi, '');
    return `<span class="sv-status st-${esc(key)}">${esc(STATUS_LABELS[key] || key)}</span>`;
  }

  function verifiedSeal(large) {
    return `<span class="sv-verified${large ? ' lg' : ''}" title="Platform verification completed by MorionMarket Admin">✓ Moryo Market Verified</span>`;
  }

  function starsText(avg) {
    const r = Math.max(0, Math.min(5, Math.round(Number(avg) || 0)));
    return '★'.repeat(r) + '☆'.repeat(5 - r);
  }

  function readFileAsDataUrl(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Could not read file: ' + file.name));
      reader.readAsDataURL(file);
    });
  }

  function revokeBlobs() {
    while (activeBlobUrls.length) {
      try { URL.revokeObjectURL(activeBlobUrls.pop()); } catch (e) { /* ignore */ }
    }
  }

  async function openPrivateDocModal(docId, fileName, contentType) {
    revokeBlobs();
    openModal(`<div style="padding:12px 4px"><h3 style="margin:0 0 8px">Loading private document…</h3><p style="color:var(--muted)">Verifying access permissions securely.</p></div>`);
    try {
      const res = await fetch('/api/services/private-doc/' + encodeURIComponent(docId), {
        headers: authHeaders(),
        credentials: 'same-origin'
      });
      if (!res.ok) {
        let msg = 'Unable to open document.';
        try { const j = await res.json(); msg = j.error || msg; } catch (e) { /* ignore */ }
        throw new Error(msg);
      }
      const blob = await res.blob();
      const blobUrl = URL.createObjectURL(blob);
      activeBlobUrls.push(blobUrl);
      const ct = String(contentType || blob.type || '').toLowerCase();
      let preview = '';
      if (ct.startsWith('image/')) {
        preview = `<img class="sv-doc-preview" src="${blobUrl}" alt="${esc(fileName || 'Document')}">`;
      } else if (ct === 'application/pdf') {
        preview = `<iframe src="${blobUrl}" title="${esc(fileName || 'PDF Document')}" style="width:100%;height:68vh;border:1px solid var(--line);border-radius:8px;margin:10px 0"></iframe>`;
      } else {
        preview = `<p style="color:var(--muted);margin:14px 0">Preview is not available inline for this file format. Download it below to inspect locally.</p>`;
      }
      openModal(`
        <div>
          <h3 style="margin:0 0 4px">🔒 ${esc(fileName || 'Verification Document')}</h3>
          <p style="margin:0 0 10px;font-size:12.5px;color:var(--muted)">Private verification file — restricted to the document owner and authorized administrator.</p>
          ${preview}
          <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:10px">
            <a class="btn sm sun" href="${blobUrl}" download="${esc(fileName || 'document')}">Download file</a>
            <button class="btn sm line" type="button" id="svDocCloseBtn">Close</button>
          </div>
        </div>
      `);
      const closeBtn = document.getElementById('svDocCloseBtn');
      if (closeBtn) closeBtn.addEventListener('click', () => { revokeBlobs(); closeModal(); });
      const dlg = document.getElementById('modal');
      if (dlg) dlg.addEventListener('close', revokeBlobs, { once: true });
    } catch (err) {
      openModal(`<div><h3 style="margin:0 0 8px">Access denied</h3><p style="color:#991b1b">${esc(err.message)}</p></div>`);
    }
  }

  function openImageLightbox(url, caption) {
    const clean = safeUrl(url);
    if (!clean) return;
    openModal(`
      <div style="text-align:center">
        <img class="sv-doc-preview" src="${esc(clean)}" alt="${esc(caption || 'Service image')}">
        ${caption ? `<p style="margin:8px 0 0;font-size:13.5px;color:var(--muted)">${esc(caption)}</p>` : ''}
      </div>
    `);
  }

  function promptReasonModal(title, subtitle, placeholder, confirmText, required) {
    return new Promise(resolve => {
      openModal(`
        <form id="svReasonForm">
          <h3 style="margin:0 0 6px">${esc(title)}</h3>
          ${subtitle ? `<p style="margin:0 0 12px;font-size:13.5px;color:var(--muted)">${esc(subtitle)}</p>` : ''}
          <div class="sv-field">
            <label for="svReasonInput">${required ? 'Reason (required)' : 'Note (optional)'}</label>
            <textarea id="svReasonInput" placeholder="${esc(placeholder || '')}" ${required ? 'required minlength="4"' : ''}></textarea>
          </div>
          <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:14px">
            <button type="button" class="btn sm line" id="svReasonCancel">Cancel</button>
            <button type="submit" class="btn sm">${esc(confirmText || 'Confirm')}</button>
          </div>
        </form>
      `);
      let settled = false;
      const done = val => {
        if (settled) return;
        settled = true;
        closeModal();
        resolve(val);
      };
      const form = document.getElementById('svReasonForm');
      const cancel = document.getElementById('svReasonCancel');
      const dlg = document.getElementById('modal');
      if (cancel) cancel.addEventListener('click', () => done(null));
      if (dlg) dlg.addEventListener('close', () => done(null), { once: true });
      if (form) {
        form.addEventListener('submit', e => {
          e.preventDefault();
          const val = (document.getElementById('svReasonInput')?.value || '').trim();
          if (required && val.length < 4) { toast('Please provide at least 4 characters.', 'bad'); return; }
          done(val);
        });
      }
    });
  }

  function signInBridgeCard(heading, desc) {
    const localU = typeof currentUser === 'function' ? currentUser() : null;
    if (localU) {
      return `<section class="wrap sv-wrap">
        <div class="panel" style="max-width:540px;margin:12px auto">
          <h2 style="margin:0 0 6px">${esc(heading)}</h2>
          <p style="color:var(--muted);margin:0 0 14px">Signed in locally as <b>${esc(localU.email)}</b>. Please sign in once more to start a secure server session for Verified Services.</p>
          <div class="split-actions">
            <button class="btn" type="button" id="svBridgeSignin">Verify session &amp; sign in</button>
            <a class="btn line" href="#/services">Back to Services</a>
          </div>
        </div>
      </section>`;
    }
    return `<section class="wrap sv-wrap">
      <div class="panel" style="max-width:540px;margin:12px auto">
        <h2 style="margin:0 0 6px">${esc(heading)}</h2>
        <p style="color:var(--muted);margin:0 0 14px">${esc(desc)}</p>
        <div class="split-actions">
          <button class="btn" type="button" id="svBridgeSignin">Sign in / Create account</button>
          <a class="btn line" href="#/services">Back to Services</a>
        </div>
      </div>
    </section>`;
  }

  function wireBridgeButton() {
    const btn = document.getElementById('svBridgeSignin');
    if (btn) btn.addEventListener('click', () => {
      if (typeof openAuth === 'function') openAuth('in', 'Sign in to continue to Verified Services Portal.');
    });
  }

  function bindPrivateDocButtons(root) {
    (root || document).querySelectorAll('[data-sv-doc]').forEach(btn => {
      btn.addEventListener('click', () => {
        openPrivateDocModal(btn.dataset.svDoc, btn.dataset.svDocname, btn.dataset.svDoctype);
      });
    });
  }

  function bindLightboxButtons(root) {
    (root || document).querySelectorAll('[data-sv-zoom]').forEach(el => {
      el.addEventListener('click', () => openImageLightbox(el.dataset.svZoom, el.dataset.svCaption || ''));
    });
  }

  /* ---------- reusable cards ---------- */
  function renderServiceCard(s) {
    const img = s.images && s.images[0] ? safeUrl(s.images[0]) : '';
    const areas = (s.coverageAreas || []).slice(0, 3).join(', ') + ((s.coverageAreas || []).length > 3 ? ` +${s.coverageAreas.length - 3}` : '');
    return `<article class="sv-card">
      <a class="sv-card-media" href="#/services/item/${encodeURIComponent(s.id)}">
        ${img ? `<img src="${esc(img)}" alt="${esc(s.title)}" loading="lazy">` : `<span class="sv-card-placeholder">${esc(s.categoryIco || '🔧')}</span>`}
        ${s.featured ? '<span class="sv-card-featured">Featured</span>' : ''}
      </a>
      <div class="sv-card-body">
        <span class="sv-card-cat">${esc(s.categoryIco || '🔧')} ${esc(s.categoryName)}</span>
        <h3 class="sv-card-title"><a href="#/services/item/${encodeURIComponent(s.id)}">${esc(s.title)}</a></h3>
        <div class="sv-card-meta">
          <span>by <a href="#/services/provider/${encodeURIComponent(s.providerId)}"><b>${esc(s.providerName)}</b></a></span>
          ${s.providerVerified ? verifiedSeal(false) : ''}
        </div>
        <div class="sv-card-meta">
          <span>📍 ${esc(areas || s.municipality || s.province)}</span>
          ${s.mobileService ? '<span>· Home / Mobile service</span>' : ''}
        </div>
        <div class="sv-card-meta">
          ${s.reviewCount > 0
            ? `<span><b style="color:#b45309">${esc(starsText(s.ratingAvg))}</b> ${esc(s.ratingAvg)} (${s.reviewCount})</span>`
            : '<span>No reviews yet</span>'}
        </div>
        <div class="sv-card-price">
          <b>${esc(s.priceDisplay)}</b>
          <a class="btn sm line" href="#/services/item/${encodeURIComponent(s.id)}">View details</a>
        </div>
      </div>
    </article>`;
  }

  function renderProviderCard(p) {
    const logo = safeUrl(p.logoUrl);
    const initials = (p.displayName || 'S').slice(0, 1).toUpperCase();
    const areas = (p.coverageAreas || []).slice(0, 4).join(', ');
    return `<article class="sv-prov-card">
      <div class="sv-prov-head">
        <div class="sv-logo">${logo ? `<img src="${esc(logo)}" alt="${esc(p.displayName)}">` : esc(initials)}</div>
        <div style="min-width:0">
          <h3 style="margin:0 0 3px;font-size:15.5px;line-height:1.25"><a href="#/services/provider/${encodeURIComponent(p.id)}" style="color:inherit;text-decoration:none">${esc(p.displayName)}</a></h3>
          ${p.isVerified ? verifiedSeal(false) : ''}
        </div>
      </div>
      <p style="margin:0;font-size:13px;color:var(--muted);line-height:1.45">${esc((p.description || '').slice(0, 120))}${(p.description || '').length > 120 ? '…' : ''}</p>
      <div class="sv-card-meta">
        <span>📍 ${esc(p.municipality)}${p.province ? ', ' + esc(p.province) : ''}</span>
        ${p.mobileService ? '<span>· Mobile available</span>' : ''}
      </div>
      ${areas ? `<div style="font-size:12px;color:var(--muted)">Covers: ${esc(areas)}</div>` : ''}
      <div class="sv-card-price">
        <span style="font-size:12.5px;color:var(--muted)">
          <b>${p.stats.publishedCount}</b> ${p.stats.publishedCount === 1 ? 'service' : 'services'}
          ${p.stats.reviewCount ? ` · ★ ${p.stats.ratingAvg} (${p.stats.reviewCount})` : ''}
        </span>
        <a class="btn sm line" href="#/services/provider/${encodeURIComponent(p.id)}">View profile</a>
      </div>
    </article>`;
  }

  /* ================= 1. PUBLIC PORTAL HOME (#/services) ================= */
  async function mountHome(params) {
    const host = document.getElementById('svRoot');
    if (!host) return;
    if (params) {
      if (params.get('q') !== null) catalogState.q = params.get('q');
      if (params.get('cat')) catalogState.cat = params.get('cat');
      if (params.get('town')) catalogState.town = params.get('town');
      if (params.get('mobile') === '1') catalogState.mobile = true;
    }
    try {
      const qs = new URLSearchParams();
      if (catalogState.q.trim()) qs.set('q', catalogState.q.trim());
      if (catalogState.cat && catalogState.cat !== 'all') qs.set('cat', catalogState.cat);
      if (catalogState.town && catalogState.town !== 'all') qs.set('town', catalogState.town);
      if (catalogState.mobile) qs.set('mobile', '1');
      if (catalogState.sort) qs.set('sort', catalogState.sort);
      catalogData = await api('/api/services/catalog' + (qs.toString() ? '?' + qs.toString() : ''));
      paintHome(host, true);
    } catch (err) {
      host.innerHTML = `<section class="wrap sv-wrap"><div class="panel"><p style="color:#991b1b">${esc(err.message)}</p></div></section>`;
    }
  }

  async function refreshHomeResultsOnly() {
    const qs = new URLSearchParams();
    if (catalogState.q.trim()) qs.set('q', catalogState.q.trim());
    if (catalogState.cat && catalogState.cat !== 'all') qs.set('cat', catalogState.cat);
    if (catalogState.town && catalogState.town !== 'all') qs.set('town', catalogState.town);
    if (catalogState.mobile) qs.set('mobile', '1');
    if (catalogState.sort) qs.set('sort', catalogState.sort);
    try {
      catalogData = await api('/api/services/catalog' + (qs.toString() ? '?' + qs.toString() : ''));
      const resBox = document.getElementById('svCatalogResults');
      const meta = document.getElementById('svFilterMeta');
      if (resBox) resBox.innerHTML = renderCatalogResultsHtml();
      if (meta) meta.textContent = `${catalogData.services.length} verified ${catalogData.services.length === 1 ? 'service' : 'services'}`;
      document.querySelectorAll('.sv-cat-tile').forEach(el => {
        el.classList.toggle('on', el.dataset.svCat === catalogState.cat);
      });
    } catch (err) {
      toast(err.message, 'bad');
    }
  }

  function renderCatalogResultsHtml() {
    if (!catalogData) return '';
    const items = catalogData.services || [];
    if (!items.length) {
      const filtered = catalogState.q || catalogState.cat !== 'all' || catalogState.town !== 'all' || catalogState.mobile;
      return `<div class="sv-empty">
        <div style="font-size:34px">🛠️</div>
        <h3>${filtered ? 'No verified services match those filters' : 'No published service listings yet'}</h3>
        <p>${filtered
          ? 'Try clearing your search keyword, picking another municipality, or browsing all categories.'
          : 'MorionMarket never publishes sample or unverified technicians. Every provider and service here is reviewed by the admin first. Register free to be among the first verified local providers.'}</p>
        <div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap">
          ${filtered ? '<button class="btn sm line" type="button" id="svResetFilters">Clear all filters</button>' : ''}
          <a class="btn sm sun" href="#/services/provider">Register as a Service Provider (Free)</a>
        </div>
      </div>`;
    }
    return `<div class="sv-grid">${items.map(renderServiceCard).join('')}</div>`;
  }

  function paintHome(host) {
    const d = catalogData;
    host.innerHTML = `<section class="wrap sv-wrap">
      <div class="sv-hero">
        <div class="sv-hero-inner">
          <div>
            <span class="sv-kicker">Marinduque · Verified Services Portal</span>
            <h1>Trusted local services, reviewed before listing.</h1>
            <p class="sv-hero-lead">Find admin-verified technicians, contractors, repair specialists, and creative pros across Boac, Mogpog, Gasan, Buenavista, Torrijos, and Santa Cruz.</p>
            <div class="sv-searchbar">
              <input id="svSearchInput" type="search" placeholder="Search aircon cleaning, solar, plumbing, CCTV, electrician…" value="${esc(catalogState.q)}" aria-label="Search verified services">
              <button class="sv-search-clear" type="button" id="svSearchClear" aria-label="Clear search" ${catalogState.q ? '' : 'hidden'}>×</button>
              <button class="btn sm" type="button" id="svSearchGo">Search</button>
            </div>
            <div class="sv-hero-actions">
              <a class="btn sm sun" href="#/services/provider">Offer Services — Free Registration</a>
              <a class="btn sm line" style="background:rgba(255,255,255,.12);color:#fff;border-color:rgba(255,255,255,.32)" href="#/services/providers">Verified Providers Directory</a>
              <a class="btn sm line" style="background:rgba(255,255,255,.12);color:#fff;border-color:rgba(255,255,255,.32)" href="#/services/my">My Inquiries &amp; Quotes</a>
            </div>
          </div>
          <div class="sv-hero-card">
            <h3>Simple, fair listing rules</h3>
            <ul class="sv-hero-points">
              <li><span>✓</span><span><b>Free</b> provider registration &amp; admin verification</span></li>
              <li><span>✓</span><span><b>₱10 = 1 Service Listing</b> (5 for ₱50 · 10 for ₱100)</span></li>
              <li><span>✓</span><span><b>No monthly subscription</b> &amp; free edits forever</span></li>
              <li><span>✓</span><span>Rejected submissions release your credit back</span></li>
            </ul>
            <div class="sv-hero-stats">
              <div><b>${d.totals.services}</b><small>Live services</small></div>
              <div><b>${d.totals.providers}</b><small>Verified pros</small></div>
              <div><b>${d.totals.categories}</b><small>Categories</small></div>
            </div>
          </div>
        </div>
      </div>

      <div class="sv-filters">
        <select id="svCatSel" aria-label="Filter by category">
          <option value="all">All categories (${d.categories.length})</option>
          ${d.categories.map(c => `<option value="${esc(c.id)}" ${catalogState.cat === c.id ? 'selected' : ''}>${esc(c.ico)} ${esc(c.name)} (${c.count})</option>`).join('')}
        </select>
        <select id="svTownSel" aria-label="Filter by municipality">
          <option value="all">All municipalities</option>
          ${(d.towns || []).map(t => `<option value="${esc(t)}" ${catalogState.town === t ? 'selected' : ''}>📍 ${esc(t)}</option>`).join('')}
        </select>
        <label class="sv-check">
          <input type="checkbox" id="svMobileChk" ${catalogState.mobile ? 'checked' : ''}>
          Mobile / home service
        </label>
        <select id="svSortSel" aria-label="Sort services">
          <option value="featured" ${catalogState.sort === 'featured' ? 'selected' : ''}>Featured &amp; popular</option>
          <option value="rating" ${catalogState.sort === 'rating' ? 'selected' : ''}>Highest rated</option>
          <option value="newest" ${catalogState.sort === 'newest' ? 'selected' : ''}>Newest published</option>
          <option value="price_asc" ${catalogState.sort === 'price_asc' ? 'selected' : ''}>Price: low to high</option>
          <option value="price_desc" ${catalogState.sort === 'price_desc' ? 'selected' : ''}>Price: high to low</option>
        </select>
        <span class="sv-filters-meta" id="svFilterMeta">${d.services.length} verified ${d.services.length === 1 ? 'service' : 'services'}</span>
      </div>

      <div id="svCatalogResults">${renderCatalogResultsHtml()}</div>

      ${d.spotlightProviders && d.spotlightProviders.length ? `
        <div style="margin-top:34px">
          <div class="block-head row" style="margin-bottom:12px">
            <div><h2 style="margin:0">Verified Service Providers</h2><p style="margin:2px 0 0;color:var(--muted)">Reviewed local professionals and contractors serving Marinduque.</p></div>
            <a class="btn sm line" href="#/services/providers">Browse all (${d.totals.providers})</a>
          </div>
          <div class="sv-prov-grid">${d.spotlightProviders.map(renderProviderCard).join('')}</div>
        </div>
      ` : ''}

      <div style="margin-top:34px">
        <div class="block-head row" style="margin-bottom:12px">
          <div><h2 style="margin:0">Browse by Service Category</h2><p style="margin:2px 0 0;color:var(--muted)">Select a category to filter verified listings instantly.</p></div>
          ${catalogState.cat !== 'all' ? '<button class="btn sm line" type="button" id="svClearCatBtn">Show all categories</button>' : ''}
        </div>
        <div class="sv-cat-grid">
          ${d.categories.map(c => `<button type="button" class="sv-cat-tile ${catalogState.cat === c.id ? 'on' : ''}" data-sv-cat="${esc(c.id)}">
            <span class="sv-cat-ico">${esc(c.ico)}</span>
            <span><b>${esc(c.name)}</b><small>${c.count} ${c.count === 1 ? 'listing' : 'listings'}</small></span>
          </button>`).join('')}
        </div>
      </div>

      <p class="sv-disclosure"><strong>Verification note:</strong> ${esc(d.verificationDisclosure)}</p>
    </section>`;

    const searchInput = document.getElementById('svSearchInput');
    const clearBtn = document.getElementById('svSearchClear');
    const goBtn = document.getElementById('svSearchGo');
    const onSearchChange = immediate => {
      catalogState.q = searchInput.value;
      clearBtn.hidden = !catalogState.q;
      clearTimeout(searchDebounce);
      if (immediate) refreshHomeResultsOnly();
      else searchDebounce = setTimeout(refreshHomeResultsOnly, 180);
    };
    searchInput.addEventListener('input', () => onSearchChange(false));
    searchInput.addEventListener('keydown', e => { if (e.key === 'Enter') onSearchChange(true); });
    goBtn.addEventListener('click', () => onSearchChange(true));
    clearBtn.addEventListener('click', () => { searchInput.value = ''; onSearchChange(true); searchInput.focus(); });

    document.getElementById('svCatSel').addEventListener('change', e => { catalogState.cat = e.target.value; refreshHomeResultsOnly(); });
    document.getElementById('svTownSel').addEventListener('change', e => { catalogState.town = e.target.value; refreshHomeResultsOnly(); });
    document.getElementById('svMobileChk').addEventListener('change', e => { catalogState.mobile = e.target.checked; refreshHomeResultsOnly(); });
    document.getElementById('svSortSel').addEventListener('change', e => { catalogState.sort = e.target.value; refreshHomeResultsOnly(); });

    if (!host.dataset.svHomeBound) {
      host.dataset.svHomeBound = '1';
      host.addEventListener('click', e => {
        const tile = e.target.closest('[data-sv-cat]');
        if (tile) {
          catalogState.cat = catalogState.cat === tile.dataset.svCat ? 'all' : tile.dataset.svCat;
          const sel = document.getElementById('svCatSel');
          if (sel) sel.value = catalogState.cat;
          refreshHomeResultsOnly();
          window.scrollTo({ top: 180, behavior: 'smooth' });
          return;
        }
        if (e.target.id === 'svResetFilters' || e.target.id === 'svClearCatBtn') {
          catalogState = { q: '', cat: 'all', town: 'all', mobile: false, sort: 'featured' };
          paintHome(host);
          refreshHomeResultsOnly();
        }
      });
    }
  }

  /* ================= 2. VERIFIED PROVIDERS DIRECTORY (#/services/providers) ================= */
  async function mountDirectory() {
    const host = document.getElementById('svRoot');
    if (!host) return;
    try {
      const qs = new URLSearchParams();
      if (dirState.q.trim()) qs.set('q', dirState.q.trim());
      if (dirState.town !== 'all') qs.set('town', dirState.town);
      if (dirState.cat !== 'all') qs.set('cat', dirState.cat);
      if (dirState.mobile) qs.set('mobile', '1');
      qs.set('sort', dirState.sort);
      const data = await api('/api/services/providers?' + qs.toString());
      host.innerHTML = `<section class="wrap sv-wrap">
        <div class="block-head row" style="margin-bottom:14px">
          <div>
            <a href="#/services" style="font-size:13px;color:var(--brand)">← Back to Verified Services</a>
            <h1 style="margin:4px 0 2px">Verified Service Providers Directory</h1>
            <p style="margin:0;color:var(--muted)">Only active, admin-verified professionals and businesses appear here.</p>
          </div>
          <a class="btn sm sun" href="#/services/provider">Become a Verified Provider (Free)</a>
        </div>
        <div class="sv-filters">
          <input type="search" id="svDirQ" placeholder="Search provider name, skill, or barangay…" value="${esc(dirState.q)}" style="flex:1;min-width:200px">
          <select id="svDirTown">
            <option value="all">All municipalities</option>
            ${data.towns.map(t => `<option value="${esc(t)}" ${dirState.town === t ? 'selected' : ''}>📍 ${esc(t)}</option>`).join('')}
          </select>
          <select id="svDirCat">
            <option value="all">All categories</option>
            ${data.categories.map(c => `<option value="${esc(c.id)}" ${dirState.cat === c.id ? 'selected' : ''}>${esc(c.ico)} ${esc(c.name)}</option>`).join('')}
          </select>
          <label class="sv-check"><input type="checkbox" id="svDirMob" ${dirState.mobile ? 'checked' : ''}> Mobile service</label>
          <select id="svDirSort">
            <option value="featured" ${dirState.sort === 'featured' ? 'selected' : ''}>Featured</option>
            <option value="rating" ${dirState.sort === 'rating' ? 'selected' : ''}>Highest rated</option>
            <option value="services" ${dirState.sort === 'services' ? 'selected' : ''}>Most listings</option>
            <option value="newest" ${dirState.sort === 'newest' ? 'selected' : ''}>Recently verified</option>
          </select>
        </div>
        ${data.providers.length
          ? `<div class="sv-prov-grid">${data.providers.map(renderProviderCard).join('')}</div>`
          : `<div class="sv-empty"><div style="font-size:32px">🧭</div><h3>No verified providers found</h3><p>Approved service providers matching your search will appear here after admin verification.</p><a class="btn sm sun" href="#/services/provider">Register Free</a></div>`}
        <p class="sv-disclosure"><strong>Verification note:</strong> ${esc(data.verificationDisclosure)}</p>
      </section>`;

      const qEl = document.getElementById('svDirQ');
      qEl.addEventListener('input', () => {
        dirState.q = qEl.value;
        clearTimeout(searchDebounce);
        searchDebounce = setTimeout(mountDirectory, 220);
      });
      document.getElementById('svDirTown').addEventListener('change', e => { dirState.town = e.target.value; mountDirectory(); });
      document.getElementById('svDirCat').addEventListener('change', e => { dirState.cat = e.target.value; mountDirectory(); });
      document.getElementById('svDirMob').addEventListener('change', e => { dirState.mobile = e.target.checked; mountDirectory(); });
      document.getElementById('svDirSort').addEventListener('change', e => { dirState.sort = e.target.value; mountDirectory(); });
    } catch (err) {
      host.innerHTML = `<section class="wrap sv-wrap"><div class="panel"><p style="color:#991b1b">${esc(err.message)}</p></div></section>`;
    }
  }

  /* ================= 3. SERVICE DETAIL PAGE (#/services/item/:id) ================= */
  async function mountServiceDetail(id) {
    const host = document.getElementById('svRoot');
    if (!host) return;
    await ensureSessionReady();
    try {
      const data = await api('/api/services/items/' + encodeURIComponent(id));
      const s = data.service;
      const p = data.provider;
      const imgs = s.images && s.images.length ? s.images : [];
      const rb = data.ratingBreakdown || { total: 0, average: 0, verifiedCount: 0, counts: { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 } };
      const allPortfolio = (s.portfolio || []).concat((data.portfolio || []).map(x => ({
        title: x.title, caption: [x.location, x.completedDate, x.description].filter(Boolean).join(' · '), url: x.imageUrl
      })));

      host.innerHTML = `<section class="wrap sv-wrap">
        <div style="margin-bottom:12px;display:flex;gap:8px;align-items:center;flex-wrap:wrap;font-size:13px">
          <a href="#/services" style="color:var(--brand)">← Verified Services</a>
          <span style="color:var(--muted)">/</span>
          <span style="color:var(--muted)">${esc(s.categoryIco)} ${esc(s.categoryName)}</span>
          ${s.status && s.status !== 'published' ? statusPill(s.status) : ''}
        </div>

        <div class="sv-detail-grid">
          <div>
            <div class="sv-gallery-main" id="svMainImgWrap" ${imgs[0] ? `data-sv-zoom="${esc(imgs[0])}" data-sv-caption="${esc(s.title)}"` : ''}>
              ${imgs[0]
                ? `<img id="svMainImg" src="${esc(imgs[0])}" alt="${esc(s.title)}">`
                : `<span style="font-size:64px;opacity:.6">${esc(s.categoryIco || '🔧')}</span>`}
            </div>
            ${imgs.length > 1 ? `<div class="sv-gallery-thumbs">
              ${imgs.map((u, idx) => `<button type="button" class="sv-gallery-thumb ${idx === 0 ? 'on' : ''}" data-sv-thumb="${esc(u)}"><img src="${esc(u)}" alt="Photo ${idx + 1}"></button>`).join('')}
            </div>` : ''}

            <div class="panel" style="margin-top:16px">
              <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:6px">
                <span class="sv-card-cat">${esc(s.categoryIco)} ${esc(s.categoryName)}</span>
                ${s.providerVerified ? verifiedSeal(false) : ''}
                ${s.featured ? '<span class="sv-status st-quoted">Featured</span>' : ''}
              </div>
              <h1 style="margin:0 0 8px;font-size:clamp(22px,2.5vw,28px)">${esc(s.title)}</h1>
              <p style="white-space:pre-line;line-height:1.65;color:var(--ink);margin:0">${esc(s.description)}</p>

              <dl class="sv-spec-grid">
                <div class="sv-spec"><dt>Service Coverage</dt><dd>${esc((s.coverageAreas || []).join(', ') || s.municipality || s.province)}</dd></div>
                <div class="sv-spec"><dt>Mobile / On-site</dt><dd>${s.mobileService ? 'Available (home / site visit)' : 'Shop / drop-off only'}</dd></div>
                <div class="sv-spec"><dt>Available Schedule</dt><dd>${esc(s.schedule || 'Confirm via inquiry')}</dd></div>
                <div class="sv-spec"><dt>Contact Info</dt><dd>${esc(s.contactInfo || (p && p.contactNumber) || 'Use inquiry form')}</dd></div>
                ${s.warranty ? `<div class="sv-spec"><dt>Warranty</dt><dd>${esc(s.warranty)}</dd></div>` : ''}
                ${s.requirements ? `<div class="sv-spec"><dt>Service Requirements</dt><dd>${esc(s.requirements)}</dd></div>` : ''}
              </dl>

              ${(s.credentials || []).length ? `
                <div>
                  <strong style="font-size:13px">Relevant Credentials / Certifications</strong>
                  <ul style="margin:6px 0 0;padding-left:18px;font-size:13.5px;color:var(--ink)">
                    ${s.credentials.map(c => `<li>${esc(c)}</li>`).join('')}
                  </ul>
                </div>
              ` : ''}
            </div>

            ${allPortfolio.length ? `<div class="panel" style="margin-top:16px">
              <h2 style="margin:0 0 12px">Portfolio &amp; Previous Work</h2>
              <div class="sv-port-grid">
                ${allPortfolio.map(item => `<div class="sv-port-item">
                  ${item.url ? `<img src="${esc(item.url)}" alt="${esc(item.title || 'Work sample')}" data-sv-zoom="${esc(item.url)}" data-sv-caption="${esc(item.title || '')}">` : ''}
                  <div class="sv-port-item-body">
                    <b>${esc(item.title || 'Project sample')}</b>
                    ${item.caption ? `<p style="margin:3px 0 0;color:var(--muted)">${esc(item.caption)}</p>` : ''}
                    ${item.link ? `<a href="${esc(item.link)}" target="_blank" rel="noopener noreferrer" style="font-size:12px;color:var(--brand)">External sample ↗</a>` : ''}
                  </div>
                </div>`).join('')}
              </div>
            </div>` : ''}

            <div class="panel" style="margin-top:16px">
              <div class="block-head row" style="margin-bottom:12px">
                <div>
                  <h2 style="margin:0">Customer Reviews (${rb.total})</h2>
                  <p style="margin:2px 0 0;color:var(--muted)">
                    ${rb.total ? `<b style="color:#b45309">${esc(starsText(rb.average))} ${rb.average}/5</b> · ${rb.verifiedCount} verified client ${rb.verifiedCount === 1 ? 'review' : 'reviews'}` : 'No reviews yet. Be the first verified client to share feedback.'}
                  </p>
                </div>
              </div>
              ${rb.total ? `<div style="display:grid;gap:5px;margin-bottom:16px">
                ${[5, 4, 3, 2, 1].map(star => {
                  const cnt = rb.counts[star] || 0;
                  const pct = rb.total ? Math.round((cnt / rb.total) * 100) : 0;
                  return `<div class="sv-rbar-row"><span>${star} ★</span><div class="sv-rbar-track"><div class="sv-rbar-fill" style="width:${pct}%"></div></div><span>${cnt}</span></div>`;
                }).join('')}
              </div>` : ''}

              ${!data.isOwner && s.status === 'published' ? `
                <form id="svReviewForm" style="background:#faf6f0;padding:14px;border-radius:10px;margin-bottom:16px">
                  <b style="display:block;margin-bottom:8px">Write a review ${data.canReviewVerified ? '<span class="sv-verified-client">✓ Eligible for Verified Client badge</span>' : ''}</b>
                  <div class="sv-form-grid">
                    <div class="sv-field">
                      <label for="svRevRating">Rating</label>
                      <select id="svRevRating">
                        <option value="5">5 — Excellent</option>
                        <option value="4">4 — Good</option>
                        <option value="3">3 — Satisfactory</option>
                        <option value="2">2 — Needs improvement</option>
                        <option value="1">1 — Poor</option>
                      </select>
                    </div>
                    <div class="sv-field full">
                      <label for="svRevComment">Your experience</label>
                      <textarea id="svRevComment" required minlength="6" placeholder="Share punctuality, quality of work, and pricing transparency…"></textarea>
                    </div>
                  </div>
                  <button class="btn sm" type="submit" style="margin-top:10px">Submit review</button>
                </form>
              ` : ''}

              <div class="sv-row-list">
                ${(data.reviews || []).map(r => `<div class="sv-row" style="align-items:flex-start">
                  <div class="sv-row-info">
                    <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
                      <b>${esc(r.reviewerName)}</b>
                      <span style="color:#b45309;font-size:13px">${esc(starsText(r.rating))}</span>
                      ${r.verifiedClient ? '<span class="sv-verified-client">✓ Verified Client</span>' : ''}
                      <small style="color:var(--muted);margin-left:auto">${fmtDate(r.createdAt)}</small>
                    </div>
                    <p style="color:var(--ink);margin-top:5px">${esc(r.comment)}</p>
                  </div>
                </div>`).join('')}
              </div>
            </div>
          </div>

          <aside class="sv-sticky">
            <div class="panel">
              <small style="text-transform:uppercase;letter-spacing:.05em;font-weight:700;color:var(--muted)">Service Rate</small>
              <div style="font-size:26px;font-weight:800;color:var(--brand);margin:4px 0 6px;font-variant-numeric:tabular-nums">${esc(s.priceDisplay)}</div>
              <p style="margin:0 0 14px;font-size:12.5px;color:var(--muted)">Coordinate payment directly with the verified provider after agreeing on scope. MorionMarket does not process online service payments.</p>
              ${s.status === 'published' && !data.isOwner ? `
                <div style="display:grid;gap:8px">
                  <button class="btn" type="button" id="svOpenQuoteBtn">Request a Quotation</button>
                  <button class="btn sun" type="button" id="svOpenInqBtn">Contact Provider / Inquire</button>
                </div>
              ` : data.isOwner ? `<a class="btn line" href="#/services/provider/services" style="width:100%;text-align:center">Manage in Provider Dashboard</a>` : ''}
            </div>

            ${p ? `<div class="panel" style="margin-top:14px">
              <div class="sv-prov-head">
                <div class="sv-logo">${safeUrl(p.logoUrl) ? `<img src="${esc(safeUrl(p.logoUrl))}" alt="${esc(p.displayName)}">` : esc((p.displayName || 'S').slice(0, 1).toUpperCase())}</div>
                <div>
                  <h3 style="margin:0 0 3px;font-size:16px">${esc(p.displayName)}</h3>
                  ${p.isVerified ? verifiedSeal(false) : ''}
                </div>
              </div>
              <p style="font-size:13px;color:var(--muted);margin:10px 0 8px">📍 ${esc([p.barangay, p.municipality, p.province].filter(Boolean).join(', '))}${p.yearsExperience ? ` · ${p.yearsExperience} yrs experience` : ''}</p>
              <p style="font-size:12.5px;color:var(--muted);margin:0 0 10px">Verified since ${fmtDate(p.verifiedAt)} · ${p.stats.publishedCount} live ${p.stats.publishedCount === 1 ? 'service' : 'services'}</p>
              <a class="btn sm line" href="#/services/provider/${encodeURIComponent(p.id)}" style="width:100%;text-align:center">View Provider Profile</a>
              <p class="sv-disclosure">${esc(data.verificationDisclosure)}</p>
            </div>` : ''}

            ${!data.isOwner ? `<div style="text-align:center;margin-top:10px">
              <button class="link" type="button" id="svReportBtn" style="font-size:12.5px;color:var(--muted)">⚑ Report suspicious listing or complaint</button>
            </div>` : ''}
          </aside>
        </div>

        ${data.otherServices && data.otherServices.length ? `
          <div style="margin-top:30px">
            <h2 style="margin:0 0 12px">More services from ${esc(p ? p.displayName : 'this provider')}</h2>
            <div class="sv-grid">${data.otherServices.map(renderServiceCard).join('')}</div>
          </div>
        ` : ''}
      </section>`;

      bindLightboxButtons(host);
      host.querySelectorAll('[data-sv-thumb]').forEach(btn => {
        btn.addEventListener('click', () => {
          const mainImg = document.getElementById('svMainImg');
          const wrap = document.getElementById('svMainImgWrap');
          if (mainImg) mainImg.src = btn.dataset.svThumb;
          if (wrap) wrap.dataset.svZoom = btn.dataset.svThumb;
          host.querySelectorAll('[data-sv-thumb]').forEach(b => b.classList.toggle('on', b === btn));
        });
      });

      const inqBtn = document.getElementById('svOpenInqBtn');
      if (inqBtn && p) inqBtn.addEventListener('click', () => openInquiryModal(p, s));
      const quoteBtn = document.getElementById('svOpenQuoteBtn');
      if (quoteBtn && p) quoteBtn.addEventListener('click', () => openQuoteModal(p, s));
      const rptBtn = document.getElementById('svReportBtn');
      if (rptBtn) rptBtn.addEventListener('click', () => openReportModal('service', s.id, s.title));

      const revForm = document.getElementById('svReviewForm');
      if (revForm) {
        revForm.addEventListener('submit', async e => {
          e.preventDefault();
          if (!getAuthToken()) { openAuth('in', 'Sign in to leave a review.'); return; }
          try {
            await api('/api/services/reviews', {
              method: 'POST',
              body: {
                serviceId: s.id,
                rating: Number(document.getElementById('svRevRating').value),
                comment: document.getElementById('svRevComment').value.trim()
              }
            });
            toast('Review published!', 'ok');
            mountServiceDetail(id);
          } catch (err) { toast(err.message, 'bad'); }
        });
      }
    } catch (err) {
      host.innerHTML = `<section class="wrap sv-wrap"><div class="panel"><h2>Service unavailable</h2><p style="color:var(--muted)">${esc(err.message)}</p><a class="btn sm line" href="#/services">Back to Services</a></div></section>`;
    }
  }

  function openInquiryModal(provider, service) {
    if (!getAuthToken()) { openAuth('in', 'Sign in to contact this verified provider.'); return; }
    openModal(`
      <form id="svInqForm">
        <h3 style="margin:0 0 4px">Contact ${esc(provider.displayName)}</h3>
        <p style="margin:0 0 12px;font-size:13px;color:var(--muted)">${service ? 'Regarding: ' + esc(service.title) : 'General service inquiry'}</p>
        <div class="sv-form-grid">
          <div class="sv-field"><label>Contact Number</label><input id="svInqPhone" placeholder="09XX XXX XXXX" required></div>
          <div class="sv-field"><label>Your Town / Barangay</label><input id="svInqLoc" placeholder="e.g. Poblacion, Boac" required></div>
          <div class="sv-field full"><label>Preferred Date (optional)</label><input id="svInqDate" type="date"></div>
          <div class="sv-field full"><label>Message</label><textarea id="svInqMsg" required minlength="8" placeholder="Ask about availability, inclusions, or inspection…"></textarea></div>
        </div>
        <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:14px">
          <button type="button" class="btn sm line" id="svInqCancel">Cancel</button>
          <button type="submit" class="btn sm">Send Inquiry</button>
        </div>
      </form>
    `);
    document.getElementById('svInqCancel').addEventListener('click', closeModal);
    document.getElementById('svInqForm').addEventListener('submit', async e => {
      e.preventDefault();
      try {
        await api('/api/services/inquiries', {
          method: 'POST',
          body: {
            providerId: provider.id,
            serviceId: service ? service.id : null,
            contactNumber: document.getElementById('svInqPhone').value.trim(),
            location: document.getElementById('svInqLoc').value.trim(),
            preferredDate: document.getElementById('svInqDate').value,
            message: document.getElementById('svInqMsg').value.trim()
          }
        });
        closeModal();
        toast('Inquiry sent! Track replies in My Inquiries & Quotes.', 'ok');
      } catch (err) { toast(err.message, 'bad'); }
    });
  }

  function openQuoteModal(provider, service) {
    if (!getAuthToken()) { openAuth('in', 'Sign in to request a quotation.'); return; }
    const towns = (typeof TOWNS !== 'undefined' && Array.isArray(TOWNS) ? TOWNS : ['Boac', 'Mogpog', 'Gasan', 'Buenavista', 'Torrijos', 'Santa Cruz']);
    openModal(`
      <form id="svQuoteForm">
        <h3 style="margin:0 0 4px">Request Quotation</h3>
        <p style="margin:0 0 12px;font-size:13px;color:var(--muted)">${esc(provider.displayName)}${service ? ' · ' + esc(service.title) : ''}</p>
        <div class="sv-form-grid">
          <div class="sv-field">
            <label>Municipality</label>
            <select id="svQMuni" required>${towns.map(t => `<option value="${esc(t)}">${esc(t)}</option>`).join('')}<option value="Other">Other</option></select>
          </div>
          <div class="sv-field"><label>Barangay</label><input id="svQBrgy" placeholder="Barangay name"></div>
          <div class="sv-field"><label>Contact Number</label><input id="svQPhone" placeholder="09XX XXX XXXX" required></div>
          <div class="sv-field"><label>Target Schedule</label><input id="svQSched" placeholder="e.g. This weekend"></div>
          <div class="sv-field full"><label>Estimated Budget (optional)</label><input id="svQBudget" placeholder="e.g. ₱2,000 – ₱4,000"></div>
          <div class="sv-field full"><label>Project / Job Details</label><textarea id="svQDetails" required minlength="10" placeholder="Describe the units, area size, issue, or materials needed…"></textarea></div>
        </div>
        <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:14px">
          <button type="button" class="btn sm line" id="svQCancel">Cancel</button>
          <button type="submit" class="btn sm">Submit Quote Request</button>
        </div>
      </form>
    `);
    document.getElementById('svQCancel').addEventListener('click', closeModal);
    document.getElementById('svQuoteForm').addEventListener('submit', async e => {
      e.preventDefault();
      try {
        await api('/api/services/quotes', {
          method: 'POST',
          body: {
            providerId: provider.id,
            serviceId: service ? service.id : null,
            municipality: document.getElementById('svQMuni').value,
            barangay: document.getElementById('svQBrgy').value.trim(),
            contactNumber: document.getElementById('svQPhone').value.trim(),
            preferredSchedule: document.getElementById('svQSched').value.trim(),
            budgetNote: document.getElementById('svQBudget').value.trim(),
            projectDetails: document.getElementById('svQDetails').value.trim()
          }
        });
        closeModal();
        toast('Quotation request submitted! Check My Inquiries & Quotes for updates.', 'ok');
      } catch (err) { toast(err.message, 'bad'); }
    });
  }

  function openReportModal(targetType, targetId, targetTitle) {
    if (!getAuthToken()) { openAuth('in', 'Sign in to submit a report.'); return; }
    openModal(`
      <form id="svRptForm">
        <h3 style="margin:0 0 4px">Report Listing or Provider</h3>
        <p style="margin:0 0 12px;font-size:13px;color:var(--muted)">Target: ${esc(targetTitle || targetId)}</p>
        <div class="sv-form-grid">
          <div class="sv-field full">
            <label>Reason</label>
            <select id="svRptReason">
              <option>Misleading pricing or service details</option>
              <option>Suspected fraudulent or impersonated identity</option>
              <option>Unprofessional conduct or service complaint</option>
              <option>Duplicate or spam listing</option>
              <option>Prohibited or unsafe service</option>
            </select>
          </div>
          <div class="sv-field full"><label>Details</label><textarea id="svRptDetails" required minlength="8" placeholder="Describe what happened so our admin team can investigate…"></textarea></div>
        </div>
        <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:14px">
          <button type="button" class="btn sm line" id="svRptCancel">Cancel</button>
          <button type="submit" class="btn sm">Submit Report</button>
        </div>
      </form>
    `);
    document.getElementById('svRptCancel').addEventListener('click', closeModal);
    document.getElementById('svRptForm').addEventListener('submit', async e => {
      e.preventDefault();
      try {
        await api('/api/services/reports', {
          method: 'POST',
          body: {
            targetType,
            targetId,
            targetTitle,
            reason: document.getElementById('svRptReason').value,
            details: document.getElementById('svRptDetails').value.trim()
          }
        });
        closeModal();
        toast('Report submitted to the admin moderation team.', 'ok');
      } catch (err) { toast(err.message, 'bad'); }
    });
  }

  /* ================= 4. PUBLIC PROVIDER STOREFRONT (#/services/provider/:id) ================= */
  async function mountProviderStorefront(id) {
    const host = document.getElementById('svRoot');
    if (!host) return;
    await ensureSessionReady();
    try {
      const data = await api('/api/services/providers/' + encodeURIComponent(id));
      const p = data.provider;
      const rb = data.ratingBreakdown;
      host.innerHTML = `<section class="wrap sv-wrap">
        <a href="#/services/providers" style="font-size:13px;color:var(--brand);display:inline-block;margin-bottom:10px">← Verified Providers Directory</a>
        <div class="sv-banner">${safeUrl(p.bannerUrl) ? `<img src="${esc(safeUrl(p.bannerUrl))}" alt="${esc(p.displayName)} banner">` : ''}</div>
        <div class="panel" style="padding-top:20px;position:relative">
          <div style="display:flex;flex-wrap:wrap;gap:16px;align-items:flex-end">
            <div class="sv-logo lg" style="background:#fff;box-shadow:0 4px 14px rgba(0,0,0,.12)">
              ${safeUrl(p.logoUrl) ? `<img src="${esc(safeUrl(p.logoUrl))}" alt="${esc(p.displayName)}">` : esc((p.displayName || 'S').slice(0, 1).toUpperCase())}
            </div>
            <div style="flex:1;min-width:220px">
              <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center">
                <h1 style="margin:0;font-size:clamp(22px,2.5vw,28px)">${esc(p.displayName)}</h1>
                ${p.isVerified ? verifiedSeal(true) : ''}
              </div>
              <p style="margin:4px 0 0;color:var(--muted);font-size:13.5px">
                📍 ${esc([p.barangay, p.municipality, p.province].filter(Boolean).join(', '))}
                ${p.mobileService ? ' · Mobile / Home Service Available' : ''}
                ${p.yearsExperience ? ` · ${p.yearsExperience} yrs experience` : ''}
                · Verified ${fmtDate(p.verifiedAt)}
              </p>
            </div>
            <div class="split-actions">
              <button class="btn sm" type="button" id="svProfQuote">Request Quote</button>
              <button class="btn sm sun" type="button" id="svProfInq">Contact Provider</button>
              <button class="btn sm line" type="button" id="svProfReport">Report</button>
            </div>
          </div>
          <p style="margin:14px 0 0;line-height:1.6;white-space:pre-line">${esc(p.description)}</p>
          <dl class="sv-spec-grid">
            <div class="sv-spec"><dt>Service Coverage Areas</dt><dd>${esc((p.coverageAreas || []).join(', ') || p.municipality)}</dd></div>
            <div class="sv-spec"><dt>Contact Number</dt><dd>${esc(p.contactNumber || 'Use inquiry form')}</dd></div>
            <div class="sv-spec"><dt>Rating</dt><dd>${rb.total ? `★ ${rb.average}/5 (${rb.total} reviews)` : 'No reviews yet'}</dd></div>
            <div class="sv-spec"><dt>Account Type</dt><dd style="text-transform:capitalize">${esc(p.accountType || 'individual')}</dd></div>
          </dl>
          ${(p.credentials || []).length ? `<div><strong style="font-size:13px">Credentials &amp; Certifications:</strong> ${esc(p.credentials.join(' · '))}</div>` : ''}
          <p class="sv-disclosure">${esc(data.verificationDisclosure)}</p>
        </div>

        <h2 style="margin:24px 0 12px">Published Services (${data.services.length})</h2>
        ${data.services.length
          ? `<div class="sv-grid">${data.services.map(renderServiceCard).join('')}</div>`
          : '<div class="panel"><p style="color:var(--muted);margin:0">This verified provider has not published any services yet.</p></div>'}

        ${data.portfolio && data.portfolio.length ? `
          <h2 style="margin:26px 0 12px">Portfolio (${data.portfolio.length})</h2>
          <div class="sv-port-grid">
            ${data.portfolio.map(item => `<div class="sv-port-item">
              <img src="${esc(safeUrl(item.imageUrl))}" alt="${esc(item.title)}" data-sv-zoom="${esc(safeUrl(item.imageUrl))}" data-sv-caption="${esc(item.title)}">
              <div class="sv-port-item-body">
                <b>${esc(item.title)}</b>
                <p style="margin:3px 0 0;color:var(--muted)">${esc([item.location, item.completedDate].filter(Boolean).join(' · '))}</p>
                ${item.description ? `<p style="margin:3px 0 0">${esc(item.description)}</p>` : ''}
              </div>
            </div>`).join('')}
          </div>
        ` : ''}

        <div class="panel" style="margin-top:26px">
          <h2 style="margin:0 0 10px">Client Reviews (${rb.total})</h2>
          ${data.reviews.length ? `<div class="sv-row-list">
            ${data.reviews.map(r => `<div class="sv-row">
              <div class="sv-row-info">
                <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
                  <b>${esc(r.reviewerName)}</b>
                  <span style="color:#b45309">${esc(starsText(r.rating))}</span>
                  ${r.verifiedClient ? '<span class="sv-verified-client">✓ Verified Client</span>' : ''}
                  <small style="color:var(--muted)">on ${esc(r.serviceTitle)} · ${fmtDate(r.createdAt)}</small>
                </div>
                <p style="color:var(--ink);margin-top:4px">${esc(r.comment)}</p>
              </div>
            </div>`).join('')}
          </div>` : '<p style="color:var(--muted);margin:0">No customer reviews yet.</p>'}
        </div>
      </section>`;

      bindLightboxButtons(host);
      document.getElementById('svProfInq').addEventListener('click', () => openInquiryModal(p, null));
      document.getElementById('svProfQuote').addEventListener('click', () => openQuoteModal(p, null));
      document.getElementById('svProfReport').addEventListener('click', () => openReportModal('provider', p.id, p.displayName));
    } catch (err) {
      host.innerHTML = `<section class="wrap sv-wrap"><div class="panel"><h2>Provider not found</h2><p style="color:var(--muted)">${esc(err.message)}</p><a class="btn sm line" href="#/services">Back to Services</a></div></section>`;
    }
  }

  /* ================= 5. CUSTOMER INQUIRIES & QUOTES (#/services/my) ================= */
  async function mountCustomerMy() {
    const host = document.getElementById('svRoot');
    if (!host) return;
    await ensureSessionReady();
    if (!getAuthToken()) {
      host.innerHTML = signInBridgeCard('My Service Inquiries & Quotes', 'Sign in to view inquiries and quotation requests you sent to verified local service providers.');
      wireBridgeButton();
      return;
    }
    try {
      const data = await api('/api/services/my');
      host.innerHTML = `<section class="wrap sv-wrap">
        <div class="block-head row" style="margin-bottom:14px">
          <div>
            <a href="#/services" style="font-size:13px;color:var(--brand)">← Verified Services</a>
            <h1 style="margin:4px 0 0">My Service Inquiries &amp; Quotes</h1>
          </div>
          <div class="split-actions">
            <a class="btn sm sun" href="#/services/provider">${data.providerStatus ? 'Provider Dashboard' : 'Register as Provider (Free)'}</a>
          </div>
        </div>
        <div class="panel" style="margin-bottom:16px">
          <h2 style="margin:0 0 10px">Quotation Requests (${data.quotes.length})</h2>
          ${data.quotes.length ? `<div class="sv-row-list">${data.quotes.map(q => `<div class="sv-row" style="align-items:flex-start">
            <div class="sv-row-info">
              <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
                <b>${esc(q.serviceTitle)}</b>
                <span style="font-size:12.5px;color:var(--muted)">to ${esc(q.providerName)}</span>
                ${statusPill(q.status)}
                ${q.quotedDisplay ? `<b style="color:var(--brand)">Estimate: ${esc(q.quotedDisplay)}</b>` : ''}
                <small style="color:var(--muted);margin-left:auto">${fmtDateTime(q.createdAt)}</small>
              </div>
              <p>📍 ${esc([q.barangay, q.municipality].filter(Boolean).join(', '))}${q.preferredSchedule ? ' · Schedule: ' + esc(q.preferredSchedule) : ''}</p>
              <p style="color:var(--ink)">${esc(q.projectDetails)}</p>
              ${q.providerNote ? `<p style="background:#ecfdf5;color:#065f46;padding:8px 10px;border-radius:8px;margin-top:6px"><b>Provider response:</b> ${esc(q.providerNote)}</p>` : ''}
            </div>
          </div>`).join('')}</div>` : '<p style="color:var(--muted);margin:0">No quotation requests sent yet.</p>'}
        </div>
        <div class="panel">
          <h2 style="margin:0 0 10px">Inquiries (${data.inquiries.length})</h2>
          ${data.inquiries.length ? `<div class="sv-row-list">${data.inquiries.map(i => `<div class="sv-row" style="align-items:flex-start">
            <div class="sv-row-info">
              <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
                <b>${esc(i.serviceTitle)}</b>
                <span style="font-size:12.5px;color:var(--muted)">to ${esc(i.providerName)}</span>
                ${statusPill(i.status)}
                <small style="color:var(--muted);margin-left:auto">${fmtDateTime(i.createdAt)}</small>
              </div>
              <p style="color:var(--ink)">${esc(i.message)}</p>
              ${i.providerReply ? `<p style="background:#ecfdf5;color:#065f46;padding:8px 10px;border-radius:8px;margin-top:6px"><b>Provider reply:</b> ${esc(i.providerReply)}</p>` : ''}
            </div>
          </div>`).join('')}</div>` : '<p style="color:var(--muted);margin:0">No inquiries sent yet.</p>'}
        </div>
      </section>`;
    } catch (err) {
      host.innerHTML = `<section class="wrap sv-wrap"><div class="panel"><p style="color:#991b1b">${esc(err.message)}</p></div></section>`;
    }
  }

  /* ================= 6. PROVIDER REGISTRATION & DASHBOARD (#/services/provider) ================= */
  async function mountProviderDashboard(sub) {
    const host = document.getElementById('svRoot');
    if (!host) return;
    if (sub && PROVIDER_SUBVIEWS.has(sub)) providerTab = sub;
    await ensureSessionReady();
    if (!getAuthToken()) {
      host.innerHTML = signInBridgeCard('Service Provider Registration & Dashboard', 'Sign in to register for FREE as a local service provider or manage your verified service listings.');
      wireBridgeButton();
      return;
    }
    try {
      providerDash = await api('/api/services/provider/dashboard');
      paintProviderDashboard(host);
    } catch (err) {
      if (err.status === 401) {
        host.innerHTML = signInBridgeCard('Verify your session', err.message);
        wireBridgeButton();
        return;
      }
      host.innerHTML = `<section class="wrap sv-wrap"><div class="panel"><p style="color:#991b1b">${esc(err.message)}</p></div></section>`;
    }
  }

  function renderProviderApplicationForm(existing) {
    const towns = providerDash.towns || ['Boac', 'Mogpog', 'Gasan', 'Buenavista', 'Torrijos', 'Santa Cruz'];
    const selectedTowns = new Set(existing && existing.coverageAreas ? existing.coverageAreas : []);
    return `<section class="wrap sv-wrap">
      <div style="margin-bottom:12px"><a href="#/services" style="font-size:13px;color:var(--brand)">← Back to Verified Services</a></div>
      <div class="panel" style="max-width:780px;margin:0 auto">
        <span class="sv-kicker" style="color:var(--brand)">Free Registration · Free Admin Verification</span>
        <h1 style="margin:2px 0 6px">${existing ? 'Update & Resubmit Provider Application' : 'Register as a Service Provider'}</h1>
        <p style="margin:0 0 14px;color:var(--muted)">Registration and verification are <strong>100% FREE</strong>. Submitting this form does not automatically grant verified status—every applicant is reviewed by our admin team. Once approved, each new service listing uses <strong>1 credit (₱10)</strong> with no monthly subscription.</p>

        ${existing && existing.reviewReason ? `<div style="background:#ffedd5;color:#9a3412;padding:12px 14px;border-radius:10px;margin-bottom:14px;font-size:13.5px">
          <b>Admin feedback (${esc(STATUS_LABELS[existing.status] || existing.status)}):</b> ${esc(existing.reviewReason)}
        </div>` : ''}

        <form id="svApplyForm">
          <div class="sv-form-grid">
            <div class="sv-field"><label>Full Name *</label><input id="svAppName" required minlength="3" value="${esc(existing?.fullName || providerDash.user.name || '')}"></div>
            <div class="sv-field"><label>Business Name (if applicable)</label><input id="svAppBiz" value="${esc(existing?.businessName || '')}" placeholder="Optional trade or shop name"></div>
            <div class="sv-field">
              <label>Account Type</label>
              <select id="svAppType">
                ${['individual', 'professional', 'contractor', 'business'].map(t => `<option value="${t}" ${existing?.accountType === t ? 'selected' : ''}>${t[0].toUpperCase() + t.slice(1)}</option>`).join('')}
              </select>
            </div>
            <div class="sv-field"><label>Contact Number *</label><input id="svAppPhone" required minlength="7" value="${esc(existing?.contactNumber || '')}" placeholder="09XX XXX XXXX"></div>
            <div class="sv-field"><label>Email Address (from account)</label><input value="${esc(providerDash.user.email)}" disabled></div>
            <div class="sv-field"><label>Years of Experience</label><input id="svAppExp" type="number" min="0" max="80" value="${esc(existing?.yearsExperience ?? 0)}"></div>
            <div class="sv-field full"><label>Business / Service Description *</label><textarea id="svAppDesc" required minlength="20" placeholder="Describe your trade, experience, tools, and types of projects you handle…">${esc(existing?.description || '')}</textarea></div>
            <div class="sv-field"><label>Province *</label><input id="svAppProv" required value="${esc(existing?.province || 'Marinduque')}"></div>
            <div class="sv-field">
              <label>Municipality *</label>
              <select id="svAppMuni" required>
                <option value="">Select municipality…</option>
                ${towns.map(t => `<option value="${esc(t)}" ${existing?.municipality === t ? 'selected' : ''}>${esc(t)}</option>`).join('')}
                <option value="Other" ${existing?.municipality && !towns.includes(existing.municipality) ? 'selected' : ''}>Other</option>
              </select>
            </div>
            <div class="sv-field"><label>Barangay</label><input id="svAppBrgy" value="${esc(existing?.barangay || '')}" placeholder="Real barangay name"></div>
            <div class="sv-field"><label>Street / Landmark (optional)</label><input id="svAppAddr" value="${esc(existing?.addressDetail || '')}"></div>
            <div class="sv-field full">
              <label>Service Coverage Areas *</label>
              <div class="sv-town-checks">
                ${towns.map(t => `<label class="sv-check"><input type="checkbox" name="svAppCov" value="${esc(t)}" ${selectedTowns.has(t) ? 'checked' : ''}> ${esc(t)}</label>`).join('')}
              </div>
              <label class="sv-check" style="margin-top:8px"><input type="checkbox" id="svAppMobile" ${existing?.mobileService ? 'checked' : ''}> I offer mobile / home / on-site service</label>
            </div>
            <div class="sv-field full">
              <label>Relevant Professional Credentials (comma or line separated)</label>
              <textarea id="svAppCreds" style="min-height:66px" placeholder="e.g. TESDA RAC Servicing NC II, Registered Master Electrician, DTI Business Name">${esc((existing?.credentials || []).join('\n'))}</textarea>
            </div>
            <div class="sv-field">
              <label>Profile Image or Business Logo (JPG/PNG/WEBP)</label>
              <input type="file" id="svAppLogoFile" accept="image/jpeg,image/png,image/webp">
              <small id="svAppLogoHint">${existing?.logoUrl ? 'Current logo kept unless replaced.' : 'Optional, max 5 MB.'}</small>
            </div>
            <div class="sv-field">
              <label>Supporting Verification Documents * (Private)</label>
              <input type="file" id="svAppDocFile" accept=".pdf,.jpg,.jpeg,.png,.webp,.docx" multiple>
              <small>Attach valid ID, DTI/Mayor's permit, TESDA cert, or proof of work (PDF/JPG/PNG/WEBP/DOCX, max 10 MB each). Stored privately—admin &amp; owner only.</small>
            </div>
            <div class="sv-field full">
              <div class="sv-upload-chips" id="svAppDocChips"></div>
              ${existing && (existing.supportingDocs || []).length ? `<div style="margin-top:8px;font-size:12.5px;color:var(--muted)">Already on file: ${existing.supportingDocs.map(d => `<button type="button" class="link" data-sv-doc="${esc(d.id)}" data-sv-docname="${esc(d.fileName)}" data-sv-doctype="${esc(d.contentType)}">🔒 ${esc(d.fileName)}</button>`).join(' · ')}</div>` : ''}
            </div>
          </div>
          <p class="sv-disclosure" style="margin-top:14px">${esc(providerDash.verificationDisclosure)}</p>
          <div style="display:flex;gap:10px;justify-content:flex-end;margin-top:16px">
            <a class="btn line" href="#/services">Cancel</a>
            <button class="btn sun" type="submit" id="svAppSubmitBtn">${existing ? 'Resubmit for Free Verification' : 'Submit Free Application'}</button>
          </div>
        </form>
      </div>
    </section>`;
  }

  function wireApplicationForm(host) {
    pendingAppDocs = [];
    pendingAppLogo = null;
    bindPrivateDocButtons(host);
    const renderChips = () => {
      const box = document.getElementById('svAppDocChips');
      if (!box) return;
      box.innerHTML = pendingAppDocs.map((d, i) => `<span class="sv-upload-chip">🔒 ${esc(d.fileName)} <button type="button" data-rm-doc="${i}" aria-label="Remove">×</button></span>`).join('');
      box.querySelectorAll('[data-rm-doc]').forEach(b => b.addEventListener('click', () => {
        pendingAppDocs.splice(Number(b.dataset.rmDoc), 1);
        renderChips();
      }));
    };
    document.getElementById('svAppLogoFile').addEventListener('change', async e => {
      const f = e.target.files?.[0];
      if (!f) return;
      if (f.size > 5 * 1024 * 1024) { toast('Logo exceeds 5 MB limit.', 'bad'); e.target.value = ''; return; }
      pendingAppLogo = { fileName: f.name, dataUrl: await readFileAsDataUrl(f) };
      document.getElementById('svAppLogoHint').textContent = 'Selected: ' + f.name;
    });
    document.getElementById('svAppDocFile').addEventListener('change', async e => {
      for (const f of Array.from(e.target.files || [])) {
        if (pendingAppDocs.length >= 6) { toast('Up to 6 supporting documents allowed.', 'bad'); break; }
        if (f.size > 10 * 1024 * 1024) { toast(`${f.name} exceeds 10 MB.`, 'bad'); continue; }
        pendingAppDocs.push({ fileName: f.name, label: 'Supporting Document', dataUrl: await readFileAsDataUrl(f) });
      }
      e.target.value = '';
      renderChips();
    });
    document.getElementById('svApplyForm').addEventListener('submit', async e => {
      e.preventDefault();
      const btn = document.getElementById('svAppSubmitBtn');
      const cov = Array.from(host.querySelectorAll('input[name="svAppCov"]:checked')).map(c => c.value);
      const muni = document.getElementById('svAppMuni').value;
      if (!cov.length && muni) cov.push(muni);
      btn.disabled = true;
      btn.textContent = 'Submitting securely…';
      try {
        await api('/api/services/provider/apply', {
          method: 'POST',
          body: {
            fullName: document.getElementById('svAppName').value.trim(),
            businessName: document.getElementById('svAppBiz').value.trim(),
            accountType: document.getElementById('svAppType').value,
            contactNumber: document.getElementById('svAppPhone').value.trim(),
            yearsExperience: Number(document.getElementById('svAppExp').value) || 0,
            description: document.getElementById('svAppDesc').value.trim(),
            province: document.getElementById('svAppProv').value.trim(),
            municipality: muni,
            barangay: document.getElementById('svAppBrgy').value.trim(),
            addressDetail: document.getElementById('svAppAddr').value.trim(),
            coverageAreas: cov,
            mobileService: document.getElementById('svAppMobile').checked,
            credentials: document.getElementById('svAppCreds').value,
            logoUpload: pendingAppLogo,
            supportingDocs: pendingAppDocs
          }
        });
        toast('Application submitted for free admin verification!', 'ok');
        if (typeof MMDigital === 'object') MMDigital.refreshNotificationCount();
        mountProviderDashboard('overview');
      } catch (err) {
        toast(err.message, 'bad');
        btn.disabled = false;
        btn.textContent = 'Submit Free Application';
      }
    });
  }

  function renderProviderPendingStatus(p) {
    return `<section class="wrap sv-wrap">
      <div style="margin-bottom:12px"><a href="#/services" style="font-size:13px;color:var(--brand)">← Back to Verified Services</a></div>
      <div class="panel" style="max-width:720px;margin:0 auto">
        <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-bottom:8px">
          <h1 style="margin:0">${esc(p.businessName || p.fullName)}</h1>
          ${statusPill(p.status)}
        </div>
        ${p.status === 'suspended'
          ? `<p style="color:#991b1b">Your service provider account is currently suspended. Your verified badge and public listings are hidden from customers.</p>
             ${p.reviewReason ? `<p style="background:#fee2e2;color:#991b1b;padding:10px 12px;border-radius:8px"><b>Reason:</b> ${esc(p.reviewReason)}</p>` : ''}`
          : `<p style="color:var(--muted)">Your free service provider verification application is currently <b>${esc(STATUS_LABELS[p.status] || p.status)}</b>. You will receive a notification as soon as the admin completes review. Only approved providers can create public service listings.</p>`}

        <h3 style="margin:18px 0 6px;font-size:15px">Private Supporting Documents (${(p.supportingDocs || []).length})</h3>
        <div class="sv-upload-chips">
          ${(p.supportingDocs || []).map(d => `<button type="button" class="btn sm line" data-sv-doc="${esc(d.id)}" data-sv-docname="${esc(d.fileName)}" data-sv-doctype="${esc(d.contentType)}">🔒 ${esc(d.fileName)} (${fmtBytes(d.sizeBytes)})</button>`).join('')}
        </div>

        <h3 style="margin:18px 0 6px;font-size:15px">Verification History</h3>
        <ul class="sv-history">
          ${(p.history || []).map(h => `<li>${statusPill(h.status)} <small style="color:var(--muted)">${fmtDateTime(h.at)}</small><div>${esc(h.note || '')}</div></li>`).join('')}
        </ul>
        <p class="sv-disclosure" style="margin-top:14px">${esc(providerDash.verificationDisclosure)}</p>
      </div>
    </section>`;
  }

  function paintProviderDashboard(host) {
    const p = providerDash.provider;
    if (!p || p.status === 'rejected' || p.status === 'additional_info_required') {
      host.innerHTML = renderProviderApplicationForm(p);
      wireApplicationForm(host);
      return;
    }
    if (p.status !== 'approved') {
      host.innerHTML = renderProviderPendingStatus(p);
      bindPrivateDocButtons(host);
      return;
    }

    const c = providerDash.credits;
    const newInq = providerDash.inquiries.filter(i => i.status === 'new').length;
    const pendQuotes = providerDash.quotes.filter(q => q.status === 'pending').length;

    const tabs = [
      ['overview', 'Overview'],
      ['services', `My Services (${providerDash.services.length})`],
      ['add', editingServiceId ? 'Edit Service' : '+ Add New Service'],
      ['approvals', 'Approval Status'],
      ['credits', `Listing Credits (${c.available})`],
      ['portfolio', `Portfolio (${providerDash.portfolio.length})`],
      ['inquiries', `Inquiries${newInq ? ` (${newInq})` : ''}`],
      ['quotes', `Quotes${pendQuotes ? ` (${pendQuotes})` : ''}`],
      ['reviews', `Reviews (${providerDash.reviews.length})`],
      ['profile', 'Business Profile'],
      ['notifications', 'Notifications']
    ];

    host.innerHTML = `<section class="wrap sv-wrap">
      <div class="block-head row" style="margin-bottom:14px">
        <div>
          <a href="#/services" style="font-size:13px;color:var(--brand)">← Verified Services Portal</a>
          <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-top:4px">
            <h1 style="margin:0">${esc(p.businessName || p.fullName)}</h1>
            ${verifiedSeal(false)}
          </div>
          <p style="margin:2px 0 0;color:var(--muted);font-size:13px">Service Provider Dashboard · 📍 ${esc(p.municipality)}, ${esc(p.province)}</p>
        </div>
        <div class="split-actions">
          <a class="btn sm line" href="#/services/provider/${encodeURIComponent(p.id)}">View Public Profile</a>
          <button class="btn sm sun" type="button" id="svQuickAddBtn">+ Add New Service</button>
        </div>
      </div>

      <div class="sv-subnav">
        ${tabs.map(([key, label]) => `<button type="button" class="sv-subtab ${providerTab === key ? 'on' : ''}" data-ptab="${key}">${esc(label)}</button>`).join('')}
      </div>

      <div id="svProviderBody"></div>
    </section>`;

    document.getElementById('svQuickAddBtn').addEventListener('click', () => {
      editingServiceId = null;
      providerTab = 'add';
      paintProviderDashboard(host);
    });
    host.querySelectorAll('[data-ptab]').forEach(btn => {
      btn.addEventListener('click', () => {
        const next = btn.dataset.ptab;
        if (next === 'notifications') {
          if (typeof MMDigital === 'object') MMDigital.openNotificationsModal();
          return;
        }
        if (next !== 'add') editingServiceId = null;
        providerTab = next;
        paintProviderDashboard(host);
      });
    });

    const body = document.getElementById('svProviderBody');
    if (providerTab === 'overview') paintProviderOverview(body, host);
    else if (providerTab === 'services') paintProviderServices(body, host);
    else if (providerTab === 'add') paintProviderServiceForm(body, host);
    else if (providerTab === 'approvals') paintProviderApprovals(body, host);
    else if (providerTab === 'credits') paintProviderCredits(body, host);
    else if (providerTab === 'portfolio') paintProviderPortfolio(body, host);
    else if (providerTab === 'inquiries') paintProviderInquiries(body, host);
    else if (providerTab === 'quotes') paintProviderQuotes(body, host);
    else if (providerTab === 'reviews') paintProviderReviews(body);
    else if (providerTab === 'profile') paintProviderProfile(body, host);
  }

  function paintProviderOverview(body, host) {
    const c = providerDash.credits;
    const st = providerDash.stats;
    const pendingSrv = providerDash.services.filter(s => ['pending_review', 'submitted', 'revision_required'].includes(s.status)).length;
    body.innerHTML = `
      <div class="sv-kpis">
        <div class="sv-kpi accent"><b>${c.available}</b><small>Available credits (₱${c.available * 10} value)</small></div>
        <div class="sv-kpi"><b>${c.reserved}</b><small>Reserved (pending review)</small></div>
        <div class="sv-kpi"><b>${c.used}</b><small>Used credits</small></div>
        <div class="sv-kpi"><b>${st.publishedCount}</b><small>Published services</small></div>
        <div class="sv-kpi"><b>${pendingSrv}</b><small>In review / revision</small></div>
        <div class="sv-kpi"><b>${providerDash.inquiries.length}</b><small>Customer inquiries</small></div>
        <div class="sv-kpi"><b>${providerDash.quotes.length}</b><small>Quote requests</small></div>
        <div class="sv-kpi"><b>${st.reviewCount ? `★ ${st.ratingAvg}` : '—'}</b><small>${st.reviewCount} reviews</small></div>
      </div>
      <div class="admin-grid">
        <div class="panel">
          <h2 style="margin:0 0 8px">Quick Actions</h2>
          <p style="margin:0 0 12px;color:var(--muted);font-size:13.5px">Each new service listing reserves <b>1 credit (₱10)</b> on submission. Edits to existing listings are always free, and there is no monthly subscription.</p>
          <div class="split-actions">
            <button class="btn sm" type="button" data-go-ptab="add">Create Service Listing</button>
            <button class="btn sm sun" type="button" data-go-ptab="credits">Request Listing Credits</button>
            <button class="btn sm line" type="button" data-go-ptab="portfolio">Upload Portfolio Work</button>
            <button class="btn sm line" type="button" data-go-ptab="profile">Edit Business Profile</button>
          </div>
          <p class="sv-disclosure" style="margin-top:14px">${esc(providerDash.verificationDisclosure)}</p>
        </div>
        <div class="panel">
          <h2 style="margin:0 0 8px">Recent Leads</h2>
          ${providerDash.quotes.slice(0, 3).map(q => `<div class="sv-row" style="margin-bottom:8px">
            <div class="sv-row-info"><b>Quote: ${esc(q.serviceTitle)}</b><p>${esc(q.customerName)} · ${esc(q.municipality)} · ${fmtDate(q.createdAt)}</p></div>
            ${statusPill(q.status)}
          </div>`).join('')}
          ${providerDash.inquiries.slice(0, 3).map(i => `<div class="sv-row" style="margin-bottom:8px">
            <div class="sv-row-info"><b>Inquiry: ${esc(i.serviceTitle)}</b><p>${esc(i.customerName)} · ${fmtDate(i.createdAt)}</p></div>
            ${statusPill(i.status)}
          </div>`).join('')}
          ${!providerDash.quotes.length && !providerDash.inquiries.length ? '<p style="color:var(--muted);margin:0">No inquiries or quotation requests yet.</p>' : ''}
        </div>
      </div>`;
    body.querySelectorAll('[data-go-ptab]').forEach(b => b.addEventListener('click', () => {
      providerTab = b.dataset.goPtab;
      paintProviderDashboard(host);
    }));
  }

  function paintProviderServices(body, host) {
    const list = providerDash.services;
    body.innerHTML = `<div class="panel">
      <div class="block-head row" style="margin-bottom:12px">
        <div><h2 style="margin:0">My Services (${list.length})</h2><p style="margin:2px 0 0;color:var(--muted)">Editing any existing listing is free and does not consume another credit.</p></div>
        <button class="btn sm sun" type="button" id="svAddFromList">+ Add New Service</button>
      </div>
      ${list.length ? `<div class="sv-row-list">${list.map(s => `<div class="sv-row">
        <div class="sv-row-thumb">${s.images && s.images[0] ? `<img src="${esc(safeUrl(s.images[0]))}" alt="">` : esc(s.categoryIco || '🔧')}</div>
        <div class="sv-row-info">
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
            <b>${esc(s.title)}</b>
            ${statusPill(s.status)}
            <small style="color:var(--muted)">Credit: ${esc(s.creditState || 'none')}</small>
          </div>
          <p>${esc(s.categoryName)} · <b>${esc(s.priceDisplay)}</b> · Covers: ${esc((s.coverageAreas || []).join(', '))}</p>
          ${s.reviewReason ? `<p style="color:#9a3412"><b>Admin note:</b> ${esc(s.reviewReason)}</p>` : ''}
        </div>
        <div class="sv-row-acts">
          ${s.status === 'published' ? `<a class="btn sm line" href="#/services/item/${encodeURIComponent(s.id)}">View Live</a>` : ''}
          ${s.status !== 'archived' ? `<button class="btn sm line" type="button" data-sv-edit="${esc(s.id)}">Edit (Free)</button>` : ''}
          ${['draft', 'rejected', 'revision_required'].includes(s.status) ? `<button class="btn sm sun" type="button" data-sv-submit="${esc(s.id)}">${s.creditState === 'reserved' ? 'Resubmit (Held Credit)' : 'Submit (1 Credit)'}</button>` : ''}
          ${s.status !== 'archived' ? `<button class="btn sm line" type="button" data-sv-arch="${esc(s.id)}">Archive</button>` : ''}
        </div>
      </div>`).join('')}</div>` : '<p style="color:var(--muted)">You haven’t created a service listing yet.</p>'}
    </div>`;

    document.getElementById('svAddFromList').addEventListener('click', () => {
      editingServiceId = null;
      providerTab = 'add';
      paintProviderDashboard(host);
    });
    body.querySelectorAll('[data-sv-edit]').forEach(b => b.addEventListener('click', () => {
      editingServiceId = b.dataset.svEdit;
      providerTab = 'add';
      paintProviderDashboard(host);
    }));
    body.querySelectorAll('[data-sv-submit]').forEach(b => b.addEventListener('click', async () => {
      try {
        await api('/api/services/provider/services/' + encodeURIComponent(b.dataset.svSubmit), {
          method: 'PATCH', body: { action: 'submit' }
        });
        toast('Submitted for admin approval!', 'ok');
        mountProviderDashboard('approvals');
      } catch (err) { toast(err.message, 'bad'); }
    }));
    body.querySelectorAll('[data-sv-arch]').forEach(b => b.addEventListener('click', async () => {
      const ok = await promptReasonModal('Archive service listing?', 'If this listing currently has a reserved credit pending review, archiving will return that credit to your available balance.', 'Optional note', 'Archive listing', false);
      if (ok === null) return;
      try {
        await api('/api/services/provider/services/' + encodeURIComponent(b.dataset.svArch), {
          method: 'PATCH', body: { action: 'archive' }
        });
        toast('Service archived.', 'ok');
        mountProviderDashboard('services');
      } catch (err) { toast(err.message, 'bad'); }
    }));
  }

  function paintProviderServiceForm(body, host) {
    const existing = editingServiceId ? providerDash.services.find(s => s.id === editingServiceId) : null;
    const p = providerDash.provider;
    const towns = providerDash.towns || ['Boac', 'Mogpog', 'Gasan', 'Buenavista', 'Torrijos', 'Santa Cruz'];
    const covSet = new Set(existing?.coverageAreas?.length ? existing.coverageAreas : (p.coverageAreas || []));
    pendingSrvImages = (existing?.images || []).map(u => ({ url: u, fileName: 'Existing photo' }));
    const pType = existing?.priceType || 'fixed';

    body.innerHTML = `<div class="panel">
      <h2 style="margin:0 0 4px">${existing ? 'Edit Service Listing (Free — No Extra Credit)' : 'Add New Service Listing'}</h2>
      <p style="margin:0 0 14px;color:var(--muted);font-size:13.5px">Available credits: <b>${providerDash.credits.available}</b> (₱10 = 1 listing). Saving as draft is free; submitting reserves 1 credit until published. Rejected listings return the credit.</p>
      <form id="svListingForm">
        <div class="sv-form-grid">
          <div class="sv-field"><label>Service Title *</label><input id="svFTitle" required minlength="4" value="${esc(existing?.title || '')}" placeholder="e.g. Split-Type Aircon Deep Cleaning"></div>
          <div class="sv-field">
            <label>Service Category *</label>
            <select id="svFCat" required>
              ${providerDash.categories.map(c => `<option value="${esc(c.id)}" ${existing?.categoryId === c.id ? 'selected' : ''}>${esc(c.ico)} ${esc(c.name)}</option>`).join('')}
            </select>
          </div>
          <div class="sv-field full"><label>Detailed Description *</label><textarea id="svFDesc" required minlength="20" placeholder="Include scope of work, inclusions, tools/materials, and turnaround time…">${esc(existing?.description || '')}</textarea></div>
          <div class="sv-field">
            <label>Pricing Format</label>
            <select id="svFPType">
              <option value="fixed" ${pType === 'fixed' ? 'selected' : ''}>Fixed price (₱)</option>
              <option value="starting" ${pType === 'starting' ? 'selected' : ''}>Starting at (₱)</option>
              <option value="range" ${pType === 'range' ? 'selected' : ''}>Price range (₱ min – max)</option>
              <option value="negotiable" ${pType === 'negotiable' ? 'selected' : ''}>Request quote / negotiable</option>
            </select>
          </div>
          <div class="sv-field" id="svFPMinWrap">
            <label id="svFPMinLbl">${pType === 'range' ? 'Minimum Price (₱)' : 'Price (₱)'}</label>
            <input id="svFPMin" type="number" min="0" step="1" value="${esc(existing?.priceMin ?? '')}">
          </div>
          <div class="sv-field" id="svFPMaxWrap" ${pType === 'range' ? '' : 'hidden'}>
            <label>Maximum Price (₱)</label>
            <input id="svFPMax" type="number" min="0" step="1" value="${esc(existing?.priceMax ?? '')}">
          </div>
          <div class="sv-field"><label>Available Schedule</label><input id="svFSched" value="${esc(existing?.schedule || '')}" placeholder="e.g. Mon–Sat, 8:00 AM – 5:00 PM"></div>
          <div class="sv-field"><label>Contact Information</label><input id="svFContact" value="${esc(existing?.contactInfo || p.contactNumber || '')}" placeholder="Phone number or preferred contact"></div>
          <div class="sv-field"><label>Warranty Information (optional)</label><input id="svFWarranty" value="${esc(existing?.warranty || '')}" placeholder="e.g. 30-day workmanship warranty"></div>
          <div class="sv-field full"><label>Service Requirements (optional)</label><input id="svFReq" value="${esc(existing?.requirements || '')}" placeholder="e.g. Access to water outlet and power supply"></div>
          <div class="sv-field full"><label>Relevant Certifications / Credentials (comma or line separated)</label><input id="svFCreds" value="${esc((existing?.credentials || []).join(', '))}" placeholder="e.g. TESDA NC II Certified"></div>
          <div class="sv-field full">
            <label>Service Coverage Areas *</label>
            <div class="sv-town-checks">
              ${towns.map(t => `<label class="sv-check"><input type="checkbox" name="svFCov" value="${esc(t)}" ${covSet.has(t) ? 'checked' : ''}> ${esc(t)}</label>`).join('')}
            </div>
            <label class="sv-check" style="margin-top:8px"><input type="checkbox" id="svFMob" ${(existing ? existing.mobileService : p.mobileService) ? 'checked' : ''}> Available for mobile / home / on-site visits</label>
          </div>
          <div class="sv-field full">
            <label>Service Photos (up to 8 images — JPG, PNG, WEBP, max 5 MB each)</label>
            <input type="file" id="svFImgs" accept="image/jpeg,image/png,image/webp" multiple>
            <div class="sv-upload-chips" id="svFImgChips"></div>
          </div>
        </div>
        <div style="display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap;margin-top:16px">
          <button type="button" class="btn line" id="svFCancel">Cancel</button>
          <button type="button" class="btn line" id="svFSaveDraft">${existing ? 'Save Changes (Free)' : 'Save as Draft (Free)'}</button>
          ${!existing || ['draft', 'rejected', 'revision_required'].includes(existing.status)
            ? `<button type="submit" class="btn sun" id="svFSubmitBtn">${existing && existing.creditState === 'reserved' ? 'Save & Resubmit (Uses Held Credit)' : 'Save & Submit for Approval (1 Credit)'}</button>`
            : ''}
        </div>
      </form>
    </div>`;

    const paintImgChips = () => {
      const box = document.getElementById('svFImgChips');
      box.innerHTML = pendingSrvImages.map((img, idx) => `<span class="sv-upload-chip">
        <img src="${esc(img.dataUrl || safeUrl(img.url))}" alt="">
        <span>${esc(img.fileName || `Photo ${idx + 1}`)}</span>
        <button type="button" data-rm-img="${idx}">×</button>
      </span>`).join('');
      box.querySelectorAll('[data-rm-img]').forEach(b => b.addEventListener('click', () => {
        pendingSrvImages.splice(Number(b.dataset.rmImg), 1);
        paintImgChips();
      }));
    };
    paintImgChips();

    const pTypeSel = document.getElementById('svFPType');
    const syncPriceUi = () => {
      const v = pTypeSel.value;
      document.getElementById('svFPMinWrap').hidden = v === 'negotiable';
      document.getElementById('svFPMaxWrap').hidden = v !== 'range';
      document.getElementById('svFPMinLbl').textContent = v === 'range' ? 'Minimum Price (₱)' : (v === 'starting' ? 'Starting Price (₱)' : 'Price (₱)');
    };
    pTypeSel.addEventListener('change', syncPriceUi);
    syncPriceUi();

    document.getElementById('svFImgs').addEventListener('change', async e => {
      for (const f of Array.from(e.target.files || [])) {
        if (pendingSrvImages.length >= 8) { toast('Maximum 8 service images allowed.', 'bad'); break; }
        if (f.size > 5 * 1024 * 1024) { toast(`${f.name} exceeds 5 MB.`, 'bad'); continue; }
        pendingSrvImages.push({ fileName: f.name, dataUrl: await readFileAsDataUrl(f) });
      }
      e.target.value = '';
      paintImgChips();
    });

    const saveListing = async submitForReview => {
      const cov = Array.from(body.querySelectorAll('input[name="svFCov"]:checked')).map(c => c.value);
      const payload = {
        title: document.getElementById('svFTitle').value.trim(),
        categoryId: document.getElementById('svFCat').value,
        description: document.getElementById('svFDesc').value.trim(),
        priceType: pTypeSel.value,
        priceMin: Number(document.getElementById('svFPMin').value) || 0,
        priceMax: Number(document.getElementById('svFPMax').value) || 0,
        schedule: document.getElementById('svFSched').value.trim(),
        contactInfo: document.getElementById('svFContact').value.trim(),
        warranty: document.getElementById('svFWarranty').value.trim(),
        requirements: document.getElementById('svFReq').value.trim(),
        credentials: document.getElementById('svFCreds').value,
        coverageAreas: cov,
        mobileService: document.getElementById('svFMob').checked,
        images: pendingSrvImages
      };
      try {
        if (existing) {
          payload.action = submitForReview ? 'submit' : 'save';
          await api('/api/services/provider/services/' + encodeURIComponent(existing.id), { method: 'PATCH', body: payload });
        } else {
          payload.submitForReview = submitForReview;
          await api('/api/services/provider/services', { method: 'POST', body: payload });
        }
        editingServiceId = null;
        toast(submitForReview ? 'Service submitted for admin approval!' : 'Service saved!', 'ok');
        mountProviderDashboard(submitForReview ? 'approvals' : 'services');
      } catch (err) { toast(err.message, 'bad'); }
    };

    document.getElementById('svFCancel').addEventListener('click', () => {
      editingServiceId = null;
      providerTab = 'services';
      paintProviderDashboard(host);
    });
    document.getElementById('svFSaveDraft').addEventListener('click', () => saveListing(false));
    document.getElementById('svListingForm').addEventListener('submit', e => {
      e.preventDefault();
      saveListing(true);
    });
  }

  function paintProviderApprovals(body, host) {
    const list = providerDash.services;
    body.innerHTML = `<div class="panel">
      <h2 style="margin:0 0 10px">Service Approval Status Pipeline</h2>
      ${list.length ? `<div class="sv-row-list">${list.map(s => `<div class="sv-row" style="align-items:flex-start">
        <div class="sv-row-info">
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
            <b>${esc(s.title)}</b>
            ${statusPill(s.status)}
            <small style="color:var(--muted)">Credit state: <b>${esc(s.creditState || 'none')}</b> · Updated ${fmtDateTime(s.updatedAt)}</small>
          </div>
          ${s.reviewReason ? `<p style="color:#9a3412;margin-top:4px"><b>Admin feedback:</b> ${esc(s.reviewReason)}</p>` : ''}
          <ul class="sv-history">
            ${(s.history || []).slice(0, 4).map(h => `<li>${statusPill(h.status)} <small style="color:var(--muted)">${fmtDateTime(h.at)}</small> — ${esc(h.note || '')}</li>`).join('')}
          </ul>
        </div>
        ${['revision_required', 'rejected'].includes(s.status) ? `<div class="sv-row-acts"><button class="btn sm sun" type="button" data-fix-srv="${esc(s.id)}">Edit &amp; Resubmit</button></div>` : ''}
      </div>`).join('')}</div>` : '<p style="color:var(--muted)">No submissions yet.</p>'}
    </div>`;
    body.querySelectorAll('[data-fix-srv]').forEach(b => b.addEventListener('click', () => {
      editingServiceId = b.dataset.fixSrv;
      providerTab = 'add';
      paintProviderDashboard(host);
    }));
  }

  function paintProviderCredits(body) {
    const c = providerDash.credits;
    const pkgs = providerDash.creditPackages || [];
    body.innerHTML = `
      <div class="sv-kpis">
        <div class="sv-kpi accent"><b>${c.available}</b><small>Available credits</small></div>
        <div class="sv-kpi"><b>${c.reserved}</b><small>Reserved (pending)</small></div>
        <div class="sv-kpi"><b>${c.used}</b><small>Consumed (published)</small></div>
        <div class="sv-kpi"><b>${c.totalGranted}</b><small>Total credits granted</small></div>
      </div>

      <div class="panel" style="margin-bottom:16px">
        <h2 style="margin:0 0 4px">Request Service Listing Credits (₱10 = 1 Listing)</h2>
        <p style="margin:0 0 10px;color:var(--muted);font-size:13.5px">No monthly subscription and no online payment gateway. Select a credit package below to send a manual allocation request to the MorionMarket admin.</p>
        <div class="sv-pkg-grid">
          ${pkgs.map(pk => `<button type="button" class="sv-pkg ${selectedCreditPkg === pk.credits ? 'on' : ''}" data-spkg="${pk.credits}">
            <small>${esc(pk.tag)}</small>
            <b>₱${pk.amount}</b>
            <span>${pk.credits} ${pk.credits === 1 ? 'listing' : 'listings'}</span>
          </button>`).join('')}
        </div>
        <form id="svCredReqForm" class="sv-form-grid" style="margin-top:10px">
          <div class="sv-field"><label>Reference # (optional)</label><input id="svCrRef" placeholder="If coordinating manually with admin"></div>
          <div class="sv-field"><label>Note to admin (optional)</label><input id="svCrNote" placeholder="e.g. Adding 5 aircon services"></div>
          <div class="full"><button class="btn sm sun" type="submit" id="svCrBtn">Request ${selectedCreditPkg} Credit${selectedCreditPkg === 1 ? '' : 's'} (₱${selectedCreditPkg * 10})</button></div>
        </form>
      </div>

      ${providerDash.creditRequests.length ? `<div class="panel" style="margin-bottom:16px">
        <h3 style="margin:0 0 10px">My Credit Requests</h3>
        <div class="sv-row-list">
          ${providerDash.creditRequests.map(r => `<div class="sv-row">
            <div class="sv-row-info"><b>${r.credits} credit${r.credits === 1 ? '' : 's'} (₱${r.amountPhp})</b> <small style="color:var(--muted)">${fmtDateTime(r.createdAt)}</small>
              <p>${r.referenceNo ? 'Ref: ' + esc(r.referenceNo) + ' · ' : ''}${esc(r.note || r.adminNote || 'Manual admin allocation request')}</p></div>
            ${statusPill(r.status)}
          </div>`).join('')}
        </div>
      </div>` : ''}

      <div class="panel">
        <h3 style="margin:0 0 10px">Listing Credit Transaction History</h3>
        ${providerDash.creditTransactions.length ? `<div class="sv-table-wrap"><table class="sv-table">
          <thead><tr><th>Date</th><th>Type</th><th>Change</th><th>Value</th><th>Balance (Avail / Res / Used)</th><th>Reason</th></tr></thead>
          <tbody>${providerDash.creditTransactions.map(t => `<tr>
            <td>${fmtDateTime(t.createdAt)}</td>
            <td style="text-transform:capitalize"><b>${esc(t.type)}</b></td>
            <td>${t.credits > 0 ? '+' + t.credits : t.credits}</td>
            <td>₱${t.phpValue || 0}</td>
            <td>${t.balanceAvailable} / ${t.balanceReserved} / ${t.balanceUsed}</td>
            <td>${esc(t.reason)}${t.referenceNo ? ` <small>(Ref: ${esc(t.referenceNo)})</small>` : ''}</td>
          </tr>`).join('')}</tbody>
        </table></div>` : '<p style="color:var(--muted);margin:0">No credit transactions recorded yet.</p>'}
      </div>`;

    body.querySelectorAll('[data-spkg]').forEach(b => b.addEventListener('click', () => {
      selectedCreditPkg = Number(b.dataset.spkg) || 5;
      paintProviderCredits(body);
    }));
    document.getElementById('svCredReqForm').addEventListener('submit', async e => {
      e.preventDefault();
      try {
        await api('/api/services/provider/credit-request', {
          method: 'POST',
          body: {
            credits: selectedCreditPkg,
            referenceNo: document.getElementById('svCrRef').value.trim(),
            note: document.getElementById('svCrNote').value.trim()
          }
        });
        toast('Credit request sent to admin for manual allocation.', 'ok');
        mountProviderDashboard('credits');
      } catch (err) { toast(err.message, 'bad'); }
    });
  }

  function paintProviderPortfolio(body) {
    let pendingPhoto = null;
    body.innerHTML = `<div class="panel" style="margin-bottom:16px">
      <h2 style="margin:0 0 8px">Add Portfolio Project</h2>
      <form id="svPortForm" class="sv-form-grid">
        <div class="sv-field"><label>Project Title *</label><input id="svPtTitle" required placeholder="e.g. 5kW Hybrid Solar Setup"></div>
        <div class="sv-field"><label>Location</label><input id="svPtLoc" placeholder="e.g. Gasan, Marinduque"></div>
        <div class="sv-field"><label>Completion Date</label><input id="svPtDate" placeholder="e.g. Jan 2026"></div>
        <div class="sv-field"><label>Photo * (JPG/PNG/WEBP)</label><input type="file" id="svPtFile" accept="image/jpeg,image/png,image/webp" required></div>
        <div class="sv-field full"><label>Short Caption</label><input id="svPtDesc" placeholder="Brief summary of completed work"></div>
        <div class="full"><button class="btn sm sun" type="submit">Add to Portfolio</button></div>
      </form>
    </div>
    <div class="panel">
      <h2 style="margin:0 0 12px">Published Portfolio (${providerDash.portfolio.length})</h2>
      ${providerDash.portfolio.length ? `<div class="sv-port-grid">${providerDash.portfolio.map(item => `<div class="sv-port-item">
        <img src="${esc(safeUrl(item.imageUrl))}" alt="${esc(item.title)}" data-sv-zoom="${esc(safeUrl(item.imageUrl))}" data-sv-caption="${esc(item.title)}">
        <div class="sv-port-item-body">
          <b>${esc(item.title)}</b>
          <p style="margin:2px 0 6px;color:var(--muted)">${esc([item.location, item.completedDate].filter(Boolean).join(' · '))}</p>
          <button class="btn sm line" type="button" data-del-port="${esc(item.id)}">Remove</button>
        </div>
      </div>`).join('')}</div>` : '<p style="color:var(--muted);margin:0">Showcase photos of your completed local projects to build trust.</p>'}
    </div>`;

    bindLightboxButtons(body);
    document.getElementById('svPtFile').addEventListener('change', async e => {
      const f = e.target.files?.[0];
      if (!f) return;
      if (f.size > 5 * 1024 * 1024) { toast('Image exceeds 5 MB.', 'bad'); e.target.value = ''; return; }
      pendingPhoto = { fileName: f.name, dataUrl: await readFileAsDataUrl(f) };
    });
    document.getElementById('svPortForm').addEventListener('submit', async e => {
      e.preventDefault();
      if (!pendingPhoto) { toast('Please select a photo.', 'bad'); return; }
      try {
        await api('/api/services/provider/portfolio', {
          method: 'POST',
          body: {
            title: document.getElementById('svPtTitle').value.trim(),
            location: document.getElementById('svPtLoc').value.trim(),
            completedDate: document.getElementById('svPtDate').value.trim(),
            description: document.getElementById('svPtDesc').value.trim(),
            image: pendingPhoto
          }
        });
        toast('Portfolio project added!', 'ok');
        mountProviderDashboard('portfolio');
      } catch (err) { toast(err.message, 'bad'); }
    });
    body.querySelectorAll('[data-del-port]').forEach(b => b.addEventListener('click', async () => {
      try {
        await api('/api/services/provider/portfolio/' + encodeURIComponent(b.dataset.delPort), { method: 'DELETE' });
        toast('Portfolio item removed.', 'ok');
        mountProviderDashboard('portfolio');
      } catch (err) { toast(err.message, 'bad'); }
    }));
  }

  function paintProviderInquiries(body) {
    const list = providerDash.inquiries;
    body.innerHTML = `<div class="panel">
      <h2 style="margin:0 0 12px">Customer Inquiries (${list.length})</h2>
      ${list.length ? `<div class="sv-row-list">${list.map(i => `<div class="sv-row" style="align-items:flex-start">
        <div class="sv-row-info">
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
            <b>${esc(i.customerName)}</b>
            ${statusPill(i.status)}
            <small style="color:var(--muted)">re: ${esc(i.serviceTitle)} · ${fmtDateTime(i.createdAt)}</small>
          </div>
          <p>📞 ${esc(i.contactNumber || '—')} · 📍 ${esc(i.location || '—')}${i.preferredDate ? ' · Date: ' + esc(i.preferredDate) : ''}</p>
          <p style="color:var(--ink)">${esc(i.message)}</p>
          ${i.providerReply ? `<p style="background:#ecfdf5;color:#065f46;padding:7px 10px;border-radius:7px;margin-top:6px"><b>Your reply:</b> ${esc(i.providerReply)}</p>` : ''}
        </div>
        <div class="sv-row-acts">
          <button class="btn sm sun" type="button" data-reply-inq="${esc(i.id)}">${i.providerReply ? 'Update Reply' : 'Reply'}</button>
          ${i.status !== 'closed' ? `<button class="btn sm line" type="button" data-close-inq="${esc(i.id)}">Close</button>` : ''}
        </div>
      </div>`).join('')}</div>` : '<p style="color:var(--muted);margin:0">No customer inquiries yet.</p>'}
    </div>`;

    body.querySelectorAll('[data-reply-inq]').forEach(b => b.addEventListener('click', async () => {
      const msg = await promptReasonModal('Reply to inquiry', 'The customer will see your reply in My Inquiries & Quotes and receive a notification.', 'Share availability, details, or next steps…', 'Send Reply', true);
      if (!msg) return;
      try {
        await api(`/api/services/provider/inquiries/${encodeURIComponent(b.dataset.replyInq)}/reply`, {
          method: 'POST', body: { reply: msg, status: 'replied' }
        });
        toast('Reply sent!', 'ok');
        mountProviderDashboard('inquiries');
      } catch (err) { toast(err.message, 'bad'); }
    }));
    body.querySelectorAll('[data-close-inq]').forEach(b => b.addEventListener('click', async () => {
      try {
        await api(`/api/services/provider/inquiries/${encodeURIComponent(b.dataset.closeInq)}/reply`, {
          method: 'POST', body: { status: 'closed' }
        });
        toast('Inquiry marked closed.', 'ok');
        mountProviderDashboard('inquiries');
      } catch (err) { toast(err.message, 'bad'); }
    }));
  }

  function paintProviderQuotes(body) {
    const list = providerDash.quotes;
    body.innerHTML = `<div class="panel">
      <h2 style="margin:0 0 12px">Quotation Requests (${list.length})</h2>
      ${list.length ? `<div class="sv-row-list">${list.map(q => `<div class="sv-row" style="align-items:flex-start">
        <div class="sv-row-info">
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
            <b>${esc(q.customerName)} — ${esc(q.serviceTitle)}</b>
            ${statusPill(q.status)}
            ${q.quotedDisplay ? `<b style="color:var(--brand)">${esc(q.quotedDisplay)}</b>` : ''}
            <small style="color:var(--muted)">${fmtDateTime(q.createdAt)}</small>
          </div>
          <p>📍 ${esc([q.barangay, q.municipality].filter(Boolean).join(', '))} · 📞 ${esc(q.contactNumber || '—')}${q.budgetNote ? ' · Budget: ' + esc(q.budgetNote) : ''}</p>
          <p style="color:var(--ink)">${esc(q.projectDetails)}</p>
          ${q.providerNote ? `<p style="background:#ecfdf5;color:#065f46;padding:7px 10px;border-radius:7px;margin-top:6px"><b>Your note:</b> ${esc(q.providerNote)}</p>` : ''}
        </div>
        <div class="sv-row-acts">
          <button class="btn sm sun" type="button" data-resp-quote="${esc(q.id)}">Send Quote / Update</button>
        </div>
      </div>`).join('')}</div>` : '<p style="color:var(--muted);margin:0">No quotation requests yet.</p>'}
    </div>`;

    body.querySelectorAll('[data-resp-quote]').forEach(b => b.addEventListener('click', () => {
      const q = list.find(x => x.id === b.dataset.respQuote);
      if (!q) return;
      openModal(`
        <form id="svQRespForm">
          <h3 style="margin:0 0 6px">Respond to Quote Request</h3>
          <p style="margin:0 0 12px;font-size:13px;color:var(--muted)">${esc(q.customerName)} · ${esc(q.serviceTitle)}</p>
          <div class="sv-form-grid">
            <div class="sv-field"><label>Estimated Amount (₱)</label><input id="svQRAmt" type="number" min="0" step="1" value="${esc(q.quotedAmount ?? '')}" placeholder="e.g. 2500"></div>
            <div class="sv-field">
              <label>Status</label>
              <select id="svQRStatus">
                ${['quoted', 'accepted', 'completed', 'declined'].map(s => `<option value="${s}" ${q.status === s ? 'selected' : ''}>${esc(STATUS_LABELS[s])}</option>`).join('')}
              </select>
            </div>
            <div class="sv-field full"><label>Breakdown / Notes</label><textarea id="svQRNote" placeholder="Labor, materials, schedule, or ocular visit note…">${esc(q.providerNote || '')}</textarea></div>
          </div>
          <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:14px">
            <button type="button" class="btn sm line" id="svQRCancel">Cancel</button>
            <button type="submit" class="btn sm">Save &amp; Notify Customer</button>
          </div>
        </form>
      `);
      document.getElementById('svQRCancel').addEventListener('click', closeModal);
      document.getElementById('svQRespForm').addEventListener('submit', async e => {
        e.preventDefault();
        try {
          await api(`/api/services/provider/quotes/${encodeURIComponent(q.id)}/respond`, {
            method: 'POST',
            body: {
              quotedAmount: document.getElementById('svQRAmt').value,
              status: document.getElementById('svQRStatus').value,
              providerNote: document.getElementById('svQRNote').value.trim()
            }
          });
          closeModal();
          toast('Quotation updated and customer notified.', 'ok');
          mountProviderDashboard('quotes');
        } catch (err) { toast(err.message, 'bad'); }
      });
    }));
  }

  function paintProviderReviews(body) {
    const rb = providerDash.ratingBreakdown;
    body.innerHTML = `<div class="panel">
      <h2 style="margin:0 0 6px">Customer Reviews (${rb.total})</h2>
      <p style="margin:0 0 14px;color:var(--muted)">${rb.total ? `Average rating: <b style="color:#b45309">★ ${rb.average}/5</b> · ${rb.verifiedCount} verified client review(s)` : 'No reviews yet.'}</p>
      <div class="sv-row-list">
        ${providerDash.reviews.map(r => `<div class="sv-row">
          <div class="sv-row-info">
            <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
              <b>${esc(r.reviewerName)}</b>
              <span style="color:#b45309">${esc(starsText(r.rating))}</span>
              ${r.verifiedClient ? '<span class="sv-verified-client">✓ Verified Client</span>' : ''}
              <small style="color:var(--muted)">${esc(r.serviceTitle)} · ${fmtDate(r.createdAt)}</small>
            </div>
            <p style="color:var(--ink)">${esc(r.comment)}</p>
          </div>
        </div>`).join('')}
      </div>
    </div>`;
  }

  function paintProviderProfile(body) {
    const p = providerDash.provider;
    const towns = providerDash.towns || ['Boac', 'Mogpog', 'Gasan', 'Buenavista', 'Torrijos', 'Santa Cruz'];
    const covSet = new Set(p.coverageAreas || []);
    let logoUp = null;
    let bannerUp = null;
    body.innerHTML = `<div class="panel" style="margin-bottom:16px">
      <h2 style="margin:0 0 12px">Business Profile Settings</h2>
      <form id="svProfEditForm" class="sv-form-grid">
        <div class="sv-field"><label>Full Name</label><input id="svPEFull" required value="${esc(p.fullName)}"></div>
        <div class="sv-field"><label>Business Name</label><input id="svPEBiz" value="${esc(p.businessName || '')}"></div>
        <div class="sv-field"><label>Contact Number</label><input id="svPEPhone" value="${esc(p.contactNumber || '')}"></div>
        <div class="sv-field"><label>Years of Experience</label><input id="svPEExp" type="number" min="0" max="80" value="${esc(p.yearsExperience || 0)}"></div>
        <div class="sv-field full"><label>Description</label><textarea id="svPEDesc">${esc(p.description || '')}</textarea></div>
        <div class="sv-field"><label>Province</label><input id="svPEProv" value="${esc(p.province || 'Marinduque')}"></div>
        <div class="sv-field"><label>Municipality</label><input id="svPEMuni" value="${esc(p.municipality || '')}"></div>
        <div class="sv-field"><label>Barangay</label><input id="svPEBrgy" value="${esc(p.barangay || '')}"></div>
        <div class="sv-field"><label>Street / Landmark</label><input id="svPEAddr" value="${esc(p.addressDetail || '')}"></div>
        <div class="sv-field full">
          <label>Service Coverage Areas</label>
          <div class="sv-town-checks">
            ${towns.map(t => `<label class="sv-check"><input type="checkbox" name="svPECov" value="${esc(t)}" ${covSet.has(t) ? 'checked' : ''}> ${esc(t)}</label>`).join('')}
          </div>
          <label class="sv-check" style="margin-top:8px"><input type="checkbox" id="svPEMob" ${p.mobileService ? 'checked' : ''}> Mobile / home service available</label>
        </div>
        <div class="sv-field full"><label>Credentials (one per line or comma separated)</label><textarea id="svPECreds" style="min-height:66px">${esc((p.credentials || []).join('\n'))}</textarea></div>
        <div class="sv-field"><label>Update Logo</label><input type="file" id="svPELogo" accept="image/jpeg,image/png,image/webp"></div>
        <div class="sv-field"><label>Update Cover Banner</label><input type="file" id="svPEBanner" accept="image/jpeg,image/png,image/webp"></div>
        <div class="full"><button class="btn sm sun" type="submit">Save Profile Changes</button></div>
      </form>
    </div>
    <div class="panel">
      <h3 style="margin:0 0 6px">Verification Status &amp; History</h3>
      <p style="margin:0 0 8px">${verifiedSeal(false)} <small style="color:var(--muted)">Verified ${fmtDate(p.verifiedAt)}</small></p>
      <div class="sv-upload-chips" style="margin-bottom:10px">
        ${(p.supportingDocs || []).map(d => `<button type="button" class="btn sm line" data-sv-doc="${esc(d.id)}" data-sv-docname="${esc(d.fileName)}" data-sv-doctype="${esc(d.contentType)}">🔒 ${esc(d.fileName)}</button>`).join('')}
      </div>
      <ul class="sv-history">
        ${(p.history || []).map(h => `<li>${statusPill(h.status)} <small style="color:var(--muted)">${fmtDateTime(h.at)}</small> — ${esc(h.note || '')}</li>`).join('')}
      </ul>
      <p class="sv-disclosure" style="margin-top:12px">${esc(providerDash.verificationDisclosure)}</p>
    </div>`;

    bindPrivateDocButtons(body);
    document.getElementById('svPELogo').addEventListener('change', async e => {
      const f = e.target.files?.[0];
      if (f) logoUp = { fileName: f.name, dataUrl: await readFileAsDataUrl(f) };
    });
    document.getElementById('svPEBanner').addEventListener('change', async e => {
      const f = e.target.files?.[0];
      if (f) bannerUp = { fileName: f.name, dataUrl: await readFileAsDataUrl(f) };
    });
    document.getElementById('svProfEditForm').addEventListener('submit', async e => {
      e.preventDefault();
      try {
        await api('/api/services/provider/profile', {
          method: 'PATCH',
          body: {
            fullName: document.getElementById('svPEFull').value.trim(),
            businessName: document.getElementById('svPEBiz').value.trim(),
            contactNumber: document.getElementById('svPEPhone').value.trim(),
            yearsExperience: Number(document.getElementById('svPEExp').value) || 0,
            description: document.getElementById('svPEDesc').value.trim(),
            province: document.getElementById('svPEProv').value.trim(),
            municipality: document.getElementById('svPEMuni').value.trim(),
            barangay: document.getElementById('svPEBrgy').value.trim(),
            addressDetail: document.getElementById('svPEAddr').value.trim(),
            coverageAreas: Array.from(body.querySelectorAll('input[name="svPECov"]:checked')).map(c => c.value),
            mobileService: document.getElementById('svPEMob').checked,
            credentials: document.getElementById('svPECreds').value,
            logoUpload: logoUp,
            bannerUpload: bannerUp
          }
        });
        toast('Business profile saved!', 'ok');
        mountProviderDashboard('profile');
      } catch (err) { toast(err.message, 'bad'); }
    });
  }

  /* ================= 7. ADMIN DASHBOARD INTEGRATION ================= */
  async function mountAdminServices() {
    const host = document.getElementById('svAdminRoot');
    if (!host) return;
    await ensureSessionReady();
    if (!getAuthToken()) {
      host.innerHTML = `<div class="panel"><h3>Admin Server Session Required</h3><p style="color:var(--muted)">Sign in or claim your admin session to review Verified Services providers, listings, and credits.</p><button class="btn sm" type="button" id="svAdmAuthBtn">Open Admin Sign-in</button></div>`;
      const btn = document.getElementById('svAdmAuthBtn');
      if (btn) btn.addEventListener('click', () => {
        if (typeof MMDigital === 'object') MMDigital.openAdminClaimModal();
      });
      return;
    }
    try {
      adminData = await api('/api/services/admin/overview');
      const badgeEl = document.getElementById('srvCount');
      if (badgeEl) badgeEl.textContent = adminData.counts.totalPending;
      paintAdminServices(host);
    } catch (err) {
      host.innerHTML = `<div class="panel"><p style="color:#991b1b">${esc(err.message)}</p></div>`;
    }
  }

  function paintAdminServices(host) {
    const c = adminData.counts;
    const tabs = [
      ['overview', 'Overview'],
      ['providers', `Provider Applications (${c.pendingProviders})`],
      ['services', `Service Listings (${c.pendingServices})`],
      ['credits', `Listing Credits (${c.pendingCreditRequests})`],
      ['categories', `Categories (${adminData.categories.length})`],
      ['reports', `Reports (${c.openReports})`],
      ['leads', `Inquiries & Quotes (${c.totalInquiries + c.totalQuotes})`],
      ['audit', 'Audit Logs']
    ];
    host.innerHTML = `
      <div class="sv-subnav">
        ${tabs.map(([k, l]) => `<button type="button" class="sv-subtab ${adminSubTab === k ? 'on' : ''}" data-satab="${k}">${esc(l)}</button>`).join('')}
      </div>
      <div id="svAdminBody"></div>`;
    host.querySelectorAll('[data-satab]').forEach(b => b.addEventListener('click', () => {
      adminSubTab = b.dataset.satab;
      paintAdminServices(host);
    }));
    const body = document.getElementById('svAdminBody');
    if (adminSubTab === 'overview') paintAdmOverview(body, host);
    else if (adminSubTab === 'providers') paintAdmProviders(body);
    else if (adminSubTab === 'services') paintAdmServices(body);
    else if (adminSubTab === 'credits') paintAdmCredits(body);
    else if (adminSubTab === 'categories') paintAdmCategories(body);
    else if (adminSubTab === 'reports') paintAdmReports(body);
    else if (adminSubTab === 'leads') paintAdmLeads(body);
    else if (adminSubTab === 'audit') paintAdmAudit(body);
  }

  function paintAdmOverview(body, host) {
    const c = adminData.counts;
    body.innerHTML = `
      <div class="sv-kpis">
        <div class="sv-kpi accent"><b>${c.pendingProviders}</b><small>Pending provider apps</small></div>
        <div class="sv-kpi"><b>${c.approvedProviders}</b><small>Verified providers</small></div>
        <div class="sv-kpi accent"><b>${c.pendingServices}</b><small>Pending service listings</small></div>
        <div class="sv-kpi"><b>${c.publishedServices}</b><small>Published services</small></div>
        <div class="sv-kpi"><b>${c.pendingCreditRequests}</b><small>Credit requests</small></div>
        <div class="sv-kpi"><b>${c.openReports}</b><small>Open reports</small></div>
        <div class="sv-kpi"><b>${c.totalCreditsGranted}</b><small>Credits granted</small></div>
        <div class="sv-kpi"><b>${c.totalCreditsUsed}</b><small>Credits consumed</small></div>
      </div>
      <div class="panel">
        <h2 style="margin:0 0 8px">Verified Services Administration</h2>
        <p style="margin:0 0 12px;color:var(--muted);font-size:13.5px">Provider verification is free. Listing credits are accounted manually at <b>₱10 = 1 service listing</b> (₱50 = 5 listings) with zero payment gateway or recurring billing.</p>
        <div class="split-actions">
          <button class="btn sm" type="button" data-go-sa="providers">Review Providers (${c.pendingProviders})</button>
          <button class="btn sm sun" type="button" data-go-sa="services">Approve Services (${c.pendingServices})</button>
          <button class="btn sm line" type="button" data-go-sa="credits">Manage Listing Credits</button>
          <button class="btn sm line" type="button" data-go-sa="categories">Manage Categories</button>
          <a class="btn sm line" href="#/services">Open Public Portal</a>
        </div>
      </div>`;
    body.querySelectorAll('[data-go-sa]').forEach(b => b.addEventListener('click', () => {
      adminSubTab = b.dataset.goSa;
      paintAdminServices(host);
    }));
  }

  function paintAdmProviders(body) {
    const filters = [
      ['pending_group', 'Needs Review'],
      ['approved', 'Approved'],
      ['rejected', 'Rejected'],
      ['suspended', 'Suspended'],
      ['all', 'All']
    ];
    const list = adminData.providers.filter(p => {
      if (adminProvFilter === 'all') return true;
      if (adminProvFilter === 'pending_group') return ['pending', 'under_review', 'additional_info_required'].includes(p.status);
      return p.status === adminProvFilter;
    });
    body.innerHTML = `<div class="panel">
      <div class="split-actions" style="margin-bottom:14px">
        ${filters.map(([k, l]) => `<button type="button" class="btn sm ${adminProvFilter === k ? '' : 'line'}" data-pf="${k}">${esc(l)}</button>`).join('')}
      </div>
      ${list.length ? `<div class="sv-row-list">${list.map(p => `<div class="sv-row">
        <div class="sv-logo">${safeUrl(p.logoUrl) ? `<img src="${esc(safeUrl(p.logoUrl))}" alt="">` : esc((p.businessName || p.fullName || 'P').slice(0, 1).toUpperCase())}</div>
        <div class="sv-row-info">
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
            <b>${esc(p.businessName || p.fullName)}</b>
            ${statusPill(p.status)}
            ${p.featured ? '<span class="sv-status st-quoted">Featured</span>' : ''}
          </div>
          <p>${esc(p.fullName)} · ${esc(p.email)} · 📞 ${esc(p.contactNumber)} · 📍 ${esc(p.municipality)}</p>
          <p>Docs: ${(p.supportingDocs || []).length} private file(s) · Credits: ${p.credits.available} avail / ${p.credits.reserved} res / ${p.credits.used} used · Services: ${p.stats.publishedCount} live</p>
        </div>
        <div class="sv-row-acts">
          <button class="btn sm line" type="button" data-inspect-prov="${esc(p.id)}">Inspect &amp; Docs</button>
          ${p.status !== 'approved' && p.status !== 'suspended' ? `<button class="btn sm ok" type="button" data-pact="approve" data-pid="${esc(p.id)}">Approve</button>` : ''}
          ${p.status === 'approved' ? `<button class="btn sm line" type="button" data-pact="suspend" data-pid="${esc(p.id)}">Suspend</button>` : ''}
          ${p.status === 'suspended' ? `<button class="btn sm ok" type="button" data-pact="restore" data-pid="${esc(p.id)}">Restore</button>` : ''}
        </div>
      </div>`).join('')}</div>` : '<p style="color:var(--muted);margin:0">No provider applications in this filter.</p>'}
    </div>`;

    body.querySelectorAll('[data-pf]').forEach(b => b.addEventListener('click', () => { adminProvFilter = b.dataset.pf; paintAdmProviders(body); }));
    body.querySelectorAll('[data-inspect-prov]').forEach(b => b.addEventListener('click', () => {
      const p = adminData.providers.find(x => x.id === b.dataset.inspectProv);
      if (p) openInspectProviderModal(p);
    }));
    body.querySelectorAll('[data-pact]').forEach(b => b.addEventListener('click', () => runProviderAction(b.dataset.pid, b.dataset.pact)));
  }

  async function runProviderAction(provId, action) {
    const needReason = ['request_info', 'reject', 'suspend'].includes(action);
    let reason = '';
    if (needReason) {
      const res = await promptReasonModal(`Provider action: ${action.replace('_', ' ')}`, 'This note will be recorded in the verification audit log and sent to the applicant.', 'Enter clear reason…', 'Confirm', true);
      if (!res) return;
      reason = res;
    }
    try {
      await api('/api/services/admin/providers/' + encodeURIComponent(provId), {
        method: 'POST', body: { action, reason }
      });
      closeModal();
      toast('Provider status updated.', 'ok');
      mountAdminServices();
    } catch (err) { toast(err.message, 'bad'); }
  }

  function openInspectProviderModal(p) {
    openModal(`
      <div id="svInspectProv">
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:6px">
          <h2 style="margin:0">${esc(p.businessName || p.fullName)}</h2>
          ${statusPill(p.status)}
        </div>
        <p style="margin:0 0 10px;font-size:13px;color:var(--muted)">${esc(p.fullName)} · ${esc(p.email)} · 📞 ${esc(p.contactNumber)} · ${esc(p.accountType)}</p>
        <p style="font-size:13.5px;white-space:pre-line;margin:0 0 10px">${esc(p.description)}</p>
        <p style="font-size:13px;margin:0 0 6px"><b>Address:</b> ${esc([p.addressDetail, p.barangay, p.municipality, p.province].filter(Boolean).join(', '))}</p>
        <p style="font-size:13px;margin:0 0 6px"><b>Coverage Areas:</b> ${esc((p.coverageAreas || []).join(', '))}${p.mobileService ? ' (Mobile service enabled)' : ''}</p>
        <p style="font-size:13px;margin:0 0 10px"><b>Credentials:</b> ${esc((p.credentials || []).join(', ') || 'None listed')}</p>

        <h3 style="margin:12px 0 6px;font-size:14px">🔒 Private Supporting Documents (${(p.supportingDocs || []).length})</h3>
        <div class="sv-upload-chips">
          ${(p.supportingDocs || []).map(d => `<button type="button" class="btn sm line" data-sv-doc="${esc(d.id)}" data-sv-docname="${esc(d.fileName)}" data-sv-doctype="${esc(d.contentType)}">View ${esc(d.fileName)} (${fmtBytes(d.sizeBytes)})</button>`).join('') || '<span style="color:var(--muted)">No documents</span>'}
        </div>

        <div class="split-actions" style="margin-top:16px">
          ${p.status === 'pending' ? `<button class="btn sm line" type="button" data-mpact="start_review">Mark Under Review</button>` : ''}
          ${p.status !== 'approved' && p.status !== 'suspended' ? `<button class="btn sm ok" type="button" data-mpact="approve">Approve Provider</button>` : ''}
          ${p.status !== 'approved' && p.status !== 'suspended' ? `<button class="btn sm sun" type="button" data-mpact="request_info">Request Additional Info</button>` : ''}
          ${p.status !== 'rejected' && p.status !== 'approved' ? `<button class="btn sm line" type="button" data-mpact="reject">Reject</button>` : ''}
          ${p.status === 'approved' ? `<button class="btn sm line" type="button" data-mpact="toggle_feature">${p.featured ? 'Unfeature' : 'Feature'}</button>` : ''}
          ${p.status === 'approved' ? `<button class="btn sm line" type="button" data-mpact="suspend">Suspend Account</button>` : ''}
          ${p.status === 'suspended' ? `<button class="btn sm ok" type="button" data-mpact="restore">Restore Account</button>` : ''}
        </div>

        <h3 style="margin:16px 0 6px;font-size:14px">Verification History</h3>
        <ul class="sv-history">
          ${(p.history || []).map(h => `<li>${statusPill(h.status)} <small style="color:var(--muted)">${fmtDateTime(h.at)} · ${esc(h.actorEmail || '')}</small> — ${esc(h.note || '')}</li>`).join('')}
        </ul>
      </div>
    `);
    const wrap = document.getElementById('svInspectProv');
    bindPrivateDocButtons(wrap);
    wrap.querySelectorAll('[data-mpact]').forEach(b => b.addEventListener('click', () => runProviderAction(p.id, b.dataset.mpact)));
  }

  function paintAdmServices(body) {
    const filters = [
      ['pending_group', 'Needs Review'],
      ['published', 'Published'],
      ['rejected', 'Rejected'],
      ['suspended', 'Suspended'],
      ['all', 'All']
    ];
    const list = adminData.services.filter(s => {
      if (adminSrvFilter === 'all') return true;
      if (adminSrvFilter === 'pending_group') return ['submitted', 'pending_review', 'revision_required', 'approved'].includes(s.status);
      return s.status === adminSrvFilter;
    });
    body.innerHTML = `<div class="panel">
      <div class="split-actions" style="margin-bottom:14px">
        ${filters.map(([k, l]) => `<button type="button" class="btn sm ${adminSrvFilter === k ? '' : 'line'}" data-sf="${k}">${esc(l)}</button>`).join('')}
      </div>
      ${list.length ? `<div class="sv-row-list">${list.map(s => `<div class="sv-row">
        <div class="sv-row-thumb">${s.images && s.images[0] ? `<img src="${esc(safeUrl(s.images[0]))}" alt="">` : esc(s.categoryIco || '🔧')}</div>
        <div class="sv-row-info">
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
            <b>${esc(s.title)}</b>
            ${statusPill(s.status)}
            <small style="color:var(--muted)">Credit: ${esc(s.creditState || 'none')}</small>
          </div>
          <p>${esc(s.categoryName)} · by <b>${esc(s.providerName)}</b> (${esc(s.providerStatus)}) · <b>${esc(s.priceDisplay)}</b></p>
        </div>
        <div class="sv-row-acts">
          <button class="btn sm line" type="button" data-rev-srv="${esc(s.id)}">Review</button>
          ${['pending_review', 'submitted', 'approved'].includes(s.status) ? `<button class="btn sm ok" type="button" data-sact="publish" data-sid="${esc(s.id)}">Approve &amp; Publish</button>` : ''}
        </div>
      </div>`).join('')}</div>` : '<p style="color:var(--muted);margin:0">No service listings in this filter.</p>'}
    </div>`;

    body.querySelectorAll('[data-sf]').forEach(b => b.addEventListener('click', () => { adminSrvFilter = b.dataset.sf; paintAdmServices(body); }));
    body.querySelectorAll('[data-rev-srv]').forEach(b => b.addEventListener('click', () => {
      const s = adminData.services.find(x => x.id === b.dataset.revSrv);
      if (s) openReviewServiceModal(s);
    }));
    body.querySelectorAll('[data-sact]').forEach(b => b.addEventListener('click', () => runServiceAction(b.dataset.sid, b.dataset.sact, [])));
  }

  async function runServiceAction(srvId, action, checklist) {
    const needReason = ['request_revision', 'reject', 'suspend'].includes(action);
    let reason = '';
    if (needReason) {
      const note = action === 'reject'
        ? 'Rejecting automatically releases any reserved listing credit back to the provider.'
        : (action === 'request_revision' ? 'Reserved credit stays held so resubmission does not deduct a second credit.' : 'The listing will be hidden from public view.');
      const res = await promptReasonModal(`Service action: ${action.replace('_', ' ')}`, note, 'Enter clear feedback…', 'Confirm', true);
      if (!res) return;
      reason = res;
    }
    try {
      await api('/api/services/admin/services/' + encodeURIComponent(srvId), {
        method: 'POST', body: { action, reason, checklist }
      });
      closeModal();
      toast('Service listing updated.', 'ok');
      mountAdminServices();
    } catch (err) { toast(err.message, 'bad'); }
  }

  function openReviewServiceModal(s) {
    const checks = adminData.checklist || [];
    openModal(`
      <div id="svRevModal">
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:6px">
          <h2 style="margin:0">${esc(s.title)}</h2>
          ${statusPill(s.status)}
        </div>
        <p style="margin:0 0 10px;font-size:13px;color:var(--muted)">${esc(s.categoryName)} · by ${esc(s.providerName)} (${esc(s.providerEmail)}) · <b>${esc(s.priceDisplay)}</b> · Credit: <b>${esc(s.creditState)}</b></p>
        <p style="white-space:pre-line;font-size:13.5px;margin:0 0 10px">${esc(s.description)}</p>
        <p style="font-size:13px;margin:0 0 8px"><b>Coverage:</b> ${esc((s.coverageAreas || []).join(', '))}${s.mobileService ? ' · Mobile' : ''} · <b>Schedule:</b> ${esc(s.schedule || '—')}</p>
        ${(s.images || []).length ? `<div class="sv-upload-chips" style="margin-bottom:12px">${s.images.map(u => `<img src="${esc(safeUrl(u))}" alt="" style="width:76px;height:56px;object-fit:cover;border-radius:6px;cursor:zoom-in" data-sv-zoom="${esc(safeUrl(u))}">`).join('')}</div>` : ''}
        <div style="background:#faf6f0;padding:10px 12px;border-radius:8px;margin-bottom:12px">
          <b style="font-size:12.5px;display:block;margin-bottom:6px">Quality Checklist</b>
          ${checks.map(item => `<label class="sv-check" style="display:flex;margin-bottom:4px;font-size:12.5px"><input type="checkbox" class="sv-adm-chk" value="${esc(item)}"> ${esc(item)}</label>`).join('')}
        </div>
        <div class="split-actions">
          ${['pending_review', 'submitted', 'revision_required', 'approved', 'draft'].includes(s.status) ? `<button class="btn sm ok" type="button" data-msact="publish">Approve &amp; Publish</button>` : ''}
          ${['pending_review', 'submitted'].includes(s.status) ? `<button class="btn sm sun" type="button" data-msact="request_revision">Request Revision</button>` : ''}
          ${['pending_review', 'submitted', 'revision_required'].includes(s.status) ? `<button class="btn sm line" type="button" data-msact="reject">Reject (Release Credit)</button>` : ''}
          ${s.status === 'published' ? `<button class="btn sm line" type="button" data-msact="toggle_feature">${s.featured ? 'Unfeature' : 'Feature'}</button>` : ''}
          ${s.status === 'published' ? `<button class="btn sm line" type="button" data-msact="unpublish">Unpublish</button>` : ''}
          ${s.status === 'published' ? `<button class="btn sm line" type="button" data-msact="suspend">Suspend</button>` : ''}
          ${s.status === 'suspended' ? `<button class="btn sm ok" type="button" data-msact="restore">Restore</button>` : ''}
        </div>
      </div>
    `);
    const wrap = document.getElementById('svRevModal');
    bindLightboxButtons(wrap);
    wrap.querySelectorAll('[data-msact]').forEach(b => b.addEventListener('click', () => {
      const checked = Array.from(wrap.querySelectorAll('.sv-adm-chk:checked')).map(c => c.value);
      runServiceAction(s.id, b.dataset.msact, checked);
    }));
  }

  function paintAdmCredits(body) {
    const pend = adminData.creditRequests.filter(r => r.status === 'pending');
    body.innerHTML = `
      <div class="panel" style="margin-bottom:16px">
        <h2 style="margin:0 0 10px">Pending Credit Requests (${pend.length})</h2>
        ${pend.length ? `<div class="sv-row-list">${pend.map(r => `<div class="sv-row">
          <div class="sv-row-info"><b>${esc(r.providerName)}</b> — ${r.credits} credit${r.credits === 1 ? '' : 's'} (₱${r.amountPhp})
            <p>${esc(r.email)} · ${fmtDateTime(r.createdAt)}${r.referenceNo ? ' · Ref: ' + esc(r.referenceNo) : ''}${r.note ? ' · ' + esc(r.note) : ''}</p></div>
          <div class="sv-row-acts">
            <button class="btn sm ok" type="button" data-fulfill-cr="${esc(r.id)}">Grant +${r.credits} Credits</button>
            <button class="btn sm line" type="button" data-decline-cr="${esc(r.id)}">Decline</button>
          </div>
        </div>`).join('')}</div>` : '<p style="color:var(--muted);margin:0">No pending credit requests.</p>'}
      </div>

      <div class="panel" style="margin-bottom:16px">
        <h2 style="margin:0 0 8px">Manual Credit Grant / Adjustment</h2>
        <p style="margin:0 0 12px;color:var(--muted);font-size:13px">Official value: <b>₱10 = 1 Service Listing</b> (use negative integer to deduct available credits). Every entry is logged.</p>
        <form id="svAdmCredForm" class="sv-form-grid">
          <div class="sv-field">
            <label>Service Provider *</label>
            <select id="svACProv" required>
              <option value="">Select provider…</option>
              ${adminData.providers.map(p => `<option value="${esc(p.id)}">${esc(p.businessName || p.fullName)} (${esc(p.email)} · ${p.credits.available} avail)</option>`).join('')}
            </select>
          </div>
          <div class="sv-field"><label>Credits (+/-) *</label><input id="svACAmt" type="number" required value="5" min="-1000" max="1000"></div>
          <div class="sv-field"><label>Reference # (optional)</label><input id="svACRef" placeholder="Manual receipt or ref #"></div>
          <div class="sv-field"><label>Audit Reason *</label><input id="svACReason" required minlength="3" placeholder="e.g. Manual 5-listing package (₱50)"></div>
          <div class="full"><button class="btn sm sun" type="submit">Apply Credit Entry</button></div>
        </form>
      </div>

      <div class="panel">
        <h3 style="margin:0 0 10px">Recent Credit Ledger</h3>
        <div class="sv-table-wrap"><table class="sv-table">
          <thead><tr><th>Date</th><th>Provider Email</th><th>Type</th><th>Δ</th><th>Balance (A/R/U)</th><th>Reason</th><th>Actor</th></tr></thead>
          <tbody>${adminData.creditTransactions.slice(0, 60).map(t => `<tr>
            <td>${fmtDateTime(t.createdAt)}</td>
            <td>${esc(t.email)}</td>
            <td>${esc(t.type)}</td>
            <td>${t.credits > 0 ? '+' + t.credits : t.credits}</td>
            <td>${t.balanceAvailable}/${t.balanceReserved}/${t.balanceUsed}</td>
            <td>${esc(t.reason)}</td>
            <td>${esc(t.actorEmail)}</td>
          </tr>`).join('') || '<tr><td colspan="7" style="color:var(--muted)">No transactions yet.</td></tr>'}</tbody>
        </table></div>
      </div>`;

    body.querySelectorAll('[data-fulfill-cr]').forEach(b => b.addEventListener('click', async () => {
      const r = adminData.creditRequests.find(x => x.id === b.dataset.fulfillCr);
      if (!r) return;
      try {
        await api('/api/services/admin/credits', {
          method: 'POST',
          body: {
            providerId: r.providerId,
            credits: r.credits,
            requestId: r.id,
            referenceNo: r.referenceNo || '',
            reason: `Fulfilled request for ${r.credits} listing credit(s) (₱${r.amountPhp})`
          }
        });
        toast(`Granted +${r.credits} credit(s)!`, 'ok');
        mountAdminServices();
      } catch (err) { toast(err.message, 'bad'); }
    }));
    body.querySelectorAll('[data-decline-cr]').forEach(b => b.addEventListener('click', async () => {
      const reason = await promptReasonModal('Decline credit request', '', 'Reason for declining…', 'Decline Request', true);
      if (!reason) return;
      try {
        await api('/api/services/admin/credit-requests/' + encodeURIComponent(b.dataset.declineCr), {
          method: 'POST', body: { reason }
        });
        toast('Credit request declined.', 'ok');
        mountAdminServices();
      } catch (err) { toast(err.message, 'bad'); }
    }));
    document.getElementById('svAdmCredForm').addEventListener('submit', async e => {
      e.preventDefault();
      try {
        await api('/api/services/admin/credits', {
          method: 'POST',
          body: {
            providerId: document.getElementById('svACProv').value,
            credits: Number(document.getElementById('svACAmt').value),
            referenceNo: document.getElementById('svACRef').value.trim(),
            reason: document.getElementById('svACReason').value.trim()
          }
        });
        toast('Credit ledger updated!', 'ok');
        mountAdminServices();
      } catch (err) { toast(err.message, 'bad'); }
    });
  }

  function paintAdmCategories(body) {
    body.innerHTML = `
      <div class="panel" style="margin-bottom:16px">
        <h2 style="margin:0 0 10px">Add Service Category</h2>
        <form id="svAddCatForm" class="sv-form-grid">
          <div class="sv-field"><label>Category Name *</label><input id="svCatName" required placeholder="e.g. Borehole & Water Drilling"></div>
          <div class="sv-field"><label>Icon Emoji</label><input id="svCatIco" value="🔧" maxlength="8"></div>
          <div class="sv-field full"><label>Description</label><input id="svCatDesc" placeholder="Short description"></div>
          <div class="full"><button class="btn sm sun" type="submit">Add Category</button></div>
        </form>
      </div>
      <div class="panel">
        <h2 style="margin:0 0 10px">All Service Categories (${adminData.categories.length})</h2>
        <div class="sv-row-list">
          ${adminData.categories.map(c => `<div class="sv-row">
            <span style="font-size:22px">${esc(c.ico || '🔧')}</span>
            <div class="sv-row-info"><b>${esc(c.name)}</b> ${statusPill(c.active ? 'approved' : 'archived')}<p>${esc(c.description || '')}</p></div>
            <div class="sv-row-acts">
              <button class="btn sm line" type="button" data-tog-cat="${esc(c.id)}" data-cat-act="${c.active ? '0' : '1'}">${c.active ? 'Disable' : 'Enable'}</button>
            </div>
          </div>`).join('')}
        </div>
      </div>`;
    document.getElementById('svAddCatForm').addEventListener('submit', async e => {
      e.preventDefault();
      try {
        await api('/api/services/admin/categories', {
          method: 'POST',
          body: {
            name: document.getElementById('svCatName').value.trim(),
            ico: document.getElementById('svCatIco').value.trim() || '🔧',
            description: document.getElementById('svCatDesc').value.trim()
          }
        });
        toast('Category created!', 'ok');
        mountAdminServices();
      } catch (err) { toast(err.message, 'bad'); }
    });
    body.querySelectorAll('[data-tog-cat]').forEach(b => b.addEventListener('click', async () => {
      try {
        await api('/api/services/admin/categories', {
          method: 'POST',
          body: { id: b.dataset.togCat, active: b.dataset.catAct === '1' }
        });
        toast('Category updated.', 'ok');
        mountAdminServices();
      } catch (err) { toast(err.message, 'bad'); }
    }));
  }

  function paintAdmReports(body) {
    body.innerHTML = `<div class="panel">
      <h2 style="margin:0 0 10px">Reports &amp; Complaints (${adminData.reports.length})</h2>
      ${adminData.reports.length ? `<div class="sv-row-list">${adminData.reports.map(r => `<div class="sv-row" style="align-items:flex-start">
        <div class="sv-row-info">
          <b>${esc(r.reason)}</b> ${statusPill(r.status)} <small style="color:var(--muted)">${fmtDateTime(r.createdAt)}</small>
          <p>Target: ${esc(r.targetType)} — ${esc(r.targetTitle || r.targetId)} · Reported by ${esc(r.reporterEmail)}</p>
          <p style="color:var(--ink)">${esc(r.details)}</p>
          ${r.adminNote ? `<p><b>Admin note:</b> ${esc(r.adminNote)}</p>` : ''}
        </div>
        <div class="sv-row-acts">
          <button class="btn sm ok" type="button" data-rpt-act="resolved" data-rpt-id="${esc(r.id)}">Resolve</button>
          <button class="btn sm line" type="button" data-rpt-act="dismissed" data-rpt-id="${esc(r.id)}">Dismiss</button>
        </div>
      </div>`).join('')}</div>` : '<p style="color:var(--muted);margin:0">No reports filed.</p>'}
    </div>`;
    body.querySelectorAll('[data-rpt-act]').forEach(b => b.addEventListener('click', async () => {
      const note = await promptReasonModal(`Mark report ${b.dataset.rptAct}`, '', 'Resolution note (optional)', 'Save', false);
      if (note === null) return;
      try {
        await api('/api/services/admin/reports/' + encodeURIComponent(b.dataset.rptId), {
          method: 'POST', body: { status: b.dataset.rptAct, adminNote: note }
        });
        toast('Report updated.', 'ok');
        mountAdminServices();
      } catch (err) { toast(err.message, 'bad'); }
    }));
  }

  function paintAdmLeads(body) {
    body.innerHTML = `<div class="panel" style="margin-bottom:16px">
      <h3 style="margin:0 0 8px">Quotation Requests (${adminData.quotes.length})</h3>
      <div class="sv-table-wrap"><table class="sv-table">
        <thead><tr><th>Date</th><th>Provider</th><th>Service</th><th>Customer</th><th>Municipality</th><th>Status</th><th>Estimate</th></tr></thead>
        <tbody>${adminData.quotes.map(q => `<tr>
          <td>${fmtDate(q.createdAt)}</td><td>${esc(q.providerName)}</td><td>${esc(q.serviceTitle)}</td>
          <td>${esc(q.customerName)}</td><td>${esc(q.municipality)}</td><td>${statusPill(q.status)}</td><td>${esc(q.quotedDisplay || '—')}</td>
        </tr>`).join('') || '<tr><td colspan="7" style="color:var(--muted)">No quotation requests yet.</td></tr>'}</tbody>
      </table></div>
    </div>
    <div class="panel">
      <h3 style="margin:0 0 8px">Customer Inquiries (${adminData.inquiries.length})</h3>
      <div class="sv-table-wrap"><table class="sv-table">
        <thead><tr><th>Date</th><th>Provider</th><th>Service</th><th>Customer</th><th>Status</th></tr></thead>
        <tbody>${adminData.inquiries.map(i => `<tr>
          <td>${fmtDate(i.createdAt)}</td><td>${esc(i.providerName)}</td><td>${esc(i.serviceTitle)}</td>
          <td>${esc(i.customerName)}</td><td>${statusPill(i.status)}</td>
        </tr>`).join('') || '<tr><td colspan="5" style="color:var(--muted)">No inquiries yet.</td></tr>'}</tbody>
      </table></div>
    </div>`;
  }

  function paintAdmAudit(body) {
    body.innerHTML = `<div class="panel">
      <h2 style="margin:0 0 10px">Verification &amp; Moderation Audit Logs</h2>
      <div class="sv-table-wrap"><table class="sv-table">
        <thead><tr><th>Timestamp</th><th>Actor</th><th>Action</th><th>Target</th><th>Reason / Details</th></tr></thead>
        <tbody>${adminData.auditLogs.map(a => `<tr>
          <td>${fmtDateTime(a.createdAt)}</td>
          <td>${esc(a.actorEmail)}</td>
          <td><b>${esc(a.action)}</b></td>
          <td>${esc(a.targetType)}: ${esc(a.targetId)}</td>
          <td>${esc(a.reason || '')}</td>
        </tr>`).join('') || '<tr><td colspan="5" style="color:var(--muted)">No audit entries yet.</td></tr>'}</tbody>
      </table></div>
    </div>`;
  }

  /* ================= ROUTE & ADMIN ENTRYPOINTS ================= */
  function renderRoute(path, params) {
    const parts = path.split('/').filter(Boolean);
    setTimeout(() => {
      if (parts.length === 1) mountHome(params);
      else if (parts[1] === 'providers') mountDirectory();
      else if (parts[1] === 'item' && parts[2]) mountServiceDetail(decodeURIComponent(parts[2]));
      else if (parts[1] === 'my') mountCustomerMy();
      else if (parts[1] === 'provider' && parts[2] && PROVIDER_SUBVIEWS.has(parts[2])) mountProviderDashboard(parts[2]);
      else if (parts[1] === 'provider' && parts[2]) mountProviderStorefront(decodeURIComponent(parts[2]));
      else if (parts[1] === 'provider') mountProviderDashboard('overview');
      else mountHome(params);
    }, 0);
    return `<div id="svRoot"><section class="wrap sv-wrap"><div class="panel"><p style="color:var(--muted);margin:0">Loading Verified Services Portal…</p></div></section></div>`;
  }

  function renderAdminSection() {
    setTimeout(mountAdminServices, 0);
    return `<div id="svAdminRoot"><div class="panel"><p style="color:var(--muted);margin:0">Loading Verified Services administration…</p></div></div>`;
  }

  return {
    renderRoute,
    renderAdminSection
  };
})();
