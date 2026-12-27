// MorionMarket — seller, rider, Sakay driver and booking portals.

function portalGate(title, text, note) {
  return `<section class="block wrap"><div class="panel" style="text-align:center;max-width:520px;margin:0 auto">
    <p style="font-size:46px;margin:0">🔒</p>
    <h2>${esc(title)}</h2>
    <p style="color:var(--muted)">${esc(text)}</p>
    <button class="btn" id="portalSignin">Sign in</button>
    <p class="formnote" style="margin-top:10px">${esc(note || '')}</p>
  </div></section>`;
}

function portalDenied(title, text) {
  return `<section class="block wrap"><div class="panel" style="text-align:center;max-width:520px;margin:0 auto">
    <p style="font-size:46px;margin:0">⛔</p>
    <h2>${esc(title)}</h2>
    <p style="color:var(--muted)">${esc(text)}</p>
    <a class="btn" href="#/account">Go to my account</a>
  </div></section>`;
}

function statBox(label, value, small) {
  return `<div class="statbox"><b>${value}</b><small>${esc(label)}${small ? ' · ' + esc(small) : ''}</small></div>`;
}

// Phase 4: seller reply + report delegation
document.addEventListener('submit', e => {
  const form = e.target.closest && e.target.closest('[data-sellerreply]');
  if (!form) return;
  e.preventDefault();
  const u = currentUser();
  if (!u) return;
  const reviewId = form.dataset.sellerreply;
  const fd = new FormData(form);
  const text = String(fd.get('text') || '').trim();
  if (!text) return;
  const store = myStore();
  if (typeof MMReviews === 'object') MMReviews.replyToReview('seller', reviewId, u.email, store ? store.id : null, text);
  toast('Reply posted.', 'ok');
  render();
});
document.addEventListener('click', e => {
  const btn = e.target.closest && e.target.closest('[data-reportreview]');
  if (!btn) return;
  const u = currentUser();
  if (!u) { toast('Sign in to report.', 'bad'); return; }
  const val = btn.dataset.reportreview;
  const parts = val.split(':');
  const type = parts[0] === 'product' ? 'product' : 'seller';
  const reviewId = parts[1];
  const reason = prompt('Reason (spam/abuse/fake/inappropriate/other):', 'inappropriate');
  if (!reason) return;
  if (typeof MMReviews === 'object') MMReviews.reportReview(type, reviewId, u.email, reason, '');
  toast('Report submitted.', 'ok');
});

/* ================= SELLER ================= */
function viewSeller() {
  const u = currentUser();
  if (!u) return portalGate('Seller portal', 'Sign in with your store account to open your dashboard.', 'Not a seller yet? Send a store request from the home page.');
  const role = roleOf(u);
  const store = myStore() || (role === 'admin' ? state.stores[0] : null);
  if (!store) {
    if (role === 'admin') {
      return `<section class="block wrap"><div class="panel" style="text-align:center;max-width:560px;margin:0 auto">
        <p style="font-size:46px;margin:0">🛠️</p>
        <h2>No store yet</h2>
        <p style="color:var(--muted)">The market has no store yet. Publish an official storefront immediately for ₱0, or manage seller requests in the admin dashboard.</p>
        <div class="split-actions" style="justify-content:center">
          <button class="btn sun" type="button" data-sell="1">Publish Storefront Live (₱0)</button>
          <a class="btn line" href="#/admin">Open the admin dashboard</a>
        </div>
      </div></section>`;
    }
    // The admin may have just approved this store. Pull fresh data (throttled)
    // so an open tab opens the dashboard without a manual page reload.
    const lastTry = Number(window.__mmSellerRefreshAt || 0);
    if (window.MMDB && MMDB.online && typeof MMDB.refresh === 'function' && Date.now() - lastTry > 8000) {
      window.__mmSellerRefreshAt = Date.now();
      MMDB.refresh({ force: true }).then(ok => {
        if (ok && myStore() && routeInfo().path.split('/')[0].toLowerCase() === 'seller') render();
      }).catch(() => {});
    }
    const myReqs = state.requests.filter(r => normEmail(r.email) === normEmail(u.email));
    if (myReqs.some(r => r.status === 'approved')) {
      return `<section class="block wrap"><div class="panel" style="text-align:center;max-width:560px;margin:0 auto">
        <p style="font-size:46px;margin:0">🏪</p>
        <h2>Your store is approved</h2>
        <p style="color:var(--muted)">Your request is approved. Your store dashboard is loading. If this message stays, check again.</p>
        <div class="split-actions" style="justify-content:center">
          <button class="btn" type="button" id="sellerCheckAgain">Check again</button>
          <a class="btn line" href="#/account">Go to my account</a>
        </div>
      </div></section>`;
    }
    if (role !== 'seller') {
      return portalDenied('Seller portal', 'This portal is for approved store owners. Sign in with the same email you used in your store request. If the admin just approved your store, open this page again.');
    }
    return `<section class="block wrap"><div class="panel" style="text-align:center;max-width:560px;margin:0 auto">
      <p style="font-size:46px;margin:0">🏪</p>
      <h2>Your store is not live yet</h2>
      <p style="color:var(--muted)">The admin is still checking your request. You can add your details in the request form.</p>
      <button class="btn" data-sell="1">Send or update request</button>
    </div></section>`;
  }
  const favs = state.favorites.filter(f => f.id === store.id).length;
  const jobs = state.deliveries.filter(d => d.storeId === store.id);
  const open = jobs.filter(d => d.status !== 'delivered').length;
  const done = jobs.filter(d => d.status === 'delivered').length;
  const sales = jobs.filter(d => d.status === 'delivered').reduce((a, d) => a + Number(d.total || 0), 0);
  const low = cheapest(store);
  const c = catOf(store.cat);
  const storePhoto = safeCssUrl(store.photo);
  return `<section class="block wrap">
    <div class="acc-head">
      <span class="thumb" style="width:56px;height:56px;border-radius:14px;display:grid;place-items:center;font-size:26px;background:#fdf1e2;flex:0 0 56px;${storePhoto ? `background-image:url('${esc(storePhoto)}');background-size:cover;background-position:center` : ''}">${storePhoto ? '' : c.ico}</span>
      <div>
        <span class="kicker">Seller dashboard</span>
        <h2 style="margin:0">${esc(store.name)}</h2>
        <p style="margin:2px 0 0;color:var(--muted)">${esc(c.name)} · ${esc(store.barangay)}, ${esc(store.town)}</p>
      </div>
      <div style="margin-left:auto;display:flex;gap:8px;flex-wrap:wrap">
        <span class="badge ${store.paused ? 'pending' : 'live'}">${store.paused ? 'paused' : 'live'}</span>
        <a class="btn sm line" href="#/store/${encodeURIComponent(store.id)}">View public page</a>
      </div>
    </div>

    <div class="stats">
      ${statBox('products', (store.products || []).length)}
      ${statBox('lowest price', low ? peso(low[1]) : '—')}
      ${statBox('saved by buyers', favs)}
      ${statBox('orders open', open)}
      ${statBox('sales', peso(sales))}
    </div>
    <div style="margin-bottom:12px"><a class="btn line" href="#/seller/messages">💬 Messages <span class="mm-badge" data-mm-badge hidden></span></a> <a class="btn line" href="#/seller/orders">Order Management</a> <a class="btn line" href="#/seller/promotions">Promotion Center</a> <a class="btn line" href="#/promotions">Customer Promotions</a> <a class="btn line" href="#/seller/analytics">Business Analytics</a></div>

    <div class="panel" style="margin-bottom:12px">
      <h3 style="margin:0 0 6px">Reputation</h3>
      ${(() => {
        const rep = (typeof MMReviews === 'object') ? MMReviews.sellerReputation(store.id) : null;
        if (!rep) return '<p style="color:var(--muted)">Reviews module unavailable.</p>';
        return `<p style="margin:0 0 6px">Average: <b>${rep.avgStars}★</b> · ${rep.totalReviews} review${rep.totalReviews === 1 ? '' : 's'} · ${rep.verifiedPct}% verified</p>
        <div style="font-size:12px;color:var(--muted)">5★:${rep.counts[5]} 4★:${rep.counts[4]} 3★:${rep.counts[3]} 2★:${rep.counts[2]} 1★:${rep.counts[1]}</div>`;
      })()}
    </div>

    <div class="panel" style="margin-bottom:12px">
      <h3 style="margin:0 0 6px">Suki Rewards</h3>
      <p style="color:var(--muted);margin:0 0 8px">Manage loyalty campaigns, points, stamp cards and vouchers.</p>
      <a class="btn sm sun" href="#/seller/loyalty">Open Loyalty Manager</a>
    </div>

    ${verifyCard('store', store)}

    ${typeof renderSellerStorefrontPanel === 'function' ? renderSellerStorefrontPanel(store) : ''}
    ${typeof renderSellerQrPanel === 'function' ? renderSellerQrPanel(store) : ''}

    <div class="panel" style="margin-bottom:12px">
      <h3 style="margin:0 0 6px">Reviews for your store</h3>
      ${(() => {
        const revs = (typeof MMReviews === 'object') ? MMReviews.sellerReviews(store.id).filter(r => r.status === 'published') : [];
        if (!revs.length) return '<p style="color:var(--muted);font-size:13px">No seller reviews yet.</p>';
        return revs.slice(0,20).map(r => `<div style="border-bottom:1px solid var(--line);padding:8px 0">
          <div><b>${esc(r.customerName || r.customerEmail)}</b> · ${'★'.repeat(r.stars)}${'☆'.repeat(5-r.stars)}</div>
          <div style="font-size:13px">${esc(r.text)}</div>
          ${MMReviews.replies('seller', r.id).map(rp => `<div style="margin-left:12px;padding:4px 8px;background:var(--bg2,#f5f5f5);border-radius:6px;margin-top:4px;font-size:12px"><b>You:</b> ${esc(rp.text)}</div>`).join('')}
          <details style="margin-top:4px"><summary style="cursor:pointer;font-size:12px">Reply</summary>
            <form data-sellerreply="${esc(r.id)}" style="margin-top:4px;display:grid;gap:4px">
              <textarea name="text" class="input" rows="2" required></textarea>
              <button class="btn sm" type="submit">Send reply</button>
            </form>
          </details>
          <button class="btn sm line" data-reportreview="seller:${esc(r.id)}" style="margin-top:4px">Report</button>
        </div>`).join('');
      })()}
    </div>

    <div class="admin-grid">
      ${productsPanel(store)}

      <div class="panel">
        <h2>Store settings</h2>
        <form id="sellerSettings" data-store="${esc(store.id)}">
          <label class="field"><span>Short line buyers see</span><input name="tagline" value="${esc(store.tagline)}" maxlength="120"></label>
          <label class="field"><span>Contact number</span><input name="phone" value="${esc(store.phone || '')}" placeholder="0917 000 0000"></label>
          <div class="grid2">
            <label class="field"><span>Opening time</span><input type="time" name="openTime" value="${esc(normalizeHhmm(store.openTime, '07:00'))}"></label>
            <label class="field"><span>Closing time</span><input type="time" name="closeTime" value="${esc(normalizeHhmm(store.closeTime, '19:00'))}"></label>
          </div>
          <p class="formnote">Philippine time (PHT). Buyers see live Open Now / Closed status on your store card and quick view. Set both to the same time for 24-hour stores.</p>
          <p class="field" style="font-weight:600;font-size:12.5px;margin-bottom:4px">Store logo / main photo</p>
          <p class="formnote" style="margin:0 0 4px">Shown as your logo on the storefront. The wide storefront cover image is in Storefront Management.</p>
          <input type="hidden" name="photo" id="sellerPhoto" value="${esc(store.photo)}">
          <div class="upload-row">
            <button type="button" class="btn sm line" data-upload="cover" data-store="${esc(store.id)}">📷 Upload a logo / store photo</button>
            <button type="button" class="btn sm line" data-spick="">Use an emoji cover</button>
            <span class="formnote">Use your own photo. A photo from your phone is fine. We make it small.</span>
          </div>
          <p class="field" style="font-weight:600;font-size:12.5px;margin-bottom:4px">My store gallery (up to 4)</p>
          <div class="gallery small">
            ${(store.photos || []).map(safeImgSrc).filter(Boolean).map((p, i) => `<div class="gphoto"><img src="${esc(p)}" alt="Store photo ${i + 1}"><button type="button" class="gx" data-delphoto="${i}" data-store="${esc(store.id)}" aria-label="Remove photo">×</button></div>`).join('')}
            <button type="button" class="gadd" data-upload="gallery" data-store="${esc(store.id)}">＋ Add photo</button>
          </div>
          <label class="field"><span><input type="checkbox" name="paused" style="width:auto" ${store.paused ? 'checked' : ''}> Pause new orders (store stays visible)</span></label>
          <button class="btn" type="submit">Save settings</button>
        </form>
      </div>
    </div>

    <div class="panel">
      <h2>Orders and deliveries</h2>
      ${jobs.length ? `<table class="table"><thead><tr><th>Buyer</th><th>Drop-off</th><th>Total</th><th>Rider</th><th>Status</th></tr></thead>
        <tbody>${jobs.map(d => `<tr>
          <td>${esc(d.buyerName)}</td><td>${esc(d.address)}, ${esc(d.town)}</td>
          <td>${peso(d.total)}</td><td>${esc((state.riders.find(r => normEmail(r.email) === normEmail(d.riderEmail)) || {}).name || '—')}</td>
          <td><span class="badge ${d.status === 'delivered' ? 'approved' : 'pending'}">${esc(STATUS_LABEL[d.status] || d.status)}</span></td>
        </tr>`).join('')}</tbody></table>`
        : '<p style="color:var(--muted)">No order yet. Share your store page to get the first one.</p>'}
    </div>
  </section>`;
}

/* ================= RIDER ================= */
/* Any signed-in account can apply. The application form is the first step for a new rider. */
let riderResubmit = false;
let driverResubmit = false;

function riderApplyPage(u, prev) {
  const curTown = (prev && prev.town) || TOWNS[0];
  const curVeh = (prev && prev.vehicle) || 'Motorcycle';
  return `<section class="block wrap"><div class="panel" style="max-width:620px;margin:0 auto">
    <h2>Become a Morion Rider</h2>
    <p style="color:var(--muted);margin-top:0">Deliver market orders around Marinduque. Fee is kept by you. Admin reviews every application before the first job. COM Rider registration is <b>${peso(state.site.riderPrice)} a month</b>.</p>
    <form id="riderApply">
      <div class="grid2">
        <label class="field"><span>Full name</span><input name="name" value="${esc((prev && prev.name) || u.name || '')}" required></label>
        <label class="field"><span>Mobile number</span><input name="phone" value="${esc((prev && prev.phone) || '')}" required placeholder="0917 000 0000"></label>
        <label class="field"><span>Town</span><select name="town">${TOWNS.map(t => `<option ${t === curTown ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>
        <label class="field"><span>Vehicle</span><select name="vehicle">${['Motorcycle', 'Tricycle', 'Bicycle'].map(v => `<option ${v === curVeh ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></label>
        <label class="field"><span>Plate number</span><input name="plate" value="${esc((prev && prev.plate) || '')}" required placeholder="ND 1234"></label>
      </div>
      <p class="formnote">Membership is ${peso(state.site.riderPrice)} a month. No platform fee: you keep 100% of every delivery fee. MorionMarket takes ₱0 from it. We send the answer to ${esc(u.email)}.</p>
      <button class="btn" type="submit">${prev ? 'Update & resubmit application' : 'Send application'}</button>
    </form>
  </div></section>`;
}

function viewRider() {
  const u = currentUser();
  if (!u) return portalGate('Rider portal', 'Sign in to take delivery jobs for MorionMarket.', 'COM Rider registration is ' + peso(state.site.riderPrice) + ' a month. Admin checks every rider.');
  const role = roleOf(u);
  const rec = riderRecord(u.email);
  if (role !== 'admin') {
    if (!rec || (rec.status === 'declined' && riderResubmit)) return riderApplyPage(u, rec);
    if (rec.status !== 'approved') {
      return `<section class="block wrap"><div class="panel" style="text-align:center;max-width:560px;margin:0 auto">
        <p style="font-size:44px;margin:0">${rec.status === 'declined' ? '😕' : '⏳'}</p>
        <h2>${rec.status === 'declined' ? 'Application declined' : 'Application is under review'}</h2>
        <p style="color:var(--muted)">${rec.status === 'declined'
          ? esc(rec.reason || 'The admin needs more details. You can send a new application.')
          : 'The admin will check your details. You can take jobs once you are approved.'}</p>
        ${rec.status === 'declined' ? '<button class="btn" type="button" data-riderapply="1">Apply again</button>' : '<a class="btn line" href="#/">Back to the market</a>'}
      </div></section>`;
    }
    if (verifyOf(rec).status !== 'approved') {
      return `<section class="block wrap">
        <div class="acc-head">
          <div>
            <span class="kicker">Rider dashboard</span>
            <h2 style="margin:0">Hello, ${esc(String(rec.name || u.name || 'partner').split(' ')[0])} 🛵</h2>
            <p style="margin:2px 0 0;color:var(--muted)">${esc(rec.town)} · ${esc(rec.vehicle)} · ${esc(rec.plate)}</p>
          </div>
          <div style="margin-left:auto">${verifyStatusBadge(rec)}</div>
        </div>
        <div class="panel" style="background:linear-gradient(120deg,#fff7ea,#fff)">
          <h2 style="margin-top:0">Send your documents to start</h2>
          <p style="color:var(--muted);margin-top:0">Send your driver's license, the OR/CR of your motorcycle or vehicle, another government ID, and a selfie. The admin checks every file. Delivery jobs open only after the ✔ badge is on. Your rider account is already approved.</p>
          <p style="color:var(--muted);margin-top:0">Membership: <b>${peso(state.site.riderPrice)} a month</b>. No platform fee: you keep 100% of every delivery fee.</p>
        </div>
        ${verifyCard('rider', rec)}
      </section>`;
    }
  }

  const mine = state.deliveries.filter(d => normEmail(d.riderEmail) === normEmail(u.email));
  const active = mine.find(d => ['accepted', 'picked'].includes(d.status));
  const available = state.deliveries.filter(d => d.status === 'requested');
  const done = mine.filter(d => d.status === 'delivered');
  const earnings = done.reduce((a, d) => a + Number(d.fee || 0), 0);
  const displayName = (rec && rec.name) || u.name || 'Admin';
  return `<section class="block wrap">
    <div class="acc-head">
      <div>
        <span class="kicker">${role === 'admin' ? 'Admin · Rider Operations' : 'Rider dashboard'}</span>
        <h2 style="margin:0">Hello, ${esc(displayName.split(' ')[0])} 🛵</h2>
        <p style="margin:2px 0 0;color:var(--muted)">${rec ? `${esc(rec.town)} · ${esc(rec.vehicle)} · ${esc(rec.plate)}` : 'Owner admin access · manage or accept delivery jobs anytime'}</p>
      </div>
      <div style="margin-left:auto;display:flex;gap:6px;flex-wrap:wrap;align-items:center">
        ${role === 'admin' ? '<a class="btn sm line" href="#/admin">Manage riders in Admin</a>' : `<span class="badge approved">approved rider</span>${verifyBadge(rec, 'Verified rider')}`}
      </div>
    </div>

    <div class="stats">
      ${statBox('deliveries done', done.length)}
      ${statBox('earnings', peso(earnings))}
      ${statBox('rating', rec && rec.rating ? rec.rating.toFixed(1) + '★' : (role === 'admin' ? 'Admin' : 'new'))}
      ${statBox('open jobs', available.length)}
    </div>

    ${active ? `<div class="panel" style="border-color:#e6cdb7;background:linear-gradient(120deg,#fff7ea,#fff)">
      <span class="kicker">My current job</span>
      <h2 style="margin:.2em 0">${esc(active.storeName)} → ${esc(active.buyerName)}</h2>
      <p style="color:var(--muted);margin-top:0">${esc(active.address)}, ${esc(active.town)} · fee <b>${peso(active.fee)}</b> · total to collect <b>${peso(active.total)}</b></p>
      <div class="split-actions">
        <button class="btn" data-ridernext="${esc(active.id)}">${active.status === 'accepted' ? 'Mark picked up' : 'Mark delivered'}</button>
        <button class="btn line" data-contact="${esc(active.storeId)}">Contact store</button>
      </div>
    </div>` : ''}

    <div class="panel">
      <h2>Jobs near you</h2>
      <p style="color:var(--muted);margin-top:0">New delivery requests. First rider to accept gets it.</p>
      <div class="admin-list">
        ${available.length ? available.map(d => `<div class="admin-item">
          <span class="thumb">🛵</span>
          <div class="info"><b>${esc(d.storeName)} → ${esc(d.buyerName)}</b>
            <p>${esc(d.address)}, ${esc(d.town)}</p>
            <p>${esc(d.note || 'Market order')} · total ${peso(d.total)}</p></div>
          <div class="acts">
            <b style="font-size:15px">${peso(d.fee)}</b>
            <button class="btn sm ok" data-deliveraccept="${d.id}">Accept</button>
          </div>
        </div>`).join('') : '<p style="color:var(--muted)">No open job now. Check again later.</p>'}
      </div>
    </div>

    <div class="panel">
      <h2>My completed deliveries</h2>
      ${done.length ? `<table class="table"><thead><tr><th>Store</th><th>Buyer</th><th>Fee</th><th>Date</th></tr></thead>
        <tbody>${done.slice(-6).reverse().map(d => `<tr><td>${esc(d.storeName)}</td><td>${esc(d.buyerName)}</td><td>${peso(d.fee)}</td><td>${esc(d.date)}</td></tr>`).join('')}</tbody></table>`
        : '<p style="color:var(--muted)">No delivery yet.</p>'}
    </div>
  </section>`;
}

/* ================= SAKAY DRIVER ================= */
/* Any signed-in account can apply as a Sakay driver. */
function driverApplyPage(u, prev) {
  const curTown = (prev && prev.town) || TOWNS[0];
  const curVeh = (prev && prev.vehicle) || VEHICLES[0].key;
  return `<section class="block wrap"><div class="panel" style="max-width:620px;margin:0 auto">
    <h2>Drive with COM Sakay</h2>
    <p style="color:var(--muted);margin-top:0">Tricycle, habal-habal or van. Fees are kept by the driver. Admin reviews every application. COM Sakay registration is <b>${peso(state.site.riderPrice)} a month</b>.</p>
    <form id="driverApply" data-vehicle="${esc(vehOf(curVeh).key)}">
      <div class="grid2">
        <label class="field"><span>Full name</span><input name="name" value="${esc((prev && prev.name) || u.name || '')}" required></label>
        <label class="field"><span>Mobile number</span><input name="phone" value="${esc((prev && prev.phone) || '')}" required placeholder="0917 000 0000"></label>
        <label class="field"><span>Town</span><select name="town">${TOWNS.map(t => `<option ${t === curTown ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>
        <label class="field"><span>Vehicle</span><select name="vehicle">${VEHICLES.map(v => `<option value="${v.key}" ${v.key === curVeh ? 'selected' : ''}>${v.name}</option>`).join('')}</select></label>
        <label class="field"><span>Plate number</span><input name="plate" value="${esc((prev && prev.plate) || '')}" required placeholder="TR 1234"></label>
      </div>
      <p class="formnote">We send the answer to ${esc(u.email)}.</p>
      <button class="btn" type="submit">${prev ? 'Update & resubmit application' : 'Send application'}</button>
    </form>
  </div></section>`;
}

function viewDrive() {
  const u = currentUser();
  if (!u) return portalGate('Sakay driver portal', 'Sign in to take ride bookings as a driver.', 'COM Sakay registration is ' + peso(state.site.riderPrice) + ' a month. Admin checks every driver.');
  const role = roleOf(u);
  const rec = driverRecord(u.email);
  if (role !== 'admin') {
    if (!rec || (rec.status === 'declined' && driverResubmit)) return driverApplyPage(u, rec);
    if (rec.status !== 'approved') {
      return `<section class="block wrap"><div class="panel" style="text-align:center;max-width:560px;margin:0 auto">
        <p style="font-size:44px;margin:0">${rec.status === 'declined' ? '😕' : '⏳'}</p>
        <h2>${rec.status === 'declined' ? 'Application declined' : 'Application is under review'}</h2>
        <p style="color:var(--muted)">${rec.status === 'declined'
          ? esc(rec.reason || 'The admin needs more details. You can send a new application.')
          : 'The admin will check your details. You can take rides once you are approved.'}</p>
        ${rec.status === 'declined' ? '<button class="btn" type="button" data-driverapply="1">Apply again</button>' : '<a class="btn line" href="#/sakay">Back to COM Sakay</a>'}
      </div></section>`;
    }
    if (verifyOf(rec).status !== 'approved') {
      return `<section class="block wrap">
        <div class="acc-head">
          <div>
            <span class="kicker">Sakay driver dashboard</span>
            <h2 style="margin:0">Hello, ${esc(String(rec.name || u.name || 'partner').split(' ')[0])} ${vehOf(rec.vehicle).ico}</h2>
            <p style="margin:2px 0 0;color:var(--muted)">${esc(rec.town)} · ${esc(vehOf(rec.vehicle).name)} · ${esc(rec.plate)}</p>
          </div>
          <div style="margin-left:auto">${verifyStatusBadge(rec)}</div>
        </div>
        <div class="panel" style="background:linear-gradient(120deg,#fff7ea,#fff)">
          <h2 style="margin-top:0">Send your documents to start</h2>
          <p style="color:var(--muted);margin-top:0">The admin checks your license and the OR/CR. Ride bookings open only after the ✔ badge is on.</p>
        </div>
        ${verifyCard('driver', rec)}
      </section>`;
    }
  }

  const v = rec ? vehOf(rec.vehicle) : VEHICLES[0];
  const mine = state.rides.filter(r => normEmail(r.driverEmail) === normEmail(u.email));
  const active = mine.find(r => ['accepted', 'ongoing'].includes(r.status));
  const available = state.rides.filter(r => r.status === 'requested');
  const done = mine.filter(r => r.status === 'done');
  const earnings = done.reduce((a, r) => a + Number(r.fare || 0), 0);
  const displayName = (rec && rec.name) || u.name || 'Admin';
  return `<section class="block wrap">
    <div class="acc-head">
      <div>
        <span class="kicker">${role === 'admin' ? 'Admin · Sakay Operations' : 'Sakay driver dashboard'}</span>
        <h2 style="margin:0">Hello, ${esc(displayName.split(' ')[0])} ${v.ico}</h2>
        <p style="margin:2px 0 0;color:var(--muted)">${rec ? `${esc(rec.town)} · ${esc(v.name)} · ${esc(rec.plate)}` : 'Owner admin access · manage or accept ride requests anytime'}</p>
      </div>
      <div style="margin-left:auto;display:flex;gap:6px;flex-wrap:wrap;align-items:center">
        ${role === 'admin' ? '<a class="btn sm line" href="#/admin">Manage drivers in Admin</a>' : `<span class="badge approved">approved driver</span>${verifyBadge(rec, 'Verified driver')}`}
      </div>
    </div>

    <div class="stats">
      ${statBox('rides done', done.length)}
      ${statBox('earnings', peso(earnings))}
      ${statBox('rating', rec && rec.rating ? rec.rating.toFixed(1) + '★' : (role === 'admin' ? 'Admin' : 'new'))}
      ${statBox('open rides', available.length)}
    </div>

    ${active ? `<div class="panel" style="border-color:#e6cdb7;background:linear-gradient(120deg,#fff7ea,#fff)">
      <span class="kicker">My current ride</span>
      <h2 style="margin:.2em 0">${esc(active.from)} → ${esc(active.to)}</h2>
      <p style="color:var(--muted);margin-top:0">${esc(active.buyerName)} · ${esc(active.phone)} · fare <b>${peso(active.fare)}</b></p>
      <div class="split-actions">
        <button class="btn" data-ridenext="${esc(active.id)}">${active.status === 'accepted' ? 'Start the trip' : 'Finish the trip'}</button>
      </div>
    </div>` : ''}

    <div class="panel">
      <h2>Ride requests</h2>
      <div class="admin-list">
        ${available.length ? available.map(r => `<div class="admin-item">
          <span class="thumb">${vehOf(r.vehicle).ico}</span>
          <div class="info"><b>${esc(r.from)} → ${esc(r.to)}</b>
            <p>${esc(r.buyerName)} · ${esc(r.phone)} · ${vehOf(r.vehicle).name}</p>
            <p>${townKm(r.from, r.to)} km</p></div>
          <div class="acts"><b style="font-size:15px">${peso(r.fare)}</b>
            <button class="btn sm ok" data-rideaccept="${r.id}">Accept</button></div>
        </div>`).join('') : '<p style="color:var(--muted)">No ride request now. Check again later.</p>'}
      </div>
    </div>

    <div class="panel">
      <h2>My completed rides</h2>
      ${done.length ? `<table class="table"><thead><tr><th>From</th><th>To</th><th>Fare</th><th>Date</th></tr></thead>
        <tbody>${done.slice(-6).reverse().map(r => `<tr><td>${esc(r.from)}</td><td>${esc(r.to)}</td><td>${peso(r.fare)}</td><td>${esc(r.date)}</td></tr>`).join('')}</tbody></table>`
        : '<p style="color:var(--muted)">No ride yet.</p>'}
    </div>
  </section>`;
}

/* ================= SAKAY BOOKING ================= */
function viewSakay() {
  const u = currentUser();
  return `<section class="block wrap">
    <div class="block-head">
      <span class="kicker">COM Sakay</span>
      <h2>Book a ride around Marinduque</h2>
      <p>Tricycle, habal-habal or van. See the fare before you book.</p>
    </div>
    <div class="two">
      <div class="panel">
        <h2 style="margin-top:0">Where do you go?</h2>
        <form id="sakayBook">
          <div class="grid2">
            <label class="field"><span>Pick-up town</span><select name="from">${TOWNS.map(t => `<option>${esc(t)}</option>`).join('')}</select></label>
            <label class="field"><span>Drop-off town</span><select name="to">${TOWNS.map((t, i) => `<option ${i === 1 ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>
            <label class="field"><span>Your name</span><input name="name" required value="${esc(u ? u.name : '')}" placeholder="Juan Dela Cruz"></label>
            <label class="field"><span>Mobile number</span><input name="phone" required placeholder="0917 000 0000"></label>
          </div>
          <p class="field" style="font-weight:600;font-size:12.5px;margin-bottom:4px">Vehicle</p>
          <div class="rowlist" style="margin-bottom:12px">
            ${VEHICLES.map(v => `<label class="mini" style="cursor:pointer">
              <input type="radio" name="vehicle" value="${v.key}" ${v.key === 'tricycle' ? 'checked' : ''} style="margin-right:4px">
              <span class="thumb">${v.ico}</span>
              <div><b>${v.name}</b><small>${v.note} · ₱${v.rate}/km</small></div>
              <div class="spacer"><small>up to ${v.seats} ${v.seats === 1 ? 'rider' : 'riders'}</small></div>
            </label>`).join('')}
          </div>
          <div class="product" style="margin-bottom:12px"><span>Trip distance</span><b id="sakayKm">—</b></div>
          <div class="product" style="margin-bottom:12px;background:#fff7ea"><span>Your fare</span><b id="sakayFare">₱—</b></div>
          <button class="btn" type="submit">Book this ride</button>
          <p class="formnote">Pay cash or GCash to the driver at the end of the trip.</p>
        </form>
      </div>
      <div>
        <div class="panel">
          <h2>Popular routes</h2>
          <div class="rowlist">
            ${[['Boac', 'Gasan'], ['Boac', 'Mogpog'], ['Boac', 'Torrijos'], ['Gasan', 'Santa Cruz']].map(([a, b]) => `<button class="mini" data-route="${a}|${b}" style="width:100%;text-align:left;cursor:pointer;font-family:inherit">
              <span class="thumb">🛺</span>
              <div><b>${a} → ${b}</b><small>${townKm(a, b)} km · from ${peso(rideFare('tricycle', a, b))}</small></div>
              <div class="spacer"><small>Book →</small></div>
            </button>`).join('')}
          </div>
        </div>
        <div class="panel">
          <h2>On the map</h2>
          <div class="map" data-map="route"></div>
          <p class="formnote">Map © OpenStreetMap contributors. The line follows the town centers.</p>
        </div>
        <div class="panel">
          <h2>Drive with COM Sakay</h2>
          <p style="color:var(--muted);margin-top:0">Use your tricycle, habal-habal or van. Keep every fare. Registration is ${peso(state.site.riderPrice)} a month.</p>
          ${roleOf(currentUser()) === 'driver' ? '<a class="btn" href="#/drive">Open driver portal</a>'
            : roleOf(currentUser()) === 'admin' ? '<a class="btn line" href="#/admin">Manage drivers</a>'
            : '<a class="btn line" href="#/drive">Apply as a driver</a>'}
        </div>
      </div>
    </div>
  </section>`;
}

/* ================= DELIVERY BOOKING ================= */
function viewDeliver(params) {
  const u = currentUser();
  const stores = liveStores();
  const pick = params.get('store') || '';
  const s0 = stores.find(s => s.id === pick) || stores[0];
  return `<section class="block wrap">
    <div class="block-head">
      <span class="kicker">COM Rider</span>
      <h2>Deliver with COM Rider</h2>
      <p>A local rider picks up your market order and brings it to your door.</p>
    </div>
    <div class="two">
      <div class="panel">
        <h2 style="margin-top:0">Order details</h2>
        ${!stores.length ? `<div class="vnote pend" style="margin-bottom:12px">🏪 <b>No live store yet.</b> Delivery requests require at least one live store on MorionMarket. <a href="#/stores" style="font-weight:600">Browse stores</a> or <button type="button" class="link" data-sell="1">create a storefront</button>.</div>` : ''}
        <form id="deliverBook">
          <label class="field"><span>Store</span><select name="storeId" ${!stores.length ? 'disabled' : ''}>${stores.length ? stores.map(s => `<option value="${esc(s.id)}" ${s.id === (s0 && s0.id) ? 'selected' : ''}>${esc(s.name)} · ${esc(s.town)}</option>`).join('') : '<option value="">No live store available yet</option>'}</select></label>
          <label class="field"><span>Fulfillment</span><select name="fulfillmentMethod">
            <option value="delivery">Delivery by COM Rider</option>
            <option value="pickup">Pickup at the store</option>
          </select></label>
          <div class="grid2">
            <label class="field"><span>Your name</span><input name="name" required value="${esc(u ? u.name : '')}" placeholder="Juan Dela Cruz"></label>
            <label class="field"><span>Mobile number</span><input name="phone" required placeholder="0917 000 0000"></label>
            <label class="field"><span>Drop-off town</span><select name="town">${TOWNS.map(t => `<option>${esc(t)}</option>`).join('')}</select></label>
            <label class="field"><span>Order total (₱)</span><input name="total" type="number" min="0" value="0"></label>
            <label class="field"><span>Promo code</span><input name="promoCode" placeholder="e.g. SAVE10"></label>
          </div>
          <div class="product" style="margin-bottom:12px;background:#eef7ee" id="promoDiscountBox" hidden><span>Discount</span><b id="promoDiscount">₱0</b></div>
          <label class="field"><span>Full address (needed for delivery)</span><input name="address" placeholder="Purok, barangay, landmark"></label>
          <label class="field"><span>Note for the store</span><input name="note" placeholder="e.g. 1 kg pork belly"></label>
          <div class="product" style="margin-bottom:12px;background:#fff7ea"><span>Rider fee</span><b id="deliverFee">₱25</b></div>
          <button class="btn" type="submit" ${!stores.length ? 'disabled' : ''}>Request a rider</button>
          <p class="formnote">Pay the store and the rider in cash or by GCash on delivery.</p>
        </form>
      </div>
      <div>
        <div class="panel">
          <h2>On the map</h2>
          <div class="map" data-map="drop"></div>
          <p class="formnote">Map © OpenStreetMap contributors.</p>
        </div>
        <div class="panel">
          <h2>How it works</h2>
          <ol class="steps">
            <li><b>Send the order.</b> Pick a store and your address.</li>
            <li><b>A rider accepts.</b> You see the name and plate.</li>
            <li><b>Track the status.</b> Waiting, on the way, picked up, delivered.</li>
            <li><b>Pay on delivery.</b> Cash or GCash to the store and the rider.</li>
          </ol>
        </div>
        <div class="panel">
          <h2>Earn as a rider</h2>
          <p style="color:var(--muted);margin-top:0">Registration is ${peso(state.site.riderPrice)} a month. No platform fee: you keep 100% of every delivery fee. Work around your town.</p>
          ${roleOf(currentUser()) === 'rider' ? '<a class="btn" href="#/rider">Open rider portal</a>'
            : roleOf(currentUser()) === 'admin' ? '<a class="btn line" href="#/admin">Manage riders</a>'
            : '<a class="btn line" href="#/rider">Apply as a rider</a>'}
        </div>
      </div>
    </div>
  </section>`;
}

/* ================= mounts and events ================= */
function sakayUpdateFare() {
  const form = $('#sakayBook');
  if (!form) return;
  const from = form.from.value, to = form.to.value;
  const v = (form.querySelector('input[name=vehicle]:checked') || {}).value || 'tricycle';
  const km = from === to ? 3 : townKm(from, to);
  $('#sakayKm').textContent = km + ' km';
  $('#sakayFare').textContent = peso(rideFare(v, from, to));
  if (typeof mountMaps === 'function') mountMaps();
}

function deliverUpdateFee() {
  const form = $('#deliverBook');
  if (!form) return;
  const s = state.stores.find(x => x.id === form.storeId.value);
  const pickup = !!(form.fulfillmentMethod && form.fulfillmentMethod.value === 'pickup');
  const fee = pickup ? 0 : (s ? deliveryFee(s.town, form.town.value) : 25);
  $('#deliverFee').textContent = peso(fee);
  const btn = form.querySelector('button[type=submit]');
  if (btn) btn.textContent = pickup ? 'Place pickup order' : 'Request a rider';
  if (typeof mountMaps === 'function') mountMaps();
}

function deliverUpdatePromo() {
  const form = $('#deliverBook');
  if (!form) return;
  const box = document.getElementById('promoDiscountBox');
  const amt = document.getElementById('promoDiscount');
  if (!box || !amt) return;
  const s = state.stores.find(x => x.id === form.storeId.value);
  const code = String(form.promoCode.value || '').trim();
  const total = Number(form.total.value) || 0;
  const u = (typeof currentUser === 'function') ? currentUser() : null;
  if (!code || !s || typeof MMPromotions !== 'object') { box.hidden = true; return; }
  const v = MMPromotions.validatePromoCode(code, u ? u.email : '', s.id, total, []);
  if (v.ok) {
    box.hidden = false;
    amt.textContent = peso(v.discount);
  } else {
    box.hidden = true;
  }
}

function portalMounted() {
  const checkAgain = $('#sellerCheckAgain');
  if (checkAgain) {
    checkAgain.addEventListener('click', async () => {
      if (window.MMDB && MMDB.online && typeof MMDB.refresh === 'function') {
        try { await MMDB.refresh({ force: true }); } catch (e) { /* ignore */ }
      }
      render();
    });
  }
  const sakay = $('#sakayBook');
  if (sakay) {
    sakayUpdateFare();
    sakay.addEventListener('change', sakayUpdateFare);
    sakay.addEventListener('submit', e => {
      e.preventDefault();
      const fd = new FormData(sakay);
      const u = currentUser();
      const ride = {
        id: uid('k'), buyerEmail: u ? u.email : '', buyerName: String(fd.get('name')).trim(),
        phone: String(fd.get('phone')).trim(), from: String(fd.get('from')), to: String(fd.get('to')),
        vehicle: String(fd.get('vehicle')), fare: rideFare(String(fd.get('vehicle')), String(fd.get('from')), String(fd.get('to'))),
        status: 'requested', driverEmail: '', date: new Date().toISOString().slice(0, 10)
      };
      state.rides.push(ride);
      save();
      toast('Ride requested. A driver will accept it soon.', 'ok');
      if (u) go('#/account'); else sakay.reset();
    });
  }

  const deliver = $('#deliverBook');
  if (deliver) {
    deliverUpdateFee();
    deliverUpdatePromo();
    deliver.addEventListener('change', deliverUpdateFee);
    deliver.addEventListener('change', deliverUpdatePromo);
    deliver.addEventListener('input', deliverUpdatePromo);
    deliver.addEventListener('submit', e => {
      e.preventDefault();
      const fd = new FormData(deliver);
      const s = state.stores.find(x => x.id === fd.get('storeId'));
      if (!s) { toast('Choose a live store first.', 'bad'); return; }
      const u = currentUser();
      const method = String(fd.get('fulfillmentMethod') || 'delivery') === 'pickup' ? 'pickup' : 'delivery';
      const address = String(fd.get('address') || '').trim() || (method === 'pickup' ? 'Pickup at store' : '');
      if (method === 'delivery' && !address) { toast('Enter your delivery address.', 'bad'); return; }
      const fee = method === 'pickup' ? 0 : deliveryFee(s.town, String(fd.get('town')));
      const rawTotal = Number(fd.get('total')) || 0;
      const code = String(fd.get('promoCode') || '').trim();
      let discount = 0;
      let promoCodeId = null;
      let promotionId = null;
      if (code && typeof MMPromotions === 'object') {
        const v = MMPromotions.validatePromoCode(code, u ? u.email : '', s.id, rawTotal, []);
        if (v.ok) { discount = v.discount; promoCodeId = v.code.id; promotionId = v.promotion.id; }
        else if (code) { toast(v.reason || 'Invalid promo code', 'bad'); }
      }
      const finalTotal = Math.max(0, rawTotal - discount);
      const newOrder = {
        id: uid('d'), storeId: s.id, storeName: s.name, buyerEmail: u ? u.email : '',
        buyerName: String(fd.get('name')).trim(), phone: String(fd.get('phone')).trim(),
        town: String(fd.get('town')), address,
        note: String(fd.get('note') || '').trim(), fee, total: finalTotal,
        originalTotal: rawTotal, discount, promoCode: code || '', promoCodeId, promotionId,
        status: 'requested', riderEmail: '', date: new Date().toISOString().slice(0, 10),
        orderStatus: 'placed', fulfillmentMethod: method, paymentStatus: 'unpaid',
        instructions: String(fd.get('note') || '').trim(), refundStatus: 'none'
      };
      state.deliveries.push(newOrder);
      if (typeof MMOrders === 'object' && typeof MMOrders.onOrderCreated === 'function') {
        try { MMOrders.onOrderCreated(newOrder); } catch (err) { /* ignore */ }
      }
      if (discount > 0 && promoCodeId && typeof MMPromotions === 'object') {
        MMPromotions.redeemPromoCode(code, u ? u.email : '', s.id, null, discount);
        if (promotionId) MMPromotions.recordEvent(promotionId, 'redeem', { customerEmail: u ? u.email : '' });
      }
      save();
      toast(method === 'pickup' ? 'Pickup order placed. Watch the status in your account.' : 'Rider requested. Watch the status in your account.', 'ok');
      if (u) go('#/account');
      else deliver.reset();
    });
  }

  const seller = $('#sellerSettings');
  if (seller) {
    $$('#view [data-spick]').forEach(btn => btn.addEventListener('click', () => {
      $('#sellerPhoto').value = btn.dataset.spick;
      $$('#view [data-spick]').forEach(b => b.classList.toggle('on', b === btn));
    }));
    seller.addEventListener('submit', e => {
      e.preventDefault();
      const s = state.stores.find(x => x.id === seller.dataset.store);
      if (!s) return;
      const fd = new FormData(seller);
      s.tagline = String(fd.get('tagline')).trim() || s.tagline;
      s.phone = String(fd.get('phone') || '').trim();
      s.openTime = normalizeHhmm(fd.get('openTime'), s.openTime || '07:00');
      s.closeTime = normalizeHhmm(fd.get('closeTime'), s.closeTime || '19:00');
      s.photo = String(fd.get('photo') || '');
      s.paused = !!fd.get('paused');
      save();
      render();
      toast('Store settings saved.', 'ok');
    });
  }

  const riderForm = $('#riderApply');
  if (riderForm) {
    riderForm.addEventListener('submit', e => {
      e.preventDefault();
      const u = currentUser();
      if (!u) return;
      const fd = new FormData(riderForm);
      const existing = riderRecord(u.email);
      const payload = {
        email: u.email, name: String(fd.get('name')).trim(), phone: String(fd.get('phone')).trim(),
        town: String(fd.get('town')), vehicle: String(fd.get('vehicle')), plate: String(fd.get('plate')).trim(),
        status: 'pending', reason: '', joined: (existing && existing.joined) || new Date().toISOString().slice(0, 10)
      };
      if (existing) Object.assign(existing, payload);
      else state.riders.push({ ...payload, rating: 0 });
      riderResubmit = false;
      save(); render();
      toast('Rider application sent. The admin will review it.', 'ok');
    });
  }

  const driverForm = $('#driverApply');
  if (driverForm) {
    driverForm.addEventListener('submit', e => {
      e.preventDefault();
      const u = currentUser();
      if (!u) return;
      const fd = new FormData(driverForm);
      const existing = driverRecord(u.email);
      const payload = {
        email: u.email, name: String(fd.get('name')).trim(), phone: String(fd.get('phone')).trim(),
        town: String(fd.get('town')), vehicle: String(fd.get('vehicle')), plate: String(fd.get('plate')).trim(),
        status: 'pending', reason: '', joined: (existing && existing.joined) || new Date().toISOString().slice(0, 10)
      };
      if (existing) Object.assign(existing, payload);
      else state.drivers.push({ ...payload, rating: 0 });
      driverResubmit = false;
      save(); render();
      toast('Driver application sent. The admin will review it.', 'ok');
    });
  }
}

document.addEventListener('click', e => {
  const t = e.target;

  if (t.closest('#portalSignin')) { e.preventDefault(); openAuth('in'); return; }

  const route = t.closest('[data-route]');
  if (route) {
    const [a, b] = route.dataset.route.split('|');
    const form = $('#sakayBook');
    if (form) { form.from.value = a; form.to.value = b; sakayUpdateFare(); }
    return;
  }

  // rider
  const applyRider = t.closest('[data-riderapply]');
  if (applyRider) {
    const u = currentUser();
    if (!u) { openAuth('in'); return; }
    riderResubmit = true;
    render(); return;
  }
  const applyDriver = t.closest('[data-driverapply]');
  if (applyDriver) {
    const u = currentUser();
    if (!u) { openAuth('in'); return; }
    driverResubmit = true;
    render(); return;
  }
  const accept = t.closest('[data-deliveraccept]');
  if (accept) {
    const u = currentUser();
    const d = state.deliveries.find(x => x.id === accept.dataset.deliveraccept);
    if (!d) return;
    if (!['rider', 'admin'].includes(roleOf(u))) return;
    d.status = 'accepted'; d.riderEmail = u.email; save(); render();
    toast('Job accepted. Pick up the order at the store.', 'ok');
    return;
  }
  const next = t.closest('[data-ridernext]');
  if (next) {
    const d = state.deliveries.find(x => x.id === next.dataset.ridernext);
    if (!d) return;
    const wasDelivered = d.status !== 'delivered';
    d.status = d.status === 'accepted' ? 'picked' : 'delivered';
    if (d.status === 'delivered' && wasDelivered && typeof MMSuki === 'object') {
      try { MMSuki.onDeliveryCompleted(d); } catch (e) { /* ignore */ }
    }
    save(); render();
    toast(d.status === 'picked' ? 'Order picked up.' : 'Delivery complete. Salamat!', 'ok');
    return;
  }

  // driver
  const acceptRide = t.closest('[data-rideaccept]');
  if (acceptRide) {
    const u = currentUser();
    const r = state.rides.find(x => x.id === acceptRide.dataset.rideaccept);
    if (!r) return;
    if (!['driver', 'admin'].includes(roleOf(u))) return;
    r.status = 'accepted'; r.driverEmail = u.email; save(); render();
    toast('Ride accepted. Pick up your passenger.', 'ok');
    return;
  }
  const nextRide = t.closest('[data-ridenext]');
  if (nextRide) {
    const r = state.rides.find(x => x.id === nextRide.dataset.ridenext);
    if (!r) return;
    r.status = r.status === 'accepted' ? 'ongoing' : 'done';
    save(); render();
    toast(r.status === 'ongoing' ? 'Trip started.' : 'Trip finished. Salamat!', 'ok');
    return;
  }
});
