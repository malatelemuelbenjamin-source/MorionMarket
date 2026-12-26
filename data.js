// MorionMarket — demo store data, kept in this browser (localStorage).
const MM_KEY = 'morionmarket_v4';
// Offline demo only. Online admin access comes from the database
// (public.admin_users, checked through the is_admin RPC). This list is never
// used while Supabase is online and is not an authorization source.
const DEMO_ADMIN_EMAILS = ['lemuelbenjamin.malate@gmail.com', 'lemuebenjamin.malate@gmail.com'];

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
    users: DEMO_ADMIN_EMAILS.map(em => ({ email: em, name: 'Lemuel Benjamin Malate', pass: '', role: 'admin' })),
    favorites: [],
    riders: [],
    drivers: [],
    deliveries: [],
    rides: [],
    storefrontReports: [],
    qrScans: [],
    sukiCampaigns: [],
    sukiAccounts: [],
    sukiPointsTx: [],
    sukiStampCards: [],
    sukiStampTx: [],
    sukiVouchers: [],
    sukiVoucherClaims: [],
    sukiRedemptions: [],
    sukiAudit: [],
    productReviews: [],
    sellerReviews: [],
    reviewReplies: [],
    reviewReports: [],
    customerFeedback: [],
    reviewModLog: [],
    promotions: [],
    promoCodes: [],
    couponRedemptions: [],
    campaignEvents: [],
    analyticsEvents: [],
    businessAlerts: [],
    reportRecords: [],
    orderHistory: [],
    orderNotes: [],
    orderIssues: [],
    orderMessages: [],
    orderVerifications: [],
    orderNotifications: [],
    session: null
  };
}

// Declared before load() because load() uses them during startup.
const uid = p => p + Math.random().toString(36).slice(2, 8);
const newUuid = () => {
  // 1. Native (secure contexts).
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  } catch (e) { /* fall through */ }
  // 2. crypto.getRandomValues (works in more contexts than randomUUID).
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
      const b = new Uint8Array(16);
      crypto.getRandomValues(b);
      // Set version (4) and variant (10xx).
      b[6] = (b[6] & 0x0f) | 0x40;
      b[8] = (b[8] & 0x3f) | 0x80;
      const h = [...b].map(x => x.toString(16).padStart(2, '0')).join('');
      return h.slice(0, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16) + '-' + h.slice(16, 20) + '-' + h.slice(20, 32);
    }
  } catch (e) { /* fall through */ }
  // 3. Math.random fallback: always valid RFC4122 v4 format.
  let r = '';
  for (let i = 0; i < 32; i++) r += Math.floor(Math.random() * 16).toString(16);
  return r.slice(0, 8) + '-' + r.slice(8, 12) + '-4' + r.slice(13, 16) + '-' + (8 + Math.floor(Math.random() * 4)).toString(16) + r.slice(17, 20) + '-' + r.slice(20, 32);
};
const normEmail = email => String(email || '').trim().toLowerCase();
const isAdminEmail = email => {
  const em = normEmail(email);
  if (!em) return false;
  // Online: only the database result (state.session.role from the is_admin RPC) counts.
  if (state && state.session && normEmail(state.session.email) === em && state.session.role === 'admin') return true;
  if (typeof window !== 'undefined' && window.MMDB && window.MMDB.online) return false;
  return DEMO_ADMIN_EMAILS.includes(em);
};

// True when the email is a platform owner account. Online this asks the server
// (adminEmails from /api/digital/auth/session), so a fresh owner sign-in always
// takes the admin path and gets a real Supabase admin session for RLS writes.
function isOwnerAccount(email) {
  const em = normEmail(email);
  if (!em) return false;
  if (isAdminEmail(email)) return true;
  try {
    if (typeof window !== 'undefined' && window.MMDigital && typeof window.MMDigital.isOwnerEmail === 'function') {
      return window.MMDigital.isOwnerEmail(email);
    }
  } catch (e) { /* ignore */ }
  return false;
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
      rides: saved.rides || base.rides,
      storefrontReports: saved.storefrontReports || base.storefrontReports,
      qrScans: Array.isArray(saved.qrScans) ? saved.qrScans : [],
      sukiCampaigns: Array.isArray(saved.sukiCampaigns) ? saved.sukiCampaigns : [],
      sukiAccounts: Array.isArray(saved.sukiAccounts) ? saved.sukiAccounts : [],
      sukiPointsTx: Array.isArray(saved.sukiPointsTx) ? saved.sukiPointsTx : [],
      sukiStampCards: Array.isArray(saved.sukiStampCards) ? saved.sukiStampCards : [],
      sukiStampTx: Array.isArray(saved.sukiStampTx) ? saved.sukiStampTx : [],
      sukiVouchers: Array.isArray(saved.sukiVouchers) ? saved.sukiVouchers : [],
      sukiVoucherClaims: Array.isArray(saved.sukiVoucherClaims) ? saved.sukiVoucherClaims : [],
      sukiRedemptions: Array.isArray(saved.sukiRedemptions) ? saved.sukiRedemptions : [],
      sukiAudit: Array.isArray(saved.sukiAudit) ? saved.sukiAudit : [],
      promotions: Array.isArray(saved.promotions) ? saved.promotions : [],
      promoCodes: Array.isArray(saved.promoCodes) ? saved.promoCodes : [],
      couponRedemptions: Array.isArray(saved.couponRedemptions) ? saved.couponRedemptions : [],
      campaignEvents: Array.isArray(saved.campaignEvents) ? saved.campaignEvents : [],
      orderHistory: Array.isArray(saved.orderHistory) ? saved.orderHistory : [],
      orderNotes: Array.isArray(saved.orderNotes) ? saved.orderNotes : [],
      orderIssues: Array.isArray(saved.orderIssues) ? saved.orderIssues : [],
      orderMessages: Array.isArray(saved.orderMessages) ? saved.orderMessages : [],
      orderVerifications: Array.isArray(saved.orderVerifications) ? saved.orderVerifications : [],
      orderNotifications: Array.isArray(saved.orderNotifications) ? saved.orderNotifications : []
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
      s.openTime = normalizeHhmm(s.openTime, '07:00');
      s.closeTime = normalizeHhmm(s.closeTime, '19:00');
      if (!Array.isArray(s.questions)) s.questions = [];
      else s.questions = s.questions.filter(q => q && q.question).map(q => ({
        id: String(q.id || uid('q')),
        by: String(q.by || 'Visitor'),
        email: String(q.email || ''),
        question: String(q.question || ''),
        reply: String(q.reply || ''),
        repliedBy: String(q.repliedBy || ''),
        repliedAt: String(q.repliedAt || ''),
        createdAt: String(q.createdAt || new Date().toISOString().slice(0, 10))
      }));
      // Products are [name, price, photo, description, available, section, id].
      // Older saved rows have only the first three values. Keep the database id
      // when it is present so a save updates the row instead of adding a copy.
      s.products = (s.products || []).map(p => {
        const row = [p[0], Number(p[1]) || 0, p[2] || '', String(p[3] || ''), p[4] !== false, String(p[5] || '')];
        if (p[6]) row.push(String(p[6]));
        return row;
      });
    });
    merged.storefrontReports = Array.isArray(merged.storefrontReports) ? merged.storefrontReports : [];
    merged.qrScans = Array.isArray(merged.qrScans) ? merged.qrScans : [];
    merged.sukiCampaigns = Array.isArray(merged.sukiCampaigns) ? merged.sukiCampaigns : [];
    merged.sukiAccounts = Array.isArray(merged.sukiAccounts) ? merged.sukiAccounts : [];
    merged.sukiPointsTx = Array.isArray(merged.sukiPointsTx) ? merged.sukiPointsTx : [];
    merged.sukiStampCards = Array.isArray(merged.sukiStampCards) ? merged.sukiStampCards : [];
    merged.sukiStampTx = Array.isArray(merged.sukiStampTx) ? merged.sukiStampTx : [];
    merged.sukiVouchers = Array.isArray(merged.sukiVouchers) ? merged.sukiVouchers : [];
    merged.sukiVoucherClaims = Array.isArray(merged.sukiVoucherClaims) ? merged.sukiVoucherClaims : [];
    merged.sukiRedemptions = Array.isArray(merged.sukiRedemptions) ? merged.sukiRedemptions : [];
    merged.sukiAudit = Array.isArray(merged.sukiAudit) ? merged.sukiAudit : [];
    merged.orderHistory = Array.isArray(merged.orderHistory) ? merged.orderHistory : [];
    merged.orderNotes = Array.isArray(merged.orderNotes) ? merged.orderNotes : [];
    merged.orderIssues = Array.isArray(merged.orderIssues) ? merged.orderIssues : [];
    merged.orderMessages = Array.isArray(merged.orderMessages) ? merged.orderMessages : [];
    merged.orderVerifications = Array.isArray(merged.orderVerifications) ? merged.orderVerifications : [];
    merged.orderNotifications = Array.isArray(merged.orderNotifications) ? merged.orderNotifications : [];
    (merged.deliveries || []).forEach(d => {
      if (!d.orderStatus) d.orderStatus = d.status === 'delivered' ? 'completed' : d.status === 'picked' ? 'out_for_delivery' : d.status === 'accepted' ? 'confirmed' : 'placed';
      if (!d.fulfillmentMethod) d.fulfillmentMethod = 'delivery';
      if (!d.paymentStatus) d.paymentStatus = 'unpaid';
      if (d.instructions == null) d.instructions = d.note || '';
      if (d.refundStatus == null) d.refundStatus = 'none';
    });
    ['riders', 'drivers'].forEach(k => (merged[k] || []).forEach(r => {
      if (!r.verify) r.verify = { status: 'none', docs: {} };
      if (r.verified == null) r.verified = false;
    }));
    merged.users = Array.isArray(merged.users) ? merged.users.slice() : [];
    DEMO_ADMIN_EMAILS.slice().reverse().forEach(em => {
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
// The flush is centralized here so every mutation persists right away,
// even if the page is closed before the debounced push fires.
function save() {
  saveLocal();
  if (window.MMDB && window.MMDB.online) {
    window.MMDB.queuePush();
    if (typeof window.MMDB.flushPush === 'function') window.MMDB.flushPush().catch(() => {});
  }
}

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function safeDecode(val) {
  const s = String(val == null ? '' : val);
  try { return decodeURIComponent(s); } catch (e) { return s; }
}
const peso = n => '₱' + Number(n).toLocaleString('en-PH');
const catOf = key => CATS.find(c => c.key === key) || CATS[CATS.length - 1];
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

function normalizeHhmm(val, fallback) {
  const fb = fallback || '07:00';
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(val || '').trim());
  if (!m) return fb;
  const h = Math.min(23, Math.max(0, Number(m[1])));
  const min = Math.min(59, Math.max(0, Number(m[2])));
  return String(h).padStart(2, '0') + ':' + String(min).padStart(2, '0');
}

function parseTimeMin(hhmm) {
  const norm = normalizeHhmm(hhmm, '00:00');
  const [h, m] = norm.split(':').map(Number);
  return (h * 60) + m;
}

function formatTime12(hhmm) {
  const norm = normalizeHhmm(hhmm, '07:00');
  const [h, m] = norm.split(':').map(Number);
  const ampm = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 || 12;
  return h12 + ':' + String(m).padStart(2, '0') + ' ' + ampm;
}

function manilaMinutesNow(nowDate) {
  const d = nowDate instanceof Date ? nowDate : new Date();
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Manila',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    }).formatToParts(d);
    const hh = Number((parts.find(p => p.type === 'hour') || {}).value) % 24;
    const mm = Number((parts.find(p => p.type === 'minute') || {}).value) || 0;
    if (!Number.isNaN(hh)) return (hh * 60) + mm;
  } catch (e) { /* fallback to local clock */ }
  return (d.getHours() * 60) + d.getMinutes();
}

function storeHoursStatus(s, nowDate) {
  const openTime = normalizeHhmm(s && s.openTime, '07:00');
  const closeTime = normalizeHhmm(s && s.closeTime, '19:00');
  const openMin = parseTimeMin(openTime);
  const closeMin = parseTimeMin(closeTime);
  const paused = !!(s && s.paused);
  const is24h = openMin === closeMin;
  const nowMin = manilaMinutesNow(nowDate);
  let withinHours = true;
  if (!is24h) {
    withinHours = closeMin > openMin
      ? (nowMin >= openMin && nowMin < closeMin)
      : (nowMin >= openMin || nowMin < closeMin);
  }
  const open = !paused && withinHours;
  const rangeText = is24h ? 'Open 24 hours' : (formatTime12(openTime) + ' – ' + formatTime12(closeTime));
  let detail = '';
  if (paused) detail = 'Paused orders';
  else if (is24h) detail = 'Open 24 hours';
  else if (open) detail = 'Closes ' + formatTime12(closeTime);
  else detail = 'Opens ' + formatTime12(openTime);
  return {
    open,
    paused,
    is24h,
    openTime,
    closeTime,
    label: open ? 'Open Now' : 'Closed',
    detail,
    rangeText,
    statusClass: open ? 'is-open' : 'is-closed'
  };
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

const ORDER_STATUS_LABEL = {
  placed: 'Order placed', awaiting_confirmation: 'Awaiting confirmation', confirmed: 'Confirmed',
  preparing: 'Preparing', ready_for_pickup: 'Ready for pickup', awaiting_handover: 'Awaiting handover',
  out_for_delivery: 'Out for delivery', delivered: 'Delivered', completed: 'Completed',
  cancelled: 'Cancelled', refund_processing: 'Refund processing', refunded: 'Refunded'
};

// Direct upload to Supabase Storage for large files (5-25 MB).
// The server only signs the upload; the browser sends the file straight to
// Storage, then the post request carries just the small upload key. This keeps
// post requests under Vercel's ~4.5 MB request body limit.
window.MMUpload = (function () {
  async function authHeaders() {
    const h = { 'Content-Type': 'application/json', Accept: 'application/json', 'X-Requested-With': 'MorionMarket' };
    try {
      if (window.MMDB && MMDB.client && MMDB.client.auth && MMDB.client.auth.getSession) {
        const { data } = await MMDB.client.auth.getSession();
        const tok = data && data.session && data.session.access_token;
        if (tok) h.Authorization = 'Bearer ' + tok;
      }
    } catch (e) { /* ignore */ }
    if (!h.Authorization) {
      try {
        const t = (typeof MMDigital !== 'undefined' && MMDigital && typeof MMDigital.getToken === 'function') ? MMDigital.getToken() : '';
        if (t) h.Authorization = 'Bearer ' + t;
      } catch (e) { /* ignore */ }
    }
    return h;
  }
  async function upload(file, scope, onProgress) {
    if (!file) throw new Error('No file selected.');
    if (typeof onProgress === 'function') onProgress(0);
    const signRes = await fetch('/api/digital/uploads/sign', {
      method: 'POST',
      credentials: 'same-origin',
      headers: await authHeaders(),
      body: JSON.stringify({ scope, fileName: file.name || 'file', size: file.size || 0, contentType: file.type || '' })
    });
    const info = await signRes.json().catch(() => ({}));
    if (!signRes.ok || !info.uploadUrl || !info.key) {
      throw new Error(info.error || 'Could not start the upload. Sign in again and retry.');
    }
    const apikey = info.apikey || '';
    const put = await fetch(info.uploadUrl, {
      method: 'PUT',
      headers: Object.assign(
        { 'Content-Type': file.type || 'application/octet-stream', 'x-upsert': 'false' },
        apikey ? { apikey, Authorization: 'Bearer ' + apikey } : {}
      ),
      body: file
    });
    if (!put.ok) {
      let msg = 'The file could not be uploaded. Check your connection and try again.';
      try { const e = await put.json(); msg = (e && (e.message || e.error)) || msg; } catch (e) { /* ignore */ }
      throw new Error(msg);
    }
    if (typeof onProgress === 'function') onProgress(100);
    return info.key;
  }
  return { upload };
})();
