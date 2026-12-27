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

  const MARINDUQUE_TOWNS = ['Boac', 'Mogpog', 'Gasan', 'Buenavista', 'Torrijos', 'Santa Cruz'];
  const DEFAULT_DISCLOSURE = 'MorionMarket Verified confirms platform identity and document review only. It is not a government license, accreditation, or statutory endorsement.';

  let catalogData = null;
  let catalogState = { q: '', cat: 'all', town: 'all', mobile: false, sort: 'featured' };
  let dirData = null;
  let dirState = { q: '', town: 'all', cat: 'all', mobile: false, sort: 'featured' };
  let providerTab = 'overview';
  let providerDash = null;
  let editingServiceId = null;
  let selectedCreditPkg = 5;
  let routeRenderSeq = 0;

  let adminSubTab = 'overview';
  let adminStandaloneCats = false;
  let adminProvFilter = 'pending_group';
  let adminSrvFilter = 'pending_group';
  let adminCatSearch = '';
  let adminCatStatus = 'all';
  let editingCatId = null;
  let ephemeralCatsRestored = false;
  let adminData = null;

  const CAT_EMOJI_CHOICES = ['🔧', '⚡', '❄️', '🌀', '☀️', '🏗️', '🏠', '📹', '💻', '🔌', '🧹', '🛡️', '🧱', '🪑', '🚗', '🌿', '📷', '🖨️', '🎉', '🔥', '🚰', '🔩'];
  const CAT_PRESETS = [
    { name: 'Plumbing', ico: '🔧', description: 'Leak repair, pipes, water pumps, drainage, and fixtures.' },
    { name: 'Electrical Services', ico: '⚡', description: 'Wiring, breakers, lighting, troubleshooting, and upgrades.' },
    { name: 'HVAC Systems', ico: '🌀', description: 'Heating, ventilation, ducting, chillers, and commercial/home air conditioning.' },
    { name: 'Air Conditioning Services', ico: '❄️', description: 'Installation, cleaning, freon recharge, and AC repair.' },
    { name: 'Solar Installation', ico: '☀️', description: 'Residential and commercial solar panels, inverters, and maintenance.' },
    { name: 'Welding & Metalwork', ico: '🔥', description: 'Steel gates, grills, trusses, fabrication, and structural welding.' },
    { name: 'Borehole & Water Drilling', ico: '🚰', description: 'Deep well drilling, submersible pumps, and water line setup.' },
    { name: 'Septic & Drainage', ico: '🔩', description: 'Siphoning, declogging, grease traps, and septic tank maintenance.' }
  ];

  function getPersistedClientCategories() {
    try {
      if (typeof state !== 'undefined' && state && state.site && Array.isArray(state.site.serviceCategories) && state.site.serviceCategories.length) {
        return state.site.serviceCategories.map((c, idx) => ({
          id: String(c.id || ''),
          slug: String(c.slug || ''),
          name: String(c.name || ''),
          ico: String(c.ico || '🔧'),
          description: String(c.description || ''),
          active: c.active !== false,
          sortOrder: Math.max(1, Number(c.sortOrder) || (idx + 1))
        })).filter(c => c.id && c.name).sort((a, b) => a.sortOrder - b.sortOrder);
      }
    } catch (e) { /* ignore */ }
    return null;
  }

  function applyClientCategoryFallback(list, activeOnly) {
    const saved = getPersistedClientCategories();
    if (!saved) return list;
    const countById = new Map((list || []).map(c => [c.id, Number(c.count) || 0]));
    return saved
      .filter(c => !activeOnly || c.active !== false)
      .map(c => ({ ...c, count: countById.get(c.id) || 0 }));
  }

  function syncCategoriesToSiteSettings(categories) {
    if (!Array.isArray(categories) || typeof state === 'undefined' || !state || !state.site) return;
    const clean = categories.map((c, idx) => ({
      id: String(c.id || ''),
      slug: String(c.slug || ''),
      name: String(c.name || ''),
      ico: String(c.ico || '🔧'),
      description: String(c.description || ''),
      active: c.active !== false,
      sortOrder: Math.max(1, Number(c.sortOrder) || (idx + 1))
    })).filter(c => c.id && c.name);
    state.site.serviceCategories = clean;
    if (typeof saveLocal === 'function') {
      try { saveLocal(); } catch (e) { /* ignore */ }
    }
    if (typeof window !== 'undefined' && window.MMDB && window.MMDB.online && typeof window.MMDB.queuePush === 'function') {
      window.MMDB.queuePush();
    }
  }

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
    if (typeof MMDigital === 'object' && typeof MMDigital.getToken === 'function') {
      const t = MMDigital.getToken();
      if (t) return t;
    }
    try { return sessionStorage.getItem('mm_dig_sess_tok') || localStorage.getItem('mm_dig_sess_tok') || ''; } catch (e) { return ''; }
  }

  function hasActiveClientAuth() {
    if (getAuthToken()) return true;
    if (typeof MMDigital === 'object' && typeof MMDigital.getUser === 'function' && MMDigital.getUser()) return true;
    if (readStoredSupabaseJwt()) return true;
    if (typeof currentUser === 'function' && currentUser()) return true;
    return false;
  }

  function readStoredSupabaseJwt() {
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i) || '';
        if (/^sb-[a-z0-9]+-auth-token$/i.test(k)) {
          const parsed = JSON.parse(localStorage.getItem(k) || '{}');
          const tok = (parsed && typeof parsed.access_token === 'string' && parsed.access_token)
            || (parsed && parsed.currentSession && typeof parsed.currentSession.access_token === 'string' && parsed.currentSession.access_token)
            || '';
          if (tok && tok.split('.').length === 3) return tok;
        }
      }
    } catch (e) { /* ignore */ }
    return '';
  }

  async function getSupabaseJwt(tryRefresh) {
    const db = typeof MMDB === 'object' ? MMDB : (window.MMDB || null);
    if (db && db.client && db.client.auth) {
      try {
        if (tryRefresh) {
          const ref = await db.client.auth.refreshSession();
          const rt = ref && ref.data && ref.data.session && ref.data.session.access_token;
          if (rt) return rt;
        }
        const { data } = await db.client.auth.getSession();
        const at = data && data.session && data.session.access_token;
        if (at) return at;
      } catch (e) { /* ignore */ }
    }
    return readStoredSupabaseJwt();
  }

  function decodeJwtEmail(jwt) {
    try {
      const parts = String(jwt || '').split('.');
      if (parts.length !== 3) return '';
      const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
      const pad = b64 + '==='.slice((b64.length + 3) % 4);
      const obj = JSON.parse(atob(pad));
      return String(obj && obj.email || '').trim().toLowerCase();
    } catch (e) {
      return '';
    }
  }

  async function authHeaders(extra, tryRefresh) {
    const h = Object.assign({ 'X-Requested-With': 'MorionMarket' }, extra || {});
    const tok = getAuthToken();
    if (tok) h.Authorization = 'Bearer ' + tok;
    const supaJwt = await getSupabaseJwt(!!tryRefresh);
    if (supaJwt) {
      const jwtEmail = decodeJwtEmail(supaJwt);
      const curU = (typeof MMDigital === 'object' && typeof MMDigital.getUser === 'function' && MMDigital.getUser())
        || (typeof currentUser === 'function' ? currentUser() : null);
      const curEmail = String(curU && curU.email || '').trim().toLowerCase();
      if (!tok || !curEmail || !jwtEmail || jwtEmail === curEmail) {
        h['X-Supabase-Auth'] = supaJwt;
        if (!tok) h.Authorization = 'Bearer ' + supaJwt;
      }
    }
    return h;
  }

  function safeDecode(v) {
    try { return decodeURIComponent(String(v || '')); } catch (e) { return String(v || ''); }
  }

  function isActiveRoute(seq) {
    return seq === undefined || seq === routeRenderSeq;
  }

  function isServiceAdmin(dash) {
    return !!(
      (dash && (dash.unlimitedCredits || (dash.user && dash.user.isAdmin)))
      || (typeof isAdmin === 'function' && isAdmin())
    );
  }

  function matchesTown(primaryTown, coverageAreas, selectedTown, extraTown) {
    const t = String(selectedTown || '').trim().toLowerCase();
    if (!t || t === 'all') return true;
    if (String(primaryTown || '').toLowerCase() === t) return true;
    if (extraTown && String(extraTown).toLowerCase() === t) return true;
    return (coverageAreas || []).some(a => {
      const s = String(a || '').toLowerCase();
      return s === t || s.includes(t);
    });
  }

  function buildDirectoryHref() {
    const qs = new URLSearchParams();
    if (catalogState.q.trim()) qs.set('q', catalogState.q.trim());
    if (catalogState.town && catalogState.town !== 'all') qs.set('town', catalogState.town);
    if (catalogState.cat && catalogState.cat !== 'all') qs.set('cat', catalogState.cat);
    if (catalogState.mobile) qs.set('mobile', '1');
    return '#/services/providers' + (qs.toString() ? '?' + qs.toString() : '');
  }

  async function ensureSessionReady() {
    if (typeof MMDigital === 'object' && typeof MMDigital.syncSession === 'function') {
      try { await MMDigital.syncSession(); } catch (e) { /* allow graceful fallback */ }
    }
  }

  async function api(url, opts) {
    const o = opts || {};
    const execFetch = async tryRefresh => {
      if (tryRefresh && typeof MMDigital === 'object' && typeof MMDigital.syncSession === 'function') {
        try { await MMDigital.syncSession(); } catch (e) { /* ignore */ }
      }
      const headers = await authHeaders(o.body !== undefined ? { 'Content-Type': 'application/json' } : {}, tryRefresh);
      return fetch(url, {
        method: o.method || 'GET',
        headers,
        credentials: 'same-origin',
        body: o.body !== undefined ? JSON.stringify(o.body) : undefined
      });
    };

    let res = await execFetch(false);
    if (res.status === 401 && !o._retried) {
      res = await execFetch(true);
    }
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
    return `<span class="sv-verified${large ? ' lg' : ''}" title="Platform verification completed by MorionMarket Admin">✓ MorionMarket Verified</span>`;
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

  // Large files go straight to Supabase Storage (see window.MMUpload in data.js).
  // Pending items keep the File plus a data URL preview for the chips only.
  async function uploadPendingImage(item, scope) {
    if (!item) return item;
    if (item.file) return { fileName: item.fileName || item.file.name, uploadKey: await window.MMUpload.upload(item.file, scope || 'media-image') };
    if (item.uploadKey) return { fileName: item.fileName, uploadKey: item.uploadKey };
    if (item.url) return item.url;
    if (item.dataUrl) return { fileName: item.fileName, dataUrl: item.dataUrl };
    return item;
  }
  async function uploadPendingDoc(item) {
    if (!item) return item;
    if (item.file) {
      return {
        fileName: item.fileName || item.file.name,
        mime: item.mime || item.file.type || '',
        label: item.label || 'Supporting Document',
        uploadKey: await window.MMUpload.upload(item.file, 'service-doc')
      };
    }
    if (item.uploadKey) return item;
    return { fileName: item.fileName, label: item.label, dataUrl: item.dataUrl };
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
      const headers = await authHeaders();
      const res = await fetch('/api/services/private-doc/' + encodeURIComponent(docId), {
        headers,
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
    if (localU && typeof isAdmin === 'function' && isAdmin()) {
      return `<section class="wrap sv-wrap">
        <div class="panel" style="max-width:480px;margin:12px auto">
          <h2 style="margin:0 0 6px">${esc(heading)}</h2>
          <p style="color:var(--muted);margin:0 0 12px">Recognized administrator: <b>${esc(localU.email)}</b>. Enter your admin password once to unlock Verified Services.</p>
          <form id="svAdminQuickUnlock">
            <div class="sv-field" style="margin-bottom:12px">
              <label for="svAdminQuickPass">Admin Password</label>
              <input id="svAdminQuickPass" type="password" minlength="6" required placeholder="Enter admin password" autocomplete="current-password">
            </div>
            <div class="split-actions">
              <button class="btn" type="submit" id="svAdminQuickBtn">Unlock Verified Services</button>
              <a class="btn line" href="#/services">Back to Services</a>
            </div>
          </form>
        </div>
      </section>`;
    }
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
    const qf = document.getElementById('svAdminQuickUnlock');
    if (qf) {
      qf.addEventListener('submit', async ev => {
        ev.preventDefault();
        const localU = typeof currentUser === 'function' ? currentUser() : null;
        const pass = document.getElementById('svAdminQuickPass')?.value || '';
        const qbtn = document.getElementById('svAdminQuickBtn');
        if (!localU || !pass) return;
        if (qbtn) { qbtn.disabled = true; qbtn.textContent = 'Unlocking…'; }
        const dig = typeof MMDigital === 'object' ? MMDigital : (window.MMDigital || null);
        const res = dig && typeof dig.onAuthSuccess === 'function'
          ? await dig.onAuthSuccess('in', localU.email, pass, localU.name || 'Lemuel Benjamin Malate')
          : { ok: false, error: 'Auth service unavailable.' };
        if (res && res.ok) {
          toast('Admin access unlocked across all portals.', 'ok');
          if (document.getElementById('svAdminRoot')) mountAdminServices();
          else if (typeof render === 'function') render();
        } else {
          if (qbtn) { qbtn.disabled = false; qbtn.textContent = 'Unlock Verified Services'; }
          toast((res && res.error) || 'Incorrect admin password.', 'bad');
        }
      });
    }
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
  let catalogReqSeq = 0;
  let dirReqSeq = 0;

  function getFilteredCategories(qText) {
    const all = (catalogData && catalogData.categories) || [];
    const needle = String(qText || '').trim().toLowerCase();
    if (!needle) return all;
    return all.filter(c => {
      const hay = [c.name, c.description, c.slug].join(' ').toLowerCase();
      return hay.includes(needle);
    });
  }

  function getFilteredSpotlightProviders(qText, town, mobile) {
    const list = (catalogData && (catalogData.matchingProviders || catalogData.spotlightProviders)) || [];
    const needle = String(qText || '').trim().toLowerCase();
    const selTown = town !== undefined ? town : catalogState.town;
    const onlyMob = mobile !== undefined ? mobile : catalogState.mobile;
    return list.filter(p => {
      if (!matchesTown(p.municipality, p.coverageAreas, selTown)) return false;
      if (onlyMob && !p.mobileService) return false;
      if (catalogState.cat && catalogState.cat !== 'all') {
        const ids = (p.stats && p.stats.categoryIds) || [];
        if (ids.length && !ids.includes(catalogState.cat)) return false;
      }
      if (!needle) return true;
      const hay = [
        p.displayName, p.fullName, p.description, p.municipality, p.barangay,
        ...(p.coverageAreas || []), ...(p.credentials || []), ...(p.categoryNames || [])
      ].join(' ').toLowerCase();
      return hay.includes(needle);
    }).slice(0, 6);
  }

  function getFilteredLoadedServices() {
    const list = (catalogData && catalogData.services) || [];
    const needle = String(catalogState.q || '').trim().toLowerCase();
    return list.filter(s => {
      if (catalogState.cat && catalogState.cat !== 'all' && s.categoryId !== catalogState.cat) return false;
      if (!matchesTown(s.municipality, s.coverageAreas, catalogState.town, s.providerMunicipality)) return false;
      if (catalogState.mobile && !s.mobileService) return false;
      if (!needle) return true;
      const hay = [
        s.title, s.description, s.categoryName, s.providerName,
        s.municipality, s.providerMunicipality, ...(s.coverageAreas || []),
        ...(s.credentials || [])
      ].join(' ').toLowerCase();
      return hay.includes(needle);
    });
  }

  function renderCategoriesGridHtml() {
    const filtered = getFilteredCategories(catalogState.q);
    if (!filtered.length) {
      return `<div class="sv-empty" style="padding:22px 16px">
        <p style="margin:0 0 10px">No service category matches "<b>${esc(catalogState.q.trim())}</b>".</p>
        <button class="btn sm line" type="button" id="svResetFilters">Clear search</button>
      </div>`;
    }
    return `<div class="sv-cat-grid">
      ${filtered.map(c => `<button type="button" class="sv-cat-tile ${catalogState.cat === c.id ? 'on' : ''}" data-sv-cat="${esc(c.id)}">
        <span class="sv-cat-ico">${esc(c.ico)}</span>
        <span><b>${esc(c.name)}</b><small>${c.count} ${c.count === 1 ? 'listing' : 'listings'}</small></span>
      </button>`).join('')}
    </div>`;
  }

  function renderSpotlightSectionHtml() {
    if (!catalogData) return '';
    const hasFilter = !!(catalogState.q.trim() || catalogState.cat !== 'all' || catalogState.town !== 'all' || catalogState.mobile);
    const pros = getFilteredSpotlightProviders(catalogState.q, catalogState.town, catalogState.mobile);
    if (!pros.length && !hasFilter) return '';
    if (!pros.length && catalogData.totals.providers === 0) return '';
    const townLabel = catalogState.town !== 'all' ? ` in ${catalogState.town}` : '';
    return `<div style="margin-top:30px">
      <div class="block-head row" style="margin-bottom:12px">
        <div>
          <h2 style="margin:0">${hasFilter ? `Matching Verified Providers (${pros.length})${esc(townLabel)}` : 'Verified Service Providers'}</h2>
          <p style="margin:2px 0 0;color:var(--muted)">Reviewed local professionals and contractors serving ${catalogState.town !== 'all' ? esc(catalogState.town) : 'Marinduque'}.</p>
        </div>
        <a class="btn sm line" id="svSpotlightDirLink" href="${esc(buildDirectoryHref())}">Browse all (${catalogData.totals.providers})</a>
      </div>
      ${pros.length
        ? `<div class="sv-prov-grid">${pros.map(renderProviderCard).join('')}</div>`
        : `<div class="sv-empty" style="padding:20px 16px"><p style="margin:0">No verified providers match your current search${esc(townLabel)}.</p></div>`}
    </div>`;
  }

  const FALLBACK_CATEGORIES = [
    { id: 'srv_cat_ac', slug: 'air-conditioning', name: 'Air Conditioning Services', ico: '❄️', description: 'Installation, cleaning, freon recharge, and AC repair.', count: 0 },
    { id: 'srv_cat_solar', slug: 'solar-installation', name: 'Solar Installation', ico: '☀️', description: 'Residential and commercial solar panels, inverters, and maintenance.', count: 0 },
    { id: 'srv_cat_electrical', slug: 'electrical-services', name: 'Electrical Services', ico: '⚡', description: 'Wiring, breakers, lighting, troubleshooting, and upgrades.', count: 0 },
    { id: 'srv_cat_plumbing', slug: 'plumbing', name: 'Plumbing', ico: '🔧', description: 'Leak repair, pipes, water pumps, drainage, and fixtures.', count: 0 },
    { id: 'srv_cat_construction', slug: 'construction', name: 'Construction', ico: '🏗️', description: 'Masonry, carpentry, welding, and structural building works.', count: 0 },
    { id: 'srv_cat_renovation', slug: 'home-renovation', name: 'Home Renovation', ico: '🏠', description: 'Remodeling, tiling, ceiling work, painting, and extensions.', count: 0 },
    { id: 'srv_cat_cctv', slug: 'cctv-installation', name: 'CCTV Installation', ico: '📹', description: 'Security cameras, NVR/DVR setups, access control, and alarms.', count: 0 },
    { id: 'srv_cat_it', slug: 'computer-it-services', name: 'Computer and IT Services', ico: '💻', description: 'PC/laptop repair, networking, Wi-Fi setup, and IT support.', count: 0 },
    { id: 'srv_cat_appliance', slug: 'appliance-repair', name: 'Appliance Repair', ico: '🔌', description: 'Refrigerators, washing machines, TVs, fans, and kitchen units.', count: 0 },
    { id: 'srv_cat_cleaning', slug: 'cleaning-services', name: 'Cleaning Services', ico: '🧹', description: 'Deep cleaning, post-construction cleanup, sofa and tank cleaning.', count: 0 },
    { id: 'srv_cat_pest', slug: 'pest-control', name: 'Pest Control', ico: '🛡️', description: 'Termite treatment, general disinfection, and pest management.', count: 0 },
    { id: 'srv_cat_roofing', slug: 'roofing-waterproofing', name: 'Roofing and Waterproofing', ico: '🧱', description: 'Roof installation, leak sealing, gutters, and deck waterproofing.', count: 0 },
    { id: 'srv_cat_interior', slug: 'furniture-interior-design', name: 'Furniture and Interior Design', ico: '🪑', description: 'Custom cabinetry, upholstery, furniture repair, and interior layout.', count: 0 },
    { id: 'srv_cat_auto', slug: 'automotive-services', name: 'Automotive Services', ico: '🚗', description: 'Mechanics, electrical diagnostics, detailing, and vulcanizing.', count: 0 },
    { id: 'srv_cat_landscaping', slug: 'landscaping', name: 'Landscaping', ico: '🌿', description: 'Garden design, lawn care, tree trimming, and outdoor upkeep.', count: 0 },
    { id: 'srv_cat_photo', slug: 'photography', name: 'Photography', ico: '📷', description: 'Events, portraits, product shoots, drone and video coverage.', count: 0 },
    { id: 'srv_cat_printing', slug: 'printing-services', name: 'Printing Services', ico: '🖨️', description: 'Tarpaulins, shirts, decals, business cards, and documents.', count: 0 },
    { id: 'srv_cat_events', slug: 'event-services', name: 'Event Services', ico: '🎉', description: 'Sound system, catering setup, styling, hosting, and coordination.', count: 0 }
  ];

  function buildFallbackCatalog() {
    return {
      _offline: true,
      listingFeePhp: 10,
      towns: MARINDUQUE_TOWNS.slice(),
      verificationDisclosure: DEFAULT_DISCLOSURE,
      categories: FALLBACK_CATEGORIES.map(c => ({ ...c })),
      services: [],
      spotlightProviders: [],
      matchingProviders: [],
      totals: { services: 0, providers: 0, categories: FALLBACK_CATEGORIES.length, reviews: 0 }
    };
  }

  function buildFallbackDirectory() {
    return {
      _offline: true,
      providers: [],
      towns: MARINDUQUE_TOWNS.slice(),
      categories: FALLBACK_CATEGORIES.map(c => ({ ...c })),
      verificationDisclosure: DEFAULT_DISCLOSURE
    };
  }

  function renderQuickMatchesHtml(needle, matchedCats, matchedPros, town) {
    const hasTown = !!(town && town !== 'all');
    if (!needle && !hasTown) return '';
    const showCats = !!needle && matchedCats.length > 0;
    const showPros = matchedPros.length > 0;
    if (!showCats && !showPros) return '';
    return `<div class="panel" style="margin-bottom:16px;padding:12px 14px">
      ${showCats ? `<div style="margin-bottom:${showPros ? '10px' : '0'}">
        <div style="font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:.04em;color:var(--muted);margin-bottom:6px">Matching Categories (${matchedCats.length})</div>
        <div style="display:flex;flex-wrap:wrap;gap:6px">
          ${matchedCats.slice(0, 8).map(c => `<button type="button" class="btn sm ${catalogState.cat === c.id ? '' : 'line'}" data-sv-cat="${esc(c.id)}">${esc(c.ico)} ${esc(c.name)} (${c.count})</button>`).join('')}
        </div>
      </div>` : ''}
      ${showPros ? `<div>
        <div style="font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:.04em;color:var(--muted);margin-bottom:6px">Matching Verified Providers${hasTown ? ' in ' + esc(town) : ''} (${matchedPros.length})</div>
        <div style="display:flex;flex-wrap:wrap;gap:6px">
          ${matchedPros.slice(0, 6).map(p => `<a class="btn sm line" href="#/services/provider/${encodeURIComponent(p.id)}">✓ ${esc(p.displayName)} · ${esc(p.municipality)}</a>`).join('')}
        </div>
      </div>` : ''}
    </div>`;
  }

  function syncHomeLiveSections() {
    if (!catalogData) return;
    const matchedCats = getFilteredCategories(catalogState.q);
    const matchedPros = getFilteredSpotlightProviders(catalogState.q, catalogState.town, catalogState.mobile);
    const matchedSrvs = getFilteredLoadedServices();
    const needle = catalogState.q.trim();
    const townSuffix = catalogState.town !== 'all' ? ` in ${catalogState.town}` : '';

    const meta = document.getElementById('svFilterMeta');
    if (meta) {
      meta.textContent = (needle || catalogState.town !== 'all')
        ? `${matchedSrvs.length} ${matchedSrvs.length === 1 ? 'service' : 'services'} · ${matchedPros.length} ${matchedPros.length === 1 ? 'provider' : 'providers'}${needle ? ` · ${matchedCats.length} ${matchedCats.length === 1 ? 'category' : 'categories'}` : ''}${townSuffix}`
        : `${matchedSrvs.length} verified ${matchedSrvs.length === 1 ? 'service' : 'services'}`;
    }

    const heroDirLink = document.getElementById('svHeroDirLink');
    if (heroDirLink) heroDirLink.href = buildDirectoryHref();

    const qmBox = document.getElementById('svQuickMatches');
    if (qmBox) qmBox.innerHTML = renderQuickMatchesHtml(needle, matchedCats, matchedPros, catalogState.town);

    const resBox = document.getElementById('svCatalogResults');
    if (resBox) resBox.innerHTML = renderCatalogResultsHtml(matchedSrvs);

    const provBox = document.getElementById('svProvidersSection');
    if (provBox) provBox.innerHTML = renderSpotlightSectionHtml();

    const catWrap = document.getElementById('svCatGridWrap');
    if (catWrap) catWrap.innerHTML = renderCategoriesGridHtml();

    const catSub = document.getElementById('svCatSubtitle');
    if (catSub) {
      const totalCats = (catalogData.categories || []).length;
      catSub.textContent = needle
        ? `Showing ${matchedCats.length} of ${totalCats} categories matching "${needle}".`
        : 'Select a category to filter verified listings and providers instantly.';
    }

    const clearCatBtn = document.getElementById('svClearCatBtn');
    if (clearCatBtn) clearCatBtn.hidden = catalogState.cat === 'all';
  }

  async function mountHome(params, routeSeq) {
    const host = document.getElementById('svRoot');
    if (!host) return;
    if (params) {
      if (params.get('q') !== null) catalogState.q = params.get('q');
      if (params.get('cat')) catalogState.cat = params.get('cat');
      if (params.get('town')) catalogState.town = params.get('town');
      if (params.get('mobile') === '1') catalogState.mobile = true;
    }
    const seq = ++catalogReqSeq;
    try {
      const qs = new URLSearchParams();
      if (catalogState.q.trim()) qs.set('q', catalogState.q.trim());
      if (catalogState.cat && catalogState.cat !== 'all') qs.set('cat', catalogState.cat);
      if (catalogState.town && catalogState.town !== 'all') qs.set('town', catalogState.town);
      if (catalogState.mobile) qs.set('mobile', '1');
      if (catalogState.sort) qs.set('sort', catalogState.sort);
      const data = await api('/api/services/catalog' + (qs.toString() ? '?' + qs.toString() : ''));
      if (seq !== catalogReqSeq || !isActiveRoute(routeSeq)) return;
      if (data.storageMode === 'ephemeral') {
        data.categories = applyClientCategoryFallback(data.categories, true);
        if (data.totals) data.totals.categories = data.categories.length;
      }
      catalogData = data;
      paintHome(host);
    } catch (err) {
      if (seq !== catalogReqSeq || !isActiveRoute(routeSeq)) return;
      const fb = buildFallbackCatalog();
      fb.categories = applyClientCategoryFallback(fb.categories, true);
      fb.totals.categories = fb.categories.length;
      catalogData = fb;
      paintHome(host);
    }
  }

  async function refreshHomeResultsOnly() {
    // Filter categories, loaded services, and loaded providers immediately before API completes.
    syncHomeLiveSections();
    if (catalogData && catalogData._offline) return;
    const seq = ++catalogReqSeq;
    const myRoute = routeRenderSeq;
    const qs = new URLSearchParams();
    if (catalogState.q.trim()) qs.set('q', catalogState.q.trim());
    if (catalogState.cat && catalogState.cat !== 'all') qs.set('cat', catalogState.cat);
    if (catalogState.town && catalogState.town !== 'all') qs.set('town', catalogState.town);
    if (catalogState.mobile) qs.set('mobile', '1');
    if (catalogState.sort) qs.set('sort', catalogState.sort);
    try {
      const data = await api('/api/services/catalog' + (qs.toString() ? '?' + qs.toString() : ''));
      if (seq !== catalogReqSeq || !isActiveRoute(myRoute)) return;
      catalogData = data;
      syncHomeLiveSections();
    } catch (err) {
      if (seq === catalogReqSeq && isActiveRoute(myRoute)) toast(err.message, 'bad');
    }
  }

  function renderCatalogResultsHtml(filteredList) {
    if (!catalogData) return '';
    const items = filteredList || getFilteredLoadedServices();
    if (!items.length) {
      const filtered = catalogState.q || catalogState.cat !== 'all' || catalogState.town !== 'all' || catalogState.mobile;
      const townSuffix = catalogState.town !== 'all' ? ` in ${esc(catalogState.town)}` : '';
      return `<div class="sv-empty">
        <div style="font-size:34px">🛠️</div>
        <h3>${filtered ? `No verified services match those filters${townSuffix}` : 'No published service listings yet'}</h3>
        <p>${filtered
          ? 'Check matching categories or verified providers below, try another municipality, or clear your filters to view everything.'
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
    const towns = (d.towns && d.towns.length) ? d.towns : MARINDUQUE_TOWNS;
    host.innerHTML = `<section class="wrap sv-wrap">
      <div class="sv-hero">
        <div class="sv-hero-inner">
          <div>
            <span class="sv-kicker">Marinduque · Verified Services Portal</span>
            <h1>Trusted local services, reviewed before listing.</h1>
            <p class="sv-hero-lead">Find admin-verified technicians, contractors, repair specialists, and creative pros across Boac, Mogpog, Gasan, Buenavista, Torrijos, and Santa Cruz.</p>
            <div class="sv-searchbar">
              <input id="svSearchInput" type="search" placeholder="Search services, verified providers, or categories (e.g. aircon, solar)…" value="${esc(catalogState.q)}" aria-label="Search verified services, providers, and categories" autocomplete="off">
              <button class="sv-search-clear" type="button" id="svSearchClear" aria-label="Clear search" ${catalogState.q ? '' : 'hidden'}>×</button>
              <span class="sv-searchbar-sep" aria-hidden="true"></span>
              <select id="svHeroTownSel" aria-label="Filter by municipality">
                <option value="all">All municipalities</option>
                ${towns.map(t => `<option value="${esc(t)}" ${catalogState.town === t ? 'selected' : ''}>📍 ${esc(t)}</option>`).join('')}
              </select>
              <button class="btn sm" type="button" id="svSearchGo">Search</button>
            </div>
            <div class="sv-hero-actions">
              <a class="btn sm sun" href="#/services/provider">Offer Services — Free Registration</a>
              <a class="btn sm line" id="svHeroDirLink" style="background:rgba(255,255,255,.12);color:#fff;border-color:rgba(255,255,255,.32)" href="${esc(buildDirectoryHref())}">Verified Providers Directory</a>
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
        <span class="sv-filters-meta" id="svFilterMeta"></span>
      </div>

      ${d._offline ? `<div class="panel" style="margin-bottom:14px;display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between;background:#fef3c7;border-color:#fcd34d">
        <span style="font-size:13.5px;color:#92400e">Unable to reach the live services server right now. You can still browse and search the 18 service categories below.</span>
        <button class="btn sm line" type="button" id="svRetryHome">Retry connection</button>
      </div>` : ''}

      <div id="svQuickMatches"></div>

      <div id="svCatalogResults"></div>

      <div id="svProvidersSection"></div>

      <div style="margin-top:34px">
        <div class="block-head row" style="margin-bottom:12px">
          <div>
            <h2 style="margin:0">Browse by Service Category</h2>
            <p id="svCatSubtitle" style="margin:2px 0 0;color:var(--muted)"></p>
          </div>
          <button class="btn sm line" type="button" id="svClearCatBtn" ${catalogState.cat === 'all' ? 'hidden' : ''}>Show all categories</button>
        </div>
        <div id="svCatGridWrap"></div>
      </div>

      <p class="sv-disclosure"><strong>Verification note:</strong> ${esc(d.verificationDisclosure)}</p>
    </section>`;

    syncHomeLiveSections();

    const searchInput = document.getElementById('svSearchInput');
    const clearBtn = document.getElementById('svSearchClear');
    const goBtn = document.getElementById('svSearchGo');
    const onSearchChange = immediate => {
      catalogState.q = searchInput.value;
      clearBtn.hidden = !catalogState.q;
      // Instant synchronous filtering for categories & cached providers on every keystroke.
      syncHomeLiveSections();
      clearTimeout(searchDebounce);
      if (immediate) refreshHomeResultsOnly();
      else searchDebounce = setTimeout(refreshHomeResultsOnly, 150);
    };
    searchInput.addEventListener('input', () => onSearchChange(false));
    searchInput.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); onSearchChange(true); }
      else if (e.key === 'Escape' && searchInput.value) { searchInput.value = ''; onSearchChange(true); }
    });
    goBtn.addEventListener('click', () => onSearchChange(true));
    clearBtn.addEventListener('click', () => { searchInput.value = ''; onSearchChange(true); searchInput.focus(); });

    const heroTownSel = document.getElementById('svHeroTownSel');
    const barTownSel = document.getElementById('svTownSel');
    const syncTown = val => {
      catalogState.town = val || 'all';
      if (heroTownSel && heroTownSel.value !== catalogState.town) heroTownSel.value = catalogState.town;
      if (barTownSel && barTownSel.value !== catalogState.town) barTownSel.value = catalogState.town;
      refreshHomeResultsOnly();
    };
    if (heroTownSel) heroTownSel.addEventListener('change', e => syncTown(e.target.value));
    document.getElementById('svCatSel').addEventListener('change', e => { catalogState.cat = e.target.value; refreshHomeResultsOnly(); });
    if (barTownSel) barTownSel.addEventListener('change', e => syncTown(e.target.value));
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
        if (e.target.id === 'svResetFilters') {
          catalogState = { q: '', cat: 'all', town: 'all', mobile: false, sort: 'featured' };
          paintHome(host);
          refreshHomeResultsOnly();
          return;
        }
        if (e.target.id === 'svClearCatBtn') {
          catalogState.cat = 'all';
          const sel = document.getElementById('svCatSel');
          if (sel) sel.value = 'all';
          refreshHomeResultsOnly();
          return;
        }
        if (e.target.id === 'svRetryHome') {
          mountHome(null, routeRenderSeq);
        }
      });
    }
  }

  /* ================= 2. VERIFIED PROVIDERS DIRECTORY (#/services/providers) ================= */
  function getFilteredLoadedProviders() {
    const list = (dirData && dirData.providers) || [];
    const needle = String(dirState.q || '').trim().toLowerCase();
    return list.filter(p => {
      if (!matchesTown(p.municipality, p.coverageAreas, dirState.town)) return false;
      if (dirState.cat !== 'all') {
        const ids = (p.stats && p.stats.categoryIds) || [];
        if (ids.length && !ids.includes(dirState.cat)) return false;
      }
      if (dirState.mobile && !p.mobileService) return false;
      if (!needle) return true;
      const hay = [
        p.displayName, p.fullName, p.description, p.municipality, p.barangay,
        ...(p.coverageAreas || []), ...(p.credentials || []), ...(p.categoryNames || [])
      ].join(' ').toLowerCase();
      return hay.includes(needle);
    });
  }

  function syncDirectoryLiveResults(overrideList) {
    const box = document.getElementById('svDirResults');
    const meta = document.getElementById('svDirMeta');
    if (!box) return;
    const list = overrideList || getFilteredLoadedProviders();
    const townSuffix = dirState.town !== 'all' ? ` in ${dirState.town}` : '';
    const hasFilter = !!(dirState.q.trim() || dirState.town !== 'all' || dirState.cat !== 'all' || dirState.mobile);
    if (meta) {
      meta.textContent = `${list.length} verified ${list.length === 1 ? 'provider' : 'providers'}${townSuffix}`;
    }
    box.innerHTML = list.length
      ? `<div class="sv-prov-grid">${list.map(renderProviderCard).join('')}</div>`
      : `<div class="sv-empty"><div style="font-size:32px">🧭</div><h3>No verified providers found${esc(townSuffix)}</h3><p>${hasFilter
          ? 'No active, admin-verified professionals match your current keyword or municipality filter.'
          : 'Approved service providers will appear here once reviewed and verified by the admin.'}</p><div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap">${hasFilter ? '<button class="btn sm line" type="button" id="svDirReset">Clear filters</button>' : ''}<a class="btn sm sun" href="#/services/provider">Register Free</a></div></div>`;
  }

  async function refreshDirectoryResultsOnly() {
    syncDirectoryLiveResults();
    if (dirData && dirData._offline) return;
    const seq = ++dirReqSeq;
    const myRoute = routeRenderSeq;
    const qs = new URLSearchParams();
    if (dirState.q.trim()) qs.set('q', dirState.q.trim());
    if (dirState.town !== 'all') qs.set('town', dirState.town);
    if (dirState.cat !== 'all') qs.set('cat', dirState.cat);
    if (dirState.mobile) qs.set('mobile', '1');
    qs.set('sort', dirState.sort);
    try {
      const data = await api('/api/services/providers?' + qs.toString());
      if (seq !== dirReqSeq || !isActiveRoute(myRoute)) return;
      dirData = data;
      syncDirectoryLiveResults(data.providers || []);
    } catch (err) {
      if (seq === dirReqSeq && isActiveRoute(myRoute)) toast(err.message, 'bad');
    }
  }

  function paintDirectory(host) {
    const data = dirData || buildFallbackDirectory();
    const towns = (data.towns && data.towns.length) ? data.towns : MARINDUQUE_TOWNS;
    const categories = (data.categories && data.categories.length) ? data.categories : FALLBACK_CATEGORIES;
    host.innerHTML = `<section class="wrap sv-wrap">
      <div class="block-head row" style="margin-bottom:14px">
        <div>
          <a href="#/services" style="font-size:13px;color:var(--brand)">← Back to Verified Services</a>
          <h1 style="margin:4px 0 2px">Verified Service Providers Directory</h1>
          <p style="margin:0;color:var(--muted)">Only active, admin-verified professionals and businesses appear here.</p>
        </div>
        <a class="btn sm sun" href="#/services/provider">Become a Verified Provider (Free)</a>
      </div>

      <div class="sv-searchbar sv-dir-searchbar" style="margin-bottom:12px">
        <input type="search" id="svDirQ" placeholder="Search provider name, trade, skill, credential, or barangay…" value="${esc(dirState.q)}" aria-label="Search verified service providers" autocomplete="off">
        <button type="button" id="svDirClear" class="sv-search-clear" aria-label="Clear provider search" ${dirState.q ? '' : 'hidden'}>×</button>
        <span class="sv-searchbar-sep" aria-hidden="true"></span>
        <select id="svDirTown" aria-label="Filter providers by municipality">
          <option value="all">All municipalities</option>
          ${towns.map(t => `<option value="${esc(t)}" ${dirState.town === t ? 'selected' : ''}>📍 ${esc(t)}</option>`).join('')}
        </select>
        <button class="btn sm" type="button" id="svDirGo">Search</button>
      </div>

      <div class="sv-filters">
        <select id="svDirCat" aria-label="Filter providers by category">
          <option value="all">All categories (${categories.length})</option>
          ${categories.map(c => `<option value="${esc(c.id)}" ${dirState.cat === c.id ? 'selected' : ''}>${esc(c.ico)} ${esc(c.name)}</option>`).join('')}
        </select>
        <label class="sv-check"><input type="checkbox" id="svDirMob" ${dirState.mobile ? 'checked' : ''}> Mobile / home service</label>
        <select id="svDirSort" aria-label="Sort providers">
          <option value="featured" ${dirState.sort === 'featured' ? 'selected' : ''}>Featured</option>
          <option value="rating" ${dirState.sort === 'rating' ? 'selected' : ''}>Highest rated</option>
          <option value="services" ${dirState.sort === 'services' ? 'selected' : ''}>Most listings</option>
          <option value="newest" ${dirState.sort === 'newest' ? 'selected' : ''}>Recently verified</option>
        </select>
        <span class="sv-filters-meta" id="svDirMeta"></span>
      </div>

      ${data._offline ? `<div class="panel" style="margin-bottom:14px;display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between;background:#fef3c7;border-color:#fcd34d">
        <span style="font-size:13.5px;color:#92400e">Unable to reach the live providers directory right now. Retry below once the server is available.</span>
        <button class="btn sm line" type="button" id="svDirRetry">Retry connection</button>
      </div>` : ''}

      <div id="svDirResults"></div>
      <p class="sv-disclosure"><strong>Verification note:</strong> ${esc(data.verificationDisclosure || DEFAULT_DISCLOSURE)}</p>
    </section>`;

    syncDirectoryLiveResults(data.providers || []);

    const qEl = document.getElementById('svDirQ');
    const clearEl = document.getElementById('svDirClear');
    const goEl = document.getElementById('svDirGo');
    const triggerDir = immediate => {
      dirState.q = qEl.value;
      clearEl.hidden = !dirState.q;
      syncDirectoryLiveResults();
      clearTimeout(searchDebounce);
      if (immediate) refreshDirectoryResultsOnly();
      else searchDebounce = setTimeout(refreshDirectoryResultsOnly, 150);
    };
    qEl.addEventListener('input', () => triggerDir(false));
    qEl.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); triggerDir(true); }
      else if (e.key === 'Escape' && qEl.value) { qEl.value = ''; triggerDir(true); }
    });
    goEl.addEventListener('click', () => triggerDir(true));
    clearEl.addEventListener('click', () => { qEl.value = ''; triggerDir(true); qEl.focus(); });
    document.getElementById('svDirTown').addEventListener('change', e => { dirState.town = e.target.value; refreshDirectoryResultsOnly(); });
    document.getElementById('svDirCat').addEventListener('change', e => { dirState.cat = e.target.value; refreshDirectoryResultsOnly(); });
    document.getElementById('svDirMob').addEventListener('change', e => { dirState.mobile = e.target.checked; refreshDirectoryResultsOnly(); });
    document.getElementById('svDirSort').addEventListener('change', e => { dirState.sort = e.target.value; refreshDirectoryResultsOnly(); });

    if (!host.dataset.svDirBound) {
      host.dataset.svDirBound = '1';
      host.addEventListener('click', e => {
        if (e.target.id === 'svDirReset') {
          dirState = { q: '', town: 'all', cat: 'all', mobile: false, sort: 'featured' };
          paintDirectory(host);
          refreshDirectoryResultsOnly();
        } else if (e.target.id === 'svDirRetry') {
          mountDirectory(null, routeRenderSeq);
        }
      });
    }
  }

  async function mountDirectory(params, routeSeq) {
    const host = document.getElementById('svRoot');
    if (!host) return;
    if (params) {
      if (params.get('q') !== null) dirState.q = params.get('q');
      if (params.get('town')) dirState.town = params.get('town');
      if (params.get('cat')) dirState.cat = params.get('cat');
      if (params.get('mobile') !== null) dirState.mobile = params.get('mobile') === '1';
      if (params.get('sort')) dirState.sort = params.get('sort');
    }
    const seq = ++dirReqSeq;
    try {
      const qs = new URLSearchParams();
      if (dirState.q.trim()) qs.set('q', dirState.q.trim());
      if (dirState.town !== 'all') qs.set('town', dirState.town);
      if (dirState.cat !== 'all') qs.set('cat', dirState.cat);
      if (dirState.mobile) qs.set('mobile', '1');
      qs.set('sort', dirState.sort);
      const data = await api('/api/services/providers?' + qs.toString());
      if (seq !== dirReqSeq || !isActiveRoute(routeSeq)) return;
      if (data.storageMode === 'ephemeral') {
        data.categories = applyClientCategoryFallback(data.categories, true);
      }
      dirData = data;
      paintDirectory(host);
    } catch (err) {
      if (seq !== dirReqSeq || !isActiveRoute(routeSeq)) return;
      const fb = buildFallbackDirectory();
      fb.categories = applyClientCategoryFallback(fb.categories, true);
      dirData = fb;
      paintDirectory(host);
    }
  }

  /* ================= 3. SERVICE DETAIL PAGE (#/services/item/:id) ================= */
  async function mountServiceDetail(id, routeSeq) {
    const host = document.getElementById('svRoot');
    if (!host) return;
    await ensureSessionReady();
    if (!isActiveRoute(routeSeq)) return;
    try {
      const data = await api('/api/services/items/' + encodeURIComponent(id));
      if (!isActiveRoute(routeSeq)) return;
      const s = data.service;
      const p = data.provider;
      const imgs = (Array.isArray(s.images) ? s.images : []).map(safeUrl).filter(Boolean);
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
        ${s.status && s.status !== 'published' ? `<div style="margin:0 0 12px;padding:8px 12px;border-radius:8px;background:#fff7ed;color:#9a3412;font-size:13px;border:1px solid #fed7aa">👁️ Preview mode — this listing is <b>${esc(s.status)}</b>. Only you and the admin can see it.</div>` : ''}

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
                ${allPortfolio.map(item => {
                  const pImg = safeUrl(item.url);
                  const pLink = safeUrl(item.link);
                  return `<div class="sv-port-item">
                  ${pImg ? `<img src="${esc(pImg)}" alt="${esc(item.title || 'Work sample')}" data-sv-zoom="${esc(pImg)}" data-sv-caption="${esc(item.title || '')}">` : ''}
                  <div class="sv-port-item-body">
                    <b>${esc(item.title || 'Project sample')}</b>
                    ${item.caption ? `<p style="margin:3px 0 0;color:var(--muted)">${esc(item.caption)}</p>` : ''}
                    ${pLink ? `<a href="${esc(pLink)}" target="_blank" rel="noopener noreferrer" style="font-size:12px;color:var(--brand)">External sample ↗</a>` : ''}
                  </div>
                </div>`;
                }).join('')}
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
          const src = safeUrl(btn.dataset.svThumb);
          if (!src) return;
          const mainImg = document.getElementById('svMainImg');
          const wrap = document.getElementById('svMainImgWrap');
          if (mainImg) mainImg.src = src;
          if (wrap) wrap.dataset.svZoom = src;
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
          if (!hasActiveClientAuth()) { openAuth('in', 'Sign in to leave a review.'); return; }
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
            mountServiceDetail(id, routeRenderSeq);
          } catch (err) {
            if (err.status === 401 && typeof openAuth === 'function') { openAuth('in', 'Sign in to leave a review.'); return; }
            toast(err.message, 'bad');
          }
        });
      }
    } catch (err) {
      host.innerHTML = `<section class="wrap sv-wrap"><div class="panel"><h2>Service unavailable</h2><p style="color:var(--muted)">${esc(err.message)}</p><a class="btn sm line" href="#/services">Back to Services</a></div></section>`;
    }
  }

  function openInquiryModal(provider, service) {
    if (!hasActiveClientAuth()) { openAuth('in', 'Sign in to contact this verified provider.'); return; }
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
      } catch (err) {
        if (err.status === 401 && typeof openAuth === 'function') { closeModal(); openAuth('in', 'Sign in to contact this verified provider.'); return; }
        toast(err.message, 'bad');
      }
    });
  }

  function openQuoteModal(provider, service) {
    if (!hasActiveClientAuth()) { openAuth('in', 'Sign in to request a quotation.'); return; }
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
      } catch (err) {
        if (err.status === 401 && typeof openAuth === 'function') { closeModal(); openAuth('in', 'Sign in to request a quotation.'); return; }
        toast(err.message, 'bad');
      }
    });
  }

  function openReportModal(targetType, targetId, targetTitle) {
    if (!hasActiveClientAuth()) { openAuth('in', 'Sign in to submit a report.'); return; }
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
      } catch (err) {
        if (err.status === 401 && typeof openAuth === 'function') { closeModal(); openAuth('in', 'Sign in to submit a report.'); return; }
        toast(err.message, 'bad');
      }
    });
  }

  /* ================= 4. PUBLIC PROVIDER STOREFRONT (#/services/provider/:id) ================= */
  async function mountProviderStorefront(id, routeSeq) {
    const host = document.getElementById('svRoot');
    if (!host) return;
    await ensureSessionReady();
    if (!isActiveRoute(routeSeq)) return;
    try {
      const data = await api('/api/services/providers/' + encodeURIComponent(id));
      if (!isActiveRoute(routeSeq)) return;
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
  async function mountCustomerMy(routeSeq) {
    const host = document.getElementById('svRoot');
    if (!host) return;
    await ensureSessionReady();
    if (!isActiveRoute(routeSeq)) return;
    if (!hasActiveClientAuth()) {
      host.innerHTML = signInBridgeCard('My Service Inquiries & Quotes', 'Sign in to view inquiries and quotation requests you sent to verified local service providers.');
      wireBridgeButton();
      return;
    }
    try {
      const data = await api('/api/services/my');
      if (!isActiveRoute(routeSeq)) return;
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
      if (!isActiveRoute(routeSeq)) return;
      if (err.status === 401) {
        host.innerHTML = signInBridgeCard('My Service Inquiries & Quotes', 'Sign in to view inquiries and quotation requests you sent to verified local service providers.');
        wireBridgeButton();
        return;
      }
      host.innerHTML = `<section class="wrap sv-wrap"><div class="panel"><p style="color:#991b1b">${esc(err.message)}</p></div></section>`;
    }
  }

  /* ================= 6. PROVIDER REGISTRATION & DASHBOARD (#/services/provider) ================= */
  async function mountProviderDashboard(sub, routeSeq) {
    const host = document.getElementById('svRoot');
    if (!host) return;
    if (sub && PROVIDER_SUBVIEWS.has(sub)) providerTab = sub;
    await ensureSessionReady();
    if (!isActiveRoute(routeSeq)) return;
    if (!hasActiveClientAuth()) {
      host.innerHTML = signInBridgeCard('Service Provider Registration & Dashboard', 'Sign in once to manage your verified service listings.');
      wireBridgeButton();
      return;
    }
    try {
      providerDash = await api('/api/services/provider/dashboard');
      if (!isActiveRoute(routeSeq)) return;
      paintProviderDashboard(host);
    } catch (err) {
      if (!isActiveRoute(routeSeq)) return;
      if (err.status === 401) {
        host.innerHTML = signInBridgeCard('Service Provider Registration & Dashboard', 'Sign in once to manage your verified service listings.');
        wireBridgeButton();
        return;
      }
      host.innerHTML = `<section class="wrap sv-wrap">
        <div class="panel" style="max-width:560px;margin:12px auto">
          <h2 style="margin:0 0 6px">Unable to load Provider Dashboard</h2>
          <p style="color:var(--muted);margin:0 0 14px">${esc(err.message || 'The services server could not be reached right now.')}</p>
          <div class="split-actions">
            <button class="btn sm" type="button" id="svRetryProvDash">Retry</button>
            <a class="btn sm line" href="#/services">Back to Services</a>
            <a class="btn sm line" href="#/services/providers">Browse Providers</a>
          </div>
        </div>
      </section>`;
      const retryBtn = document.getElementById('svRetryProvDash');
      if (retryBtn) retryBtn.addEventListener('click', () => mountProviderDashboard(providerTab, routeRenderSeq));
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
      try {
        pendingAppLogo = { fileName: f.name, dataUrl: await readFileAsDataUrl(f), file: f };
        const hint = document.getElementById('svAppLogoHint');
        if (hint) hint.textContent = 'Selected: ' + f.name;
      } catch (err) {
        e.target.value = '';
        toast(err && err.message ? err.message : 'Could not read logo file.', 'bad');
      }
    });
    document.getElementById('svAppDocFile').addEventListener('change', async e => {
      for (const f of Array.from(e.target.files || [])) {
        if (pendingAppDocs.length >= 6) { toast('Up to 6 supporting documents allowed.', 'bad'); break; }
        if (f.size > 10 * 1024 * 1024) { toast(`${f.name} exceeds 10 MB.`, 'bad'); continue; }
        try {
          pendingAppDocs.push({ fileName: f.name, label: 'Supporting Document', dataUrl: await readFileAsDataUrl(f), file: f });
        } catch (err) {
          toast(err && err.message ? err.message : `Could not read ${f.name}.`, 'bad');
        }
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
        const logoPayload = pendingAppLogo ? await uploadPendingImage(pendingAppLogo, 'media-image') : null;
        const docsPayload = [];
        for (const d of pendingAppDocs) docsPayload.push(await uploadPendingDoc(d));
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
            logoUpload: logoPayload,
            supportingDocs: docsPayload
          }
        });
        toast('Application submitted for free admin verification!', 'ok');
        if (typeof MMDigital === 'object') MMDigital.refreshNotificationCount();
        mountProviderDashboard('overview', routeRenderSeq);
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
    const ownerAdmin = isServiceAdmin(providerDash);
    const newInq = providerDash.inquiries.filter(i => i.status === 'new').length;
    const pendQuotes = providerDash.quotes.filter(q => q.status === 'pending').length;

    const tabs = [
      ['overview', 'Overview'],
      ['services', `My Services (${providerDash.services.length})`],
      ['add', editingServiceId ? 'Edit Service' : '+ Add New Service'],
      ['approvals', 'Approval Status'],
      ['credits', ownerAdmin ? 'Listing Credits (∞)' : `Listing Credits (${c.available})`],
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
          <p style="margin:2px 0 0;color:var(--muted);font-size:13px">${ownerAdmin ? 'Admin Unlimited Publishing · ₱0 / listing' : 'Service Provider Dashboard'} · 📍 ${esc(p.municipality)}, ${esc(p.province)}</p>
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
    const ownerAdmin = isServiceAdmin(providerDash);
    const pendingSrv = providerDash.services.filter(s => ['pending_review', 'submitted', 'revision_required'].includes(s.status)).length;
    body.innerHTML = `
      <div class="sv-kpis">
        <div class="sv-kpi accent"><b>${ownerAdmin ? '∞' : c.available}</b><small>${ownerAdmin ? 'Unlimited Admin Credits (₱0)' : `Available credits (₱${c.available * 10} value)`}</small></div>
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
          <p style="margin:0 0 12px;color:var(--muted);font-size:13.5px">${ownerAdmin
            ? 'Signed in as administrator. You can publish unlimited service listings immediately at ₱0 fee with zero approval wait.'
            : 'Each new service listing reserves <b>1 credit (₱10)</b> on submission. Edits to existing listings are always free, and there is no monthly subscription.'}</p>
          <div class="split-actions">
            <button class="btn sm" type="button" data-go-ptab="add">${ownerAdmin ? 'Publish Service Now' : 'Create Service Listing'}</button>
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
    const ownerAdmin = isServiceAdmin(providerDash);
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
          ${s.status !== 'published' && s.status !== 'archived' ? `<a class="btn sm line" href="#/services/item/${encodeURIComponent(s.id)}">Preview</a>` : ''}
          ${s.status !== 'archived' ? `<button class="btn sm line" type="button" data-sv-edit="${esc(s.id)}">Edit (Free)</button>` : ''}
          ${['draft', 'rejected', 'revision_required'].includes(s.status) ? `<button class="btn sm sun" type="button" data-sv-submit="${esc(s.id)}">${ownerAdmin ? 'Publish Live (₱0)' : (s.creditState === 'reserved' ? 'Resubmit (Held Credit)' : 'Submit (1 Credit)')}</button>` : ''}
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
        const res = await api('/api/services/provider/services/' + encodeURIComponent(b.dataset.svSubmit), {
          method: 'PATCH', body: { action: 'submit' }
        });
        toast(res.service && res.service.status === 'published' ? 'Service published live immediately!' : 'Submitted for admin approval!', 'ok');
        mountProviderDashboard('approvals', routeRenderSeq);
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
        mountProviderDashboard('services', routeRenderSeq);
      } catch (err) { toast(err.message, 'bad'); }
    }));
  }

  function paintProviderServiceForm(body, host) {
    const existing = editingServiceId ? providerDash.services.find(s => s.id === editingServiceId) : null;
    const p = providerDash.provider;
    const ownerAdmin = isServiceAdmin(providerDash);
    const towns = providerDash.towns || ['Boac', 'Mogpog', 'Gasan', 'Buenavista', 'Torrijos', 'Santa Cruz'];
    const covSet = new Set(existing?.coverageAreas?.length ? existing.coverageAreas : (p.coverageAreas || [p.municipality || 'Boac']));
    pendingSrvImages = (existing?.images || []).map(u => ({ url: u, fileName: 'Existing photo' }));
    const pType = existing?.priceType || 'fixed';

    body.innerHTML = `<div class="panel">
      <h2 style="margin:0 0 4px">${existing ? 'Edit Service Listing (Free — No Extra Credit)' : (ownerAdmin ? 'Publish New Service Listing (Admin Unlimited)' : 'Add New Service Listing')}</h2>
      <p style="margin:0 0 14px;color:var(--muted);font-size:13.5px">${ownerAdmin
        ? 'Signed in as administrator: <b>Unlimited credits (₱0)</b> · Publishes live immediately with no approval wait.'
        : `Available credits: <b>${providerDash.credits.available}</b> (₱10 = 1 listing). Saving as draft is free; submitting reserves 1 credit until published. Rejected listings return the credit.`}</p>
      <form id="svListingForm">
        <div class="sv-form-grid">
          <div class="sv-field"><label>Service Title *</label><input id="svFTitle" required minlength="3" value="${esc(existing?.title || '')}" placeholder="e.g. Split-Type Aircon Deep Cleaning"></div>
          <div class="sv-field">
            <label>Service Category *</label>
            <select id="svFCat" required>
              ${providerDash.categories.map(c => `<option value="${esc(c.id)}" ${existing?.categoryId === c.id ? 'selected' : ''}>${esc(c.ico)} ${esc(c.name)}</option>`).join('')}
            </select>
          </div>
          <div class="sv-field full"><label>Detailed Description *</label><textarea id="svFDesc" required minlength="${ownerAdmin ? 5 : 20}" placeholder="Include scope of work, inclusions, tools/materials, and turnaround time…">${esc(existing?.description || '')}</textarea></div>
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
            ${ownerAdmin ? `<label class="sv-check" style="margin-top:8px"><input type="checkbox" id="svFFeatured" ${(existing ? existing.featured : true) ? 'checked' : ''}> Feature this service on Verified Services Portal</label>` : ''}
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
            ? `<button type="submit" class="btn sun" id="svFSubmitBtn">${ownerAdmin ? 'Publish Live Immediately (₱0)' : (existing && existing.creditState === 'reserved' ? 'Save & Resubmit (Uses Held Credit)' : 'Save & Submit for Approval (1 Credit)')}</button>`
            : ''}
        </div>
      </form>
    </div>`;

    const paintImgChips = () => {
      const box = document.getElementById('svFImgChips');
      if (!box) return;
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
        try {
          pendingSrvImages.push({ fileName: f.name, dataUrl: await readFileAsDataUrl(f), file: f });
        } catch (err) {
          toast(err && err.message ? err.message : `Could not read ${f.name}.`, 'bad');
        }
      }
      e.target.value = '';
      paintImgChips();
    });

    let listingBusy = false;
    const saveListing = async submitForReview => {
      if (listingBusy) return;
      listingBusy = true;
      const draftBtn = document.getElementById('svFSaveDraft');
      const subBtn = document.getElementById('svFSubmitBtn');
      const draftTxt = draftBtn ? draftBtn.textContent : '';
      const subTxt = subBtn ? subBtn.textContent : '';
      if (draftBtn) draftBtn.disabled = true;
      if (subBtn) subBtn.disabled = true;
      if (submitForReview && subBtn) subBtn.textContent = 'Submitting…';
      else if (!submitForReview && draftBtn) draftBtn.textContent = 'Saving…';

      let cov = Array.from(body.querySelectorAll('input[name="svFCov"]:checked')).map(c => c.value);
      if (!cov.length && ownerAdmin) cov = [p.municipality || 'Boac'];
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
        images: []
      };
      const featEl = document.getElementById('svFFeatured');
      if (featEl) payload.featured = !!featEl.checked;
      try {
        for (const img of pendingSrvImages) payload.images.push(await uploadPendingImage(img, 'media-image'));
        let res;
        if (existing) {
          payload.action = submitForReview ? 'submit' : 'save';
          res = await api('/api/services/provider/services/' + encodeURIComponent(existing.id), { method: 'PATCH', body: payload });
        } else {
          payload.submitForReview = submitForReview;
          res = await api('/api/services/provider/services', { method: 'POST', body: payload });
        }
        editingServiceId = null;
        const publishedLive = !!(res && res.service && res.service.status === 'published');
        toast(submitForReview ? (publishedLive ? 'Service published live immediately!' : 'Service submitted for admin approval!') : 'Service saved!', 'ok');
        mountProviderDashboard(submitForReview && !publishedLive ? 'approvals' : 'services', routeRenderSeq);
      } catch (err) {
        toast(err.message, 'bad');
      } finally {
        listingBusy = false;
        if (draftBtn && draftBtn.isConnected) { draftBtn.disabled = false; draftBtn.textContent = draftTxt; }
        if (subBtn && subBtn.isConnected) { subBtn.disabled = false; subBtn.textContent = subTxt; }
      }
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
    const ownerAdmin = isServiceAdmin(providerDash);
    const pkgs = providerDash.creditPackages || [];
    body.innerHTML = `
      <div class="sv-kpis">
        <div class="sv-kpi accent"><b>${ownerAdmin ? '∞' : c.available}</b><small>${ownerAdmin ? 'Unlimited Admin Credits (₱0)' : 'Available credits'}</small></div>
        <div class="sv-kpi"><b>${c.reserved}</b><small>Reserved (pending)</small></div>
        <div class="sv-kpi"><b>${c.used}</b><small>Consumed (published)</small></div>
        <div class="sv-kpi"><b>${ownerAdmin ? '∞' : c.totalGranted}</b><small>Total credits granted</small></div>
      </div>

      ${ownerAdmin ? `<div class="panel" style="margin-bottom:16px">
        <h2 style="margin:0 0 4px">Unlimited Admin Publishing (₱0)</h2>
        <p style="margin:0;color:var(--muted);font-size:13.5px">Signed in as administrator. You have unlimited listing credits and every service listing you publish goes live immediately with zero fee or approval wait.</p>
      </div>` : `<div class="panel" style="margin-bottom:16px">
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
      </div>`}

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
    const credForm = document.getElementById('svCredReqForm');
    if (credForm) credForm.addEventListener('submit', async e => {
      e.preventDefault();
      const crBtn = document.getElementById('svCrBtn');
      if (crBtn && crBtn.disabled) return;
      const prevTxt = crBtn ? crBtn.textContent : '';
      if (crBtn) { crBtn.disabled = true; crBtn.textContent = 'Sending…'; }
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
      } catch (err) {
        toast(err.message, 'bad');
      } finally {
        if (crBtn && crBtn.isConnected) { crBtn.disabled = false; crBtn.textContent = prevTxt; }
      }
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
      try {
        pendingPhoto = { fileName: f.name, dataUrl: await readFileAsDataUrl(f), file: f };
      } catch (err) {
        toast(err.message || 'Could not read image.', 'bad');
        e.target.value = '';
      }
    });
    document.getElementById('svPortForm').addEventListener('submit', async e => {
      e.preventDefault();
      if (!pendingPhoto) { toast('Please select a photo.', 'bad'); return; }
      try {
        const body = {
          title: document.getElementById('svPtTitle').value.trim(),
          location: document.getElementById('svPtLoc').value.trim(),
          completedDate: document.getElementById('svPtDate').value.trim(),
          description: document.getElementById('svPtDesc').value.trim()
        };
        if (pendingPhoto.file) body.imageUploadKey = await window.MMUpload.upload(pendingPhoto.file, 'media-image');
        else body.image = pendingPhoto;
        await api('/api/services/provider/portfolio', { method: 'POST', body });
        toast('Portfolio project added!', 'ok');
        mountProviderDashboard('portfolio', routeRenderSeq);
      } catch (err) { toast(err.message, 'bad'); }
    });
    body.querySelectorAll('[data-del-port]').forEach(b => b.addEventListener('click', async () => {
      try {
        await api('/api/services/provider/portfolio/' + encodeURIComponent(b.dataset.delPort), { method: 'DELETE' });
        toast('Portfolio item removed.', 'ok');
        mountProviderDashboard('portfolio', routeRenderSeq);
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
        mountProviderDashboard('inquiries', routeRenderSeq);
      } catch (err) { toast(err.message, 'bad'); }
    }));
    body.querySelectorAll('[data-close-inq]').forEach(b => b.addEventListener('click', async () => {
      try {
        await api(`/api/services/provider/inquiries/${encodeURIComponent(b.dataset.closeInq)}/reply`, {
          method: 'POST', body: { status: 'closed' }
        });
        toast('Inquiry marked closed.', 'ok');
        mountProviderDashboard('inquiries', routeRenderSeq);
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
          mountProviderDashboard('quotes', routeRenderSeq);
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
      if (!f) return;
      if (f.size > 5 * 1024 * 1024) { toast('Logo image exceeds 5 MB.', 'bad'); e.target.value = ''; return; }
      try {
        logoUp = { fileName: f.name, dataUrl: await readFileAsDataUrl(f), file: f };
      } catch (err) {
        toast(err.message || 'Could not read logo image.', 'bad');
        e.target.value = '';
      }
    });
    document.getElementById('svPEBanner').addEventListener('change', async e => {
      const f = e.target.files?.[0];
      if (!f) return;
      if (f.size > 5 * 1024 * 1024) { toast('Banner image exceeds 5 MB.', 'bad'); e.target.value = ''; return; }
      try {
        bannerUp = { fileName: f.name, dataUrl: await readFileAsDataUrl(f), file: f };
      } catch (err) {
        toast(err.message || 'Could not read banner image.', 'bad');
        e.target.value = '';
      }
    });
    document.getElementById('svProfEditForm').addEventListener('submit', async e => {
      e.preventDefault();
      try {
        const payload = {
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
          credentials: document.getElementById('svPECreds').value
        };
        if (logoUp) payload.logoUpload = await uploadPendingImage(logoUp, 'media-image');
        if (bannerUp) payload.bannerUpload = await uploadPendingImage(bannerUp, 'media-image');
        await api('/api/services/provider/profile', { method: 'PATCH', body: payload });
        toast('Business profile saved!', 'ok');
        mountProviderDashboard('profile', routeRenderSeq);
      } catch (err) { toast(err.message, 'bad'); }
    });
  }

  /* ================= 7. ADMIN DASHBOARD INTEGRATION ================= */
  async function mountAdminServices() {
    const host = document.getElementById('svAdminRoot');
    if (!host) return;
    await ensureSessionReady();
    try {
      adminData = await api('/api/services/admin/overview');
      if (adminData.storageMode === 'ephemeral' && !ephemeralCatsRestored) {
        const savedCats = getPersistedClientCategories();
        ephemeralCatsRestored = true;
        if (savedCats && savedCats.length) {
          try {
            const restored = await api('/api/services/admin/categories', {
              method: 'POST',
              body: { action: 'restore_snapshot', categories: savedCats }
            });
            if (restored && Array.isArray(restored.categories)) {
              adminData.categories = restored.categories;
            }
          } catch (e) { /* keep server defaults if restore skipped */ }
        }
      } else if (adminData.storageMode === 'supabase' && Array.isArray(adminData.categories)) {
        syncCategoriesToSiteSettings(adminData.categories);
      }
      const badgeEl = document.getElementById('srvCount');
      if (badgeEl) badgeEl.textContent = adminData.counts.totalPending;
      const catBadgeEl = document.getElementById('srvCatCount');
      if (catBadgeEl) catBadgeEl.textContent = adminData.categories.length;
      paintAdminServices(host);
    } catch (err) {
      if (err.status === 401) {
        host.innerHTML = signInBridgeCard('Verified Services Administration', 'Sign in once as admin to manage Verified Services listings, providers, and categories.');
        wireBridgeButton();
        return;
      }
      if (err.status === 403) {
        host.innerHTML = `<div class="panel"><h3 style="margin-top:0">Owner Access Only</h3><p style="color:var(--muted)">Only the MorionMarket owner account can manage Verified Services.</p></div>`;
        return;
      }
      host.innerHTML = `<div class="panel">
        <h3 style="margin:0 0 6px">Unable to load Verified Services admin</h3>
        <p style="color:#991b1b;margin:0 0 12px">${esc(err.message)}</p>
        <button class="btn sm line" type="button" id="svAdmRetryBtn">Retry</button>
      </div>`;
      const rb = document.getElementById('svAdmRetryBtn');
      if (rb) rb.addEventListener('click', mountAdminServices);
    }
  }

  function renderStorageNoticeHtml() {
    if (!adminData || adminData.storageMode !== 'ephemeral') return '';
    return `<div class="panel" style="margin-bottom:14px;background:#fef3c7;border-color:#fcd34d;padding:12px 14px">
      <strong style="color:#92400e;display:block;margin-bottom:4px">Permanent Vercel Storage Setup Needed</strong>
      <p style="margin:0;font-size:13px;color:#78350f;line-height:1.5">
        Service categories are already backed up to your connected Supabase site settings when signed in as admin.
        To permanently keep <b>all</b> Verified Services &amp; Digital Products records (providers, listings, credits, sellers, products, and reviews) across Vercel redeploys and inactivity, run the latest schema SQL in Supabase and add <code>SUPABASE_SERVICE_ROLE_KEY</code> in Vercel Project Settings → Environment Variables, then redeploy.
      </p>
    </div>`;
  }

  function paintAdminServices(host) {
    if (adminStandaloneCats) {
      host.innerHTML = `${renderStorageNoticeHtml()}<div id="svAdminBody"></div>`;
      paintAdmCategories(document.getElementById('svAdminBody'), true);
      return;
    }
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
      ${renderStorageNoticeHtml()}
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
    else if (adminSubTab === 'categories') paintAdmCategories(body, false);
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
      const res = await promptReasonModal(`Provider action: ${action.replace('_', ' ')}`, 'Optional note sent to the applicant and saved in the audit log.', 'Optional note…', 'Confirm', false);
      if (res === null) return;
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
      <div class="block-head row" style="margin-bottom:14px">
        <div class="split-actions">
          ${filters.map(([k, l]) => `<button type="button" class="btn sm ${adminSrvFilter === k ? '' : 'line'}" data-sf="${k}">${esc(l)}</button>`).join('')}
        </div>
        <button class="btn sm sun" type="button" id="svAdmQuickPost">+ Post Service Live (₱0)</button>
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
          <button class="btn sm line" type="button" data-edit-srv="${esc(s.id)}">Edit</button>
          <button class="btn sm line" type="button" data-rev-srv="${esc(s.id)}">Review</button>
          ${['pending_review', 'submitted', 'revision_required', 'approved'].includes(s.status) ? `<button class="btn sm ok" type="button" data-sact="publish" data-sid="${esc(s.id)}">Approve &amp; Publish</button>` : ''}
          ${['pending_review', 'submitted', 'revision_required'].includes(s.status) ? `<button class="btn sm bad" type="button" data-sact="reject" data-sid="${esc(s.id)}">Reject</button>` : ''}
        </div>
      </div>`).join('')}</div>` : '<p style="color:var(--muted);margin:0">No service listings in this filter.</p>'}
    </div>`;

    document.getElementById('svAdmQuickPost')?.addEventListener('click', () => {
      const cats = (adminData.categories || []).filter(c => c.active !== false);
      const towns = MARINDUQUE_TOWNS;
      openModal(`<div class="modal-body">
        <h3>Post Verified Service Live (Admin — ₱0)</h3>
        <p class="sub">Publishes directly into the Verified Services Portal with ₱0 listing fee and zero approval wait.</p>
        <form id="svAdmQuickForm" class="sv-form-grid">
          <div class="sv-field"><label>Service Title *</label><input id="svAqTitle" required minlength="3" placeholder="e.g. Official Aircon Cleaning"></div>
          <div class="sv-field"><label>Category</label><select id="svAqCat">${cats.map(c => `<option value="${esc(c.id)}">${esc(c.ico)} ${esc(c.name)}</option>`).join('')}</select></div>
          <div class="sv-field"><label>Price (₱)</label><input id="svAqPrice" type="number" min="0" value="500"></div>
          <div class="sv-field"><label>Primary Coverage Town</label><select id="svAqTown">${towns.map(t => `<option value="${esc(t)}">${esc(t)}</option>`).join('')}</select></div>
          <div class="sv-field full"><label>Description *</label><textarea id="svAqDesc" required minlength="5" placeholder="Describe scope and inclusions…"></textarea></div>
          <div class="sv-field"><label>Contact Info</label><input id="svAqContact" placeholder="Phone or email"></div>
          <div class="sv-field"><label>Schedule</label><input id="svAqSched" placeholder="e.g. Mon–Sat 8am–5pm"></div>
          <div class="sv-field full">
            <label>Service Photos (up to 8 images — JPG, PNG, WEBP, max 5 MB each)</label>
            <input type="file" id="svAqImgs" accept="image/jpeg,image/png,image/webp" multiple>
            <div class="sv-upload-chips" id="svAqImgChips"></div>
          </div>
          <div class="full"><label class="sv-check"><input type="checkbox" id="svAqFeatured" checked> Feature this service listing</label></div>
          <div class="full" style="display:flex;gap:8px;justify-content:flex-end">
            <button type="button" class="btn line" id="svAqCancel">Cancel</button>
            <button type="submit" class="btn sun" id="svAqSubmit">Publish Live Now (₱0)</button>
          </div>
        </form>
      </div>`);
      document.getElementById('svAqCancel')?.addEventListener('click', closeModal);
      let aqImgs = [];
      const paintAqImgs = () => {
        const box = document.getElementById('svAqImgChips');
        if (!box) return;
        box.innerHTML = aqImgs.map((img, idx) => `<span class="sv-upload-chip">
          <img src="${esc(img.dataUrl)}" alt="">
          <span>${esc(img.fileName)}</span>
          <button type="button" data-rm-aq="${idx}">×</button>
        </span>`).join('');
        box.querySelectorAll('[data-rm-aq]').forEach(b => b.addEventListener('click', () => {
          aqImgs.splice(Number(b.dataset.rmAq), 1);
          paintAqImgs();
        }));
      };
      document.getElementById('svAqImgs')?.addEventListener('change', async e => {
        for (const f of Array.from(e.target.files || [])) {
          if (aqImgs.length >= 8) { toast('Maximum 8 service images allowed.', 'bad'); break; }
          if (f.size > 5 * 1024 * 1024) { toast(`${f.name} exceeds 5 MB.`, 'bad'); continue; }
          try {
            aqImgs.push({ fileName: f.name, dataUrl: await readFileAsDataUrl(f), file: f });
          } catch (err) {
            toast(err && err.message ? err.message : `Could not read ${f.name}.`, 'bad');
          }
        }
        e.target.value = '';
        paintAqImgs();
      });
      document.getElementById('svAdmQuickForm')?.addEventListener('submit', async e => {
        e.preventDefault();
        const btn = document.getElementById('svAqSubmit');
        if (btn) { btn.disabled = true; btn.textContent = 'Publishing…'; }
        try {
          const aqImgPayload = [];
          for (const img of aqImgs) aqImgPayload.push(await uploadPendingImage(img, 'media-image'));
          await api('/api/services/provider/services', {
            method: 'POST',
            body: {
              title: document.getElementById('svAqTitle').value.trim(),
              categoryId: document.getElementById('svAqCat').value,
              priceType: 'starting',
              priceMin: Number(document.getElementById('svAqPrice').value) || 0,
              coverageAreas: [document.getElementById('svAqTown').value || 'Boac'],
              description: document.getElementById('svAqDesc').value.trim(),
              contactInfo: document.getElementById('svAqContact').value.trim(),
              schedule: document.getElementById('svAqSched').value.trim(),
              images: aqImgPayload,
              featured: !!document.getElementById('svAqFeatured').checked,
              mobileService: true,
              submitForReview: true
            }
          });
          closeModal();
          toast('Service published live immediately!', 'ok');
          adminSrvFilter = 'published';
          mountAdminServices();
        } catch (err) {
          if (btn) { btn.disabled = false; btn.textContent = 'Publish Live Now (₱0)'; }
          toast(err.message, 'bad');
        }
      });
    });

    body.querySelectorAll('[data-sf]').forEach(b => b.addEventListener('click', () => { adminSrvFilter = b.dataset.sf; paintAdmServices(body); }));
    body.querySelectorAll('[data-edit-srv]').forEach(b => b.addEventListener('click', () => {
      const s = adminData.services.find(x => x.id === b.dataset.editSrv);
      if (s) openAdminEditServiceModal(s);
    }));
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
      const res = await promptReasonModal(`Service action: ${action.replace('_', ' ')}`, note, 'Optional feedback…', 'Confirm', false);
      if (res === null) return;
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

  function openAdminEditServiceModal(s) {
    const cats = (adminData.categories || []).filter(c => c.active !== false || c.id === s.categoryId);
    const towns = MARINDUQUE_TOWNS || [];
    const covSet = new Set(s.coverageAreas || []);
    const pType = ['fixed', 'starting', 'range', 'negotiable'].includes(s.priceType) ? s.priceType : 'fixed';
    let editImgs = (s.images || []).map(u => ({ url: u, fileName: 'Existing photo' }));
    openModal(`<div class="modal-body">
      <h3>Edit Service (Admin): ${esc(s.title)}</h3>
      <p class="sub">As administrator you can edit any service listing and replace its photos. Provider and status stay the same.</p>
      <form id="svAdmEditForm" class="sv-form-grid">
        <div class="sv-field"><label>Service Title *</label><input id="svETitle" required minlength="3" value="${esc(s.title)}"></div>
        <div class="sv-field"><label>Category</label><select id="svECat">
          ${cats.map(c => `<option value="${esc(c.id)}" ${c.id === s.categoryId ? 'selected' : ''}>${esc(c.ico)} ${esc(c.name)}</option>`).join('')}
        </select></div>
        <div class="sv-field"><label>Pricing Format</label><select id="svEPType">
          <option value="fixed" ${pType === 'fixed' ? 'selected' : ''}>Fixed price (₱)</option>
          <option value="starting" ${pType === 'starting' ? 'selected' : ''}>Starting at (₱)</option>
          <option value="range" ${pType === 'range' ? 'selected' : ''}>Price range (₱ min – max)</option>
          <option value="negotiable" ${pType === 'negotiable' ? 'selected' : ''}>Request quote / negotiable</option>
        </select></div>
        <div class="sv-field"><label>Price / Starting Price (₱)</label><input id="svEMin" type="number" min="0" value="${esc(s.priceMin ?? 0)}"></div>
        <div class="sv-field"><label>Maximum Price (range only)</label><input id="svEMax" type="number" min="0" value="${esc(s.priceMax ?? 0)}"></div>
        <div class="sv-field full"><label>Detailed Description *</label><textarea id="svEDesc" required minlength="5">${esc(s.description || '')}</textarea></div>
        <div class="sv-field"><label>Schedule</label><input id="svESched" value="${esc(s.schedule || '')}"></div>
        <div class="sv-field"><label>Contact Info</label><input id="svEContact" value="${esc(s.contactInfo || '')}"></div>
        <div class="sv-field"><label>Warranty Information</label><input id="svEWarranty" value="${esc(s.warranty || '')}"></div>
        <div class="sv-field"><label>Service Requirements</label><input id="svEReq" value="${esc(s.requirements || '')}"></div>
        <div class="sv-field full"><label>Certifications / Credentials (comma separated)</label><input id="svECreds" value="${esc((s.credentials || []).join(', '))}"></div>
        <div class="sv-field full"><label>Service Coverage Areas *</label>
          <div class="sv-town-checks">
            ${towns.map(t => `<label class="sv-check"><input type="checkbox" name="svECov" value="${esc(t)}" ${covSet.has(t) ? 'checked' : ''}> ${esc(t)}</label>`).join('')}
          </div>
          <label class="sv-check" style="margin-top:8px"><input type="checkbox" id="svEMob" ${s.mobileService ? 'checked' : ''}> Available for mobile / home / on-site visits</label>
          <label class="sv-check" style="margin-top:8px"><input type="checkbox" id="svEFeatured" ${s.featured ? 'checked' : ''}> Feature this service on Verified Services Portal</label>
        </div>
        <div class="sv-field full">
          <label>Service Photos (up to 8 images — JPG, PNG, WEBP, max 5 MB each)</label>
          <input type="file" id="svEImgs" accept="image/jpeg,image/png,image/webp" multiple>
          <div class="sv-upload-chips" id="svEImgChips"></div>
        </div>
        <div class="full" style="display:flex;gap:8px;justify-content:flex-end">
          <button type="button" class="btn line" id="svECancel">Cancel</button>
          <button type="submit" class="btn sun" id="svESave">Save Changes</button>
        </div>
      </form>
    </div>`, true);
    const paintImgs = () => {
      const box = document.getElementById('svEImgChips');
      if (!box) return;
      box.innerHTML = editImgs.map((img, idx) => `<span class="sv-upload-chip">
        <img src="${esc(safeUrl(img.dataUrl || img.url))}" alt="">
        <span>${esc(img.fileName || `Photo ${idx + 1}`)}</span>
        <button type="button" data-rm-eimg="${idx}">×</button>
      </span>`).join('');
      box.querySelectorAll('[data-rm-eimg]').forEach(b => b.addEventListener('click', () => {
        editImgs.splice(Number(b.dataset.rmEimg), 1);
        paintImgs();
      }));
    };
    paintImgs();
    document.getElementById('svEImgs')?.addEventListener('change', async e => {
      for (const f of Array.from(e.target.files || [])) {
        if (editImgs.length >= 8) { toast('Maximum 8 service images allowed.', 'bad'); break; }
        if (f.size > 5 * 1024 * 1024) { toast(`${f.name} exceeds 5 MB.`, 'bad'); continue; }
        try {
          editImgs.push({ fileName: f.name, dataUrl: await readFileAsDataUrl(f), file: f });
        } catch (err) {
          toast(err && err.message ? err.message : `Could not read ${f.name}.`, 'bad');
        }
      }
      e.target.value = '';
      paintImgs();
    });
    document.getElementById('svECancel')?.addEventListener('click', closeModal);
    document.getElementById('svAdmEditForm')?.addEventListener('submit', async e => {
      e.preventDefault();
      const btn = document.getElementById('svESave');
      if (btn && btn.disabled) return;
      if (btn) { btn.disabled = true; btn.textContent = 'Saving…'; }
      let cov = Array.from(document.querySelectorAll('input[name="svECov"]:checked')).map(c => c.value);
      if (!cov.length) cov = s.coverageAreas && s.coverageAreas.length ? s.coverageAreas : ['Boac'];
      try {
        const editImgPayload = [];
        for (const img of editImgs) editImgPayload.push(await uploadPendingImage(img, 'media-image'));
        await api('/api/services/provider/services/' + encodeURIComponent(s.id), {
          method: 'PATCH',
          body: {
            title: document.getElementById('svETitle').value.trim(),
            categoryId: document.getElementById('svECat').value,
            description: document.getElementById('svEDesc').value.trim(),
            priceType: document.getElementById('svEPType').value,
            priceMin: Number(document.getElementById('svEMin').value) || 0,
            priceMax: Number(document.getElementById('svEMax').value) || 0,
            coverageAreas: cov,
            schedule: document.getElementById('svESched').value.trim(),
            contactInfo: document.getElementById('svEContact').value.trim(),
            warranty: document.getElementById('svEWarranty').value.trim(),
            requirements: document.getElementById('svEReq').value.trim(),
            credentials: document.getElementById('svECreds').value,
            mobileService: document.getElementById('svEMob').checked,
            featured: document.getElementById('svEFeatured').checked,
            images: editImgPayload
          }
        });
        closeModal();
        toast('Service listing updated.', 'ok');
        mountAdminServices();
      } catch (err) {
        if (btn && btn.isConnected) { btn.disabled = false; btn.textContent = 'Save Changes'; }
        toast(err.message, 'bad');
      }
    });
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
      const reason = await promptReasonModal('Decline credit request', '', 'Optional reason for declining…', 'Decline Request', false);
      if (reason === null) return;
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

  function confirmDeleteCategoryModal(cat) {
    return new Promise(resolve => {
      openModal(`
        <div>
          <h3 style="margin:0 0 6px">Delete service category?</h3>
          <p style="margin:0 0 14px;color:var(--muted);font-size:14px">
            Are you sure you want to permanently remove <b>${esc(cat.ico || '🔧')} ${esc(cat.name)}</b>?
            This action removes it from the Verified Services Portal and provider submission form.
          </p>
          <div style="display:flex;gap:8px;justify-content:flex-end">
            <button type="button" class="btn sm line" id="svDelCatCancel">Cancel</button>
            <button type="button" class="btn sm" id="svDelCatOk" style="background:#991b1b;border-color:#991b1b">Delete category</button>
          </div>
        </div>
      `);
      let settled = false;
      const done = ok => {
        if (settled) return;
        settled = true;
        closeModal();
        resolve(ok);
      };
      const cancel = document.getElementById('svDelCatCancel');
      const okBtn = document.getElementById('svDelCatOk');
      const dlg = document.getElementById('modal');
      if (cancel) cancel.addEventListener('click', () => done(false));
      if (okBtn) okBtn.addEventListener('click', () => done(true));
      if (dlg) dlg.addEventListener('close', () => done(false), { once: true });
    });
  }

  function paintAdmCategories(body, standalone) {
    const allCats = (adminData.categories || []).slice().sort((a, b) => (a.sortOrder || 99) - (b.sortOrder || 99));
    const editing = editingCatId ? allCats.find(c => c.id === editingCatId) || null : null;
    if (editingCatId && !editing) editingCatId = null;
    const activeCount = allCats.filter(c => c.active).length;
    const hiddenCount = allCats.length - activeCount;
    const inUseCount = allCats.filter(c => (Number(c.listingCount) || 0) > 0).length;
    const existingSlugs = new Set(allCats.map(c => String(c.slug || '').toLowerCase()));
    const existingNames = new Set(allCats.map(c => String(c.name || '').trim().toLowerCase()));

    const updateAfterCatMutation = (res, message) => {
      if (res && Array.isArray(res.categories)) {
        adminData.categories = res.categories;
        if (res.storageMode) adminData.storageMode = res.storageMode;
        syncCategoriesToSiteSettings(res.categories);
        const catBadgeEl = document.getElementById('srvCatCount');
        if (catBadgeEl) catBadgeEl.textContent = res.categories.length;
        const tabBtn = document.querySelector('[data-satab="categories"]');
        if (tabBtn) tabBtn.textContent = `Categories (${res.categories.length})`;
      }
      toast(message, 'ok');
      paintAdmCategories(body, standalone);
    };

    const renderListRows = () => {
      const needle = adminCatSearch.trim().toLowerCase();
      const filtered = allCats.filter(c => {
        if (adminCatStatus === 'active' && !c.active) return false;
        if (adminCatStatus === 'hidden' && c.active) return false;
        if (!needle) return true;
        return [c.name, c.slug, c.description].join(' ').toLowerCase().includes(needle);
      });
      const countEl = document.getElementById('svAdmCatMeta');
      if (countEl) countEl.textContent = `Showing ${filtered.length} of ${allCats.length}`;
      const listEl = document.getElementById('svAdmCatList');
      if (!listEl) return;
      if (!filtered.length) {
        listEl.innerHTML = `<div class="sv-empty" style="padding:20px 14px">
          <p style="margin:0 0 8px">No service categories match your current filter.</p>
          <button type="button" class="btn sm line" id="svAdmCatResetFilter">Clear filter</button>
        </div>`;
        return;
      }
      const canReorder = !needle && adminCatStatus === 'all';
      listEl.innerHTML = filtered.map((c, idx) => {
        const lCount = Number(c.listingCount) || 0;
        const isEditing = editing && editing.id === c.id;
        return `<div class="sv-row ${isEditing ? 'sv-row-editing' : ''}">
          <span class="sv-cat-adm-ico">${esc(c.ico || '🔧')}</span>
          <div class="sv-row-info">
            <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center">
              <b>${esc(c.name)}</b>
              ${statusPill(c.active ? 'approved' : 'archived')}
              <span class="sv-cat-meta-tag">#${esc(c.sortOrder || idx + 1)}</span>
              <span class="sv-cat-meta-tag">${lCount} ${lCount === 1 ? 'listing' : 'listings'}</span>
              <code class="sv-cat-slug">${esc(c.slug || '')}</code>
            </div>
            <p>${esc(c.description || 'No description added yet.')}</p>
          </div>
          <div class="sv-row-acts">
            ${canReorder ? `
              <button class="btn sm line" type="button" data-move-cat="${esc(c.id)}" data-move-dir="-1" title="Move up" aria-label="Move ${esc(c.name)} up" ${idx === 0 ? 'disabled' : ''}>↑</button>
              <button class="btn sm line" type="button" data-move-cat="${esc(c.id)}" data-move-dir="1" title="Move down" aria-label="Move ${esc(c.name)} down" ${idx === filtered.length - 1 ? 'disabled' : ''}>↓</button>
            ` : ''}
            <button class="btn sm line" type="button" data-edit-cat="${esc(c.id)}">Edit</button>
            <button class="btn sm line" type="button" data-tog-cat="${esc(c.id)}" data-cat-act="${c.active ? '0' : '1'}">${c.active ? 'Hide' : 'Enable'}</button>
            <button class="btn sm line" type="button" data-del-cat="${esc(c.id)}" ${lCount > 0 ? 'title="Reassign or remove listings before deleting"' : ''} style="${lCount > 0 ? 'opacity:.55' : 'color:#991b1b;border-color:#fecaca'}">Delete</button>
          </div>
        </div>`;
      }).join('');
    };

    body.innerHTML = `
      <div class="block-head row" style="margin-bottom:14px">
        <div>
          <h2 style="margin:0">Verified Service Categories</h2>
          <p style="margin:2px 0 0;color:var(--muted)">Create, edit, reorder, hide, or remove categories such as Plumbing, Electrical, and HVAC shown across the portal.</p>
        </div>
        <div class="split-actions">
          ${standalone ? '<button type="button" class="btn sm line" id="svOpenFullAdminBtn">Full Verified Services Admin →</button>' : ''}
          <a class="btn sm line" href="#/services">Preview Portal ↗</a>
        </div>
      </div>

      <div class="sv-kpis" style="margin-bottom:16px">
        <div class="sv-kpi"><b>${allCats.length}</b><small>Total categories</small></div>
        <div class="sv-kpi accent"><b>${activeCount}</b><small>Active on portal</small></div>
        <div class="sv-kpi"><b>${hiddenCount}</b><small>Hidden / disabled</small></div>
        <div class="sv-kpi"><b>${inUseCount}</b><small>With listings</small></div>
      </div>

      <div class="panel" style="margin-bottom:16px">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:10px;flex-wrap:wrap">
          <h3 style="margin:0">${editing ? `Edit Category: ${esc(editing.name)}` : 'Add New Service Category'}</h3>
          ${editing ? '<button type="button" class="btn sm line" id="svCancelEditCat">Cancel editing</button>' : ''}
        </div>
        <form id="svAddCatForm" class="sv-form-grid">
          <div class="sv-field">
            <label for="svCatName">Category Name *</label>
            <input id="svCatName" required minlength="2" maxlength="80" value="${esc(editing ? editing.name : '')}" placeholder="e.g. HVAC Systems, Plumbing, Electrical">
          </div>
          <div class="sv-field">
            <label for="svCatIco">Icon Emoji</label>
            <input id="svCatIco" value="${esc(editing ? (editing.ico || '🔧') : '🔧')}" maxlength="8">
          </div>
          <div class="sv-field">
            <label for="svCatOrder">Display Order</label>
            <input id="svCatOrder" type="number" min="1" max="999" value="${esc(editing ? (editing.sortOrder || 1) : (allCats.length + 1))}">
          </div>
          <div class="sv-field" style="justify-content:flex-end">
            <label class="sv-check" style="padding:8px 0">
              <input type="checkbox" id="svCatActive" ${!editing || editing.active ? 'checked' : ''}>
              Active (visible on portal)
            </label>
          </div>
          <div class="sv-field full">
            <span style="font-size:12px;color:var(--muted);margin-bottom:4px;display:block">Quick icon pick</span>
            <div class="sv-emoji-strip">
              ${CAT_EMOJI_CHOICES.map(em => `<button type="button" class="sv-emoji-btn" data-pick-ico="${esc(em)}" aria-label="Use icon ${esc(em)}">${esc(em)}</button>`).join('')}
            </div>
          </div>
          <div class="sv-field full">
            <label for="svCatDesc">Short Description</label>
            <input id="svCatDesc" maxlength="220" value="${esc(editing ? (editing.description || '') : '')}" placeholder="Services included under this category">
          </div>
          <div class="full" style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
            <button class="btn sm sun" type="submit">${editing ? 'Save Changes' : 'Add Category'}</button>
            ${editing ? '<button class="btn sm line" type="button" id="svCancelEditCat2">Cancel</button>' : ''}
          </div>
        </form>

        ${!editing ? `<div style="margin-top:14px;padding-top:12px;border-top:1px solid var(--line)">
          <span style="font-size:12px;font-weight:600;color:var(--muted);display:block;margin-bottom:6px">Quick-add common trades</span>
          <div style="display:flex;flex-wrap:wrap;gap:6px">
            ${CAT_PRESETS.map((pr, i) => {
              const slug = pr.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
              const exists = existingSlugs.has(slug) || existingNames.has(pr.name.toLowerCase());
              return `<button type="button" class="btn sm line" data-preset-cat="${i}" ${exists ? 'disabled style="opacity:.6"' : ''}>${exists ? '✓ ' : '+ '}${esc(pr.ico)} ${esc(pr.name)}</button>`;
            }).join('')}
          </div>
        </div>` : ''}
      </div>

      <div class="panel">
        <div class="sv-filters" style="margin-bottom:12px">
          <input type="search" id="svAdmCatSearch" value="${esc(adminCatSearch)}" placeholder="Filter categories by name, slug, or description…" style="flex:1;min-width:200px" autocomplete="off">
          <select id="svAdmCatStatus" aria-label="Filter category status">
            <option value="all" ${adminCatStatus === 'all' ? 'selected' : ''}>All statuses (${allCats.length})</option>
            <option value="active" ${adminCatStatus === 'active' ? 'selected' : ''}>Active (${activeCount})</option>
            <option value="hidden" ${adminCatStatus === 'hidden' ? 'selected' : ''}>Hidden (${hiddenCount})</option>
          </select>
          <span class="sv-filters-meta" id="svAdmCatMeta"></span>
        </div>
        <div class="sv-row-list" id="svAdmCatList"></div>
      </div>`;

    renderListRows();

    const openFullBtn = document.getElementById('svOpenFullAdminBtn');
    if (openFullBtn) {
      openFullBtn.addEventListener('click', () => {
        adminStandaloneCats = false;
        adminSubTab = 'overview';
        const tabBtn = document.querySelector('#admTabs .tab[data-tab="services"]');
        if (tabBtn) tabBtn.click();
        else paintAdminServices(document.getElementById('svAdminRoot'));
      });
    }

    const cancelEdit = () => {
      editingCatId = null;
      paintAdmCategories(body, standalone);
    };
    const c1 = document.getElementById('svCancelEditCat');
    const c2 = document.getElementById('svCancelEditCat2');
    if (c1) c1.addEventListener('click', cancelEdit);
    if (c2) c2.addEventListener('click', cancelEdit);

    body.querySelectorAll('[data-pick-ico]').forEach(btn => {
      btn.addEventListener('click', () => {
        const icoInput = document.getElementById('svCatIco');
        if (icoInput) icoInput.value = btn.dataset.pickIco;
      });
    });

    body.querySelectorAll('[data-preset-cat]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const pr = CAT_PRESETS[Number(btn.dataset.presetCat)];
        if (!pr) return;
        btn.disabled = true;
        try {
          const res = await api('/api/services/admin/categories', {
            method: 'POST',
            body: { name: pr.name, ico: pr.ico, description: pr.description, active: true }
          });
          updateAfterCatMutation(res, `Added "${pr.name}" category!`);
        } catch (err) {
          btn.disabled = false;
          toast(err.message, 'bad');
        }
      });
    });

    document.getElementById('svAddCatForm').addEventListener('submit', async e => {
      e.preventDefault();
      const payload = {
        name: document.getElementById('svCatName').value.trim(),
        ico: document.getElementById('svCatIco').value.trim() || '🔧',
        description: document.getElementById('svCatDesc').value.trim(),
        sortOrder: Number(document.getElementById('svCatOrder').value) || (allCats.length + 1),
        active: document.getElementById('svCatActive').checked
      };
      if (editing) payload.id = editing.id;
      try {
        const res = await api('/api/services/admin/categories', { method: 'POST', body: payload });
        const msg = editing ? `Updated "${payload.name}" category.` : `Created "${payload.name}" category!`;
        editingCatId = null;
        updateAfterCatMutation(res, msg);
      } catch (err) { toast(err.message, 'bad'); }
    });

    const searchEl = document.getElementById('svAdmCatSearch');
    const statusEl = document.getElementById('svAdmCatStatus');
    searchEl.addEventListener('input', () => { adminCatSearch = searchEl.value; renderListRows(); });
    statusEl.addEventListener('change', () => { adminCatStatus = statusEl.value; renderListRows(); });

    const listEl = document.getElementById('svAdmCatList');
    listEl.addEventListener('click', async e => {
      if (e.target.id === 'svAdmCatResetFilter') {
        adminCatSearch = '';
        adminCatStatus = 'all';
        searchEl.value = '';
        statusEl.value = 'all';
        renderListRows();
        return;
      }
      const editBtn = e.target.closest('[data-edit-cat]');
      if (editBtn) {
        editingCatId = editBtn.dataset.editCat;
        paintAdmCategories(body, standalone);
        const inp = document.getElementById('svCatName');
        if (inp) { inp.focus(); inp.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
        return;
      }
      const togBtn = e.target.closest('[data-tog-cat]');
      if (togBtn) {
        try {
          const makeActive = togBtn.dataset.catAct === '1';
          const res = await api('/api/services/admin/categories', {
            method: 'POST',
            body: { id: togBtn.dataset.togCat, active: makeActive }
          });
          updateAfterCatMutation(res, makeActive ? 'Category enabled.' : 'Category hidden from portal.');
        } catch (err) { toast(err.message, 'bad'); }
        return;
      }
      const moveBtn = e.target.closest('[data-move-cat]');
      if (moveBtn) {
        const id = moveBtn.dataset.moveCat;
        const dir = Number(moveBtn.dataset.moveDir) || 0;
        const ids = allCats.map(c => c.id);
        const idx = ids.indexOf(id);
        const swap = idx + dir;
        if (idx < 0 || swap < 0 || swap >= ids.length) return;
        [ids[idx], ids[swap]] = [ids[swap], ids[idx]];
        try {
          const res = await api('/api/services/admin/categories', {
            method: 'POST',
            body: { action: 'reorder', orderedIds: ids }
          });
          updateAfterCatMutation(res, 'Category order saved.');
        } catch (err) { toast(err.message, 'bad'); }
        return;
      }
      const delBtn = e.target.closest('[data-del-cat]');
      if (delBtn) {
        const cat = allCats.find(c => c.id === delBtn.dataset.delCat);
        if (!cat) return;
        if ((Number(cat.listingCount) || 0) > 0) {
          toast(`Cannot delete "${cat.name}" while ${cat.listingCount} listing(s) use it. Hide it or reassign them first.`, 'bad');
          return;
        }
        const confirmed = await confirmDeleteCategoryModal(cat);
        if (!confirmed) return;
        try {
          const res = await api('/api/services/admin/categories/' + encodeURIComponent(cat.id), { method: 'DELETE' });
          if (editingCatId === cat.id) editingCatId = null;
          updateAfterCatMutation(res, `Deleted "${cat.name}" category.`);
        } catch (err) { toast(err.message, 'bad'); }
      }
    });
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
    const mySeq = ++routeRenderSeq;
    const parts = String(path || '').split('/').filter(Boolean);
    const sub = (parts[1] || '').toLowerCase();
    const arg = parts[2] ? safeDecode(parts[2]) : '';
    const argLower = arg.toLowerCase();
    setTimeout(() => {
      if (!isActiveRoute(mySeq)) return;
      if (parts.length <= 1 || sub === 'browse' || sub === 'catalog') mountHome(params, mySeq);
      else if (sub === 'providers' || sub === 'directory') mountDirectory(params, mySeq);
      else if (sub === 'item' && arg) mountServiceDetail(arg, mySeq);
      else if (sub === 'my') mountCustomerMy(mySeq);
      else if (sub === 'register' || sub === 'apply' || sub === 'dashboard') mountProviderDashboard('overview', mySeq);
      else if (sub === 'provider' && arg && PROVIDER_SUBVIEWS.has(argLower)) mountProviderDashboard(argLower, mySeq);
      else if (sub === 'provider' && arg) mountProviderStorefront(arg, mySeq);
      else if (sub === 'provider') mountProviderDashboard('overview', mySeq);
      else mountHome(params, mySeq);
    }, 0);
    return `<div id="svRoot"><section class="wrap sv-wrap"><div class="panel"><p style="color:var(--muted);margin:0">Loading Verified Services Portal…</p></div></section></div>`;
  }

  function renderAdminSection(initialSubTab, opts) {
    if (initialSubTab) adminSubTab = initialSubTab;
    adminStandaloneCats = !!(opts && opts.standalone);
    setTimeout(mountAdminServices, 0);
    return `<div id="svAdminRoot"><div class="panel"><p style="color:var(--muted);margin:0">Loading Verified Services administration…</p></div></div>`;
  }

  return {
    renderRoute,
    renderAdminSection
  };
})();
