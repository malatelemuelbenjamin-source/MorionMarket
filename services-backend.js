// MorionMarket — Verified Services Portal Backend API (zero external dependencies).
// Native extension of MorionMarket coexisting with physical stores and Digital Products Portal.
// Reuses MorionMarket's verified session auth, CSRF protection, media/file validation,
// and unified notification inbox from ./digital-backend.
// No payment gateway, checkout, or recurring subscription — manual listing credit accounting only (₱10 = 1 listing).

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { shared } = require('./digital-backend');
const { acquireStoreLock } = require('./portal-store-lock');

const {
  DATA_DIR,
  VAULT_DIR,
  MEDIA_DIR,
  ADMIN_EMAIL,
  BLOCKED_EXTS,
  nowIso,
  normEmail,
  makeId,
  sanitizeStr,
  safeDecode,
  checkRateLimit,
  clientIp,
  readJsonBody,
  sendJson,
  verifyMutationOrigin,
  resolveSessionUser,
  decodeBase64Payload,
  validateSafeBuffer,
  storeMediaImage,
  queueStorageUpload,
  fetchStoredObject,
  fetchUploadedBuffer,
  readUploadedMediaImage,
  addSharedNotification,
  adminHasCredential,
  hasRemoteStore,
  getStorageMode,
  SUPABASE_URL,
  remoteHeaders,
  remoteReadStoreResult,
  queueRemoteSave,
  queueRemoteSyncServiceCategories,
  ensureDigitalHydrated,
  registerHydrateHook,
  remoteWriteMark,
  markStoreRead
} = shared;

const SRV_DB_FILE = path.resolve(DATA_DIR, 'services-db.json');
const SRV_BACKUP_FILE = path.resolve(DATA_DIR, 'services-db.bak.json');

const LISTING_FEE_PHP = 10;
const SERVICE_CREDIT_PACKAGES = [
  { id: 'spkg_1', credits: 1, amount: 10, label: '1 Service Listing — ₱10', tag: 'Single' },
  { id: 'spkg_5', credits: 5, amount: 50, label: '5 Service Listings — ₱50', tag: 'Starter' },
  { id: 'spkg_10', credits: 10, amount: 100, label: '10 Service Listings — ₱100', tag: 'Growing' },
  { id: 'spkg_20', credits: 20, amount: 200, label: '20 Service Listings — ₱200', tag: 'Team' },
  { id: 'spkg_50', credits: 50, amount: 500, label: '50 Service Listings — ₱500', tag: 'Contractor' }
];

const MARINDUQUE_TOWNS = ['Boac', 'Mogpog', 'Gasan', 'Buenavista', 'Torrijos', 'Santa Cruz'];

const VERIFICATION_DISCLOSURE = 'MorionMarket Verified confirms platform identity and document review only. It is not a government license, accreditation, or statutory endorsement.';

const MAX_SERVICE_IMAGES = 8;
const MAX_PORTFOLIO_PER_SERVICE = 8;
const MAX_PORTFOLIO_TOTAL = 24;
const MAX_SUPPORTING_DOCS = 6;
const MAX_DOC_BYTES = 10 * 1024 * 1024; // 10 MB

const ALLOWED_DOC_MIMES = new Map([
  ['application/pdf', { ext: '.pdf', contentType: 'application/pdf' }],
  ['image/jpeg', { ext: '.jpg', contentType: 'image/jpeg' }],
  ['image/jpg', { ext: '.jpg', contentType: 'image/jpeg' }],
  ['image/png', { ext: '.png', contentType: 'image/png' }],
  ['image/webp', { ext: '.webp', contentType: 'image/webp' }],
  ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', {
    ext: '.docx',
    contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  }]
]);

const ALLOWED_DOC_EXT_CT = {
  '.pdf': 'application/pdf',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
};

const SERVICE_REVIEW_CHECKLIST = [
  'Provider is actively verified and in good standing',
  'Service title and description are clear, accurate, and non-misleading',
  'Category, municipality coverage, and schedule are valid',
  'Images/portfolio belong to the service and meet platform standards',
  'Pricing format and warranty/requirements are transparent',
  'No duplicate listing or prohibited service detected'
];

const DEFAULT_CATEGORIES = [
  { id: 'srv_cat_ac', slug: 'air-conditioning', name: 'Air Conditioning Services', ico: '❄️', description: 'Installation, cleaning, freon recharge, and AC repair.', active: true, sortOrder: 1 },
  { id: 'srv_cat_solar', slug: 'solar-installation', name: 'Solar Installation', ico: '☀️', description: 'Residential and commercial solar panels, inverters, and maintenance.', active: true, sortOrder: 2 },
  { id: 'srv_cat_electrical', slug: 'electrical-services', name: 'Electrical Services', ico: '⚡', description: 'Wiring, breakers, lighting, troubleshooting, and upgrades.', active: true, sortOrder: 3 },
  { id: 'srv_cat_plumbing', slug: 'plumbing', name: 'Plumbing', ico: '🔧', description: 'Leak repair, pipes, water pumps, drainage, and fixtures.', active: true, sortOrder: 4 },
  { id: 'srv_cat_construction', slug: 'construction', name: 'Construction', ico: '🏗️', description: 'Masonry, carpentry, welding, and structural building works.', active: true, sortOrder: 5 },
  { id: 'srv_cat_renovation', slug: 'home-renovation', name: 'Home Renovation', ico: '🏠', description: 'Remodeling, tiling, ceiling work, painting, and extensions.', active: true, sortOrder: 6 },
  { id: 'srv_cat_cctv', slug: 'cctv-installation', name: 'CCTV Installation', ico: '📹', description: 'Security cameras, NVR/DVR setups, access control, and alarms.', active: true, sortOrder: 7 },
  { id: 'srv_cat_it', slug: 'computer-it-services', name: 'Computer and IT Services', ico: '💻', description: 'PC/laptop repair, networking, Wi-Fi setup, and IT support.', active: true, sortOrder: 8 },
  { id: 'srv_cat_appliance', slug: 'appliance-repair', name: 'Appliance Repair', ico: '🔌', description: 'Refrigerators, washing machines, TVs, fans, and kitchen units.', active: true, sortOrder: 9 },
  { id: 'srv_cat_cleaning', slug: 'cleaning-services', name: 'Cleaning Services', ico: '🧹', description: 'Deep cleaning, post-construction cleanup, sofa and tank cleaning.', active: true, sortOrder: 10 },
  { id: 'srv_cat_pest', slug: 'pest-control', name: 'Pest Control', ico: '🛡️', description: 'Termite treatment, general disinfection, and pest management.', active: true, sortOrder: 11 },
  { id: 'srv_cat_roofing', slug: 'roofing-waterproofing', name: 'Roofing and Waterproofing', ico: '🧱', description: 'Roof installation, leak sealing, gutters, and deck waterproofing.', active: true, sortOrder: 12 },
  { id: 'srv_cat_interior', slug: 'furniture-interior-design', name: 'Furniture and Interior Design', ico: '🪑', description: 'Custom cabinetry, upholstery, furniture repair, and interior layout.', active: true, sortOrder: 13 },
  { id: 'srv_cat_auto', slug: 'automotive-services', name: 'Automotive Services', ico: '🚗', description: 'Mechanics, electrical diagnostics, detailing, and vulcanizing.', active: true, sortOrder: 14 },
  { id: 'srv_cat_landscaping', slug: 'landscaping', name: 'Landscaping', ico: '🌿', description: 'Garden design, lawn care, tree trimming, and outdoor upkeep.', active: true, sortOrder: 15 },
  { id: 'srv_cat_photo', slug: 'photography', name: 'Photography', ico: '📷', description: 'Events, portraits, product shoots, drone and video coverage.', active: true, sortOrder: 16 },
  { id: 'srv_cat_printing', slug: 'printing-services', name: 'Printing Services', ico: '🖨️', description: 'Tarpaulins, shirts, decals, business cards, and documents.', active: true, sortOrder: 17 },
  { id: 'srv_cat_events', slug: 'event-services', name: 'Event Services', ico: '🎉', description: 'Sound system, catering setup, styling, hosting, and coordination.', active: true, sortOrder: 18 }
];

const PROVIDER_STATUSES = new Set([
  'pending', 'under_review', 'approved', 'rejected', 'additional_info_required', 'suspended'
]);

const SERVICE_STATUSES = new Set([
  'draft', 'submitted', 'pending_review', 'revision_required', 'approved', 'published', 'rejected', 'suspended', 'archived'
]);

/* ---------- directory & database bootstrap ---------- */
function ensureDirs() {
  for (const dir of [DATA_DIR, VAULT_DIR, MEDIA_DIR]) {
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  }
}

function emptyServicesDb() {
  return {
    version: 1,
    createdAt: nowIso(),
    updatedAt: nowIso(),
    categories: DEFAULT_CATEGORIES.map(c => ({ ...c })),
    providers: [],
    privateDocs: [],
    creditAccounts: [],
    creditTransactions: [],
    creditRequests: [],
    services: [],
    portfolios: [],
    inquiries: [],
    quotes: [],
    reviews: [],
    reports: [],
    auditLogs: []
  };
}

function loadSrvDb() {
  ensureDirs();
  if (!fs.existsSync(SRV_DB_FILE)) {
    const fresh = emptyServicesDb();
    // Seed only the local disk cache. Never queue a remote save here: on a
    // cold serverless instance the remote snapshot has not been loaded yet,
    // so saving now would overwrite live portal data with an empty database.
    try { writeSrvDbDiskOnly(fresh); } catch (e) { /* ignore */ }
    return fresh;
  }
  try {
    const raw = fs.readFileSync(SRV_DB_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    const base = emptyServicesDb();
    const merged = { ...base, ...parsed };
    if (!Array.isArray(merged.categories) || !merged.categories.length) {
      merged.categories = base.categories;
    }
    return merged;
  } catch (e) {
    if (fs.existsSync(SRV_BACKUP_FILE)) {
      try {
        return { ...emptyServicesDb(), ...JSON.parse(fs.readFileSync(SRV_BACKUP_FILE, 'utf8')) };
      } catch (e2) { /* fall through */ }
    }
    return emptyServicesDb();
  }
}

function writeSrvDbDiskOnly(dbObj) {
  ensureDirs();
  dbObj.updatedAt = nowIso();
  const payload = JSON.stringify(dbObj, null, 2);
  const tmp = SRV_DB_FILE + '.' + process.pid + '.' + Date.now() + '.tmp';
  fs.writeFileSync(tmp, payload, { mode: 0o600 });
  if (fs.existsSync(SRV_DB_FILE)) {
    try { fs.copyFileSync(SRV_DB_FILE, SRV_BACKUP_FILE); } catch (e) { /* ignore */ }
  }
  fs.renameSync(tmp, SRV_DB_FILE);
}

function saveSrvDb(dbObj) {
  writeSrvDbDiskOnly(dbObj);
  queueRemoteSave('services_db', dbObj);
}

const sdb = loadSrvDb();

const SRV_REMOTE_CACHE_TTL_MS = 2000;
let srvLastHydratedAt = 0;
let srvHydratePromise = null;

async function ensureServicesHydrated(force) {
  if (!hasRemoteStore()) return { ok: true };
  const now = Date.now();
  if (!force && srvLastHydratedAt && (now - srvLastHydratedAt) < SRV_REMOTE_CACHE_TTL_MS) return { ok: true };
  if (srvHydratePromise) return srvHydratePromise;
  srvHydratePromise = (async () => {
    const read = await remoteReadStoreResult('services_db');
    if (!read.ok) {
      markStoreRead('services_db', false);
      srvLastHydratedAt = 0;
      return { ok: false, error: read.error || 'Remote snapshot could not be read.' };
    }
    const remote = read.payload;
    if (remote) {
      const base = emptyServicesDb();
      const merged = { ...base, ...remote };
      if (!Array.isArray(merged.categories) || !merged.categories.length) {
        merged.categories = base.categories;
      }
      Object.assign(sdb, merged);
      try { writeSrvDbDiskOnly(sdb); } catch (e) { /* ignore */ }
    }
    markStoreRead('services_db', true);
    srvLastHydratedAt = Date.now();
    return { ok: true };
  })().finally(() => {
    srvHydratePromise = null;
  });
  return srvHydratePromise;
}

registerHydrateHook('services_db', () => ensureServicesHydrated(true));

function makeCategorySlug(name) {
  return String(name || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 64);
}

function enrichedCategoriesList() {
  const totalMap = new Map();
  const pubMap = new Map();
  for (const s of sdb.services) {
    totalMap.set(s.categoryId, (totalMap.get(s.categoryId) || 0) + 1);
    if (s.status === 'published') pubMap.set(s.categoryId, (pubMap.get(s.categoryId) || 0) + 1);
  }
  return sdb.categories
    .slice()
    .sort((a, b) => (a.sortOrder || 99) - (b.sortOrder || 99))
    .map(c => ({
      ...c,
      listingCount: totalMap.get(c.id) || 0,
      publishedCount: pubMap.get(c.id) || 0
    }));
}

/* ---------- helpers ---------- */
function safeExternalUrl(val) {
  const s = String(val || '').trim();
  if (!s) return '';
  if (s.startsWith('/api/digital/media/')) return s;
  if (/^https?:\/\//i.test(s)) return s.slice(0, 500);
  return '';
}

function normalizeTitleKey(title, categoryId) {
  const norm = String(title || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  return `${categoryId || ''}::${norm}`;
}

function cleanCoverageAreas(arr, fallbackTown) {
  const list = Array.isArray(arr) ? arr : [];
  const seen = new Set();
  const out = [];
  for (const item of list) {
    const clean = sanitizeStr(item, 60);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= 20) break;
  }
  if (!out.length && fallbackTown) {
    const fb = sanitizeStr(fallbackTown, 60);
    if (fb) out.push(fb);
  }
  return out;
}

function cleanCredentials(arr) {
  if (!Array.isArray(arr)) {
    if (typeof arr === 'string' && arr.trim()) {
      return arr.split(/[\n,]+/).map(s => sanitizeStr(s, 140)).filter(Boolean).slice(0, 12);
    }
    return [];
  }
  return arr.map(s => sanitizeStr(s, 140)).filter(Boolean).slice(0, 12);
}

function formatPriceDisplay(priceType, priceMin, priceMax) {
  const type = ['fixed', 'starting', 'range', 'negotiable'].includes(priceType) ? priceType : 'fixed';
  const min = Number(priceMin);
  const max = Number(priceMax);
  const fmt = n => '₱' + Math.round(n).toLocaleString('en-PH');
  if (type === 'negotiable') return 'Request Quote / Negotiable';
  if (type === 'range' && Number.isFinite(min) && min >= 0 && Number.isFinite(max) && max >= min) {
    return `${fmt(min)} – ${fmt(max)}`;
  }
  if (type === 'starting' && Number.isFinite(min) && min >= 0) {
    return `Starts at ${fmt(min)}`;
  }
  if (Number.isFinite(min) && min >= 0) return fmt(min);
  return 'Request Quote';
}

function validateWebpMagic(buf) {
  return buf.length >= 12 &&
    buf.slice(0, 4).toString('ascii') === 'RIFF' &&
    buf.slice(8, 12).toString('ascii') === 'WEBP';
}

function validateServiceDocInput(fileName, mime, buf) {
  const cleanName = path.basename(sanitizeStr(fileName, 160)).replace(/[^a-zA-Z0-9._ -]/g, '_');
  if (!buf || !buf.length) throw Object.assign(new Error('Uploaded supporting document is empty.'), { statusCode: 400 });
  if (buf.length > MAX_DOC_BYTES) {
    throw Object.assign(new Error('Supporting document exceeds the 10 MB limit.'), { statusCode: 400 });
  }
  let ext = path.extname(cleanName).toLowerCase();
  let contentType = '';
  const mimeInfo = ALLOWED_DOC_MIMES.get(String(mime || '').toLowerCase());
  if (mimeInfo) {
    if (!ext) ext = mimeInfo.ext;
    contentType = mimeInfo.contentType;
  } else if (ALLOWED_DOC_EXT_CT[ext]) {
    contentType = ALLOWED_DOC_EXT_CT[ext];
  }
  if (!ext || BLOCKED_EXTS.has(ext) || !ALLOWED_DOC_EXT_CT[ext]) {
    throw Object.assign(new Error('Supporting documents must be PDF, JPG, PNG, WEBP, or DOCX.'), { statusCode: 400 });
  }
  const errMsg = validateSafeBuffer(buf, ext);
  if (errMsg) throw Object.assign(new Error(errMsg), { statusCode: 400 });
  if (ext === '.webp' && !validateWebpMagic(buf)) {
    throw Object.assign(new Error('Invalid WEBP file signature.'), { statusCode: 400 });
  }
  return { cleanName, ext, contentType: contentType || ALLOWED_DOC_EXT_CT[ext] };
}

function persistPrivateServiceDoc(cleanName, ext, contentType, buf, ownerEmail, label, existingKey) {
  ensureDirs();
  const storageKey = existingKey || ('srvdoc_' + crypto.randomUUID() + '.dat');
  const target = path.resolve(VAULT_DIR, storageKey);
  if (!target.startsWith(VAULT_DIR + path.sep)) {
    throw Object.assign(new Error('Invalid storage path.'), { statusCode: 400 });
  }
  fs.writeFileSync(target, buf, { mode: 0o600 });
  queueStorageUpload('vault', storageKey, buf);
  const doc = {
    id: makeId('sdoc'),
    ownerEmail: normEmail(ownerEmail),
    label: sanitizeStr(label || 'Supporting Document', 100),
    fileName: cleanName || ('document' + ext),
    ext,
    contentType,
    sizeBytes: buf.length,
    sha256: crypto.createHash('sha256').update(buf).digest('hex'),
    storageKey,
    uploadedAt: nowIso()
  };
  sdb.privateDocs.push(doc);
  return {
    id: doc.id,
    label: doc.label,
    fileName: doc.fileName,
    contentType: doc.contentType,
    sizeBytes: doc.sizeBytes,
    uploadedAt: doc.uploadedAt
  };
}

function storePrivateServiceDoc(fileName, dataPayload, ownerEmail, label) {
  const { mime, buf } = decodeBase64Payload(dataPayload);
  const v = validateServiceDocInput(fileName, mime, buf);
  return persistPrivateServiceDoc(v.cleanName, v.ext, v.contentType, buf, ownerEmail, label);
}

// Direct upload path: the browser already put the file in Storage; validate it again server-side.
async function storePrivateServiceDocUpload(uploadKey, fileName, mime, ownerEmail, label) {
  const key = path.basename(sanitizeStr(uploadKey, 140));
  const buf = await fetchUploadedBuffer('vault', key);
  const v = validateServiceDocInput(fileName, mime, buf);
  return persistPrivateServiceDoc(v.cleanName, v.ext, v.contentType, buf, ownerEmail, label, key);
}

async function storeServiceImageOrUrl(item) {
  if (!item) return '';
  if (typeof item === 'string') {
    const existing = safeExternalUrl(item);
    if (existing) return existing;
    if (item.startsWith('data:image/')) {
      return storeMediaImage('service.png', item);
    }
    return '';
  }
  if (typeof item === 'object') {
    if (item.uploadKey) return readUploadedMediaImage(item.uploadKey);
    if (item.dataUrl || item.data) {
      return storeMediaImage(item.fileName || 'service.png', item.dataUrl || item.data);
    }
    if (item.url) return safeExternalUrl(item.url);
  }
  return '';
}

function addSrvAudit(actorEmail, action, targetType, targetId, reason, meta) {
  sdb.auditLogs.unshift({
    id: makeId('saud'),
    actorEmail: normEmail(actorEmail),
    action: sanitizeStr(action, 80),
    targetType: sanitizeStr(targetType, 60),
    targetId: sanitizeStr(targetId, 80),
    reason: sanitizeStr(reason, 400),
    meta: meta || {},
    createdAt: nowIso()
  });
  if (sdb.auditLogs.length > 2500) sdb.auditLogs.length = 2500;
}

function ensureCreditAccount(providerId, email) {
  let acc = sdb.creditAccounts.find(a => a.providerId === providerId);
  if (!acc) {
    acc = {
      id: makeId('scrd'),
      providerId,
      email: normEmail(email),
      available: 0,
      reserved: 0,
      used: 0,
      totalGranted: 0,
      updatedAt: nowIso()
    };
    sdb.creditAccounts.push(acc);
  }
  return acc;
}

function recordCreditTx({ providerId, email, type, credits, phpValue, serviceId, requestId, referenceNo, reason, actorEmail, account }) {
  const tx = {
    id: makeId('stx'),
    providerId,
    email: normEmail(email),
    type, // 'grant' | 'adjustment' | 'reserve' | 'consume' | 'release'
    credits: Number(credits) || 0,
    phpValue: Number(phpValue) || 0,
    balanceAvailable: account.available,
    balanceReserved: account.reserved,
    balanceUsed: account.used,
    serviceId: serviceId || null,
    requestId: requestId || null,
    referenceNo: sanitizeStr(referenceNo || '', 80),
    reason: sanitizeStr(reason || '', 300),
    actorEmail: normEmail(actorEmail),
    createdAt: nowIso()
  };
  sdb.creditTransactions.unshift(tx);
  if (sdb.creditTransactions.length > 5000) sdb.creditTransactions.length = 5000;
  return tx;
}

function buildRatingBreakdown(reviewsList) {
  const counts = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };
  let sum = 0;
  for (const r of reviewsList) {
    const val = Math.max(1, Math.min(5, Math.round(Number(r.rating) || 0)));
    counts[val] = (counts[val] || 0) + 1;
    sum += val;
  }
  const total = reviewsList.length;
  return {
    total,
    average: total ? Number((sum / total).toFixed(1)) : 0,
    verifiedCount: reviewsList.filter(r => r.verifiedClient).length,
    counts
  };
}

function computeProviderStats(providerId) {
  const published = sdb.services.filter(s => s.providerId === providerId && s.status === 'published');
  const reviews = sdb.reviews.filter(r => r.providerId === providerId && !r.hidden);
  const rb = buildRatingBreakdown(reviews);
  const categoryIds = [...new Set(published.map(s => s.categoryId))];
  const inquiriesCount = sdb.inquiries.filter(i => i.providerId === providerId).length;
  const quotesCount = sdb.quotes.filter(q => q.providerId === providerId).length;
  return {
    publishedCount: published.length,
    reviewCount: rb.total,
    ratingAvg: rb.average,
    verifiedReviewCount: rb.verifiedCount,
    categoryIds,
    inquiriesCount,
    quotesCount
  };
}

function publicProviderShape(provider) {
  const stats = computeProviderStats(provider.id);
  const isVerified = provider.status === 'approved';
  return {
    id: provider.id,
    displayName: provider.businessName || provider.fullName,
    fullName: provider.fullName,
    businessName: provider.businessName || '',
    accountType: provider.accountType || 'individual',
    description: provider.description || '',
    province: provider.province || 'Marinduque',
    municipality: provider.municipality || '',
    barangay: provider.barangay || '',
    coverageAreas: Array.isArray(provider.coverageAreas) ? provider.coverageAreas : [],
    mobileService: !!provider.mobileService,
    contactNumber: provider.contactNumber || '',
    publicEmail: provider.showEmail ? provider.email : '',
    logoUrl: safeExternalUrl(provider.logoUrl),
    bannerUrl: safeExternalUrl(provider.bannerUrl),
    credentials: Array.isArray(provider.credentials) ? provider.credentials : [],
    yearsExperience: Number(provider.yearsExperience) || 0,
    isVerified,
    badgeLabel: isVerified ? 'MorionMarket Verified' : '',
    verificationDisclosure: VERIFICATION_DISCLOSURE,
    verifiedAt: isVerified ? provider.verifiedAt : null,
    featured: !!provider.featured,
    createdAt: provider.createdAt,
    stats
    // Private supportingDocs and internal history/email flags are intentionally excluded from public DTO.
  };
}

function publicServiceShape(srv, providerMap, catMap) {
  const provider = providerMap.get(srv.providerId);
  const cat = catMap.get(srv.categoryId);
  const reviews = sdb.reviews.filter(r => r.serviceId === srv.id && !r.hidden);
  const rb = buildRatingBreakdown(reviews);
  const isProviderVerified = !!(provider && provider.status === 'approved');
  return {
    id: srv.id,
    providerId: srv.providerId,
    providerName: provider ? (provider.businessName || provider.fullName) : '',
    providerLogo: provider ? safeExternalUrl(provider.logoUrl) : '',
    providerMunicipality: provider ? provider.municipality : '',
    providerProvince: provider ? (provider.province || 'Marinduque') : 'Marinduque',
    providerVerified: isProviderVerified,
    badgeLabel: isProviderVerified ? 'MorionMarket Verified' : '',
    categoryId: srv.categoryId,
    categoryName: cat ? cat.name : 'General Service',
    categoryIco: cat ? cat.ico : '🔧',
    title: srv.title,
    description: srv.description,
    priceType: srv.priceType,
    priceMin: srv.priceMin,
    priceMax: srv.priceMax,
    priceDisplay: formatPriceDisplay(srv.priceType, srv.priceMin, srv.priceMax),
    images: Array.isArray(srv.images) ? srv.images.map(safeExternalUrl).filter(Boolean) : [],
    portfolio: Array.isArray(srv.portfolio) ? srv.portfolio.map(p => ({
      title: p.title || '',
      caption: p.caption || '',
      url: safeExternalUrl(p.url),
      link: safeExternalUrl(p.link)
    })) : [],
    province: srv.province || (provider && provider.province) || 'Marinduque',
    municipality: srv.municipality || (provider && provider.municipality) || '',
    coverageAreas: Array.isArray(srv.coverageAreas) && srv.coverageAreas.length
      ? srv.coverageAreas
      : (provider && Array.isArray(provider.coverageAreas) ? provider.coverageAreas : []),
    mobileService: srv.mobileService !== undefined ? !!srv.mobileService : !!(provider && provider.mobileService),
    schedule: srv.schedule || '',
    contactInfo: srv.contactInfo || (provider && provider.contactNumber) || '',
    requirements: srv.requirements || '',
    warranty: srv.warranty || '',
    credentials: Array.isArray(srv.credentials) ? srv.credentials : [],
    featured: !!srv.featured,
    ratingAvg: rb.average,
    reviewCount: rb.total,
    verifiedReviewCount: rb.verifiedCount,
    inquiryCount: sdb.inquiries.filter(i => i.serviceId === srv.id).length,
    quoteCount: sdb.quotes.filter(q => q.serviceId === srv.id).length,
    views: Number(srv.views) || 0,
    publishedAt: srv.publishedAt,
    updatedAt: srv.updatedAt
  };
}

function mapById(list) {
  const m = new Map();
  for (const item of list) m.set(item.id, item);
  return m;
}

function getProviderByEmail(email) {
  const e = normEmail(email);
  return sdb.providers.find(p => normEmail(p.email) === e) || null;
}

function isApprovedProvider(provider) {
  return !!(provider && provider.status === 'approved');
}

function ensureAdminProvider(user) {
  if (!user || !user.isAdmin) return null;
  let provider = getProviderByEmail(user.email);
  const now = nowIso();
  if (!provider) {
    provider = {
      id: makeId('sprov'),
      email: user.email,
      fullName: sanitizeStr(user.name || 'Lemuel Benjamin Malate', 120) || 'Lemuel Benjamin Malate',
      businessName: 'MorionMarket Official',
      accountType: 'business',
      contactNumber: '',
      showEmail: false,
      description: 'Official MorionMarket administrator service storefront.',
      province: 'Marinduque',
      municipality: 'Boac',
      barangay: '',
      addressDetail: '',
      coverageAreas: MARINDUQUE_TOWNS.slice(),
      mobileService: true,
      credentials: ['Platform Administrator'],
      yearsExperience: 0,
      logoUrl: '',
      bannerUrl: '',
      supportingDocs: [],
      status: 'approved',
      reviewReason: '',
      featured: true,
      verifiedAt: now,
      createdAt: now,
      updatedAt: now,
      history: [{
        status: 'approved',
        actorEmail: user.email,
        note: 'Administrator service provider profile ready.',
        at: now
      }]
    };
    sdb.providers.unshift(provider);
    ensureCreditAccount(provider.id, user.email);
    addSrvAudit(user.email, 'admin_auto_provider', 'provider', provider.id, 'Auto-provisioned administrator provider profile', {});
    saveSrvDb(sdb);
  } else if (provider.status !== 'approved') {
    provider.status = 'approved';
    provider.verifiedAt = provider.verifiedAt || now;
    provider.reviewReason = '';
    provider.updatedAt = now;
    provider.history = provider.history || [];
    provider.history.unshift({
      status: 'approved',
      actorEmail: user.email,
      note: 'Restored verified status for administrator.',
      at: now
    });
    ensureCreditAccount(provider.id, user.email);
    saveSrvDb(sdb);
  } else {
    ensureCreditAccount(provider.id, user.email);
  }
  return provider;
}

function hasCustomerInteracted(email, providerId) {
  const e = normEmail(email);
  return sdb.inquiries.some(i => i.providerId === providerId && normEmail(i.customerEmail) === e) ||
    sdb.quotes.some(q => q.providerId === providerId && normEmail(q.customerEmail) === e);
}

/* ---------- main API handler ---------- */
async function handleServicesApi(req, res, urlPath, urlObj) {
  if (urlPath && urlPath.length > 1) urlPath = urlPath.replace(/\/+$/, '');
  const method = req.method.toUpperCase();
  const ip = clientIp(req);
  let storeLock = null;
  let lockReleased = false;
  const releaseStoreLock = async () => {
    if (lockReleased || !storeLock) return;
    lockReleased = true;
    try { await storeLock.release(); } catch (e) { /* ignore */ }
  };
  res.on('finish', releaseStoreLock);
  res.on('close', releaseStoreLock);

  try {
    // Reject unexpected HTTP verbs cleanly.
    if (!['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'].includes(method)) {
      await releaseStoreLock();
      return sendJson(res, 405, { error: 'Method not allowed.' });
    }
    if (method === 'OPTIONS') {
      await releaseStoreLock();
      res.writeHead(204);
      return res.end();
    }

    // CSRF protection on every state-changing request.
    if (method !== 'GET' && !verifyMutationOrigin(req)) {
      await releaseStoreLock();
      return sendJson(res, 403, { error: 'Cross-origin request blocked.' });
    }

    const isMutation = method !== 'GET';
    if (isMutation) {
      storeLock = await acquireStoreLock({
        storeKey: 'services_db',
        supabaseUrl: SUPABASE_URL,
        hasRemoteStore,
        remoteHeaders
      }, 8000);
      if (!storeLock.ok) {
        await releaseStoreLock();
        return sendJson(res, 503, { error: 'Hindi mabasa ang live database. Hindi nai-save ang pagbabago. Subukan ulit.', saved: false });
      }
    }

    const hyd = await Promise.all([
      ensureServicesHydrated(isMutation),
      isMutation ? ensureDigitalHydrated(true) : Promise.resolve({ ok: true })
    ]);
    if (isMutation && hasRemoteStore() && hyd.some(h => !h || !h.ok)) {
      await releaseStoreLock();
      return sendJson(res, 503, { error: 'Hindi mabasa ang live database. Hindi nai-save ang pagbabago. Subukan ulit.', saved: false });
    }
    res._mmTrackWrites = method !== 'GET';
    res._mmWriteMark = remoteWriteMark();

    /* ================= PRIVATE VERIFICATION DOCUMENT VAULT ================= */
    if (method === 'GET' && urlPath.startsWith('/api/services/private-doc/')) {
      const user = await resolveSessionUser(req, res);
      if (!user) return sendJson(res, 401, { error: 'Authentication required to inspect verification documents.' });
      const docId = safeDecode(urlPath.slice('/api/services/private-doc/'.length));
      const doc = sdb.privateDocs.find(d => d.id === docId);
      if (!doc) return sendJson(res, 404, { error: 'Document not found.' });
      if (!user.isAdmin && normEmail(doc.ownerEmail) !== user.email) {
        return sendJson(res, 403, { error: 'You do not have permission to view this private verification document.' });
      }
      const safeKey = path.basename(String(doc.storageKey || ''));
      const target = path.resolve(VAULT_DIR, safeKey);
      const localOk = !!(safeKey && target.startsWith(VAULT_DIR + path.sep) && fs.existsSync(target));
      const data = localOk ? fs.readFileSync(target) : await fetchStoredObject('vault', safeKey);
      if (!data) {
        return sendJson(res, 404, { error: 'Stored document file is unavailable.' });
      }
      const isInline = doc.contentType.startsWith('image/') || doc.contentType === 'application/pdf';
      const downloadMode = urlObj.searchParams.get('download') === '1';
      const disposition = (!downloadMode && isInline) ? 'inline' : 'attachment';
      const safeDownloadName = path.basename(doc.fileName || 'document').replace(/["\r\n]/g, '_');
      res.writeHead(200, {
        'Content-Type': doc.contentType || 'application/octet-stream',
        'Content-Length': data.length,
        'Content-Disposition': `${disposition}; filename="${safeDownloadName}"`,
        'Cache-Control': 'no-store, private, max-age=0',
        'Pragma': 'no-cache',
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer'
      });
      return res.end(data);
    }

    /* ================= PUBLIC CATALOG & DISCOVERY ================= */
    if (method === 'GET' && urlPath === '/api/services/catalog') {
      const q = sanitizeStr(urlObj.searchParams.get('q') || '', 120).toLowerCase();
      const cat = sanitizeStr(urlObj.searchParams.get('cat') || '', 80);
      const town = sanitizeStr(urlObj.searchParams.get('town') || '', 80).toLowerCase();
      const mobileOnly = urlObj.searchParams.get('mobile') === '1';
      const sort = sanitizeStr(urlObj.searchParams.get('sort') || 'featured', 30);

      const approvedProviders = sdb.providers.filter(isApprovedProvider);
      const providerMap = mapById(approvedProviders);
      const catMap = mapById(sdb.categories);

      const allPublished = sdb.services
        .filter(s => s.status === 'published' && providerMap.has(s.providerId))
        .map(s => publicServiceShape(s, providerMap, catMap));

      // Live counts per category (only published listings of approved providers)
      const catCounts = new Map();
      for (const s of allPublished) {
        catCounts.set(s.categoryId, (catCounts.get(s.categoryId) || 0) + 1);
      }

      const categories = sdb.categories
        .filter(c => c.active)
        .slice()
        .sort((a, b) => (a.sortOrder || 99) - (b.sortOrder || 99))
        .map(c => ({ ...c, count: catCounts.get(c.id) || 0 }));

      let items = allPublished.slice();
      if (cat && cat !== 'all') {
        items = items.filter(s => s.categoryId === cat || (catMap.get(s.categoryId)?.slug === cat));
      }
      if (town && town !== 'all') {
        items = items.filter(s =>
          String(s.municipality || '').toLowerCase() === town ||
          String(s.providerMunicipality || '').toLowerCase() === town ||
          (s.coverageAreas || []).some(a => a.toLowerCase() === town || a.toLowerCase().includes(town))
        );
      }
      if (mobileOnly) {
        items = items.filter(s => s.mobileService);
      }
      if (q) {
        items = items.filter(s => {
          const hay = [
            s.title, s.description, s.categoryName, s.providerName,
            s.municipality, s.providerMunicipality, ...(s.coverageAreas || []),
            ...(s.credentials || [])
          ].join(' ').toLowerCase();
          return hay.includes(q);
        });
      }

      items.sort((a, b) => {
        if (sort === 'newest') return String(b.publishedAt || '').localeCompare(String(a.publishedAt || ''));
        if (sort === 'rating') return (b.ratingAvg - a.ratingAvg) || (b.reviewCount - a.reviewCount);
        if (sort === 'price_asc') {
          const pa = a.priceType === 'negotiable' ? 1e12 : (Number(a.priceMin) || 0);
          const pb = b.priceType === 'negotiable' ? 1e12 : (Number(b.priceMin) || 0);
          return pa - pb;
        }
        if (sort === 'price_desc') {
          const pa = a.priceType === 'negotiable' ? -1 : (Number(a.priceMax || a.priceMin) || 0);
          const pb = b.priceType === 'negotiable' ? -1 : (Number(b.priceMax || b.priceMin) || 0);
          return pb - pa;
        }
        return (Number(b.featured) - Number(a.featured)) ||
          (b.ratingAvg - a.ratingAvg) ||
          (b.reviewCount - a.reviewCount) ||
          String(b.publishedAt || '').localeCompare(String(a.publishedAt || ''));
      });

      const providerShapes = approvedProviders
        .map(p => {
          const shape = publicProviderShape(p);
          shape.categoryNames = (shape.stats.categoryIds || [])
            .map(cid => catMap.get(cid)?.name)
            .filter(Boolean);
          return shape;
        })
        .sort((a, b) => (Number(b.featured) - Number(a.featured)) || (b.stats.ratingAvg - a.stats.ratingAvg) || (b.stats.publishedCount - a.stats.publishedCount));

      let matchingProviders = providerShapes.slice();
      if (cat && cat !== 'all') {
        matchingProviders = matchingProviders.filter(p => (p.stats.categoryIds || []).some(cid => cid === cat || catMap.get(cid)?.slug === cat));
      }
      if (town && town !== 'all') {
        matchingProviders = matchingProviders.filter(p =>
          String(p.municipality || '').toLowerCase() === town ||
          (p.coverageAreas || []).some(a => a.toLowerCase() === town || a.toLowerCase().includes(town))
        );
      }
      if (mobileOnly) {
        matchingProviders = matchingProviders.filter(p => p.mobileService);
      }
      if (q) {
        matchingProviders = matchingProviders.filter(p => {
          const hay = [
            p.displayName, p.fullName, p.description, p.municipality, p.barangay,
            ...(p.coverageAreas || []), ...(p.credentials || []), ...(p.categoryNames || [])
          ].join(' ').toLowerCase();
          return hay.includes(q);
        });
      }

      const spotlightProviders = matchingProviders.slice(0, 6);

      return sendJson(res, 200, {
        storageMode: getStorageMode(),
        listingFeePhp: LISTING_FEE_PHP,
        creditPackages: SERVICE_CREDIT_PACKAGES,
        towns: MARINDUQUE_TOWNS,
        verificationDisclosure: VERIFICATION_DISCLOSURE,
        categories,
        services: items,
        spotlightProviders,
        matchingProviders: matchingProviders.slice(0, 12),
        totals: {
          services: allPublished.length,
          providers: approvedProviders.length,
          categories: categories.length,
          reviews: sdb.reviews.filter(r => !r.hidden && providerMap.has(r.providerId)).length
        }
      });
    }

    if (method === 'GET' && urlPath === '/api/services/providers') {
      const q = sanitizeStr(urlObj.searchParams.get('q') || '', 120).toLowerCase();
      const town = sanitizeStr(urlObj.searchParams.get('town') || '', 80).toLowerCase();
      const cat = sanitizeStr(urlObj.searchParams.get('cat') || '', 80);
      const mobileOnly = urlObj.searchParams.get('mobile') === '1';
      const sort = sanitizeStr(urlObj.searchParams.get('sort') || 'featured', 30);

      const catMap = mapById(sdb.categories);
      let list = sdb.providers.filter(isApprovedProvider).map(p => {
        const shape = publicProviderShape(p);
        shape.categoryNames = (shape.stats.categoryIds || []).map(cid => catMap.get(cid)?.name).filter(Boolean);
        return shape;
      });
      if (town && town !== 'all') {
        list = list.filter(p =>
          p.municipality.toLowerCase() === town ||
          p.coverageAreas.some(a => a.toLowerCase() === town || a.toLowerCase().includes(town))
        );
      }
      if (cat && cat !== 'all') {
        list = list.filter(p => p.stats.categoryIds.some(cid => cid === cat || catMap.get(cid)?.slug === cat));
      }
      if (mobileOnly) {
        list = list.filter(p => p.mobileService);
      }
      if (q) {
        list = list.filter(p => {
          const hay = [
            p.displayName, p.fullName, p.description, p.municipality, p.barangay,
            ...p.coverageAreas, ...p.credentials, ...(p.categoryNames || [])
          ].join(' ').toLowerCase();
          return hay.includes(q);
        });
      }
      list.sort((a, b) => {
        if (sort === 'rating') return (b.stats.ratingAvg - a.stats.ratingAvg) || (b.stats.reviewCount - a.stats.reviewCount);
        if (sort === 'services') return b.stats.publishedCount - a.stats.publishedCount;
        if (sort === 'newest') return String(b.verifiedAt || '').localeCompare(String(a.verifiedAt || ''));
        return (Number(b.featured) - Number(a.featured)) || (b.stats.ratingAvg - a.stats.ratingAvg) || (b.stats.publishedCount - a.stats.publishedCount);
      });
      return sendJson(res, 200, {
        storageMode: getStorageMode(),
        providers: list,
        towns: MARINDUQUE_TOWNS,
        categories: sdb.categories.filter(c => c.active).sort((a, b) => (a.sortOrder || 99) - (b.sortOrder || 99)),
        verificationDisclosure: VERIFICATION_DISCLOSURE
      });
    }

    if (method === 'GET' && urlPath.startsWith('/api/services/items/')) {
      const id = safeDecode(urlPath.slice('/api/services/items/'.length));
      const srv = sdb.services.find(s => s.id === id);
      if (!srv) return sendJson(res, 404, { error: 'Service listing not found.' });
      const provider = sdb.providers.find(p => p.id === srv.providerId);
      const user = await resolveSessionUser(req, res);
      const canPreviewUnpublished = user && (user.isAdmin || (provider && normEmail(provider.email) === user.email));
      if (!canPreviewUnpublished && (srv.status !== 'published' || !isApprovedProvider(provider))) {
        return sendJson(res, 404, { error: 'Service listing is not publicly available.' });
      }
      if (srv.status === 'published' && isApprovedProvider(provider)) {
        // Keep the view counter in memory only to avoid whole-snapshot writes on reads.
        srv.views = (Number(srv.views) || 0) + 1;
      }
      const providerMap = new Map(provider ? [[provider.id, provider]] : []);
      const catMap = mapById(sdb.categories);
      const reviews = sdb.reviews
        .filter(r => r.serviceId === srv.id && !r.hidden)
        .slice()
        .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
        .map(r => ({
          id: r.id,
          reviewerName: r.reviewerName,
          rating: r.rating,
          comment: r.comment,
          verifiedClient: !!r.verifiedClient,
          createdAt: r.createdAt
        }));
      const providerPortfolio = sdb.portfolios
        .filter(p => p.providerId === srv.providerId)
        .slice(0, 12);
      const otherServices = isApprovedProvider(provider)
        ? sdb.services
            .filter(s => s.providerId === srv.providerId && s.id !== srv.id && s.status === 'published')
            .slice(0, 4)
            .map(s => publicServiceShape(s, providerMap, catMap))
        : [];
      return sendJson(res, 200, {
        service: { ...publicServiceShape(srv, providerMap, catMap), status: srv.status },
        provider: provider ? publicProviderShape(provider) : null,
        portfolio: providerPortfolio,
        reviews,
        ratingBreakdown: buildRatingBreakdown(reviews),
        otherServices,
        canReviewVerified: !!(user && provider && hasCustomerInteracted(user.email, provider.id)),
        isOwner: !!(user && provider && normEmail(provider.email) === user.email),
        verificationDisclosure: VERIFICATION_DISCLOSURE
      });
    }

    if (method === 'GET' && urlPath.startsWith('/api/services/providers/')) {
      const id = safeDecode(urlPath.slice('/api/services/providers/'.length));
      const provider = sdb.providers.find(p => p.id === id);
      if (!provider || !isApprovedProvider(provider)) {
        return sendJson(res, 404, { error: 'Verified service provider not found.' });
      }
      const providerMap = new Map([[provider.id, provider]]);
      const catMap = mapById(sdb.categories);
      const services = sdb.services
        .filter(s => s.providerId === provider.id && s.status === 'published')
        .map(s => publicServiceShape(s, providerMap, catMap));
      const serviceTitleMap = new Map(sdb.services.map(s => [s.id, s.title]));
      const portfolio = sdb.portfolios.filter(p => p.providerId === provider.id);
      const reviews = sdb.reviews
        .filter(r => r.providerId === provider.id && !r.hidden)
        .slice()
        .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
        .map(r => ({
          id: r.id,
          serviceId: r.serviceId,
          serviceTitle: serviceTitleMap.get(r.serviceId) || 'Service',
          reviewerName: r.reviewerName,
          rating: r.rating,
          comment: r.comment,
          verifiedClient: !!r.verifiedClient,
          createdAt: r.createdAt
        }));
      return sendJson(res, 200, {
        provider: publicProviderShape(provider),
        services,
        portfolio,
        reviews,
        ratingBreakdown: buildRatingBreakdown(reviews),
        verificationDisclosure: VERIFICATION_DISCLOSURE
      });
    }

    /* ================= AUTHENTICATED CUSTOMER ROUTES ================= */
    if (method === 'GET' && urlPath === '/api/services/my') {
      const user = await resolveSessionUser(req, res);
      if (!user) return sendJson(res, 401, { error: 'Please sign in first.' });
      const provMap = mapById(sdb.providers);
      const srvMap = mapById(sdb.services);
      const inquiries = sdb.inquiries
        .filter(i => normEmail(i.customerEmail) === user.email)
        .slice()
        .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
        .map(i => {
          const p = provMap.get(i.providerId);
          const s = srvMap.get(i.serviceId);
          return {
            ...i,
            providerName: p ? (p.businessName || p.fullName) : 'Service Provider',
            serviceTitle: s ? s.title : i.serviceTitle || 'General Inquiry'
          };
        });
      const quotes = sdb.quotes
        .filter(q => normEmail(q.customerEmail) === user.email)
        .slice()
        .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
        .map(q => {
          const p = provMap.get(q.providerId);
          const s = srvMap.get(q.serviceId);
          return {
            ...q,
            providerName: p ? (p.businessName || p.fullName) : 'Service Provider',
            serviceTitle: s ? s.title : q.serviceTitle || 'Service Quote'
          };
        });
      const myProvider = getProviderByEmail(user.email);
      return sendJson(res, 200, {
        inquiries,
        quotes,
        providerStatus: myProvider ? myProvider.status : null
      });
    }

    if (method === 'POST' && urlPath === '/api/services/inquiries') {
      const user = await resolveSessionUser(req, res);
      if (!user) return sendJson(res, 401, { error: 'Please sign in to send an inquiry.' });
      if (!checkRateLimit(`srv_inq:${user.email}:${ip}`, 12, 15 * 60 * 1000)) {
        return sendJson(res, 429, { error: 'Too many inquiries sent recently. Please wait a few minutes.' });
      }
      const body = await readJsonBody(req, 32 * 1024);
      const provider = sdb.providers.find(p => p.id === body.providerId);
      if (!provider || !isApprovedProvider(provider)) {
        return sendJson(res, 404, { error: 'Verified service provider not found.' });
      }
      if (normEmail(provider.email) === user.email) {
        return sendJson(res, 400, { error: 'You cannot send an inquiry to your own business.' });
      }
      let srv = null;
      if (body.serviceId) {
        srv = sdb.services.find(s => s.id === body.serviceId && s.providerId === provider.id && s.status === 'published');
        if (!srv) return sendJson(res, 404, { error: 'Service listing not found.' });
      }
      const message = sanitizeStr(body.message, 1500);
      const contactNumber = sanitizeStr(body.contactNumber, 40);
      const location = sanitizeStr(body.location, 160);
      const preferredDate = sanitizeStr(body.preferredDate, 40);
      if (message.length < 8) {
        return sendJson(res, 400, { error: 'Please write a brief message (at least 8 characters).' });
      }
      const inq = {
        id: makeId('sinq'),
        providerId: provider.id,
        serviceId: srv ? srv.id : null,
        serviceTitle: srv ? srv.title : 'General Provider Inquiry',
        customerEmail: user.email,
        customerName: sanitizeStr(body.customerName || user.name || user.email.split('@')[0], 120),
        contactNumber,
        location,
        preferredDate,
        message,
        status: 'new', // 'new' | 'replied' | 'closed'
        providerReply: '',
        repliedAt: null,
        createdAt: nowIso()
      };
      sdb.inquiries.unshift(inq);
      saveSrvDb(sdb);
      addSharedNotification(
        provider.email, 'seller', 'service_inquiry',
        'New service inquiry received',
        `${inq.customerName} inquired about "${inq.serviceTitle}".`,
        'service_inquiry', inq.id
      );
      return sendJson(res, 201, { inquiry: inq });
    }

    if (method === 'POST' && urlPath === '/api/services/quotes') {
      const user = await resolveSessionUser(req, res);
      if (!user) return sendJson(res, 401, { error: 'Please sign in to request a quotation.' });
      if (!checkRateLimit(`srv_quote:${user.email}:${ip}`, 10, 15 * 60 * 1000)) {
        return sendJson(res, 429, { error: 'Too many quote requests sent recently. Please wait a few minutes.' });
      }
      const body = await readJsonBody(req, 32 * 1024);
      const provider = sdb.providers.find(p => p.id === body.providerId);
      if (!provider || !isApprovedProvider(provider)) {
        return sendJson(res, 404, { error: 'Verified service provider not found.' });
      }
      if (normEmail(provider.email) === user.email) {
        return sendJson(res, 400, { error: 'You cannot request a quote from your own business.' });
      }
      let srv = null;
      if (body.serviceId) {
        srv = sdb.services.find(s => s.id === body.serviceId && s.providerId === provider.id && s.status === 'published');
        if (!srv) return sendJson(res, 404, { error: 'Service listing not found.' });
      }
      const projectDetails = sanitizeStr(body.projectDetails, 2000);
      const municipality = sanitizeStr(body.municipality, 80);
      const barangay = sanitizeStr(body.barangay, 80);
      const contactNumber = sanitizeStr(body.contactNumber, 40);
      const preferredSchedule = sanitizeStr(body.preferredSchedule, 80);
      const budgetNote = sanitizeStr(body.budgetNote, 100);
      if (projectDetails.length < 10) {
        return sendJson(res, 400, { error: 'Please describe your service scope (at least 10 characters).' });
      }
      if (!municipality) {
        return sendJson(res, 400, { error: 'Please specify the municipality/location for the job.' });
      }
      const quote = {
        id: makeId('squo'),
        providerId: provider.id,
        serviceId: srv ? srv.id : null,
        serviceTitle: srv ? srv.title : 'Custom Quotation',
        customerEmail: user.email,
        customerName: sanitizeStr(body.customerName || user.name || user.email.split('@')[0], 120),
        contactNumber,
        municipality,
        barangay,
        preferredSchedule,
        budgetNote,
        projectDetails,
        status: 'pending', // 'pending' | 'quoted' | 'accepted' | 'declined' | 'completed'
        quotedAmount: null,
        quotedDisplay: '',
        providerNote: '',
        respondedAt: null,
        createdAt: nowIso()
      };
      sdb.quotes.unshift(quote);
      saveSrvDb(sdb);
      addSharedNotification(
        provider.email, 'seller', 'service_quote_request',
        'New quotation request',
        `${quote.customerName} requested a quote in ${municipality} for "${quote.serviceTitle}".`,
        'service_quote', quote.id
      );
      return sendJson(res, 201, { quote });
    }

    if (method === 'POST' && urlPath === '/api/services/reviews') {
      const user = await resolveSessionUser(req, res);
      if (!user) return sendJson(res, 401, { error: 'Please sign in to leave a review.' });
      if (!checkRateLimit(`srv_rev:${user.email}:${ip}`, 8, 60 * 60 * 1000)) {
        return sendJson(res, 429, { error: 'Too many reviews submitted recently. Please try again later.' });
      }
      const body = await readJsonBody(req, 16 * 1024);
      const srv = sdb.services.find(s => s.id === body.serviceId && s.status === 'published');
      if (!srv) return sendJson(res, 404, { error: 'Published service listing not found.' });
      const provider = sdb.providers.find(p => p.id === srv.providerId);
      if (!provider || !isApprovedProvider(provider)) {
        return sendJson(res, 404, { error: 'Verified provider not found.' });
      }
      if (normEmail(provider.email) === user.email) {
        return sendJson(res, 403, { error: 'Providers cannot review their own service listings.' });
      }
      const rating = Math.round(Number(body.rating));
      const comment = sanitizeStr(body.comment, 1200);
      if (!Number.isFinite(rating) || rating < 1 || rating > 5) {
        return sendJson(res, 400, { error: 'Please select a star rating from 1 to 5.' });
      }
      if (comment.length < 6) {
        return sendJson(res, 400, { error: 'Please write a short review (at least 6 characters).' });
      }
      const verifiedClient = hasCustomerInteracted(user.email, provider.id);
      const existing = sdb.reviews.find(r => r.serviceId === srv.id && normEmail(r.reviewerEmail) === user.email);
      let review;
      if (existing) {
        existing.rating = rating;
        existing.comment = comment;
        existing.verifiedClient = existing.verifiedClient || verifiedClient;
        existing.updatedAt = nowIso();
        review = existing;
      } else {
        review = {
          id: makeId('srev'),
          serviceId: srv.id,
          providerId: provider.id,
          reviewerEmail: user.email,
          reviewerName: sanitizeStr(user.name || user.email.split('@')[0], 100),
          rating,
          comment,
          verifiedClient,
          hidden: false,
          createdAt: nowIso(),
          updatedAt: nowIso()
        };
        sdb.reviews.unshift(review);
      }
      saveSrvDb(sdb);
      addSharedNotification(
        provider.email, 'seller', 'service_review',
        `New ${rating}★ review on ${srv.title}`,
        `${review.reviewerName}: "${comment.slice(0, 90)}"`,
        'service', srv.id
      );
      return sendJson(res, 201, {
        review: {
          id: review.id,
          reviewerName: review.reviewerName,
          rating: review.rating,
          comment: review.comment,
          verifiedClient: !!review.verifiedClient,
          createdAt: review.createdAt
        }
      });
    }

    if (method === 'POST' && urlPath === '/api/services/reports') {
      const user = await resolveSessionUser(req, res);
      if (!user) return sendJson(res, 401, { error: 'Please sign in to submit a report.' });
      if (!checkRateLimit(`srv_rpt:${user.email}:${ip}`, 6, 60 * 60 * 1000)) {
        return sendJson(res, 429, { error: 'Too many reports submitted recently. Please wait before submitting another.' });
      }
      const body = await readJsonBody(req, 16 * 1024);
      const targetType = ['service', 'provider', 'verification_issue', 'general'].includes(body.targetType) ? body.targetType : 'service';
      const targetId = sanitizeStr(body.targetId, 80);
      const targetTitle = sanitizeStr(body.targetTitle, 160);
      const reason = sanitizeStr(body.reason, 120);
      const details = sanitizeStr(body.details, 1500);
      if (!reason || details.length < 8) {
        return sendJson(res, 400, { error: 'Please select a reason and explain the issue (at least 8 characters).' });
      }
      const report = {
        id: makeId('srpt'),
        reporterEmail: user.email,
        reporterName: sanitizeStr(user.name || user.email.split('@')[0], 100),
        targetType,
        targetId,
        targetTitle,
        reason,
        details,
        status: 'open', // 'open' | 'reviewing' | 'resolved' | 'dismissed'
        adminNote: '',
        createdAt: nowIso(),
        resolvedAt: null
      };
      sdb.reports.unshift(report);
      saveSrvDb(sdb);
      addSharedNotification(
        ADMIN_EMAIL, 'admin', 'service_report',
        'New Verified Services report',
        `${report.reason} — ${targetTitle || targetId || targetType} (by ${user.email})`,
        'service_report', report.id
      );
      return sendJson(res, 201, { report });
    }

    /* ================= AUTHENTICATED SERVICE PROVIDER ROUTES ================= */
    if (method === 'GET' && urlPath === '/api/services/provider/dashboard') {
      const user = await resolveSessionUser(req, res);
      if (!user) return sendJson(res, 401, { error: 'Please sign in first.' });
      const provider = user.isAdmin ? ensureAdminProvider(user) : getProviderByEmail(user.email);
      const categories = sdb.categories.filter(c => c.active).sort((a, b) => (a.sortOrder || 99) - (b.sortOrder || 99));
      if (!provider) {
        return sendJson(res, 200, {
          user,
          unlimitedCredits: !!user.isAdmin,
          provider: null,
          categories,
          towns: MARINDUQUE_TOWNS,
          listingFeePhp: LISTING_FEE_PHP,
          creditPackages: SERVICE_CREDIT_PACKAGES,
          verificationDisclosure: VERIFICATION_DISCLOSURE
        });
      }
      const credits = ensureCreditAccount(provider.id, user.email);
      const catMap = mapById(sdb.categories);
      const services = sdb.services
        .filter(s => s.providerId === provider.id)
        .slice()
        .sort((a, b) => String(b.updatedAt || b.createdAt).localeCompare(String(a.updatedAt || a.createdAt)))
        .map(s => ({
          ...s,
          categoryName: catMap.get(s.categoryId)?.name || 'General Service',
          categoryIco: catMap.get(s.categoryId)?.ico || '🔧',
          priceDisplay: formatPriceDisplay(s.priceType, s.priceMin, s.priceMax)
        }));
      const creditTransactions = sdb.creditTransactions
        .filter(t => t.providerId === provider.id)
        .slice(0, 100);
      const creditRequests = sdb.creditRequests
        .filter(r => r.providerId === provider.id)
        .slice(0, 50);
      const portfolio = sdb.portfolios
        .filter(p => p.providerId === provider.id)
        .slice()
        .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
      const inquiries = sdb.inquiries
        .filter(i => i.providerId === provider.id)
        .slice()
        .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
      const quotes = sdb.quotes
        .filter(q => q.providerId === provider.id)
        .slice()
        .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
      const srvTitleMap = new Map(services.map(s => [s.id, s.title]));
      const reviews = sdb.reviews
        .filter(r => r.providerId === provider.id && !r.hidden)
        .slice()
        .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
        .map(r => ({ ...r, serviceTitle: srvTitleMap.get(r.serviceId) || 'Service' }));
      const stats = computeProviderStats(provider.id);

      return sendJson(res, 200, {
        user,
        unlimitedCredits: !!user.isAdmin,
        provider: {
          ...provider,
          isVerified: provider.status === 'approved',
          badgeLabel: provider.status === 'approved' ? 'MorionMarket Verified' : ''
        },
        credits,
        creditTransactions,
        creditRequests,
        services,
        portfolio,
        inquiries,
        quotes,
        reviews,
        ratingBreakdown: buildRatingBreakdown(reviews),
        stats,
        categories,
        towns: MARINDUQUE_TOWNS,
        listingFeePhp: LISTING_FEE_PHP,
        creditPackages: SERVICE_CREDIT_PACKAGES,
        verificationDisclosure: VERIFICATION_DISCLOSURE
      });
    }

    if (method === 'POST' && urlPath === '/api/services/provider/apply') {
      const user = await resolveSessionUser(req, res);
      if (!user) return sendJson(res, 401, { error: 'Please sign in to register as a service provider.' });
      if (!checkRateLimit(`srv_apply:${user.email}:${ip}`, 5, 60 * 60 * 1000)) {
        return sendJson(res, 429, { error: 'Too many registration submissions. Please try again later.' });
      }
      const body = await readJsonBody(req, 32 * 1024 * 1024);
      const fullName = sanitizeStr(body.fullName, 120);
      const businessName = sanitizeStr(body.businessName, 140);
      const accountType = ['individual', 'professional', 'contractor', 'business'].includes(body.accountType)
        ? body.accountType : 'individual';
      const contactNumber = sanitizeStr(body.contactNumber, 40);
      const description = sanitizeStr(body.description, 2000);
      const province = sanitizeStr(body.province || 'Marinduque', 80);
      const municipality = sanitizeStr(body.municipality, 80);
      const barangay = sanitizeStr(body.barangay, 100);
      const addressDetail = sanitizeStr(body.addressDetail, 200);
      const coverageAreas = cleanCoverageAreas(body.coverageAreas, municipality);
      const mobileService = !!body.mobileService;
      const credentials = cleanCredentials(body.credentials);
      const yearsExperience = Math.max(0, Math.min(80, Math.round(Number(body.yearsExperience) || 0)));

      if (fullName.length < 3) return sendJson(res, 400, { error: 'Full Name is required.' });
      if (contactNumber.length < 7) return sendJson(res, 400, { error: 'Valid contact number is required.' });
      if (description.length < 20) return sendJson(res, 400, { error: 'Please describe your services (at least 20 characters).' });
      if (!municipality) return sendJson(res, 400, { error: 'Municipality is required.' });

      let existing = getProviderByEmail(user.email);
      if (existing && existing.status === 'suspended') {
        return sendJson(res, 403, { error: 'Your service provider account is suspended. Please contact the administrator.' });
      }
      if (existing && existing.status === 'approved') {
        return sendJson(res, 400, { error: 'You are already a verified service provider. Use Profile Settings to update details.' });
      }

      let logoUrl = existing ? existing.logoUrl : '';
      if (body.logoUpload && body.logoUpload.uploadKey) {
        logoUrl = await readUploadedMediaImage(body.logoUpload.uploadKey);
      } else if (body.logoUpload && (body.logoUpload.dataUrl || body.logoUpload.data)) {
        logoUrl = storeMediaImage(body.logoUpload.fileName || 'logo.png', body.logoUpload.dataUrl || body.logoUpload.data);
      }

      const uploadedDocs = Array.isArray(body.supportingDocs) ? body.supportingDocs.slice(0, MAX_SUPPORTING_DOCS) : [];
      const savedDocs = existing && Array.isArray(existing.supportingDocs) ? existing.supportingDocs.slice() : [];
      for (const d of uploadedDocs) {
        if (savedDocs.length >= MAX_SUPPORTING_DOCS) break;
        if (d && d.uploadKey && d.fileName) {
          savedDocs.push(await storePrivateServiceDocUpload(d.uploadKey, d.fileName, d.mime || '', user.email, d.label || 'Verification Document'));
        } else if (d && (d.dataUrl || d.data) && d.fileName) {
          savedDocs.push(storePrivateServiceDoc(d.fileName, d.dataUrl || d.data, user.email, d.label || 'Verification Document'));
        }
      }
      if (!savedDocs.length) {
        return sendJson(res, 400, { error: 'Please attach at least one supporting verification document (ID, permit, certificate, or proof of trade).' });
      }

      const now = nowIso();
      if (existing) {
        existing.fullName = fullName;
        existing.businessName = businessName;
        existing.accountType = accountType;
        existing.contactNumber = contactNumber;
        existing.description = description;
        existing.province = province;
        existing.municipality = municipality;
        existing.barangay = barangay;
        existing.addressDetail = addressDetail;
        existing.coverageAreas = coverageAreas;
        existing.mobileService = mobileService;
        existing.credentials = credentials;
        existing.yearsExperience = yearsExperience;
        existing.logoUrl = logoUrl;
        existing.supportingDocs = savedDocs;
        // Resubmission NEVER auto-approves; returns to pending queue.
        existing.status = 'pending';
        existing.reviewReason = '';
        existing.updatedAt = now;
        existing.history = existing.history || [];
        existing.history.unshift({
          status: 'pending',
          actorEmail: user.email,
          note: 'Application updated and resubmitted for free admin verification.',
          at: now
        });
      } else {
        existing = {
          id: makeId('sprov'),
          email: user.email,
          fullName,
          businessName,
          accountType,
          contactNumber,
          showEmail: false,
          description,
          province,
          municipality,
          barangay,
          addressDetail,
          coverageAreas,
          mobileService,
          credentials,
          yearsExperience,
          logoUrl,
          bannerUrl: '',
          supportingDocs: savedDocs,
          status: 'pending', // Never auto-verified on registration
          reviewReason: '',
          featured: false,
          verifiedAt: null,
          createdAt: now,
          updatedAt: now,
          history: [{
            status: 'pending',
            actorEmail: user.email,
            note: 'Free service provider application submitted for admin verification.',
            at: now
          }]
        };
        sdb.providers.unshift(existing);
        ensureCreditAccount(existing.id, user.email);
      }

      addSrvAudit(user.email, 'provider_apply', 'provider', existing.id, `${existing.businessName || existing.fullName} (${municipality})`, {
        docCount: savedDocs.length
      });
      saveSrvDb(sdb);

      addSharedNotification(
        user.email, 'seller', 'service_app_submitted',
        'Service provider application submitted (Free)',
        'Your verification documents are safely stored for admin review. Only approved providers can publish services.',
        'service_provider', existing.id
      );
      addSharedNotification(
        ADMIN_EMAIL, 'admin', 'service_app_new',
        'New Service Provider verification request',
        `${existing.businessName || existing.fullName} (${municipality}) applied for free verification.`,
        'service_provider', existing.id
      );

      return sendJson(res, 201, { provider: existing });
    }

    if (method === 'PATCH' && urlPath === '/api/services/provider/profile') {
      const user = await resolveSessionUser(req, res);
      if (!user) return sendJson(res, 401, { error: 'Please sign in first.' });
      if (!checkRateLimit(`srv_prof:${user.email}:${ip}`, 20, 15 * 60 * 1000)) {
        return sendJson(res, 429, { error: 'Too many profile updates. Please slow down.' });
      }
      const provider = user.isAdmin ? ensureAdminProvider(user) : getProviderByEmail(user.email);
      if (!provider) return sendJson(res, 404, { error: 'Provider profile not found.' });
      if (!user.isAdmin && !isApprovedProvider(provider)) {
        return sendJson(res, 403, { error: 'Only verified (approved) providers can update their public business profile.' });
      }
      const body = await readJsonBody(req, 12 * 1024 * 1024);
      if (body.fullName !== undefined) {
        const fn = sanitizeStr(body.fullName, 120);
        if (fn.length < 3) return sendJson(res, 400, { error: 'Full Name must be at least 3 characters.' });
        provider.fullName = fn;
      }
      if (body.businessName !== undefined) provider.businessName = sanitizeStr(body.businessName, 140);
      if (body.accountType && ['individual', 'professional', 'contractor', 'business'].includes(body.accountType)) {
        provider.accountType = body.accountType;
      }
      if (body.contactNumber !== undefined) provider.contactNumber = sanitizeStr(body.contactNumber, 40);
      if (body.showEmail !== undefined) provider.showEmail = !!body.showEmail;
      if (body.description !== undefined) provider.description = sanitizeStr(body.description, 2000);
      if (body.province !== undefined) provider.province = sanitizeStr(body.province || 'Marinduque', 80);
      if (body.municipality !== undefined) provider.municipality = sanitizeStr(body.municipality, 80);
      if (body.barangay !== undefined) provider.barangay = sanitizeStr(body.barangay, 100);
      if (body.addressDetail !== undefined) provider.addressDetail = sanitizeStr(body.addressDetail, 200);
      if (body.coverageAreas !== undefined) provider.coverageAreas = cleanCoverageAreas(body.coverageAreas, provider.municipality);
      if (body.mobileService !== undefined) provider.mobileService = !!body.mobileService;
      if (body.credentials !== undefined) provider.credentials = cleanCredentials(body.credentials);
      if (body.yearsExperience !== undefined) {
        provider.yearsExperience = Math.max(0, Math.min(80, Math.round(Number(body.yearsExperience) || 0)));
      }
      if (body.logoUpload && body.logoUpload.uploadKey) {
        provider.logoUrl = await readUploadedMediaImage(body.logoUpload.uploadKey);
      } else if (body.logoUpload && (body.logoUpload.dataUrl || body.logoUpload.data)) {
        provider.logoUrl = storeMediaImage(body.logoUpload.fileName || 'logo.png', body.logoUpload.dataUrl || body.logoUpload.data);
      }
      if (body.bannerUpload && body.bannerUpload.uploadKey) {
        provider.bannerUrl = await readUploadedMediaImage(body.bannerUpload.uploadKey);
      } else if (body.bannerUpload && (body.bannerUpload.dataUrl || body.bannerUpload.data)) {
        provider.bannerUrl = storeMediaImage(body.bannerUpload.fileName || 'banner.png', body.bannerUpload.dataUrl || body.bannerUpload.data);
      }
      provider.updatedAt = nowIso();
      saveSrvDb(sdb);
      return sendJson(res, 200, { provider });
    }

    if (method === 'POST' && urlPath === '/api/services/provider/credit-request') {
      const user = await resolveSessionUser(req, res);
      if (!user) return sendJson(res, 401, { error: 'Please sign in first.' });
      if (!checkRateLimit(`srv_creq:${user.email}:${ip}`, 10, 60 * 60 * 1000)) {
        return sendJson(res, 429, { error: 'Too many credit requests. Please wait before sending another.' });
      }
      const provider = getProviderByEmail(user.email);
      if (!provider || !isApprovedProvider(provider)) {
        return sendJson(res, 403, { error: 'Only approved service providers can request listing credits.' });
      }
      const body = await readJsonBody(req, 16 * 1024);
      const credits = Math.round(Number(body.credits));
      if (!Number.isFinite(credits) || credits < 1 || credits > 500) {
        return sendJson(res, 400, { error: 'Please choose between 1 and 500 listing credits.' });
      }
      const reqItem = {
        id: makeId('screq'),
        providerId: provider.id,
        providerName: provider.businessName || provider.fullName,
        email: user.email,
        credits,
        amountPhp: credits * LISTING_FEE_PHP,
        referenceNo: sanitizeStr(body.referenceNo || '', 80),
        note: sanitizeStr(body.note || '', 300),
        status: 'pending', // 'pending' | 'fulfilled' | 'declined'
        adminNote: '',
        createdAt: nowIso(),
        resolvedAt: null
      };
      sdb.creditRequests.unshift(reqItem);
      saveSrvDb(sdb);
      addSharedNotification(
        ADMIN_EMAIL, 'admin', 'service_credit_request',
        `Service listing credit request: ${credits} credit${credits === 1 ? '' : 's'} (₱${reqItem.amountPhp})`,
        `${reqItem.providerName} requested ${credits} service listing credit(s). Manual admin allocation required.`,
        'service_credit_request', reqItem.id
      );
      return sendJson(res, 201, { request: reqItem });
    }

    if (method === 'POST' && urlPath === '/api/services/provider/services') {
      const user = await resolveSessionUser(req, res);
      if (!user) return sendJson(res, 401, { error: 'Please sign in first.' });
      if (!user.isAdmin && !checkRateLimit(`srv_new:${user.email}:${ip}`, 20, 60 * 60 * 1000)) {
        return sendJson(res, 429, { error: 'Too many service submissions. Please wait a while.' });
      }
      const provider = user.isAdmin ? ensureAdminProvider(user) : getProviderByEmail(user.email);
      if (!provider || (!user.isAdmin && !isApprovedProvider(provider))) {
        return sendJson(res, 403, { error: 'Only admin-verified service providers may create service listings.' });
      }
      const body = await readJsonBody(req, 36 * 1024 * 1024);
      const title = sanitizeStr(body.title, 140);
      const categoryId = sanitizeStr(body.categoryId, 80);
      const description = sanitizeStr(body.description, 4000);
      const priceType = ['fixed', 'starting', 'range', 'negotiable'].includes(body.priceType) ? body.priceType : 'fixed';
      const priceMin = priceType === 'negotiable' ? 0 : Math.max(0, Number(body.priceMin) || 0);
      const priceMax = priceType === 'range' ? Math.max(priceMin, Number(body.priceMax) || priceMin) : priceMin;
      const province = sanitizeStr(body.province || provider.province || 'Marinduque', 80);
      const municipality = sanitizeStr(body.municipality || provider.municipality || 'Boac', 80);
      const covRaw = cleanCoverageAreas(body.coverageAreas, municipality || provider.municipality || 'Boac');
      const coverageAreas = covRaw.length ? covRaw : (user.isAdmin ? [municipality || provider.municipality || 'Boac'] : []);
      const mobileService = body.mobileService !== undefined ? !!body.mobileService : !!provider.mobileService;
      const schedule = sanitizeStr(body.schedule, 200);
      const contactInfo = sanitizeStr(body.contactInfo || provider.contactNumber || (user.isAdmin ? user.email : ''), 160);
      const requirements = sanitizeStr(body.requirements, 1000);
      const warranty = sanitizeStr(body.warranty, 400);
      const credentials = cleanCredentials(body.credentials);
      const submitForReview = !!body.submitForReview;
      const directPublish = !!user.isAdmin && submitForReview;

      if (title.length < 3) return sendJson(res, 400, { error: 'Service title must be at least 3 characters.' });
      const cat = sdb.categories.find(c => c.id === categoryId && c.active);
      if (!cat) return sendJson(res, 400, { error: 'Please choose an active service category.' });
      if (description.length < (user.isAdmin ? 5 : 20)) {
        return sendJson(res, 400, { error: `Detailed description must be at least ${user.isAdmin ? 5 : 20} characters.` });
      }
      if (priceType !== 'negotiable' && (!Number.isFinite(priceMin) || priceMin < 0)) {
        return sendJson(res, 400, { error: 'Please enter a valid non-negative price.' });
      }
      if (!coverageAreas.length) return sendJson(res, 400, { error: 'Select at least one service coverage municipality.' });

      // Duplicate listing detection for regular providers (admin can post unlimited services).
      if (!user.isAdmin) {
        const dupKey = normalizeTitleKey(title, categoryId);
        const dup = sdb.services.find(s =>
          s.providerId === provider.id &&
          s.status !== 'archived' &&
          normalizeTitleKey(s.title, s.categoryId) === dupKey
        );
        if (dup) {
          return sendJson(res, 409, {
            error: `Duplicate listing detected: you already have "${dup.title}" in ${cat.name}. Please edit your existing listing instead (editing is free).`,
            duplicateId: dup.id
          });
        }
      }

      const rawImages = Array.isArray(body.images) ? body.images.slice(0, MAX_SERVICE_IMAGES) : [];
      const images = [];
      for (const img of rawImages) {
        const stored = await storeServiceImageOrUrl(img);
        if (stored) images.push(stored);
      }

      const rawPort = Array.isArray(body.portfolio) ? body.portfolio.slice(0, MAX_PORTFOLIO_PER_SERVICE) : [];
      const portfolio = [];
      for (const p of rawPort) {
        if (!p || typeof p !== 'object') continue;
        const url = p.imageUploadKey
          ? await readUploadedMediaImage(p.imageUploadKey)
          : await storeServiceImageOrUrl(p.image || p.url || p.dataUrl);
        const link = safeExternalUrl(p.link);
        if (!url && !link) continue;
        portfolio.push({
          title: sanitizeStr(p.title, 120),
          caption: sanitizeStr(p.caption, 240),
          url,
          link
        });
      }

      const acc = ensureCreditAccount(provider.id, user.email);
      let status = 'draft';
      let creditState = 'none'; // 'none' | 'reserved' | 'consumed' | 'released' | 'waived'
      const now = nowIso();
      const srv = {
        id: makeId('srv'),
        providerId: provider.id,
        categoryId: cat.id,
        title,
        description,
        priceType,
        priceMin,
        priceMax,
        images,
        portfolio,
        province,
        municipality,
        coverageAreas,
        mobileService,
        schedule,
        contactInfo,
        requirements,
        warranty,
        credentials,
        status,
        creditState,
        featured: !!(user.isAdmin && body.featured),
        views: 0,
        reviewReason: '',
        reviewChecklist: [],
        publishedAt: null,
        createdAt: now,
        updatedAt: now,
        history: [{
          status: 'draft',
          actorEmail: user.email,
          note: 'Service listing created.',
          at: now
        }]
      };

      if (directPublish) {
        srv.status = 'published';
        srv.creditState = 'waived';
        srv.publishedAt = now;
        srv.history.unshift({
          status: 'published',
          actorEmail: user.email,
          note: 'Published directly by administrator (no approval required; listing credit waived).',
          at: now
        });
      } else if (submitForReview) {
        if (acc.available < 1) {
          return sendJson(res, 402, {
            error: `Insufficient listing credits. Submitting a new service listing reserves 1 credit (₱${LISTING_FEE_PHP}). Save as draft or request credits from the admin.`
          });
        }
        acc.available -= 1;
        acc.reserved += 1;
        acc.updatedAt = now;
        srv.status = 'pending_review';
        srv.creditState = 'reserved';
        srv.history.unshift({
          status: 'pending_review',
          actorEmail: user.email,
          note: `Submitted for admin approval (1 credit / ₱${LISTING_FEE_PHP} reserved).`,
          at: now
        });
        recordCreditTx({
          providerId: provider.id,
          email: user.email,
          type: 'reserve',
          credits: -1,
          phpValue: LISTING_FEE_PHP,
          serviceId: srv.id,
          reason: `Reserved for service submission: ${srv.title}`,
          actorEmail: user.email,
          account: acc
        });
      }

      sdb.services.unshift(srv);
      addSrvAudit(user.email, directPublish ? 'service_admin_publish' : (submitForReview ? 'service_submit' : 'service_draft'), 'service', srv.id, srv.title, {
        categoryId: srv.categoryId,
        creditState: srv.creditState
      });
      saveSrvDb(sdb);

      if (submitForReview && !directPublish) {
        addSharedNotification(
          ADMIN_EMAIL, 'admin', 'service_pending_review',
          'New service listing pending approval',
          `${provider.businessName || provider.fullName} submitted "${srv.title}" (${cat.name}).`,
          'service', srv.id
        );
      }
      return sendJson(res, 201, { service: srv, credits: acc });
    }

    if (method === 'PATCH' && urlPath.startsWith('/api/services/provider/services/')) {
      const user = await resolveSessionUser(req, res);
      if (!user) return sendJson(res, 401, { error: 'Please sign in first.' });
      if (!user.isAdmin && !checkRateLimit(`srv_upd:${user.email}:${ip}`, 30, 15 * 60 * 1000)) {
        return sendJson(res, 429, { error: 'Too many edits. Please slow down.' });
      }
      const provider = user.isAdmin ? ensureAdminProvider(user) : getProviderByEmail(user.email);
      if (!provider) return sendJson(res, 404, { error: 'Provider profile not found.' });
      const srvId = safeDecode(urlPath.slice('/api/services/provider/services/'.length));
      const srv = sdb.services.find(s => s.id === srvId && (user.isAdmin || s.providerId === provider.id));
      if (!srv) return sendJson(res, 404, { error: 'Service listing not found.' });

      const body = await readJsonBody(req, 36 * 1024 * 1024);
      const action = sanitizeStr(body.action || 'save', 30); // 'save' | 'submit' | 'archive'
      const now = nowIso();
      const acc = ensureCreditAccount(provider.id, user.email);

      if (action === 'archive') {
        if (srv.status === 'archived') return sendJson(res, 200, { service: srv, credits: acc });
        if (srv.creditState === 'reserved' && acc.reserved >= 1) {
          acc.reserved -= 1;
          acc.available += 1;
          acc.updatedAt = now;
          srv.creditState = 'released';
          recordCreditTx({
            providerId: provider.id,
            email: user.email,
            type: 'release',
            credits: 1,
            phpValue: LISTING_FEE_PHP,
            serviceId: srv.id,
            reason: `Released reserved credit after archiving: ${srv.title}`,
            actorEmail: user.email,
            account: acc
          });
        }
        srv.status = 'archived';
        srv.updatedAt = now;
        srv.history.unshift({ status: 'archived', actorEmail: user.email, note: 'Listing archived by provider.', at: now });
        saveSrvDb(sdb);
        return sendJson(res, 200, { service: srv, credits: acc });
      }

      if (!user.isAdmin && !isApprovedProvider(provider)) {
        return sendJson(res, 403, { error: 'Only approved providers can edit or submit listings.' });
      }

      // Apply editable fields (editing NEVER consumes an additional credit).
      const nextTitle = body.title !== undefined ? sanitizeStr(body.title, 140) : srv.title;
      const nextCatId = body.categoryId !== undefined ? sanitizeStr(body.categoryId, 80) : srv.categoryId;
      if (nextTitle.length < 3) return sendJson(res, 400, { error: 'Service title must be at least 3 characters.' });
      const cat = sdb.categories.find(c => c.id === nextCatId);
      if (!cat) return sendJson(res, 400, { error: 'Invalid service category.' });

      if (!user.isAdmin) {
        const dupKey = normalizeTitleKey(nextTitle, nextCatId);
        const dup = sdb.services.find(s =>
          s.providerId === provider.id &&
          s.id !== srv.id &&
          s.status !== 'archived' &&
          normalizeTitleKey(s.title, s.categoryId) === dupKey
        );
        if (dup) {
          return sendJson(res, 409, { error: `Duplicate listing detected: "${dup.title}" already exists in ${cat.name}.` });
        }
      }

      srv.title = nextTitle;
      srv.categoryId = nextCatId;
      if (body.description !== undefined) {
        const desc = sanitizeStr(body.description, 4000);
        if (desc.length < (user.isAdmin ? 5 : 20)) {
          return sendJson(res, 400, { error: `Detailed description must be at least ${user.isAdmin ? 5 : 20} characters.` });
        }
        srv.description = desc;
      }
      if (body.priceType !== undefined && ['fixed', 'starting', 'range', 'negotiable'].includes(body.priceType)) {
        srv.priceType = body.priceType;
      }
      if (body.priceMin !== undefined) {
        srv.priceMin = srv.priceType === 'negotiable' ? 0 : Math.max(0, Number(body.priceMin) || 0);
      }
      if (body.priceMax !== undefined) {
        srv.priceMax = srv.priceType === 'range' ? Math.max(srv.priceMin, Number(body.priceMax) || srv.priceMin) : srv.priceMin;
      }
      if (body.province !== undefined) srv.province = sanitizeStr(body.province || 'Marinduque', 80);
      if (body.municipality !== undefined) srv.municipality = sanitizeStr(body.municipality, 80);
      if (body.coverageAreas !== undefined) srv.coverageAreas = cleanCoverageAreas(body.coverageAreas, srv.municipality || provider.municipality || 'Boac');
      if (body.mobileService !== undefined) srv.mobileService = !!body.mobileService;
      if (body.schedule !== undefined) srv.schedule = sanitizeStr(body.schedule, 200);
      if (body.contactInfo !== undefined) srv.contactInfo = sanitizeStr(body.contactInfo, 160);
      if (body.requirements !== undefined) srv.requirements = sanitizeStr(body.requirements, 1000);
      if (body.warranty !== undefined) srv.warranty = sanitizeStr(body.warranty, 400);
      if (body.credentials !== undefined) srv.credentials = cleanCredentials(body.credentials);
      if (user.isAdmin && body.featured !== undefined) srv.featured = !!body.featured;
      if (Array.isArray(body.images)) {
        const imgs = [];
        for (const img of body.images.slice(0, MAX_SERVICE_IMAGES)) {
          const stored = await storeServiceImageOrUrl(img);
          if (stored) imgs.push(stored);
        }
        srv.images = imgs;
      }
      if (Array.isArray(body.portfolio)) {
        const ports = [];
        for (const p of body.portfolio.slice(0, MAX_PORTFOLIO_PER_SERVICE)) {
          if (!p || typeof p !== 'object') continue;
          const url = p.imageUploadKey
            ? await readUploadedMediaImage(p.imageUploadKey)
            : await storeServiceImageOrUrl(p.image || p.url || p.dataUrl);
          const link = safeExternalUrl(p.link);
          if (!url && !link) continue;
          ports.push({
            title: sanitizeStr(p.title, 120),
            caption: sanitizeStr(p.caption, 240),
            url,
            link
          });
        }
        srv.portfolio = ports;
      }

      if (action === 'submit') {
        if (user.isAdmin) {
          srv.status = 'published';
          srv.creditState = 'waived';
          srv.publishedAt = srv.publishedAt || now;
          srv.reviewReason = '';
          srv.history.unshift({
            status: 'published',
            actorEmail: user.email,
            note: 'Published directly by administrator (listing credit waived).',
            at: now
          });
        } else {
          if (!['draft', 'rejected', 'revision_required', 'archived'].includes(srv.status)) {
            return sendJson(res, 400, { error: `Listings in "${srv.status}" status do not need credit resubmission.` });
          }
          // Only reserve 1 credit if not already reserved or consumed.
          if (srv.creditState !== 'reserved' && srv.creditState !== 'consumed') {
            if (acc.available < 1) {
              return sendJson(res, 402, {
                error: `Insufficient listing credits. Submitting requires 1 available credit (₱${LISTING_FEE_PHP}).`
              });
            }
            acc.available -= 1;
            acc.reserved += 1;
            acc.updatedAt = now;
            srv.creditState = 'reserved';
            recordCreditTx({
              providerId: provider.id,
              email: user.email,
              type: 'reserve',
              credits: -1,
              phpValue: LISTING_FEE_PHP,
              serviceId: srv.id,
              reason: `Reserved for service submission: ${srv.title}`,
              actorEmail: user.email,
              account: acc
            });
          }
          srv.status = 'pending_review';
          srv.reviewReason = '';
          srv.history.unshift({
            status: 'pending_review',
            actorEmail: user.email,
            note: srv.creditState === 'reserved'
              ? 'Submitted for admin approval (1 credit reserved; no duplicate fee).'
              : 'Resubmitted for admin approval (no extra credit charged).',
            at: now
          });
          addSharedNotification(
            ADMIN_EMAIL, 'admin', 'service_pending_review',
            'Service listing submitted for review',
            `${provider.businessName || provider.fullName} submitted "${srv.title}".`,
            'service', srv.id
          );
        }
      } else {
        srv.history.unshift({
          status: srv.status,
          actorEmail: user.email,
          note: 'Listing details updated by provider (no extra listing charge).',
          at: now
        });
      }

      srv.updatedAt = now;
      saveSrvDb(sdb);
      return sendJson(res, 200, { service: srv, credits: acc });
    }

    if (method === 'POST' && urlPath === '/api/services/provider/portfolio') {
      const user = await resolveSessionUser(req, res);
      if (!user) return sendJson(res, 401, { error: 'Please sign in first.' });
      const provider = user.isAdmin ? ensureAdminProvider(user) : getProviderByEmail(user.email);
      if (!provider || (!user.isAdmin && !isApprovedProvider(provider))) {
        return sendJson(res, 403, { error: 'Only verified service providers can manage a public portfolio.' });
      }
      const existingCount = sdb.portfolios.filter(p => p.providerId === provider.id).length;
      if (!user.isAdmin && existingCount >= MAX_PORTFOLIO_TOTAL) {
        return sendJson(res, 400, { error: `Maximum of ${MAX_PORTFOLIO_TOTAL} portfolio items reached.` });
      }
      const body = await readJsonBody(req, 10 * 1024 * 1024);
      const title = sanitizeStr(body.title, 120);
      const description = sanitizeStr(body.description, 400);
      const location = sanitizeStr(body.location, 80);
      const completedDate = sanitizeStr(body.completedDate, 30);
      const imageUrl = body.imageUploadKey
        ? await readUploadedMediaImage(body.imageUploadKey)
        : await storeServiceImageOrUrl(body.image || body.dataUrl);
      if (!title || !imageUrl) {
        return sendJson(res, 400, { error: 'Project title and photo are required.' });
      }
      const item = {
        id: makeId('sport'),
        providerId: provider.id,
        title,
        description,
        location,
        completedDate,
        imageUrl,
        createdAt: nowIso()
      };
      sdb.portfolios.unshift(item);
      saveSrvDb(sdb);
      return sendJson(res, 201, { item });
    }

    if (method === 'DELETE' && urlPath.startsWith('/api/services/provider/portfolio/')) {
      const user = await resolveSessionUser(req, res);
      if (!user) return sendJson(res, 401, { error: 'Please sign in first.' });
      const provider = user.isAdmin ? ensureAdminProvider(user) : getProviderByEmail(user.email);
      if (!provider) return sendJson(res, 404, { error: 'Provider profile not found.' });
      const itemId = safeDecode(urlPath.slice('/api/services/provider/portfolio/'.length));
      const idx = sdb.portfolios.findIndex(p => p.id === itemId && (user.isAdmin || p.providerId === provider.id));
      if (idx < 0) return sendJson(res, 404, { error: 'Portfolio item not found.' });
      sdb.portfolios.splice(idx, 1);
      saveSrvDb(sdb);
      return sendJson(res, 200, { ok: true });
    }

    if (method === 'POST' && /^\/api\/services\/provider\/inquiries\/[^/]+\/reply$/.test(urlPath)) {
      const user = await resolveSessionUser(req, res);
      if (!user) return sendJson(res, 401, { error: 'Please sign in first.' });
      const provider = user.isAdmin ? ensureAdminProvider(user) : getProviderByEmail(user.email);
      if (!provider) return sendJson(res, 404, { error: 'Provider profile not found.' });
      const inqId = safeDecode(urlPath.split('/')[5]);
      const inq = sdb.inquiries.find(i => i.id === inqId && i.providerId === provider.id);
      if (!inq) return sendJson(res, 404, { error: 'Inquiry not found.' });
      const body = await readJsonBody(req, 16 * 1024);
      const reply = sanitizeStr(body.reply, 1500);
      const status = ['replied', 'closed'].includes(body.status) ? body.status : 'replied';
      if (status === 'replied' && reply.length < 2) {
        return sendJson(res, 400, { error: 'Please enter your reply message.' });
      }
      if (reply) inq.providerReply = reply;
      inq.status = status;
      inq.repliedAt = nowIso();
      saveSrvDb(sdb);
      addSharedNotification(
        inq.customerEmail, 'user', 'service_inquiry_reply',
        `Reply from ${provider.businessName || provider.fullName}`,
        reply ? reply.slice(0, 120) : `Your inquiry about "${inq.serviceTitle}" was marked ${status}.`,
        'service_inquiry', inq.id
      );
      return sendJson(res, 200, { inquiry: inq });
    }

    if (method === 'POST' && /^\/api\/services\/provider\/quotes\/[^/]+\/respond$/.test(urlPath)) {
      const user = await resolveSessionUser(req, res);
      if (!user) return sendJson(res, 401, { error: 'Please sign in first.' });
      const provider = user.isAdmin ? ensureAdminProvider(user) : getProviderByEmail(user.email);
      if (!provider) return sendJson(res, 404, { error: 'Provider profile not found.' });
      const qId = safeDecode(urlPath.split('/')[5]);
      const quote = sdb.quotes.find(q => q.id === qId && q.providerId === provider.id);
      if (!quote) return sendJson(res, 404, { error: 'Quote request not found.' });
      const body = await readJsonBody(req, 16 * 1024);
      const status = ['quoted', 'accepted', 'declined', 'completed'].includes(body.status) ? body.status : 'quoted';
      const note = sanitizeStr(body.providerNote, 1500);
      if (body.quotedAmount !== undefined && body.quotedAmount !== '' && body.quotedAmount !== null) {
        const amt = Number(body.quotedAmount);
        if (!Number.isFinite(amt) || amt < 0) {
          return sendJson(res, 400, { error: 'Quoted amount must be a valid non-negative number.' });
        }
        quote.quotedAmount = amt;
        quote.quotedDisplay = '₱' + Math.round(amt).toLocaleString('en-PH');
      }
      if (note) quote.providerNote = note;
      quote.status = status;
      quote.respondedAt = nowIso();
      saveSrvDb(sdb);
      addSharedNotification(
        quote.customerEmail, 'user', 'service_quote_response',
        `Quotation update from ${provider.businessName || provider.fullName}`,
        quote.quotedDisplay
          ? `Status: ${status} · Estimate: ${quote.quotedDisplay}. ${note.slice(0, 80)}`
          : `Status: ${status}. ${note.slice(0, 100)}`,
        'service_quote', quote.id
      );
      return sendJson(res, 200, { quote });
    }

    /* ================= ADMIN VERIFICATION & MANAGEMENT ROUTES ================= */
    if (urlPath.startsWith('/api/services/admin/')) {
      const user = await resolveSessionUser(req, res);
      if (!user) return sendJson(res, 401, { error: 'Admin sign-in required.' });
      if (!user.isAdmin) return sendJson(res, 403, { error: 'Administrator permission required.' });

      if (method === 'GET' && urlPath === '/api/services/admin/overview') {
        const provMap = mapById(sdb.providers);
        const catMap = mapById(sdb.categories);
        const pendingProviders = sdb.providers.filter(p => ['pending', 'under_review', 'additional_info_required'].includes(p.status)).length;
        const pendingServices = sdb.services.filter(s => ['submitted', 'pending_review', 'revision_required'].includes(s.status)).length;
        const pendingCreditRequests = sdb.creditRequests.filter(r => r.status === 'pending').length;
        const openReports = sdb.reports.filter(r => ['open', 'reviewing'].includes(r.status)).length;

        const providers = sdb.providers.map(p => ({
          ...p,
          isVerified: p.status === 'approved',
          credits: ensureCreditAccount(p.id, p.email),
          stats: computeProviderStats(p.id)
        }));
        const services = sdb.services.map(s => {
          const p = provMap.get(s.providerId);
          const c = catMap.get(s.categoryId);
          return {
            ...s,
            providerName: p ? (p.businessName || p.fullName) : '',
            providerEmail: p ? p.email : '',
            providerStatus: p ? p.status : '',
            categoryName: c ? c.name : 'General Service',
            categoryIco: c ? c.ico : '🔧',
            priceDisplay: formatPriceDisplay(s.priceType, s.priceMin, s.priceMax)
          };
        });
        return sendJson(res, 200, {
          storageMode: getStorageMode(),
          adminClaimed: adminHasCredential(),
          listingFeePhp: LISTING_FEE_PHP,
          creditPackages: SERVICE_CREDIT_PACKAGES,
          checklist: SERVICE_REVIEW_CHECKLIST,
          verificationDisclosure: VERIFICATION_DISCLOSURE,
          counts: {
            totalPending: pendingProviders + pendingServices + pendingCreditRequests + openReports,
            pendingProviders,
            approvedProviders: sdb.providers.filter(p => p.status === 'approved').length,
            suspendedProviders: sdb.providers.filter(p => p.status === 'suspended').length,
            pendingServices,
            publishedServices: sdb.services.filter(s => s.status === 'published' && isApprovedProvider(provMap.get(s.providerId))).length,
            pendingCreditRequests,
            openReports,
            totalInquiries: sdb.inquiries.length,
            totalQuotes: sdb.quotes.length,
            totalReviews: sdb.reviews.length,
            totalCreditsGranted: sdb.creditAccounts.reduce((a, c) => a + (Number(c.totalGranted) || 0), 0),
            totalCreditsUsed: sdb.creditAccounts.reduce((a, c) => a + (Number(c.used) || 0), 0),
            totalCreditsReserved: sdb.creditAccounts.reduce((a, c) => a + (Number(c.reserved) || 0), 0)
          },
          providers,
          services,
          categories: enrichedCategoriesList(),
          creditRequests: sdb.creditRequests.slice(0, 150),
          creditTransactions: sdb.creditTransactions.slice(0, 200),
          reports: sdb.reports.slice(0, 150),
          inquiries: sdb.inquiries.slice(0, 100).map(i => ({
            ...i,
            providerName: provMap.get(i.providerId)?.businessName || provMap.get(i.providerId)?.fullName || ''
          })),
          quotes: sdb.quotes.slice(0, 100).map(q => ({
            ...q,
            providerName: provMap.get(q.providerId)?.businessName || provMap.get(q.providerId)?.fullName || ''
          })),
          auditLogs: sdb.auditLogs.slice(0, 250)
        });
      }

      if (method === 'POST' && urlPath.startsWith('/api/services/admin/providers/')) {
        const provId = safeDecode(urlPath.slice('/api/services/admin/providers/'.length));
        const provider = sdb.providers.find(p => p.id === provId);
        if (!provider) return sendJson(res, 404, { error: 'Provider application not found.' });
        const body = await readJsonBody(req, 16 * 1024);
        const action = sanitizeStr(body.action, 40);
        let reason = sanitizeStr(body.reason || '', 500);
        const now = nowIso();
        provider.history = provider.history || [];

        if (action === 'toggle_feature') {
          provider.featured = !provider.featured;
          provider.updatedAt = now;
          addSrvAudit(user.email, 'provider_toggle_feature', 'provider', provider.id, `featured=${provider.featured}`, {});
          saveSrvDb(sdb);
          return sendJson(res, 200, { provider });
        }

        const defaultReasons = {
          request_info: 'Please provide additional verification details.',
          reject: 'Declined by administrator.',
          suspend: 'Suspended by administrator.'
        };
        if (!reason && defaultReasons[action]) reason = defaultReasons[action];

        const transitions = {
          start_review: { status: 'under_review', title: 'Verification application under review', msg: 'An admin is currently reviewing your service provider application.' },
          approve: { status: 'approved', title: 'You are now a MorionMarket Verified Service Provider!', msg: 'Your free verification is approved. You can now add services using ₱10 listing credits.' },
          request_info: { status: 'additional_info_required', title: 'Additional information requested', msg: `Please update your application: ${reason}` },
          reject: { status: 'rejected', title: 'Service provider application rejected', msg: `Reason: ${reason}. You may revise and reapply for free.` },
          suspend: { status: 'suspended', title: 'Service provider account suspended', msg: `Reason: ${reason}. Your verified badge and public listings are temporarily hidden.` },
          restore: { status: 'approved', title: 'Service provider account restored', msg: 'Your verified status and eligible published listings are now active again.' }
        };
        const tr = transitions[action];
        if (!tr || !PROVIDER_STATUSES.has(tr.status)) {
          return sendJson(res, 400, { error: 'Unsupported provider moderation action.' });
        }
        const prevStatus = provider.status;
        provider.status = tr.status;
        provider.reviewReason = reason;
        provider.updatedAt = now;
        if (tr.status === 'approved') {
          provider.verifiedAt = provider.verifiedAt || now;
          ensureCreditAccount(provider.id, provider.email);
        }
        provider.history.unshift({
          status: tr.status,
          actorEmail: user.email,
          note: reason || `Status changed from ${prevStatus} to ${tr.status}.`,
          at: now
        });
        addSrvAudit(user.email, 'provider_' + action, 'provider', provider.id, reason || `${prevStatus} -> ${tr.status}`, {
          prevStatus,
          nextStatus: tr.status
        });
        saveSrvDb(sdb);
        addSharedNotification(provider.email, 'seller', 'service_provider_' + action, tr.title, tr.msg, 'service_provider', provider.id);
        return sendJson(res, 200, { provider });
      }

      if (method === 'POST' && urlPath.startsWith('/api/services/admin/services/')) {
        const srvId = safeDecode(urlPath.slice('/api/services/admin/services/'.length));
        const srv = sdb.services.find(s => s.id === srvId);
        if (!srv) return sendJson(res, 404, { error: 'Service listing not found.' });
        const provider = sdb.providers.find(p => p.id === srv.providerId);
        if (!provider) return sendJson(res, 404, { error: 'Associated provider not found.' });
        const acc = ensureCreditAccount(provider.id, provider.email);
        const body = await readJsonBody(req, 16 * 1024);
        const action = sanitizeStr(body.action, 40);
        const reason = sanitizeStr(body.reason || '', 500);
        const checklist = Array.isArray(body.checklist) ? body.checklist.map(x => sanitizeStr(x, 160)).filter(Boolean) : [];
        const now = nowIso();
        srv.history = srv.history || [];

        if (action === 'toggle_feature') {
          srv.featured = !srv.featured;
          srv.updatedAt = now;
          addSrvAudit(user.email, 'service_toggle_feature', 'service', srv.id, `featured=${srv.featured}`, {});
          saveSrvDb(sdb);
          return sendJson(res, 200, { service: srv });
        }

        const prevStatus = srv.status;
        if (action === 'start_review') {
          srv.status = 'pending_review';
          srv.reviewReason = reason;
        } else if (action === 'approve' || action === 'publish') {
          if (!isApprovedProvider(provider)) {
            return sendJson(res, 400, { error: 'Approve the service provider first before publishing their listing.' });
          }
          if (srv.creditState === 'reserved' && acc.reserved >= 1) {
            acc.reserved -= 1;
            acc.used += 1;
            acc.updatedAt = now;
            srv.creditState = 'consumed';
            recordCreditTx({
              providerId: provider.id,
              email: provider.email,
              type: 'consume',
              credits: 0,
              phpValue: LISTING_FEE_PHP,
              serviceId: srv.id,
              reason: `Consumed reserved credit on approval/publish: ${srv.title}`,
              actorEmail: user.email,
              account: acc
            });
          } else if (srv.creditState !== 'consumed') {
            if (acc.available >= 1) {
              acc.available -= 1;
              acc.used += 1;
              acc.updatedAt = now;
              srv.creditState = 'consumed';
              recordCreditTx({
                providerId: provider.id,
                email: provider.email,
                type: 'consume',
                credits: -1,
                phpValue: LISTING_FEE_PHP,
                serviceId: srv.id,
                reason: `Consumed credit on admin publish: ${srv.title}`,
                actorEmail: user.email,
                account: acc
              });
            }
          }
          srv.status = action === 'approve' ? 'approved' : 'published';
          if (srv.status === 'published') srv.publishedAt = srv.publishedAt || now;
          srv.reviewReason = reason;
          if (checklist.length) srv.reviewChecklist = checklist;
          addSharedNotification(
            provider.email, 'seller', 'service_' + action,
            `Service listing ${srv.status === 'published' ? 'published' : 'approved'}!`,
            `"${srv.title}" is now ${srv.status === 'published' ? 'live in the Verified Services Portal' : 'approved'}.`,
            'service', srv.id
          );
        } else if (action === 'request_revision') {
          const revNote = reason || 'Please update and resubmit your listing details.';
          srv.status = 'revision_required';
          srv.reviewReason = revNote;
          // Reserved credit remains held so resubmitting does not deduct a second credit.
          addSharedNotification(
            provider.email, 'seller', 'service_revision',
            `Revision requested for "${srv.title}"`,
            `${revNote} (Your reserved credit remains held — resubmitting will not charge another credit.)`,
            'service', srv.id
          );
        } else if (action === 'reject') {
          const rejReason = reason || 'Declined by administrator.';
          if (srv.creditState === 'reserved' && acc.reserved >= 1) {
            acc.reserved -= 1;
            acc.available += 1;
            acc.updatedAt = now;
            srv.creditState = 'released';
            recordCreditTx({
              providerId: provider.id,
              email: provider.email,
              type: 'release',
              credits: 1,
              phpValue: LISTING_FEE_PHP,
              serviceId: srv.id,
              reason: `Returned reserved credit after rejection: ${srv.title}`,
              actorEmail: user.email,
              account: acc
            });
          }
          srv.status = 'rejected';
          srv.reviewReason = rejReason;
          addSharedNotification(
            provider.email, 'seller', 'service_rejected',
            `Service listing rejected: "${srv.title}"`,
            `Reason: ${rejReason}. Any reserved listing credit has been returned to your available balance.`,
            'service', srv.id
          );
        } else if (action === 'unpublish') {
          srv.status = 'draft';
          srv.reviewReason = reason;
          addSharedNotification(
            provider.email, 'seller', 'service_unpublished',
            `Service unpublished: "${srv.title}"`,
            reason || 'Your service listing was moved off public view by an admin.',
            'service', srv.id
          );
        } else if (action === 'suspend') {
          const suspReason = reason || 'Suspended by administrator.';
          if (srv.creditState === 'reserved' && acc.reserved >= 1) {
            acc.reserved -= 1;
            acc.available += 1;
            acc.updatedAt = now;
            srv.creditState = 'released';
            recordCreditTx({
              providerId: provider.id,
              email: provider.email,
              type: 'release',
              credits: 1,
              phpValue: LISTING_FEE_PHP,
              serviceId: srv.id,
              reason: `Returned reserved credit after suspension: ${srv.title}`,
              actorEmail: user.email,
              account: acc
            });
          }
          srv.status = 'suspended';
          srv.reviewReason = suspReason;
          addSharedNotification(
            provider.email, 'seller', 'service_suspended',
            `Service suspended: "${srv.title}"`,
            `Reason: ${suspReason}.`,
            'service', srv.id
          );
        } else if (action === 'restore') {
          if (!isApprovedProvider(provider)) {
            return sendJson(res, 400, { error: 'Provider must be approved before restoring their listing.' });
          }
          srv.status = 'published';
          srv.publishedAt = srv.publishedAt || now;
          srv.reviewReason = reason;
          addSharedNotification(
            provider.email, 'seller', 'service_restored',
            `Service restored: "${srv.title}"`,
            'Your service listing is back live in the Verified Services Portal.',
            'service', srv.id
          );
        } else {
          return sendJson(res, 400, { error: 'Unsupported service moderation action.' });
        }

        if (!SERVICE_STATUSES.has(srv.status)) {
          return sendJson(res, 400, { error: 'Invalid service status.' });
        }
        srv.updatedAt = now;
        srv.history.unshift({
          status: srv.status,
          actorEmail: user.email,
          note: reason || `Admin action "${action}" (${prevStatus} → ${srv.status}).`,
          at: now
        });
        addSrvAudit(user.email, 'service_' + action, 'service', srv.id, reason || srv.title, {
          prevStatus,
          nextStatus: srv.status,
          creditState: srv.creditState
        });
        saveSrvDb(sdb);
        return sendJson(res, 200, { service: srv, credits: acc });
      }

      if (method === 'POST' && urlPath === '/api/services/admin/credits') {
        const body = await readJsonBody(req, 16 * 1024);
        const provider = sdb.providers.find(p => p.id === body.providerId || normEmail(p.email) === normEmail(body.email));
        if (!provider) return sendJson(res, 404, { error: 'Service provider not found.' });
        const delta = Math.round(Number(body.credits));
        const reason = sanitizeStr(body.reason || '', 300);
        const referenceNo = sanitizeStr(body.referenceNo || '', 80);
        if (!Number.isFinite(delta) || delta === 0 || Math.abs(delta) > 1000) {
          return sendJson(res, 400, { error: 'Credit adjustment must be a non-zero integer up to 1000.' });
        }
        if (reason.length < 3) {
          return sendJson(res, 400, { error: 'Please include a short audit reason for this credit entry.' });
        }
        const acc = ensureCreditAccount(provider.id, provider.email);
        if (acc.available + delta < 0) {
          return sendJson(res, 400, { error: `Cannot deduct ${Math.abs(delta)} credits; provider only has ${acc.available} available.` });
        }
        const now = nowIso();
        acc.available += delta;
        if (delta > 0) acc.totalGranted += delta;
        acc.updatedAt = now;

        let reqId = null;
        if (body.requestId) {
          const cr = sdb.creditRequests.find(r => r.id === body.requestId && r.providerId === provider.id);
          if (cr && cr.status === 'pending') {
            cr.status = 'fulfilled';
            cr.adminNote = reason;
            cr.resolvedAt = now;
            reqId = cr.id;
          }
        }
        const tx = recordCreditTx({
          providerId: provider.id,
          email: provider.email,
          type: delta > 0 ? 'grant' : 'adjustment',
          credits: delta,
          phpValue: Math.abs(delta) * LISTING_FEE_PHP,
          requestId: reqId,
          referenceNo,
          reason,
          actorEmail: user.email,
          account: acc
        });
        addSrvAudit(user.email, delta > 0 ? 'credit_grant' : 'credit_adjust', 'provider', provider.id, `${delta > 0 ? '+' : ''}${delta} credit(s): ${reason}`, {
          referenceNo,
          requestId: reqId,
          balanceAvailable: acc.available
        });
        saveSrvDb(sdb);
        addSharedNotification(
          provider.email, 'seller', 'service_credits_updated',
          delta > 0 ? `+${delta} service listing credit${delta === 1 ? '' : 's'} added` : `Service credit balance adjusted (${delta})`,
          `${reason}. Available balance: ${acc.available} credit(s).`,
          'service_credits', provider.id
        );
        return sendJson(res, 200, { credits: acc, transaction: tx });
      }

      if (method === 'POST' && urlPath.startsWith('/api/services/admin/credit-requests/')) {
        const reqId = safeDecode(urlPath.slice('/api/services/admin/credit-requests/'.length));
        const cr = sdb.creditRequests.find(r => r.id === reqId);
        if (!cr) return sendJson(res, 404, { error: 'Credit request not found.' });
        const body = await readJsonBody(req, 16 * 1024);
        const reason = sanitizeStr(body.reason || '', 300) || 'Declined by administrator.';
        cr.status = 'declined';
        cr.adminNote = reason;
        cr.resolvedAt = nowIso();
        addSrvAudit(user.email, 'credit_request_decline', 'credit_request', cr.id, reason, { providerId: cr.providerId });
        saveSrvDb(sdb);
        addSharedNotification(
          cr.email, 'seller', 'service_credit_declined',
          'Service listing credit request declined',
          `Your request for ${cr.credits} credit(s) was declined: ${reason}`,
          'service_credits', cr.providerId
        );
        return sendJson(res, 200, { request: cr });
      }

      if (method === 'GET' && urlPath === '/api/services/admin/categories') {
        return sendJson(res, 200, {
          storageMode: getStorageMode(),
          categories: enrichedCategoriesList()
        });
      }

      if (method === 'POST' && urlPath === '/api/services/admin/categories') {
        const body = await readJsonBody(req, 64 * 1024);

        if (body.action === 'reorder' && Array.isArray(body.orderedIds)) {
          const orderMap = new Map();
          let rank = 1;
          for (const rawId of body.orderedIds) {
            const cid = sanitizeStr(rawId, 80);
            if (cid && !orderMap.has(cid)) orderMap.set(cid, rank++);
          }
          sdb.categories.forEach(c => {
            if (orderMap.has(c.id)) c.sortOrder = orderMap.get(c.id);
            else c.sortOrder = rank++;
          });
          addSrvAudit(user.email, 'reorder_categories', 'category', 'all', 'Updated service category display order', {});
          saveSrvDb(sdb);
          queueRemoteSyncServiceCategories(sdb.categories);
          return sendJson(res, 200, { storageMode: getStorageMode(), categories: enrichedCategoriesList() });
        }

        if (body.action === 'restore_snapshot' && Array.isArray(body.categories) && getStorageMode() === 'ephemeral') {
          const cleaned = [];
          const seenIds = new Set();
          const seenSlugs = new Set();
          for (const item of body.categories.slice(0, 100)) {
            if (!item || typeof item !== 'object') continue;
            const name = sanitizeStr(item.name, 80);
            const slug = makeCategorySlug(item.slug || name);
            const id = sanitizeStr(item.id, 80) || makeId('srv_cat');
            if (name.length < 2 || !slug || seenIds.has(id) || seenSlugs.has(slug)) continue;
            seenIds.add(id);
            seenSlugs.add(slug);
            cleaned.push({
              id,
              slug,
              name,
              ico: sanitizeStr(item.ico || '🔧', 8) || '🔧',
              description: sanitizeStr(item.description || '', 220),
              active: item.active !== false,
              sortOrder: Math.max(1, Math.min(999, Math.round(Number(item.sortOrder) || (cleaned.length + 1))))
            });
          }
          if (cleaned.length) {
            sdb.categories = cleaned;
            saveSrvDb(sdb);
          }
          return sendJson(res, 200, { storageMode: getStorageMode(), categories: enrichedCategoriesList() });
        }

        if (body.id) {
          const cat = sdb.categories.find(c => c.id === body.id);
          if (!cat) return sendJson(res, 404, { error: 'Category not found.' });
          if (body.name !== undefined) {
            const nm = sanitizeStr(body.name, 80);
            if (nm.length < 2) return sendJson(res, 400, { error: 'Category name must be at least 2 characters.' });
            const nextSlug = makeCategorySlug(nm);
            if (!nextSlug) return sendJson(res, 400, { error: 'Category name must include letters or numbers.' });
            if (sdb.categories.some(c => c.id !== cat.id && c.slug === nextSlug)) {
              return sendJson(res, 409, { error: 'Another service category already uses that name.' });
            }
            cat.name = nm;
            cat.slug = nextSlug;
          }
          if (body.ico !== undefined) cat.ico = sanitizeStr(body.ico || '🔧', 8) || '🔧';
          if (body.description !== undefined) cat.description = sanitizeStr(body.description, 220);
          if (body.active !== undefined) cat.active = !!body.active;
          if (body.sortOrder !== undefined) cat.sortOrder = Math.max(1, Math.min(999, Math.round(Number(body.sortOrder) || cat.sortOrder)));
          addSrvAudit(user.email, 'update_category', 'category', cat.id, `${cat.name} (active=${cat.active}, order=${cat.sortOrder})`, {});
        } else {
          const name = sanitizeStr(body.name, 80);
          if (name.length < 2) return sendJson(res, 400, { error: 'Category name is required.' });
          const slug = makeCategorySlug(name);
          if (!slug) return sendJson(res, 400, { error: 'Category name must include letters or numbers.' });
          if (sdb.categories.some(c => c.slug === slug)) {
            return sendJson(res, 409, { error: 'A service category with that name already exists.' });
          }
          const cat = {
            id: makeId('srv_cat'),
            slug,
            name,
            ico: sanitizeStr(body.ico || '🔧', 8) || '🔧',
            description: sanitizeStr(body.description || '', 220),
            active: body.active === undefined ? true : !!body.active,
            sortOrder: Math.max(1, Math.min(999, Math.round(Number(body.sortOrder) || (sdb.categories.length + 1))))
          };
          sdb.categories.push(cat);
          addSrvAudit(user.email, 'create_category', 'category', cat.id, name, {});
        }
        saveSrvDb(sdb);
        queueRemoteSyncServiceCategories(sdb.categories);
        return sendJson(res, 200, { storageMode: getStorageMode(), categories: enrichedCategoriesList() });
      }

      if (method === 'DELETE' && urlPath.startsWith('/api/services/admin/categories/')) {
        const catId = safeDecode(urlPath.slice('/api/services/admin/categories/'.length));
        const idx = sdb.categories.findIndex(c => c.id === catId);
        if (idx < 0) return sendJson(res, 404, { error: 'Category not found.' });
        const cat = sdb.categories[idx];
        const attached = sdb.services.filter(s => s.categoryId === catId).length;
        if (attached > 0) {
          return sendJson(res, 409, {
            error: `Cannot delete "${cat.name}" because ${attached} service ${attached === 1 ? 'listing uses' : 'listings use'} it. Disable it or reassign those listings first.`
          });
        }
        sdb.categories.splice(idx, 1);
        addSrvAudit(user.email, 'delete_category', 'category', cat.id, cat.name, {});
        saveSrvDb(sdb);
        queueRemoteSyncServiceCategories(sdb.categories, cat.id);
        return sendJson(res, 200, { storageMode: getStorageMode(), categories: enrichedCategoriesList() });
      }

      if (method === 'POST' && urlPath.startsWith('/api/services/admin/reports/')) {
        const rptId = safeDecode(urlPath.slice('/api/services/admin/reports/'.length));
        const rpt = sdb.reports.find(r => r.id === rptId);
        if (!rpt) return sendJson(res, 404, { error: 'Report not found.' });
        const body = await readJsonBody(req, 16 * 1024);
        const nextStatus = ['open', 'reviewing', 'resolved', 'dismissed'].includes(body.status) ? body.status : 'resolved';
        rpt.status = nextStatus;
        rpt.adminNote = sanitizeStr(body.adminNote || '', 500);
        if (['resolved', 'dismissed'].includes(nextStatus)) rpt.resolvedAt = nowIso();
        addSrvAudit(user.email, 'update_report', 'report', rpt.id, `${nextStatus}: ${rpt.adminNote}`, {});
        saveSrvDb(sdb);
        return sendJson(res, 200, { report: rpt });
      }
    }

    return sendJson(res, 404, { error: 'Services API route not found.' });
  } catch (err) {
    const code = err.statusCode || 500;
    return sendJson(res, code, { error: err.message || 'Server error.' });
  }
}

module.exports = { handleServicesApi };
