// MorionMarket — Digital Products Portal frontend module.
// Integrates seamlessly into MorionMarket's router, auth, account, and admin dashboard.

const MMDigital = (function () {
  const TOK_KEY = 'mm_dig_sess_tok';
  const loadTok = () => {
    try { return sessionStorage.getItem(TOK_KEY) || localStorage.getItem(TOK_KEY) || ''; } catch (e) { return ''; }
  };
  const saveTok = t => {
    sessionToken = t || '';
    try {
      if (sessionToken) {
        sessionStorage.setItem(TOK_KEY, sessionToken);
        localStorage.setItem(TOK_KEY, sessionToken);
      } else {
        sessionStorage.removeItem(TOK_KEY);
        localStorage.removeItem(TOK_KEY);
      }
    } catch (e) { /* ignore */ }
  };
  let sessionToken = loadTok();
  let sessionUser = null;
  let adminClaimed = true;
  let serverAdminEmails = [];

  function setServerAdminEmails(list) {
    const src = Array.isArray(list) ? list : [list];
    serverAdminEmails = [...new Set(src.map(e => String(e || '').trim().toLowerCase()).filter(Boolean))];
  }

  // Owner check for sign-in: database role, demo owner list (offline only),
  // or the owner emails reported by the server session endpoint.
  function isOwnerEmail(email) {
    const em = String(email || '').trim().toLowerCase();
    if (!em) return false;
    if (typeof isAdminEmail === 'function' && isAdminEmail(email)) return true;
    return serverAdminEmails.includes(em);
  }
  let catalogCache = null;
  let sellerDashCache = null;
  let adminCache = null;
  let libraryCache = null;
  let unreadCount = 0;

  let sellerTab = 'studio';
  let sellerStatusFilter = 'all';
  let sellerLedgerFilter = 'all';
  let sellerLiveSync = true;
  let sellerLastSync = '';
  let selectedCreditPkg = 5;
  let adminSubTab = 'overview';
  let adminSellerFilter = 'pending';
  let adminProdFilter = 'pending';
  let routeSeq = 0;

  const STUDIO_SUBVIEWS = new Set([
    'studio', 'overview', 'credits', 'submit', 'add', 'status', 'approvals',
    'products', 'orders', 'reviews', 'sales', 'profile', 'notifs', 'support'
  ]);

  function normalizeStudioTab(tab) {
    if (tab === 'overview') return 'studio';
    if (tab === 'add') return 'submit';
    if (tab === 'approvals') return 'status';
    return STUDIO_SUBVIEWS.has(tab) ? tab : 'studio';
  }

  function safeUrl(u) {
    const s = String(u || '').trim();
    if (!s) return '';
    if (s.startsWith('/api/digital/media/')) return s;
    if (/^https?:\/\//i.test(s)) return s;
    return '';
  }

  function safeCssUrl(u) {
    const s = safeUrl(u);
    return s ? s.replace(/['"()\\\r\n]/g, '') : '';
  }

  function safeDecode(s) {
    try { return decodeURIComponent(String(s || '')); } catch (e) { return String(s || ''); }
  }

  function mmConfirmDialog(title, message, confirmLabel) {
    return new Promise(resolve => {
      let settled = false;
      const finish = val => {
        if (settled) return;
        settled = true;
        resolve(val);
      };
      openModal(`<div class="modal-body">
        <h3>${esc(title)}</h3>
        <p class="sub">${esc(message)}</p>
        <div class="modal-actions">
          <button class="btn line" type="button" id="dpDlgCancel">Cancel</button>
          <button class="btn bad" type="button" id="dpDlgOk">${esc(confirmLabel || 'Confirm')}</button>
        </div>
      </div>`);
      const dlg = $('#modal');
      const onClose = () => { dlg?.removeEventListener('close', onClose); finish(false); };
      dlg?.addEventListener('close', onClose);
      $('#dpDlgCancel')?.addEventListener('click', () => { closeModal(); finish(false); });
      $('#dpDlgOk')?.addEventListener('click', () => { settled = true; dlg?.removeEventListener('close', onClose); closeModal(); resolve(true); });
    });
  }

  function mmPromptDialog(title, message, placeholder, required) {
    return new Promise(resolve => {
      let settled = false;
      const finish = val => {
        if (settled) return;
        settled = true;
        resolve(val);
      };
      openModal(`<div class="modal-body">
        <h3>${esc(title)}</h3>
        <p class="sub">${esc(message)}</p>
        <form id="dpPromptForm">
          <label class="field"><span>Note / Reason</span>
            <textarea name="val" rows="3" maxlength="400" ${required ? 'required' : ''} placeholder="${esc(placeholder || '')}"></textarea>
          </label>
          <div class="modal-actions">
            <button class="btn line" type="button" id="dpPromptCancel">Cancel</button>
            <button class="btn" type="submit">Continue</button>
          </div>
        </form>
      </div>`);
      const dlg = $('#modal');
      const onClose = () => { dlg?.removeEventListener('close', onClose); finish(null); };
      dlg?.addEventListener('close', onClose);
      $('#dpPromptCancel')?.addEventListener('click', () => { closeModal(); finish(null); });
      $('#dpPromptForm')?.addEventListener('submit', e => {
        e.preventDefault();
        const val = String(new FormData(e.target).get('val') || '').trim();
        settled = true;
        dlg?.removeEventListener('close', onClose);
        closeModal();
        resolve(val);
      });
    });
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

  async function api(url, opts) {
    const o = opts || {};
    const execFetch = async tryRefresh => {
      const headers = {
        'X-Requested-With': 'MorionMarket',
        ...(o.headers || {})
      };
      if (o.body && !headers['Content-Type']) headers['Content-Type'] = 'application/json';
      if (sessionToken) headers.Authorization = 'Bearer ' + sessionToken;
      const supaJwt = await getSupabaseJwt(!!tryRefresh);
      if (supaJwt) {
        const jwtEmail = decodeJwtEmail(supaJwt);
        const curEmail = String(sessionUser && sessionUser.email || '').trim().toLowerCase();
        if (!sessionToken || !curEmail || !jwtEmail || jwtEmail === curEmail) {
          headers['X-Supabase-Auth'] = supaJwt;
          if (!sessionToken) headers.Authorization = 'Bearer ' + supaJwt;
        }
      }
      return fetch(url, {
        method: o.method || 'GET',
        headers,
        credentials: 'same-origin',
        body: o.body ? (typeof o.body === 'string' ? o.body : JSON.stringify(o.body)) : undefined
      });
    };

    let res = await execFetch(false);
    if (res.status === 401 && !o._retried && !String(url).includes('/auth/')) {
      res = await execFetch(true);
    }
    const text = await res.text();
    let data = {};
    try { data = text ? JSON.parse(text) : {}; } catch (e) { data = { error: text || 'Unexpected server response.' }; }
    if (!res.ok) {
      const err = new Error(data.error || ('Request failed (' + res.status + ')'));
      err.status = res.status;
      err.data = data;
      throw err;
    }
    return data;
  }

  function readFileAsDataUrl(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error('Could not read selected file.'));
      reader.readAsDataURL(file);
    });
  }

  function applyResolvedStateSession(u) {
    if (!u || !u.email || typeof state !== 'object' || !state) return;
    const em = typeof normEmail === 'function' ? normEmail(u.email) : String(u.email || '').trim().toLowerCase();
    const adminFlag = !!(u.isAdmin || (typeof isAdminEmail === 'function' && isAdminEmail(em)));
    if (Array.isArray(state.users)) {
      const existing = state.users.find(x => (typeof normEmail === 'function' ? normEmail(x.email) : String(x.email || '').toLowerCase()) === em);
      if (existing) {
        if (adminFlag) existing.role = 'admin';
      } else {
        state.users.push({ email: em, name: u.name || (adminFlag ? 'Lemuel Benjamin Malate' : em.split('@')[0]), pass: '', role: adminFlag ? 'admin' : 'buyer' });
      }
    }
    const curEmail = state.session && state.session.email
      ? (typeof normEmail === 'function' ? normEmail(state.session.email) : String(state.session.email).toLowerCase())
      : '';
    if (!curEmail || curEmail !== em || (adminFlag && state.session.role !== 'admin')) {
      state.session = { email: em, role: adminFlag ? 'admin' : (typeof roleOf === 'function' ? roleOf({ email: em }) : 'buyer') };
      if (typeof saveLocal === 'function') saveLocal();
      if (window.__mmBooted && typeof renderHeader === 'function') renderHeader();
    }
  }

  async function syncSession() {
    try {
      const sess = await api('/api/digital/auth/session');
      adminClaimed = sess.adminClaimed !== false;
      setServerAdminEmails(sess.adminEmails || sess.adminEmail || []);
      const serverUser = sess.user || null;
      const at = await getSupabaseJwt(false);
      if (at) {
        let supaEmail = decodeJwtEmail(at);
        if (!supaEmail && window.MMDB && MMDB.client && MMDB.client.auth) {
          try {
            const { data } = await MMDB.client.auth.getSession();
            supaEmail = String(data && data.session && data.session.user && data.session.user.email || '').trim().toLowerCase();
          } catch (e) { /* ignore */ }
        }
        const serverEmail = String(serverUser && serverUser.email || '').trim().toLowerCase();
        if (!serverUser || (!serverUser.isAdmin && supaEmail && supaEmail !== serverEmail)) {
          try {
            const ex = await api('/api/digital/auth/supabase-exchange', { method: 'POST', body: { accessToken: at } });
            saveTok(ex.token || '');
            sessionUser = ex.user || null;
            applyResolvedStateSession(sessionUser);
            return sessionUser;
          } catch (e) { /* fall through to server session */ }
        }
      }
      if (sess.token) saveTok(sess.token);
      if (serverUser) {
        sessionUser = serverUser;
        applyResolvedStateSession(sessionUser);
        // Restore a real Supabase admin session when the browser lost it or
        // still holds a buyer session. Admin dashboard writes need it for RLS.
        if (serverUser.isAdmin && window.MMDB && window.MMDB.online && window.MMDB.client && typeof window.MMDB.adoptSession === 'function') {
          try {
            let curEm = '';
            if (window.MMDB.client.auth) {
              const cur = await window.MMDB.client.auth.getSession();
              curEm = String(cur && cur.data && cur.data.session && cur.data.session.user && cur.data.session.user.email || '').trim().toLowerCase();
            }
            if (!curEm || !serverAdminEmails.includes(curEm)) {
              const full = await api('/api/digital/auth/session?supabaseSession=1');
              if (full && full.supabaseSession) await window.MMDB.adoptSession(full.supabaseSession);
            }
          } catch (e) { /* local dashboard still opens */ }
        }
        return sessionUser;
      }
      saveTok('');
      sessionUser = null;
      return null;
    } catch (e) {
      return sessionUser;
    }
  }

  async function onAuthSuccess(mode, email, pass, name) {
    try {
      const targetEmail = typeof normEmail === 'function' ? normEmail(email) : String(email || '').trim().toLowerCase();
      if (isOwnerEmail(email) && pass) {
        const res = await api('/api/digital/auth/login', {
          method: 'POST',
          body: { email: targetEmail, password: pass, autoClaim: true }
        });
        saveTok(res.token || '');
        sessionUser = res.user || null;
        adminClaimed = true;
        let supabaseAdopted = false;
        if (res.supabaseSession && window.MMDB && typeof window.MMDB.adoptSession === 'function') {
          try {
            const adopted = await window.MMDB.adoptSession(res.supabaseSession);
            supabaseAdopted = !!(adopted && adopted.ok);
          } catch (e) { /* dashboard refresh still works without it */ }
        }
        refreshNotificationCount();
        return { ok: true, supabaseAdopted, supabaseSession: res.supabaseSession || null };
      }
      const at = await getSupabaseJwt(false);
      let supaEmail = at ? decodeJwtEmail(at) : '';
      if (at && !supaEmail && window.MMDB && MMDB.client && MMDB.client.auth) {
        try {
          const { data } = await MMDB.client.auth.getSession();
          supaEmail = String(data && data.session && data.session.user && data.session.user.email || '').trim().toLowerCase();
        } catch (e) { /* ignore */ }
      }
      if (at && supaEmail && supaEmail === targetEmail) {
        try {
          const ex = await api('/api/digital/auth/supabase-exchange', { method: 'POST', body: { accessToken: at } });
          saveTok(ex.token || '');
          sessionUser = ex.user || null;
          refreshNotificationCount();
          return { ok: true };
        } catch (e) { /* fall back to credentials login if provided */ }
      }
      if (isOwnerEmail(email)) {
        const res = await api('/api/digital/auth/login', {
          method: 'POST',
          body: { email: targetEmail, password: pass, autoClaim: true }
        });
        saveTok(res.token || '');
        sessionUser = res.user || null;
        adminClaimed = true;
        let supabaseAdopted = false;
        if (res.supabaseSession && window.MMDB && typeof window.MMDB.adoptSession === 'function') {
          try {
            const adopted = await window.MMDB.adoptSession(res.supabaseSession);
            supabaseAdopted = !!(adopted && adopted.ok);
          } catch (e) { /* dashboard refresh still works without it */ }
        }
        refreshNotificationCount();
        return { ok: true, supabaseAdopted, supabaseSession: res.supabaseSession || null };
      }
      const endpoint = mode === 'up' ? '/api/digital/auth/register' : '/api/digital/auth/login';
      const payload = mode === 'up'
        ? { email, password: pass, name }
        : { email, password: pass, name, bootstrapFromDemo: true };
      const res = await api(endpoint, { method: 'POST', body: payload });
      saveTok(res.token || '');
      sessionUser = res.user || null;
      refreshNotificationCount();
      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        status: err.status || 0,
        needsAdminClaim: !!(err.data && err.data.needsAdminClaim),
        error: err.message
      };
    }
  }

  async function onSignOut() {
    saveTok('');
    sessionUser = null;
    unreadCount = 0;
    sellerDashCache = null;
    adminCache = null;
    libraryCache = null;
    try { await api('/api/digital/auth/logout', { method: 'POST', body: {} }); } catch (e) { /* ignore */ }
  }

  async function refreshNotificationCount() {
    if (!sessionUser) { unreadCount = 0; updateNotifChip(); return; }
    try {
      const res = await api('/api/digital/notifications');
      unreadCount = (res.notifications || []).filter(n => !n.read).length;
      updateNotifChip();
    } catch (e) { /* ignore */ }
  }

  function updateNotifChip() {
    const el = $('#dpNotifCount');
    if (el) {
      el.textContent = String(unreadCount);
      el.hidden = unreadCount === 0;
    }
  }

  function statusBadge(status) {
    const labels = {
      not_applied: 'Not Applied',
      pending: 'Pending',
      under_review: 'Under Review',
      approved: 'Approved',
      rejected: 'Rejected',
      suspended: 'Suspended',
      draft: 'Draft',
      submitted: 'Submitted',
      pending_review: 'Pending Review',
      revision_required: 'Revision Required',
      published: 'Published',
      archived: 'Archived',
      pending_confirmation: 'Pending Confirmation',
      completed: 'Completed',
      cancelled: 'Cancelled',
      open: 'Open',
      reviewing: 'Reviewing',
      resolved: 'Resolved',
      dismissed: 'Dismissed'
    };
    const cls = 'badge dp-status-' + String(status || 'draft').replace(/[^a-z0-9_-]/gi, '');
    return `<span class="${cls}">${esc(labels[status] || status)}</span>`;
  }

  function openAdminClaimModal() {
    openModal(`<div class="modal-body">
      <h3>Set Digital Admin Password</h3>
      <p class="sub">First-run setup: create a strong password for the owner admin account (${esc(ADMIN_EMAIL)}). This locks automatically once saved.</p>
      <form id="dpClaimForm">
        <label class="field"><span>Admin password (min 6 characters)</span><input name="pass" type="password" minlength="6" required placeholder="Create admin password"></label>
        <label class="field"><span>Confirm password</span><input name="pass2" type="password" minlength="6" required placeholder="Repeat password"></label>
        <div class="modal-actions">
          <button class="btn line" type="button" id="dpClaimCancel">Cancel</button>
          <button class="btn" type="submit">Save &amp; Unlock</button>
        </div>
      </form>
    </div>`);
    $('#dpClaimCancel')?.addEventListener('click', closeModal);
    $('#dpClaimForm')?.addEventListener('submit', async e => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const p1 = String(fd.get('pass') || '');
      const p2 = String(fd.get('pass2') || '');
      if (p1 !== p2) { toast('Passwords do not match.', 'bad'); return; }
      try {
        const res = await api('/api/digital/auth/claim-admin', { method: 'POST', body: { password: p1 } });
        saveTok(res.token || '');
        sessionUser = res.user || null;
        adminClaimed = true;
        closeModal();
        toast('Admin session unlocked.', 'ok');
        render();
      } catch (err) {
        toast(err.message, 'bad');
      }
    });
  }

  function sessionBridgePrompt(title, message) {
    const u = currentUser();
    if (!u) return portalGate(title, message, 'Sign in to access the Digital Products Portal.');
    if (typeof isAdmin === 'function' && isAdmin()) {
      return `<section class="block wrap"><div class="panel" style="max-width:480px;margin:0 auto">
        <h2 style="margin-top:0">${esc(title)}</h2>
        <p style="color:var(--muted)">Recognized administrator: <b>${esc(u.email)}</b>. Enter your admin password once to unlock Digital Portal controls.</p>
        <form id="dpAdminQuickUnlock">
          <label class="field"><span>Admin Password</span><input id="dpAdminQuickPass" type="password" minlength="6" required placeholder="Enter admin password" autocomplete="current-password"></label>
          <div class="split-actions">
            <button class="btn" type="submit" id="dpAdminQuickBtn">Unlock Portal</button>
          </div>
        </form>
      </div></section>`;
    }
    return portalGate(title, 'Signed in as ' + u.email + '. Sign in once at the main Sign-In dialog to sync your session across all portals.', 'Sign in / Sync session');
  }

  /* ================= SHARED BADGES, RATINGS & CARDS ================= */
  function verifiedBadgeHtml(label) {
    return `<span class="dp-vbadge">✓ ${esc(label || 'Verified')}</span>`;
  }

  function topSellerBadgeHtml(shortLabel) {
    return `<span class="dp-top-badge">🏆 ${esc(shortLabel ? 'Top of the Week' : 'Top Seller of the Week')}</span>`;
  }

  function legitBuyerPillHtml(verifiedPurchase) {
    return verifiedPurchase ? `<span class="dp-legit-pill" title="Verified buyer who ordered or unlocked this digital product">✓ Legit Buyer</span>` : '';
  }

  function renderRatingBreakdownHtml(breakdown, fallbackCount) {
    const b = breakdown || { average: 0, total: fallbackCount || 0, verifiedCount: 0, counts: { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 } };
    const total = Number(b.total) || 0;
    const avg = total ? Number(b.average || 0).toFixed(1) : '0.0';
    return `<div class="dp-rating-summary">
      <div class="dp-rating-big">
        <strong>${esc(avg)}</strong>
        <div class="stars" style="justify-content:center;margin:4px 0">${stars(b.average || 0)}</div>
        <small class="tnum" style="color:var(--muted);display:block">${total} review${total === 1 ? '' : 's'}</small>
        <small class="tnum" style="color:#047857;font-weight:700;display:block;margin-top:2px">${b.verifiedCount || 0} Legit Buyer${(b.verifiedCount || 0) === 1 ? '' : 's'}</small>
      </div>
      <div class="dp-rating-bars">
        ${[5, 4, 3, 2, 1].map(st => {
          const cnt = (b.counts && b.counts[st]) || 0;
          const pct = total ? Math.round((cnt / total) * 100) : 0;
          return `<div class="dp-rbar-row">
            <span>${st} ★</span>
            <span class="dp-rbar-track"><span class="dp-rbar-fill" style="width:${pct}%"></span></span>
            <span style="text-align:right">${cnt}</span>
          </div>`;
        }).join('')}
      </div>
    </div>`;
  }

  function renderReviewCard(r, showProductLink) {
    return `<div class="review">
      <div class="rhead"><span class="rav">${esc((r.buyerName || '?').slice(0, 1).toUpperCase())}</span>
        <div>
          <div class="who2">
            ${esc(r.buyerName)}
            ${legitBuyerPillHtml(r.verifiedPurchase)}
            ${showProductLink && r.productId ? ` <small style="color:var(--muted);font-weight:500">on <a href="#/digital/product/${esc(r.productId)}">${esc(r.productName || 'Product')}</a></small>` : ''}
          </div>
          <div class="stars">${stars(r.stars)} <small>${esc(r.createdAt)}</small></div>
        </div>
      </div>
      <p>${esc(r.text)}</p>
    </div>`;
  }

  function renderTopSellerSpotlightHtml(top) {
    if (!top) return '';
    const prods = top.previewProducts || [];
    return `<section class="block wrap">
      <div class="dp-top-spotlight">
        <div class="dp-top-ribbon"></div>
        <div class="dp-top-inner">
          <div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px">
              ${topSellerBadgeHtml(false)}
              ${verifiedBadgeHtml('Verified Creator')}
            </div>
            <div class="dp-top-head">
              <span class="dp-avatar" style="width:62px;height:62px;flex:0 0 62px;font-size:22px">
                ${safeUrl(top.profileImage) ? `<img src="${esc(safeUrl(top.profileImage))}" alt="${esc(top.storeName)}">` : esc((top.storeName || 'S').slice(0, 1).toUpperCase())}
              </span>
              <div>
                <h2 style="margin:0;font-size:clamp(20px,2.4vw,26px)">${esc(top.storeName)}</h2>
                <p style="margin:2px 0 0;color:var(--muted);font-size:13.5px">Creator: <b>${esc(top.displayName)}</b> · Verified Digital Storefront</p>
              </div>
            </div>
            <p style="margin:12px 0 0;color:var(--ink);font-size:13.5px">${esc(top.storeDescription)}</p>
            <div class="dp-top-stats tnum">
              <div class="dp-top-stat"><b>${top.rating ? '★ ' + top.rating.toFixed(1) : 'New'}</b><small>${top.reviewCount || 0} legit review${top.reviewCount === 1 ? '' : 's'}</small></div>
              <div class="dp-top-stat"><b>${top.totalSales || 0}</b><small>verified orders</small></div>
              <div class="dp-top-stat"><b>${top.totalDownloads || 0}</b><small>downloads</small></div>
              <div class="dp-top-stat"><b>${top.productCount || 0}</b><small>digital items</small></div>
            </div>
            <div class="split-actions">
              <a class="btn" href="#/digital/seller/${esc(top.id)}">Visit Top Seller Storefront</a>
              <a class="btn line" href="#/digital/sellers">Browse All Verified Sellers</a>
            </div>
          </div>
          <div>
            ${prods.length ? `<div class="dp-top-mini-prods">
              ${prods.map(pr => {
                const th = safeUrl(pr.thumbnail);
                return `<a class="dp-mini-prod" href="#/digital/product/${esc(pr.id)}">
                  <span class="img">${th ? `<img src="${esc(th)}" alt="${esc(pr.name)}" loading="lazy">` : esc(pr.categoryIco || '📦')}</span>
                  <span class="txt"><b>${esc(pr.name)}</b><small>${Number(pr.price) === 0 ? 'Free' : peso(pr.price)}</small></span>
                </a>`;
              }).join('')}
            </div>` : `<div class="panel" style="margin:0;text-align:center"><p style="margin:0;color:var(--muted)">Verified top creator storefront — check back for new releases.</p></div>`}
          </div>
        </div>
      </div>
    </section>`;
  }

  function productCard(p) {
    const thumb = safeUrl(p.thumbnail);
    const totalPhotos = (thumb ? 1 : 0) + ((p.previewImages && p.previewImages.length) || 0);
    const priceHtml = Number(p.price) === 0
      ? '<span class="dp-price free">Free</span>'
      : `<span class="dp-price">${peso(p.price)}</span>`;
    return `<article class="dp-card">
      <a class="dp-thumb" href="#/digital/product/${esc(p.id)}">
        ${thumb ? `<img src="${esc(thumb)}" alt="${esc(p.name)}" loading="lazy">` : `<span>${esc(p.categoryIco || '📦')}</span>`}
        ${p.fileFormat ? `<span class="dp-fmt">${esc(p.fileFormat)}</span>` : ''}
        ${p.featured ? `<span class="dp-feat">Featured</span>` : ''}
        ${totalPhotos > 1 ? `<span class="dp-photo-cnt">📷 ${totalPhotos} photos</span>` : ''}
      </a>
      <div class="dp-body">
        <div class="tagrow">
          <span class="tag">${esc(p.categoryName)}</span>
          ${p.sellerVerified ? verifiedBadgeHtml('Verified') : ''}
        </div>
        <h3><a href="#/digital/product/${esc(p.id)}">${esc(p.name)}</a></h3>
        <p class="dp-desc">${esc(p.description)}</p>
        <div class="dp-meta tnum">
          <span>by <a href="#/digital/seller/${esc(p.sellerId)}">${esc(p.sellerName)}</a></span>
          <span>${p.rating ? '★ ' + p.rating.toFixed(1) + ' (' + (p.reviewCount || 0) + ')' : 'New'} · ${p.downloads || 0} dl</span>
        </div>
        <div class="dp-foot">
          ${priceHtml}
          <a class="btn sm" href="#/digital/product/${esc(p.id)}">View details</a>
        </div>
      </div>
    </article>`;
  }

  /* ================= DIGITAL HOMEPAGE & CATALOG ================= */
  function renderCatalogShell() {
    return `<div id="dpPage"><section class="block wrap"><div class="panel" style="text-align:center">Loading Digital Products Portal…</div></section></div>`;
  }

  async function mountDigitalHome(params, seq) {
    const host = $('#dpPage');
    if (!host) return;
    try {
      await syncSession();
      if (seq != null && (seq !== routeSeq || !$('#dpPage'))) return;
      const data = await api('/api/digital/catalog');
      if (seq != null && (seq !== routeSeq || !$('#dpPage'))) return;
      catalogCache = data;
      const cats = data.categories || [];
      const products = data.products || [];
      const sellers = data.sellers || [];
      const topSeller = data.topSellerOfTheWeek || null;

      const qInit = params.get('q') || '';
      const catInit = params.get('cat') || '';

      const featured = products.filter(p => p.featured).slice(0, 4);
      const newest = products.slice().sort((a, b) => String(b.publishedAt || b.createdAt).localeCompare(String(a.publishedAt || a.createdAt))).slice(0, 4);
      const popular = products.slice().sort((a, b) => ((b.downloads + b.salesCount * 2) - (a.downloads + a.salesCount * 2)) || (b.rating - a.rating)).slice(0, 4);
      const featSellers = sellers.slice(0, 6);

      host.innerHTML = `
        <section class="dp-hero">
          <div class="wrap">
            <p class="pill">💻 Digital Products Portal · Verified Creators · Secure Downloads</p>
            <h1>Digital tools &amp; templates, <em>ready to download.</em></h1>
            <p class="dp-sub">Discover Excel trackers, Canva kits, eBooks, mockups, website templates, AI prompts, and more from verified Marinduque &amp; Filipino creators. All sellers and digital assets require <b>admin approval</b> before appearing live (<b>₱10 per listing</b> or <b>₱50 for 5 credits</b>).</p>
            <form class="search dp-hero-search" id="dpHeroSearch" role="search">
              <label class="sr" for="dpQ">Search digital templates and assets</label>
              <input id="dpQ" type="search" autocomplete="off" value="${esc(qInit)}" placeholder="Search templates, Canva kits, Excel systems, eBooks, mockups…">
              <button type="button" class="dp-search-clear" id="dpHeroClear" aria-label="Clear search" ${qInit ? '' : 'hidden'}>×</button>
              <button class="btn" type="submit">Search</button>
            </form>
            <p class="dp-search-status tnum" id="dpHeroSearchStatus" aria-live="polite"></p>
            <div class="hero-cta">
              <a class="btn sun" href="#/digital/seller">Digital Seller Studio</a>
              <a class="btn ghost" href="#/digital/sellers">Verified Sellers (${sellers.length})</a>
              <a class="btn ghost" href="#/digital/library">My Library &amp; Downloads</a>
            </div>
            <div class="stat-row">
              <div class="stat"><b>${products.length}</b><small>digital products</small></div>
              <div class="stat"><b>${sellers.length}</b><small>verified creators</small></div>
              <div class="stat"><b>₱10</b><small>per listing credit</small></div>
              <div class="stat"><b>₱50</b><small>for 5 listing credits</small></div>
            </div>
          </div>
        </section>

        <section class="block wrap" id="dpInstantSection" hidden>
          <div class="dp-instant-panel">
            <div class="block-head row" style="margin-bottom:14px">
              <div>
                <h2 id="dpInstantHeading" style="margin:0">Instant Search Results</h2>
                <p id="dpInstantSub" style="margin:4px 0 0;color:var(--muted);font-size:13px"></p>
              </div>
              <button type="button" class="btn sm line" id="dpInstantClear">Clear search</button>
            </div>
            <div class="dp-grid" id="dpInstantGrid"></div>
            <p class="empty" id="dpInstantEmpty" hidden>No admin-approved digital templates or assets match your search yet.</p>
          </div>
        </section>

        ${topSeller ? renderTopSellerSpotlightHtml(topSeller) : ''}

        <section class="block wrap">
          <div class="block-head row">
            <div><h2>Browse by category</h2><p>Pick a digital category to filter the marketplace.</p></div>
          </div>
          <div class="cats">
            ${cats.map(c => {
              const count = products.filter(p => p.categoryId === c.id).length;
              return `<button class="cat" type="button" data-dp-cat="${esc(c.id)}">
                <span class="ico">${esc(c.ico)}</span>
                <span><b>${esc(c.name)}</b><small>${count} ${count === 1 ? 'item' : 'items'}</small></span>
              </button>`;
            }).join('')}
          </div>
        </section>

        ${featured.length ? `<section class="block wrap">
          <div class="block-head"><h2>Featured digital products</h2><p>Editor-picked templates, guides, and digital tools.</p></div>
          <div class="dp-grid">${featured.map(productCard).join('')}</div>
        </section>` : ''}

        ${newest.length ? `<section class="block wrap">
          <div class="block-head"><h2>New arrivals</h2><p>Freshly approved listings added to the portal.</p></div>
          <div class="dp-grid">${newest.map(productCard).join('')}</div>
        </section>` : ''}

        ${popular.length ? `<section class="block wrap">
          <div class="block-head"><h2>Popular downloads</h2><p>Most downloaded and top-rated digital resources.</p></div>
          <div class="dp-grid">${popular.map(productCard).join('')}</div>
        </section>` : ''}

        <section class="block wrap">
          <div class="block-head row">
            <div><h2>Verified Digital Sellers</h2><p>Admin-verified creators with real buyer reviews.</p></div>
            <a class="btn sm line" href="#/digital/sellers">View all verified sellers (${sellers.length}) →</a>
          </div>
          ${featSellers.length ? `<div class="dp-seller-grid">
            ${featSellers.map(s => `<a class="dp-seller-card" href="#/digital/seller/${esc(s.id)}">
              <span class="dp-avatar">${safeUrl(s.profileImage) ? `<img src="${esc(safeUrl(s.profileImage))}" alt="${esc(s.storeName)}">` : esc((s.storeName || 'S').slice(0, 1).toUpperCase())}</span>
              <div style="min-width:0">
                <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
                  <b>${esc(s.storeName)}</b>
                  ${verifiedBadgeHtml('Verified')}
                  ${s.isTopSellerOfWeek ? topSellerBadgeHtml(true) : ''}
                </div>
                <small class="tnum" style="display:block;color:var(--muted);margin-top:2px">
                  by ${esc(s.displayName)} · ${s.rating ? '★ ' + s.rating.toFixed(1) + ' (' + (s.reviewCount || 0) + ')' : 'New'} · ${s.productCount || 0} products
                </small>
              </div>
            </a>`).join('')}
          </div>` : `<div class="panel" style="text-align:center">
            <p style="margin:0 0 10px;color:var(--muted)">No verified digital sellers yet. Apply free to become one of the first verified creators on MorionMarket.</p>
            <a class="btn sm sun" href="#/digital/seller">Apply as a Digital Seller</a>
          </div>`}
        </section>

        <section class="block wrap" id="dpCatalog">
          <div class="block-head row">
            <div><h2>All digital products</h2><p>Search and filter admin-approved digital listings.</p></div>
          </div>
          <form class="filters" id="dpFilterForm">
            <input type="search" id="dpFilterQ" value="${esc(qInit)}" placeholder="Search by name, description, creator, or format…">
            <select id="dpFilterCat">
              <option value="">All categories</option>
              ${cats.map(c => `<option value="${esc(c.id)}" ${catInit === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}
            </select>
            <select id="dpFilterSort">
              <option value="popular">Most popular</option>
              <option value="newest">Newest</option>
              <option value="rating">Top rated</option>
              <option value="low">Price: Low to High</option>
              <option value="high">Price: High to Low</option>
            </select>
          </form>
          <div class="dp-grid" id="dpCatalogGrid"></div>
          <p class="empty" id="dpCatalogEmpty" hidden>${products.length ? 'No published digital products match your filters yet.' : 'No admin-approved digital products published yet. Sellers and listings must be verified and approved by the admin first.'}</p>
        </section>

        <section class="block wrap">
          <div class="split">
            <div class="split-ico">💎</div>
            <div>
              <h2>Sell your digital products on MorionMarket</h2>
              <p>Register free as a digital creator, verify your identity with our admin team, and publish products using simple listing credits: <b>₱10 per listing</b> or <b>₱50 for 5 listings</b>. No monthly fees, and unused credits never expire.</p>
              <div class="split-actions">
                <a class="btn" href="#/digital/seller">Apply &amp; Open Seller Studio</a>
                <a class="btn line" href="#/digital/sellers">Browse Verified Sellers</a>
              </div>
            </div>
          </div>
        </section>`;

      const syncRealtimeHeaderSearch = (rawQuery, source) => {
        const heroInp = $('#dpQ');
        const catInp = $('#dpFilterQ');
        const clearBtn = $('#dpHeroClear');
        const statusEl = $('#dpHeroSearchStatus');
        const instantSec = $('#dpInstantSection');
        const instantGrid = $('#dpInstantGrid');
        const instantEmpty = $('#dpInstantEmpty');
        const instantSub = $('#dpInstantSub');

        if (source !== 'hero' && heroInp && heroInp.value !== rawQuery) heroInp.value = rawQuery;
        if (source !== 'catalog' && catInp && catInp.value !== rawQuery) catInp.value = rawQuery;

        const trimmed = String(rawQuery || '').trim();
        if (clearBtn) clearBtn.hidden = trimmed.length === 0;

        paintDigitalCatalog();

        if (!trimmed) {
          if (instantSec) instantSec.hidden = true;
          if (statusEl) {
            statusEl.textContent = products.length
              ? `Instant search across ${products.length} admin-approved template${products.length === 1 ? '' : 's'} & digital asset${products.length === 1 ? '' : 's'}.`
              : 'Waiting for admin-approved sellers and digital listings before items appear in search.';
          }
          return;
        }

        const matches = filterApprovedDigitalProducts(trimmed, '', $('#dpFilterSort')?.value || 'popular');
        if (statusEl) {
          statusEl.textContent = `${matches.length} admin-approved result${matches.length === 1 ? '' : 's'} for “${trimmed}”`;
        }
        if (instantSec) instantSec.hidden = false;
        if (instantSub) {
          instantSub.textContent = `Showing ${matches.length} admin-approved digital template${matches.length === 1 ? '' : 's'} & asset${matches.length === 1 ? '' : 's'} matching “${trimmed}”.`;
        }
        if (instantGrid) instantGrid.innerHTML = matches.map(productCard).join('');
        if (instantEmpty) {
          instantEmpty.hidden = matches.length > 0;
          instantEmpty.textContent = products.length
            ? `No admin-approved digital templates or assets match “${trimmed}”.`
            : 'No admin-approved digital products are published yet. Sellers and listings must be approved by the admin first.';
        }
      };

      syncRealtimeHeaderSearch(qInit, 'init');

      $('#dpQ')?.addEventListener('input', e => syncRealtimeHeaderSearch(e.target.value, 'hero'));
      $('#dpHeroClear')?.addEventListener('click', () => {
        syncRealtimeHeaderSearch('', 'clear');
        $('#dpQ')?.focus();
      });
      $('#dpInstantClear')?.addEventListener('click', () => {
        syncRealtimeHeaderSearch('', 'clear');
        $('#dpQ')?.focus();
      });
      $('#dpHeroSearch')?.addEventListener('submit', e => {
        e.preventDefault();
        const val = $('#dpQ')?.value || '';
        syncRealtimeHeaderSearch(val, 'hero');
        const target = val.trim() ? $('#dpInstantSection') : $('#dpCatalog');
        target?.scrollIntoView({ behavior: 'smooth' });
      });
      $('#dpFilterForm')?.addEventListener('submit', e => { e.preventDefault(); paintDigitalCatalog(); });
      $('#dpFilterQ')?.addEventListener('input', e => syncRealtimeHeaderSearch(e.target.value, 'catalog'));
      $('#dpFilterCat')?.addEventListener('change', paintDigitalCatalog);
      $('#dpFilterSort')?.addEventListener('change', () => {
        paintDigitalCatalog();
        const val = $('#dpQ')?.value || '';
        if (val.trim()) syncRealtimeHeaderSearch(val, 'sort');
      });
      $$('[data-dp-cat]', host).forEach(btn => btn.addEventListener('click', () => {
        $('#dpFilterCat').value = btn.dataset.dpCat;
        paintDigitalCatalog();
        $('#dpCatalog')?.scrollIntoView({ behavior: 'smooth' });
      }));
    } catch (err) {
      host.innerHTML = `<section class="block wrap"><div class="panel"><h2>Could not load Digital Products Portal</h2><p style="color:var(--muted)">${esc(err.message)}</p></div></section>`;
    }
  }

  function filterApprovedDigitalProducts(rawQ, cat, sort) {
    if (!catalogCache) return [];
    const tokens = String(rawQ || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
    let list = (catalogCache.products || []).filter(p => {
      // Enforce admin-approved published status and verified creator defensively
      if (p.status !== 'published' || !p.sellerVerified) return false;
      if (cat && p.categoryId !== cat) return false;
      if (tokens.length) {
        const hay = [
          p.name, p.description, p.sellerName, p.sellerDisplayName,
          p.categoryName, p.fileFormat, p.fileName, p.license,
          Number(p.price) === 0 ? 'free' : ''
        ].join(' ').toLowerCase();
        for (const tok of tokens) {
          if (!hay.includes(tok)) return false;
        }
      }
      return true;
    });
    if (sort === 'newest') list.sort((a, b) => String(b.publishedAt || b.createdAt).localeCompare(String(a.publishedAt || a.createdAt)));
    else if (sort === 'rating') list.sort((a, b) => (b.rating - a.rating) || (b.reviewCount - a.reviewCount));
    else if (sort === 'low') list.sort((a, b) => a.price - b.price);
    else if (sort === 'high') list.sort((a, b) => b.price - a.price);
    else list.sort((a, b) => ((b.downloads + b.salesCount * 2) - (a.downloads + a.salesCount * 2)));
    return list;
  }

  function paintDigitalCatalog() {
    const grid = $('#dpCatalogGrid');
    const empty = $('#dpCatalogEmpty');
    if (!grid || !catalogCache) return;
    const q = $('#dpFilterQ')?.value || '';
    const cat = $('#dpFilterCat')?.value || '';
    const sort = $('#dpFilterSort')?.value || 'popular';
    const list = filterApprovedDigitalProducts(q, cat, sort);

    grid.innerHTML = list.map(productCard).join('');
    if (empty) empty.hidden = list.length > 0;
  }

  /* ================= VERIFIED SELLERS DIRECTORY ================= */
  async function mountSellersDirectory(params, seq) {
    const host = $('#dpPage');
    if (!host) return;
    try {
      await syncSession();
      if (seq != null && (seq !== routeSeq || !$('#dpPage'))) return;
      const data = await api('/api/digital/sellers');
      if (seq != null && (seq !== routeSeq || !$('#dpPage'))) return;
      const sellers = data.sellers || [];
      const topSeller = data.topSellerOfTheWeek || null;

      host.innerHTML = `
        <section class="block wrap">
          <div class="block-head row">
            <div>
              <p style="margin:0 0 6px"><a href="#/digital">← Back to Digital Products Portal</a></p>
              <h1 style="margin:0;font-size:clamp(22px,3vw,30px)">Verified Digital Sellers Directory</h1>
              <p style="margin:4px 0 0;color:var(--muted)">Browse admin-verified digital creators, Top Seller of the Week, and legit buyer ratings.</p>
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap">
              <a class="btn sm sun" href="#/digital/seller">Become a Verified Creator</a>
            </div>
          </div>
        </section>

        ${topSeller ? renderTopSellerSpotlightHtml(topSeller) : ''}

        <section class="block wrap">
          <form class="filters" id="dpDirFilterForm">
            <input type="search" id="dpDirQ" placeholder="Search seller store name, creator name, or specialty…">
            <select id="dpDirSort">
              <option value="weekly">Top Seller Ranking</option>
              <option value="rating">Highest Legit Star Rating</option>
              <option value="downloads">Most Downloads &amp; Orders</option>
              <option value="products">Most Published Products</option>
            </select>
          </form>
          <div class="dp-dir-grid" id="dpDirGrid"></div>
          <p class="empty" id="dpDirEmpty" hidden>No verified digital sellers match your search yet.</p>
        </section>`;

      const paintDirectory = () => {
        const q = ($('#dpDirQ')?.value || '').trim().toLowerCase();
        const sort = $('#dpDirSort')?.value || 'weekly';
        let list = sellers.filter(s => {
          if (!q) return true;
          return [s.storeName, s.displayName, s.storeDescription].join(' ').toLowerCase().includes(q);
        });
        if (sort === 'rating') list.sort((a, b) => (b.rating - a.rating) || (b.verifiedReviewCount - a.verifiedReviewCount));
        else if (sort === 'downloads') list.sort((a, b) => ((b.totalDownloads + b.totalSales * 2) - (a.totalDownloads + a.totalSales * 2)));
        else if (sort === 'products') list.sort((a, b) => (b.productCount - a.productCount));
        else list.sort((a, b) => (Number(b.isTopSellerOfWeek) - Number(a.isTopSellerOfWeek)) || (b.weeklyScore - a.weeklyScore));

        const grid = $('#dpDirGrid');
        const empty = $('#dpDirEmpty');
        if (grid) {
          grid.innerHTML = list.map(s => {
            const banner = safeUrl(s.bannerImage);
            const av = safeUrl(s.profileImage);
            return `<article class="dp-dir-card">
              <div class="dp-dir-banner">
                ${banner ? `<img src="${esc(banner)}" alt="${esc(s.storeName)} cover" loading="lazy">` : ''}
              </div>
              <div class="dp-dir-body">
                <div class="dp-dir-av-row">
                  <span class="dp-avatar">${av ? `<img src="${esc(av)}" alt="${esc(s.storeName)}">` : esc((s.storeName || 'S').slice(0, 1).toUpperCase())}</span>
                  <div style="display:flex;gap:5px;flex-wrap:wrap;justify-content:flex-end">
                    ${s.isTopSellerOfWeek ? topSellerBadgeHtml(true) : ''}
                    ${verifiedBadgeHtml('Verified')}
                  </div>
                </div>
                <div>
                  <h3 style="margin:2px 0 0;font-size:16.5px"><a href="#/digital/seller/${esc(s.id)}">${esc(s.storeName)}</a></h3>
                  <small style="color:var(--muted)">Creator: ${esc(s.displayName)}</small>
                </div>
                <p class="dp-desc">${esc(s.storeDescription)}</p>
                <div class="dp-dir-stats">
                  <span>${s.rating ? '★ ' + s.rating.toFixed(1) + ' (' + (s.reviewCount || 0) + ')' : 'New creator'}</span>
                  <span>${s.productCount || 0} item${s.productCount === 1 ? '' : 's'}</span>
                  <span>${s.totalDownloads || 0} dl</span>
                  <span>${s.totalSales || 0} orders</span>
                </div>
                <a class="btn sm line" href="#/digital/seller/${esc(s.id)}" style="width:100%;text-align:center">Visit Storefront</a>
              </div>
            </article>`;
          }).join('');
        }
        if (empty) empty.hidden = list.length > 0;
      };

      paintDirectory();
      $('#dpDirFilterForm')?.addEventListener('submit', e => { e.preventDefault(); paintDirectory(); });
      $('#dpDirQ')?.addEventListener('input', paintDirectory);
      $('#dpDirSort')?.addEventListener('change', paintDirectory);
    } catch (err) {
      host.innerHTML = `<section class="block wrap"><div class="panel"><h2>Could not load Verified Sellers</h2><p style="color:var(--muted)">${esc(err.message)}</p></div></section>`;
    }
  }

  /* ================= PRODUCT DETAILS ================= */
  async function mountProductDetail(id, seq) {
    const host = $('#dpPage');
    if (!host) return;
    try {
      await syncSession();
      if (seq != null && (seq !== routeSeq || !$('#dpPage'))) return;
      const data = await api('/api/digital/products/' + encodeURIComponent(id));
      if (seq != null && (seq !== routeSeq || !$('#dpPage'))) return;
      const p = data.product;
      const seller = data.seller;
      const reviews = data.reviews || [];
      const thumb = safeUrl(p.thumbnail);
      const previews = (p.previewImages || []).map(safeUrl).filter(Boolean);
      const gallery = [
        ...(thumb ? [{ src: thumb, label: 'Cover' }] : []),
        ...previews.map((src, i) => ({ src, label: 'Mockup ' + (i + 1) }))
      ];

      host.innerHTML = `<section class="block wrap">
        <p style="margin:0 0 12px"><a href="#/digital">← Back to Digital Products</a></p>
        ${p.status && p.status !== 'published' ? `<div style="margin:0 0 12px;padding:8px 12px;border-radius:8px;background:#fff7ed;color:#9a3412;font-size:13px;border:1px solid #fed7aa">👁️ Preview mode — this listing is <b>${esc(p.status)}</b>. Only you and the admin can see it.</div>` : ''}
        <div class="dp-detail-top">
          <div>
            ${gallery.length ? `
              <div class="dp-gallery-stage">
                <img class="dp-main-img" id="dpGalleryMain" src="${esc(gallery[0].src)}" alt="${esc(p.name)}" data-viewdoc="${esc(gallery[0].src)}" data-docname="${esc(p.name)} — ${esc(gallery[0].label)}">
                <div class="dp-gallery-bar">
                  <span class="dp-gallery-pill tnum" id="dpGalleryCounter">${gallery[0].label} · 1 / ${gallery.length}</span>
                  <button type="button" class="dp-gallery-pill" id="dpGalleryZoom" data-viewdoc="${esc(gallery[0].src)}" data-docname="${esc(p.name)}">🔍 Zoom photo</button>
                </div>
              </div>
              ${gallery.length > 1 ? `<div class="dp-previews" role="list" aria-label="Product mockups and photos">
                ${gallery.map((g, idx) => `<button type="button" class="dp-gallery-thumb ${idx === 0 ? 'on' : ''}" data-gal-idx="${idx}" title="${esc(g.label)}">
                  <img src="${esc(g.src)}" alt="${esc(p.name)} ${esc(g.label)}">
                </button>`).join('')}
              </div>` : ''}
            ` : `<div class="dp-main-img" style="display:grid;place-items:center;font-size:64px">${esc(p.categoryIco || '📦')}</div>`}
          </div>
          <div class="panel">
            <div class="tagrow" style="margin-bottom:6px">
              <span class="tag">${esc(p.categoryName)}</span>
              ${p.sellerVerified ? verifiedBadgeHtml('Verified Creator') : ''}
              ${seller && seller.isTopSellerOfWeek ? topSellerBadgeHtml(true) : ''}
              ${statusBadge(p.status)}
            </div>
            <h1 style="font-size:clamp(22px,3vw,30px);margin-bottom:.25em">${esc(p.name)}</h1>
            <div class="stars tnum" style="margin-bottom:8px">${stars(p.rating)} <span>${p.rating ? p.rating.toFixed(1) : 'New'} · ${reviews.length} review${reviews.length === 1 ? '' : 's'} · ${p.downloads || 0} downloads</span></div>
            <div style="font-size:28px;font-weight:800;color:${Number(p.price) === 0 ? '#15803d' : 'var(--brand)'};margin:8px 0 12px" class="tnum">
              ${Number(p.price) === 0 ? 'Free' : peso(p.price)}
            </div>
            <div class="product" style="margin-bottom:8px"><span>File format</span><b>${esc(p.fileFormat || 'Digital')} · ${esc(p.fileSizeLabel)}</b></div>
            <div class="product" style="margin-bottom:14px"><span>Usage license</span><b>${esc(p.license || 'Personal Use')}</b></div>

            ${!sessionUser ? `
              <button class="btn" id="dpNeedLogin" style="width:100%">Sign in to access or order</button>
            ` : data.hasAccess ? `
              <button class="btn ok" id="dpDownloadBtn" data-id="${esc(p.id)}" style="width:100%">⬇ Download Digital File (${esc(p.fileFormat)})</button>
              <p class="formnote" style="margin-top:8px">Your download access is active. Links are short-lived and bound to your account.</p>
            ` : data.myOrder && data.myOrder.status === 'pending_confirmation' ? `
              <div class="vnote pend">⏳ Order request sent (${esc(data.myOrder.id)}). Waiting for the seller or admin to confirm and unlock your download.</div>
              <a class="btn line" href="#/digital/library" style="width:100%">View in My Library</a>
            ` : Number(p.price) === 0 ? `
              <button class="btn ok" id="dpOrderFree" data-id="${esc(p.id)}" style="width:100%">Get Free Download</button>
            ` : `
              <form id="dpOrderForm" data-id="${esc(p.id)}">
                <label class="field"><span>Order note / payment reference (optional)</span>
                  <input name="note" maxlength="250" placeholder="e.g. GCash ref or message to seller"></label>
                <button class="btn sun" type="submit" style="width:100%">Request Order — ${peso(p.price)}</button>
                <p class="formnote" style="margin-top:6px">Coordinate payment directly with the seller. Once confirmed, your secure download unlocks immediately.</p>
              </form>
            `}

            <div class="split-actions" style="margin-top:12px">
              ${seller ? `<a class="btn sm line" href="#/digital/seller/${esc(seller.id)}">Visit Seller Storefront</a>` : ''}
              <button class="btn sm line" id="dpReportBtn" data-id="${esc(p.id)}">⚑ Report listing</button>
            </div>
          </div>
        </div>

        <div class="two" style="margin-top:18px">
          <div class="panel">
            <h2>Description &amp; Instructions</h2>
            <p style="white-space:pre-line;margin-top:0">${esc(p.description)}</p>
            <h3 style="margin-top:16px;font-size:16px">Usage &amp; Download Instructions</h3>
            <p style="white-space:pre-line;color:var(--muted)">${esc(p.instructions)}</p>
            ${seller ? `<div class="mini" style="margin-top:14px">
              <span class="dp-avatar">${safeUrl(seller.profileImage) ? `<img src="${esc(safeUrl(seller.profileImage))}" alt="${esc(seller.storeName)}">` : esc((seller.storeName || 'S').slice(0, 1).toUpperCase())}</span>
              <div>
                <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
                  <b>${esc(seller.storeName)}</b>
                  ${seller.verified ? verifiedBadgeHtml('Verified') : ''}
                </div>
                <small class="tnum">Creator: ${esc(seller.displayName)}${seller.rating ? ' · ★ ' + seller.rating.toFixed(1) : ''}</small>
              </div>
              <div class="spacer"><a class="btn sm line" href="#/digital/seller/${esc(seller.id)}">Storefront</a></div>
            </div>` : ''}
          </div>
          <div class="panel">
            <h2>Legit Star Reviews (${reviews.length})</h2>
            ${renderRatingBreakdownHtml(data.ratingBreakdown, reviews.length)}
            <div class="rowlist" style="margin-bottom:14px">
              ${reviews.length ? reviews.map(r => renderReviewCard(r, false)).join('') : '<p style="color:var(--muted)">No reviews yet. Be the first to review this digital product.</p>'}
            </div>
            ${sessionUser ? `<form id="dpReviewForm" data-id="${esc(p.id)}">
              <div class="grid2">
                <label class="field"><span>Rating</span><select name="stars">
                  <option value="5">★★★★★ Excellent</option><option value="4">★★★★ Good</option>
                  <option value="3">★★★ OK</option><option value="2">★★ Poor</option><option value="1">★ Bad</option>
                </select></label>
                <label class="field"><span>Your name</span><input name="buyerName" required value="${esc(sessionUser.name)}"></label>
              </div>
              <label class="field"><span>Your review</span><textarea name="text" required maxlength="400" placeholder="Share how this digital product helped you…"></textarea></label>
              <button class="btn sm" type="submit">Post review</button>
            </form>` : '<p class="formnote">Sign in to post a review.</p>'}
          </div>
        </div>
      </section>`;

      // Interactive gallery mockup switcher
      $$('[data-gal-idx]', host).forEach(btn => btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.galIdx) || 0;
        const item = gallery[idx];
        if (!item) return;
        const main = $('#dpGalleryMain');
        const zoom = $('#dpGalleryZoom');
        const cnt = $('#dpGalleryCounter');
        if (main) {
          main.src = item.src;
          main.dataset.viewdoc = item.src;
          main.dataset.docname = `${p.name} — ${item.label}`;
        }
        if (zoom) {
          zoom.dataset.viewdoc = item.src;
          zoom.dataset.docname = `${p.name} — ${item.label}`;
        }
        if (cnt) cnt.textContent = `${item.label} · ${idx + 1} / ${gallery.length}`;
        $$('[data-gal-idx]', host).forEach(b => b.classList.toggle('on', Number(b.dataset.galIdx) === idx));
      }));

      $('#dpNeedLogin')?.addEventListener('click', () => openAuth('in'));
      $('#dpDownloadBtn')?.addEventListener('click', () => triggerSecureDownload(p.id));
      $('#dpOrderFree')?.addEventListener('click', async () => {
        try {
          await api('/api/digital/orders', { method: 'POST', body: { productId: p.id } });
          toast('Digital product unlocked! Starting your library access.', 'ok');
          mountProductDetail(id);
        } catch (err) { toast(err.message, 'bad'); }
      });
      $('#dpOrderForm')?.addEventListener('submit', async e => {
        e.preventDefault();
        const fd = new FormData(e.target);
        try {
          await api('/api/digital/orders', { method: 'POST', body: { productId: p.id, note: String(fd.get('note') || '') } });
          toast('Order request submitted to the seller.', 'ok');
          mountProductDetail(id);
        } catch (err) { toast(err.message, 'bad'); }
      });
      $('#dpReviewForm')?.addEventListener('submit', async e => {
        e.preventDefault();
        const fd = new FormData(e.target);
        try {
          await api('/api/digital/reviews', {
            method: 'POST',
            body: { productId: p.id, stars: Number(fd.get('stars')), buyerName: String(fd.get('buyerName')), text: String(fd.get('text')) }
          });
          toast('Review posted. Salamat!', 'ok');
          mountProductDetail(id);
        } catch (err) { toast(err.message, 'bad'); }
      });
      $('#dpReportBtn')?.addEventListener('click', () => openReportModal(p));
    } catch (err) {
      host.innerHTML = `<section class="block wrap"><div class="panel"><h2>Product unavailable</h2><p style="color:var(--muted)">${esc(err.message)}</p><a class="btn" href="#/digital">Back to portal</a></div></section>`;
    }
  }

  async function openReportModal(product) {
    if (!sessionUser) await syncSession();
    if (!sessionUser) { openAuth('in', 'Sign in to report a listing.'); return; }
    openModal(`<div class="modal-body">
      <h3>Report listing: ${esc(product.name)}</h3>
      <p class="sub">Help keep MorionMarket safe and accurate.</p>
      <form id="dpReportForm">
        <label class="field"><span>Report type</span><select name="kind">
          <option value="report">Quality / Misleading Listing</option>
          <option value="copyright">Copyright / Ownership Complaint</option>
          <option value="dispute">Seller Dispute</option>
        </select></label>
        <label class="field"><span>Reason</span><input name="reason" required maxlength="100" placeholder="e.g. Broken file or unauthorized copy"></label>
        <label class="field"><span>Details</span><textarea name="details" required maxlength="500" placeholder="Describe the issue clearly…"></textarea></label>
        <div class="modal-actions">
          <button class="btn line" type="button" id="dpReportCancel">Cancel</button>
          <button class="btn bad" type="submit">Submit Report</button>
        </div>
      </form>
    </div>`);
    $('#dpReportCancel')?.addEventListener('click', closeModal);
    $('#dpReportForm')?.addEventListener('submit', async e => {
      e.preventDefault();
      const fd = new FormData(e.target);
      try {
        await api('/api/digital/reports', {
          method: 'POST',
          body: {
            productId: product.id,
            kind: String(fd.get('kind')),
            reason: String(fd.get('reason')),
            details: String(fd.get('details'))
          }
        });
        closeModal();
        toast('Report submitted to the admin team.', 'ok');
      } catch (err) { toast(err.message, 'bad'); }
    });
  }

  async function triggerSecureDownload(productId) {
    try {
      const res = await api('/api/digital/download/request/' + encodeURIComponent(productId), { method: 'POST', body: {} });
      const a = document.createElement('a');
      a.href = res.downloadUrl;
      a.rel = 'noopener';
      document.body.appendChild(a);
      a.click();
      a.remove();
      toast('Secure download started.', 'ok');
    } catch (err) {
      toast(err.message, 'bad');
    }
  }

  /* ================= SELLER STOREFRONT ================= */
  async function mountSellerStorefront(sellerId, seq) {
    const host = $('#dpPage');
    if (!host) return;
    try {
      await syncSession();
      if (seq != null && (seq !== routeSeq || !$('#dpPage'))) return;
      const data = await api('/api/digital/sellers/' + encodeURIComponent(sellerId));
      if (seq != null && (seq !== routeSeq || !$('#dpPage'))) return;
      const s = data.seller;
      const products = data.products || [];
      const reviews = data.reviews || [];
      const banner = safeUrl(s.bannerImage);
      const avatar = safeUrl(s.profileImage);

      host.innerHTML = `<section class="block wrap">
        <p style="margin:0 0 12px;display:flex;gap:14px;flex-wrap:wrap">
          <a href="#/digital">← Digital Products Portal</a>
          <a href="#/digital/sellers">Verified Sellers Directory</a>
        </p>

        <div class="dp-store-cover">
          ${banner ? `<img src="${esc(banner)}" alt="${esc(s.storeName)} cover banner">` : ''}
        </div>
        <div class="dp-store-hero-bar">
          <span class="dp-avatar" style="width:70px;height:70px;flex:0 0 70px;font-size:26px">
            ${avatar ? `<img src="${esc(avatar)}" alt="${esc(s.storeName)}">` : esc((s.storeName || 'S').slice(0, 1).toUpperCase())}
          </span>
          <div style="flex:1;min-width:220px">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:2px">
              <span class="kicker" style="margin:0">Digital Seller Storefront</span>
              ${verifiedBadgeHtml('Verified Creator')}
              ${s.isTopSellerOfWeek ? topSellerBadgeHtml(false) : ''}
            </div>
            <h1 style="margin:0;font-size:clamp(22px,2.8vw,28px)">${esc(s.storeName)}</h1>
            <p style="margin:4px 0 0;color:var(--muted)" class="tnum">
              by <b>${esc(s.displayName)}</b> · ${s.rating ? '★ ' + s.rating.toFixed(1) + ' (' + reviews.length + ' review' + (reviews.length === 1 ? '' : 's') + ')' : 'New creator'} · ${products.length} product${products.length === 1 ? '' : 's'} · ${s.totalDownloads || 0} downloads
            </p>
          </div>
        </div>

        <div class="two">
          <div class="panel">
            <h2 style="margin-top:0">About this creator</h2>
            <p style="margin-bottom:14px;white-space:pre-line">${esc(s.storeDescription)}</p>
            <div class="dp-top-stats tnum" style="margin-bottom:0">
              <div class="dp-top-stat"><b>${s.rating ? '★ ' + s.rating.toFixed(1) : '—'}</b><small>creator rating</small></div>
              <div class="dp-top-stat"><b>${s.verifiedReviewCount || 0}</b><small>legit reviews</small></div>
              <div class="dp-top-stat"><b>${s.totalSales || 0}</b><small>verified orders</small></div>
              <div class="dp-top-stat"><b>${s.totalDownloads || 0}</b><small>downloads</small></div>
            </div>
          </div>

          <div class="panel">
            <h2 style="margin-top:0">Legit Buyer Reviews (${reviews.length})</h2>
            ${renderRatingBreakdownHtml(data.ratingBreakdown, reviews.length)}
            <div class="rowlist" style="max-height:360px;overflow:auto">
              ${reviews.length ? reviews.map(r => renderReviewCard(r, true)).join('') : '<p style="color:var(--muted);margin:0">No buyer reviews yet for this storefront.</p>'}
            </div>
          </div>
        </div>

        <div class="block-head" style="margin-top:22px"><h2>Published Digital Products (${products.length})</h2></div>
        ${products.length ? `<div class="dp-grid">${products.map(productCard).join('')}</div>` : '<p class="empty">No published products yet.</p>'}
      </section>`;
    } catch (err) {
      host.innerHTML = `<section class="block wrap"><div class="panel"><h2>Storefront not found</h2><p style="color:var(--muted)">${esc(err.message)}</p><a class="btn" href="#/digital">Back to portal</a></div></section>`;
    }
  }

  /* ================= CUSTOMER LIBRARY ================= */
  async function mountLibrary(seq) {
    const host = $('#dpPage');
    if (!host) return;
    await syncSession();
    if (seq != null && (seq !== routeSeq || !$('#dpPage'))) return;
    if (!sessionUser) {
      host.innerHTML = sessionBridgePrompt('My Digital Library', 'Sign in to view your digital product orders and access secure downloads.');
      attachBridgeHandlers();
      return;
    }
    try {
      const data = await api('/api/digital/my/library');
      if (seq != null && (seq !== routeSeq || !$('#dpPage'))) return;
      libraryCache = data;
      const downloads = data.downloads || [];
      const orders = data.orders || [];
      host.innerHTML = `<section class="block wrap">
        <div class="acc-head">
          <div>
            <span class="kicker">Digital Library</span>
            <h2 style="margin:0">My Digital Purchases &amp; Downloads</h2>
            <p style="margin:2px 0 0;color:var(--muted)">${esc(sessionUser.email)} · ${downloads.length} unlocked file${downloads.length === 1 ? '' : 's'}</p>
          </div>
          <div style="margin-left:auto;display:flex;gap:8px;flex-wrap:wrap">
            <a class="btn sm line" href="#/digital">Browse Digital Portal</a>
            <a class="btn sm sun" href="#/digital/seller">Seller Studio</a>
          </div>
        </div>

        <div class="panel">
          <h2>Unlocked Downloads</h2>
          ${downloads.length ? `<div class="dp-grid">${downloads.map(({ access, product }) => `<article class="dp-card">
            <div class="dp-thumb">
              ${safeUrl(product.thumbnail) ? `<img src="${esc(safeUrl(product.thumbnail))}" alt="${esc(product.name)}">` : esc(product.categoryIco || '📦')}
              <span class="dp-fmt">${esc(product.fileFormat)}</span>
            </div>
            <div class="dp-body">
              <h3><a href="#/digital/product/${esc(product.id)}">${esc(product.name)}</a></h3>
              <p class="dp-desc">${esc(product.fileName)} · ${esc(product.fileSizeLabel)}</p>
              <small style="color:var(--muted)">Downloaded ${access.downloadCount || 0} time${access.downloadCount === 1 ? '' : 's'}</small>
              <div class="dp-foot">
                <button class="btn sm ok" data-dpdl="${esc(product.id)}">⬇ Download</button>
                <a class="btn sm line" href="#/digital/product/${esc(product.id)}">Review</a>
              </div>
            </div>
          </article>`).join('')}</div>` : '<p style="color:var(--muted)">No unlocked downloads yet. Browse free or paid items in the Digital Products Portal.</p>'}
        </div>

        <div class="panel">
          <h2>Order History</h2>
          ${orders.length ? `<table class="table">
            <thead><tr><th>Product</th><th>Seller</th><th>Amount</th><th>Status</th><th>Date</th></tr></thead>
            <tbody>${orders.map(o => `<tr>
              <td><a href="#/digital/product/${esc(o.productId)}">${esc(o.productName)}</a></td>
              <td>${esc(o.sellerName)}</td>
              <td>${o.amount === 0 ? 'Free' : peso(o.amount)}</td>
              <td>${statusBadge(o.status)}</td>
              <td>${esc(String(o.createdAt).slice(0, 10))}</td>
            </tr>`).join('')}</tbody>
          </table>` : '<p style="color:var(--muted)">No digital product orders yet.</p>'}
        </div>
      </section>`;
      $$('[data-dpdl]', host).forEach(b => b.addEventListener('click', () => triggerSecureDownload(b.dataset.dpdl)));
    } catch (err) {
      host.innerHTML = `<section class="block wrap"><div class="panel"><h2>Could not load library</h2><p style="color:var(--muted)">${esc(err.message)}</p></div></section>`;
    }
  }

  /* ================= SELLER DASHBOARD ================= */
  function studioNavLabel(tab) {
    const map = {
      studio: 'Studio Workspace',
      credits: 'Listing Credits',
      submit: 'Submit Product',
      status: 'Approval Status',
      products: 'My Products',
      orders: 'Customer Orders',
      reviews: 'Ratings & Reviews',
      sales: 'Sales & Downloads',
      profile: 'Store Profile',
      notifs: 'Notifications',
      support: 'Support'
    };
    return map[tab] || 'Studio Workspace';
  }

  function studioHashForTab(tab) {
    return '#/digital/seller/' + encodeURIComponent(normalizeStudioTab(tab));
  }

  function formatSyncClock(iso) {
    if (!iso) return new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso).slice(11, 19);
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  }

  function formatBytesClient(bytes) {
    const b = Number(bytes) || 0;
    if (b < 1024) return b + ' B';
    if (b < 1024 * 1024) return (b / 1024).toFixed(1) + ' KB';
    return (b / (1024 * 1024)).toFixed(2) + ' MB';
  }

  function productStatusFingerprint(data) {
    const acct = (data && data.creditAccount) || {};
    const prods = (data && data.products) || [];
    const reqs = (data && data.creditRequests) || [];
    return JSON.stringify({
      s: data && data.status,
      a: [acct.available, acct.reserved, acct.used, acct.totalGranted],
      p: prods.map(p => [p.id, p.status, p.creditState, p.reviewNote, p.updatedAt, Object.values(p.reviewChecklist || {}).filter(Boolean).length]),
      r: reqs.map(r => [r.id, r.status, r.resolvedAt]),
      n: data && data.unreadNotifications
    });
  }

  function isDigitalAdmin(data) {
    return !!(
      (data && (data.unlimitedCredits || (data.user && data.user.isAdmin)))
      || (sessionUser && sessionUser.isAdmin)
      || (typeof isAdmin === 'function' && isAdmin())
    );
  }

  function renderStudioKpiStrip(data) {
    const acct = data.creditAccount || { available: 0, reserved: 0, used: 0, totalGranted: 0 };
    const products = data.products || [];
    const inReview = products.filter(p => ['submitted', 'pending_review'].includes(p.status)).length;
    const revNeeded = products.filter(p => p.status === 'revision_required').length;
    const published = products.filter(p => p.status === 'published').length;
    const isUnlimited = isDigitalAdmin(data);
    return `<div class="dp-kpi-strip">
      <div class="dp-kpi">
        <div class="dp-kpi-lbl">Available Credits</div>
        <div class="dp-kpi-val ok">${isUnlimited ? '∞' : acct.available}</div>
        <div class="dp-kpi-sub tnum">${isUnlimited ? 'Admin Unlimited · ₱0/listing' : '₱10/listing · ready to submit'}</div>
      </div>
      <div class="dp-kpi">
        <div class="dp-kpi-lbl">Reserved in Review</div>
        <div class="dp-kpi-val">${acct.reserved}</div>
        <div class="dp-kpi-sub tnum">${inReview} awaiting decision</div>
      </div>
      <div class="dp-kpi">
        <div class="dp-kpi-lbl">Published Live</div>
        <div class="dp-kpi-val brand">${published}</div>
        <div class="dp-kpi-sub tnum">${isUnlimited ? 'Instant admin publishing' : `${acct.used} credits consumed`}</div>
      </div>
      <div class="dp-kpi">
        <div class="dp-kpi-lbl">Action Needed</div>
        <div class="dp-kpi-val">${revNeeded}</div>
        <div class="dp-kpi-sub">${revNeeded ? 'revision requested' : 'all queues clear'}</div>
      </div>
    </div>`;
  }

  function renderCreditAllocationBar(acct) {
    const avail = Number(acct.available) || 0;
    const res = Number(acct.reserved) || 0;
    const used = Number(acct.used) || 0;
    const total = Math.max(1, avail + res + used);
    const pAvail = Math.round((avail / total) * 100);
    const pRes = Math.round((res / total) * 100);
    const pUsed = Math.max(0, 100 - pAvail - pRes);
    const hasAny = (avail + res + used) > 0;
    return `
      <div class="dp-credit-meter" aria-label="Listing credit allocation">
        ${hasAny ? `
          <div class="dp-cm-avail" style="width:${pAvail}%"></div>
          <div class="dp-cm-res" style="width:${pRes}%"></div>
          <div class="dp-cm-used" style="width:${pUsed}%"></div>
        ` : ''}
      </div>
      <div class="dp-meter-legend tnum">
        <span><i style="background:#16a34a"></i> Available: <b>${avail}</b></span>
        <span><i style="background:var(--gold)"></i> Reserved in review: <b>${res}</b></span>
        <span><i style="background:var(--brand)"></i> Consumed (published): <b>${used}</b></span>
        <span>Total granted: <b>${Number(acct.totalGranted) || 0}</b></span>
      </div>`;
  }

  function renderApprovalPipelineList(products, checklistItems, filterVal) {
    const items = (products || []).filter(p => {
      if (filterVal === 'review') return ['submitted', 'pending_review'].includes(p.status);
      if (filterVal === 'revision') return p.status === 'revision_required';
      if (filterVal === 'published') return ['published', 'approved'].includes(p.status);
      if (filterVal === 'other') return ['draft', 'rejected', 'suspended', 'archived'].includes(p.status);
      return true;
    });

    if (!items.length) {
      return `<div style="padding:18px 4px;color:var(--muted)">
        <p style="margin:0 0 10px">${products.length ? 'No products match this approval filter.' : 'You have not submitted any digital products yet.'}</p>
        <button type="button" class="btn sm" data-jump-dstab="submit">Submit Your First Digital Product</button>
      </div>`;
    }

    const totalChecks = (checklistItems && checklistItems.length) || 10;
    return `<div class="dp-pipe-list">${items.map(p => {
      const thumb = safeUrl(p.thumbnail);
      const checkedCount = Object.values(p.reviewChecklist || {}).filter(Boolean).length;
      const pct = Math.round((checkedCount / totalChecks) * 100);
      const st = p.status;
      const s1 = st === 'draft' ? 'curr' : 'done';
      const s2 = ['submitted', 'pending_review'].includes(st) ? 'curr' : (['revision_required', 'approved', 'published', 'rejected', 'suspended'].includes(st) ? 'done' : '');
      const s3 = st === 'revision_required' ? 'bad'
        : st === 'rejected' || st === 'suspended' ? 'bad'
          : ['approved', 'published'].includes(st) ? 'done' : '';
      const s4 = st === 'published' ? 'done' : st === 'approved' ? 'curr' : '';

      const step3Label = st === 'revision_required' ? '3. Revision Needed'
        : st === 'rejected' ? '3. Rejected (Released)'
          : st === 'suspended' ? '3. Suspended'
            : ['approved', 'published'].includes(st) ? '3. Approved'
              : '3. Admin Decision';

      return `<article class="dp-pipe-item">
        <div class="dp-pipe-top">
          <div class="dp-pipe-title">
            <span class="thumb" ${safeCssUrl(thumb) ? `style="background-image:url('${esc(safeCssUrl(thumb))}')"` : ''}>${safeCssUrl(thumb) ? '' : esc(p.categoryIco || '📦')}</span>
            <div>
              <b>${esc(p.name)}</b>
              <div class="dp-pipe-meta tnum">
                ${esc(p.categoryName)} · ${p.price === 0 ? 'Free' : peso(p.price)} · ${esc(p.fileFormat || 'Digital')} (${esc(p.fileSizeLabel)}) · Credit: <b>${esc(p.creditState)}</b>
              </div>
            </div>
          </div>
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
            ${statusBadge(st)}
            ${st !== 'suspended' ? `<button type="button" class="btn sm line" data-ds-edit="${esc(p.id)}">Edit</button>` : ''}
            ${['draft', 'revision_required', 'rejected'].includes(st)
              ? `<button type="button" class="btn sm ok" data-ds-submit="${esc(p.id)}">${st === 'revision_required' ? 'Resubmit Revision (0 Extra Credits)' : 'Submit (1 Credit)'}</button>`
              : ''}
            ${st === 'published' ? `<a class="btn sm line" href="#/digital/product/${esc(p.id)}">View Live</a>` : ''}
          </div>
        </div>

        <div class="dp-steps">
          <div class="dp-step ${s1}">${st === 'draft' ? '1. Saved Draft' : '1. Submitted'}</div>
          <div class="dp-step ${s2}">${st === 'pending_review' ? '2. Reviewing Now' : '2. Admin Queue'}</div>
          <div class="dp-step ${s3}">${esc(step3Label)}</div>
          <div class="dp-step ${s4}">${st === 'published' ? '4. Live in Portal' : '4. Published'}</div>
        </div>

        <div class="dp-chk-prog tnum">
          <span>Review checklist: <b>${checkedCount}/${totalChecks}</b> verified</span>
          <span class="dp-chk-bar"><i style="width:${pct}%"></i></span>
          <span>Updated ${esc(String(p.updatedAt || p.createdAt).slice(0, 16).replace('T', ' '))}</span>
        </div>

        ${p.reviewNote ? `<div class="dp-rev-box ${['rejected', 'suspended'].includes(st) ? 'bad' : ''}">
          <b>Admin Reviewer Note:</b> ${esc(p.reviewNote)}
        </div>` : ''}

        ${(p.history && p.history.length) ? `<details style="margin-top:8px;font-size:12.5px;color:var(--muted)">
          <summary style="cursor:pointer;font-weight:600">Approval timeline (${p.history.length} event${p.history.length === 1 ? '' : 's'})</summary>
          <ul style="margin:6px 0 0;padding-left:18px">
            ${p.history.slice(0, 8).map(h => `<li><span class="tnum">${esc(String(h.at).slice(0, 16).replace('T', ' '))}</span> — <b>${esc(h.status)}</b>: ${esc(h.note)}</li>`).join('')}
          </ul>
        </details>` : ''}
      </article>`;
    }).join('')}</div>`;
  }

  function renderSubmitProductFormSection(data) {
    const acct = data.creditAccount || { available: 0, reserved: 0, used: 0 };
    const isUnlimited = isDigitalAdmin(data);
    const checklist = data.checklistItems || [];
    const firstCat = (data.categories && data.categories[0]) ? data.categories[0].name : 'Digital Product';
    return `<div class="dp-workspace-split">
      <div class="dp-surface">
        <div class="dp-surface-head">
          <div>
            <h2>${isUnlimited ? 'Publish New Digital Product (Admin Unlimited)' : 'Submit New Digital Product'}</h2>
            <p>${isUnlimited ? 'Admin publishing goes live immediately with <b>₱0 fee</b> and unlimited posts.' : 'Submitting reserves <b>1 listing credit</b> (₱10). Saving a draft uses 0 credits.'}</p>
          </div>
          <span class="badge ${isUnlimited || acct.available > 0 ? 'approved' : 'pending'} tnum" id="dpFormCreditPill">${isUnlimited ? '∞ Unlimited Credits (₱0)' : `${acct.available} credit${acct.available === 1 ? '' : 's'} available`}</span>
        </div>
        ${(!isUnlimited && acct.available < 1) ? `<div class="vnote pend">You currently have <b>0 available credits</b>. Save your listing as a <b>Draft</b> below or request a credit package (₱50 for 5 credits) in the Listing Credits panel.</div>` : ''}
        <form id="dpAddProdForm">
          <div class="grid2">
            <label class="field"><span>Product Name</span><input name="name" id="dpInName" required maxlength="140" placeholder="e.g. Barangay Business Tracker (Excel)"></label>
            <label class="field"><span>Category</span><select name="categoryId" id="dpInCat" required>
              ${(data.categories || []).map(c => `<option value="${esc(c.id)}">${esc(c.ico)} ${esc(c.name)}</option>`).join('')}
            </select></label>
            <label class="field"><span>Price (₱ — 0 for Free)</span><input name="price" id="dpInPrice" type="number" min="0" value="99" required></label>
            <label class="field"><span>Usage License</span><select name="license" id="dpInLicense">
              <option>Personal Use</option><option>Commercial Use</option><option>Single Seat Business License</option><option>Extended / Team License</option>
            </select></label>
          </div>
          <label class="field"><span>Product Description</span><textarea name="description" required maxlength="3000" placeholder="Explain what buyers get, features, and compatibility…"></textarea></label>
          <label class="field"><span>Product Instructions ${isUnlimited ? '(optional)' : '(post-download guide)'}</span><textarea name="instructions" ${isUnlimited ? '' : 'required'} maxlength="2000" placeholder="Step-by-step instructions on opening/using the file…"></textarea></label>
          <div class="grid2">
            <label class="field"><span>Main Cover / Thumbnail (JPG/PNG/WEBP, max 5MB)</span><input type="file" id="dpProdThumb" accept="image/jpeg,image/png,image/webp" required></label>
            <label class="field"><span>Add Mock-ups &amp; Product Photos (up to 8 photos)</span><input type="file" id="dpProdPreviews" accept="image/jpeg,image/png,image/webp" multiple></label>
          </div>
          <div class="dp-mockup-box" id="dpNewMockupBox" hidden>
            <div style="display:flex;justify-content:space-between;align-items:center;font-size:12.5px">
              <b>Uploaded Mock-ups &amp; Product Photos (<span id="dpNewMockupCnt">0</span>/8)</b>
              <small style="color:var(--muted)">Shown in product gallery</small>
            </div>
            <div class="dp-mockup-grid" id="dpNewMockupGrid"></div>
          </div>
          <label class="field"><span>Downloadable Digital File (PDF, ZIP, XLSX, DOCX, PPTX, PNG, MP3, MP4, EPUB — max 25MB)</span>
            <input type="file" id="dpProdFile" required></label>
          ${isUnlimited ? `<label style="display:flex;align-items:center;gap:8px;margin-bottom:12px;font-size:13.5px"><input type="checkbox" name="featured" id="dpInFeatured" checked> Feature this product in Digital Portal</label>` : ''}
          <div class="modal-actions" style="justify-content:flex-start">
            <button class="btn" type="submit" id="dpBtnSubmitReview" data-submit-mode="submit" ${(isUnlimited || acct.available >= 1) ? '' : 'disabled'}>${isUnlimited ? 'Publish Live Immediately (₱0)' : 'Submit for Admin Review (Reserves 1 Credit)'}</button>
            <button class="btn line" type="submit" data-submit-mode="draft">Save as Draft (0 Credits)</button>
          </div>
        </form>
      </div>

      <div style="display:flex;flex-direction:column;gap:16px">
        <div class="dp-surface">
          <div class="dp-surface-head">
            <div><h2>Live Listing &amp; Credit Impact</h2><p>${isUnlimited ? 'Admin posts bypass review and publish right away.' : 'Preview before submitting to the admin queue.'}</p></div>
          </div>
          <div class="dp-submit-preview">
            <div class="dp-preview-img" id="dpLiveThumbBox">Thumbnail preview appears here</div>
            <b id="dpPrevTitle" style="font-size:15.5px;display:block">Untitled Digital Product</b>
            <small id="dpPrevMeta" style="color:var(--muted)">${esc(firstCat)} · ₱99 · Personal Use</small>
            <ul class="dp-info-list tnum">
              <li><span>Selected file</span><b id="dpPrevFile">No file chosen</b></li>
              <li><span>Credit impact on submit</span><b id="dpPrevCreditImpact">${isUnlimited ? '₱0 fee · Unlimited Admin Publishing' : (acct.available > 0 ? 'Reserves 1 credit (' + acct.available + ' → ' + (acct.available - 1) + ' avail)' : 'Need 1 credit (can save Draft)')}</b></li>
              <li><span>${isUnlimited ? 'Publication timing' : 'If admin rejects'}</span><b>${isUnlimited ? 'Published immediately' : 'Credit released back (+1 avail)'}</b></li>
            </ul>
          </div>
        </div>

        <div class="dp-surface">
          <div class="dp-surface-head">
            <div><h2>Admin Approval Checklist</h2><p>Every submission is verified against these 10 points.</p></div>
          </div>
          <ul class="dp-info-list">
            ${checklist.map((c, idx) => `<li><span>${String(idx + 1).padStart(2, '0')}. ${esc(c.label)}</span><span style="color:#15803d;font-weight:600">Required</span></li>`).join('')}
          </ul>
        </div>
      </div>
    </div>`;
  }

  function renderCreditsManagerSection(data) {
    const acct = data.creditAccount || { available: 0, reserved: 0, used: 0, totalGranted: 0 };
    const isUnlimited = isDigitalAdmin(data);
    const txs = (data.creditTransactions || []).filter(t => sellerLedgerFilter === 'all' || t.type === sellerLedgerFilter);
    const reqs = data.creditRequests || [];
    const pkgs = data.creditPackages || [];
    const activePkg = pkgs.find(p => p.credits === selectedCreditPkg) || pkgs[1] || { credits: 5, price: 50 };

    return `
      <div class="dp-surface" id="dpLiveCreditsArea">
        <div class="dp-surface-head">
          <div>
            <h2>Listing Credit Balance &amp; Lifecycle</h2>
            <p>${isUnlimited ? 'Signed in as administrator — unlimited digital product credits at ₱0 with instant publishing.' : '1 listing credit = ₱10 per digital product submission. No monthly fees, and unused credits never expire.'}</p>
          </div>
          <span class="badge approved tnum">${isUnlimited ? '∞ Unlimited (₱0)' : `${acct.available} available`}</span>
        </div>
        ${renderCreditAllocationBar(acct)}
      </div>

      ${isUnlimited ? `<div class="dp-surface">
        <div class="dp-surface-head">
          <div>
            <h2>Admin Unlimited Publishing</h2>
            <p>Your owner admin account never needs to buy or request listing credits. All digital products you publish go live immediately.</p>
          </div>
          <button type="button" class="btn sm sun" data-jump-dstab="submit">＋ Publish Digital Product Now</button>
        </div>
      </div>` : `<div class="dp-workspace-split">
        <div class="dp-surface">
          <div class="dp-surface-head">
            <div>
              <h2>Official Credit Packages &amp; Request</h2>
              <p>Select a package to send a credit allocation request to the MorionMarket Admin (manual verification, no online checkout).</p>
            </div>
          </div>
          <div class="dp-pkg-grid">
            ${pkgs.map(pkg => `<button type="button" class="dp-pkg-pick ${pkg.credits === activePkg.credits ? 'on' : ''}" data-pick-pkg="${pkg.credits}">
              <b>${peso(pkg.price)}</b>
              <span>${pkg.credits} Credit${pkg.credits === 1 ? '' : 's'}</span>
              <small>₱${Math.round(pkg.price / pkg.credits)} / listing${pkg.credits === 5 ? ' · Starter Pack' : ''}</small>
            </button>`).join('')}
          </div>
          <form id="dpCreditReqForm" style="margin-top:14px">
            <div class="grid2">
              <label class="field"><span>Credits Requested</span>
                <input name="credits" id="dpReqCreditsInput" type="number" min="1" max="100" required value="${activePkg.credits}">
              </label>
              <label class="field"><span>Package Rate (Reference)</span>
                <input id="dpReqRatePreview" value="${peso(activePkg.price)} (${activePkg.credits} listing${activePkg.credits === 1 ? '' : 's'})" disabled>
              </label>
            </div>
            <label class="field"><span>Reference / GCash Transaction Code (optional)</span>
              <input name="refCode" maxlength="100" placeholder="e.g. GCash Ref #1234567 or Manual Request"></label>
            <label class="field"><span>Note to Admin (optional)</span>
              <input name="note" maxlength="250" placeholder="e.g. Requesting 5 listing credits for new templates"></label>
            <button class="btn sun" type="submit">Send Listing Credit Request to Admin</button>
          </form>
        </div>

        <div class="dp-surface">
          <div class="dp-surface-head">
            <div><h2>My Credit Requests</h2><p>Track manual admin allocation status.</p></div>
          </div>
          ${reqs.length ? `<table class="table tnum">
            <thead><tr><th>Package</th><th>Ref</th><th>Status</th><th>Date</th></tr></thead>
            <tbody>${reqs.map(r => `<tr>
              <td><b>${r.credits} credits</b><br><small>${peso(r.amountPhp)}</small></td>
              <td>${esc(r.refCode || '—')}</td>
              <td>${statusBadge(r.status === 'fulfilled' ? 'completed' : r.status === 'declined' ? 'rejected' : 'pending')}<br>${r.adminNote ? `<small>${esc(r.adminNote)}</small>` : ''}</td>
              <td>${esc(String(r.createdAt).slice(0, 10))}</td>
            </tr>`).join('')}</tbody>
          </table>` : '<p style="color:var(--muted);margin:0">No credit package requests sent yet.</p>'}
        </div>
      </div>`}

      <div class="dp-surface">
        <div class="dp-surface-head">
          <div><h2>Listing Credit Ledger</h2><p>Complete audit trail of every credit granted, reserved, consumed, or released.</p></div>
          <div class="dp-filter-seg">
            ${['all', 'grant', 'reserve', 'consume', 'release', 'adjust'].map(t =>
              `<button type="button" class="${sellerLedgerFilter === t ? 'on' : ''}" data-ledger-filt="${t}">${t === 'all' ? 'All' : t[0].toUpperCase() + t.slice(1)}</button>`
            ).join('')}
          </div>
        </div>
        ${txs.length ? `<table class="table tnum">
          <thead><tr><th>Type</th><th>Avail Δ</th><th>Res Δ</th><th>Used Δ</th><th>Balance After</th><th>Reason</th><th>Date</th></tr></thead>
          <tbody>${txs.map(t => `<tr>
            <td><span class="badge ${t.type === 'release' || t.type === 'grant' ? 'approved' : 'pending'}">${esc(t.type)}</span></td>
            <td>${t.deltaAvailable > 0 ? '+' + t.deltaAvailable : t.deltaAvailable}</td>
            <td>${t.deltaReserved > 0 ? '+' + t.deltaReserved : t.deltaReserved}</td>
            <td>${t.deltaUsed > 0 ? '+' + t.deltaUsed : t.deltaUsed}</td>
            <td>${t.balanceAfter ? `${t.balanceAfter.available} avail / ${t.balanceAfter.reserved} res` : '—'}</td>
            <td>${esc(t.reason)}</td>
            <td>${esc(String(t.createdAt).slice(0, 16).replace('T', ' '))}</td>
          </tr>`).join('')}</tbody>
        </table>` : '<p style="color:var(--muted);margin:0">No matching credit transactions yet.</p>'}
      </div>`;
  }

  async function mountSellerDashboard(forcedSubTab, seq) {
    const host = $('#dpPage');
    if (!host) return;
    if (forcedSubTab) sellerTab = normalizeStudioTab(forcedSubTab);
    else sellerTab = normalizeStudioTab(sellerTab);

    await syncSession();
    if (seq != null && (seq !== routeSeq || !$('#dpPage'))) return;
    if (!sessionUser) {
      host.innerHTML = sessionBridgePrompt('Digital Seller Studio', 'Sign in to register as a verified digital creator or manage your digital products and listing credits.');
      attachBridgeHandlers();
      return;
    }
    try {
      const data = await api('/api/digital/seller/dashboard');
      if (seq != null && (seq !== routeSeq || !$('#dpPage'))) return;
      sellerDashCache = data;
      sellerLastSync = data.serverTime || new Date().toISOString();
      const seller = data.seller;
      if (!seller || seller.status !== 'approved') {
        host.innerHTML = renderSellerApplicationView(seller);
        attachSellerApplyForm();
        return;
      }

      const acct = data.creditAccount || { available: 0, reserved: 0, used: 0, totalGranted: 0 };
      const isUnlimited = isDigitalAdmin(data);
      const products = data.products || [];
      const orders = data.orders || [];
      const notifications = data.notifications || [];
      const unread = notifications.filter(n => !n.read).length;
      const pendingApprovals = products.filter(p => ['submitted', 'pending_review', 'revision_required'].includes(p.status)).length;
      const pendingOrders = orders.filter(o => o.status === 'pending_confirmation').length;

      host.innerHTML = `<section class="dp-studio-wrap wrap">
        <div class="dp-studio-header">
          <div class="dp-studio-id">
            <span class="dp-avatar" style="width:54px;height:54px;flex:0 0 54px;font-size:21px">
              ${safeUrl(seller.profileImage) ? `<img src="${esc(safeUrl(seller.profileImage))}" alt="${esc(seller.storeName)}">` : esc((seller.storeName || 'S').slice(0, 1).toUpperCase())}
            </span>
            <div>
              <div class="dp-breadcrumb">
                <a href="#/digital">Digital Products Portal</a>
                <span aria-hidden="true">/</span>
                <span>Seller Studio</span>
                <span aria-hidden="true">/</span>
                <b>${esc(studioNavLabel(sellerTab))}</b>
              </div>
              <h1>${esc(seller.storeName)}</h1>
              <p class="dp-studio-sub">${esc(seller.displayName)} · Verified Digital Seller · ${esc(seller.email)}</p>
            </div>
          </div>

          <div class="dp-studio-actions">
            <div class="dp-live-bar">
              <span class="dp-live-dot ${sellerLiveSync ? 'pulse' : 'paused'}" id="dpLiveDot"></span>
              <span>${sellerLiveSync ? 'Live sync' : 'Sync paused'} · <span class="tnum" id="dpLiveSyncTime">${esc(formatSyncClock(sellerLastSync))}</span></span>
              <button type="button" class="link" id="dpLiveToggle" style="font-size:12px;font-weight:600">${sellerLiveSync ? 'Pause' : 'Resume'}</button>
              <button type="button" class="link" id="dpLiveRefreshNow" style="font-size:12px;font-weight:600">Refresh</button>
            </div>
            <span class="badge approved tnum" id="dpLiveHeaderCredit">${isUnlimited ? '∞ Unlimited (₱0)' : `${acct.available} avail · ${acct.reserved} res`}</span>
            <a class="btn sm line" href="#/digital/seller/${esc(seller.id)}">Public Storefront</a>
          </div>
        </div>

        <div class="dp-studio-shell">
          <aside class="dp-studio-nav" aria-label="Digital Seller Studio navigation">
            <div class="dp-nav-group">Seller Studio</div>
            <button type="button" class="dp-nav-item ${sellerTab === 'studio' ? 'on' : ''}" data-dstab="studio">
              <span>Studio Workspace</span><span class="dp-nav-cnt" id="dpNavCntAvail">${isUnlimited ? '∞' : `${acct.available} cr`}</span>
            </button>
            <button type="button" class="dp-nav-item ${sellerTab === 'credits' ? 'on' : ''}" data-dstab="credits">
              <span>Listing Credits</span><span class="dp-nav-cnt">${isUnlimited ? '∞ Unlimited' : `${acct.available} / ${acct.totalGranted}`}</span>
            </button>
            <button type="button" class="dp-nav-item ${sellerTab === 'submit' ? 'on' : ''}" data-dstab="submit">
              <span>${isUnlimited ? 'Publish Product' : 'Submit Product'}</span><span class="dp-nav-cnt">+ New</span>
            </button>
            <button type="button" class="dp-nav-item ${sellerTab === 'status' ? 'on' : ''}" data-dstab="status">
              <span>Approval Status</span><span class="dp-nav-cnt" id="dpNavCntPend">${pendingApprovals}</span>
            </button>

            <div class="dp-nav-group">Catalog &amp; Sales</div>
            <button type="button" class="dp-nav-item ${sellerTab === 'products' ? 'on' : ''}" data-dstab="products">
              <span>My Products</span><span class="dp-nav-cnt">${products.length}</span>
            </button>
            <button type="button" class="dp-nav-item ${sellerTab === 'orders' ? 'on' : ''}" data-dstab="orders">
              <span>Customer Orders</span><span class="dp-nav-cnt">${pendingOrders || orders.length}</span>
            </button>
            <button type="button" class="dp-nav-item ${sellerTab === 'reviews' ? 'on' : ''}" data-dstab="reviews">
              <span>Ratings &amp; Reviews</span><span class="dp-nav-cnt">${(data.reviews || []).length}</span>
            </button>
            <button type="button" class="dp-nav-item ${sellerTab === 'sales' ? 'on' : ''}" data-dstab="sales">
              <span>Sales &amp; Downloads</span><span class="dp-nav-cnt">${data.analytics?.totalDownloads || 0}</span>
            </button>

            <div class="dp-nav-group">Account</div>
            <button type="button" class="dp-nav-item ${sellerTab === 'profile' ? 'on' : ''}" data-dstab="profile">
              <span>Store Profile</span>
            </button>
            <button type="button" class="dp-nav-item ${sellerTab === 'notifs' ? 'on' : ''}" data-dstab="notifs">
              <span>Notifications</span><span class="dp-nav-cnt" id="dpNavCntNotif">${unread}</span>
            </button>
            <button type="button" class="dp-nav-item ${sellerTab === 'support' ? 'on' : ''}" data-dstab="support">
              <span>Support</span>
            </button>
          </aside>

          <div class="dp-studio-main" id="dpSellerBody">
            ${renderSellerTabBody(data)}
          </div>
        </div>
      </section>`;

      $$('.dp-studio-nav [data-dstab]', host).forEach(b => b.addEventListener('click', () => {
        const next = normalizeStudioTab(b.dataset.dstab);
        sellerTab = next;
        const targetHash = studioHashForTab(next);
        if (location.hash !== targetHash) go(targetHash);
        else mountSellerDashboard(next);
      }));
      $('#dpLiveToggle')?.addEventListener('click', () => {
        sellerLiveSync = !sellerLiveSync;
        mountSellerDashboard(sellerTab);
      });
      $('#dpLiveRefreshNow')?.addEventListener('click', () => pollSellerStatus(true));

      attachSellerTabEvents(data);
      startSellerLiveSync(data);
    } catch (err) {
      if (err.status === 401) {
        host.innerHTML = sessionBridgePrompt('Digital Seller Studio', 'Sign in to register as a verified digital creator or manage your digital products and listing credits.');
        attachBridgeHandlers();
        return;
      }
      host.innerHTML = `<section class="block wrap"><div class="panel"><h2>Could not load Seller Studio</h2><p style="color:var(--muted)">${esc(err.message)}</p></div></section>`;
    }
  }

  function startSellerLiveSync(initialData) {
    if (window.__mmTimer) { clearInterval(window.__mmTimer); window.__mmTimer = null; }
    let lastFingerprint = productStatusFingerprint(initialData);

    async function tick(manual) {
      if (!manual && (!sellerLiveSync || document.visibilityState !== 'visible')) return;
      if (!location.hash.startsWith('#/digital/seller')) {
        if (window.__mmTimer) { clearInterval(window.__mmTimer); window.__mmTimer = null; }
        return;
      }
      try {
        const st = await api('/api/digital/seller/status');
        sellerLastSync = st.serverTime || new Date().toISOString();
        const clockEl = $('#dpLiveSyncTime');
        if (clockEl) clockEl.textContent = formatSyncClock(sellerLastSync);

        if (st.status && st.status !== 'approved') {
          mountSellerDashboard(sellerTab);
          return;
        }

        const merged = {
          ...(sellerDashCache || {}),
          ...st
        };
        const nextFingerprint = productStatusFingerprint(merged);
        if (nextFingerprint !== lastFingerprint) {
          // Detect product status transitions to surface a real-time toast.
          const prevProducts = (sellerDashCache && sellerDashCache.products) || [];
          const nextProducts = st.products || [];
          for (const np of nextProducts) {
            const old = prevProducts.find(op => op.id === np.id);
            if (old && old.status !== np.status) {
              toast(`Live status update: "${np.name}" is now ${np.status.replace(/_/g, ' ')}.`, np.status === 'published' ? 'ok' : 'info');
            }
          }
          const prevAvail = sellerDashCache?.creditAccount?.available ?? 0;
          const nextAvail = st.creditAccount?.available ?? 0;
          if (nextAvail > prevAvail) {
            toast(`Listing credits updated: +${nextAvail - prevAvail} credit(s) now available.`, 'ok');
          }

          sellerDashCache = merged;
          lastFingerprint = nextFingerprint;

          // Surgical DOM updates so open forms never lose user input!
          const acct = st.creditAccount || { available: 0, reserved: 0, used: 0, totalGranted: 0 };
          const isUnl = isDigitalAdmin(merged);
          const hdrCred = $('#dpLiveHeaderCredit');
          if (hdrCred) hdrCred.textContent = isUnl ? '∞ Unlimited (₱0)' : `${acct.available} avail · ${acct.reserved} res`;
          const navAvail = $('#dpNavCntAvail');
          if (navAvail) navAvail.textContent = isUnl ? '∞' : `${acct.available} cr`;
          const navPend = $('#dpNavCntPend');
          if (navPend) navPend.textContent = String((st.products || []).filter(p => ['submitted', 'pending_review', 'revision_required'].includes(p.status)).length);
          const navNotif = $('#dpNavCntNotif');
          if (navNotif) navNotif.textContent = String(st.unreadNotifications || 0);
          const formPill = $('#dpFormCreditPill');
          if (formPill) formPill.textContent = isUnl ? '∞ Unlimited Credits (₱0)' : `${acct.available} credit${acct.available === 1 ? '' : 's'} available`;

          const kpiBox = $('#dpLiveKpis');
          if (kpiBox) kpiBox.innerHTML = renderStudioKpiStrip(merged);

          const pipeBox = $('#dpLivePipelineArea');
          if (pipeBox && !pipeBox.contains(document.activeElement)) {
            pipeBox.innerHTML = renderApprovalPipelineList(st.products || [], st.checklistItems || [], sellerStatusFilter);
            attachPipelineRowButtons(merged);
          }

          const credBox = $('#dpLiveCreditsArea');
          if (credBox) {
            const meter = credBox.querySelector('.dp-credit-meter')?.parentElement;
            if (sellerTab === 'credits') {
              // Refresh credits view only if user isn't actively typing in request form
              const reqForm = $('#dpCreditReqForm');
              if (!reqForm || !reqForm.contains(document.activeElement)) {
                mountSellerDashboard('credits');
              }
            } else if (meter) {
              const barHost = $('#dpStudioCreditBarHost');
              if (barHost) barHost.innerHTML = renderCreditAllocationBar(acct);
            }
          }
          refreshNotificationCount();
        } else if (manual) {
          toast('Status synced — everything is up to date.', 'ok');
        }
      } catch (e) {
        if (manual) toast(e.message, 'bad');
      }
    }

    window.__mmTimer = setInterval(() => tick(false), 5000);
    window.__dpManualPoll = () => tick(true);
  }

  async function pollSellerStatus(manual) {
    if (typeof window.__dpManualPoll === 'function') await window.__dpManualPoll(manual);
  }

  function renderSellerApplicationView(seller) {
    const st = seller ? seller.status : 'not_applied';
    const banner = st === 'pending'
      ? `<div class="vnote pend">⏳ <b>Application Pending:</b> Your seller registration is queued for admin verification.</div>`
      : st === 'under_review'
        ? `<div class="vnote pend">🔎 <b>Additional Information Requested:</b> ${esc(seller.adminNote || 'Please update your verification details below and resubmit.')}</div>`
        : st === 'rejected'
          ? `<div class="vnote bad">✖ <b>Application Rejected:</b> ${esc(seller.rejectionReason || 'Please correct your details and re-apply.')}</div>`
          : st === 'suspended'
            ? `<div class="vnote bad">⛔ <b>Seller Account Suspended:</b> ${esc(seller.adminNote || 'Contact admin support for assistance.')}</div>`
            : `<div class="vnote">Seller registration is <b>free</b>. After admin approval, you can submit digital products using listing credits (<b>₱50 for 5 listings</b>, <b>₱10 per listing</b>).</div>`;

    return `<section class="block wrap">
      <div class="panel" style="max-width:760px;margin:0 auto">
        <div class="block-head row" style="margin-bottom:8px">
          <div>
            <span class="kicker">Digital Creator Onboarding</span>
            <h2 style="margin:0">Digital Seller Registration &amp; Verification</h2>
          </div>
          ${statusBadge(st)}
        </div>
        ${banner}
        ${seller && seller.history && seller.history.length ? `<div style="margin-bottom:14px">
          <b style="font-size:13px">Application History</b>
          <ul style="margin:6px 0;padding-left:18px;font-size:12.5px;color:var(--muted)">
            ${seller.history.slice(0, 6).map(h => `<li>${esc(String(h.at).slice(0, 10))} — <b>${esc(h.status)}</b>: ${esc(h.note)}</li>`).join('')}
          </ul>
        </div>` : ''}
        ${st !== 'suspended' ? `<form id="dpSellerApplyForm">
          <div class="grid2">
            <label class="field"><span>Full Name</span><input name="fullName" required value="${esc(seller ? seller.fullName : sessionUser.name)}"></label>
            <label class="field"><span>Email Address</span><input value="${esc(sessionUser.email)}" disabled></label>
            <label class="field"><span>Contact Number</span><input name="contactNumber" required value="${esc(seller ? seller.contactNumber : '')}" placeholder="0917 000 0000"></label>
            <label class="field"><span>Seller Display Name</span><input name="displayName" required value="${esc(seller ? seller.displayName : sessionUser.name)}" placeholder="e.g. Ate Ana Digital"></label>
            <label class="field"><span>Store Name</span><input name="storeName" required value="${esc(seller ? seller.storeName : '')}" placeholder="e.g. Marinduque Templates Studio"></label>
            <label class="field"><span>Profile Avatar (JPG/PNG/WEBP)</span><input type="file" id="dpSellerAvatar" accept="image/jpeg,image/png,image/webp"></label>
          </div>
          <label class="field"><span>Storefront Cover Banner (optional, JPG/PNG/WEBP)</span><input type="file" id="dpSellerBanner" accept="image/jpeg,image/png,image/webp"></label>
          <label class="field"><span>Store Description</span><textarea name="storeDescription" required maxlength="800" placeholder="Describe the digital products you create…">${esc(seller ? seller.storeDescription : '')}</textarea></label>
          <label class="field"><span>Verification Information (ID number / Portfolio link / Creator background)</span><textarea name="verificationInfo" required maxlength="800" placeholder="Provide valid ID type/last 4 digits, portfolio URL, or sample work details…">${esc(seller ? seller.verificationInfo : '')}</textarea></label>
          <label class="field"><span>Verification ID / Supporting Photo (optional)</span><input type="file" id="dpSellerVerDoc" accept="image/jpeg,image/png,image/webp"></label>
          <button class="btn sun" type="submit">${seller ? 'Update &amp; Resubmit Application' : 'Submit Seller Application (Free)'}</button>
        </form>` : ''}
      </div>
    </section>`;
  }

  function attachSellerApplyForm() {
    $('#dpSellerApplyForm')?.addEventListener('submit', async e => {
      e.preventDefault();
      const form = e.target;
      const btn = form.querySelector('button[type="submit"]');
      if (btn && btn.disabled) return;
      const prevTxt = btn ? btn.textContent : '';
      if (btn) { btn.disabled = true; btn.textContent = 'Submitting…'; }
      const fd = new FormData(form);
      try {
        const body = {
          fullName: String(fd.get('fullName')),
          contactNumber: String(fd.get('contactNumber')),
          displayName: String(fd.get('displayName')),
          storeName: String(fd.get('storeName')),
          storeDescription: String(fd.get('storeDescription')),
          verificationInfo: String(fd.get('verificationInfo'))
        };
        const av = $('#dpSellerAvatar')?.files?.[0];
        if (av) { body.profileImageName = av.name; body.profileImageUploadKey = await window.MMUpload.upload(av, 'media-image'); }
        const bn = $('#dpSellerBanner')?.files?.[0];
        if (bn) { body.bannerImageName = bn.name; body.bannerImageUploadKey = await window.MMUpload.upload(bn, 'media-image'); }
        const vd = $('#dpSellerVerDoc')?.files?.[0];
        if (vd) { body.verificationDocName = vd.name; body.verificationDocUploadKey = await window.MMUpload.upload(vd, 'media-image'); }
        await api('/api/digital/seller/apply', { method: 'POST', body });
        toast('Seller application submitted! Admin will review it shortly.', 'ok');
        mountSellerDashboard();
      } catch (err) {
        if (btn && btn.isConnected) { btn.disabled = false; btn.textContent = prevTxt; }
        toast(err.message, 'bad');
      }
    });
  }

  function renderSellerTabBody(data) {
    const acct = data.creditAccount || { available: 0, reserved: 0, used: 0, totalGranted: 0 };
    const products = data.products || [];
    const orders = data.orders || [];
    const reviews = data.reviews || [];
    const notifs = data.notifications || [];
    const analytics = data.analytics || {};
    const checklist = data.checklistItems || [];

    if (sellerTab === 'studio') {
      return `
        <div id="dpLiveKpis">${renderStudioKpiStrip(data)}</div>

        <div class="dp-workspace-split">
          <div class="dp-surface" id="dpLiveCreditsArea">
            <div class="dp-surface-head">
              <div>
                <h2>Listing Credits Overview</h2>
                <p>₱10 per listing credit or ₱50 for 5 credits. Submit reserves 1 credit; publish consumes it; reject releases it.</p>
              </div>
              <button type="button" class="btn sm sun" data-jump-dstab="credits">Manage &amp; Request Credits</button>
            </div>
            <div id="dpStudioCreditBarHost">${renderCreditAllocationBar(acct)}</div>
            <div class="split-actions" style="margin-top:14px">
              <button type="button" class="btn sm" data-jump-dstab="submit">＋ Submit New Digital Product</button>
              <button type="button" class="btn sm line" data-jump-dstab="status">Full Approval Tracker</button>
              <button type="button" class="btn sm line" data-jump-dstab="orders">Pending Orders (${orders.filter(o => o.status === 'pending_confirmation').length})</button>
            </div>
          </div>

          <div class="dp-surface">
            <div class="dp-surface-head">
              <div><h2>Recent Studio Alerts</h2><p>Credit allocations, reviews &amp; admin decisions.</p></div>
              <button type="button" class="btn sm line" data-jump-dstab="notifs">All Alerts</button>
            </div>
            <div class="admin-list">
              ${notifs.slice(0, 3).map(n => `<div class="admin-item">
                <div class="info"><b>${esc(n.title)}</b> ${n.read ? '' : '<span class="badge pending">new</span>'}
                  <p>${esc(n.message)}</p></div>
              </div>`).join('') || '<p style="color:var(--muted);margin:0">No notifications yet.</p>'}
            </div>
          </div>
        </div>

        <div class="dp-surface">
          <div class="dp-surface-head">
            <div>
              <h2>Real-Time Product Approval Status</h2>
              <p>Updates automatically every 5 seconds while you work in the Seller Studio.</p>
            </div>
            <div class="dp-filter-seg">
              ${[
                ['all', 'All (' + products.length + ')'],
                ['review', 'In Review'],
                ['revision', 'Revision Needed'],
                ['published', 'Published'],
                ['other', 'Draft / Other']
              ].map(([k, lbl]) => `<button type="button" class="${sellerStatusFilter === k ? 'on' : ''}" data-pipe-filt="${k}">${esc(lbl)}</button>`).join('')}
            </div>
          </div>
          <div id="dpLivePipelineArea">${renderApprovalPipelineList(products, checklist, sellerStatusFilter)}</div>
        </div>`;
    }

    if (sellerTab === 'submit') {
      return renderSubmitProductFormSection(data);
    }

    if (sellerTab === 'status') {
      return `
        <div id="dpLiveKpis">${renderStudioKpiStrip(data)}</div>
        <div class="dp-surface">
          <div class="dp-surface-head">
            <div>
              <h2>Real-Time Approval Status &amp; Review Pipeline</h2>
              <p>Track submission stage, checklist completion, reviewer notes, and full status timeline.</p>
            </div>
            <div class="dp-filter-seg">
              ${[
                ['all', 'All (' + products.length + ')'],
                ['review', 'In Review'],
                ['revision', 'Revision Needed'],
                ['published', 'Published'],
                ['other', 'Draft / Other']
              ].map(([k, lbl]) => `<button type="button" class="${sellerStatusFilter === k ? 'on' : ''}" data-pipe-filt="${k}">${esc(lbl)}</button>`).join('')}
            </div>
          </div>
          <div id="dpLivePipelineArea">${renderApprovalPipelineList(products, checklist, sellerStatusFilter)}</div>
        </div>`;
    }

    if (sellerTab === 'credits') {
      return renderCreditsManagerSection(data);
    }

    if (sellerTab === 'products') {
      const isUnlimited = isDigitalAdmin(data);
      return `<div class="dp-surface">
        <div class="dp-surface-head">
          <div><h2>My Digital Products</h2><p>Edit existing listings anytime without spending additional credits.</p></div>
          <button type="button" class="btn sm" data-jump-dstab="submit">＋ Add New Product</button>
        </div>
        <div class="admin-list">
          ${products.length ? products.map(p => {
            const thumbCss = safeCssUrl(p.thumbnail);
            return `<div class="admin-item">
            <span class="thumb" ${thumbCss ? `style="background-image:url('${esc(thumbCss)}')"` : ''}>${thumbCss ? '' : esc(p.categoryIco || '📦')}</span>
            <div class="info">
              <b>${esc(p.name)}</b> ${statusBadge(p.status)}
              <span class="badge dp-status-draft">credit: ${esc(p.creditState)}</span>
              <p class="tnum">${esc(p.categoryName)} · ${p.price === 0 ? 'Free' : peso(p.price)} · ${esc(p.fileFormat)} (${esc(p.fileSizeLabel)}) · ${p.downloads || 0} downloads</p>
              ${p.reviewNote ? `<p style="color:#9a3412"><b>Admin note:</b> ${esc(p.reviewNote)}</p>` : ''}
            </div>
            <div class="acts">
              ${p.status !== 'suspended' ? `<button type="button" class="btn sm line" data-ds-edit="${esc(p.id)}">Edit</button>` : ''}
              ${['draft', 'revision_required', 'rejected'].includes(p.status) ? `<button type="button" class="btn sm ok" data-ds-submit="${esc(p.id)}">${isUnlimited ? 'Publish Live (₱0)' : (p.status === 'revision_required' ? 'Resubmit Revision' : 'Submit for Review (1 Credit)')}</button>` : ''}
              ${p.status === 'published' ? `<a class="btn sm line" href="#/digital/product/${esc(p.id)}">View Live</a>` : ''}
              ${p.status !== 'published' && p.status !== 'archived' && p.status !== 'suspended' ? `<a class="btn sm line" href="#/digital/product/${esc(p.id)}">Preview</a>` : ''}
              ${p.status !== 'archived' && p.status !== 'suspended' ? `<button type="button" class="btn sm bad" data-ds-archive="${esc(p.id)}">Archive</button>` : ''}
            </div>
          </div>`;
          }).join('') : '<p style="color:var(--muted)">No digital products yet. Click Add New Product to create your first listing.</p>'}
        </div>
      </div>`;
    }

    if (sellerTab === 'orders') {
      return `<div class="dp-surface">
        <div class="dp-surface-head">
          <div><h2>Customer Orders</h2><p>Confirm pending paid orders once payment is settled with the buyer to unlock their secure download.</p></div>
        </div>
        ${orders.length ? `<table class="table tnum">
          <thead><tr><th>Product</th><th>Buyer</th><th>Amount</th><th>Note</th><th>Status</th><th>Action</th></tr></thead>
          <tbody>${orders.map(o => `<tr>
            <td>${esc(o.productName)}</td>
            <td>${esc(o.buyerName)}<br><small>${esc(o.buyerEmail)}</small></td>
            <td>${o.amount === 0 ? 'Free' : peso(o.amount)}</td>
            <td>${esc(o.note || '—')}</td>
            <td>${statusBadge(o.status)}</td>
            <td>${o.status === 'pending_confirmation' ? `<button type="button" class="btn sm ok" data-ds-confirm-order="${esc(o.id)}">Confirm &amp; Unlock</button>` : 'Unlocked'}</td>
          </tr>`).join('')}</tbody>
        </table>` : '<p style="color:var(--muted)">No digital product orders yet.</p>'}
      </div>`;
    }

    if (sellerTab === 'reviews') {
      return `<div class="dp-surface">
        <div class="dp-surface-head"><div><h2>Legit Buyer Reviews (${reviews.length})</h2><p>Star ratings and verified-buyer feedback across your digital products.</p></div></div>
        ${renderRatingBreakdownHtml(data.ratingBreakdown, reviews.length)}
        <div class="admin-list">
          ${reviews.length ? reviews.map(r => renderReviewCard(r, true)).join('') : '<p style="color:var(--muted)">No product reviews yet.</p>'}
        </div>
      </div>`;
    }

    if (sellerTab === 'sales') {
      return `<div class="dp-surface">
        <div class="dp-surface-head"><div><h2>Sales &amp; Download Overview</h2><p>Track order volume, downloads, views, and ratings.</p></div></div>
        <div class="stats tnum">
          ${statBox('total sales', peso(analytics.totalRevenue || 0))}
          ${statBox('completed orders', analytics.completedOrders || 0)}
          ${statBox('total downloads', analytics.totalDownloads || 0)}
        </div>
        ${products.length ? `<table class="table tnum">
          <thead><tr><th>Product</th><th>Price</th><th>Sales</th><th>Downloads</th><th>Views</th><th>Rating</th></tr></thead>
          <tbody>${products.map(p => `<tr>
            <td>${esc(p.name)}</td>
            <td>${p.price === 0 ? 'Free' : peso(p.price)}</td>
            <td>${p.salesCount || 0}</td>
            <td>${p.downloads || 0}</td>
            <td>${p.views || 0}</td>
            <td>${p.rating ? p.rating.toFixed(1) + '★' : '—'}</td>
          </tr>`).join('')}</tbody>
        </table>` : '<p style="color:var(--muted)">No products yet.</p>'}
      </div>`;
    }

    if (sellerTab === 'profile') {
      const s = data.seller;
      const curBanner = safeUrl(s.bannerImage);
      return `<div class="dp-surface">
        <div class="dp-surface-head"><div><h2>Store Profile Settings</h2><p>Public avatar, cover banner, and creator details shown on your storefront.</p></div></div>
        <form id="dpSellerProfileForm">
          <div class="grid2">
            <label class="field"><span>Store Name</span><input name="storeName" required value="${esc(s.storeName)}"></label>
            <label class="field"><span>Display Name</span><input name="displayName" required value="${esc(s.displayName)}"></label>
            <label class="field"><span>Contact Number</span><input name="contactNumber" required value="${esc(s.contactNumber)}"></label>
            <label class="field"><span>Update Profile Avatar</span><input type="file" id="dpProfileImg" accept="image/jpeg,image/png,image/webp"></label>
          </div>
          <label class="field"><span>Storefront Cover Banner Photo (optional)</span><input type="file" id="dpProfileBanner" accept="image/jpeg,image/png,image/webp"></label>
          ${curBanner ? `<div style="margin-bottom:12px"><small style="color:var(--muted);display:block;margin-bottom:4px">Current Cover Banner:</small><img src="${esc(curBanner)}" alt="Current banner" style="width:100%;max-height:130px;object-fit:cover;border-radius:10px;border:1px solid var(--line)"></div>` : ''}
          <label class="field"><span>Store Description</span><textarea name="storeDescription" required maxlength="800">${esc(s.storeDescription)}</textarea></label>
          <button class="btn" type="submit">Save Store Profile</button>
        </form>
      </div>`;
    }

    if (sellerTab === 'notifs') {
      return `<div class="dp-surface">
        <div class="dp-surface-head">
          <div><h2>Seller Notifications</h2><p>Real-time alerts from admin reviews, orders, and credits.</p></div>
          ${notifs.some(n => !n.read) ? `<button type="button" class="btn sm line" id="dpSellerReadAll">Mark all read</button>` : ''}
        </div>
        <div class="admin-list">
          ${notifs.length ? notifs.map(n => `<div class="admin-item">
            <div class="info"><b>${esc(n.title)}</b> ${n.read ? '' : '<span class="badge pending">unread</span>'}
              <p>${esc(n.message)}</p><small style="color:var(--muted)">${esc(String(n.createdAt).slice(0, 16).replace('T', ' '))}</small></div>
          </div>`).join('') : '<p style="color:var(--muted)">No notifications yet.</p>'}
        </div>
      </div>`;
    }

    return `<div class="dp-surface">
      <div class="dp-surface-head"><div><h2>Seller Support &amp; Credit Guidelines</h2><p>Contact the MorionMarket Admin team for listing credits or review inquiries.</p></div></div>
      <form id="dpSellerSupportForm">
        <label class="field"><span>Subject</span><input name="subject" required maxlength="120" placeholder="e.g. Requesting 5 listing credits / Review inquiry"></label>
        <label class="field"><span>Message</span><textarea name="message" required maxlength="600" placeholder="Include details or GCash reference if applicable…"></textarea></label>
        <button class="btn" type="submit">Send Support Message</button>
      </form>
    </div>`;
  }

  function attachPipelineRowButtons(data) {
    const scope = $('#dpSellerBody');
    if (!scope) return;
    $$('[data-jump-dstab]', scope).forEach(b => b.addEventListener('click', () => {
      const next = normalizeStudioTab(b.dataset.jumpDstab);
      sellerTab = next;
      const targetHash = studioHashForTab(next);
      if (location.hash !== targetHash) go(targetHash);
      else mountSellerDashboard(next);
    }));
    $$('[data-ds-edit]', scope).forEach(b => b.addEventListener('click', () => {
      const prod = (data.products || []).find(x => x.id === b.dataset.dsEdit);
      if (prod) openSellerEditProductModal(prod, data.categories || []);
    }));
    $$('[data-ds-submit]', scope).forEach(b => b.addEventListener('click', async () => {
      try {
        const res = await api('/api/digital/seller/products/' + encodeURIComponent(b.dataset.dsSubmit), { method: 'PATCH', body: { action: 'submit' } });
        toast(res.product && res.product.status === 'published' ? 'Product published live immediately!' : 'Product submitted for admin review.', 'ok');
        mountSellerDashboard(sellerTab);
      } catch (err) { toast(err.message, 'bad'); }
    }));
    $$('[data-ds-archive]', scope).forEach(b => b.addEventListener('click', async () => {
      const ok = await mmConfirmDialog('Archive digital product?', 'Archive this listing? If a listing credit is currently reserved, it will be released back to your balance.', 'Archive Listing');
      if (!ok) return;
      try {
        await api('/api/digital/seller/products/' + encodeURIComponent(b.dataset.dsArchive), { method: 'PATCH', body: { action: 'archive' } });
        toast('Product archived.');
        mountSellerDashboard(sellerTab);
      } catch (err) { toast(err.message, 'bad'); }
    }));
  }

  function attachSellerTabEvents(data) {
    const body = $('#dpSellerBody');
    if (!body) return;
    attachPipelineRowButtons(data);

    $$('[data-pipe-filt]', body).forEach(b => b.addEventListener('click', () => {
      sellerStatusFilter = b.dataset.pipeFilt;
      mountSellerDashboard(sellerTab);
    }));
    $$('[data-ledger-filt]', body).forEach(b => b.addEventListener('click', () => {
      sellerLedgerFilter = b.dataset.ledgerFilt;
      mountSellerDashboard('credits');
    }));

    $$('[data-pick-pkg]', body).forEach(b => b.addEventListener('click', () => {
      const credits = Number(b.dataset.pickPkg) || 5;
      selectedCreditPkg = credits;
      const pkg = (data.creditPackages || []).find(p => p.credits === credits) || { credits, price: credits * 10 };
      const inp = $('#dpReqCreditsInput');
      const rate = $('#dpReqRatePreview');
      if (inp) inp.value = String(credits);
      if (rate) rate.value = `${peso(pkg.price)} (${credits} listing${credits === 1 ? '' : 's'})`;
      $$('[data-pick-pkg]', body).forEach(x => x.classList.toggle('on', Number(x.dataset.pickPkg) === credits));
    }));

    $('#dpReqCreditsInput')?.addEventListener('input', e => {
      const c = Math.max(1, Math.min(100, Math.round(Number(e.target.value) || 1)));
      const pkg = (data.creditPackages || []).find(p => p.credits === c);
      const rate = $('#dpReqRatePreview');
      if (rate) rate.value = `${peso(pkg ? pkg.price : c * 10)} (${c} listing${c === 1 ? '' : 's'})`;
    });

    $('#dpCreditReqForm')?.addEventListener('submit', async e => {
      e.preventDefault();
      const fd = new FormData(e.target);
      try {
        await api('/api/digital/seller/credit-request', {
          method: 'POST',
          body: {
            credits: Number(fd.get('credits')) || 5,
            refCode: String(fd.get('refCode') || ''),
            note: String(fd.get('note') || '')
          }
        });
        toast('Listing credit request sent to admin.', 'ok');
        mountSellerDashboard('credits');
      } catch (err) { toast(err.message, 'bad'); }
    });

    const setupMockupUploader = (inputEl, boxEl, gridEl, cntEl, initialUrls) => {
      const items = (initialUrls || []).map(safeUrl).filter(Boolean).map((url, i) => ({
        url,
        existingUrl: url,
        name: 'mockup_' + (i + 1)
      }));

      const paint = () => {
        if (cntEl) cntEl.textContent = String(items.length);
        if (boxEl) boxEl.hidden = items.length === 0;
        if (!gridEl) return;
        gridEl.innerHTML = items.map((it, idx) => `<div class="dp-mockup-item">
          <img src="${esc(it.url)}" alt="${esc(it.name)}">
          <span class="dp-mockup-idx">#${idx + 1}</span>
          <button type="button" class="dp-mockup-rm" data-rm-mock="${idx}" aria-label="Remove mockup ${idx + 1}">×</button>
        </div>`).join('');
        $$('[data-rm-mock]', gridEl).forEach(btn => btn.addEventListener('click', () => {
          const i = Number(btn.dataset.rmMock);
          const removed = items.splice(i, 1)[0];
          if (removed && removed.isBlob) URL.revokeObjectURL(removed.url);
          paint();
        }));
      };

      inputEl?.addEventListener('change', e => {
        const files = [...(e.target.files || [])];
        for (const f of files) {
          if (items.length >= 8) { toast('Maximum of 8 mockups/photos reached.', 'info'); break; }
          items.push({ file: f, url: URL.createObjectURL(f), name: f.name, isBlob: true });
        }
        e.target.value = '';
        paint();
      });

      paint();
      return async () => {
        const out = [];
        for (const it of items.slice(0, 8)) {
          if (it.existingUrl) out.push(it.existingUrl);
          else if (it.file) out.push({ name: it.file.name, uploadKey: await window.MMUpload.upload(it.file, 'media-image') });
        }
        return out;
      };
    };

    const addForm = $('#dpAddProdForm');
    if (addForm) {
      let submitMode = 'submit';
      const getMockupPayload = setupMockupUploader(
        $('#dpProdPreviews'),
        $('#dpNewMockupBox'),
        $('#dpNewMockupGrid'),
        $('#dpNewMockupCnt'),
        []
      );
      const syncPreview = () => {
        const titleEl = $('#dpPrevTitle');
        const metaEl = $('#dpPrevMeta');
        const name = ($('#dpInName')?.value || '').trim() || 'Untitled Digital Product';
        const price = Number($('#dpInPrice')?.value || 0);
        const catSel = $('#dpInCat');
        const catText = catSel ? catSel.options[catSel.selectedIndex]?.textContent || '' : '';
        const lic = $('#dpInLicense')?.value || 'Personal Use';
        if (titleEl) titleEl.textContent = name;
        if (metaEl) metaEl.textContent = `${catText} · ${price === 0 ? 'Free' : peso(price)} · ${lic}`;
      };
      $('#dpInName')?.addEventListener('input', syncPreview);
      $('#dpInPrice')?.addEventListener('input', syncPreview);
      $('#dpInCat')?.addEventListener('change', syncPreview);
      $('#dpInLicense')?.addEventListener('change', syncPreview);

      $('#dpProdThumb')?.addEventListener('change', e => {
        const f = e.target.files?.[0];
        const box = $('#dpLiveThumbBox');
        if (!box) return;
        if (box.dataset.blobUrl) {
          URL.revokeObjectURL(box.dataset.blobUrl);
          delete box.dataset.blobUrl;
        }
        if (!f) { box.textContent = 'Thumbnail preview appears here'; return; }
        const url = URL.createObjectURL(f);
        box.dataset.blobUrl = url;
        box.innerHTML = `<img src="${url}" alt="Selected thumbnail">`;
      });
      $('#dpProdFile')?.addEventListener('change', e => {
        const f = e.target.files?.[0];
        const el = $('#dpPrevFile');
        if (!el) return;
        el.textContent = f ? `${f.name} (${formatBytesClient(f.size)})` : 'No file chosen';
      });

      let addBusy = false;
      $$('[data-submit-mode]', addForm).forEach(btn => btn.addEventListener('click', () => { if (!addBusy) submitMode = btn.dataset.submitMode; }));
      addForm.addEventListener('submit', async e => {
        e.preventDefault();
        if (addBusy) return;
        const fd = new FormData(addForm);
        const thumbFile = $('#dpProdThumb')?.files?.[0];
        const mainFile = $('#dpProdFile')?.files?.[0];
        if (!thumbFile || !mainFile) { toast('Thumbnail and downloadable file are required.', 'bad'); return; }
        addBusy = true;
        const modeBtns = $$('[data-submit-mode]', addForm);
        const savedLabels = modeBtns.map(b => b.textContent);
        modeBtns.forEach(b => { b.disabled = true; });
        const activeBtn = modeBtns.find(b => b.dataset.submitMode === submitMode);
        if (activeBtn) activeBtn.textContent = submitMode === 'submit' ? 'Publishing…' : 'Saving…';
        try {
          const previewImages = await getMockupPayload();
          const res = await api('/api/digital/seller/products', {
            method: 'POST',
            body: {
              name: String(fd.get('name')),
              categoryId: String(fd.get('categoryId')),
              price: Number(fd.get('price')) || 0,
              license: String(fd.get('license')),
              description: String(fd.get('description')),
              instructions: String(fd.get('instructions') || ''),
              featured: !!fd.get('featured'),
              thumbnailName: thumbFile.name,
              thumbnailUploadKey: await window.MMUpload.upload(thumbFile, 'media-image'),
              previewImages,
              fileName: mainFile.name,
              fileUploadKey: await window.MMUpload.upload(mainFile, 'digital-product-file'),
              submitForReview: submitMode === 'submit'
            }
          });
          if (submitMode === 'submit') {
            toast(res.product && res.product.status === 'published'
              ? 'Digital product published live immediately!'
              : 'Submitted for admin review! 1 credit reserved.', 'ok');
          } else {
            toast('Saved as draft.', 'ok');
          }
          sellerTab = 'status';
          go('#/digital/seller/status');
        } catch (err) {
          toast(err.message, 'bad');
        } finally {
          addBusy = false;
          modeBtns.forEach((b, i) => {
            if (b.isConnected) { b.disabled = false; b.textContent = savedLabels[i]; }
          });
        }
      });
    }

    $$('[data-ds-confirm-order]', body).forEach(b => b.addEventListener('click', async () => {
      try {
        await api('/api/digital/seller/orders/confirm', { method: 'POST', body: { orderId: b.dataset.dsConfirmOrder } });
        toast('Order confirmed and digital download unlocked!', 'ok');
        mountSellerDashboard(sellerTab);
      } catch (err) { toast(err.message, 'bad'); }
    }));
    $('#dpSellerProfileForm')?.addEventListener('submit', async e => {
      e.preventDefault();
      const form = e.target;
      const btn = form.querySelector('button[type="submit"]');
      if (btn && btn.disabled) return;
      const prevTxt = btn ? btn.textContent : '';
      if (btn) { btn.disabled = true; btn.textContent = 'Saving…'; }
      const fd = new FormData(form);
      try {
        const payload = {
          storeName: String(fd.get('storeName')),
          displayName: String(fd.get('displayName')),
          contactNumber: String(fd.get('contactNumber')),
          storeDescription: String(fd.get('storeDescription'))
        };
        const img = $('#dpProfileImg')?.files?.[0];
        if (img) { payload.profileImageName = img.name; payload.profileImageUploadKey = await window.MMUpload.upload(img, 'media-image'); }
        const bnr = $('#dpProfileBanner')?.files?.[0];
        if (bnr) { payload.bannerImageName = bnr.name; payload.bannerImageUploadKey = await window.MMUpload.upload(bnr, 'media-image'); }
        await api('/api/digital/seller/profile', { method: 'PATCH', body: payload });
        toast('Store profile updated.', 'ok');
        mountSellerDashboard('profile');
      } catch (err) {
        if (btn && btn.isConnected) { btn.disabled = false; btn.textContent = prevTxt; }
        toast(err.message, 'bad');
      }
    });
    $('#dpSellerReadAll')?.addEventListener('click', async () => {
      await api('/api/digital/notifications/read', { method: 'POST', body: {} });
      mountSellerDashboard('notifs');
      refreshNotificationCount();
    });
    $('#dpSellerSupportForm')?.addEventListener('submit', async e => {
      e.preventDefault();
      const fd = new FormData(e.target);
      try {
        await api('/api/digital/seller/support', {
          method: 'POST',
          body: { subject: String(fd.get('subject')), message: String(fd.get('message')) }
        });
        toast('Support inquiry sent to the admin.', 'ok');
        e.target.reset();
      } catch (err) { toast(err.message, 'bad'); }
    });
  }

  function openSellerEditProductModal(p, categories) {
    openModal(`<div class="modal-body">
      <h3>Edit: ${esc(p.name)}</h3>
      <p class="sub">Editing an existing listing does not consume another credit.</p>
      <form id="dpEditProdForm">
        <div class="grid2">
          <label class="field"><span>Product Name</span><input name="name" required value="${esc(p.name)}"></label>
          <label class="field"><span>Category</span><select name="categoryId">
            ${categories.map(c => `<option value="${esc(c.id)}" ${c.id === p.categoryId ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}
          </select></label>
          <label class="field"><span>Price (₱)</span><input name="price" type="number" min="0" value="${esc(p.price)}"></label>
          <label class="field"><span>Usage License</span><input name="license" value="${esc(p.license)}"></label>
        </div>
        <label class="field"><span>Description</span><textarea name="description" required>${esc(p.description)}</textarea></label>
        <label class="field"><span>Instructions${isDigitalAdmin(sellerDashCache) ? ' (optional)' : ''}</span><textarea name="instructions" ${isDigitalAdmin(sellerDashCache) ? '' : 'required'}>${esc(p.instructions)}</textarea></label>
        <div class="grid2">
          <label class="field"><span>Replace Cover Thumbnail (optional)</span><input type="file" id="dpEditThumb" accept="image/jpeg,image/png,image/webp"></label>
          <label class="field"><span>Replace Digital File (optional)</span><input type="file" id="dpEditFile"></label>
        </div>
        <label class="field"><span>Add Mock-ups &amp; Product Photos (up to 8 total)</span><input type="file" id="dpEditPreviews" accept="image/jpeg,image/png,image/webp" multiple></label>
        <div class="dp-mockup-box" id="dpEditMockupBox" hidden>
          <div style="display:flex;justify-content:space-between;align-items:center;font-size:12.5px">
            <b>Mock-ups &amp; Product Photos (<span id="dpEditMockupCnt">0</span>/8)</b>
            <small style="color:var(--muted)">Click × to remove any photo</small>
          </div>
          <div class="dp-mockup-grid" id="dpEditMockupGrid"></div>
        </div>
        <div class="modal-actions">
          <button class="btn line" type="button" id="dpEditCancel">Cancel</button>
          <button class="btn" type="submit">Save Changes</button>
        </div>
      </form>
    </div>`, true);

    const editItems = (p.previewImages || []).map(safeUrl).filter(Boolean).map((url, i) => ({
      url,
      existingUrl: url,
      name: 'mockup_' + (i + 1)
    }));
    const paintEditMocks = () => {
      const box = $('#dpEditMockupBox');
      const grid = $('#dpEditMockupGrid');
      const cnt = $('#dpEditMockupCnt');
      if (cnt) cnt.textContent = String(editItems.length);
      if (box) box.hidden = editItems.length === 0;
      if (!grid) return;
      grid.innerHTML = editItems.map((it, idx) => `<div class="dp-mockup-item">
        <img src="${esc(it.url)}" alt="${esc(it.name)}">
        <span class="dp-mockup-idx">#${idx + 1}</span>
        <button type="button" class="dp-mockup-rm" data-erm-mock="${idx}" aria-label="Remove photo ${idx + 1}">×</button>
      </div>`).join('');
      $$('[data-erm-mock]', grid).forEach(b => b.addEventListener('click', () => {
        const rem = editItems.splice(Number(b.dataset.ermMock), 1)[0];
        if (rem && rem.isBlob) URL.revokeObjectURL(rem.url);
        paintEditMocks();
      }));
    };
    paintEditMocks();
    $('#dpEditPreviews')?.addEventListener('change', e => {
      for (const f of [...(e.target.files || [])]) {
        if (editItems.length >= 8) { toast('Maximum of 8 mockups/photos reached.', 'info'); break; }
        editItems.push({ file: f, url: URL.createObjectURL(f), name: f.name, isBlob: true });
      }
      e.target.value = '';
      paintEditMocks();
    });

    $('#dpEditCancel')?.addEventListener('click', closeModal);
    $('#dpEditProdForm')?.addEventListener('submit', async e => {
      e.preventDefault();
      const form = e.target;
      const btn = form.querySelector('button[type="submit"]');
      if (btn && btn.disabled) return;
      const prevTxt = btn ? btn.textContent : '';
      if (btn) { btn.disabled = true; btn.textContent = 'Saving…'; }
      const fd = new FormData(form);
      try {
        const nextPreviews = [];
        for (const it of editItems.slice(0, 8)) {
          if (it.existingUrl) nextPreviews.push(it.existingUrl);
          else if (it.file) nextPreviews.push({ name: it.file.name, uploadKey: await window.MMUpload.upload(it.file, 'media-image') });
        }
        const body = {
          name: String(fd.get('name')),
          categoryId: String(fd.get('categoryId')),
          price: Number(fd.get('price')) || 0,
          license: String(fd.get('license')),
          description: String(fd.get('description')),
          instructions: String(fd.get('instructions')),
          previewImages: nextPreviews
        };
        const tf = $('#dpEditThumb')?.files?.[0];
        if (tf) { body.thumbnailName = tf.name; body.thumbnailUploadKey = await window.MMUpload.upload(tf, 'media-image'); }
        const ff = $('#dpEditFile')?.files?.[0];
        if (ff) { body.fileName = ff.name; body.fileUploadKey = await window.MMUpload.upload(ff, 'digital-product-file'); }
        await api('/api/digital/seller/products/' + encodeURIComponent(p.id), { method: 'PATCH', body });
        closeModal();
        toast('Product updated.', 'ok');
        mountSellerDashboard();
      } catch (err) {
        if (btn && btn.isConnected) { btn.disabled = false; btn.textContent = prevTxt; }
        toast(err.message, 'bad');
      }
    });
  }

  /* ================= ADMIN MANAGEMENT PANEL ================= */
  function renderAdminShell() {
    return `<div id="dpAdminRoot"><div class="panel">Loading Digital Products Portal management…</div></div>`;
  }

  async function mountAdminDigital() {
    const root = $('#dpAdminRoot');
    if (!root) return;
    await syncSession();
    try {
      const data = await api('/api/digital/admin/overview');
      adminCache = data;
      const badge = $('#digCount');
      const totalAttention = (data.analytics.pendingSellers || 0) + (data.analytics.pendingProducts || 0) + (data.analytics.openReports || 0);
      if (badge) badge.textContent = totalAttention ? String(totalAttention) : '';

      root.innerHTML = `
        <div class="dp-subtabs" id="dpAdmSubTabs">
          <button class="dp-subtab ${adminSubTab === 'overview' ? 'on' : ''}" data-dpadm="overview">A. Overview &amp; Analytics</button>
          <button class="dp-subtab ${adminSubTab === 'sellers' ? 'on' : ''}" data-dpadm="sellers">B–E. Sellers (${data.analytics.pendingSellers} pending)</button>
          <button class="dp-subtab ${adminSubTab === 'products' ? 'on' : ''}" data-dpadm="products">F–H. Products (${data.analytics.pendingProducts} pending)</button>
          <button class="dp-subtab ${adminSubTab === 'credits' ? 'on' : ''}" data-dpadm="credits">I–J. Listing Credits</button>
          <button class="dp-subtab ${adminSubTab === 'categories' ? 'on' : ''}" data-dpadm="categories">K. Categories</button>
          <button class="dp-subtab ${adminSubTab === 'reports' ? 'on' : ''}" data-dpadm="reports">L–M. Reports (${data.analytics.openReports})</button>
          <button class="dp-subtab ${adminSubTab === 'orders' ? 'on' : ''}" data-dpadm="orders">Orders (${data.orders.length})</button>
          <button class="dp-subtab ${adminSubTab === 'audit' ? 'on' : ''}" data-dpadm="audit">O. Audit &amp; Downloads</button>
        </div>
        <div id="dpAdmContent">${renderAdminSubView(data)}</div>`;

      $$('#dpAdmSubTabs [data-dpadm]', root).forEach(b => b.addEventListener('click', () => {
        adminSubTab = b.dataset.dpadm;
        mountAdminDigital();
      }));
      attachAdminEvents(data);
    } catch (err) {
      if (err.status === 401) {
        root.innerHTML = sessionBridgePrompt('Digital Portal Admin', 'Sign in once as admin to manage Digital Products, Seller Applications, Credits, and Audit Logs.');
        attachBridgeHandlers();
        return;
      }
      if (err.status === 403) {
        root.innerHTML = `<div class="panel"><h2>Owner Access Only</h2><p style="color:var(--muted)">Only the MorionMarket owner account can manage the Digital Products Portal.</p></div>`;
        return;
      }
      root.innerHTML = `<div class="panel"><h2>Could not load Digital Admin</h2><p style="color:var(--muted)">${esc(err.message)}</p></div>`;
    }
  }

  function renderAdminSubView(data) {
    const a = data.analytics;
    if (adminSubTab === 'overview') {
      return `
        <div class="stats">
          ${statBox('pending sellers', a.pendingSellers)}
          ${statBox('approved sellers', a.approvedSellers)}
          ${statBox('suspended sellers', a.suspendedSellers)}
          ${statBox('pending reviews', a.pendingProducts)}
          ${statBox('published products', a.publishedProducts)}
          ${statBox('credits granted', a.totalCreditsGranted)}
          ${statBox('credits used', a.totalCreditsUsed)}
          ${statBox('total downloads', a.totalDownloads)}
          ${statBox('digital sales', peso(a.totalRevenue))}
          ${statBox('open reports', a.openReports)}
        </div>
        <div class="admin-grid">
          <div class="panel">
            <h2>N. Marketplace Analytics by Category</h2>
            <table class="table">
              <thead><tr><th>Category</th><th>Published Products</th></tr></thead>
              <tbody>${(a.byCategory || []).map(c => `<tr><td>${esc(c.ico)} ${esc(c.name)}</td><td><b>${c.count}</b></td></tr>`).join('')}</tbody>
            </table>
          </div>
          <div class="panel">
            <div class="block-head row">
              <div><h2 style="margin:0">Admin Notifications</h2></div>
              ${(data.notifications || []).some(n => !n.read) ? `<button class="btn sm line" id="dpAdmReadAll">Mark read</button>` : ''}
            </div>
            <div class="admin-list">
              ${(data.notifications || []).slice(0, 8).map(n => `<div class="admin-item">
                <div class="info"><b>${esc(n.title)}</b> ${n.read ? '' : '<span class="badge pending">new</span>'}
                  <p>${esc(n.message)}</p><small style="color:var(--muted)">${esc(String(n.createdAt).slice(0, 16).replace('T', ' '))}</small></div>
              </div>`).join('') || '<p style="color:var(--muted)">No notifications.</p>'}
            </div>
          </div>
        </div>`;
    }

    if (adminSubTab === 'sellers') {
      const list = (data.sellers || []).filter(s => {
        if (adminSellerFilter === 'pending') return ['pending', 'under_review'].includes(s.status);
        if (adminSellerFilter === 'approved') return s.status === 'approved';
        if (adminSellerFilter === 'suspended') return ['suspended', 'rejected'].includes(s.status);
        return true;
      });
      return `<div class="panel">
        <div class="block-head row">
          <div><h2 style="margin:0">Seller Applications &amp; Verification</h2><p>Review identity details, approve sellers, request more info, or suspend accounts.</p></div>
          <div class="dp-subtabs" style="margin:0">
            <button class="dp-subtab ${adminSellerFilter === 'pending' ? 'on' : ''}" data-dsfilt="pending">Pending / Review</button>
            <button class="dp-subtab ${adminSellerFilter === 'approved' ? 'on' : ''}" data-dsfilt="approved">Approved</button>
            <button class="dp-subtab ${adminSellerFilter === 'suspended' ? 'on' : ''}" data-dsfilt="suspended">Suspended / Rejected</button>
            <button class="dp-subtab ${adminSellerFilter === 'all' ? 'on' : ''}" data-dsfilt="all">All</button>
          </div>
        </div>
        <div class="admin-list">
          ${list.length ? list.map(s => {
            const profCss = safeCssUrl(s.profileImage);
            return `<div class="admin-item">
            <span class="thumb" ${profCss ? `style="background-image:url('${esc(profCss)}')"` : ''}>${profCss ? '' : '👤'}</span>
            <div class="info">
              <b>${esc(s.storeName)}</b> ${statusBadge(s.status)} ${s.featured ? '<span class="badge approved">featured</span>' : ''} ${s.topSellerWeek ? '<span class="dp-top-badge">🏆 Top Weekly</span>' : ''}
              <p>${esc(s.fullName)} (${esc(s.displayName)}) · ${esc(s.email)} · ${esc(s.contactNumber)}</p>
              <p>${esc(s.storeDescription)}</p>
              <p><b>Verification:</b> ${esc(s.verificationInfo)}</p>
              ${safeUrl(s.verificationDocUrl) ? `<p><button class="btn sm line" data-viewdoc="${esc(safeUrl(s.verificationDocUrl))}" data-docname="Verification Document — ${esc(s.storeName)}">View ID / Attachment</button></p>` : ''}
              <p>Credits: <b>${s.creditAccount.available}</b> avail · ${s.creditAccount.reserved} reserved · ${s.creditAccount.used} used</p>
            </div>
            <div class="acts">
              ${s.status !== 'approved' ? `<button class="btn sm ok" data-adm-seller="approve" data-id="${esc(s.id)}">Approve</button>` : ''}
              ${['pending', 'under_review'].includes(s.status) ? `<button class="btn sm line" data-adm-seller="request_info" data-id="${esc(s.id)}">Request Info</button>` : ''}
              ${['pending', 'under_review'].includes(s.status) ? `<button class="btn sm bad" data-adm-seller="reject" data-id="${esc(s.id)}">Reject</button>` : ''}
              ${s.status === 'approved' ? `<button class="btn sm line" data-adm-seller="toggle_feature" data-id="${esc(s.id)}">${s.featured ? 'Unfeature' : 'Feature'}</button>` : ''}
              ${s.status === 'approved' ? `<button class="btn sm sun" data-adm-seller="set_top_seller" data-id="${esc(s.id)}">${s.topSellerWeek ? 'Unpin Top Weekly' : 'Pin Top Seller'}</button>` : ''}
              ${s.status === 'approved' ? `<button class="btn sm bad" data-adm-seller="suspend" data-id="${esc(s.id)}">Suspend</button>` : ''}
              ${s.status === 'suspended' ? `<button class="btn sm ok" data-adm-seller="reactivate" data-id="${esc(s.id)}">Reactivate</button>` : ''}
            </div>
          </div>`;
          }).join('') : '<p style="color:var(--muted)">No sellers in this view.</p>'}
        </div>
      </div>`;
    }

    if (adminSubTab === 'products') {
      const list = (data.products || []).filter(p => {
        if (adminProdFilter === 'pending') return ['submitted', 'pending_review', 'revision_required'].includes(p.status);
        if (adminProdFilter === 'published') return ['published', 'approved'].includes(p.status);
        if (adminProdFilter === 'rejected') return ['rejected', 'suspended', 'archived'].includes(p.status);
        return true;
      });
      return `<div class="panel">
        <div class="block-head row">
          <div><h2 style="margin:0">Digital Product Review &amp; Moderation</h2><p>Publish unlimited official digital products directly (₱0, live immediately), or inspect, approve, and reject creator listings.</p></div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
            <button type="button" class="btn sm sun" id="dpAdmQuickPost">+ Post Digital Product Live (₱0)</button>
            <div class="dp-subtabs" style="margin:0">
              <button class="dp-subtab ${adminProdFilter === 'pending' ? 'on' : ''}" data-dpfilt="pending">Pending Review</button>
              <button class="dp-subtab ${adminProdFilter === 'published' ? 'on' : ''}" data-dpfilt="published">Published / Approved</button>
              <button class="dp-subtab ${adminProdFilter === 'rejected' ? 'on' : ''}" data-dpfilt="rejected">Rejected / Suspended</button>
              <button class="dp-subtab ${adminProdFilter === 'all' ? 'on' : ''}" data-dpfilt="all">All</button>
            </div>
          </div>
        </div>
        <div class="admin-list">
          ${list.length ? list.map(p => {
            const thumbCss = safeCssUrl(p.thumbnail);
            return `<div class="admin-item">
            <span class="thumb" ${thumbCss ? `style="background-image:url('${esc(thumbCss)}')"` : ''}>${thumbCss ? '' : esc(p.categoryIco || '📦')}</span>
            <div class="info">
              <b>${esc(p.name)}</b> ${statusBadge(p.status)} ${p.featured ? '<span class="badge approved">featured</span>' : ''}
              <span class="badge dp-status-draft">credit: ${esc(p.creditState)}</span>
              <p>by ${esc(p.sellerName)} · ${esc(p.categoryName)} · ${p.price === 0 ? 'Free' : peso(p.price)} · ${esc(p.fileFormat)} (${esc(p.fileSizeLabel)})</p>
              ${p.reviewNote ? `<p><b>Note:</b> ${esc(p.reviewNote)}</p>` : ''}
            </div>
            <div class="acts">
              ${['submitted', 'pending_review', 'revision_required', 'approved'].includes(p.status) ? `<button class="btn sm ok" data-adm-prod="publish" data-id="${esc(p.id)}">Approve &amp; Publish</button>` : ''}
              ${['submitted', 'pending_review', 'revision_required'].includes(p.status) ? `<button class="btn sm bad" data-adm-quickrej="${esc(p.id)}">Reject</button>` : ''}
              <button class="btn sm line" data-adm-editprod="${esc(p.id)}">Edit</button>
              <button class="btn sm line" data-adm-review="${esc(p.id)}">Review &amp; Checklist</button>
              <button class="btn sm line" data-adm-inspect="${esc(p.id)}">Inspect File</button>
              ${p.status === 'published' ? `<button class="btn sm line" data-adm-prod="toggle_feature" data-id="${esc(p.id)}">${p.featured ? 'Unfeature' : 'Feature'}</button>` : ''}
            </div>
          </div>`;
          }).join('') : '<p style="color:var(--muted)">No digital products in this queue.</p>'}
        </div>
      </div>`;
    }

    if (adminSubTab === 'credits') {
      const approvedSellers = (data.sellers || []).filter(s => s.status === 'approved');
      const pendingCreditReqs = (data.creditRequests || []).filter(r => r.status === 'pending');
      return `
        ${pendingCreditReqs.length ? `<div class="panel">
          <h2>Pending Seller Credit Requests (${pendingCreditReqs.length})</h2>
          <table class="table tnum">
            <thead><tr><th>Seller</th><th>Requested</th><th>Reference / Note</th><th>Date</th><th>Action</th></tr></thead>
            <tbody>${pendingCreditReqs.map(r => `<tr>
              <td><b>${esc(r.storeName)}</b><br><small>${esc(r.sellerEmail)}</small></td>
              <td><b>${r.credits} credit${r.credits === 1 ? '' : 's'}</b> (${peso(r.amountPhp)})</td>
              <td>${esc(r.refCode || '—')}<br><small>${esc(r.note || '')}</small></td>
              <td>${esc(String(r.createdAt).slice(0, 10))}</td>
              <td style="display:flex;gap:6px;flex-wrap:wrap">
                <button type="button" class="btn sm ok" data-adm-fill-creq="${esc(r.id)}" data-seller="${esc(r.sellerId)}" data-credits="${r.credits}" data-ref="${esc(r.refCode || '')}">Load &amp; Grant</button>
                <button type="button" class="btn sm bad" data-adm-decline-creq="${esc(r.id)}">Decline</button>
              </td>
            </tr>`).join('')}</tbody>
          </table>
        </div>` : ''}
        <div class="admin-grid">
          <div class="panel">
            <h2>I. Grant or Adjust Listing Credits</h2>
            <p class="hint">Official rates: <b>₱10 = 1 credit</b>, <b>₱50 = 5 credits</b>, <b>₱100 = 10 credits</b>, <b>₱200 = 20 credits</b>, <b>₱500 = 50 credits</b>. Manual admin allocation only — every adjustment records an audit log and reason.</p>
            ${approvedSellers.length ? `<form id="dpAdmCreditForm">
              <input type="hidden" name="requestId" id="dpCreditReqId" value="">
              <label class="field"><span>Approved Seller</span><select name="sellerId" id="dpCreditSellerSel" required>
                ${approvedSellers.map(s => `<option value="${esc(s.id)}">${esc(s.storeName)} (${esc(s.email)}) — ${s.creditAccount.available} avail</option>`).join('')}
              </select></label>
              <div class="grid2">
                <label class="field"><span>Action</span><select name="mode"><option value="grant">Grant Credits (+)</option><option value="adjust">Manual Adjustment (+/-)</option></select></label>
                <label class="field"><span>Credit Amount</span><input name="amount" id="dpCreditAmt" type="number" required value="5"></label>
              </div>
              <div class="split-actions" style="margin-bottom:10px">
                ${(data.creditPackages || []).map(pk => `<button type="button" class="btn sm line" data-pkg-amt="${pk.credits}">${pk.credits} (₱${pk.price})</button>`).join('')}
              </div>
              <label class="field"><span>Reference / Package Note (optional)</span><input name="refCode" id="dpCreditRefInp" placeholder="e.g. Starter Pack ₱50 / Manual Verification"></label>
              <label class="field"><span>Reason (required)</span><input name="reason" id="dpCreditReasonInp" required maxlength="250" placeholder="e.g. Granted 5 listing credits package"></label>
              <button class="btn sun" type="submit">Apply Credit Transaction</button>
            </form>` : '<p style="color:var(--muted)">Approve a digital seller first before granting credits.</p>'}
          </div>
          <div class="panel">
            <h2>Seller Credit Balances</h2>
            <table class="table tnum">
              <thead><tr><th>Seller</th><th>Avail</th><th>Res</th><th>Used</th><th>Total</th></tr></thead>
              <tbody>${approvedSellers.map(s => `<tr>
                <td>${esc(s.storeName)}</td>
                <td><b>${s.creditAccount.available}</b></td>
                <td>${s.creditAccount.reserved}</td>
                <td>${s.creditAccount.used}</td>
                <td>${s.creditAccount.totalGranted}</td>
              </tr>`).join('') || '<tr><td colspan="5">No approved sellers yet.</td></tr>'}</tbody>
            </table>
          </div>
        </div>
        <div class="panel">
          <h2>J. Listing Credit Transactions</h2>
          ${(data.creditTransactions || []).length ? `<table class="table tnum">
            <thead><tr><th>Seller</th><th>Type</th><th>Avail Δ</th><th>Res Δ</th><th>Used Δ</th><th>Reason</th><th>Actor</th><th>Date</th></tr></thead>
            <tbody>${data.creditTransactions.slice(0, 60).map(t => `<tr>
              <td>${esc(t.sellerEmail)}</td>
              <td><span class="badge ${t.type === 'grant' || t.type === 'release' ? 'approved' : 'pending'}">${esc(t.type)}</span></td>
              <td>${t.deltaAvailable}</td><td>${t.deltaReserved}</td><td>${t.deltaUsed}</td>
              <td>${esc(t.reason)}</td><td>${esc(t.actorEmail)}</td>
              <td>${esc(String(t.createdAt).slice(0, 16).replace('T', ' '))}</td>
            </tr>`).join('')}</tbody>
          </table>` : '<p style="color:var(--muted)">No credit transactions yet.</p>'}
        </div>`;
    }

    if (adminSubTab === 'categories') {
      return `<div class="admin-grid">
        <div class="panel">
          <h2>K. Add Digital Category</h2>
          <form id="dpAdmCatForm">
            <label class="field"><span>Category Name</span><input name="name" required placeholder="e.g. Notion Templates"></label>
            <div class="grid2">
              <label class="field"><span>Icon (Emoji)</span><input name="ico" value="📦" maxlength="8"></label>
              <label class="field"><span>Sort Order</span><input name="sortOrder" type="number" value="${(data.categories || []).length + 1}"></label>
            </div>
            <button class="btn" type="submit">Add Category</button>
          </form>
        </div>
        <div class="panel">
          <h2>Existing Categories (${(data.categories || []).length})</h2>
          <div class="admin-list">
            ${(data.categories || []).map(c => `<div class="admin-item">
              <span class="thumb">${esc(c.ico)}</span>
              <div class="info"><b>${esc(c.name)}</b> <span class="badge ${c.active ? 'approved' : 'hidden'}">${c.active ? 'active' : 'disabled'}</span>
                <p>Order: ${c.sortOrder} · Slug: ${esc(c.slug)}</p></div>
              <div class="acts"><button class="btn sm line" data-adm-cat-toggle="${esc(c.id)}">${c.active ? 'Disable' : 'Enable'}</button></div>
            </div>`).join('')}
          </div>
        </div>
      </div>`;
    }

    if (adminSubTab === 'reports') {
      return `<div class="panel">
        <h2>L &amp; M. Customer Reports, Copyright Complaints &amp; Disputes</h2>
        <div class="admin-list">
          ${(data.reports || []).length ? data.reports.map(r => `<div class="admin-item">
            <div class="info">
              <b>${esc(r.productName || 'General Support')}</b> <span class="badge pending">${esc(r.kind)}</span> ${statusBadge(r.status)}
              <p>From: ${esc(r.reporterEmail)} · Reason: <b>${esc(r.reason)}</b></p>
              <p>${esc(r.details)}</p>
              ${r.adminNote ? `<p><b>Resolution:</b> ${esc(r.adminNote)}</p>` : ''}
            </div>
            <div class="acts">
              ${r.productId ? `<button class="btn sm line" data-adm-review="${esc(r.productId)}">Inspect Product</button>` : ''}
              ${r.status !== 'resolved' ? `<button class="btn sm ok" data-adm-rpt="resolved" data-id="${esc(r.id)}">Resolve</button>` : ''}
              ${r.status === 'open' ? `<button class="btn sm line" data-adm-rpt="reviewing" data-id="${esc(r.id)}">Mark Reviewing</button>` : ''}
              ${r.status !== 'dismissed' ? `<button class="btn sm bad" data-adm-rpt="dismissed" data-id="${esc(r.id)}">Dismiss</button>` : ''}
            </div>
          </div>`).join('') : '<p style="color:var(--muted)">No reports or complaints yet.</p>'}
        </div>
      </div>`;
    }

    if (adminSubTab === 'orders') {
      return `<div class="panel">
        <h2>Digital Product Orders</h2>
        ${(data.orders || []).length ? `<table class="table">
          <thead><tr><th>Product</th><th>Seller</th><th>Buyer</th><th>Amount</th><th>Status</th><th>Action</th></tr></thead>
          <tbody>${data.orders.map(o => `<tr>
            <td>${esc(o.productName)}</td><td>${esc(o.sellerName)}</td><td>${esc(o.buyerEmail)}</td>
            <td>${o.amount === 0 ? 'Free' : peso(o.amount)}</td><td>${statusBadge(o.status)}</td>
            <td>${o.status === 'pending_confirmation' ? `<button class="btn sm ok" data-adm-order-confirm="${esc(o.id)}">Confirm &amp; Unlock</button>` : 'Done'}</td>
          </tr>`).join('')}</tbody>
        </table>` : '<p style="color:var(--muted)">No orders yet.</p>'}
      </div>`;
    }

    // audit & download logs
    return `
      <div class="panel">
        <h2>O. Security &amp; Admin Audit Logs</h2>
        ${(data.auditLogs || []).length ? `<table class="table">
          <thead><tr><th>Action</th><th>Actor</th><th>Target</th><th>Reason</th><th>Timestamp</th></tr></thead>
          <tbody>${data.auditLogs.slice(0, 60).map(l => `<tr>
            <td><b>${esc(l.action)}</b></td><td>${esc(l.actorEmail)}</td>
            <td>${esc(l.targetType)}: ${esc(l.targetId)}</td><td>${esc(l.reason)}</td>
            <td>${esc(String(l.createdAt).slice(0, 19).replace('T', ' '))}</td>
          </tr>`).join('')}</tbody>
        </table>` : '<p style="color:var(--muted)">No audit logs yet.</p>'}
      </div>
      <div class="panel">
        <h2>Download Activity Logs</h2>
        ${(data.downloadLogs || []).length ? `<table class="table">
          <thead><tr><th>Product</th><th>User</th><th>Role</th><th>IP</th><th>Timestamp</th></tr></thead>
          <tbody>${data.downloadLogs.slice(0, 40).map(d => `<tr>
            <td>${esc(d.productName)}</td><td>${esc(d.buyerEmail)}</td><td>${esc(d.role)}</td>
            <td>${esc(d.ip)}</td><td>${esc(String(d.createdAt).slice(0, 19).replace('T', ' '))}</td>
          </tr>`).join('')}</tbody>
        </table>` : '<p style="color:var(--muted)">No downloads recorded yet.</p>'}
      </div>`;
  }

  function attachAdminEvents(data) {
    const root = $('#dpAdmContent');
    if (!root) return;

    $('#dpAdmReadAll')?.addEventListener('click', async () => {
      await api('/api/digital/notifications/read', { method: 'POST', body: {} });
      mountAdminDigital();
      refreshNotificationCount();
    });
    $$('[data-dsfilt]', root).forEach(b => b.addEventListener('click', () => { adminSellerFilter = b.dataset.dsfilt; mountAdminDigital(); }));
    $$('[data-dpfilt]', root).forEach(b => b.addEventListener('click', () => { adminProdFilter = b.dataset.dpfilt; mountAdminDigital(); }));

    $$('[data-adm-seller]', root).forEach(b => b.addEventListener('click', async () => {
      const action = b.dataset.admSeller;
      const id = b.dataset.id;
      let reason = '';
      if (['reject', 'request_info', 'suspend'].includes(action)) {
        const titles = {
          reject: 'Reject Seller Application',
          request_info: 'Request Additional Seller Info',
          suspend: 'Suspend Digital Seller'
        };
        const entered = await mmPromptDialog(titles[action], 'Optional note for the seller:', 'Optional note for the seller…', false);
        if (entered === null) return;
        reason = entered;
      }
      try {
        await api('/api/digital/admin/sellers/' + encodeURIComponent(id), { method: 'POST', body: { action, reason } });
        toast('Seller status updated.', 'ok');
        mountAdminDigital();
      } catch (err) { toast(err.message, 'bad'); }
    }));

    $('#dpAdmQuickPost')?.addEventListener('click', () => {
      const cats = (data.categories || []).filter(c => c.active !== false);
      openModal(`<div class="modal-body">
        <h3>Post Digital Product Live (Admin — ₱0)</h3>
        <p class="sub">Publishes live immediately to the Digital Products Portal with zero approval wait or listing fees.</p>
        <form id="dpAdmQuickProdForm">
          <div class="grid2">
            <label class="field"><span>Product Name *</span><input name="name" required maxlength="140" placeholder="e.g. Official Barangay Template"></label>
            <label class="field"><span>Category</span><select name="categoryId">${cats.map(c => `<option value="${esc(c.id)}">${esc(c.ico)} ${esc(c.name)}</option>`).join('')}</select></label>
            <label class="field"><span>Price (₱ — 0 for Free)</span><input name="price" type="number" min="0" value="0" required></label>
            <label class="field"><span>Usage License</span><select name="license"><option>Personal Use</option><option>Commercial Use</option><option>Single Seat Business License</option></select></label>
          </div>
          <label class="field"><span>Description *</span><textarea name="description" required maxlength="3000" placeholder="Describe what buyers get…"></textarea></label>
          <label class="field"><span>Instructions (optional)</span><textarea name="instructions" maxlength="2000" placeholder="Optional usage notes…"></textarea></label>
          <div class="grid2">
            <label class="field"><span>Cover Thumbnail (JPG/PNG/WEBP) *</span><input type="file" id="dpAqThumb" accept="image/jpeg,image/png,image/webp" required></label>
            <label class="field"><span>Downloadable File *</span><input type="file" id="dpAqFile" required></label>
          </div>
          <label style="display:flex;align-items:center;gap:8px;margin-bottom:10px;font-size:13.5px"><input type="checkbox" name="featured" checked> Feature this product</label>
          <div class="modal-actions">
            <button type="button" class="btn line" id="dpAqCancel">Cancel</button>
            <button type="submit" class="btn sun" id="dpAqSubmit">Publish Live Now (₱0)</button>
          </div>
        </form>
      </div>`, true);
      $('#dpAqCancel')?.addEventListener('click', closeModal);
      $('#dpAdmQuickProdForm')?.addEventListener('submit', async e => {
        e.preventDefault();
        const tf = $('#dpAqThumb')?.files?.[0];
        const ff = $('#dpAqFile')?.files?.[0];
        if (!tf || !ff) { toast('Thumbnail and downloadable file are required.', 'bad'); return; }
        const btn = $('#dpAqSubmit');
        if (btn) { btn.disabled = true; btn.textContent = 'Publishing…'; }
        const fd = new FormData(e.target);
        try {
          await api('/api/digital/seller/products', {
            method: 'POST',
            body: {
              name: String(fd.get('name')),
              categoryId: String(fd.get('categoryId')),
              price: Number(fd.get('price')) || 0,
              license: String(fd.get('license')),
              description: String(fd.get('description')),
              instructions: String(fd.get('instructions') || ''),
              featured: !!fd.get('featured'),
              thumbnailName: tf.name,
              thumbnailUploadKey: await window.MMUpload.upload(tf, 'media-image'),
              fileName: ff.name,
              fileUploadKey: await window.MMUpload.upload(ff, 'digital-product-file'),
              submitForReview: true
            }
          });
          closeModal();
          toast('Digital product published live immediately!', 'ok');
          adminProdFilter = 'published';
          mountAdminDigital();
        } catch (err) {
          if (btn) { btn.disabled = false; btn.textContent = 'Publish Live Now (₱0)'; }
          toast(err.message, 'bad');
        }
      });
    });

    $$('[data-adm-inspect]', root).forEach(b => b.addEventListener('click', () => triggerSecureDownload(b.dataset.admInspect)));
    $$('[data-adm-editprod]', root).forEach(b => b.addEventListener('click', () => {
      const p = (data.products || []).find(x => x.id === b.dataset.admEditprod);
      if (p) openAdminProductEditModal(p, data.categories || []);
    }));
    $$('[data-adm-review]', root).forEach(b => b.addEventListener('click', () => {
      const p = (data.products || []).find(x => x.id === b.dataset.admReview);
      if (p) openAdminProductReviewModal(p, data.checklistItems || []);
    }));
    $$('[data-adm-prod]', root).forEach(b => b.addEventListener('click', async () => {
      try {
        await api('/api/digital/admin/products/' + encodeURIComponent(b.dataset.id), { method: 'POST', body: { action: b.dataset.admProd } });
        toast('Product updated.', 'ok');
        mountAdminDigital();
      } catch (err) { toast(err.message, 'bad'); }
    }));
    $$('[data-adm-quickrej]', root).forEach(b => b.addEventListener('click', async () => {
      const reason = await mmPromptDialog('Reject Digital Product', 'Optional reason shown to seller (credit is released automatically):', 'Optional reason…', false);
      if (reason === null) return;
      try {
        await api('/api/digital/admin/products/' + encodeURIComponent(b.dataset.admQuickrej), { method: 'POST', body: { action: 'reject', reason } });
        toast('Product rejected and credit released.', 'ok');
        mountAdminDigital();
      } catch (err) { toast(err.message, 'bad'); }
    }));

    $$('[data-pkg-amt]', root).forEach(b => b.addEventListener('click', () => {
      const inp = $('#dpCreditAmt');
      if (inp) inp.value = b.dataset.pkgAmt;
    }));
    $$('[data-adm-fill-creq]', root).forEach(b => b.addEventListener('click', () => {
      if ($('#dpCreditReqId')) $('#dpCreditReqId').value = b.dataset.admFillCreq;
      if ($('#dpCreditSellerSel')) $('#dpCreditSellerSel').value = b.dataset.seller;
      if ($('#dpCreditAmt')) $('#dpCreditAmt').value = b.dataset.credits;
      if ($('#dpCreditRefInp')) $('#dpCreditRefInp').value = b.dataset.ref;
      if ($('#dpCreditReasonInp')) $('#dpCreditReasonInp').value = `Fulfilled seller request (${b.dataset.credits} listing credits)`;
      $('#dpAdmCreditForm')?.scrollIntoView({ behavior: 'smooth' });
    }));
    $$('[data-adm-decline-creq]', root).forEach(b => b.addEventListener('click', async () => {
      const reason = await mmPromptDialog('Decline Credit Request', 'Optional reason for declining this credit request:', 'Optional reason…', false);
      if (reason === null) return;
      try {
        await api('/api/digital/admin/credit-requests/' + encodeURIComponent(b.dataset.admDeclineCreq), { method: 'POST', body: { reason } });
        toast('Credit request declined.');
        mountAdminDigital();
      } catch (err) { toast(err.message, 'bad'); }
    }));
    $('#dpAdmCreditForm')?.addEventListener('submit', async e => {
      e.preventDefault();
      const fd = new FormData(e.target);
      try {
        await api('/api/digital/admin/credits', {
          method: 'POST',
          body: {
            requestId: String(fd.get('requestId') || ''),
            sellerId: String(fd.get('sellerId')),
            mode: String(fd.get('mode')),
            amount: Number(fd.get('amount')),
            refCode: String(fd.get('refCode') || ''),
            reason: String(fd.get('reason'))
          }
        });
        toast('Listing credit transaction applied.', 'ok');
        mountAdminDigital();
      } catch (err) { toast(err.message, 'bad'); }
    });

    $('#dpAdmCatForm')?.addEventListener('submit', async e => {
      e.preventDefault();
      const fd = new FormData(e.target);
      try {
        await api('/api/digital/admin/categories', {
          method: 'POST',
          body: { name: String(fd.get('name')), ico: String(fd.get('ico') || '📦'), sortOrder: Number(fd.get('sortOrder')) || 1 }
        });
        toast('Category saved.', 'ok');
        mountAdminDigital();
      } catch (err) { toast(err.message, 'bad'); }
    });
    $$('[data-adm-cat-toggle]', root).forEach(b => b.addEventListener('click', async () => {
      try {
        await api('/api/digital/admin/categories', { method: 'POST', body: { action: 'toggle', id: b.dataset.admCatToggle } });
        mountAdminDigital();
      } catch (err) { toast(err.message, 'bad'); }
    }));

    $$('[data-adm-rpt]', root).forEach(b => b.addEventListener('click', async () => {
      const note = await mmPromptDialog('Update Report Status', 'Add an optional admin resolution note:', 'Resolution details (optional)…', false);
      if (note === null) return;
      try {
        await api('/api/digital/admin/reports/' + encodeURIComponent(b.dataset.id), {
          method: 'POST',
          body: { status: b.dataset.admRpt, adminNote: note }
        });
        toast('Report updated.', 'ok');
        mountAdminDigital();
      } catch (err) { toast(err.message, 'bad'); }
    }));
    $$('[data-adm-order-confirm]', root).forEach(b => b.addEventListener('click', async () => {
      try {
        await api('/api/digital/admin/orders/confirm', { method: 'POST', body: { orderId: b.dataset.admOrderConfirm } });
        toast('Order confirmed and download unlocked.', 'ok');
        mountAdminDigital();
      } catch (err) { toast(err.message, 'bad'); }
    }));
  }

  function openAdminProductEditModal(p, categories) {
    const cats = (categories || []).filter(c => c.active !== false || c.id === p.categoryId);
    const editItems = (p.previewImages || []).map(safeUrl).filter(Boolean).map((url, i) => ({ url, existingUrl: url, name: 'mockup_' + (i + 1) }));
    openModal(`<div class="modal-body">
      <h3>Edit Digital Product (Admin): ${esc(p.name)}</h3>
      <p class="sub">As administrator you can edit any listing and replace its files or photos. Existing credits and status are kept.</p>
      <form id="dpAdmEditProdForm">
        <div class="grid2">
          <label class="field"><span>Product Name *</span><input name="name" required maxlength="140" value="${esc(p.name)}"></label>
          <label class="field"><span>Category</span><select name="categoryId">
            ${cats.map(c => `<option value="${esc(c.id)}" ${c.id === p.categoryId ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}
          </select></label>
          <label class="field"><span>Price (₱ — 0 for Free)</span><input name="price" type="number" min="0" value="${esc(p.price)}"></label>
          <label class="field"><span>Usage License</span><input name="license" maxlength="120" value="${esc(p.license || '')}"></label>
        </div>
        <label class="field"><span>Description *</span><textarea name="description" required maxlength="3000">${esc(p.description || '')}</textarea></label>
        <label class="field"><span>Instructions</span><textarea name="instructions" maxlength="2000">${esc(p.instructions || '')}</textarea></label>
        <label class="field"><span><input type="checkbox" name="featured" style="width:auto" ${p.featured ? 'checked' : ''}> Feature this product</span></label>
        <div class="grid2">
          <label class="field"><span>Replace Cover Thumbnail (optional)</span><input type="file" id="dpAdmEditThumb" accept="image/jpeg,image/png,image/webp"></label>
          <label class="field"><span>Replace Downloadable File (optional)</span><input type="file" id="dpAdmEditFile"></label>
        </div>
        ${p.thumbnail ? `<div style="margin-bottom:10px"><small style="color:var(--muted)">Current cover</small><br><img src="${esc(safeUrl(p.thumbnail))}" alt="Current cover" style="width:110px;height:76px;object-fit:cover;border-radius:8px"></div>` : ''}
        <label class="field"><span>Add Mock-ups &amp; Product Photos (up to 8 total)</span><input type="file" id="dpAdmEditPreviews" accept="image/jpeg,image/png,image/webp" multiple></label>
        <div class="dp-mockup-box" id="dpAdmEditMockupBox" hidden>
          <b style="font-size:12.5px">Mock-ups &amp; Product Photos (<span id="dpAdmEditMockupCnt">0</span>/8)</b>
          <div class="dp-mockup-grid" id="dpAdmEditMockupGrid"></div>
        </div>
        <div class="modal-actions">
          <button class="btn line" type="button" id="dpAdmEditCancel">Cancel</button>
          <button class="btn" type="submit">Save Changes</button>
        </div>
      </form>
    </div>`, true);
    const paintEditMocks = () => {
      const box = $('#dpAdmEditMockupBox');
      const grid = $('#dpAdmEditMockupGrid');
      const cnt = $('#dpAdmEditMockupCnt');
      if (cnt) cnt.textContent = String(editItems.length);
      if (box) box.hidden = editItems.length === 0;
      if (!grid) return;
      grid.innerHTML = editItems.map((it, idx) => `<div class="dp-mockup-item">
        <img src="${esc(it.url)}" alt="${esc(it.name)}">
        <button type="button" class="dp-mockup-rm" data-adm-erm-mock="${idx}" aria-label="Remove photo ${idx + 1}">×</button>
      </div>`).join('');
      $$('[data-adm-erm-mock]', grid).forEach(b => b.addEventListener('click', () => {
        const rem = editItems.splice(Number(b.dataset.admErmMock), 1)[0];
        if (rem && rem.isBlob) URL.revokeObjectURL(rem.url);
        paintEditMocks();
      }));
    };
    paintEditMocks();
    $('#dpAdmEditPreviews')?.addEventListener('change', e => {
      for (const f of [...(e.target.files || [])]) {
        if (editItems.length >= 8) { toast('Maximum of 8 mockups/photos reached.', 'info'); break; }
        editItems.push({ file: f, url: URL.createObjectURL(f), name: f.name, isBlob: true });
      }
      e.target.value = '';
      paintEditMocks();
    });
    $('#dpAdmEditCancel')?.addEventListener('click', closeModal);
    $('#dpAdmEditProdForm')?.addEventListener('submit', async e => {
      e.preventDefault();
      const form = e.target;
      const btn = form.querySelector('button[type="submit"]');
      if (btn && btn.disabled) return;
      const prevTxt = btn ? btn.textContent : '';
      if (btn) { btn.disabled = true; btn.textContent = 'Saving…'; }
      const fd = new FormData(form);
      try {
        const nextPreviews = [];
        for (const it of editItems.slice(0, 8)) {
          if (it.existingUrl) nextPreviews.push(it.existingUrl);
          else if (it.file) nextPreviews.push({ name: it.file.name, uploadKey: await window.MMUpload.upload(it.file, 'media-image') });
        }
        const body = {
          name: String(fd.get('name')),
          categoryId: String(fd.get('categoryId')),
          price: Number(fd.get('price')) || 0,
          license: String(fd.get('license') || ''),
          description: String(fd.get('description')),
          instructions: String(fd.get('instructions') || ''),
          featured: !!fd.get('featured'),
          previewImages: nextPreviews
        };
        const tf = $('#dpAdmEditThumb')?.files?.[0];
        if (tf) { body.thumbnailName = tf.name; body.thumbnailUploadKey = await window.MMUpload.upload(tf, 'media-image'); }
        const ff = $('#dpAdmEditFile')?.files?.[0];
        if (ff) { body.fileName = ff.name; body.fileUploadKey = await window.MMUpload.upload(ff, 'digital-product-file'); }
        await api('/api/digital/seller/products/' + encodeURIComponent(p.id), { method: 'PATCH', body });
        closeModal();
        toast('Digital product updated.', 'ok');
        mountAdminDigital();
      } catch (err) {
        if (btn && btn.isConnected) { btn.disabled = false; btn.textContent = prevTxt; }
        toast(err.message, 'bad');
      }
    });
  }

  function openAdminProductReviewModal(p, checklistItems) {
    const thumb = safeUrl(p.thumbnail);
    const previews = (p.previewImages || []).map(safeUrl).filter(Boolean);
    openModal(`<div class="modal-body">
      <div class="tagrow" style="margin-bottom:6px">${statusBadge(p.status)} <span class="badge dp-status-draft">credit: ${esc(p.creditState)}</span></div>
      <h3>Review: ${esc(p.name)}</h3>
      <p class="sub">by ${esc(p.sellerName)} · ${esc(p.categoryName)} · ${p.price === 0 ? 'Free' : peso(p.price)} · ${esc(p.fileFormat)} (${esc(p.fileSizeLabel)})</p>
      <div style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:10px">
        ${thumb ? `<img src="${esc(thumb)}" style="width:120px;height:80px;object-fit:cover;border-radius:10px;cursor:zoom-in" data-viewdoc="${esc(thumb)}" data-docname="Thumbnail">` : ''}
        ${previews.map((s, i) => `<img src="${esc(s)}" style="width:90px;height:80px;object-fit:cover;border-radius:10px;cursor:zoom-in" data-viewdoc="${esc(s)}" data-docname="Preview ${i + 1}">`).join('')}
      </div>
      <p style="font-size:13px;margin:6px 0"><b>Description:</b> ${esc(p.description)}</p>
      <p style="font-size:13px;margin:6px 0"><b>Instructions:</b> ${esc(p.instructions)}</p>
      <div style="margin:10px 0">
        <button type="button" class="btn sm line" id="dpRevInspect">⬇ Inspect Downloadable File (${esc(p.fileName)})</button>
      </div>
      <b style="font-size:13px">Admin Review Checklist</b>
      <div class="dp-checklist" id="dpChecklistBox">
        ${checklistItems.map(item => `<label><input type="checkbox" name="chk_${esc(item.key)}" ${p.reviewChecklist && p.reviewChecklist[item.key] ? 'checked' : ''}> ${esc(item.label)}</label>`).join('')}
      </div>
      <label class="field"><span>Review / Revision / Rejection Note</span><textarea id="dpRevNote" placeholder="Optional for approval; required for revision request, rejection, or suspension.">${esc(p.reviewNote || '')}</textarea></label>
      <div class="modal-actions" style="justify-content:flex-start">
        <button type="button" class="btn sm ok" data-rev-act="publish">Approve &amp; Publish</button>
        <button type="button" class="btn sm line" data-rev-act="start_review">Mark Pending Review</button>
        <button type="button" class="btn sm sun" data-rev-act="request_revision">Request Revisions</button>
        <button type="button" class="btn sm bad" data-rev-act="reject">Reject (Release Credit)</button>
        ${p.status === 'published' ? `<button type="button" class="btn sm line" data-rev-act="unpublish">Unpublish</button>` : ''}
        ${p.status !== 'suspended' ? `<button type="button" class="btn sm bad" data-rev-act="suspend">Suspend</button>` : `<button type="button" class="btn sm ok" data-rev-act="restore">Restore</button>`}
      </div>
    </div>`, true);

    $('#dpRevInspect')?.addEventListener('click', () => triggerSecureDownload(p.id));
    $$('[data-rev-act]').forEach(btn => btn.addEventListener('click', async () => {
      const checklist = {};
      checklistItems.forEach(item => {
        const cb = $(`[name="chk_${item.key}"]`);
        checklist[item.key] = !!(cb && cb.checked);
      });
      const reason = $('#dpRevNote')?.value?.trim() || '';
      try {
        await api('/api/digital/admin/products/' + encodeURIComponent(p.id), {
          method: 'POST',
          body: { action: btn.dataset.revAct, reason, checklist }
        });
        closeModal();
        toast('Product review action saved.', 'ok');
        mountAdminDigital();
      } catch (err) { toast(err.message, 'bad'); }
    }));
  }

  function attachBridgeHandlers() {
    const quickForm = $('#dpAdminQuickUnlock');
    if (quickForm && !quickForm.dataset.dpBound) {
      quickForm.dataset.dpBound = '1';
      quickForm.addEventListener('submit', async ev => {
        ev.preventDefault();
        const u = currentUser();
        const pass = $('#dpAdminQuickPass')?.value || '';
        const qbtn = $('#dpAdminQuickBtn');
        if (!u || !pass) return;
        if (qbtn) { qbtn.disabled = true; qbtn.textContent = 'Unlocking…'; }
        const res = await onAuthSuccess('in', u.email, pass, u.name || 'Lemuel Benjamin Malate');
        if (res && res.ok) {
          toast('Admin access unlocked across all portals.', 'ok');
          if ($('#dpAdminRoot')) mountAdminDigital();
          else render();
        } else {
          if (qbtn) { qbtn.disabled = false; qbtn.textContent = 'Unlock Portal'; }
          toast((res && res.error) || 'Incorrect admin password.', 'bad');
        }
      });
    }
    const btn = $('#portalSignin');
    if (btn && !btn.dataset.dpBound) {
      btn.dataset.dpBound = '1';
      btn.addEventListener('click', ev => {
        ev.preventDefault();
        ev.stopPropagation();
        openAuth('in');
      });
    }
  }

  /* ================= NOTIFICATIONS MODAL ================= */
  async function openNotificationsModal() {
    await syncSession();
    if (!sessionUser) { openAuth('in', 'Sign in to view notifications.'); return; }
    try {
      const res = await api('/api/digital/notifications');
      const list = res.notifications || [];
      openModal(`<div class="modal-body">
        <div class="block-head row" style="margin-bottom:8px">
          <div><h3 style="margin:0">Notifications</h3></div>
          ${list.some(n => !n.read) ? `<button class="btn sm line" id="dpModReadAll">Mark all read</button>` : ''}
        </div>
        <div class="admin-list" style="max-height:55vh;overflow:auto">
          ${list.length ? list.map(n => `<div class="admin-item">
            <div class="info"><b>${esc(n.title)}</b> ${n.read ? '' : '<span class="badge pending">new</span>'}
              <p>${esc(n.message)}</p>
              <small style="color:var(--muted)">${esc(String(n.createdAt).slice(0, 16).replace('T', ' '))}</small></div>
          </div>`).join('') : '<p style="color:var(--muted)">No notifications yet.</p>'}
        </div>
      </div>`, true);
      $('#dpModReadAll')?.addEventListener('click', async () => {
        await api('/api/digital/notifications/read', { method: 'POST', body: {} });
        closeModal();
        refreshNotificationCount();
      });
    } catch (err) { toast(err.message, 'bad'); }
  }

  /* ================= ROUTE ENTRYPOINT ================= */
  function renderRoute(path, params) {
    const seq = ++routeSeq;
    const parts = path.split('/');
    setTimeout(() => {
      if (seq !== routeSeq || !$('#dpPage')) return;
      if (parts.length === 1) mountDigitalHome(params, seq);
      else if (parts[1] === 'sellers') mountSellersDirectory(params, seq);
      else if (parts[1] === 'product' && parts[2]) mountProductDetail(safeDecode(parts[2]), seq);
      else if (parts[1] === 'seller' && parts[2] && STUDIO_SUBVIEWS.has(parts[2])) mountSellerDashboard(parts[2], seq);
      else if (parts[1] === 'seller' && parts[2]) mountSellerStorefront(safeDecode(parts[2]), seq);
      else if (parts[1] === 'seller') mountSellerDashboard('studio', seq);
      else if (parts[1] === 'library') mountLibrary(seq);
      else mountDigitalHome(params, seq);
    }, 0);
    return renderCatalogShell();
  }

  function renderAdminSection() {
    setTimeout(mountAdminDigital, 0);
    return renderAdminShell();
  }

  // Admin tool: set a temporary password for an account (store owner recovery fallback).
  async function adminSetTempPassword(email) {
    return api('/api/digital/admin/temp-password', { method: 'POST', body: { email } });
  }

  return {
    getToken: () => sessionToken,
    getUser: () => sessionUser,
    isOwnerEmail,
    adminSetTempPassword,
    syncSession,
    onAuthSuccess,
    onSignOut,
    refreshNotificationCount,
    openNotificationsModal,
    openAdminClaimModal,
    renderRoute,
    renderAdminSection
  };
})();
window.MMDigital = MMDigital;
