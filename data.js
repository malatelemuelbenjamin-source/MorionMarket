// MorionMarket — demo store data, kept in this browser (localStorage).
const MM_KEY = 'morionmarket_v4';
// The owner account. Admin access is tied to this email only, never to a stored role.
const ADMIN_EMAIL = 'lemuelbenjamin.malate@gmail.com';
const ADMIN_EMAILS = ['lemuelbenjamin.malate@gmail.com', 'lemuebenjamin.malate@gmail.com'];

// Photos are loaded from Wikimedia Commons, so the repo stays text only.
const IMGS = {
  moriones: 'https://upload.wikimedia.org/wikipedia/commons/thumb/1/1b/Moriones_of_Marinduque.jpg/1280px-Moriones_of_Marinduque.jpg',
  cathedral: 'https://upload.wikimedia.org/wikipedia/commons/thumb/b/bc/Boac_Cathedral_Marinduque.jpg/1280px-Boac_Cathedral_Marinduque.jpg',
  poctoy: 'https://upload.wikimedia.org/wikipedia/commons/thumb/a/a8/Poctoy_Pier_2014.jpg/1280px-Poctoy_Pier_2014.jpg',
  malindig: 'https://upload.wikimedia.org/wikipedia/commons/thumb/c/cd/Malindigsun2.jpg/1280px-Malindigsun2.jpg',
  coast: 'https://upload.wikimedia.org/wikipedia/commons/thumb/c/c7/Marinduque_1.JPG/1280px-Marinduque_1.JPG',
  tricycle: 'https://upload.wikimedia.org/wikipedia/commons/thumb/b/b2/Tricycle_In_Boac.JPG/1280px-Tricycle_In_Boac.JPG'
};

const PHOTOS = [
  { src: IMGS.moriones, label: 'Moriones festival' },
  { src: IMGS.cathedral, label: 'Boac Cathedral' },
  { src: IMGS.poctoy, label: 'Poctoy Pier, Torrijos' },
  { src: IMGS.malindig, label: 'Mount Malindig' },
  { src: IMGS.coast, label: 'Marinduque coast' },
  { src: IMGS.tricycle, label: 'Tricycle in Boac' }
];

const TOWNS = ['Boac', 'Gasan', 'Buenavista', 'Mogpog', 'Santa Cruz', 'Torrijos'];

const TOWN_POINT = {
  Boac: [13.4467, 121.84],
  Gasan: [13.3225, 121.8486],
  Buenavista: [13.25, 121.9375],
  Mogpog: [13.4786, 121.8614],
  'Santa Cruz': [13.4722, 122.0267],
  Torrijos: [13.3167, 122.0833]
};

const VEHICLES = [
  { key: 'tricycle', name: 'Tricycle', ico: '🛺', rate: 14, seats: 3, note: 'Good for 1 to 3 riders' },
  { key: 'habal', name: 'Habal-habal', ico: '🏍️', rate: 12, seats: 1, note: 'Fastest for one rider' },
  { key: 'van', name: 'Van', ico: '🚐', rate: 18, seats: 10, note: 'Best for groups and bags' }
];

function townKm(a, b) {
  const p = TOWN_POINT[a], q = TOWN_POINT[b];
  if (!p || !q) return 0;
  const R = 6371, rad = d => (d * Math.PI) / 180;
  const dLat = rad(q[0] - p[0]), dLon = rad(q[1] - p[1]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(p[0])) * Math.cos(rad(q[0])) * Math.sin(dLon / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(h)) * 1.35 * 10) / 10;
}

function rideFare(vehicleKey, from, to) {
  const v = VEHICLES.find(x => x.key === vehicleKey) || VEHICLES[0];
  const km = from === to ? 3 : townKm(from, to);
  const raw = Math.max(25, km * v.rate);
  return Math.ceil(raw / 5) * 5;
}

function deliveryFee(fromTown, toTown) {
  return fromTown === toTown ? 25 : 55;
}

const CATS = [
  { key: 'meat', ico: '🥩', name: 'Meat Shop', fil: 'Karnehan' },
  { key: 'fish', ico: '🐟', name: 'Fish & Seafood', fil: 'Isdaan' },
  { key: 'veg', ico: '🥬', name: 'Vegetable Section', fil: 'Gulayan' },
  { key: 'fruit', ico: '🍍', name: 'Fruits', fil: 'Prutasan' },
  { key: 'grocery', ico: '🛒', name: 'Groceries / Sari-sari', fil: 'Tindahan' },
  { key: 'rice', ico: '🌾', name: 'Rice & Grains', fil: 'Bigasan' },
  { key: 'native', ico: '🍠', name: 'Native Foods', fil: 'Kakanin & Ulam' },
  { key: 'resto', ico: '🍲', name: 'Carinderia', fil: 'Kainan' },
  { key: 'bakery', ico: '🥖', name: 'Bakery', fil: 'Panaderia' },
  { key: 'coffee', ico: '☕', name: 'Coffee & Snacks', fil: 'Merienda' },
  { key: 'pasalubong', ico: '🧺', name: 'Pasalubong & Crafts', fil: 'Pasalubong' },
  { key: 'dry', ico: '👕', name: 'Dry Goods & Ukay', fil: 'Ukay & Damit' },
  { key: 'flowers', ico: '🌺', name: 'Flowers & Plants', fil: 'Halaman' },
  { key: 'repair', ico: '🔧', name: 'Repair & Services', fil: 'Serbisyo' },
  { key: 'salon', ico: '💈', name: 'Salon & Barber', fil: 'Gupitan' },
  { key: 'hardware', ico: '🔨', name: 'Hardware', fil: 'Ferreteria' },
  { key: 'laundry', ico: '🧺', name: 'Laundry Shop', fil: 'Labahan' },
  { key: 'pet', ico: '🐾', name: 'Pet & Vet Supplies', fil: 'Para sa Alaga' },
  { key: 'pharmacy', ico: '💊', name: 'Pharmacy', fil: 'Botika' },
  { key: 'motor', ico: '🔩', name: 'Motor Parts & Vulcanizing', fil: 'Talyer' },
  { key: 'agri', ico: '🐓', name: 'Agri-vet & Feeds', fil: 'Pakain & Binhi' },
  { key: 'water', ico: '💧', name: 'Water & LPG', fil: 'Tubig & Gasul' },
  { key: 'school', ico: '📚', name: 'School & Printing', fil: 'Gamit Eskwela' },
  { key: 'furniture', ico: '🪑', name: 'Furniture & Appliances', fil: 'Muebles' },
  { key: 'cellphone', ico: '📱', name: 'Cellphone & Electronics', fil: 'Gadget' },
  { key: 'resort', ico: '🏖️', name: 'Resort & Lodging', fil: 'Bakasyunan' },
  { key: 'other', ico: '🏬', name: 'Other Stores', fil: 'Iba pa' }
];

function seed() {
  // The market starts empty. Every store and product comes from a real seller,
  // after the admin approves the request. No sample store is shipped.
  const stores = [];

  return {
    site: {
      brand: 'MorionMarket',
      badge: '🎭 Marinduque · 6 towns · low budget',
      headline: 'Murang merkado,',
      headline2: 'online na.',
      sub: 'MorionMarket is the low-budget market of Marinduque. Find karinderias, sari-sari stores, fish stalls, bakeries, hardware and home services from Boac to Torrijos. Order straight from the suki, pay via GCash or cash, and let a rider bring it home.',
      accent: '#b0202f',
      price: 199,        // store or stall, per month
      riderPrice: 99,    // COM Rider and COM Sakay driver, per month
      gcash: '',
      promoOn: false,
      promo: 'Store owners pay ₱199 a month for a storefront. COM Rider and COM Sakay drivers pay ₱99 a month.',
      heroPhotos: [IMGS.moriones, IMGS.coast, IMGS.poctoy],
      dealText: '',
      dealOld: 0,
      dealPrice: 0
    },
    stores,
    requests: [],
    users: ADMIN_EMAILS.map(em => ({ email: em, name: 'Lemuel Benjamin Malate', pass: '', role: 'admin' })),
    favorites: [],
    riders: [],
    drivers: [],
    deliveries: [],
    rides: [],
    session: null
  };
}

let state = load();

function load() {
  try {
    const raw = localStorage.getItem(MM_KEY);
    if (!raw) return seed();
    const saved = JSON.parse(raw);
    const base = seed();
    const merged = {
      ...base, ...saved,
      site: { ...base.site, ...(saved.site || {}) },
      riders: saved.riders || base.riders,
      drivers: saved.drivers || base.drivers,
      deliveries: saved.deliveries || base.deliveries,
      rides: saved.rides || base.rides
    };
    // New rates: store ₱199, rider and COM Sakay ₱99. Move an old saved copy.
    if (!merged.site.riderPrice || Number(merged.site.riderPrice) === 100) merged.site.riderPrice = 99;
    if (!merged.site.price || Number(merged.site.price) === 200 || Number(merged.site.price) === 99) merged.site.price = 199;
    if (merged.site.promo === 'Store owners pay ₱200 a month for a storefront. COM Rider and COM Sakay drivers pay ₱100 a month.') {
      merged.site.promo = base.site.promo;
    }
    (merged.stores || []).forEach(s => {
      if (s.phone == null) s.phone = '';
      if (!s.verify) s.verify = { status: 'none', docs: {} };
      if (!Array.isArray(s.photos)) s.photos = [];
      if (s.verified == null) s.verified = false;
      // Products are [name, price, photo]. Older saved rows have no photo.
      s.products = (s.products || []).map(p => [p[0], Number(p[1]) || 0, p[2] || '']);
    });
    ['riders', 'drivers'].forEach(k => (merged[k] || []).forEach(r => {
      if (!r.verify) r.verify = { status: 'none', docs: {} };
      if (r.verified == null) r.verified = false;
    }));
    merged.users = Array.isArray(merged.users) ? merged.users.slice() : [];
    ADMIN_EMAILS.slice().reverse().forEach(em => {
      const target = normEmail(em);
      const ownerUser = merged.users.find(u => normEmail(u.email) === target);
      if (ownerUser) ownerUser.role = 'admin';
      else merged.users.unshift({ email: target, name: 'Lemuel Benjamin Malate', pass: '', role: 'admin' });
    });
    return merged;
  } catch (e) {
    return seed();
  }
}

function saveLocal() {
  try { localStorage.setItem(MM_KEY, JSON.stringify(state)); } catch (e) { /* storage full or blocked */ }
}

// Local cache first, then Supabase when it is connected.
function save() {
  saveLocal();
  if (window.MMDB && window.MMDB.online) window.MMDB.queuePush();
}

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const peso = n => '₱' + Number(n).toLocaleString('en-PH');
const catOf = key => CATS.find(c => c.key === key) || CATS[CATS.length - 1];
const uid = p => p + Math.random().toString(36).slice(2, 8);
const normEmail = email => String(email || '').trim().toLowerCase();
const isAdminEmail = email => ADMIN_EMAILS.includes(normEmail(email));
const vehOf = key => VEHICLES.find(v => v.key === key) || VEHICLES[0];

function currentUser() {
  if (!state.session) return null;
  const se = normEmail(state.session.email);
  return state.users.find(u => normEmail(u.email) === se) || state.session;
}

// Admin is decided by the owner email only. A stored role can never make an admin.
function isAdmin() {
  const u = currentUser();
  return !!u && isAdminEmail(u.email);
}

// The role comes from the data: owner email, store owner, rider or driver record.
function roleOf(u) {
  if (!u) return 'guest';
  const em = normEmail(u.email);
  if (isAdminEmail(em)) return 'admin';
  if (state.stores.some(s => s.ownerEmail && normEmail(s.ownerEmail) === em)) return 'seller';
  if (state.riders.some(r => normEmail(r.email) === em)) return 'rider';
  if (state.drivers.some(r => normEmail(r.email) === em)) return 'driver';
  return u.role || 'buyer';
}

function myStore() {
  const u = currentUser();
  if (!u) return null;
  const em = normEmail(u.email);
  return state.stores.find(s => s.ownerEmail && normEmail(s.ownerEmail) === em) || null;
}

function riderRecord(email) { const em = normEmail(email); return state.riders.find(r => normEmail(r.email) === em) || null; }
function driverRecord(email) { const em = normEmail(email); return state.drivers.find(r => normEmail(r.email) === em) || null; }

function liveStores() {
  return state.stores.filter(s => !s.hidden);
}

function stars(rating) {
  const full = Math.round(Number(rating) || 0);
  return '★★★★★'.slice(0, full) + '☆☆☆☆☆'.slice(0, 5 - full);
}

function storeReviews(s) {
  return s.reviews && s.reviews.length ? s.reviews : [];
}

function storeRating(s) {
  const rs = storeReviews(s);
  if (!rs.length) return Number(s.rating) || 0;
  return rs.reduce((a, r) => a + Number(r.stars), 0) / rs.length;
}

function cheapest(s) {
  if (!s.products || !s.products.length) return null;
  return s.products.reduce((min, p) => (p[1] < min[1] ? p : min), s.products[0]);
}

function toast(msg, kind) {
  const box = $('#toasts');
  if (!box) return;
  const el = document.createElement('div');
  el.className = 'toast ' + (kind || '');
  el.textContent = msg;
  box.appendChild(el);
  setTimeout(() => el.remove(), 3200);
}

function openModal(html, wide) {
  const dlg = $('#modal');
  $('#modalBody').innerHTML = html;
  dlg.classList.toggle('wide', !!wide);
  if (!dlg.open) dlg.showModal();
}

function closeModal() {
  const dlg = $('#modal');
  if (dlg && dlg.open) dlg.close();
}

function safeImgSrc(u) {
  const s = String(u || '').trim();
  if (!s) return '';
  if (/^data:image\/(png|jpe?g|gif|webp|svg\+xml);base64,[a-z0-9+/=]+$/i.test(s)) return s;
  if (s.startsWith('/api/') && !s.includes('..')) return s;
  if (/^https?:\/\//i.test(s)) return s;
  return '';
}

function safeCssUrl(u) {
  const s = safeImgSrc(u);
  return s ? s.replace(/['"()\\\r\n]/g, '') : '';
}

function openConfirmModal(title, message, onConfirm, confirmLabel) {
  openModal(`<div class="modal-body">
    <h3>${esc(title || 'Confirm action')}</h3>
    <p class="sub">${esc(message || '')}</p>
    <div class="modal-actions">
      <button class="btn line" type="button" id="mmConfCancel">Cancel</button>
      <button class="btn bad" type="button" id="mmConfOk">${esc(confirmLabel || 'Confirm')}</button>
    </div>
  </div>`);
  $('#mmConfCancel')?.addEventListener('click', closeModal);
  $('#mmConfOk')?.addEventListener('click', () => {
    closeModal();
    if (typeof onConfirm === 'function') onConfirm();
  });
}

function applyAccent() {
  const a = state.site.accent || '#b0202f';
  document.documentElement.style.setProperty('--brand', a);
  const tile = $('.brand .mk');
  if (tile) tile.style.background = `linear-gradient(135deg,${a},var(--gold))`;
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', a);
}

function go(hash) {
  if (location.hash === hash) render();
  else location.hash = hash;
}

const STATUS_LABEL = {
  requested: 'Waiting for rider', accepted: 'Rider on the way', picked: 'Picked up',
  delivered: 'Delivered', ongoing: 'On the way', done: 'Finished'
};

const RIDE_LABEL = {
  requested: 'Waiting for driver', accepted: 'Driver assigned', ongoing: 'On the way', done: 'Finished'
};
