// MorionMarket — views, routing, sign-in and store browsing.

/* ---------- header ---------- */
function renderHeader() {
  const u = currentUser();
  const slot = $('#authSlot');
  if (u) {
    const initials = (u.name || u.email).trim().slice(0, 1).toUpperCase();
    const role = roleOf(u);
    const portalLink = role === 'seller' ? '<a href="#/seller">My store</a>' + (typeof sfHeaderLink === 'function' ? sfHeaderLink() : '')
      : role === 'rider' ? '<a href="#/rider">Rider jobs</a>'
      : role === 'driver' ? '<a href="#/drive">Sakay jobs</a>' : '';
    slot.innerHTML = portalLink + `<a href="#/messages" class="mm-nav-link">💬 Messages <span class="mm-badge" data-mm-badge hidden></span></a><a href="#/account">Account</a><button type="button" class="dp-notif-btn" id="dpNotifBtn" aria-label="Notifications">🔔<span class="dp-notif-dot" id="dpNotifCount" hidden>0</span></button><span class="auth-chip">
      <span class="avatar">${esc(initials)}</span>
      <span class="who">${esc((u.name || u.email).split(' ')[0])}<small>${esc(roleOf(u))}</small></span>
      ${isAdmin() ? '<a class="admin-pill" href="#/admin">Admin</a>' : ''}
      <button class="btn sm line" data-signout>Sign out</button>
    </span>`;
  } else {
    slot.innerHTML = '<button class="btn sm line" id="navSignin">Sign in</button>';
  }
  const promo = $('#promoBar');
  if (state.site.promoOn && state.site.promo) {
    promo.hidden = false;
    $('#promoText').textContent = state.site.promo;
  } else {
    promo.hidden = true;
  }
  $('#footGcash').textContent = state.site.gcash || 'ask the admin';
  if (typeof MMMessages === 'object' && typeof MMMessages.refreshBadge === 'function') { try { MMMessages.refreshBadge(); } catch (e) { /* ignore */ } }
  const note = $('#footNote');
  if (note) {
    note.textContent = (window.MMDB && MMDB.online)
      ? 'Live marketplace of Marinduque. Stores and prices come from the database.'
      : 'Demo mode: data is saved in this browser only. Password sign-in here is not secure.';
  }
}

/* ---------- routing ---------- */
function routeInfo() {
  const hasHash = location.hash && location.hash.length > 1;
  if (hasHash) {
    const raw = location.hash.replace(/^#\/?/, '');
    const [rawPath, qs] = raw.split('?');
    const path = (rawPath || '').replace(/\/{2,}/g, '/').replace(/^\/+|\/+$/g, '');
    return { path, params: new URLSearchParams(qs || ''), fromPathname: false };
  }
  const cleanPath = (location.pathname || '').replace(/\/{2,}/g, '/').replace(/^\/+|\/+$/g, '');
  const path = cleanPath && cleanPath.toLowerCase() !== 'index.html' ? cleanPath : '';
  return { path, params: new URLSearchParams(location.search || ''), fromPathname: !!path };
}

function render() {
  if (window.__mmTimer) { clearInterval(window.__mmTimer); window.__mmTimer = null; }
  applyAccent();
  if (typeof backfillStorefronts === 'function') backfillStorefronts();
  renderHeader();
  const { path, params, fromPathname } = routeInfo();
  if (fromPathname && path && typeof history.replaceState === 'function') {
    const qs = params.toString();
    history.replaceState(null, '', '/#/' + path + (qs ? '?' + qs : ''));
  }
  const view = $('#view');
  const parts = path.split('/').filter(Boolean);
  const head = (parts[0] || '').toLowerCase();

  if (path === '') view.innerHTML = viewHome();
  else if (head === 'stores') view.innerHTML = viewStores(params);
  else if (head === 'store' && parts[1]) view.innerHTML = viewStore(safeDecode(parts[1]));
  else if (head === 'storefronts') view.innerHTML = typeof viewStorefronts === 'function' ? viewStorefronts(params) : notFound();
  else if (head === 'storefront' && parts[1]) view.innerHTML = typeof viewStorefront === 'function' ? viewStorefront(safeDecode(parts[1]), params) : notFound();
  else if (head === 'account') view.innerHTML = viewAccount();
  else if (head === 'rewards') view.innerHTML = (typeof MMSuki === 'object' ? MMSuki.customerCenter() : notFound());
  else if (head === 'seller' && parts[1] === 'loyalty') view.innerHTML = (typeof MMSuki === 'object' ? MMSuki.sellerLoyalty() : notFound());
  else if (head === 'seller' && parts[1] === 'promotions') view.innerHTML = (typeof MMPromotions === 'object' ? MMPromotions.sellerCenter(myStore() ? myStore().id : null) : notFound());
  else if (head === 'seller' && parts[1] === 'analytics') view.innerHTML = (typeof MMAnalytics === 'object' ? MMAnalytics.sellerDashboard(myStore() ? myStore().id : null) : notFound());
  else if (head === 'seller' && parts[1] === 'orders') view.innerHTML = (typeof MMOrders === 'object' ? MMOrders.sellerOrders(myStore() ? myStore().id : null) : notFound());
  else if (head === 'seller' && parts[1] === 'messages') view.innerHTML = (typeof MMMessages === 'object' ? MMMessages.sellerMessages() : notFound());
  else if (head === 'messages' && parts[1]) view.innerHTML = (typeof MMMessages === 'object' ? MMMessages.conversationView(safeDecode(parts[1])) : notFound());
  else if (head === 'messages') view.innerHTML = (typeof MMMessages === 'object' ? MMMessages.messagesCenter() : notFound());
  else if (head === 'support' && parts[1] === 'new') view.innerHTML = (typeof MMMessages === 'object' ? MMMessages.supportNew() : notFound());
  else if (head === 'support' && parts[1]) view.innerHTML = (typeof MMMessages === 'object' ? MMMessages.supportView(safeDecode(parts[1])) : notFound());
  else if (head === 'support') view.innerHTML = (typeof MMMessages === 'object' ? MMMessages.supportCenter() : notFound());
  else if (head === 'orders') view.innerHTML = (typeof MMOrders === 'object' ? MMOrders.customerOrders() : notFound());
  else if (head === 'order' && parts[1]) view.innerHTML = (typeof MMOrders === 'object' ? MMOrders.orderDetail(safeDecode(parts[1])) : notFound());
  else if (head === 'seller') view.innerHTML = viewSeller();
  else if (head === 'promotions') view.innerHTML = (typeof MMPromotions === 'object' ? MMPromotions.customerCenter(parts[1] ? safeDecode(parts[1]) : null) : notFound());
  else if (head === 'rider') view.innerHTML = viewRider();
  else if (head === 'drive') view.innerHTML = viewDrive();
  else if (head === 'sakay') view.innerHTML = viewSakay();
  else if (head === 'deliver') view.innerHTML = viewDeliver(params);
  else if (head === 'digital') view.innerHTML = typeof MMDigital === 'object' ? MMDigital.renderRoute(path, params) : notFound();
  else if (head === 'services' || head === 'service') view.innerHTML = typeof MMServices === 'object' ? MMServices.renderRoute(path, params) : notFound();
  else if (head === 'jobs' || head === 'job') view.innerHTML = typeof MMJobs === 'object' ? MMJobs.renderRoute(path, params) : notFound();
  else if (head === 'map') view.innerHTML = typeof viewMap === 'function' ? viewMap() : notFound();
  else if (head === 'app') view.innerHTML = typeof MMPwa === 'object' ? MMPwa.viewAppPage() : notFound();
  else if (head === 'admin') {
    if (!currentUser()) {
      view.innerHTML = typeof portalGate === 'function'
        ? portalGate('Admin dashboard', 'Sign in with your owner account to open the Admin dashboard.')
        : notFound();
    } else if (!isAdmin()) {
      view.innerHTML = typeof portalDenied === 'function'
        ? portalDenied('Owner access only', 'Only the MorionMarket owner account can open the Admin dashboard.')
        : notFound();
    } else {
      view.innerHTML = typeof viewAdmin === 'function' ? viewAdmin() : notFound();
    }
  }
  else view.innerHTML = notFound();

  window.scrollTo({ top: 0, behavior: 'instant' in window ? 'instant' : 'auto' });
  if (head === 'stores') paintStores(params);
  if (head === 'storefronts' && typeof mountStorefronts === 'function') mountStorefronts();
  if (head === 'storefront' && parts[1] && typeof mountStorefront === 'function') {
    const sfStore = sfFindStore(safeDecode(parts[1]));
    if (sfStore) mountStorefront(sfStore, params);
  }
  if (head === 'admin' && isAdmin() && typeof adminMounted === 'function') adminMounted();
  if (['seller', 'rider', 'drive', 'sakay', 'deliver'].includes(head) && typeof portalMounted === 'function') portalMounted();
  if (path === '') startCountdown();
  if (head === 'store' && parts[1]) {
    const storeId = safeDecode(parts[1]);
    attachReviewForm(storeId);
    attachSellerReviewForm(storeId);
    attachQaHandlers(storeId);
  }
  if (head === 'account') attachFeedbackForm();
  if ((head === 'messages' || head === 'support' || (head === 'seller' && parts[1] === 'messages')) && typeof MMMessages === 'object' && typeof MMMessages.mount === 'function') MMMessages.mount();
  if ((head === 'promotions' || (head === 'seller' && parts[1] === 'promotions')) && typeof MMPromotions !== 'undefined' && typeof MMPromotions.mount === 'function') MMPromotions.mount();
  if ((head === 'seller' && parts[1] === 'analytics') && typeof MMAnalytics !== 'undefined' && typeof MMAnalytics.mount === 'function') MMAnalytics.mount();
  if (typeof mountMaps === 'function') mountMaps();
}

function notFound() {
  return `<section class="block wrap"><div class="panel" style="text-align:center">
    <p style="font-size:52px;margin:0">🎭</p>
    <h2>Page not found</h2>
    <p style="color:var(--muted)">That page is not here. Go back to the market.</p>
    <a class="btn" href="#/">Back to home</a>
  </div></section>`;
}

/* ---------- live hours helpers ---------- */
function renderHoursMarkup(s, mode) {
  const st = storeHoursStatus(s);
  if (mode === 'qv-badge') {
    return `<span class="hours-badge ${st.statusClass}"><span class="hours-dot" aria-hidden="true"></span><span>${esc(st.label)}</span></span>`;
  }
  if (mode === 'qv-row') {
    return `<span class="hours-badge ${st.statusClass}"><span class="hours-dot" aria-hidden="true"></span><span>${esc(st.label)}</span></span><span class="hours-hint">${esc(st.detail)} · ${esc(st.rangeText)}</span>`;
  }
  if (mode === 'page') {
    return `<span class="open-dot ${st.statusClass}">${esc(st.label)} · ${esc(st.detail)} (${esc(st.rangeText)})</span>`;
  }
  return `<span class="hours-badge ${st.statusClass}"><span class="hours-dot" aria-hidden="true"></span><span>${esc(st.label)}</span></span><span class="hours-hint">${esc(st.detail)}</span>`;
}

function refreshLiveStoreHours() {
  $$('[data-hours-store]').forEach(el => {
    const s = state.stores.find(x => x.id === el.dataset.hoursStore && !x.hidden);
    if (!s) return;
    el.innerHTML = renderHoursMarkup(s, el.dataset.hoursMode || 'card');
  });
}

/* ---------- shared cards ---------- */
function storeCard(s) {
  const c = catOf(s.cat);
  const rating = storeRating(s);
  const rs = storeReviews(s);
  const low = cheapest(s);
  const fav = isFav(s.id);
  const photo = safeCssUrl(s.photo);
  const cover = photo
    ? `style="background-image:linear-gradient(rgba(0,0,0,.15),rgba(0,0,0,.35)),url('${esc(photo)}')"`
    : '';
  return `<article class="store" data-quick-store="${esc(s.id)}">
    <button type="button" class="fav" data-fav="${esc(s.id)}" aria-label="${fav ? 'Remove from favorites' : 'Save store'}">${fav ? '♥' : '♡'}</button>
    <div class="cover" ${cover}>${s.photo ? '' : c.ico}</div>
    <div class="body">
      <div class="tagrow"><span class="tag">${esc(c.name)}</span>${verifyBadge(s, 'Verified')}</div>
      <h3><a href="#/store/${encodeURIComponent(s.id)}">${esc(s.name)}</a></h3>
      <p class="tagline">${esc(s.tagline)}</p>
      <div class="store-hours" data-hours-store="${esc(s.id)}" data-hours-mode="card">${renderHoursMarkup(s, 'card')}</div>
      <div class="stars">${stars(rating)} <span>${rating ? rating.toFixed(1) : 'New'}${
        rs.length ? ` · ${rs.length} review${rs.length > 1 ? 's' : ''}` : ' · no reviews yet'
      }</span></div>
      <p class="loc">📍 ${esc(s.barangay)}, ${esc(s.town)}</p>
      ${low ? `<p class="from">from <b>${peso(low[1])}</b></p>` : ''}
      <div class="store-actions">
        <button type="button" class="btn sm line" data-quick-store="${esc(s.id)}">Quick view</button>
        <a class="btn sm" href="#/store/${encodeURIComponent(s.id)}">View store</a>
        ${typeof sfStatus === 'function' && sfStatus(s) === 'published' ? `<a class="btn sm line" href="#/storefront/${encodeURIComponent(ensureStoreSlug(s))}">Storefront</a>` : ''}
      </div>
    </div>
  </article>`;
}

function townCard(name) {
  const n = liveStores().filter(s => s.town === name).length;
  return `<button class="town ${n ? 'has' : ''}" data-town="${esc(name)}">📍 ${esc(name)} <span class="n">${n}</span></button>`;
}

function catCard(c) {
  const n = liveStores().filter(s => s.cat === c.key).length;
  return `<button class="cat" data-cat="${c.key}"><span class="ico">${c.ico}</span>
    <span><b>${esc(c.name)}</b><small>${esc(c.fil)} · ${n} ${n === 1 ? 'store' : 'stores'}</small></span></button>`;
}

/* ---------- home ---------- */
function emptyMarketPanel() {
  return `<section class="block wrap">
    <div class="panel empty-market">
      <div class="em-art">🏪</div>
      <div>
        <span class="kicker">Bagong merkado</span>
        <h2 style="margin:4px 0 6px">Wala pang store dito. Ikaw ang una.</h2>
        <p style="color:var(--muted);margin:0 0 14px">MorionMarket has no sample store on purpose. Every store here is real, and the admin approves it first. Send your request and become the first suki in your town.</p>
        <div class="split-actions">
          <button class="btn" data-sell="1">Create my storefront — ${peso(state.site.price)}/month</button>
          <a class="btn line" href="#/account">Create a buyer account</a>
        </div>
      </div>
    </div>
  </section>`;
}

function viewHome() {
  const s = state.site;
  const live = liveStores();
  const photos = (s.heroPhotos && s.heroPhotos.length ? s.heroPhotos : [IMGS.moriones]).slice(0, 3).map(safeCssUrl).filter(Boolean);
  const featured = live.filter(x => x.featured).slice(0, 4);
  const newest = live.filter(x => !x.featured).slice(-3).reverse();
  const verified = live.filter(isVerified);
  const townsWithStores = TOWNS.filter(t => live.some(x => x.town === t)).length;
  const products = live.reduce((a, x) => a + (x.products ? x.products.length : 0), 0);

  return `
  <section class="hero">
    <div class="hero-bg">${photos.map(p => `<i style="background-image:url('${esc(p)}')"></i>`).join('')}</div>
    <div class="wrap hero-in">
      <p class="pill">${esc(s.badge)}</p>
      <h1>${esc(s.headline)} <em>${esc(s.headline2)}</em></h1>
      <p class="hero-lead">${esc(s.sub)}</p>
      <form class="search" id="heroSearch">
        <label class="sr" for="heroQ">Search</label>
        <input id="heroQ" type="search" placeholder="Search a store, product or barangay…" autocomplete="off">
        <button class="btn" type="submit">Search</button>
      </form>
      <div class="chips">
        <span style="align-self:center;font-size:12.5px;color:#f7dcc7;margin-right:2px">Trending:</span>
        <button class="chip" data-q="bigas">Bigas</button>
        <button class="chip" data-q="isda">Isda</button>
        <button class="chip" data-q="pandesal">Pandesal</button>
        <button class="chip" data-q="hardware">Hardware</button>
        <button class="chip" data-q="laundry">Laundry</button>
      </div>
      <div class="hero-cta">
        <a class="btn sun" href="#/stores">Browse stores</a>
        <a class="btn ghost" href="#/services">Browse services</a>
        <button class="btn ghost" data-sell="1">Create my storefront — ${peso(s.price)}/month</button>
      </div>
      <div class="stat-row">
        <div class="stat"><b>${live.length}</b><small>stores online</small></div>
        <div class="stat"><b>${townsWithStores}</b><small>towns covered</small></div>
        <div class="stat"><b>${products}</b><small>products listed</small></div>
        <div class="stat"><b>${peso(s.price)}</b><small>storefront / month</small></div>
      </div>
    </div>
  </section>

  ${live.length ? '' : emptyMarketPanel()}

  <section class="block wrap">
    <div class="block-head">
      <h2>📍 Find your town</h2>
      <p>Six towns, one market. Pick your town to see nearby stores.</p>
    </div>
    <div class="towns">${TOWNS.map(townCard).join('')}</div>
  </section>

  ${live.length && (s.dealText || s.dealPrice > 0) ? `<section class="block wrap">
    <div class="deal">
      <div class="deal-body">
        <span class="kicker">Deal of the day</span>
        <h2>${esc(s.dealText)}</h2>
        <p>Fresh from the pier, and the price holds until midnight.</p>
        <div><span class="price">${peso(s.dealPrice)}</span>${Number(s.dealOld) > 0 ? `<span class="old">${peso(s.dealOld)}</span>` : ''}</div>
        <div class="countdown" id="dealCountdown">
          <div><span data-hh>00</span><small>hours</small></div>
          <div><span data-mm>00</span><small>mins</small></div>
          <div><span data-ss>00</span><small>secs</small></div>
        </div>
        <a class="btn sun" href="#/stores?deals=1">See low-budget finds</a>
      </div>
      <div class="deal-img" style="background-image:linear-gradient(rgba(58,10,18,.15),rgba(58,10,18,.4)),url('${IMGS.poctoy}')"></div>
    </div>
  </section>` : ''}

  <section class="block wrap">
    <div class="block-head row">
      <div><h2>Search by category</h2><p>From karne to hardware, all in one page.</p></div>
      <a class="btn sm line" href="#/stores">See all stores</a>
    </div>
    <div class="cats">${CATS.slice(0, 12).map(catCard).join('')}</div>
  </section>

  ${featured.length ? `<section class="block wrap">
    <div class="block-head row">
      <div><h2>Featured suki</h2><p>Stores with good ratings and fast replies.</p></div>
      <a class="btn sm line" href="#/stores">See all →</a>
    </div>
    <div class="stores">${featured.map(storeCard).join('')}</div>
  </section>` : ''}

  ${verified.length ? `<section class="block wrap">
    <div class="block-head row">
      <div><h2>✔ Verified suki</h2><p>Business permit, owner ID, selfie and store photo, checked by the admin.</p></div>
      <a class="btn sm line" href="#/map">Open the map</a>
    </div>
    <div class="stores">${verified.slice(0, 4).map(storeCard).join('')}</div>
  </section>` : ''}

  ${newest.length ? `<section class="block wrap">
    <div class="block-head"><h2>New this week</h2><p>Fresh sellers who just joined the market.</p></div>
    <div class="stores">${newest.map(storeCard).join('')}</div>
  </section>` : ''}

  <section class="block wrap">
    <div class="block-head"><h2>Marinduque, up close</h2><p>The festival, the sea and the mountain around our market.</p></div>
    <div class="disc">
      <figure><img src="${IMGS.moriones}" alt="Moriones festival mask in Marinduque" loading="lazy"><figcaption><b>Moriones</b>The mask and helmet of the Lenten festival, the heart of our brand.</figcaption></figure>
      <figure><img src="${IMGS.cathedral}" alt="Boac Cathedral" loading="lazy"><figcaption><b>Boac Cathedral</b>The old church at the center of the capital town.</figcaption></figure>
      <figure><img src="${IMGS.poctoy}" alt="Poctoy Pier in Torrijos" loading="lazy"><figcaption><b>Poctoy Pier, Torrijos</b>Boats, fish and the road to the white beach.</figcaption></figure>
      <figure><img src="${IMGS.malindig}" alt="Mount Malindig" loading="lazy"><figcaption><b>Mount Malindig</b>The green giant that watches over the island.</figcaption></figure>
      <figure><img src="${IMGS.coast}" alt="Coast of Marinduque" loading="lazy"><figcaption><b>Island coast</b>Quiet beaches minutes away from the market.</figcaption></figure>
    </div>
  </section>

  <section class="block wrap" id="delivery">
    <div class="split">
      <div class="split-ico">🛵</div>
      <div>
        <h2>Morion Padala — delivery around the town</h2>
        <p>Tap <b>Deliver with Morion Padala</b> at checkout. A local rider picks up your order, sends updates, and you pay cash or GCash when it arrives. Rider fee starts at <b>₱20</b> inside the town center.</p>
        <p>A COM Rider pays <b>${peso(s.riderPrice)} a month</b> to take delivery jobs. No platform fee: the rider keeps 100% of the delivery fee.</p>
        <div class="split-actions">
          <a class="btn" href="#/deliver">Order now</a>
          <a class="btn line" href="#/rider">Become a rider</a>
        </div>
      </div>
    </div>
  </section>

  <section class="block wrap">
    <div class="split">
      <div class="split-ico">🏍️</div>
      <div>
        <h2>Morion Sakay — rides to the next town</h2>
        <p>Tricycle, habal-habal or van. See the fare before you book and pay the driver at the end. All drivers are listed with a plate number and a rating.</p>
        <p>A COM Sakay driver pays <b>${peso(s.riderPrice)} a month</b> to take ride bookings.</p>
        <div class="split-actions">
          <a class="btn" href="#/sakay">Book a ride</a>
          <a class="btn line" href="#/drive">Drive with Morion Sakay</a>
        </div>
      </div>
    </div>
  </section>

  <section class="block wrap">
    <div class="trust">
      <div class="card"><b>💸 Low budget, always</b><p>Buying is free. A store pays ${peso(s.price)} a month. A rider or a COM Sakay driver pays ${peso(s.riderPrice)} a month.</p></div>
      <div class="card"><b>🤝 Straight to the suki</b><p>Chat and pay the owner. No middleman, no hidden fee.</p></div>
      <div class="card"><b>📍 Near you</b><p>Filter by town and barangay. Same-day pickup or delivery.</p></div>
      <div class="card"><b>✔ Verified badge</b><p>The admin checks the business permit, the ID and the store photo before the badge goes on.</p></div>
    </div>
  </section>

  <section class="block wrap">
    <div class="two">
      <div class="card">
        <h2>🛍️ For buyers — free</h2>
        <ol class="steps">
          <li><b>Create a free account.</b> Save your favorite stores.</li>
          <li><b>Compare.</b> See photos, prices and reviews from other buyers.</li>
          <li><b>Order or ask.</b> Message the store or call the number on the page.</li>
          <li><b>Rate the store.</b> A good review helps the suki grow.</li>
        </ol>
        <a class="btn" href="#/stores">Start browsing</a>
      </div>
      <div class="card">
        <h2>🏪 For store owners — ${peso(s.price)}/month</h2>
        <ol class="steps">
          <li><b>Send your store request.</b> A store owner or an online shop owner pays ${peso(s.price)} a month for a storefront. Name, town and contact number.</li>
          <li><b>Wait for approval.</b> Our admin reviews every request.</li>
          <li><b>Pay ${peso(s.price)} by GCash.</b>${s.gcash ? ' ' + esc(s.gcash) + '.' : ''}</li>
          <li><b>Go live for 30 days.</b> Add products, prices and photos any time.</li>
        </ol>
        <button class="btn sun" data-sell="1">Create my storefront</button>
      </div>
    </div>
  </section>`;
}

function startCountdown() {
  const box = $('#dealCountdown');
  if (!box) return;
  const tick = () => {
    const now = new Date();
    const end = new Date(now);
    end.setHours(24, 0, 0, 0);
    let diff = Math.max(0, end - now);
    const hh = String(Math.floor(diff / 3600000)).padStart(2, '0');
    const mm = String(Math.floor(diff / 60000) % 60).padStart(2, '0');
    const ss = String(Math.floor(diff / 1000) % 60).padStart(2, '0');
    const el = $('#dealCountdown');
    if (!el) { clearInterval(window.__mmTimer); return; }
    const hhEl = $('[data-hh]', el), mmEl = $('[data-mm]', el), ssEl = $('[data-ss]', el);
    if (hhEl) hhEl.textContent = hh;
    if (mmEl) mmEl.textContent = mm;
    if (ssEl) ssEl.textContent = ss;
  };
  tick();
  window.__mmTimer = setInterval(tick, 1000);
}

/* ---------- stores list ---------- */
function viewStores(params) {
  const q = params.get('q') || '';
  const town = params.get('town') || '';
  const cat = params.get('cat') || '';
  const deals = params.get('deals') === '1';
  return `<section class="block wrap">
    <div class="block-head">
      <h2>${deals ? 'Low-budget finds' : 'All stores'}</h2>
      <p>${deals ? 'Stores with an item under ₱100.' : 'Every store and stall of MorionMarket.'}</p>
      <p style="margin-top:6px"><a class="btn sm line" href="#/storefronts">Browse digital storefronts →</a></p>
    </div>
    <form class="filters" id="filterForm">
      <input type="search" id="fq" placeholder="Search store, product or barangay…" value="${esc(q)}">
      <select id="ftown">
        <option value="">All towns</option>
        ${TOWNS.map(t => `<option value="${esc(t)}" ${town === t ? 'selected' : ''}>${esc(t)}</option>`).join('')}
      </select>
      <select id="fcat">
        <option value="">All categories</option>
        ${CATS.map(c => `<option value="${c.key}" ${cat === c.key ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}
      </select>
      <select id="fsort">
        <option value="rating">Top rated</option>
        <option value="cheap">Lowest price</option>
        <option value="name">Name A–Z</option>
      </select>
    </form>
    <div class="stores" id="storeGrid"></div>
    <p class="empty" id="storeEmpty" hidden>No store matches this search. Try another town or category.</p>
  </section>`;
}

function paintStores(params) {
  const grid = $('#storeGrid');
  if (!grid) return;
  const p = params || routeInfo().params;
  const deals = p.get('deals') === '1';
  const q = ($('#fq')?.value || p.get('q') || '').trim().toLowerCase();
  const town = $('#ftown')?.value ?? (p.get('town') || '');
  const cat = $('#fcat')?.value ?? (p.get('cat') || '');
  const sort = $('#fsort')?.value || 'rating';

  let list = liveStores().filter(s => {
    if (town && s.town !== town) return false;
    if (cat && s.cat !== cat) return false;
    if (deals && !(s.products || []).some(pr => Number(pr[1]) <= 100)) return false;
    if (q) {
      const hay = [s.name, s.tagline, s.barangay, s.town, catOf(s.cat).name, catOf(s.cat).fil,
        ...(s.products || []).map(pr => pr[0])].join(' ').toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  if (sort === 'rating') list.sort((a, b) => storeRating(b) - storeRating(a));
  if (sort === 'name') list.sort((a, b) => a.name.localeCompare(b.name));
  if (sort === 'cheap') list.sort((a, b) => {
    const av = cheapest(a), bv = cheapest(b);
    return (av ? av[1] : 1e9) - (bv ? bv[1] : 1e9);
  });

  grid.innerHTML = list.map(storeCard).join('');
  const empty = $('#storeEmpty');
  if (empty) {
    empty.hidden = list.length > 0;
    empty.textContent = !list.length && !liveStores().length
      ? 'No store yet. A seller sends the request from the home page, and the admin approves it.'
      : 'No store matches this search. Try another town or category.';
  }
}

/* ---------- store page ---------- */
function viewStore(id) {
  const s = state.stores.find(x => x.id === id && !x.hidden);
  if (!s) return notFound();
  const c = catOf(s.cat);
  const rating = storeRating(s);
  const rs = storeReviews(s);
  const fav = isFav(s.id);
  const photo = safeCssUrl(s.photo);
  const cover = photo
    ? `style="background-image:linear-gradient(rgba(0,0,0,.2),rgba(0,0,0,.45)),url('${esc(photo)}')"`
    : '';
  return `<section class="block wrap">
    <p style="margin:0 0 12px"><a href="#/stores">← All stores</a></p>
    <div class="store-hero">
      <div class="store-cover${s.photo ? ' cover-anim' : ''}" ${cover}>${s.photo ? '' : c.ico}</div>
      <div class="store-head">
        <span class="tag">${esc(c.name)} · ${esc(c.fil)}</span>
        <h1>${esc(s.name)}</h1>
        ${isVerified(s) ? `<p style="margin:.2em 0 .5em">${verifyBadge(s, 'Verified seller')}</p>` : ''}
        <div class="stars">${stars(rating)} <span>${rating ? rating.toFixed(1) : 'New'} · ${rs.length} review${rs.length === 1 ? '' : 's'}</span></div>
        <p style="margin:.5em 0 0;color:var(--muted)">${esc(s.tagline)}</p>
        <div class="store-meta">
          <span>📍 ${esc(s.barangay)}, ${esc(s.town)}, Marinduque</span>
          <span data-hours-store="${esc(s.id)}" data-hours-mode="page">${renderHoursMarkup(s, 'page')}</span>
          <span>💸 Low-budget picks</span>
        </div>
        <div class="split-actions" style="margin-top:14px">
          <button class="btn" data-contact="${esc(s.id)}">Message seller</button>
          <button class="btn line" data-fav="${esc(s.id)}">${fav ? '♥ Saved' : '♡ Save store'}</button>
          <a class="btn line" href="#/deliver?store=${encodeURIComponent(s.id)}">Deliver with COM Rider</a>
          ${typeof sfStatus === 'function' && sfStatus(s) === 'published' ? `<a class="btn line" href="#/storefront/${encodeURIComponent(ensureStoreSlug(s))}">View storefront</a>` : ''}
          ${canEditStore(s) ? `<button class="btn line" data-manage="${esc(s.id)}">Manage products</button>` : ''}
        </div>
      </div>
    </div>

    ${(s.photos && s.photos.length) ? `<div class="gallery">${s.photos.map(safeImgSrc).filter(Boolean).map((p, i) => `<img src="${esc(p)}" alt="${esc(s.name)} photo ${i + 1}" data-viewdoc="${esc(p)}" data-docname="${esc(s.name)} photo ${i + 1}">`).join('')}</div>` : ''}

    <div class="two" style="margin-top:16px">
      <div class="panel">
        <h2 style="margin-top:0">Find the shop</h2>
        <div class="map" data-map="store" data-store="${esc(s.id)}"></div>
        <p class="formnote">The pin shows the town center, not the exact door. Map © OpenStreetMap contributors.</p>
      </div>
      <div class="panel">
        <h2 style="margin-top:0">Trust and documents</h2>
        ${verifySummary(s) || `<p style="color:var(--muted);margin:0">This seller has not sent the documents yet. Ask in the message window before you pay.</p>`}
      </div>
    </div>

    ${(() => {
      const ap = (typeof MMPromotions === 'object') ? MMPromotions.activePromotions(s.id) : [];
      if (!ap.length) return '';
      return `<div class="panel" style="margin-bottom:12px;background:#fff7ea"><h3 style="margin:0 0 6px">Active promotions</h3>${ap.map(p => `<div style="padding:4px 0"><b>${esc(p.name)}</b> — ${p.discountType === 'percentage' ? p.discountValue + '%' : '₱' + p.discountValue} off${p.endAt ? ' (ends ' + new Date(p.endAt).toLocaleDateString() + ')' : ''}</div>`).join('')}</div>`;
    })()}

    <div class="two" style="margin-top:16px">
      <div class="panel">
        <div class="block-head row" style="margin-bottom:6px">
          <div>
            <h2 style="margin:0">Products &amp; prices</h2>
            <p>${(s.products || []).length
              ? (s.products || []).length + ' item' + ((s.products || []).length === 1 ? '' : 's') + ' · tap a card to order'
              : 'No products listed yet.'}</p>
          </div>
        </div>
        ${productShowcase(s)}
        ${(s.products || []).length
          ? `<div class="pgrid">${productCards(s)}</div>`
          : '<p style="color:var(--muted)">This seller has not added a product yet.</p>'}
      </div>
      <div class="panel">
        <div class="reviews-head">
          <h2 style="margin:0">Reviews</h2>
          <span class="stars">${stars(rating)} ${rs.length ? rating.toFixed(1) : ''}</span>
        </div>
        <div id="reviewList" style="margin-top:12px">
          ${rs.length ? rs.slice().reverse().map(r => `<div class="review">
             <div class="rhead"><span class="rav">${esc(String(r.by || '?').slice(0, 1).toUpperCase())}</span>
               <div><div class="who2">${esc(r.by)}</div><div class="stars">${stars(r.stars)}</div></div></div>
             <p>${esc(r.text)}</p></div>`).join('')
            : '<p style="color:var(--muted)">No reviews yet. Be the first.</p>'}
        </div>
        <form id="reviewForm" data-store="${esc(s.id)}" style="margin-top:10px">
          <div class="grid2">
            <label class="field"><span>Your rating</span>
              <select name="stars"><option value="5">★★★★★ Excellent</option><option value="4">★★★★ Good</option><option value="3">★★★ OK</option><option value="2">★★ Poor</option><option value="1">★ Bad</option></select>
            </label>
            <label class="field"><span>Your name</span><input name="by" placeholder="e.g. Ana" value="${esc(currentUser() ? currentUser().name : '')}" required></label>
          </div>
          <label class="field"><span>Your review</span><textarea name="text" maxlength="300" placeholder="How was the store?" required></textarea></label>
          <button class="btn sm" type="submit">Post review</button>
        </form>
      </div>
    </div>

    <div class="panel" style="margin-top:16px">
      <h2>Seller reviews (verified)</h2>
      ${(() => {
        const revs = (typeof MMReviews === 'object') ? MMReviews.sellerReviews(s.id).filter(r => r.status === 'published') : [];
        const avg = (typeof MMReviews === 'object') ? MMReviews.avgStars(revs) : 0;
        return `<p style="color:var(--muted);font-size:13px">${revs.length} review${revs.length === 1 ? '' : 's'} · ${avg ? avg.toFixed(1) + '★' : 'No rating yet'}</p>
        ${revs.length ? revs.slice(0,10).map(r => `<div class="review" style="margin-top:8px">
          <div class="rhead"><span class="rav">${esc(String(r.customerName || '?').slice(0,1).toUpperCase())}</span>
            <div><div class="who2">${esc(r.customerName || r.customerEmail)}</div><div class="stars">${stars(r.stars)} ${r.verifiedPurchase ? '<span class="badge approved" style="font-size:10px">Verified</span>' : ''}</div></div></div>
          <p>${esc(r.text)}</p>
          ${MMReviews.replies('seller', r.id).map(rp => `<div style="margin-left:12px;padding:4px 8px;background:var(--bg2,#f5f5f5);border-radius:6px;font-size:12px"><b>Seller:</b> ${esc(rp.text)}</div>`).join('')}
          ${canEditStore(s) ? `<details style="margin-top:4px"><summary style="cursor:pointer;font-size:11px">Reply</summary><form data-sellerreply="${esc(r.id)}" style="margin-top:4px;display:grid;gap:4px"><textarea name="text" class="input" rows="2" required></textarea><button class="btn sm" type="submit">Send reply</button></form></details>` : ''}
        </div>`).join('') : '<p style="color:var(--muted)">No seller reviews yet.</p>'}`;
      })()}
      ${currentUser() ? `<details style="margin-top:10px"><summary style="cursor:pointer;font-size:13px">Write a seller review</summary>
        <form id="sellerReviewForm" data-store="${esc(s.id)}" style="margin-top:8px;display:grid;gap:6px">
          <select name="stars" class="input" style="max-width:120px"><option value="5">5 ★</option><option value="4">4 ★</option><option value="3">3 ★</option><option value="2">2 ★</option><option value="1">1 ★</option></select>
          <textarea name="text" class="input" placeholder="Your review of this seller" required rows="3"></textarea>
          <button class="btn sm" type="submit">Submit</button>
        </form></details>` : ''}
    </div>

    ${renderStoreQaPanel(s)}

    <div class="store-bar">
      <button class="btn" data-contact="${esc(s.id)}">Message</button>
      <button class="btn line" data-fav="${esc(s.id)}">${fav ? '♥ Saved' : '♡ Save'}</button>
      <a class="btn sun" href="#/deliver?store=${encodeURIComponent(s.id)}">Deliver</a>
    </div>
  </section>`;
}

function renderQaItem(s, q, canReply) {
  const replyByAdmin = q.repliedBy && isAdminEmail(q.repliedBy);
  return `<div class="qa-item" data-qid="${esc(q.id)}">
    <div class="rhead">
      <span class="rav qa-av">${esc(String(q.by || '?').slice(0, 1).toUpperCase())}</span>
      <div class="qa-meta">
        <div class="who2">${esc(q.by)}</div>
        <small>${esc(q.createdAt || '')}</small>
      </div>
      ${canReply ? `<div class="qa-mod-acts">
        ${q.reply ? `<button type="button" class="btn sm line" data-qa-edit="${esc(q.id)}">Edit reply</button>` : ''}
        <button type="button" class="btn sm bad" data-qa-del="${esc(q.id)}">Remove</button>
      </div>` : ''}
    </div>
    <p class="qa-q">${esc(q.question)}</p>
    ${q.reply ? `<div class="qa-reply">
      <div class="qa-reply-head">
        <span class="qa-owner-tag">${replyByAdmin ? 'Admin reply' : 'Owner reply'}</span>
        ${q.repliedAt ? `<small>${esc(q.repliedAt)}</small>` : ''}
      </div>
      <p>${esc(q.reply)}</p>
    </div>` : ''}
    ${canReply ? `<form class="qa-reply-form" data-qa-reply-form="${esc(q.id)}" data-store="${esc(s.id)}" ${q.reply ? 'hidden' : ''}>
      <label class="field" style="margin-bottom:8px">
        <span>${q.reply ? 'Update public reply' : 'Reply publicly as store owner'}</span>
        <textarea name="reply" maxlength="400" rows="2" placeholder="Write a helpful public answer..." required>${esc(q.reply || '')}</textarea>
      </label>
      <div class="qa-reply-acts">
        <button class="btn sm ok" type="submit">${q.reply ? 'Save reply' : 'Post public reply'}</button>
        ${q.reply ? `<button class="btn sm line" type="button" data-qa-cancel="${esc(q.id)}">Cancel</button>` : ''}
      </div>
    </form>` : ''}
  </div>`;
}

function renderStoreQaPanel(s) {
  const qs = Array.isArray(s.questions) ? s.questions : [];
  const canReply = typeof canEditStore === 'function' && canEditStore(s);
  const u = currentUser();
  const defaultName = u ? (u.name || String(u.email || '').split('@')[0]) : '';
  return `<div class="panel qa-panel" id="storeQaPanel" data-store="${esc(s.id)}" style="margin-top:16px">
    <div class="reviews-head">
      <div>
        <h2 style="margin:0">Customer Q&amp;A</h2>
        <p style="margin:2px 0 0;color:var(--muted);font-size:13.5px">Ask about stock, prices, delivery, or custom orders. Store owners reply publicly here.</p>
      </div>
      <span class="qa-count">${qs.length} ${qs.length === 1 ? 'question' : 'questions'}</span>
    </div>
    <div class="qa-layout">
      <div class="qa-list" id="qaList">
        ${qs.length ? qs.slice().reverse().map(q => renderQaItem(s, q, canReply)).join('')
          : '<p style="color:var(--muted);margin:6px 0">No questions yet. Ask the store owner anything using the form.</p>'}
      </div>
      <form id="qaForm" class="qa-form" data-store="${esc(s.id)}">
        <h3 style="margin:0 0 8px;font-size:16px">Ask a public question</h3>
        <label class="field"><span>Your name</span><input name="by" maxlength="60" placeholder="e.g. Marco" value="${esc(defaultName)}" required></label>
        <label class="field"><span>Your question</span><textarea name="question" maxlength="300" placeholder="Ask about availability, freshness, or pickup hours..." required></textarea></label>
        <button class="btn sm" type="submit">Post question</button>
      </form>
    </div>
  </div>`;
}

function refreshStoreQaPanel(id) {
  const s = state.stores.find(x => x.id === id && !x.hidden);
  const cur = $('#storeQaPanel');
  if (!s || !cur) return;
  cur.outerHTML = renderStoreQaPanel(s);
  attachQaHandlers(id);
}

function attachQaHandlers(id) {
  const panel = $('#storeQaPanel');
  if (!panel) return;
  const form = $('#qaForm', panel);
  if (form) {
    form.addEventListener('submit', async e => {
      e.preventDefault();
      const s = state.stores.find(x => x.id === id);
      if (!s) return;
      const fd = new FormData(form);
      const by = String(fd.get('by') || '').trim();
      const question = String(fd.get('question') || '').trim();
      if (!by || !question) { toast('Add your name and your question.', 'bad'); return; }
      const u = currentUser();
      const qObj = {
        id: uid('q'),
        by,
        email: u ? normEmail(u.email) : '',
        question,
        reply: '',
        repliedBy: '',
        repliedAt: '',
        createdAt: new Date().toISOString().slice(0, 10)
      };
      s.questions = Array.isArray(s.questions) ? s.questions : [];
      s.questions.push(qObj);
      save();
      if (window.MMDB && MMDB.online && typeof MMDB.askQuestion === 'function') {
        MMDB.askQuestion(s.id, qObj).catch(() => {});
      }
      toast('Your question is now posted publicly.', 'ok');
      refreshStoreQaPanel(id);
    });
  }

  $$('[data-qa-reply-form]', panel).forEach(rForm => {
    rForm.addEventListener('submit', e => {
      e.preventDefault();
      const s = state.stores.find(x => x.id === id);
      if (!s || !(typeof canEditStore === 'function' && canEditStore(s))) return;
      const qId = rForm.dataset.qaReplyForm;
      const q = (s.questions || []).find(item => item.id === qId);
      if (!q) return;
      const reply = String(new FormData(rForm).get('reply') || '').trim();
      if (!reply) { toast('Write a reply before posting.', 'bad'); return; }
      const u = currentUser();
      const repliedBy = u ? normEmail(u.email) : normEmail(s.ownerEmail || '');
      const repliedAt = new Date().toISOString().slice(0, 10);
      q.reply = reply;
      q.repliedBy = repliedBy;
      q.repliedAt = repliedAt;
      save();
      if (window.MMDB && MMDB.online && typeof MMDB.replyQuestion === 'function') {
        MMDB.replyQuestion(q.id, reply, repliedBy, repliedAt).catch(() => {});
      }
      toast('Public reply saved.', 'ok');
      refreshStoreQaPanel(id);
    });
  });

  $$('[data-qa-edit]', panel).forEach(btn => btn.addEventListener('click', () => {
    const qId = btn.dataset.qaEdit;
    const item = $$('.qa-item', panel).find(el => el.dataset.qid === qId);
    const rForm = item && item.querySelector('[data-qa-reply-form]');
    if (rForm) {
      rForm.hidden = false;
      const ta = rForm.querySelector('textarea');
      if (ta) ta.focus();
    }
  }));

  $$('[data-qa-cancel]', panel).forEach(btn => btn.addEventListener('click', () => {
    const rForm = btn.closest('[data-qa-reply-form]');
    if (rForm) rForm.hidden = true;
  }));

  $$('[data-qa-del]', panel).forEach(btn => btn.addEventListener('click', () => {
    const qId = btn.dataset.qaDel;
    const s = state.stores.find(x => x.id === id);
    if (!s || !(typeof canEditStore === 'function' && canEditStore(s))) return;
    openConfirmModal('Remove question?', 'Remove this Q&A item from the store page?', () => {
      s.questions = (s.questions || []).filter(item => item.id !== qId);
      save();
      if (window.MMDB && MMDB.online && typeof MMDB.deleteQuestion === 'function') {
        MMDB.deleteQuestion(qId).catch(() => {});
      }
      toast('Question removed.');
      refreshStoreQaPanel(id);
    }, 'Remove');
  }));
}

function attachFeedbackForm() {
  const form = $('#feedbackForm');
  if (!form) return;
  form.addEventListener('submit', e => {
    e.preventDefault();
    const u = currentUser();
    if (!u) return;
    const fd = new FormData(form);
    const text = String(fd.get('text') || '').trim();
    if (!text) { toast('Please write your feedback.', 'bad'); return; }
    if (typeof MMReviews === 'object') {
      MMReviews.submitFeedback({ customerEmail: u.email, customerName: u.name || u.email, category: fd.get('category'), subject: fd.get('subject'), text });
    }
    toast('Thank you for your feedback.', 'ok');
    form.reset();
  });
}

function attachSellerReviewForm(id) {
  const form = $('#sellerReviewForm');
  if (!form) return;
  form.addEventListener('submit', e => {
    e.preventDefault();
    const u = currentUser();
    if (!u) return;
    const fd = new FormData(form);
    const r = (typeof MMReviews === 'object') ? MMReviews.submitSellerReview({
      storeId: id, customerEmail: u.email, customerName: u.name || u.email,
      stars: Number(fd.get('stars')), text: fd.get('text')
    }) : null;
    if (r) { toast('Review submitted', 'ok'); render(); }
    else toast('Could not submit (maybe already reviewed)', 'bad');
  });
}

function attachReviewForm(id) {
  const form = $('#reviewForm');
  if (!form) return;
  form.addEventListener('submit', e => {
    e.preventDefault();
    const s = state.stores.find(x => x.id === id);
    if (!s) return;
    const fd = new FormData(form);
    const by = String(fd.get('by') || '').trim();
    const text = String(fd.get('text') || '').trim();
    if (!by || !text) { toast('Add your name and a short review.', 'bad'); return; }
    s.reviews = s.reviews || [];
    s.reviews.push({ by, stars: Number(fd.get('stars')) || 5, text, date: new Date().toISOString().slice(0, 10) });
    save();
    toast('Salamat! Your review is posted.', 'ok');
    render();
  });
}

/* ---------- account ---------- */
function viewAccount() {
  const u = currentUser();
  if (!u) {
    return `<section class="block wrap"><div class="panel" style="text-align:center">
      <h2>Sign in to see your account</h2>
      <p style="color:var(--muted)">Save stores, follow your requests and post reviews.</p>
      <button class="btn" id="accSignin">Sign in</button>
    </div></section>`;
  }
  const favs = state.stores.filter(s => isFav(s.id) && !s.hidden);
  const myReq = state.requests.filter(r => String(r.email).toLowerCase() === u.email.toLowerCase());
  const badge = st => `<span class="badge ${esc(st)}">${esc(st)}</span>`;
  return `<section class="block wrap">
    <div class="acc-head">
      <span class="avatar" style="width:52px;height:52px;flex:0 0 52px;font-size:20px">${esc((u.name || u.email).slice(0, 1).toUpperCase())}</span>
      <div><h2 style="margin:0">${esc(u.name || 'Buyer')}</h2>
        <p style="margin:0;color:var(--muted)">${esc(u.email)} · ${esc(roleOf(u))}</p></div>
      <div style="margin-left:auto;display:flex;gap:8px;flex-wrap:wrap">
        ${(typeof myStore === 'function' && myStore()) ? '<a class="btn sm" href="#/seller">My store dashboard</a>' : ''}
        ${isAdmin() ? '<a class="btn sm" href="#/admin">Admin dashboard</a>' : ''}
        <button class="btn line sm" type="button" data-changepass="1">Change password</button>
        <a class="btn line sm" href="#/promotions">Promotions</a>
        <button class="btn line sm" data-signout>Sign out</button>
      </div>
    </div>

    <div class="panel">
      <h2>Messages &amp; Customer Support</h2>
      <p style="color:var(--muted)">Chat with sellers about products, storefronts and orders, and follow your support tickets.</p>
      <div class="split-actions">
        <a class="btn sm" href="#/messages">💬 Messaging Center <span class="mm-badge" data-mm-badge hidden></span></a>
        <a class="btn sm line" href="#/support">Customer Support Center</a>
        <a class="btn sm line" href="#/support/new">New support request</a>
      </div>
    </div>

    <div class="panel">
      <h2>Suki Rewards</h2>
      <p style="color:var(--muted)">View your points, stamp cards and vouchers.</p>
      <a class="btn sm sun" href="#/rewards">Open Suki Rewards Center</a>
    </div>

    <div class="panel">
      <h2>My feedback history</h2>
      <div class="rowlist">
        ${(() => {
          const mine = (state.customerFeedback || []).filter(f => normEmail(f.customerEmail) === normEmail(u.email));
          if (!mine.length) return '<p style="color:var(--muted)">No feedback sent yet.</p>';
          return mine.slice().reverse().map(f => `<div class="mini">
            <span class="thumb">💬</span>
            <div><b>${esc(f.subject || f.category)}</b><small>${esc(f.text.slice(0, 80))}${f.text.length > 80 ? '…' : ''} · ${esc(f.status)}</small>
              ${f.adminResponse ? `<small style="color:var(--muted)">Admin: ${esc(f.adminResponse)}</small>` : ''}
            </div>
            <div class="spacer"><small>${new Date(f.createdAt).toLocaleDateString()}</small></div>
          </div>`).join('');
        })()}
      </div>
    </div>

    <div class="panel">
      <h2>Send feedback</h2>
      <form id="feedbackForm" style="display:grid;gap:8px">
        <select name="category" class="input"><option value="general_suggestion">General suggestion</option><option value="product_quality">Product quality</option><option value="seller_communication">Seller communication</option><option value="order_fulfillment">Order fulfillment</option><option value="storefront_experience">Storefront experience</option><option value="marketplace_usability">Marketplace usability</option><option value="customer_support">Customer support</option></select>
        <input name="subject" class="input" placeholder="Subject (optional)">
        <textarea name="text" class="input" placeholder="Your feedback" required rows="3"></textarea>
        <button class="btn sm" type="submit">Submit feedback</button>
      </form>
    </div>

    <div class="panel">
      <h2>Saved stores (${favs.length})</h2>
      <div class="rowlist">
        ${favs.length ? favs.map(s => {
          const thumb = safeCssUrl(s.photo);
          return `<div class="mini">
          <span class="thumb" ${thumb ? `style="background-image:url('${esc(thumb)}')"` : ''}>${thumb ? '' : catOf(s.cat).ico}</span>
          <div><b>${esc(s.name)}</b><small>${esc(catOf(s.cat).name)} · ${esc(s.town)}</small></div>
          <div class="spacer"><a class="btn sm line" href="#/store/${encodeURIComponent(s.id)}">Open</a>
            <button class="btn sm line" data-fav="${esc(s.id)}">Remove</button></div>
        </div>`;
        }).join('') : '<p style="color:var(--muted)">No saved stores yet. Tap ♡ on any store.</p>'}
      </div>
    </div>

    <div class="panel">
      <h2>My store requests</h2>
      <div class="rowlist">
        ${myReq.length ? myReq.map(r => `<div class="mini">
          <span class="thumb">${catOf(r.cat).ico}</span>
          <div><b>${esc(r.store)}</b><small>${esc(r.town)} · sent ${esc(r.date)}${r.status === 'approved' ? ' · approved — open your store dashboard' : ''}</small></div>
          <div class="spacer">${badge(r.status)}${r.status === 'approved' ? ' <a class="btn sm" href="#/seller">Open store</a>' : ''}</div>
        </div>`).join('') : '<p style="color:var(--muted)">No request yet.</p>'}
      </div>
      <button class="btn sm sun" data-sell="1" style="margin-top:12px">New store request</button>
    </div>

    <div class="panel">
      <div class="block-head row" style="margin-bottom:10px">
        <div><h2 style="margin:0">My deliveries</h2><p>COM Rider jobs for your orders.</p></div>
        <a class="btn sm sun" href="#/orders">Order Center</a>
        <a class="btn sm line" href="#/deliver">Order a delivery</a>
      </div>
      <div class="rowlist">
        ${(() => {
          const mine = state.deliveries.filter(d => normEmail(d.buyerEmail) === normEmail(u.email));
          return mine.length ? mine.slice().reverse().map(d => `<div class="mini">
            <span class="thumb">🛵</span>
            <div><b>${esc(d.storeName)}</b><small>${esc(d.address)}, ${esc(d.town)} · ${esc(STATUS_LABEL[d.status] || d.status)}</small></div>
            <div class="spacer"><b>${peso(d.total + d.fee)}</b></div>
          </div>`).join('') : '<p style="color:var(--muted)">No delivery order yet.</p>';
        })()}
      </div>
    </div>

    <div class="panel">
      <div class="block-head row" style="margin-bottom:10px">
        <div><h2 style="margin:0">My COM Sakay rides</h2><p>Your booked rides and their status.</p></div>
        <a class="btn sm line" href="#/sakay">Book a ride</a>
      </div>
      <div class="rowlist">
        ${(() => {
          const mine = state.rides.filter(r => normEmail(r.buyerEmail) === normEmail(u.email));
          return mine.length ? mine.slice().reverse().map(r => `<div class="mini">
            <span class="thumb">${vehOf(r.vehicle).ico}</span>
            <div><b>${esc(r.from)} → ${esc(r.to)}</b><small>${esc(vehOf(r.vehicle).name)} · ${esc(RIDE_LABEL[r.status] || r.status)} · ${esc(r.date)}</small></div>
            <div class="spacer"><b>${peso(r.fare)}</b></div>
          </div>`).join('') : '<p style="color:var(--muted)">No ride yet.</p>';
        })()}
      </div>
    </div>

    <div class="panel">
      <div class="block-head row" style="margin-bottom:10px">
        <div><h2 style="margin:0">Digital Products Portal</h2><p>Access your purchased digital downloads or sell digital products (₱10/listing · ₱50 for 5 credits).</p></div>
      </div>
      <div class="split-actions">
        <a class="btn sm" href="#/digital/library">My Digital Library &amp; Downloads</a>
        <a class="btn sm sun" href="#/digital/seller">Digital Seller Studio</a>
        <a class="btn sm line" href="#/digital">Browse Digital Products</a>
      </div>
    </div>

    <div class="panel">
      <div class="block-head row" style="margin-bottom:10px">
        <div><h2 style="margin:0">Verified Services Portal</h2><p>Track service inquiries &amp; quotes, or register free as a verified local service provider (₱10/listing · no monthly fee).</p></div>
      </div>
      <div class="split-actions">
        <a class="btn sm" href="#/services/my">My Inquiries &amp; Quotes</a>
        <a class="btn sm sun" href="#/services/provider">Service Provider Dashboard</a>
        <a class="btn sm line" href="#/services">Browse Verified Services</a>
      </div>
    </div>
  </section>`;
}

/* ---------- favorites ---------- */
function isFav(id) {
  const u = currentUser();
  if (!u) return false;
  const em = normEmail(u.email);
  return state.favorites.some(f => normEmail(f.email) === em && f.id === id);
}

function toggleFav(id) {
  const u = currentUser();
  if (!u) { requireSignIn('Sign in to save stores.'); return; }
  const em = normEmail(u.email);
  const i = state.favorites.findIndex(f => normEmail(f.email) === em && f.id === id);
  if (i >= 0) { state.favorites.splice(i, 1); toast('Removed from saved stores.'); }
  else { state.favorites.push({ email: em, id }); toast('Saved to your account.', 'ok'); }
  save();
  const qv = $('#qvModal');
  if (qv && $('#modal') && $('#modal').open && qv.dataset.storeId === id) {
    const favNow = isFav(id);
    const qvBtn = qv.querySelector('[data-fav]');
    if (qvBtn) qvBtn.textContent = favNow ? '♥ Saved' : '♡ Save store';
    $$('.store .fav').forEach(btn => {
      if (btn.dataset.fav !== id) return;
      btn.textContent = favNow ? '♥' : '♡';
      btn.setAttribute('aria-label', favNow ? 'Remove from favorites' : 'Save store');
    });
    return;
  }
  render();
}

/* ---------- sign in / create account ---------- */
function requireSignIn(msg) {
  openAuth('in', msg);
}

function openAuth(tab, noteOrCb) {
  const t = tab === 'up' ? 'up' : 'in';
  const onSuccess = typeof noteOrCb === 'function' ? noteOrCb : null;
  const noteText = typeof noteOrCb === 'string' ? noteOrCb : '';
  openModal(`
    <div class="modal-body">
      <h3>Welcome to MorionMarket</h3>
      <p class="sub">${esc(noteText || 'Buyers join free. Sellers pay ' + peso(state.site.price) + ' a month.')}</p>
      <div class="auth-tabs">
        <button type="button" data-authtab="in" class="${t === 'in' ? 'on' : ''}">Sign in</button>
        <button type="button" data-authtab="up" class="${t === 'up' ? 'on' : ''}">Create account</button>
      </div>
      <form id="authForm" data-mode="${t}">
        <label class="field" data-only="up"><span>Your name</span><input name="name" placeholder="Juan Dela Cruz"></label>
        <label class="field"><span>Email</span><input name="email" type="email" placeholder="you@email.com" required></label>
        <label class="field"><span>Password</span><input name="pass" type="password" placeholder="Your password" required></label>
        <p class="formnote" data-only="in" style="margin:0 0 4px"><button type="button" id="forgotPassBtn" style="background:none;border:0;padding:0;font:inherit;color:inherit;text-decoration:underline;cursor:pointer">Forgot password?</button></p>
        <p class="formnote">${window.MMDB && MMDB.online
          ? 'Your account is protected by Supabase Auth.'
          : 'Demo sign-in: details stay in this browser only. Do not use a real password.'}</p>
        <div class="modal-actions"><button class="btn" type="submit">${t === 'up' ? 'Create account' : 'Sign in'}</button></div>
      </form>
    </div>`);
  const form = $('#authForm');
  const setTab = mode => {
    form.dataset.mode = mode;
    $$('[data-authtab]').forEach(b => b.classList.toggle('on', b.dataset.authtab === mode));
    const onlyUp = $('[data-only="up"]', form);
    onlyUp.hidden = mode !== 'up';
    const onlyIn = $('[data-only="in"]', form);
    if (onlyIn) onlyIn.hidden = mode !== 'in';
    form.querySelector('[type=submit]').textContent = mode === 'up' ? 'Create account' : 'Sign in';
    const passInput = form.querySelector('[name="pass"]');
    if (passInput) passInput.placeholder = mode === 'up' ? 'At least 6 characters' : 'Your password';
  };
  setTab(t);
  $$('[data-authtab]').forEach(b => b.addEventListener('click', () => setTab(b.dataset.authtab)));
  $('#forgotPassBtn')?.addEventListener('click', () => openPasswordReset('request', String(form.email.value || '').trim()));
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const fd = new FormData(form);
    const email = String(fd.get('email') || '').trim().toLowerCase();
    const pass = String(fd.get('pass') || '');
    const name = String(fd.get('name') || '').trim();
    const mode = form.dataset.mode;
    // Sign-in lets the server check the password, so an older shorter password still works.
    // Creating an account needs at least 6 characters.
    if (!email || (mode === 'up' ? pass.length < 6 : !pass)) {
      toast(mode === 'up' ? 'Use a valid email and a password of 6 or more characters.' : 'Enter your email and password.', 'bad');
      return;
    }

    const curHead = routeInfo().path.split('/')[0].toLowerCase();
    const stayInPortal = !!curHead && !['account', 'admin'].includes(curHead);
    const owner = typeof isOwnerAccount === 'function' ? isOwnerAccount(email) : isAdminEmail(email);

    // Owner admin signs in directly with their admin password — no sign-up step needed and no Supabase rejection block.
    if (owner) {
      let digAuth = { ok: false };
      if (typeof MMDigital === 'object') {
        digAuth = await MMDigital.onAuthSuccess('in', email, pass, name || 'Lemuel Benjamin Malate');
      }
      if (!digAuth || !digAuth.ok) {
        if (window.MMDB && MMDB.online && (digAuth.status === 404 || digAuth.status === 0 || typeof MMDigital !== 'object')) {
          const supaOut = await MMDB.signIn(email, pass);
          if (!supaOut.ok) {
            toast(supaOut.error || 'Invalid admin password.', 'bad');
            return;
          }
        } else {
          toast((digAuth && digAuth.error) || 'Invalid admin password.', 'bad');
          return;
        }
      } else if (window.MMDB && MMDB.online) {
        // Make sure the browser holds a real admin Supabase session so RLS accepts admin writes.
        try {
          const adoptedNow = !!(digAuth && digAuth.supabaseAdopted);
          const curSess = MMDB.client && MMDB.client.auth ? await MMDB.client.auth.getSession() : null;
          const supaEm = String(curSess && curSess.data && curSess.data.session && curSess.data.session.user && curSess.data.session.user.email || '').trim().toLowerCase();
          if (!adoptedNow && supaEm && supaEm !== email) await MMDB.signOut({ keepLocal: true });
          if (!adoptedNow && digAuth && digAuth.supabaseSession && typeof MMDB.adoptSession === 'function') {
            const adopted = await MMDB.adoptSession(digAuth.supabaseSession);
            if (!adopted || !adopted.ok) toast('Admin session is local only. Sign in again if requests do not load.', 'bad');
          }
        } catch (e) { /* ignore */ }
      }

      if (!state.users.some(u => normEmail(u.email) === email)) {
        state.users.push({ email, name: name || 'Lemuel Benjamin Malate', pass: '', role: 'admin' });
      }
      const me = state.users.find(u => normEmail(u.email) === email) || { email, name: name || 'Lemuel Benjamin Malate', role: 'admin' };
      me.role = 'admin';
      state.session = { email, role: 'admin' };
      saveLocal();
      closeModal();
      renderHeader();
      toast('Admin access unlocked across all portals.', 'ok');
      if (onSuccess) onSuccess();
      else if (!stayInPortal) go('#/admin');
      else render();
      return;
    }

    // Live mode: Supabase handles regular buyer/seller/provider/employer accounts.
    if (window.MMDB && MMDB.online) {
      let out;
      if (mode === 'up') {
        out = await MMDB.signUp(email, pass, name);
      } else {
        out = await MMDB.signIn(email, pass);
        if (!out.ok) {
          const errText = String(out.error || '');
          // The email belongs to an approved store (or an approved store request).
          const ownsApprovedStore = state.stores.some(s => normEmail(s.ownerEmail) === email)
            || state.requests.some(r => r.status === 'approved' && normEmail(r.email) === email);
          if (/not confirmed/i.test(errText)) {
            openEmailConfirmModal(email, 'confirm');
            return;
          }
          if (ownsApprovedStore && /invalid login credentials|invalid credentials/i.test(errText) && typeof MMDB.signUpForOwner === 'function') {
            // First sign-in after approval: create the account so Supabase sends
            // the confirmation email. The password becomes the store password.
            const btn = form.querySelector('[type=submit]');
            if (btn) { btn.disabled = true; btn.textContent = 'Sending confirmation…'; }
            const made = await MMDB.signUpForOwner(email, pass, name);
            if (btn) { btn.disabled = false; btn.textContent = 'Sign in'; }
            if (made && made.ok) {
              if (made.needsConfirm) { openEmailConfirmModal(email, 'sent'); return; }
              out = { ok: true };
            } else {
              toast((made && made.error) || 'Could not create the account.', 'bad');
              return;
            }
          } else {
            toast(out.error || 'Sign in failed.', 'bad');
            return;
          }
        }
      }
      if (!out.ok) {
        toast(out.error || 'Sign in failed.', 'bad');
        return;
      }

      if (!state.users.some(u => normEmail(u.email) === email)) {
        state.users.push({ email, name: name || email.split('@')[0], pass: '', role: 'buyer' });
      }
      const me = state.users.find(u => normEmail(u.email) === email) || { email, name: name || email, role: 'buyer' };
      state.session = { email, role: roleOf(me) };
      saveLocal();

      if (typeof MMDigital === 'object') {
        await MMDigital.onAuthSuccess(mode, email, pass, name);
      }
      closeModal();
      renderHeader();
      toast(`Welcome, ${String(me.name || 'friend').split(' ')[0]}!`, 'ok');
      if (onSuccess) onSuccess();
      else if (roleOf(me) === 'seller' && !stayInPortal) go('#/seller');
      else render();
      return;
    }

    let user = state.users.find(u => normEmail(u.email) === email);

    if (mode === 'up' && !owner) {
      if (user) { toast('This email is already registered. Sign in instead.', 'bad'); return; }
      user = { email, name: name || email.split('@')[0], pass, role: 'buyer' };
      state.users.push(user);
    } else {
      if (!user) {
        if (owner) {
          user = { email, name: name || 'Lemuel Benjamin Malate', pass, role: 'admin' };
          state.users.push(user);
        } else {
          toast('No account for this email. Create one first.', 'bad');
          return;
        }
      } else if (!owner && user.pass && user.pass !== pass) {
        toast('Wrong password. Try again.', 'bad');
        return;
      }
      if (owner) { user.role = 'admin'; user.pass = pass; }
      if (!owner && !user.pass) user.pass = pass;
    }

    let digAuth = { ok: true };
    if (typeof MMDigital === 'object') {
      digAuth = await MMDigital.onAuthSuccess(mode, email, pass, user.name);
      if (owner && digAuth && !digAuth.ok && (digAuth.status === 401 || digAuth.status === 403 || digAuth.needsAdminClaim)) {
        toast(digAuth.error || 'Incorrect admin password.', 'bad');
        return;
      }
    }

    state.session = { email: user.email, role: user.role };
    save();
    closeModal();
    renderHeader();
    toast(owner ? 'Admin access unlocked across all portals.' : `Welcome, ${String(user.name || user.email || 'friend').split(' ')[0]}!`, 'ok');
    if (onSuccess) onSuccess();
    else if (owner && !stayInPortal) go('#/admin');
    else render();
  });
}

/* ---------- forgot password / set new password ---------- */
function openEmailConfirmModal(email, kind) {
  const sent = kind === 'sent';
  openModal(`
    <div class="modal-body">
      <h3>${sent ? 'Check your email to confirm' : 'Confirm your email first'}</h3>
      <p class="sub">${sent
        ? `We sent a confirmation link to <b>${esc(email)}</b>. Open the link in that email to confirm your store account. Check the Spam folder too.`
        : `<b>${esc(email)}</b> has an account, but the email is not confirmed yet. Open the confirmation link we sent, or send a new one.`}</p>
      <p class="formnote">After you confirm, sign in again with the same email and password. Your store dashboard opens by itself.</p>
      <div class="modal-actions">
        <button class="btn line" type="button" id="emConfBack">Back to sign in</button>
        <button class="btn" type="button" id="emConfSend">${sent ? 'Resend email' : 'Send confirmation email'}</button>
      </div>
    </div>`);
  $('#emConfBack')?.addEventListener('click', () => openAuth('in'));
  $('#emConfSend')?.addEventListener('click', async () => {
    const btn = $('#emConfSend');
    if (btn) { btn.disabled = true; btn.textContent = 'Sending…'; }
    const res = await MMDB.resendConfirmation(email);
    if (btn) { btn.disabled = false; btn.textContent = sent ? 'Resend email' : 'Send confirmation email'; }
    toast(res && res.ok ? 'Confirmation email sent. Check your inbox.' : ((res && res.error) || 'Could not send the email.'), res && res.ok ? 'ok' : 'bad');
  });
}

function openPasswordReset(mode, prefill) {
  const setNew = mode === 'set';
  const live = !!(window.MMDB && MMDB.online);
  openModal(`
    <div class="modal-body">
      <h3>${setNew ? 'Set a new password' : 'Forgot your password?'}</h3>
      <p class="sub">${setNew
        ? 'Type a new password for your account. You stay signed in after you save it.'
        : 'Enter your account email. We send a reset link to that email. Open the link, then set a new password.'}</p>
      ${!live ? '<p class="formnote">Password reset works only when the live database is connected.</p>' : ''}
      ${setNew ? `<form id="pwResetForm">
        <label class="field"><span>New password</span><input name="pass" type="password" minlength="6" required placeholder="At least 6 characters" autocomplete="new-password"></label>
        <label class="field"><span>Repeat new password</span><input name="pass2" type="password" minlength="6" required placeholder="Repeat the password" autocomplete="new-password"></label>
        <div class="modal-actions"><button class="btn" type="submit">Save new password</button></div>
      </form>` : `<form id="pwForgotForm">
        <label class="field"><span>Account email</span><input name="email" type="email" required value="${esc(prefill || '')}" placeholder="you@email.com" autocomplete="email"></label>
        <p class="formnote">Use the same email you used in your store request. That is the email your store dashboard is linked to.</p>
        <div class="modal-actions">
          <button class="btn line" type="button" id="pwBackSignin">Back to sign in</button>
          <button class="btn" type="submit">Send reset link</button>
        </div>
      </form>`}
    </div>`);
  if (setNew) {
    $('#pwResetForm')?.addEventListener('submit', async e => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const p1 = String(fd.get('pass') || '');
      const p2 = String(fd.get('pass2') || '');
      if (p1.length < 6) { toast('Use a password of 6 or more characters.', 'bad'); return; }
      if (p1 !== p2) { toast('The two passwords do not match.', 'bad'); return; }
      if (!(window.MMDB && MMDB.online) || typeof MMDB.updatePassword !== 'function') {
        toast('Password reset needs the live database.', 'bad');
        return;
      }
      const btn = e.target.querySelector('[type=submit]');
      if (btn) { btn.disabled = true; btn.textContent = 'Saving…'; }
      const out = await MMDB.updatePassword(p1);
      if (!out.ok) {
        if (btn) { btn.disabled = false; btn.textContent = 'Save new password'; }
        toast(out.error || 'Could not save the new password.', 'bad');
        return;
      }
      closeModal();
      toast('Password saved. You are signed in.', 'ok');
      renderHeader();
      render();
    });
    return;
  }
  $('#pwBackSignin')?.addEventListener('click', () => openAuth('in'));
  $('#pwForgotForm')?.addEventListener('submit', async e => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const email = String(fd.get('email') || '').trim();
    if (!(window.MMDB && MMDB.online) || typeof MMDB.requestPasswordReset !== 'function') {
      toast('Password reset needs the live database.', 'bad');
      return;
    }
    const btn = e.target.querySelector('[type=submit]');
    if (btn) { btn.disabled = true; btn.textContent = 'Sending…'; }
    const out = await MMDB.requestPasswordReset(email);
    if (!out.ok) {
      if (btn) { btn.disabled = false; btn.textContent = 'Send reset link'; }
      toast(out.error || 'Could not send the reset email.', 'bad');
      return;
    }
    openModal(`
      <div class="modal-body">
        <h3>Check your email</h3>
        <p class="sub">If an account exists for <b>${esc(email)}</b>, a reset link is on its way. Open the link, then set a new password. Check the Spam folder too.</p>
        <p class="formnote">After you set a new password, sign in with the same email you used in your store request. Your store dashboard opens by itself.</p>
        <div class="modal-actions"><button class="btn" type="button" id="pwDone">Back to sign in</button></div>
      </div>`);
    $('#pwDone')?.addEventListener('click', () => openAuth('in'));
  });
}

/* ---------- sell request ---------- */
function openSell() {
  const u = currentUser();
  const owner = isAdmin();
  openModal(`
    <div class="modal-body">
      <h3>${owner ? 'Publish Storefront (Admin — Live Immediately)' : 'Create your storefront'}</h3>
      <p class="sub">${owner
        ? 'Signed in as administrator. New storefronts go live immediately with ₱0 monthly fee and no approval wait.'
        : `Send this form. The admin reviews every request, then you pay ${peso(state.site.price)} a month for your storefront by GCash and your store goes live.`}</p>
      <form id="sellForm">
        <div class="grid2">
          <label class="field"><span>Store name</span><input name="store" required placeholder="e.g. Aling Rosa Karnehan"></label>
          <label class="field"><span>Your name</span><input name="owner" ${owner ? '' : 'required'} value="${esc(u ? u.name : '')}" placeholder="Owner name"></label>
          <label class="field"><span>Email</span><input name="email" type="email" ${owner ? '' : 'required'} value="${esc(u ? u.email : '')}" placeholder="you@email.com"></label>
          <label class="field"><span>Contact number</span><input name="phone" ${owner ? '' : 'required'} placeholder="0917 000 0000"></label>
          <label class="field"><span>Category</span><select name="cat">${CATS.map(c => `<option value="${c.key}">${esc(c.name)}</option>`).join('')}</select></label>
          <label class="field"><span>Town</span><select name="town">${TOWNS.map(t => `<option>${esc(t)}</option>`).join('')}</select></label>
          <label class="field"><span>Barangay</span><input name="barangay" ${owner ? '' : 'required'} placeholder="e.g. Poblacion"></label>
        </div>
        <label class="field"><span>What do you sell?</span><textarea name="tagline" ${owner ? '' : 'required'} maxlength="120" placeholder="Short line about your store"></textarea></label>
        ${owner ? `<label style="display:flex;align-items:center;gap:8px;margin-bottom:10px;font-size:13.5px"><input type="checkbox" name="featured" checked> Feature this storefront on homepage</label>` : ''}
        <p class="formnote">${owner ? 'Publishes directly into the live marketplace directory.' : 'You can track the status in your account page.'}</p>
        <div class="modal-actions"><button class="btn sun" type="submit">${owner ? 'Publish Storefront Live (₱0)' : 'Send request'}</button></div>
      </form>
    </div>`);
  $('#sellForm').addEventListener('submit', e => {
    e.preventDefault();
    const f = e.target;
    const fd = new FormData(f);
    const storeName = String(fd.get('store') || '').trim();
    const ownerName = String(fd.get('owner') || (u && u.name) || 'MorionMarket Official').trim();
    const email = String(fd.get('email') || (u && u.email) || '').trim().toLowerCase();
    const phone = String(fd.get('phone') || '').trim();
    const cat = String(fd.get('cat') || 'grocery');
    const town = String(fd.get('town') || 'Boac');
    const barangay = String(fd.get('barangay') || 'Poblacion').trim() || 'Poblacion';
    const tagline = String(fd.get('tagline') || 'Official MorionMarket storefront').trim() || 'Official MorionMarket storefront';
    if (!storeName) { toast('Store name is required.', 'bad'); return; }

    if (owner) {
      const store = {
        id: uid('s'),
        name: storeName,
        cat,
        town,
        barangay,
        tagline,
        phone,
        photo: '',
        featured: !!fd.get('featured'),
        hidden: false,
        paused: false,
        openTime: '07:00',
        closeTime: '19:00',
        rating: 5,
        verified: true,
        ownerEmail: owner ? String((u && u.email) || email).trim().toLowerCase() : email,
        photos: [],
        verify: { status: 'approved', docs: {} },
        products: [],
        reviews: [],
        questions: []
      };
      if (typeof initStorefrontForStore === 'function') initStorefrontForStore(store);
      state.stores.push(store);
      save();
      closeModal();
      toast(`${storeName} published live immediately!`, 'ok');
      render();
      return;
    }

    const req = {
      id: uid('r'), store: storeName, owner: ownerName,
      email, phone, cat, town, barangay, tagline,
      status: 'pending', date: new Date().toISOString().slice(0, 10)
    };
    state.requests.push(req);
    save();
    closeModal();
    toast('Request sent to the admin. After approval, sign in with this email to open your store.', 'ok');
    if (location.hash === '#/account') render();
  });
}

/* ---------- seller contact ---------- */
function openContact(id) {
  const s = state.stores.find(x => x.id === id);
  if (!s) return;
  openModal(`<div class="modal-body">
    <h3>${esc(s.name)}</h3>
    <p class="sub">${esc(catOf(s.cat).name)} · ${esc(s.barangay)}, ${esc(s.town)}</p>
    ${s.phone
      ? `<div class="product" style="margin-bottom:8px"><span>Call or text</span><b><a href="tel:${esc(s.phone.replace(/\s/g, ''))}">${esc(s.phone)}</a></b></div>`
      : `<div class="product" style="margin-bottom:8px"><span>Call or text</span><b>No number yet</b></div>`}
    <div class="product"><span>Pay</span><b>GCash / Cash</b></div>
    <p class="formnote" style="margin-top:12px">${s.phone
      ? 'Tap the number to call or send a text. Pay the store in cash or by GCash.'
      : 'This store has not added a contact number yet. The owner can add it in the seller settings.'}</p>
    <div class="modal-actions">
      ${typeof MMMessages === 'object' ? `<button class="btn" type="button" data-mm-store-chat="${esc(s.id)}">💬 Chat with seller</button>` : ''}
      ${s.phone ? `<a class="btn line" href="tel:${esc(String(s.phone).replace(/\s/g, ''))}">Call or text</a>` : ''}
      <button class="btn ${s.phone || typeof MMMessages === 'object' ? 'line' : ''}" type="button" id="contactOk">Close</button>
    </div>
  </div>`);
  $('#contactOk').addEventListener('click', closeModal);
}

function openStoreQuickView(id) {
  const s = state.stores.find(x => x.id === id && !x.hidden);
  if (!s) return;
  const c = catOf(s.cat);
  const rating = storeRating(s);
  const rs = storeReviews(s);
  const fav = isFav(s.id);
  const photo = safeCssUrl(s.photo);
  const coverStyle = photo
    ? `style="background-image:linear-gradient(rgba(0,0,0,.15),rgba(0,0,0,.4)),url('${esc(photo)}')"`
    : '';
  const allProds = Array.isArray(s.products) ? s.products : [];
  const topProds = allProds.slice(0, 4);
  const remaining = Math.max(0, allProds.length - topProds.length);
  const phoneClean = s.phone ? String(s.phone).replace(/[^\d+]/g, '') : '';

  openModal(`<div class="modal-body" id="qvModal" data-store-id="${esc(s.id)}">
    <div class="qv-cover" ${coverStyle}>${photo ? '' : esc(c.ico)}</div>
    <div class="qv-badges">
      <span class="tag">${esc(c.name)}</span>
      ${verifyBadge(s, 'Verified seller')}
      <span data-hours-store="${esc(s.id)}" data-hours-mode="qv-badge">${renderHoursMarkup(s, 'qv-badge')}</span>
    </div>
    <h3 style="margin:0;font-size:21px">${esc(s.name)}</h3>
    <p class="qv-sub">${esc(s.tagline)}</p>
    <div class="stars">${stars(rating)} <span>${rating ? rating.toFixed(1) : 'New'}${
      rs.length ? ` · ${rs.length} review${rs.length > 1 ? 's' : ''}` : ' · no reviews yet'
    } · 📍 ${esc(s.barangay)}, ${esc(s.town)}</span></div>

    <div class="qv-grid">
      <div class="qv-box">
        <h4>Top products (${allProds.length})</h4>
        ${topProds.length ? `<div class="qv-prod-list">
          ${topProds.map(p => {
            const img = p[2] ? safeImgSrc(p[2]) : '';
            return `<div class="qv-prod">
              <span class="qv-prod-thumb">${img ? `<img src="${esc(img)}" alt="${esc(p[0])}">` : esc(c.ico)}</span>
              <span class="qv-prod-name">${esc(p[0])}</span>
              <span class="qv-prod-price">${peso(p[1])}</span>
            </div>`;
          }).join('')}
        </div>${remaining ? `<p class="formnote" style="margin:8px 0 0">+ ${remaining} more item${remaining === 1 ? '' : 's'} in the full store</p>` : ''}`
        : '<p class="formnote" style="margin:0">No products listed yet — contact the seller directly to check stock.</p>'}
      </div>

      <div class="qv-box">
        <h4>Contact &amp; store info</h4>
        <div class="qv-contact-rows">
          <div class="qv-contact-row">
            <span>Call or text</span>
            <b>${phoneClean ? `<a href="tel:${esc(phoneClean)}">${esc(s.phone)}</a>` : 'Not added yet'}</b>
          </div>
          <div class="qv-contact-row">
            <span>Location</span>
            <b>${esc(s.barangay)}, ${esc(s.town)}</b>
          </div>
          <div class="qv-contact-row">
            <span>Payment</span>
            <b>GCash / Cash</b>
          </div>
          <div class="qv-contact-row">
            <span>Store hours</span>
            <div class="qv-hours-val" data-hours-store="${esc(s.id)}" data-hours-mode="qv-row">${renderHoursMarkup(s, 'qv-row')}</div>
          </div>
        </div>
        ${!s.phone ? '<p class="formnote" style="margin:8px 0 0">Open the full store page to view map, Q&amp;A, and reviews.</p>' : ''}
      </div>
    </div>

    <div class="qv-actions">
      <button type="button" class="btn sm line" data-close-modal="1">Close</button>
      <button type="button" class="btn sm line" data-fav="${esc(s.id)}">${fav ? '♥ Saved' : '♡ Save store'}</button>
      <a class="btn sm sun" href="#/deliver?store=${encodeURIComponent(s.id)}" data-qv-nav="1">Deliver order</a>
      <a class="btn sm" href="#/store/${encodeURIComponent(s.id)}" data-qv-nav="1">Open full store →</a>
    </div>
  </div>`, true);
}

/* ---------- events (set once) ---------- */
document.addEventListener('click', e => {
  const t = e.target;

  if (t.closest('[data-close-modal]')) { closeModal(); return; }
  if (t.closest('[data-qv-nav]')) { closeModal(); return; }

  const sellBtn = t.closest('[data-sell]');
  if (sellBtn) { e.preventDefault(); openSell(); return; }

  const cat = t.closest('[data-cat]');
  if (cat) { go('#/stores?cat=' + encodeURIComponent(cat.dataset.cat)); return; }

  const town = t.closest('[data-town]');
  if (town) { go('#/stores?town=' + encodeURIComponent(town.dataset.town)); return; }

  const fav = t.closest('[data-fav]');
  if (fav) { e.preventDefault(); toggleFav(fav.dataset.fav); return; }

  const contacts = t.closest('[data-contact]');
  if (contacts) { openContact(contacts.dataset.contact); return; }

  const qvBtn = t.closest('button[data-quick-store]');
  if (qvBtn) { e.preventDefault(); openStoreQuickView(qvBtn.dataset.quickStore); return; }

  const qvCard = t.closest('.store[data-quick-store]');
  if (qvCard && !t.closest('a, button, input, select, textarea, label')) {
    e.preventDefault();
    openStoreQuickView(qvCard.dataset.quickStore);
    return;
  }

  const qchip = t.closest('[data-q]');
  if (qchip) { go('#/stores?q=' + encodeURIComponent(qchip.dataset.q)); return; }

  if (t.closest('#navSignin') || t.closest('#footSignin') || t.closest('#accSignin')) {
    e.preventDefault(); openAuth('in'); return;
  }
  if (t.closest('[data-signout]')) {
    e.preventDefault();
    state.session = null;
    saveLocal();
    toast('Signed out.');
    go('#/');
    render();
    (async () => {
      if (window.MMDB && MMDB.online) {
        try { await MMDB.signOut(); } catch (err) { /* ignore */ }
      }
      if (typeof MMDigital === 'object' && typeof MMDigital.onSignOut === 'function') {
        try { await MMDigital.onSignOut(); } catch (err) { /* ignore */ }
      }
      renderHeader();
    })();
    return;
  }
  if (t.closest('#dpNotifBtn')) {
    e.preventDefault();
    if (typeof MMDigital === 'object') MMDigital.openNotificationsModal();
    return;
  }
  if (t.closest('[data-changepass]')) {
    e.preventDefault();
    openPasswordReset('set');
    return;
  }
  if (t.closest('#footSell') || t.closest('#navSell')) { openSell(); return; }
  if (t.closest('#modalClose') || t === $('#modal')) { closeModal(); return; }
  if (t.closest('#promoClose')) { state.site.promoOn = false; save(); $('#promoBar').hidden = true; return; }
});

document.addEventListener('submit', e => {
  if (e.target.id === 'heroSearch') {
    e.preventDefault();
    const q = $('#heroQ').value.trim();
    go('#/stores' + (q ? '?q=' + encodeURIComponent(q) : ''));
  }
  if (e.target.id === 'filterForm') {
    e.preventDefault();
    const p = new URLSearchParams();
    const q = $('#fq').value.trim();
    if (q) p.set('q', q);
    if ($('#ftown').value) p.set('town', $('#ftown').value);
    if ($('#fcat').value) p.set('cat', $('#fcat').value);
    if (routeInfo().params.get('deals') === '1' && !p.toString()) p.set('deals', '1');
    go('#/stores' + (p.toString() ? '?' + p.toString() : ''));
  }
});

document.addEventListener('input', e => {
  if (['fq', 'ftown', 'fcat', 'fsort'].includes(e.target.id)) paintStores();
});
document.addEventListener('change', e => {
  if (['ftown', 'fcat', 'fsort'].includes(e.target.id)) paintStores();
});

const burger = $('#burger'), nav = $('#nav');
burger.addEventListener('click', () => {
  const open = nav.classList.toggle('open');
  burger.setAttribute('aria-expanded', String(open));
});
nav.addEventListener('click', e => {
  if (e.target.closest('a,button')) {
    nav.classList.remove('open');
    burger.setAttribute('aria-expanded', 'false');
  }
});

window.addEventListener('hashchange', render);
window.addEventListener('popstate', render);

(async function boot() {
  const recoveryLink = /(^|[#&?])type=recovery(&|$)/.test(String(location.hash || '') + '&' + String(location.search || ''));
  if (recoveryLink) window.__mmRecoveryPending = true;
  if (window.MMDB && MMDB.hasKeys()) {
    try {
      await MMDB.init();
    } catch (err) {
      console.warn('Supabase:', err && err.message ? err.message : err);
      toast('Database offline. Running in local demo mode.', 'bad');
    }
  }
  if (typeof MMDigital === 'object') {
    try {
      await MMDigital.syncSession();
      MMDigital.refreshNotificationCount();
    } catch (err) {
      console.warn('Session sync:', err && err.message ? err.message : err);
    }
  }
  window.__mmBooted = true;
  renderHeader();
  render();
  if (window.__mmRecoveryPending) {
    window.__mmRecoveryPending = false;
    openPasswordReset('set');
  }
  window.addEventListener('mm-password-recovery', () => { window.__mmRecoveryPending = false; openPasswordReset('set'); });
  if (typeof MMMessages === 'object' && typeof MMMessages.init === 'function') {
    try { MMMessages.init().catch(err => console.warn('Messaging init:', err && err.message ? err.message : err)); } catch (err) { /* ignore */ }
  }
  if (!window.__mmHoursTimer) {
    window.__mmHoursTimer = setInterval(refreshLiveStoreHours, 30000);
  }
})();
