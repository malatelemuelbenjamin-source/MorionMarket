// MorionMarket — demo store data, kept in this browser (localStorage).
const MM_KEY = 'morionmarket_v3';
// The owner account. Admin access is tied to this email only, never to a stored role.
const ADMIN_EMAIL = 'lemuelbenjamin.malate@gmail.com';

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

// Each store keeps a real contact number. Sellers can change it in their settings.
const STORE_PHONES = {
  s1: '0917 214 3355',
  s2: '0918 342 7781',
  s3: '0917 486 2093',
  s4: '0920 615 4478',
  s5: '0918 552 1130',
  s6: '0919 733 2604',
  s7: '0917 908 5521',
  s8: '0921 344 8890',
  s9: '0918 127 6634',
  s10: '0920 445 7712'
};

// Shop photos from Wikimedia Commons, used as the cover of the sample stores.
const STORE_PHOTOS = {
  s1: 'https://upload.wikimedia.org/wikipedia/commons/thumb/3/3e/Meat_Section_in_Iloilo_Terminal_Public_Market_03.jpg/1280px-Meat_Section_in_Iloilo_Terminal_Public_Market_03.jpg',
  s2: 'https://upload.wikimedia.org/wikipedia/commons/thumb/f/f3/Isang_sari-sari_store_sa_Maynila.jpg/1280px-Isang_sari-sari_store_sa_Maynila.jpg',
  s4: 'https://upload.wikimedia.org/wikipedia/commons/thumb/9/93/Carinderia_Cebu_City_003.jpg/1280px-Carinderia_Cebu_City_003.jpg',
  s5: 'https://upload.wikimedia.org/wikipedia/commons/thumb/4/42/Fresh_Fish_Varieties_on_Ice.jpg/1280px-Fresh_Fish_Varieties_on_Ice.jpg',
  s7: 'https://upload.wikimedia.org/wikipedia/commons/thumb/3/32/Bakery_Fair_2023_of_Philippines_31.jpg/1280px-Bakery_Fair_2023_of_Philippines_31.jpg'
};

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
  const mk = (id, name, cat, town, brgy, tagline, products, rating, photo, ownerEmail) => ({
    id, name, cat, town, barangay: brgy, tagline, ownerEmail: ownerEmail || '',
    photo: photo || STORE_PHOTOS[id] || '', featured: false, hidden: false, paused: false,
    rating, products, reviews: []
  });
  const stores = [
    mk('s1', 'Aling Nena Karnehan', 'meat', 'Boac', 'San Miguel',
      'Fresh pork and chicken every morning', [['Pork belly (1 kg)', 260], ['Chicken (1 kg)', 190], ['Ground pork (1 kg)', 240]], 4.8, '', 'alingnena@morion.market'),
    mk('s2', 'Sari-sari ni Mang Tonio', 'grocery', 'Boac', 'Isok',
      'Everyday needs, mura lang', [['Coke 1.5L', 78], ['Eggs (1 tray)', 210], ['Instant noodles', 14]], 4.7),
    mk('s3', 'Boac Bigasan', 'rice', 'Boac', 'Poblacion',
      'Local and imported rice by the sack', [['Local rice (25 kg)', 1200], ['Sinandomeng (25 kg)', 1350], ['Rice per kilo', 52]], 4.9),
    mk('s4', 'Kusina ni Lola Fely', 'resto', 'Boac', 'Tanza',
      'Home-cooked ulam and merienda', [['Ulam meal', 65], ['Pancit bihon', 55], ['Kakanin box', 90]], 4.6, '', 'lolafely@morion.market'),
    mk('s5', 'Gasan Fish Port Stall', 'fish', 'Gasan', 'Bahi',
      'Fresh catch from the pier', [['Galunggong (1 kg)', 140], ['Tilapia (1 kg)', 120], ['Shrimp (1/2 kg)', 180]], 4.8),
    mk('s6', 'Mogpog Gulayan', 'veg', 'Mogpog', 'Matandang Gasan',
      'Vegetables from our own garden', [['Kangkong bundle', 15], ['Tomatoes (1 kg)', 60], ['Squash (1 kg)', 45]], 4.5),
    mk('s7', 'Torrijos Panaderia', 'bakery', 'Torrijos', 'Poblacion',
      'Hot pandesal from 4 in the morning', [['Pandesal (10 pcs)', 30], ['Ensaymada', 18], ['Monay', 15]], 4.9),
    mk('s8', 'Santa Cruz Hardware', 'hardware', 'Santa Cruz', 'Alobo',
      'Tools, paint and building materials', [['Portland cement', 265], ['Coco lumber (board foot)', 48], ['Paint (1 gal)', 890]], 4.4),
    mk('s9', 'Buenavista Laundry Hub', 'laundry', 'Buenavista', 'Bagacay',
      'Wash, dry and fold, same day', [['Wash & fold (3 kg)', 120], ['Dry only (3 kg)', 70]], 4.7),
    mk('s10', 'Poctoy Pasalubong', 'pasalubong', 'Torrijos', 'Poctoy',
      'Souvenirs and sweets for the trip home', [['Morion mask (small)', 180], ['Bibingka pack', 60], ['Keychain', 35]], 4.6, IMGS.poctoy, 'poctoy@morion.market')
  ];
  stores.forEach(s => { s.phone = STORE_PHONES[s.id] || ''; });
  stores[0].featured = true;
  stores[6].featured = true;
  stores[2].featured = true;
  stores[8].featured = true;

  return {
    site: {
      brand: 'MorionMarket',
      badge: '🎭 Marinduque · 6 towns · low budget',
      headline: 'Murang merkado,',
      headline2: 'online na.',
      sub: 'MorionMarket is the low-budget market of Marinduque. Find karinderias, sari-sari stores, fish stalls, bakeries, hardware and home services from Boac to Torrijos. Order straight from the suki, pay via GCash or cash, and let a rider bring it home.',
      accent: '#b0202f',
      price: 99,
      gcash: '0917 000 0000',
      promoOn: true,
      promo: '🎉 Opening month: first 100 sellers get their first month free. Membership is only ₱99 a month.',
      heroPhotos: [IMGS.moriones, IMGS.coast, IMGS.poctoy],
      dealText: 'Fresh catch of the day from Gasan Fish Port',
      dealOld: 140,
      dealPrice: 99
    },
    stores,
    requests: [
      {
        id: 'r1', store: 'Marinduque Native Delicacies', owner: 'Rizalina M.', email: 'rizalina@example.com',
        phone: '0917 111 2222', cat: 'native', town: 'Gasan', barangay: 'Bahi',
        tagline: 'Bibingka, sinungkulan and other kakanin', status: 'pending', date: '2026-12-08'
      },
      {
        id: 'r2', store: 'Island Motor Parts', owner: 'Danny R.', email: 'danny@example.com',
        phone: '0918 333 4444', cat: 'motor', town: 'Boac', barangay: 'San Miguel',
        tagline: 'Motor parts, oils and vulcanizing', status: 'pending', date: '2026-12-09'
      }
    ],
    users: [
      { email: ADMIN_EMAIL, name: 'Lemuel Benjamin Malate', pass: '', role: 'admin' },
      { email: 'juan@example.com', name: 'Juan Dela Cruz', pass: 'demo1234', role: 'buyer' },
      { email: 'alingnena@morion.market', name: 'Nena Santos', pass: 'demo1234', role: 'seller' },
      { email: 'lolafely@morion.market', name: 'Fely Cruz', pass: 'demo1234', role: 'seller' },
      { email: 'poctoy@morion.market', name: 'Mila Reyes', pass: 'demo1234', role: 'seller' },
      { email: 'ronnie@morion.market', name: 'Ronnie Padilla', pass: 'demo1234', role: 'rider' },
      { email: 'tessie@morion.market', name: 'Tessie Ferrer', pass: 'demo1234', role: 'driver' }
    ],
    favorites: [],
    riders: [
      {
        email: 'ronnie@morion.market', name: 'Ronnie Padilla', phone: '0917 222 3333',
        town: 'Boac', vehicle: 'Motorcycle', plate: 'ND 4521', status: 'approved',
        rating: 4.9, joined: '2026-11-02'
      },
      {
        email: 'rider2@example.com', name: 'Jomar Silva', phone: '0918 777 8888',
        town: 'Santa Cruz', vehicle: 'Motorcycle', plate: 'ND 8890', status: 'pending',
        rating: 0, joined: '2026-12-09'
      }
    ],
    drivers: [
      {
        email: 'tessie@morion.market', name: 'Tessie Ferrer', phone: '0917 444 5555',
        town: 'Torrijos', vehicle: 'tricycle', plate: 'TR 1188', status: 'approved',
        rating: 4.8, joined: '2026-10-21'
      },
      {
        email: 'driver2@example.com', name: 'Ben Marquez', phone: '0918 999 0000',
        town: 'Gasan', vehicle: 'van', plate: 'GSV 771', status: 'pending',
        rating: 0, joined: '2026-12-10'
      }
    ],
    deliveries: [
      {
        id: 'd1', storeId: 's1', storeName: 'Aling Nena Karnehan', buyerEmail: 'juan@example.com',
        buyerName: 'Juan Dela Cruz', phone: '0917 123 4567', town: 'Boac',
        address: 'Purok 2, Brgy. Isok, near the plaza', note: '1 kg pork belly',
        fee: 25, total: 285, status: 'requested', riderEmail: '', date: '2026-12-10'
      },
      {
        id: 'd2', storeId: 's7', storeName: 'Torrijos Panaderia', buyerEmail: 'juan@example.com',
        buyerName: 'Juan Dela Cruz', phone: '0917 123 4567', town: 'Torrijos',
        address: 'Poblacion, beside the church', note: '20 pandesal',
        fee: 25, total: 85, status: 'delivered', riderEmail: 'ronnie@morion.market', date: '2026-12-08'
      }
    ],
    rides: [
      {
        id: 'k1', buyerEmail: 'juan@example.com', buyerName: 'Juan Dela Cruz', phone: '0917 123 4567',
        from: 'Boac', to: 'Gasan', vehicle: 'tricycle', fare: 170, status: 'requested',
        driverEmail: '', date: '2026-12-10'
      },
      {
        id: 'k2', buyerEmail: 'juan@example.com', buyerName: 'Juan Dela Cruz', phone: '0917 123 4567',
        from: 'Boac', to: 'Mogpog', vehicle: 'habal', fare: 95, status: 'done',
        driverEmail: 'tessie@morion.market', date: '2026-12-07'
      }
    ],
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
    // Older saved data has no store phone. Fill it from the seed list.
    (merged.stores || []).forEach(s => {
      if (!s.phone) s.phone = STORE_PHONES[s.id] || '';
      if (!s.photo && STORE_PHOTOS[s.id]) s.photo = STORE_PHOTOS[s.id];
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
const isAdminEmail = email => String(email || '').trim().toLowerCase() === ADMIN_EMAIL;
const vehOf = key => VEHICLES.find(v => v.key === key) || VEHICLES[0];

function currentUser() {
  if (!state.session) return null;
  return state.users.find(u => u.email === state.session.email) || state.session;
}

// Admin is decided by the owner email only. A stored role can never make an admin.
function isAdmin() {
  const u = currentUser();
  return !!u && isAdminEmail(u.email);
}

// The role comes from the data: owner email, store owner, rider or driver record.
function roleOf(u) {
  if (!u) return 'guest';
  if (isAdminEmail(u.email)) return 'admin';
  if (state.stores.some(s => s.ownerEmail && s.ownerEmail === u.email)) return 'seller';
  if (state.riders.some(r => r.email === u.email)) return 'rider';
  if (state.drivers.some(r => r.email === u.email)) return 'driver';
  return u.role || 'buyer';
}

function myStore() {
  const u = currentUser();
  if (!u) return null;
  return state.stores.find(s => s.ownerEmail && s.ownerEmail === u.email) || null;
}

function riderRecord(email) { return state.riders.find(r => r.email === email) || null; }
function driverRecord(email) { return state.drivers.find(r => r.email === email) || null; }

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
