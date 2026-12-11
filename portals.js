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

/* ================= SELLER ================= */
function viewSeller() {
  const u = currentUser();
  if (!u) return portalGate('Seller portal', 'Sign in with your store account to open your dashboard.', 'Not a seller yet? Send a store request from the home page.');
  const role = roleOf(u);
  const store = myStore() || (role === 'admin' ? state.stores[0] : null);
  if (!store) {
    if (role !== 'seller' && role !== 'admin') {
      return portalDenied('Seller portal', 'This portal is for approved store owners. Send a store request first.');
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
  return `<section class="block wrap">
    <div class="acc-head">
      <span class="thumb" style="width:56px;height:56px;border-radius:14px;display:grid;place-items:center;font-size:26px;background:#fdf1e2;flex:0 0 56px;${store.photo ? `background-image:url('${esc(store.photo)}');background-size:cover;background-position:center` : ''}">${store.photo ? '' : c.ico}</span>
      <div>
        <span class="kicker">Seller dashboard</span>
        <h2 style="margin:0">${esc(store.name)}</h2>
        <p style="margin:2px 0 0;color:var(--muted)">${esc(c.name)} · ${esc(store.barangay)}, ${esc(store.town)}</p>
      </div>
      <div style="margin-left:auto;display:flex;gap:8px;flex-wrap:wrap">
        <span class="badge ${store.paused ? 'pending' : 'live'}">${store.paused ? 'paused' : 'live'}</span>
        <a class="btn sm line" href="#/store/${store.id}">View public page</a>
      </div>
    </div>

    <div class="stats">
      ${statBox('products', (store.products || []).length)}
      ${statBox('lowest price', low ? peso(low[1]) : '—')}
      ${statBox('saved by buyers', favs)}
      ${statBox('orders open', open)}
      ${statBox('sales', peso(sales))}
    </div>

    <div class="admin-grid">
      <div class="panel">
        <div class="block-head row" style="margin-bottom:10px">
          <div><h2 style="margin:0">Products &amp; prices</h2><p>One product per row with its price.</p></div>
          <button class="btn sm" data-prod="add" data-store="${store.id}">Add product</button>
        </div>
        <div class="rowlist">
          ${(store.products || []).length ? store.products.map((p, i) => `<div class="mini">
            <span class="thumb">${c.ico}</span>
            <div><b>${esc(p[0])}</b><small>${peso(p[1])}</small></div>
            <div class="spacer">
              <button class="btn sm line" data-prod="edit" data-store="${store.id}" data-i="${i}">Edit</button>
              <button class="btn sm line" data-prod="del" data-store="${store.id}" data-i="${i}">Delete</button>
            </div></div>`).join('') : '<p style="color:var(--muted)">No product yet. Add your first one.</p>'}
        </div>
      </div>

      <div class="panel">
        <h2>Store settings</h2>
        <form id="sellerSettings" data-store="${store.id}">
          <label class="field"><span>Short line buyers see</span><input name="tagline" value="${esc(store.tagline)}" maxlength="120"></label>
          <label class="field"><span>Contact number</span><input name="phone" value="${esc(store.phone || '')}" placeholder="0917 000 0000"></label>
          <p class="formnote">Buyers see this number in the store page and in the message window.</p>
          <p class="field" style="font-weight:600;font-size:12.5px;margin-bottom:4px">Cover photo</p>
          <input type="hidden" name="photo" id="sellerPhoto" value="${esc(store.photo)}">
          <div class="photo-grid">
            ${PHOTOS.map(p => `<button type="button" class="photo ${store.photo === p.src ? 'on' : ''}" data-spick="${p.src}">
              <img src="${p.src}" alt="${esc(p.label)}"><span>${esc(p.label)}</span></button>`).join('')}
            <button type="button" class="photo ${store.photo ? '' : 'on'}" data-spick="">
              <span style="display:grid;place-items:center;height:70px;font-size:26px">🎭</span><span>Emoji cover</span></button>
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
          <td>${peso(d.total)}</td><td>${esc((state.riders.find(r => r.email === d.riderEmail) || {}).name || '—')}</td>
          <td><span class="badge ${d.status === 'delivered' ? 'approved' : 'pending'}">${STATUS_LABEL[d.status] || d.status}</span></td>
        </tr>`).join('')}</tbody></table>`
        : '<p style="color:var(--muted)">No order yet. Share your store page to get the first one.</p>'}
    </div>
  </section>`;
}

/* ================= RIDER ================= */
function viewRider() {
  const u = currentUser();
  if (!u) return portalGate('Rider portal', 'Sign in to take delivery jobs for MorionMarket.', 'New riders apply free. Admin checks every rider.');
  const role = roleOf(u);
  if (!['rider', 'admin'].includes(role)) {
    return portalDenied('Rider portal', 'Your account is not a rider account. Apply below and the admin will review you.');
  }
  const rec = riderRecord(u.email);
  if (role === 'admin' && !rec) {
    return portalDenied('Rider portal', 'Admin view: this page shows the rider dashboard of a rider account.');
  }
  if (!rec) {
    return `<section class="block wrap"><div class="panel" style="max-width:620px;margin:0 auto">
      <h2>Become a Morion Rider</h2>
      <p style="color:var(--muted);margin-top:0">Deliver market orders around Marinduque. Fee is kept by you. Admin reviews every application before the first job.</p>
      <form id="riderApply">
        <div class="grid2">
          <label class="field"><span>Full name</span><input name="name" value="${esc(u.name || '')}" required></label>
          <label class="field"><span>Mobile number</span><input name="phone" required placeholder="0917 000 0000"></label>
          <label class="field"><span>Town</span><select name="town">${TOWNS.map(t => `<option>${esc(t)}</option>`).join('')}</select></label>
          <label class="field"><span>Vehicle</span><select name="vehicle"><option>Motorcycle</option><option>Tricycle</option><option>Bicycle</option></select></label>
          <label class="field"><span>Plate number</span><input name="plate" required placeholder="ND 1234"></label>
        </div>
        <p class="formnote">Rider fee goes straight to you. MorionMarket keeps ₱0 from the delivery fee.</p>
        <button class="btn" type="submit">Send application</button>
      </form>
    </div></section>`;
  }
  if (rec.status !== 'approved') {
    return `<section class="block wrap"><div class="panel" style="text-align:center;max-width:560px;margin:0 auto">
      <p style="font-size:44px;margin:0">${rec.status === 'declined' ? '😕' : '⏳'}</p>
      <h2>${rec.status === 'declined' ? 'Application declined' : 'Application is under review'}</h2>
      <p style="color:var(--muted)">${rec.status === 'declined'
        ? esc(rec.reason || 'The admin needs more details. You can send a new application.')
        : 'The admin will check your details. You can take jobs once you are approved.'}</p>
      ${rec.status === 'declined' ? '<button class="btn" data-riderapply="1">Apply again</button>' : '<a class="btn line" href="#/">Back to the market</a>'}
    </div></section>`;
  }

  const mine = state.deliveries.filter(d => d.riderEmail === u.email);
  const active = mine.find(d => ['accepted', 'picked'].includes(d.status));
  const available = state.deliveries.filter(d => d.status === 'requested');
  const done = mine.filter(d => d.status === 'delivered');
  const earnings = done.reduce((a, d) => a + Number(d.fee || 0), 0);
  return `<section class="block wrap">
    <div class="acc-head">
      <div>
        <span class="kicker">Rider dashboard</span>
        <h2 style="margin:0">Hello, ${esc(rec.name.split(' ')[0])} 🛵</h2>
        <p style="margin:2px 0 0;color:var(--muted)">${esc(rec.town)} · ${esc(rec.vehicle)} · ${esc(rec.plate)}</p>
      </div>
      <div style="margin-left:auto"><span class="badge approved">approved rider</span></div>
    </div>

    <div class="stats">
      ${statBox('deliveries done', done.length)}
      ${statBox('earnings', peso(earnings))}
      ${statBox('rating', rec.rating ? rec.rating.toFixed(1) + '★' : 'new')}
      ${statBox('open jobs', available.length)}
    </div>

    ${active ? `<div class="panel" style="border-color:#e6cdb7;background:linear-gradient(120deg,#fff7ea,#fff)">
      <span class="kicker">My current job</span>
      <h2 style="margin:.2em 0">${esc(active.storeName)} → ${esc(active.buyerName)}</h2>
      <p style="color:var(--muted);margin-top:0">${esc(active.address)}, ${esc(active.town)} · fee <b>${peso(active.fee)}</b> · total to collect <b>${peso(active.total)}</b></p>
      <div class="split-actions">
        <button class="btn" data-ridernext="${active.id}">${active.status === 'accepted' ? 'Mark picked up' : 'Mark delivered'}</button>
        <button class="btn line" data-contact="${active.storeId}">Contact store</button>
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
function viewDrive() {
  const u = currentUser();
  if (!u) return portalGate('Sakay driver portal', 'Sign in to take ride bookings as a driver.', 'New drivers apply free. Admin checks every driver.');
  const role = roleOf(u);
  if (!['driver', 'admin'].includes(role)) {
    return portalDenied('Sakay driver portal', 'Your account is not a driver account. Apply on the COM Sakay page.');
  }
  const rec = driverRecord(u.email);
  if (!rec) {
    if (role === 'admin') return portalDenied('Sakay driver portal', 'Admin view: this page shows the driver dashboard of a driver account.');
    return `<section class="block wrap"><div class="panel" style="max-width:620px;margin:0 auto">
      <h2>Drive with COM Sakay</h2>
      <p style="color:var(--muted);margin-top:0">Tricycle, habal-habal or van. Fees are kept by the driver. Admin reviews every application.</p>
      <form id="driverApply" data-vehicle="${esc(vehOf(VEHICLES[0].key).key)}">
        <div class="grid2">
          <label class="field"><span>Full name</span><input name="name" value="${esc(u.name || '')}" required></label>
          <label class="field"><span>Mobile number</span><input name="phone" required placeholder="0917 000 0000"></label>
          <label class="field"><span>Town</span><select name="town">${TOWNS.map(t => `<option>${esc(t)}</option>`).join('')}</select></label>
          <label class="field"><span>Vehicle</span><select name="vehicle">${VEHICLES.map(v => `<option value="${v.key}">${v.name}</option>`).join('')}</select></label>
          <label class="field"><span>Plate number</span><input name="plate" required placeholder="TR 1234"></label>
        </div>
        <button class="btn" type="submit">Send application</button>
      </form>
    </div></section>`;
  }
  if (rec.status !== 'approved') {
    return `<section class="block wrap"><div class="panel" style="text-align:center;max-width:560px;margin:0 auto">
      <p style="font-size:44px;margin:0">${rec.status === 'declined' ? '😕' : '⏳'}</p>
      <h2>${rec.status === 'declined' ? 'Application declined' : 'Application is under review'}</h2>
      <p style="color:var(--muted)">${rec.status === 'declined'
        ? esc(rec.reason || 'The admin needs more details. You can send a new application.')
        : 'The admin will check your details. You can take rides once you are approved.'}</p>
      ${rec.status === 'declined' ? '<button class="btn" data-driverapply="1">Apply again</button>' : '<a class="btn line" href="#/sakay">Back to COM Sakay</a>'}
    </div></section>`;
  }

  const v = vehOf(rec.vehicle);
  const mine = state.rides.filter(r => r.driverEmail === u.email);
  const active = mine.find(r => ['accepted', 'ongoing'].includes(r.status));
  const available = state.rides.filter(r => r.status === 'requested');
  const done = mine.filter(r => r.status === 'done');
  const earnings = done.reduce((a, r) => a + Number(r.fare || 0), 0);
  return `<section class="block wrap">
    <div class="acc-head">
      <div>
        <span class="kicker">Sakay driver dashboard</span>
        <h2 style="margin:0">Hello, ${esc(rec.name.split(' ')[0])} ${v.ico}</h2>
        <p style="margin:2px 0 0;color:var(--muted)">${esc(rec.town)} · ${v.name} · ${esc(rec.plate)}</p>
      </div>
      <div style="margin-left:auto"><span class="badge approved">approved driver</span></div>
    </div>

    <div class="stats">
      ${statBox('rides done', done.length)}
      ${statBox('earnings', peso(earnings))}
      ${statBox('rating', rec.rating ? rec.rating.toFixed(1) + '★' : 'new')}
      ${statBox('open rides', available.length)}
    </div>

    ${active ? `<div class="panel" style="border-color:#e6cdb7;background:linear-gradient(120deg,#fff7ea,#fff)">
      <span class="kicker">My current ride</span>
      <h2 style="margin:.2em 0">${esc(active.from)} → ${esc(active.to)}</h2>
      <p style="color:var(--muted);margin-top:0">${esc(active.buyerName)} · ${esc(active.phone)} · fare <b>${peso(active.fare)}</b></p>
      <div class="split-actions">
        <button class="btn" data-ridenext="${active.id}">${active.status === 'accepted' ? 'Start the trip' : 'Finish the trip'}</button>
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
          <h2>Drive with COM Sakay</h2>
          <p style="color:var(--muted);margin-top:0">Use your tricycle, habal-habal or van. Keep every fare.</p>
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
        <form id="deliverBook">
          <label class="field"><span>Store</span><select name="storeId">${stores.map(s => `<option value="${s.id}" ${s.id === (s0 && s0.id) ? 'selected' : ''}>${esc(s.name)} · ${esc(s.town)}</option>`).join('')}</select></label>
          <div class="grid2">
            <label class="field"><span>Your name</span><input name="name" required value="${esc(u ? u.name : '')}" placeholder="Juan Dela Cruz"></label>
            <label class="field"><span>Mobile number</span><input name="phone" required placeholder="0917 000 0000"></label>
            <label class="field"><span>Drop-off town</span><select name="town">${TOWNS.map(t => `<option>${esc(t)}</option>`).join('')}</select></label>
            <label class="field"><span>Order total (₱)</span><input name="total" type="number" min="0" value="0"></label>
          </div>
          <label class="field"><span>Full address</span><input name="address" required placeholder="Purok, barangay, landmark"></label>
          <label class="field"><span>Note for the store</span><input name="note" placeholder="e.g. 1 kg pork belly"></label>
          <div class="product" style="margin-bottom:12px;background:#fff7ea"><span>Rider fee</span><b id="deliverFee">₱25</b></div>
          <button class="btn" type="submit">Request a rider</button>
          <p class="formnote">Pay the store and the rider in cash or by GCash on delivery.</p>
        </form>
      </div>
      <div>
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
          <p style="color:var(--muted);margin-top:0">Keep every delivery fee. Work around your town.</p>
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
}

function deliverUpdateFee() {
  const form = $('#deliverBook');
  if (!form) return;
  const s = state.stores.find(x => x.id === form.storeId.value);
  const fee = s ? deliveryFee(s.town, form.town.value) : 25;
  $('#deliverFee').textContent = peso(fee);
}

function portalMounted() {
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
    deliver.addEventListener('change', deliverUpdateFee);
    deliver.addEventListener('submit', e => {
      e.preventDefault();
      const fd = new FormData(deliver);
      const s = state.stores.find(x => x.id === fd.get('storeId'));
      if (!s) return;
      const u = currentUser();
      const fee = deliveryFee(s.town, String(fd.get('town')));
      state.deliveries.push({
        id: uid('d'), storeId: s.id, storeName: s.name, buyerEmail: u ? u.email : '',
        buyerName: String(fd.get('name')).trim(), phone: String(fd.get('phone')).trim(),
        town: String(fd.get('town')), address: String(fd.get('address')).trim(),
        note: String(fd.get('note') || '').trim(), fee, total: Number(fd.get('total')) || 0,
        status: 'requested', riderEmail: '', date: new Date().toISOString().slice(0, 10)
      });
      save();
      toast('Rider requested. Watch the status in your account.', 'ok');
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
      s.photo = String(fd.get('photo') || '');
      s.paused = !!fd.get('paused');
      save(); render();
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
      state.riders.push({
        email: u.email, name: String(fd.get('name')).trim(), phone: String(fd.get('phone')).trim(),
        town: String(fd.get('town')), vehicle: String(fd.get('vehicle')), plate: String(fd.get('plate')).trim(),
        status: 'pending', rating: 0, joined: new Date().toISOString().slice(0, 10)
      });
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
      state.drivers.push({
        email: u.email, name: String(fd.get('name')).trim(), phone: String(fd.get('phone')).trim(),
        town: String(fd.get('town')), vehicle: String(fd.get('vehicle')), plate: String(fd.get('plate')).trim(),
        status: 'pending', rating: 0, joined: new Date().toISOString().slice(0, 10)
      });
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

  // seller products
  const prod = t.closest('[data-prod]');
  if (prod) {
    e.preventDefault();
    const s = state.stores.find(x => x.id === prod.dataset.store);
    if (!s) return;
    const i = prod.dataset.i != null ? Number(prod.dataset.i) : -1;
    const act = prod.dataset.prod;
    if (act === 'del') {
      if (confirm('Delete this product?')) {
        s.products.splice(i, 1); save(); render(); toast('Product deleted.');
      }
      return;
    }
    const p = i >= 0 ? s.products[i] : ['', ''];
    openModal(`<div class="modal-body">
      <h3>${i >= 0 ? 'Edit product' : 'Add product'}</h3>
      <form id="prodForm" data-store="${s.id}" data-i="${i}">
        <label class="field"><span>Product name</span><input name="name" required value="${esc(p[0])}"></label>
        <label class="field"><span>Price (₱)</span><input name="price" type="number" min="0" required value="${p[1] !== '' ? esc(p[1]) : ''}"></label>
        <div class="modal-actions"><button class="btn" type="submit">Save</button></div>
      </form></div>`, false);
    $('#prodForm').addEventListener('submit', ev => {
      ev.preventDefault();
      const fd = new FormData(ev.target);
      const name = String(fd.get('name')).trim();
      const price = Number(fd.get('price')) || 0;
      if (i >= 0) s.products[i] = [name, price];
      else s.products.push([name, price]);
      save(); closeModal(); render(); toast('Product saved.', 'ok');
    });
    return;
  }

  // rider
  const applyRider = t.closest('[data-riderapply]');
  if (applyRider) {
    const u = currentUser();
    const rec = riderRecord(u.email);
    if (rec) rec.status = 'pending';
    save(); render(); return;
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
    d.status = d.status === 'accepted' ? 'picked' : 'delivered';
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
