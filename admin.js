// MorionMarket — admin dashboard. Only the owner account can open this page.

let adminTab = 'overview';

function viewAdmin() {
  const u = currentUser();
  return `
  <div class="admin-bar">
    <div class="wrap">
      <h1>🎭 MorionMarket <span class="admin-pill">Admin</span></h1>
      <span class="me">${esc(u ? u.email : '')} · full access</span>
      <div style="margin-left:auto;display:flex;gap:8px">
        <button class="btn sm line" type="button" data-admrefresh>Refresh</button>
        <a class="btn sm line" href="#/">View site</a>
        <button class="btn sm line" data-signout>Sign out</button>
      </div>
    </div>
  </div>
  <section class="wrap" style="padding-top:16px">
    <div class="tabbar" id="admTabs">
      <button class="tab" data-tab="overview">Overview</button>
      <button class="tab" data-tab="requests">Requests <span id="reqCount">${state.requests.filter(r => r.status === 'pending').length}</span></button>
      <button class="tab" data-tab="verify">Verification <span id="verCount"></span></button>
      <button class="tab" data-tab="stores">Stores</button>
      <button class="tab" data-tab="storefronts">Storefronts <span id="sfTabCount"></span></button>
      <button class="tab" data-tab="qrcodes">QR &amp; NFC <span id="qrTabCount"></span></button>
      <button class="tab" data-tab="suki">Suki Rewards <span id="sukiTabCount"></span></button>
      <button class="tab" data-tab="ops">Deliveries &amp; rides</button>
      <button class="tab" data-tab="digital">Digital Portal <span id="digCount"></span></button>
      <button class="tab" data-tab="services">Verified Services <span id="srvCount"></span></button>
      <button class="tab" data-tab="service_categories">Service Categories <span id="srvCatCount"></span></button>
      <button class="tab" data-tab="jobs">Post &amp; Jobs <span id="jbCount"></span></button>
      <button class="tab" data-tab="app">App &amp; APK</button>
      <button class="tab" data-tab="design">Site design</button>
      <button class="tab" data-tab="people">People &amp; reviews</button>
      <button class="tab" data-tab="reviews">Phase 4 Reviews <span id="revModCount"></span></button>
      <button class="tab" data-tab="promotions">Phase 5 Promotions <span id="promoTabCount"></span></button>
      <button class="tab" data-tab="analytics">Phase 6 Analytics</button>
      <button class="tab" data-tab="orders">Phase 7 Orders <span id="ordTabCount"></span></button>
      <button class="tab" data-tab="messages">Phase 8 Messages &amp; Support <span id="mmTabCount"></span></button>
      <button class="tab" data-tab="security">Phase 9 Security &amp; Trust</button>
    </div>
    <div id="adminPanel"></div>
  </section>`;
}

function adminMounted() {
  if (typeof routeInfo === 'function') {
    const reqTab = routeInfo().params.get('tab');
    if (reqTab && $('#admTabs [data-tab="' + reqTab + '"]')) adminTab = reqTab;
  }
  paintAdmin();
  startAdminLive();
}

function updateAdminCounts() {
  const rc = $('#reqCount');
  if (rc) rc.textContent = state.requests.filter(r => r.status === 'pending').length;
  const vc = $('#verCount');
  if (vc) vc.textContent = pendingVerifyCount();
  const sfc = $('#sfTabCount');
  if (sfc) {
    const openSf = typeof sfOpenReports === 'function' ? sfOpenReports().length : 0;
    sfc.textContent = openSf ? '⚑ ' + openSf : '';
  }
  const rmc = $('#revModCount');
  if (rmc) {
    const pending = (state.reviewReports || []).filter(r => r.status === 'pending').length + (state.customerFeedback || []).filter(r => r.status === 'submitted' || r.status === 'in_review').length;
    rmc.textContent = pending ? '⚑ ' + pending : '';
  }
  const otc = $('#ordTabCount');
  if (otc && typeof MMOrders === 'object') {
    const s = MMOrders.adminSummary();
    otc.textContent = s.openIssues ? '⚑ ' + s.openIssues : (s.active ? s.active + ' active' : '');
  }
  const ptc = $('#promoTabCount');
  if (ptc) {
    const active = (state.promotions || []).filter(p => p.status === 'active').length;
    ptc.textContent = active ? active + ' active' : '';
  }
  const qrc = $('#qrTabCount');
  if (qrc) {
    const openQr = typeof qrAbuseReports === 'function' ? qrAbuseReports().filter(r => r.status === 'open').length : 0;
    const revoked = (state.stores || []).filter(s => s.storefront && s.storefront.qr && s.storefront.qr.status === 'revoked').length;
    qrc.textContent = openQr ? '⚑ ' + openQr : (revoked ? revoked + ' revoked' : '');
  }
  const mmtc = $('#mmTabCount');
  if (mmtc && typeof MMMessages === 'object' && typeof MMMessages.adminBadge === 'function') {
    const n = Number(MMMessages.adminBadge()) || 0;
    mmtc.textContent = n ? '⚑ ' + n : '';
  }
}

/* ---------- live dashboard refresh ----------
   New requests and other changes show up without a page reload. Polling is
   paused while a save is queued, so an in-flight edit is never overwritten. */
let adminLiveTimer = null;
let adminLiveBound = false;
let adminLiveBusy = false;

function adminRouteActive() {
  return typeof routeInfo === 'function' && routeInfo().path.split('/')[0].toLowerCase() === 'admin';
}

function adminPendingTotal() {
  return state.requests.filter(r => r.status === 'pending').length
    + state.riders.filter(r => r.status === 'pending').length
    + state.drivers.filter(r => r.status === 'pending').length;
}

function adminInputFocused() {
  const a = document.activeElement;
  const panel = $('#adminPanel');
  if (!a || !panel || !panel.contains(a)) return false;
  return /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) || !!a.isContentEditable;
}

async function adminLiveRefresh(manual) {
  if (typeof isAdmin !== 'function' || !isAdmin() || !adminRouteActive()) return;
  if (!window.MMDB || !MMDB.online || typeof MMDB.refresh !== 'function') {
    if (manual) toast('Live database is not connected. Demo data stays in this browser.', 'bad');
    return;
  }
  // Do not replace state while an edit modal is open or the admin is typing:
  // modal forms hold object references from the current state arrays.
  const openDlg = $('#modal');
  if (openDlg && openDlg.open) return;
  if (!manual && adminInputFocused()) return;
  if (adminLiveBusy) return;
  adminLiveBusy = true;
  const beforeReqIds = new Set(state.requests.map(r => r.id));
  const beforePending = adminPendingTotal();
  // Manual Refresh reloads everything. The 12-second poll loads only the base
  // marketplace tables, so it stays light.
  const useFull = manual || typeof MMDB.refreshLive !== 'function';
  let refreshed = false;
  try { refreshed = await (useFull ? MMDB.refresh() : MMDB.refreshLive()); } catch (e) { refreshed = false; }
  adminLiveBusy = false;
  if (typeof isAdmin !== 'function' || !isAdmin() || !adminRouteActive()) return;
  const freshReq = state.requests.filter(r => r.status === 'pending' && !beforeReqIds.has(r.id));
  const afterPending = adminPendingTotal();
  if (freshReq.length) {
    toast('New request: ' + freshReq[0].store + (freshReq.length > 1 ? ' (+' + (freshReq.length - 1) + ' more)' : ''), 'ok');
  } else if (afterPending > beforePending) {
    toast('New pending item in the admin dashboard.', 'ok');
  } else if (manual) {
    toast(refreshed ? 'Dashboard refreshed.' : 'Refresh skipped or failed. Try again.', refreshed ? 'ok' : 'bad');
  }
  const dlg = $('#modal');
  // Auto-repaint only the core data tabs. Module tabs keep their own view
  // state (open ticket, subtab), so there we only refresh the counters.
  const autoPaintTabs = ['overview', 'requests', 'verify', 'stores', 'ops', 'people'];
  if (!adminInputFocused() && !(dlg && dlg.open) && (manual || autoPaintTabs.includes(adminTab))) paintAdmin();
  else updateAdminCounts();
}

function startAdminLive() {
  if (!adminLiveBound) {
    adminLiveBound = true;
    const kick = () => { if (document.visibilityState === 'visible' && adminRouteActive()) adminLiveRefresh(false); };
    document.addEventListener('visibilitychange', kick);
    window.addEventListener('focus', kick);
  }
  if (!adminLiveTimer) {
    adminLiveTimer = setInterval(() => {
      if (!adminRouteActive()) return;
      if (document.visibilityState && document.visibilityState !== 'visible') return;
      adminLiveRefresh(false);
    }, 12000);
  }
  adminLiveRefresh(false);
}

function paintAdmin() {
  const panel = $('#adminPanel');
  if (!panel) return;
  $$('#admTabs .tab').forEach(b => b.classList.toggle('on', b.dataset.tab === adminTab));
  panel.innerHTML = adminTab === 'overview' ? admOverview()
    : adminTab === 'requests' ? admRequests()
    : adminTab === 'verify' ? admVerify()
    : adminTab === 'stores' ? admStores()
    : adminTab === 'storefronts' ? (typeof admStorefronts === 'function' ? admStorefronts() : '<div class="panel">Storefront module unavailable.</div>')
    : adminTab === 'qrcodes' ? (typeof admQrCodes === 'function' ? admQrCodes() : '<div class="panel">QR module unavailable.</div>')
    : adminTab === 'suki' ? (typeof MMSuki === 'object' ? MMSuki.adminSuki() : '<div class="panel">Suki module unavailable.</div>')
    : adminTab === 'ops' ? admOps()
    : adminTab === 'digital' ? (typeof MMDigital === 'object' ? MMDigital.renderAdminSection() : '<div class="panel">Digital module unavailable.</div>')
    : adminTab === 'services' ? (typeof MMServices === 'object' ? MMServices.renderAdminSection('overview', { standalone: false }) : '<div class="panel">Verified Services module unavailable.</div>')
    : adminTab === 'service_categories' ? (typeof MMServices === 'object' ? MMServices.renderAdminSection('categories', { standalone: true }) : '<div class="panel">Service Categories module unavailable.</div>')
    : adminTab === 'jobs' ? (typeof MMJobs === 'object' ? MMJobs.renderAdminSection() : '<div class="panel">Post &amp; Jobs module unavailable.</div>')
    : adminTab === 'app' ? (typeof MMPwa === 'object' ? MMPwa.renderAdminAppSection() : '<div class="panel">App &amp; APK module unavailable.</div>')
    : adminTab === 'design' ? admDesign()
    : adminTab === 'reviews' ? admReviewsPhase4()
    : adminTab === 'promotions' ? admPromotionsPhase5()
    : adminTab === 'analytics' ? (typeof MMAnalytics === 'object' ? MMAnalytics.adminDashboard() : '<div class="panel">Analytics module unavailable.</div>')
    : adminTab === 'orders' ? (typeof MMOrders === 'object' ? MMOrders.adminOrders() : '<div class="panel">Orders module unavailable.</div>')
    : adminTab === 'messages' ? (typeof MMMessages === 'object' ? MMMessages.adminSection() : '<div class="panel">Messages module unavailable.</div>')
    : adminTab === 'security' ? (typeof MMSecurity === 'object' ? MMSecurity.adminSection() : '<div class="panel">Security module unavailable.</div>')
    : admPeople();
  updateAdminCounts();
  if (adminTab === 'design') attachDesignForm();
}

/* ---------- overview ---------- */
function admOverview() {
  const live = liveStores();
  const pending = state.requests.filter(r => r.status === 'pending');
  const reviews = state.stores.reduce((a, s) => a + (s.reviews ? s.reviews.length : 0), 0);
  const pendingRiders = state.riders.filter(r => r.status === 'pending').length;
  const pendingDrivers = state.drivers.filter(r => r.status === 'pending').length;
  const cheapestStore = live.slice().sort((a, b) => (cheapest(a)?.at(1) ?? 1e9) - (cheapest(b)?.at(1) ?? 1e9))[0];
  return `
    <div class="stats">
      <div class="statbox"><b>${live.length}</b><small>live stores</small></div>
      <div class="statbox"><b>${pending.length}</b><small>pending requests</small></div>
      <div class="statbox"><b>${state.users.length}</b><small>accounts</small></div>
      <div class="statbox"><b>${reviews}</b><small>reviews</small></div>
      <div class="statbox"><b>${pendingRiders + pendingDrivers}</b><small>rider &amp; driver applicants</small></div>
      <div class="statbox"><b>${peso(state.site.price)}</b><small>store / month</small></div>
      <div class="statbox"><b>${peso(state.site.riderPrice)}</b><small>rider &amp; Sakay / month</small></div>
    </div>
    <div class="admin-grid">
      <div class="panel">
        <h2>Requests to review</h2>
        <div class="admin-list">
          ${pending.length ? pending.map(r => `<div class="admin-item">
            <span class="thumb">${catOf(r.cat).ico}</span>
            <div class="info"><b>${esc(r.store)}</b>
              <p>${esc(r.owner)} · ${esc(r.town)} · ${esc(catOf(r.cat).name)}</p></div>
            <div class="acts">
              <button class="btn sm ok" data-adm="approve" data-id="${r.id}">Approve</button>
              <button class="btn sm line" data-adm="editreq" data-id="${r.id}">Edit</button>
            </div>
          </div>`).join('') : '<p style="color:var(--muted)">No pending request. Good job.</p>'}
        </div>
        <button class="btn sm line" data-tab-go="requests" style="margin-top:12px">Open all requests</button>
      </div>
      <div class="panel">
        <h2>Quick actions</h2>
        <p style="color:var(--muted);margin-top:0">Common admin work.</p>
        <div class="split-actions">
          <button class="btn sm" data-adm="newstore">Add a store</button>
          <button class="btn sm sun" type="button" data-sell="1">Create my own storefront (₱0)</button>
          <a class="btn sm line" href="#/seller">Seller portal</a>
          <a class="btn sm line" href="#/rider">Rider portal</a>
          <a class="btn sm line" href="#/drive">Sakay driver portal</a>
          <a class="btn sm line" href="#/digital/seller">Digital seller studio</a>
          <a class="btn sm line" href="#/services/provider">Services provider</a>
          <a class="btn sm line" href="#/jobs/employer/new">Post a job (₱0)</a>
          <a class="btn sm line" href="#/jobs/post-ad">Post an ad (₱0)</a>
          <a class="btn sm line" href="#/storefronts">Storefronts</a>
          <a class="btn sm line" href="#/messages">Messages</a>
          <button class="btn sm sun" data-tab-go="digital">Digital Products Portal</button>
          <button class="btn sm sun" data-tab-go="services">Verified Services Portal</button>
          <button class="btn sm line" data-tab-go="service_categories">Manage Service Categories</button>
          <button class="btn sm sun" data-tab-go="jobs">Post &amp; Jobs Portal</button>
          <button class="btn sm line" data-tab-go="app">App &amp; APK</button>
          <button class="btn sm line" data-tab-go="design">Change site photos</button>
          <button class="btn sm line" data-tab-go="stores">Edit stores</button>
        </div>
        <h3 style="margin-top:18px;font-size:15px">Lowest price today</h3>
        ${cheapestStore && cheapest(cheapestStore)
          ? `<div class="mini"><span class="thumb">${catOf(cheapestStore.cat).ico}</span>
              <div><b>${esc(cheapest(cheapestStore)[0])}</b>
              <small>${esc(cheapestStore.name)} · ${esc(cheapestStore.town)}</small></div>
              <div class="spacer"><b>${peso(cheapest(cheapestStore)[1])}</b></div></div>`
          : '<p style="color:var(--muted)">No product yet.</p>'}
      </div>
    </div>`;
}

/* ---------- requests ---------- */
function admRequests() {
  const order = { pending: 0, approved: 1, declined: 2 };
  const list = state.requests.slice().sort((a, b) => (order[a.status] - order[b.status]) || a.date.localeCompare(b.date));
  return `<div class="panel">
    <h2>Store requests</h2>
    <p class="hint">Approve puts the store online. Edit lets you change the details first. Decline keeps the request in the list with a reason.</p>
    <div class="admin-list">
      ${list.length ? list.map(r => `<div class="admin-item">
        <span class="thumb">${catOf(r.cat).ico}</span>
        <div class="info">
          <b>${esc(r.store)}</b> <span class="badge ${esc(r.status)}">${esc(r.status)}</span>
          <p>${esc(r.owner)} · ${esc(r.email)} · ${esc(r.phone)}</p>
          <p>${esc(catOf(r.cat).name)} · ${esc(r.barangay)}, ${esc(r.town)} · sent ${esc(r.date)}</p>
          ${r.reason ? `<p>Reason: ${esc(r.reason)}</p>` : ''}
        </div>
        <div class="acts">
          ${r.status !== 'approved' ? `<button class="btn sm ok" data-adm="approve" data-id="${r.id}">Approve</button>` : ''}
          <button class="btn sm line" data-adm="editreq" data-id="${r.id}">Edit</button>
          ${r.status === 'pending' ? `<button class="btn sm bad" data-adm="decline" data-id="${r.id}">Decline</button>` : ''}
          ${r.status !== 'pending' ? `<button class="btn sm line" data-adm="delreq" data-id="${r.id}">Delete</button>` : ''}
        </div>
      </div>`).join('') : '<p style="color:var(--muted)">No requests yet.</p>'}
    </div>
    ${appSection('Rider applications', state.riders, 'rider')}
    ${appSection('Sakay driver applications', state.drivers, 'driver')}
  </div>`;
}

function appSection(title, list, kind) {
  const veh = kind === 'rider' ? 'Motorcycle delivery' : 'Sakay driver';
  return `<div class="panel" style="margin-top:14px">
    <h2>${esc(title)}</h2>
    <p class="hint">Approved accounts can take ${kind === 'rider' ? 'delivery jobs' : 'ride bookings'} at once.</p>
    <div class="admin-list">
      ${list.length ? list.map(a => `<div class="admin-item">
        <span class="thumb">${kind === 'rider' ? '🛵' : vehOf(a.vehicle).ico}</span>
        <div class="info">
          <b>${esc(a.name)}</b> <span class="badge ${a.status}">${esc(a.status)}</span> ${verifyStatusBadge(a)}
          <p>${esc(a.email)} · ${esc(a.phone)}</p>
          <p>${esc(a.town)} · ${esc(kind === 'rider' ? a.vehicle : vehOf(a.vehicle).name)} · ${esc(a.plate)} · joined ${esc(a.joined)}</p>
          ${a.reason ? `<p>Reason: ${esc(a.reason)}</p>` : ''}
        </div>
        <div class="acts">
          ${a.status !== 'approved' ? `<button class="btn sm ok" data-adm="approveapp" data-kind="${kind}" data-email="${esc(a.email)}">Approve</button>` : ''}
          ${a.status !== 'declined' ? `<button class="btn sm bad" data-adm="declineapp" data-kind="${kind}" data-email="${esc(a.email)}">Decline</button>` : ''}
          <button class="btn sm line" data-adm="editapp" data-kind="${kind}" data-email="${esc(a.email)}">Edit</button>
          <button class="btn sm line" data-adm="delapp" data-kind="${kind}" data-email="${esc(a.email)}">Delete</button>
        </div>
      </div>`).join('') : '<p style="color:var(--muted)">No application yet.</p>'}
    </div>
  </div>`;
}

/* ---------- verification ---------- */
function pendingVerifyCount() {
  return state.stores.filter(s => verifyOf(s).status === 'pending').length
    + state.riders.filter(r => verifyOf(r).status === 'pending').length
    + state.drivers.filter(r => verifyOf(r).status === 'pending').length;
}

function admVerify() {
  const rank = st => (st === 'pending' ? 0 : st === 'approved' ? 1 : st === 'rejected' ? 2 : 3);
  const stores = state.stores.slice().sort((a, b) => rank(verifyOf(a).status) - rank(verifyOf(b).status));
  const riders = state.riders.slice().sort((a, b) => rank(verifyOf(a).status) - rank(verifyOf(b).status));
  const drivers = state.drivers.slice().sort((a, b) => rank(verifyOf(a).status) - rank(verifyOf(b).status));
  return `<div class="panel">
    <h2>Verification centre</h2>
    <p class="hint">The owner of the platform gives the ✔ badge. A store or rider with a badge has a complete file, and you checked it. Pending files show first.</p>
    <div class="vbar" style="margin:10px 0 4px"><i style="width:${Math.min(100, pendingVerifyCount() * 12)}%"></i></div>
    <p class="vhint">${pendingVerifyCount()} file set${pendingVerifyCount() === 1 ? '' : 's'} waiting for you</p>
  </div>
  <div class="panel">
    <h2>Stores</h2>
    <div class="admin-list">
      ${stores.map(s => adminVerifyList('store', s, `${catOf(s.cat).name} · ${s.barangay}, ${s.town}${s.ownerEmail ? ' · ' + s.ownerEmail : ' · no owner account'}`)).join('')}
    </div>
  </div>
  <div class="panel">
    <h2>Riders (COM Rider)</h2>
    <div class="admin-list">
      ${riders.map(r => adminVerifyList('rider', r, `${r.town} · ${r.vehicle} · ${r.plate} · ${r.email}`)).join('') || '<p style="color:var(--muted)">No rider yet.</p>'}
    </div>
  </div>
  <div class="panel">
    <h2>Sakay drivers</h2>
    <div class="admin-list">
      ${drivers.map(r => adminVerifyList('driver', r, `${r.town} · ${vehOf(r.vehicle).name} · ${r.plate} · ${r.email}`)).join('') || '<p style="color:var(--muted)">No driver yet.</p>'}
    </div>
  </div>`;
}

/* ---------- stores ---------- */
function admStores() {
  return `<div class="panel">
    <div class="block-head row" style="margin-bottom:12px">
      <div><h2 style="margin:0">Stores</h2><p>Edit details, photos, prices, or hide a store.</p></div>
      <div style="display:flex;gap:6px;flex-wrap:wrap">
        <button class="btn sm sun" type="button" data-sell="1">Create my own storefront (₱0)</button>
        <button class="btn sm" data-adm="newstore">Add a store</button>
      </div>
    </div>
    <div class="admin-list">
      ${state.stores.map(s => {
        const photo = safeCssUrl(s.photo);
        return `<div class="admin-item">
        <span class="thumb" ${photo ? `style="background-image:url('${esc(photo)}')"` : ''}>${photo ? '' : catOf(s.cat).ico}</span>
        <div class="info">
          <b>${esc(s.name)}</b> ${verifyBadge(s)}
          <span class="badge ${s.hidden ? 'hidden' : 'live'}">${s.hidden ? 'hidden' : 'live'}</span>
          ${s.featured ? '<span class="badge approved">featured</span>' : ''}
          <p>${esc(catOf(s.cat).name)} · ${esc(s.barangay)}, ${esc(s.town)} · ${storeRating(s).toFixed(1)}★</p>
          <p>${s.phone ? '📞 ' + esc(s.phone) : '📞 no contact number yet'}</p>
          <p>${(s.products || []).length} products${cheapest(s) ? ' · from ' + peso(cheapest(s)[1]) : ''}</p>
        </div>
        <div class="acts">
          <button class="btn sm" data-adm="editstore" data-id="${s.id}">Edit</button>
          <button class="btn sm line" data-admproducts="${s.id}">Products</button>
          <button class="btn sm line" data-adm="togglefeature" data-id="${s.id}">${s.featured ? 'Unfeature' : 'Feature'}</button>
          <button class="btn sm line" data-adm="togglehide" data-id="${s.id}">${s.hidden ? 'Show' : 'Hide'}</button>
          <button class="btn sm ${isVerified(s) ? 'line' : 'ok'}" data-vbadge="${isVerified(s) ? 'off' : 'on'}" data-kind="store" data-key="${s.id}">${isVerified(s) ? 'Remove badge' : 'Give badge'}</button>
          <button class="btn sm bad" data-adm="delstore" data-id="${s.id}">Delete</button>
        </div>
      </div>`;
      }).join('')}
    </div>
  </div>`;
}

/* ---------- deliveries and rides ---------- */
function admOps() {
  const ds = state.deliveries.slice().reverse();
  const rs = state.rides.slice().reverse();
  const riderName = e => (state.riders.find(r => normEmail(r.email) === normEmail(e)) || {}).name || '—';
  const driverName = e => (state.drivers.find(r => normEmail(r.email) === normEmail(e)) || {}).name || '—';
  return `<div class="panel">
    <h2>COM Rider deliveries</h2>
    <p class="hint">Any order that needs a rider. The buyer sees the same status.</p>
    ${ds.length ? `<table class="table"><thead><tr><th>Store</th><th>Buyer</th><th>Drop-off</th><th>Total</th><th>Rider</th><th>Status</th><th></th></tr></thead>
      <tbody>${ds.map(d => `<tr>
        <td>${esc(d.storeName)}</td><td>${esc(d.buyerName)}</td><td>${esc(d.address)}, ${esc(d.town)}</td>
        <td>${peso(d.total + d.fee)}</td><td>${esc(riderName(d.riderEmail))}</td>
        <td><span class="badge ${d.status === 'delivered' ? 'approved' : 'pending'}">${esc(STATUS_LABEL[d.status] || d.status)}</span></td>
        <td><button class="btn sm line" data-adm="editdelivery" data-id="${esc(d.id)}">Edit</button></td>
      </tr>`).join('')}</tbody></table>` : '<p style="color:var(--muted)">No delivery yet.</p>'}
  </div>
  <div class="panel">
    <h2>COM Sakay rides</h2>
    ${rs.length ? `<table class="table"><thead><tr><th>Route</th><th>Buyer</th><th>Vehicle</th><th>Fare</th><th>Driver</th><th>Status</th><th></th></tr></thead>
      <tbody>${rs.map(r => `<tr>
        <td>${esc(r.from)} → ${esc(r.to)}</td><td>${esc(r.buyerName)}</td>
        <td>${esc(vehOf(r.vehicle).name)}</td><td>${peso(r.fare)}</td>
        <td>${esc(driverName(r.driverEmail))}</td>
        <td><span class="badge ${r.status === 'done' ? 'approved' : 'pending'}">${esc(RIDE_LABEL[r.status] || r.status)}</span></td>
        <td><button class="btn sm line" data-adm="editride" data-id="${esc(r.id)}">Edit</button></td>
      </tr>`).join('')}</tbody></table>` : '<p style="color:var(--muted)">No ride yet.</p>'}
  </div>`;
}

/* ---------- design ---------- */
function admDesign() {
  const s = state.site;
  // Hero photos that the admin uploaded. The stock photos have their own picker.
  const uploadedHeroes = (s.heroPhotos || []).filter(src => !PHOTOS.some(p => p.src === src));
  return `<form id="designForm">
    <div class="admin-grid">
      <div class="panel">
        <h2>Home page words</h2>
        <p class="hint">These lines show on the home page and in the promo bar.</p>
        <label class="field"><span>Small badge</span><input name="badge" value="${esc(s.badge)}"></label>
        <div class="grid2">
          <label class="field"><span>Headline (white part)</span><input name="headline" value="${esc(s.headline)}"></label>
          <label class="field"><span>Headline (gold part)</span><input name="headline2" value="${esc(s.headline2)}"></label>
        </div>
        <label class="field"><span>Short description</span><textarea name="sub">${esc(s.sub)}</textarea></label>
        <label class="field"><span>Promo bar text</span><input name="promo" value="${esc(s.promo)}"></label>
        <label class="field"><span><input type="checkbox" name="promoOn" style="width:auto" ${s.promoOn ? 'checked' : ''}> Show the promo bar</span></label>
        <div class="grid2">
          <label class="field"><span>Store or stall price (₱ / month)</span><input name="price" type="number" min="0" value="${esc(s.price)}"></label>
          <label class="field"><span>Rider &amp; COM Sakay price (₱ / month)</span><input name="riderPrice" type="number" min="0" value="${esc(s.riderPrice)}"></label>
        </div>
        <label class="field"><span>GCash number</span><input name="gcash" value="${esc(s.gcash)}"></label>
      </div>

      <div class="panel">
        <h2>Look and feel</h2>
        <label class="field"><span>Brand color</span>
          <input name="accent" type="color" value="${esc(s.accent)}" style="height:44px;padding:4px"></label>
        <label class="field"><span>Deal text</span><input name="dealText" value="${esc(s.dealText)}"></label>
        <div class="grid2">
          <label class="field"><span>Deal price (₱)</span><input name="dealPrice" type="number" min="0" value="${esc(s.dealPrice)}"></label>
          <label class="field"><span>Old price (₱)</span><input name="dealOld" type="number" min="0" value="${esc(s.dealOld)}"></label>
        </div>
        <p class="field" style="font-weight:600;font-size:12.5px;margin-bottom:4px">Hero photos (up to 3 rotate)</p>
        <div class="photo-grid">
          ${PHOTOS.map(p => `<button type="button" class="photo ${s.heroPhotos.includes(p.src) ? 'on' : ''}" data-photo-hero="${p.src}">
            <img src="${p.src}" alt="${esc(p.label)}"><span>${esc(p.label)}</span></button>`).join('')}
        </div>
        ${uploadedHeroes.length ? `<p class="field" style="font-weight:600;font-size:12.5px;margin-bottom:4px">My uploaded hero photos</p>
        <div class="photo-grid">
          ${uploadedHeroes.map(src => `<div class="photo on">
            <img src="${esc(src)}" alt="Uploaded hero photo">
            <button type="button" class="btn sm bad" data-drophero="${esc(src)}" style="width:100%;border-radius:0">Remove</button>
          </div>`).join('')}
        </div>` : ''}
        <button type="button" class="btn sm line" data-upload="hero">📷 Upload my own hero photo</button>
        <p class="formnote">Tap a photo to add or remove it from the hero. An uploaded photo is added to the rotation. Three is the limit.</p>
      </div>
    </div>
    <div class="modal-actions" style="justify-content:flex-start">
      <button class="btn" type="submit">Save design</button>
      <button class="btn line" type="button" data-adm="resetall">Reset demo data</button>
    </div>
  </form>`;
}

function attachDesignForm() {
  const form = $('#designForm');
  if (!form) return;
  $$('[data-drophero]', form).forEach(btn => btn.addEventListener('click', () => {
    const src = btn.dataset.drophero;
    state.site.heroPhotos = (state.site.heroPhotos || []).filter(x => x !== src);
    save();
    dropImage(src);
    paintAdmin();
    toast('Hero photo removed.');
  }));
  $$('[data-photo-hero]', form).forEach(btn => {
    btn.addEventListener('click', () => {
      const src = btn.dataset.photoHero;
      const list = state.site.heroPhotos;
      const i = list.indexOf(src);
      if (i >= 0) list.splice(i, 1);
      else {
        if (list.length >= 3) { toast('Three hero photos is the limit. Remove one first.', 'bad'); return; }
        list.push(src);
      }
      save();
      btn.classList.toggle('on');
    });
  });
  form.addEventListener('submit', e => {
    e.preventDefault();
    const fd = new FormData(form);
    const s = state.site;
    s.badge = String(fd.get('badge') || '').trim();
    s.headline = String(fd.get('headline') || '').trim();
    s.headline2 = String(fd.get('headline2') || '').trim();
    s.sub = String(fd.get('sub') || '').trim();
    s.promo = String(fd.get('promo') || '').trim();
    s.promoOn = !!fd.get('promoOn');
    s.price = Number(fd.get('price')) || 0;
    s.riderPrice = Number(fd.get('riderPrice')) || 0;
    s.gcash = String(fd.get('gcash') || '').trim();
    s.accent = String(fd.get('accent') || '#b0202f');
    s.dealText = String(fd.get('dealText') || '').trim();
    s.dealPrice = Number(fd.get('dealPrice')) || 0;
    s.dealOld = Number(fd.get('dealOld')) || 0;
    if (!s.heroPhotos.length) s.heroPhotos = [IMGS.moriones];
    save();
    applyAccent();
    renderHeader();
    toast('Design saved. The site is updated.', 'ok');
    paintAdmin();
  });
}

/* ---------- people ---------- */
function admPeople() {
  const allReviews = [];
  state.stores.forEach(s => (s.reviews || []).forEach((r, i) => allReviews.push({ s, r, i })));
  return `<div class="admin-grid">
    <div class="panel">
      <h2>Accounts</h2>
      <table class="table">
        <thead><tr><th>Name</th><th>Email</th><th>Role</th><th></th></tr></thead>
        <tbody>
          ${state.users.map(u => {
            const liveRole = roleOf(u);
            return `<tr>
              <td>${esc(u.name)}</td><td>${esc(u.email)}</td>
              <td><span class="badge ${liveRole === 'admin' ? 'approved' : 'pending'}">${esc(liveRole)}</span></td>
              <td>${isAdminEmail(u.email) ? '<span style="color:var(--muted);font-size:12px">owner</span>'
                : `<button class="btn sm line" data-adm="temppass" data-id="${esc(u.email)}">Set temp password</button> <button class="btn sm line" data-adm="deluser" data-id="${esc(u.email)}">Remove</button>`}</td>
            </tr>`;
          }).join('')}
        </tbody>
      </table>
      <p class="formnote">The owner account always has admin access.</p>
    </div>
    <div class="panel">
      <h2>Reviews</h2>
      <div class="admin-list">
        ${allReviews.length ? allReviews.map(({ s, r, i }) => `<div class="admin-item">
          <div class="info"><b>${esc(s.name)}</b> · ${stars(r.stars)}
            <p>${esc(r.by)}: ${esc(r.text)}</p></div>
          <div class="acts"><button class="btn sm bad" data-adm="delreview" data-store="${s.id}" data-i="${i}">Delete</button></div>
        </div>`).join('') : '<p style="color:var(--muted)">No reviews yet.</p>'}
      </div>
    </div>
  </div>`;
}

function admReviewsPhase4() {
  const pr = (state.productReviews || []).filter(r => r.status !== 'deleted');
  const sr = (state.sellerReviews || []).filter(r => r.status !== 'deleted');
  const reps = state.reviewReports || [];
  const fb = state.customerFeedback || [];
  const pendingReports = reps.filter(r => r.status === 'pending').length;
  const pendingFb = fb.filter(r => r.status === 'submitted' || r.status === 'in_review').length;
  return `<div class="admin-grid">
    <div class="panel">
      <h2>Product reviews (${pr.length})</h2>
      <div class="admin-list">
        ${pr.length ? pr.slice(0,50).map(r => `<div class="admin-item">
          <div class="info"><b>${esc(r.customerName || r.customerEmail)}</b> · ${'★'.repeat(r.stars)} · ${esc(r.productId || '')}
            <p>${esc(r.text)}</p>
            <small style="color:var(--muted)">status: ${esc(r.status)} · ${new Date(r.createdAt).toLocaleDateString()}</small>
          </div>
          <div class="acts">
            ${r.status !== 'published' ? `<button class="btn sm" data-admrev="approve" data-type="product" data-id="${esc(r.id)}">Approve</button>` : ''}
            ${r.status !== 'hidden' ? `<button class="btn sm line" data-admrev="hide" data-type="product" data-id="${esc(r.id)}">Hide</button>` : ''}
            ${r.status !== 'removed' ? `<button class="btn sm bad" data-admrev="remove" data-type="product" data-id="${esc(r.id)}">Remove</button>` : ''}
          </div>
        </div>`).join('') : '<p style="color:var(--muted)">No product reviews.</p>'}
      </div>
    </div>
    <div class="panel">
      <h2>Seller reviews (${sr.length})</h2>
      <div class="admin-list">
        ${sr.length ? sr.slice(0,50).map(r => `<div class="admin-item">
          <div class="info"><b>${esc(r.customerName || r.customerEmail)}</b> · ${'★'.repeat(r.stars)} · store ${esc(r.storeId)}
            <p>${esc(r.text)}</p>
            <small style="color:var(--muted)">status: ${esc(r.status)}</small>
          </div>
          <div class="acts">
            ${r.status !== 'published' ? `<button class="btn sm" data-admrev="approve" data-type="seller" data-id="${esc(r.id)}">Approve</button>` : ''}
            ${r.status !== 'hidden' ? `<button class="btn sm line" data-admrev="hide" data-type="seller" data-id="${esc(r.id)}">Hide</button>` : ''}
            ${r.status !== 'removed' ? `<button class="btn sm bad" data-admrev="remove" data-type="seller" data-id="${esc(r.id)}">Remove</button>` : ''}
          </div>
        </div>`).join('') : '<p style="color:var(--muted)">No seller reviews.</p>'}
      </div>
    </div>
    <div class="panel">
      <h2>Review reports (${reps.length}, ${pendingReports} pending)</h2>
      <div class="admin-list">
        ${reps.length ? reps.slice(0,50).map(r => `<div class="admin-item">
          <div class="info"><b>${esc(r.reason)}</b> · ${esc(r.reviewType)} ${esc(r.reviewId)}
            <p>${esc(r.details)}</p>
            <small style="color:var(--muted)">${esc(r.reporterEmail)} · ${esc(r.status)}</small>
          </div>
          <div class="acts">
            ${r.status === 'pending' ? `<button class="btn sm" data-admrep="resolve" data-id="${esc(r.id)}">Resolve</button>
            <button class="btn sm bad" data-admrep="dismiss" data-id="${esc(r.id)}">Dismiss</button>` : ''}
          </div>
        </div>`).join('') : '<p style="color:var(--muted)">No reports.</p>'}
      </div>
    </div>
    <div class="panel">
      <h2>Customer feedback (${fb.length}, ${pendingFb} open)</h2>
      <div class="admin-list">
        ${fb.length ? fb.slice(0,50).map(r => `<div class="admin-item">
          <div class="info"><b>${esc(r.subject || r.category)}</b> · ${esc(r.customerName || r.customerEmail)}
            <p>${esc(r.text)}</p>
            ${r.adminResponse ? `<p style="color:var(--muted)">Response: ${esc(r.adminResponse)}</p>` : ''}
            <small style="color:var(--muted)">status: ${esc(r.status)}</small>
          </div>
          <div class="acts">
            <button class="btn sm line" data-admfb="respond" data-id="${esc(r.id)}">Respond</button>
          </div>
        </div>`).join('') : '<p style="color:var(--muted)">No feedback.</p>'}
      </div>
    </div>
  </div>`;
}

function admPromotionsPhase5() {
  const promos = state.promotions || [];
  const codes = state.promoCodes || [];
  const reds = state.couponRedemptions || [];
  return `<div class="admin-grid">
    <div class="panel">
      <h2>Promotions (${promos.length})</h2>
      <div class="admin-list">
        ${promos.length ? promos.slice(0,100).map(p => `<div class="admin-item">
          <div class="info"><b>${esc(p.name)}</b> · ${esc(p.storeId)} · ${esc(p.status)}
            <p>${esc(p.description || '')}</p>
            <small style="color:var(--muted)">discount: ${p.discountType === 'percentage' ? p.discountValue + '%' : '₱' + p.discountValue} · ${new Date(p.createdAt).toLocaleDateString()}</small>
          </div>
          <div class="acts">
            ${p.status !== 'suspended' ? `<button class="btn sm bad" data-admpromo="suspend" data-id="${esc(p.id)}">Suspend</button>` : '<span class="badge">suspended</span>'}
          </div>
        </div>`).join('') : '<p style="color:var(--muted)">No promotions.</p>'}
      </div>
    </div>
    <div class="panel">
      <h2>Promo codes (${codes.length}) · Redemptions (${reds.length})</h2>
      <div class="admin-list">
        ${codes.length ? codes.slice(0,100).map(c => `<div class="admin-item">
          <div class="info"><b>${esc(c.code)}</b> · store ${esc(c.storeId)} · ${esc(c.status)}
            <small style="color:var(--muted)">used ${reds.filter(r => r.promoCodeId === c.id).length} time(s)</small>
          </div>
        </div>`).join('') : '<p style="color:var(--muted)">No promo codes.</p>'}
      </div>
    </div>
  </div>`;
}

/* ---------- store edit form ---------- */
function storeForm(s) {
  const src = s && s.photo ? s.photo : '';
  return `<div class="modal-body">
    <h3>${s ? 'Edit store' : 'Add a store'}</h3>
    <form id="storeForm" data-id="${s ? s.id : ''}">
      <div class="grid2">
        <label class="field"><span>Store name</span><input name="name" required value="${esc(s ? s.name : '')}"></label>
        <label class="field"><span>Town</span><select name="town">${TOWNS.map(t => `<option ${s && s.town === t ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>
        <label class="field"><span>Category</span><select name="cat">${CATS.map(c => `<option value="${c.key}" ${s && s.cat === c.key ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>
        <label class="field"><span>Barangay</span><input name="barangay" value="${esc(s ? s.barangay : '')}" required></label>
      </div>
      <label class="field"><span>Short line</span><input name="tagline" value="${esc(s ? s.tagline : '')}" required></label>
      <div class="grid2">
        <label class="field"><span>Contact number</span><input name="phone" value="${esc(s ? s.phone || '' : '')}" placeholder="0917 000 0000"></label>
        <div></div>
        <label class="field"><span>Opening time (PHT)</span><input type="time" name="openTime" value="${esc(normalizeHhmm(s && s.openTime, '07:00'))}"></label>
        <label class="field"><span>Closing time (PHT)</span><input type="time" name="closeTime" value="${esc(normalizeHhmm(s && s.closeTime, '19:00'))}"></label>
      </div>
      <label class="field"><span>Products — one per line, name | price</span>
        <textarea name="products" placeholder="Pork belly (1 kg) | 260">${esc((s && s.products ? s.products : []).map(p => `${p[0]} | ${p[1]}`).join('\n'))}</textarea></label>
      <p class="field" style="font-weight:600;font-size:12.5px;margin-bottom:4px">Cover photo</p>
      <input type="hidden" name="photo" id="photoInput" value="${esc(src)}">
      <button type="button" class="btn sm line" id="storePhotoUp" style="margin-bottom:8px">📷 Upload a cover photo</button>
      <div class="photo-grid">
        ${PHOTOS.map(p => `<button type="button" class="photo ${src === p.src ? 'on' : ''}" data-pick="${esc(p.src)}">
          <img src="${esc(p.src)}" alt="${esc(p.label)}"><span>${esc(p.label)}</span></button>`).join('')}
        <button type="button" class="photo ${src ? '' : 'on'}" data-pick="">
          <span style="display:grid;place-items:center;height:70px;font-size:26px">🎭</span><span>Emoji cover</span></button>
      </div>
      <div class="grid2">
        <label class="field"><span><input type="checkbox" name="featured" style="width:auto" ${s && s.featured ? 'checked' : ''}> Show in featured</span></label>
        <label class="field"><span><input type="checkbox" name="hidden" style="width:auto" ${s && s.hidden ? 'checked' : ''}> Hide from the site</span></label>
      </div>
      <div class="modal-actions">
        <button class="btn line" type="button" id="formCancel">Cancel</button>
        <button class="btn" type="submit">Save store</button>
      </div>
    </form>
  </div>`;
}

function openStoreForm(id) {
  const s = id ? state.stores.find(x => x.id === id) : null;
  openModal(storeForm(s), true);
  $$('[data-pick]').forEach(btn => btn.addEventListener('click', () => {
    $('#photoInput').value = btn.dataset.pick;
    $$('[data-pick]').forEach(b => b.classList.toggle('on', b === btn));
  }));
  $('#formCancel').addEventListener('click', closeModal);
  $('#storePhotoUp').addEventListener('click', async () => {
    const file = await pickImage('environment');
    if (!file) return;
    try {
      const data = await saveImage(file, { maxW: 1200, quality: 0.62, folder: 'covers' });
      $('#photoInput').value = data;
      $$('[data-pick]').forEach(b => b.classList.remove('on'));
      toast('Cover photo ready. Tap Save store.', 'ok');
    } catch (err) {
      toast(err.message || 'That photo could not be read.', 'bad');
    }
  });
  $('#storeForm').addEventListener('submit', e => {
    e.preventDefault();
    const f = e.target;
    const fd = new FormData(f);
    const existing = f.dataset.id ? state.stores.find(x => x.id === f.dataset.id) : null;
    const oldList = existing ? (existing.products || []) : [];
    // Keep the photo of each product that is still in the list.
    const products = String(fd.get('products') || '').split('\n').map(line => line.split('|').map(x => x.trim()))
      .filter(a => a[0]).map(a => {
        const old = oldList.find(p => String(p[0]).toLowerCase() === a[0].toLowerCase());
        return [a[0], Number(a[1]) || 0, old ? (old[2] || '') : '', old ? (old[3] || '') : '', old ? old[4] !== false : true, old ? (old[5] || '') : '', old && old[6] ? old[6] : (typeof newUuid === 'function' ? newUuid() : '')];
      });
    const data = {
      name: String(fd.get('name')).trim(),
      cat: String(fd.get('cat')),
      town: String(fd.get('town')),
      barangay: String(fd.get('barangay')).trim(),
      tagline: String(fd.get('tagline')).trim(),
      phone: String(fd.get('phone') || '').trim(),
      openTime: normalizeHhmm(fd.get('openTime'), '07:00'),
      closeTime: normalizeHhmm(fd.get('closeTime'), '19:00'),
      photo: String(fd.get('photo') || ''),
      featured: !!fd.get('featured'),
      hidden: !!fd.get('hidden'),
      products
    };
    if (existing) {
      const keepIds = new Set(products.map(p => p[6]).filter(Boolean));
      const removedIds = oldList.map(p => p[6]).filter(pid => pid && !keepIds.has(pid));
      removedIds.forEach(pid => {
        if (window.MMDB && MMDB.online && typeof MMDB.deleteProduct === 'function') MMDB.deleteProduct(pid).catch(() => {});
      });
      Object.assign(existing, data);
      toast('Store updated.', 'ok');
    }
    else {
      const created = { id: uid('s'), rating: 4.5, reviews: [], questions: [], ...data };
      if (typeof initStorefrontForStore === 'function') initStorefrontForStore(created);
      state.stores.push(created);
      toast('Store added.', 'ok');
    }
    save(); closeModal(); paintAdmin(); renderHeader();
  });
}

function openRequestEdit(id) {
  const r = state.requests.find(x => x.id === id);
  if (!r) return;
  openModal(`<div class="modal-body">
    <h3>Request details</h3>
    <p class="sub">Change anything before you approve.</p>
    <form id="reqForm" data-id="${r.id}">
      <div class="grid2">
        <label class="field"><span>Store name</span><input name="store" value="${esc(r.store)}" required></label>
        <label class="field"><span>Owner</span><input name="owner" value="${esc(r.owner)}" required></label>
        <label class="field"><span>Email</span><input name="email" value="${esc(r.email)}"></label>
        <label class="field"><span>Phone</span><input name="phone" value="${esc(r.phone)}"></label>
        <label class="field"><span>Category</span><select name="cat">${CATS.map(c => `<option value="${c.key}" ${c.key === r.cat ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>
        <label class="field"><span>Town</span><select name="town">${TOWNS.map(t => `<option ${t === r.town ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>
        <label class="field"><span>Barangay</span><input name="barangay" value="${esc(r.barangay)}"></label>
        <label class="field"><span>Status</span><select name="status">
          ${['pending', 'approved', 'declined'].map(st => `<option ${st === r.status ? 'selected' : ''}>${st}</option>`).join('')}
        </select></label>
      </div>
      <label class="field"><span>Short line</span><textarea name="tagline">${esc(r.tagline)}</textarea></label>
      <div class="modal-actions">
        <button class="btn line" type="button" id="formCancel">Cancel</button>
        <button class="btn" type="submit">Save</button>
      </div>
    </form>
  </div>`, true);
  $('#formCancel').addEventListener('click', closeModal);
  $('#reqForm').addEventListener('submit', e => {
    e.preventDefault();
    const fd = new FormData(e.target);
    Object.assign(r, {
      store: String(fd.get('store')).trim(), owner: String(fd.get('owner')).trim(),
      email: String(fd.get('email')).trim().toLowerCase(), phone: String(fd.get('phone')).trim(),
      cat: String(fd.get('cat')), town: String(fd.get('town')),
      barangay: String(fd.get('barangay')).trim(), status: String(fd.get('status')),
      tagline: String(fd.get('tagline')).trim()
    });
    save(); closeModal(); paintAdmin();
    toast('Request saved.', 'ok');
  });
}

function approveRequest(id) {
  const r = state.requests.find(x => x.id === id);
  if (!r) return;
  const exists = state.stores.some(s => s.name.toLowerCase() === r.store.toLowerCase());
  if (!exists) {
    const created = {
      id: uid('s'), name: r.store, cat: r.cat, town: r.town, barangay: r.barangay,
      tagline: r.tagline, phone: r.phone || '', photo: '', photos: [], featured: false, hidden: false, paused: false,
      openTime: '07:00', closeTime: '19:00',
      rating: 5, ownerEmail: String(r.email || '').trim().toLowerCase(), verified: false,
      verify: { status: 'none', docs: {} }, products: [], reviews: [], questions: []
    };
    if (typeof initStorefrontForStore === 'function') initStorefrontForStore(created);
    state.stores.push(created);
  } else if (r.phone) {
    const store = state.stores.find(s => s.name.toLowerCase() === r.store.toLowerCase());
    if (store && !store.phone) store.phone = r.phone;
  }
  r.status = 'approved';
  save();
  paintAdmin(); renderHeader();
  toast(`${r.store} is now live.`, 'ok');
}

function openDeclineNoteModal(title, placeholder, onConfirm) {
  openModal(`<div class="modal-body">
    <h3>${esc(title)}</h3>
    <p class="sub">Optional note shown to the applicant.</p>
    <form id="admDeclineForm">
      <label class="field"><span>Reason (optional)</span><textarea name="reason" rows="3" maxlength="300" placeholder="${esc(placeholder || 'Optional note')}"></textarea></label>
      <div class="modal-actions">
        <button class="btn line" type="button" id="admDecCancel">Cancel</button>
        <button class="btn bad" type="submit">Decline</button>
      </div>
    </form>
  </div>`);
  $('#admDecCancel')?.addEventListener('click', closeModal);
  $('#admDeclineForm')?.addEventListener('submit', e => {
    e.preventDefault();
    const reason = String(new FormData(e.target).get('reason') || '').trim();
    closeModal();
    onConfirm(reason);
  });
}

function declineRequest(id) {
  const r = state.requests.find(x => x.id === id);
  if (!r) return;
  openDeclineNoteModal('Decline Storefront Request', 'Please complete the store details.', reason => {
    r.status = 'declined';
    r.reason = reason || 'Declined by administrator.';
    save(); paintAdmin();
    toast('Request declined.');
  });
}

/* ---------- temporary password (recovery fallback) ---------- */
function openTempPasswordModal(email) {
  const target = String(email || '').trim().toLowerCase();
  if (!target) return;
  const own = state.stores.filter(s => normEmail(s.ownerEmail) === target).map(s => s.name);
  const who = own.length ? ` (owner of ${own.join(', ')})` : '';
  openConfirmModal('Set a temporary password?', `Set a temporary password for ${target}${who}? The old password stops working. Give the temporary password to the account owner. If there is no account yet for this email, one is created.`, async () => {
    if (typeof MMDigital !== 'object' || typeof MMDigital.adminSetTempPassword !== 'function') {
      toast('Password reset is not available right now.', 'bad');
      return;
    }
    toast('Setting the temporary password…');
    try {
      const out = await MMDigital.adminSetTempPassword(target);
      if (!out || !out.tempPassword) { toast('Could not set the temporary password.', 'bad'); return; }
      showTempPasswordResult(out.email || target, out.tempPassword, !!out.created);
    } catch (err) {
      toast((err && err.message) || 'Could not set the temporary password.', 'bad');
    }
  }, 'Set password');
}

function showTempPasswordResult(email, tempPassword, created) {
  openModal(`<div class="modal-body">
    <h3>Temporary password ready</h3>
    <p class="sub">${created ? 'The account was created for ' : 'A new temporary password is ready for '}<b>${esc(email)}</b>. Give this password to the account owner. They sign in with this email and this password.</p>
    <div class="product"><span>Temporary password</span><b id="tempPassValue" style="font-family:monospace;font-size:16px;letter-spacing:.5px">${esc(tempPassword)}</b></div>
    <p class="formnote">Ask them to open Account → Change password after they sign in, and set their own password. This password is shown only now.</p>
    <div class="modal-actions">
      <button class="btn line" type="button" id="tempPassCopy">Copy password</button>
      <button class="btn" type="button" id="tempPassClose">Done</button>
    </div>
  </div>`);
  $('#tempPassCopy')?.addEventListener('click', async () => {
    try {
      if (typeof copyText === 'function') await copyText(tempPassword);
      else if (navigator.clipboard) await navigator.clipboard.writeText(tempPassword);
      toast('Password copied.', 'ok');
    } catch (e) { toast('Copy it by hand, please.', 'bad'); }
  });
  $('#tempPassClose')?.addEventListener('click', closeModal);
}

/* ---------- admin edit forms ---------- */
function openAppEdit(kind, email) {
  const list = kind === 'driver' ? state.drivers : state.riders;
  const rec = list.find(r => normEmail(r.email) === normEmail(email));
  if (!rec) return;
  const curVeh = kind === 'driver' ? vehOf(rec.vehicle).key : rec.vehicle;
  const vehField = kind === 'driver'
    ? `<label class="field"><span>Vehicle</span><select name="vehicle">${VEHICLES.map(v => `<option value="${v.key}" ${v.key === curVeh ? 'selected' : ''}>${esc(v.name)}</option>`).join('')}</select></label>`
    : `<label class="field"><span>Vehicle</span><select name="vehicle">${['Motorcycle', 'Tricycle', 'Bicycle'].map(v => `<option ${v === curVeh ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></label>`;
  openModal(`<div class="modal-body">
    <h3>Edit ${kind === 'driver' ? 'Sakay driver' : 'rider'} application</h3>
    <p class="sub">As admin you can change any detail or status.</p>
    <form id="admAppForm">
      <div class="grid2">
        <label class="field"><span>Full name</span><input name="name" value="${esc(rec.name || '')}" required></label>
        <label class="field"><span>Mobile number</span><input name="phone" value="${esc(rec.phone || '')}"></label>
        <label class="field"><span>Town</span><select name="town">${TOWNS.map(t => `<option ${t === rec.town ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>
        ${vehField}
        <label class="field"><span>Plate number</span><input name="plate" value="${esc(rec.plate || '')}"></label>
        <label class="field"><span>Status</span><select name="status">
          ${['pending', 'approved', 'declined'].map(st => `<option ${st === rec.status ? 'selected' : ''}>${st}</option>`).join('')}
        </select></label>
      </div>
      <label class="field"><span>Reason / note (optional)</span><textarea name="reason" rows="2" maxlength="300">${esc(rec.reason || '')}</textarea></label>
      <div class="modal-actions">
        <button class="btn line" type="button" id="admAppCancel">Cancel</button>
        <button class="btn" type="submit">Save application</button>
      </div>
    </form>
  </div>`, true);
  $('#admAppCancel')?.addEventListener('click', closeModal);
  $('#admAppForm')?.addEventListener('submit', e => {
    e.preventDefault();
    const fd = new FormData(e.target);
    Object.assign(rec, {
      name: String(fd.get('name') || '').trim() || rec.name,
      phone: String(fd.get('phone') || '').trim(),
      town: String(fd.get('town') || rec.town),
      vehicle: String(fd.get('vehicle') || rec.vehicle),
      plate: String(fd.get('plate') || '').trim(),
      status: String(fd.get('status') || rec.status),
      reason: String(fd.get('reason') || '').trim()
    });
    if (rec.status === 'approved') rec.reason = '';
    save(); closeModal(); paintAdmin();
    toast('Application saved.', 'ok');
  });
}

function openDeliveryEdit(id) {
  const d = state.deliveries.find(x => x.id === id);
  if (!d) return;
  const statuses = ['requested', 'accepted', 'picked', 'delivered'];
  const orderMap = { requested: 'placed', accepted: 'confirmed', picked: 'out_for_delivery', delivered: 'completed' };
  openModal(`<div class="modal-body">
    <h3>Edit delivery order</h3>
    <p class="sub">Change the buyer details, amount or status.</p>
    <form id="admDelForm">
      <div class="grid2">
        <label class="field"><span>Buyer name</span><input name="buyerName" value="${esc(d.buyerName || '')}" required></label>
        <label class="field"><span>Phone</span><input name="phone" value="${esc(d.phone || '')}"></label>
        <label class="field"><span>Town</span><select name="town">${TOWNS.map(t => `<option ${t === d.town ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>
        <label class="field"><span>Status</span><select name="status">${statuses.map(st => `<option value="${st}" ${st === d.status ? 'selected' : ''}>${esc(STATUS_LABEL[st] || st)}</option>`).join('')}</select></label>
        <label class="field"><span>Delivery fee (₱)</span><input name="fee" type="number" min="0" value="${Number(d.fee) || 0}"></label>
        <label class="field"><span>Order total (₱)</span><input name="total" type="number" min="0" value="${Number(d.total) || 0}"></label>
      </div>
      <label class="field"><span>Drop-off address</span><input name="address" value="${esc(d.address || '')}"></label>
      <label class="field"><span>Note for the rider</span><textarea name="note" rows="2" maxlength="300">${esc(d.note || '')}</textarea></label>
      <div class="modal-actions">
        <button class="btn line" type="button" id="admDelCancel">Cancel</button>
        <button class="btn" type="submit">Save delivery</button>
      </div>
    </form>
  </div>`, true);
  $('#admDelCancel')?.addEventListener('click', closeModal);
  $('#admDelForm')?.addEventListener('submit', e => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const status = String(fd.get('status') || d.status);
    Object.assign(d, {
      buyerName: String(fd.get('buyerName') || '').trim() || d.buyerName,
      phone: String(fd.get('phone') || '').trim(),
      town: String(fd.get('town') || d.town),
      address: String(fd.get('address') || '').trim(),
      note: String(fd.get('note') || '').trim(),
      fee: Math.max(0, Number(fd.get('fee')) || 0),
      total: Math.max(0, Number(fd.get('total')) || 0),
      status,
      orderStatus: orderMap[status] || d.orderStatus || 'placed',
      updatedAt: new Date().toISOString()
    });
    save(); closeModal(); paintAdmin();
    toast('Delivery saved.', 'ok');
  });
}

function openRideEdit(id) {
  const r = state.rides.find(x => x.id === id);
  if (!r) return;
  const statuses = ['requested', 'accepted', 'ongoing', 'done'];
  const drivers = state.drivers || [];
  openModal(`<div class="modal-body">
    <h3>Edit ride booking</h3>
    <p class="sub">Change the booking details, driver or status.</p>
    <form id="admRideForm">
      <div class="grid2">
        <label class="field"><span>Buyer name</span><input name="buyerName" value="${esc(r.buyerName || '')}" required></label>
        <label class="field"><span>Phone</span><input name="phone" value="${esc(r.phone || '')}"></label>
        <label class="field"><span>From</span><select name="from">${TOWNS.map(t => `<option ${t === r.from ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>
        <label class="field"><span>To</span><select name="to">${TOWNS.map(t => `<option ${t === r.to ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>
        <label class="field"><span>Vehicle</span><select name="vehicle">${VEHICLES.map(v => `<option value="${v.key}" ${v.key === r.vehicle ? 'selected' : ''}>${esc(v.name)}</option>`).join('')}</select></label>
        <label class="field"><span>Fare (₱)</span><input name="fare" type="number" min="0" value="${Number(r.fare) || 0}"></label>
        <label class="field"><span>Status</span><select name="status">${statuses.map(st => `<option value="${st}" ${st === r.status ? 'selected' : ''}>${esc(RIDE_LABEL[st] || st)}</option>`).join('')}</select></label>
        <label class="field"><span>Driver</span><select name="driverEmail"><option value="">— unassigned —</option>${drivers.map(dr => `<option value="${esc(dr.email)}" ${normEmail(dr.email) === normEmail(r.driverEmail) ? 'selected' : ''}>${esc(dr.name)} (${esc(dr.email)})</option>`).join('')}</select></label>
      </div>
      <div class="modal-actions">
        <button class="btn line" type="button" id="admRideCancel">Cancel</button>
        <button class="btn" type="submit">Save ride</button>
      </div>
    </form>
  </div>`, true);
  $('#admRideCancel')?.addEventListener('click', closeModal);
  $('#admRideForm')?.addEventListener('submit', e => {
    e.preventDefault();
    const fd = new FormData(e.target);
    Object.assign(r, {
      buyerName: String(fd.get('buyerName') || '').trim() || r.buyerName,
      phone: String(fd.get('phone') || '').trim(),
      from: String(fd.get('from') || r.from),
      to: String(fd.get('to') || r.to),
      vehicle: String(fd.get('vehicle') || r.vehicle),
      fare: Math.max(0, Number(fd.get('fare')) || 0),
      status: String(fd.get('status') || r.status),
      driverEmail: String(fd.get('driverEmail') || '').trim()
    });
    save(); closeModal(); paintAdmin();
    toast('Ride saved.', 'ok');
  });
}

/* ---------- admin events ---------- */
document.addEventListener('click', e => {
  const refreshBtn = e.target.closest('[data-admrefresh]');
  if (refreshBtn) {
    e.preventDefault();
    adminLiveRefresh(true);
    return;
  }
  const tabBtn = e.target.closest('[data-tab]');
  if (tabBtn && $('#adminPanel')) {
    e.preventDefault();
    adminTab = tabBtn.dataset.tab;
    paintAdmin();
    return;
  }
  const tabGo = e.target.closest('[data-tab-go]');
  if (tabGo && $('#adminPanel')) { adminTab = tabGo.dataset.tabGo; paintAdmin(); return; }

  if (!isAdmin() || !e.target.closest('#adminPanel')) return;
  const btn = e.target.closest('[data-adm]');
  if (!btn) return;
  const id = btn.dataset.id;
  const act = btn.dataset.adm;

  if (act === 'approve') approveRequest(id);
  else if (act === 'decline') declineRequest(id);
  else if (act === 'editreq') openRequestEdit(id);
  else if (act === 'editapp') openAppEdit(btn.dataset.kind, btn.dataset.email);
  else if (act === 'editdelivery') openDeliveryEdit(id);
  else if (act === 'editride') openRideEdit(id);
  else if (act === 'delreq') {
    openConfirmModal('Delete request?', 'Remove this storefront request permanently?', () => {
      state.requests = state.requests.filter(r => r.id !== id);
      save(); paintAdmin();
      if (window.MMDB && MMDB.online && typeof MMDB.deleteRequest === 'function') MMDB.deleteRequest(id).catch(() => {});
      toast('Request deleted.');
    }, 'Delete');
  } else if (act === 'newstore') openStoreForm();
  else if (act === 'editstore') openStoreForm(id);
  else if (act === 'togglefeature') {
    const s = state.stores.find(x => x.id === id);
    if (s) { s.featured = !s.featured; save(); paintAdmin(); }
  } else if (act === 'togglehide') {
    const s = state.stores.find(x => x.id === id);
    if (s) { s.hidden = !s.hidden; save(); paintAdmin(); }
  } else if (act === 'delstore') {
    openConfirmModal('Delete store?', 'Delete this store and all of its reviews?', () => {
      const gone = state.stores.find(s => s.id === id);
      state.stores = state.stores.filter(s => s.id !== id);
      save(); paintAdmin(); renderHeader();
      // The store is gone, so its photos must leave Storage too.
      if (gone) {
        const files = [gone.photo].concat(gone.photos || [], (gone.products || []).map(p => p[2]));
        files.forEach(url => { if (url) dropImage(url); });
      }
      MMDB.deleteDocs('store', id);
      if (typeof MMDB.deleteStore === 'function') MMDB.deleteStore(id).catch(() => {});
      toast('Store deleted.');
    }, 'Delete');
  } else if (act === 'delapp') {
    const kind = btn.dataset.kind === 'driver' ? 'driver' : 'rider';
    const email = btn.dataset.email;
    openConfirmModal('Delete application?', 'Delete this application and its verification files?', () => {
      if (kind === 'rider') state.riders = state.riders.filter(r => normEmail(r.email) !== normEmail(email));
      else state.drivers = state.drivers.filter(r => normEmail(r.email) !== normEmail(email));
      save(); paintAdmin();
      MMDB.deleteDocs(kind, email);
      if (typeof MMDB.deleteApplication === 'function') MMDB.deleteApplication(kind, email).catch(() => {});
      toast('Application deleted.');
    }, 'Delete');
  } else if (act === 'temppass') {
    openTempPasswordModal(id);
  } else if (act === 'deluser') {
    openConfirmModal('Remove account?', `Remove ${id} from the accounts list?`, () => {
      state.users = state.users.filter(u => normEmail(u.email) !== normEmail(id));
      save(); paintAdmin();
      toast('Account removed.');
    }, 'Remove');
  } else if (act === 'delreview') {
    const s = state.stores.find(x => x.id === btn.dataset.store);
    const reviewIndex = Number(btn.dataset.i);
    if (s) {
      openConfirmModal('Remove review?', 'Remove this customer review from the store?', () => {
        const goneReview = s.reviews[reviewIndex];
        s.reviews.splice(reviewIndex, 1);
        save(); paintAdmin();
        if (goneReview && window.MMDB && MMDB.online && typeof MMDB.deleteStoreReview === 'function') {
          MMDB.deleteStoreReview(s.id, goneReview).catch(() => {});
        }
        toast('Review removed.');
      }, 'Remove');
    }
  } else if (act === 'approveapp') {
    const list = btn.dataset.kind === 'rider' ? state.riders : state.drivers;
    const rec = list.find(r => normEmail(r.email) === normEmail(btn.dataset.email));
    if (rec) { rec.status = 'approved'; rec.reason = ''; save(); paintAdmin(); toast(rec.name + ' is approved.', 'ok'); }
  } else if (act === 'declineapp') {
    const list = btn.dataset.kind === 'rider' ? state.riders : state.drivers;
    const rec = list.find(r => normEmail(r.email) === normEmail(btn.dataset.email));
    if (rec) {
      openDeclineNoteModal('Decline Application', 'Please send a clearer photo of the plate number.', reason => {
        rec.status = 'declined';
        rec.reason = reason || 'Declined by administrator.';
        save(); paintAdmin();
        toast('Application declined.');
      });
    }
  } else if (act === 'resetall') {
    openConfirmModal('Reset demo data?', 'Reset all local demo stores, requests, and sign-ins?', () => {
      localStorage.removeItem(MM_KEY);
      localStorage.removeItem(MM_KEY + '_session');
      location.hash = '#/';
      location.reload();
    }, 'Reset');
  }
});
// Phase 4 admin event handlers (reviews/reports/feedback)
document.addEventListener('click', e => {
  if (!isAdmin() || !e.target.closest('#adminPanel')) return;
  const revBtn = e.target.closest('[data-admrev]');
  if (revBtn) {
    const id = revBtn.dataset.id;
    const type = revBtn.dataset.type;
    const action = revBtn.dataset.admrev;
    const coll = type === 'product' ? 'productReviews' : 'sellerReviews';
    const arr = state[coll] || [];
    const r = arr.find(x => x.id === id);
    if (!r) return;
    if (action === 'approve') r.status = 'published';
    else if (action === 'hide') r.status = 'hidden';
    else if (action === 'remove') r.status = 'removed';
    r.updatedAt = new Date().toISOString();
    state.reviewModLog = state.reviewModLog || [];
    state.reviewModLog.unshift({ id: (typeof uid === 'function' ? uid('rml') : 'rml' + Math.random().toString(36).slice(2,8)), reviewType: type, reviewId: id, moderatorEmail: (currentUser() && currentUser().email) || '', action, reason: '', createdAt: new Date().toISOString() });
    if (typeof save === 'function') save();
    if (typeof paintAdmin === 'function') paintAdmin();
    toast('Review updated.', 'ok');
    return;
  }
  const repBtn = e.target.closest('[data-admrep]');
  if (repBtn) {
    const id = repBtn.dataset.id;
    const action = repBtn.dataset.admrep;
    const r = (state.reviewReports || []).find(x => x.id === id);
    if (!r) return;
    if (action === 'resolve') { r.status = 'resolved'; r.resolvedBy = (currentUser() && currentUser().email) || ''; r.resolvedAt = new Date().toISOString(); }
    else if (action === 'dismiss') { r.status = 'dismissed'; r.resolvedBy = (currentUser() && currentUser().email) || ''; r.resolvedAt = new Date().toISOString(); }
    if (typeof save === 'function') save();
    if (typeof paintAdmin === 'function') paintAdmin();
    toast('Report updated.', 'ok');
    return;
  }
  const fbBtn = e.target.closest('[data-admfb]');
  if (fbBtn) {
    const id = fbBtn.dataset.id;
    const r = (state.customerFeedback || []).find(x => x.id === id);
    if (!r) return;
    const resp = prompt('Admin response:', r.adminResponse || '');
    if (resp === null) return;
    r.adminResponse = resp;
    r.respondedBy = (currentUser() && currentUser().email) || '';
    r.respondedAt = new Date().toISOString();
    r.status = 'responded';
    r.updatedAt = new Date().toISOString();
    if (typeof save === 'function') save();
    if (typeof paintAdmin === 'function') paintAdmin();
    toast('Feedback responded.', 'ok');
    return;
  }
  const promoBtn = e.target.closest('[data-admpromo]');
  if (promoBtn) {
    const id = promoBtn.dataset.id;
    const p = (state.promotions || []).find(x => x.id === id);
    if (!p) return;
    p.status = 'suspended';
    p.updatedAt = new Date().toISOString();
    if (typeof save === 'function') save();
    if (typeof paintAdmin === 'function') paintAdmin();
    toast('Promotion suspended.', 'ok');
    return;
  }
});
