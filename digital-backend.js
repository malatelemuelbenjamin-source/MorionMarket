// MorionMarket — Digital Products Portal backend (zero-dependency Node.js module).
// Handles server-side auth verification, seller applications/verification,
// transactional listing credits (₱10/credit, ₱50/5 credits), digital product
// submissions & admin approval workflow, protected file vault & signed downloads,
// orders, reviews, reports, notifications, analytics, and audit logs.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

const ROOT = __dirname;
const { acquireStoreLock } = require('./portal-store-lock');

function resolveDataDir() {
  if (process.env.MM_DATA_DIR) return path.resolve(process.env.MM_DATA_DIR);
  if (process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME || process.env.NOW_REGION) {
    return path.resolve(os.tmpdir(), 'morionmarket_data');
  }
  const localDir = path.resolve(ROOT, '.mm_data');
  try {
    if (!fs.existsSync(localDir)) fs.mkdirSync(localDir, { recursive: true, mode: 0o700 });
    fs.accessSync(localDir, fs.constants.W_OK);
    return localDir;
  } catch (e) {
    return path.resolve(os.tmpdir(), 'morionmarket_data');
  }
}

const DATA_DIR = resolveDataDir();
const VAULT_DIR = path.resolve(DATA_DIR, 'vault');
const MEDIA_DIR = path.resolve(DATA_DIR, 'media');
const DB_FILE = path.resolve(DATA_DIR, 'digital-db.json');
const DB_BACKUP = path.resolve(DATA_DIR, 'digital-db.bak.json');
const SECRETS_FILE = path.resolve(DATA_DIR, '.mm_secrets.json');

function loadOrCreateSecrets() {
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
    if (fs.existsSync(SECRETS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(SECRETS_FILE, 'utf8'));
      if (parsed && parsed.session && parsed.download) return parsed;
    }
    const created = {
      session: crypto.randomBytes(32).toString('hex'),
      download: crypto.randomBytes(32).toString('hex')
    };
    fs.writeFileSync(SECRETS_FILE, JSON.stringify(created), { encoding: 'utf8', mode: 0o600 });
    return created;
  } catch (e) {
    return {
      session: crypto.randomBytes(32).toString('hex'),
      download: crypto.randomBytes(32).toString('hex')
    };
  }
}

const ADMIN_EMAIL = 'lemuelbenjamin.malate@gmail.com';
const ADMIN_EMAILS = ['lemuelbenjamin.malate@gmail.com', 'lemuebenjamin.malate@gmail.com'];
const DEFAULT_SUPABASE_URL = 'https://ofetqprrcpomjnrhdfga.supabase.co';
const SUPABASE_URL = (() => {
  const raw = String(process.env.SUPABASE_URL || DEFAULT_SUPABASE_URL).trim().replace(/\/+$/, '');
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' ? raw : DEFAULT_SUPABASE_URL;
  } catch (e) {
    return DEFAULT_SUPABASE_URL;
  }
})();
const SUPABASE_ANON_KEY = String(
  process.env.SUPABASE_ANON_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im9mZXRxcHJyY3BvbWpucmhkZmdhIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTY5NTk5OTQsImV4cCI6MjExMjUzNTk5NH0.ZGCYASxnlLwSgqxQSr9y9sBO06KQ9kZ1EBJAFPg7Nrc'
).trim();
const SUPABASE_SERVICE_ROLE_KEY = String(process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
const IS_EPHEMERAL_RUNTIME = !!(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME || process.env.NOW_REGION);

function deriveRuntimeSecret(purpose, baseKey) {
  return crypto.createHmac('sha256', baseKey).update('morionmarket:' + purpose + ':v1').digest('hex');
}
const _fallbackSecrets = ((!process.env.SESSION_SECRET || !process.env.DOWNLOAD_SECRET) && !SUPABASE_SERVICE_ROLE_KEY)
  ? loadOrCreateSecrets() : {};
const SESSION_SECRET = process.env.SESSION_SECRET
  || (SUPABASE_SERVICE_ROLE_KEY ? deriveRuntimeSecret('session', SUPABASE_SERVICE_ROLE_KEY) : _fallbackSecrets.session);
const DOWNLOAD_SECRET = process.env.DOWNLOAD_SECRET
  || (SUPABASE_SERVICE_ROLE_KEY ? deriveRuntimeSecret('download', SUPABASE_SERVICE_ROLE_KEY) : _fallbackSecrets.download);

/* ---------- optional Supabase server-side persistence (for Vercel / serverless) ---------- */
const REMOTE_CACHE_TTL_MS = 2000;
let remoteFlushChain = Promise.resolve();
let pendingRemoteWrites = 0;
let remoteTableReady = true;
let digitalLastHydratedAt = 0;
let digitalHydratePromise = null;

// Save safety ledger. Every remote write gets a sequence number. A response
// must not report success when the live database did not confirm the save.
let remoteWriteSeq = 0;
let remoteFailSeq = 0;
const storeReadOk = {};       // storeKey -> true only after a good remote read
const hydrateHooks = {};      // storeKey -> () => hydrate from remote (rollback)

function registerHydrateHook(storeKey, fn) {
  if (storeKey && typeof fn === 'function') hydrateHooks[storeKey] = fn;
}

function remoteWriteMark() {
  return remoteWriteSeq;
}

function markRemoteWriteFailed(seq) {
  if (Number.isFinite(seq) && seq > remoteFailSeq) remoteFailSeq = seq;
}

function markStoreRead(storeKey, ok) {
  if (storeKey) storeReadOk[storeKey] = !!ok;
}

function hasRemoteStore() {
  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) return false;
  if (SUPABASE_SERVICE_ROLE_KEY.startsWith('sb_publishable_')) return false;
  return true;
}

function getStorageMode() {
  if (hasRemoteStore() && remoteTableReady) return 'supabase';
  if (IS_EPHEMERAL_RUNTIME) return 'ephemeral';
  return 'local_disk';
}

function remoteHeaders(extra) {
  const headers = {
    apikey: SUPABASE_SERVICE_ROLE_KEY,
    'Content-Type': 'application/json',
    ...(extra || {})
  };
  if (!SUPABASE_SERVICE_ROLE_KEY.startsWith('sb_secret_')) {
    headers.Authorization = 'Bearer ' + SUPABASE_SERVICE_ROLE_KEY;
  }
  return headers;
}

// Strict remote read. It tells the caller the difference between "read failed"
// and "no snapshot exists yet", so a failed read never looks like an empty store.
async function remoteReadStoreResult(storeKey) {
  if (!hasRemoteStore()) return { ok: true, payload: null };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 7000);
  try {
    const endpoint = `${SUPABASE_URL}/rest/v1/portal_kv_store?store_key=eq.${encodeURIComponent(storeKey)}&select=payload,updated_at&limit=1`;
    const res = await fetch(endpoint, {
      method: 'GET',
      headers: remoteHeaders({ Accept: 'application/json' }),
      signal: ctrl.signal
    });
    if (!res.ok) {
      const msg = await res.text().catch(() => '');
      if (res.status === 401 || res.status === 403 || res.status === 404 || msg.includes('portal_kv_store')) {
        remoteTableReady = false;
      }
      console.warn('[MorionMarket] Remote read failed:', res.status);
      return { ok: false, error: 'HTTP ' + res.status };
    }
    remoteTableReady = true;
    const rows = await res.json();
    if (Array.isArray(rows) && rows[0] && rows[0].payload && typeof rows[0].payload === 'object') {
      return { ok: true, payload: rows[0].payload };
    }
    return { ok: true, payload: null };
  } catch (err) {
    console.warn('[MorionMarket] Remote read skipped:', err && err.message);
    return { ok: false, error: (err && err.message) || 'Read failed.' };
  } finally {
    clearTimeout(timer);
  }
}

function queueRemoteSave(storeKey, snapshotObj) {
  if (!hasRemoteStore()) return;
  const seq = ++remoteWriteSeq;
  let cloned;
  try {
    cloned = JSON.parse(JSON.stringify(snapshotObj));
  } catch (e) {
    markRemoteWriteFailed(seq);
    return;
  }
  pendingRemoteWrites += 1;
  remoteFlushChain = remoteFlushChain.then(async () => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 8000);
    try {
      // Never write a snapshot that was not read from the live store first.
      if (storeReadOk[storeKey] !== true) {
        markRemoteWriteFailed(seq);
        console.warn('[MorionMarket] Remote write blocked: snapshot not read first.');
        return;
      }
      const endpoint = `${SUPABASE_URL}/rest/v1/portal_kv_store?on_conflict=store_key`;
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: remoteHeaders({ Prefer: 'resolution=merge-duplicates,return=minimal' }),
        body: JSON.stringify([{
          store_key: storeKey,
          payload: cloned,
          updated_at: new Date().toISOString()
        }]),
        signal: ctrl.signal
      });
      if (!res.ok) {
        const msg = await res.text().catch(() => '');
        if (res.status === 401 || res.status === 403 || res.status === 404 || msg.includes('portal_kv_store')) {
          remoteTableReady = false;
        }
        markRemoteWriteFailed(seq);
        console.warn('[MorionMarket] Remote write failed:', res.status);
      } else {
        remoteTableReady = true;
      }
    } catch (err) {
      markRemoteWriteFailed(seq);
      console.warn('[MorionMarket] Remote write error:', err && err.message);
    } finally {
      clearTimeout(timer);
      pendingRemoteWrites = Math.max(0, pendingRemoteWrites - 1);
      if (remoteFailSeq >= seq) {
        // Roll back the unsaved change: reload the live snapshot so the
        // phantom post is removed from memory and cannot be saved later.
        try {
          const hook = hydrateHooks[storeKey];
          if (hook) Promise.resolve().then(() => hook(true)).catch(() => {});
        } catch (e) { /* ignore */ }
      }
    }
  });
}

function queueRemoteSyncServiceCategories(categories, deletedId) {
  if (!hasRemoteStore() || !Array.isArray(categories)) return;
  const rows = categories.map(c => ({
    id: String(c.id || ''),
    slug: String(c.slug || ''),
    name: String(c.name || ''),
    ico: String(c.ico || '🔧'),
    description: String(c.description || ''),
    active: c.active !== false,
    sort_order: Math.max(1, Math.round(Number(c.sortOrder) || 99))
  })).filter(r => r.id && r.slug && r.name);
  pendingRemoteWrites += 1;
  remoteFlushChain = remoteFlushChain.then(async () => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 6000);
    try {
      if (rows.length) {
        await fetch(`${SUPABASE_URL}/rest/v1/service_categories?on_conflict=id`, {
          method: 'POST',
          headers: remoteHeaders({ Prefer: 'resolution=merge-duplicates,return=minimal' }),
          body: JSON.stringify(rows),
          signal: ctrl.signal
        });
      }
      if (deletedId) {
        await fetch(`${SUPABASE_URL}/rest/v1/service_categories?id=eq.${encodeURIComponent(deletedId)}`, {
          method: 'DELETE',
          headers: remoteHeaders({ Prefer: 'return=minimal' }),
          signal: ctrl.signal
        });
      }
    } catch (err) {
      // Relational mirror is best-effort; portal_kv_store remains the primary full snapshot.
    } finally {
      clearTimeout(timer);
      pendingRemoteWrites = Math.max(0, pendingRemoteWrites - 1);
    }
  });
}

/* ---------- persistent file storage (Supabase Storage) ---------- */
// Uploaded images and documents live in Supabase Storage so they survive a
// server restart or redeploy. The local disk copy is only a fast cache.
const PORTAL_STORAGE_BUCKETS = { media: 'portal-media', vault: 'portal-vault' };
const bucketReady = { 'portal-media': false, 'portal-vault': false };

async function ensureStorageBucket(bucket, isPublic) {
  if (bucketReady[bucket]) return true;
  try {
    const head = await fetch(`${SUPABASE_URL}/storage/v1/bucket/${encodeURIComponent(bucket)}`, {
      headers: remoteHeaders()
    });
    if (head.ok) { bucketReady[bucket] = true; return true; }
    const created = await fetch(`${SUPABASE_URL}/storage/v1/bucket`, {
      method: 'POST',
      headers: remoteHeaders({ Accept: 'application/json' }),
      body: JSON.stringify({ id: bucket, name: bucket, public: !!isPublic })
    });
    if (created.ok || created.status === 409) { bucketReady[bucket] = true; return true; }
    return false;
  } catch (e) {
    return false;
  }
}

function queueStorageUpload(kind, key, buf) {
  if (!hasRemoteStore() || !key || !buf || !buf.length) return;
  const bucket = PORTAL_STORAGE_BUCKETS[kind];
  const isPublic = kind === 'media';
  if (!bucket) return;
  const seq = ++remoteWriteSeq;
  pendingRemoteWrites += 1;
  remoteFlushChain = remoteFlushChain.then(async () => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 15000);
    try {
      await ensureStorageBucket(bucket, isPublic);
      const target = `${SUPABASE_URL}/storage/v1/object/${bucket}/${encodeURIComponent(key)}`;
      const headers = remoteHeaders({ 'Content-Type': 'application/octet-stream', 'x-upsert': 'true' });
      let res = await fetch(target, { method: 'POST', headers, body: buf, signal: ctrl.signal });
      if (res.status === 404) {
        bucketReady[bucket] = false;
        await ensureStorageBucket(bucket, isPublic);
        res = await fetch(target, { method: 'POST', headers, body: buf, signal: ctrl.signal });
      }
      if (!res.ok) {
        markRemoteWriteFailed(seq);
        console.warn('[MorionMarket] Storage upload failed:', bucket, res.status);
      }
    } catch (err) {
      markRemoteWriteFailed(seq);
      console.warn('[MorionMarket] Storage upload error:', err && err.message);
    } finally {
      clearTimeout(timer);
      pendingRemoteWrites = Math.max(0, pendingRemoteWrites - 1);
    }
  });
}

function queueStorageDelete(kind, key) {
  if (!hasRemoteStore() || !key) return;
  const bucket = PORTAL_STORAGE_BUCKETS[kind];
  if (!bucket) return;
  pendingRemoteWrites += 1;
  remoteFlushChain = remoteFlushChain.then(async () => {
    try {
      await ensureStorageBucket(bucket, kind === 'media');
      await fetch(`${SUPABASE_URL}/storage/v1/object/${bucket}/${encodeURIComponent(key)}`, {
        method: 'DELETE',
        headers: remoteHeaders()
      });
    } catch (e) { /* best effort */ }
    finally { pendingRemoteWrites = Math.max(0, pendingRemoteWrites - 1); }
  });
}

async function fetchStoredObject(kind, key) {
  if (!hasRemoteStore() || !key) return null;
  const bucket = PORTAL_STORAGE_BUCKETS[kind];
  if (!bucket) return null;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 10000);
  try {
    const res = await fetch(`${SUPABASE_URL}/storage/v1/object/${bucket}/${encodeURIComponent(key)}`, {
      headers: remoteHeaders(),
      signal: ctrl.signal
    });
    if (!res.ok) return null;
    return Buffer.from(await res.arrayBuffer());
  } catch (e) {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function isSafeUploadKey(key) {
  const k = String(key || '');
  return /^[a-zA-Z0-9._-]{8,140}$/.test(k) && !k.includes('..') && path.basename(k) === k;
}

function makeUploadKey(scope, ext) {
  const conf = UPLOAD_SCOPES[scope];
  if (!conf) return '';
  const id = crypto.randomUUID();
  if (conf.kind === 'media') return id + ext;
  return (conf.keyPrefix || '') + id + (conf.keyExt || ext);
}

// Ask Supabase Storage for a short-lived signed upload URL for one exact key.
async function createSignedUploadUrl(bucket, key) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 9000);
  try {
    const res = await fetch(`${SUPABASE_URL}/storage/v1/object/upload/sign/${bucket}/${encodeURIComponent(key)}`, {
      method: 'POST',
      headers: remoteHeaders({ Accept: 'application/json' }),
      body: JSON.stringify({ expiresIn: 600 }),
      signal: ctrl.signal
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data || !data.url) return null;
    const rawUrl = String(data.url);
    // Supabase returns a relative path like /object/upload/sign/... (storage client base is /storage/v1).
    const uploadUrl = /^https?:\/\//i.test(rawUrl)
      ? rawUrl
      : `${SUPABASE_URL}/storage/v1${rawUrl.startsWith('/') ? '' : '/'}${rawUrl}`;
    return { uploadUrl };
  } catch (e) {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// Read a file the browser uploaded directly to Storage and check it exists.
async function fetchUploadedBuffer(kind, uploadKey) {
  const key = path.basename(String(uploadKey || ''));
  if (!isSafeUploadKey(key)) {
    throw Object.assign(new Error('Invalid upload reference. Upload the file again.'), { statusCode: 400 });
  }
  const buf = await fetchStoredObject(kind, key);
  if (!buf || !buf.length) {
    throw Object.assign(new Error('Uploaded file was not found. Upload it again.'), { statusCode: 400 });
  }
  return buf;
}

function cacheLocalFile(dir, key, buf) {
  try {
    ensureDirs();
    const target = path.resolve(dir, key);
    if (key && target.startsWith(dir + path.sep)) fs.writeFileSync(target, buf, { mode: 0o600 });
  } catch (e) { /* cache only */ }
}

async function readUploadedMediaImage(uploadKey) {
  const key = path.basename(String(uploadKey || ''));
  const ext = path.extname(key).toLowerCase();
  if (!isSafeUploadKey(key) || !['.jpg', '.jpeg', '.png', '.webp'].includes(ext)) {
    throw Object.assign(new Error('Invalid image upload.'), { statusCode: 400 });
  }
  const buf = await fetchUploadedBuffer('media', key);
  if (buf.length > MAX_IMAGE_FILE_BYTES) {
    throw Object.assign(new Error('Image exceeds the 5 MB limit.'), { statusCode: 400 });
  }
  const errMsg = validateSafeBuffer(buf, ext);
  if (errMsg && ext !== '.webp') throw Object.assign(new Error(errMsg), { statusCode: 400 });
  cacheLocalFile(MEDIA_DIR, key, buf);
  return '/api/digital/media/' + encodeURIComponent(key);
}

async function readUploadedProductFile(uploadKey, fileName) {
  const key = path.basename(String(uploadKey || ''));
  const cleanName = path.basename(sanitizeStr(fileName, 160)).replace(/[^a-zA-Z0-9._ -]/g, '_');
  const ext = path.extname(cleanName).toLowerCase();
  if (!cleanName || !ext) throw Object.assign(new Error('File name with a valid extension is required.'), { statusCode: 400 });
  if (BLOCKED_EXTS.has(ext) || !ALLOWED_PRODUCT_EXTS.has(ext)) {
    throw Object.assign(new Error('File type "' + ext + '" is not permitted.'), { statusCode: 400 });
  }
  if (!isSafeUploadKey(key)) {
    throw Object.assign(new Error('Invalid upload reference. Upload the file again.'), { statusCode: 400 });
  }
  const buf = await fetchUploadedBuffer('vault', key);
  if (buf.length > MAX_PRODUCT_FILE_BYTES) {
    throw Object.assign(new Error('File exceeds the 25 MB limit.'), { statusCode: 400 });
  }
  const errMsg = validateSafeBuffer(buf, ext);
  if (errMsg) throw Object.assign(new Error(errMsg), { statusCode: 400 });
  cacheLocalFile(VAULT_DIR, key, buf);
  return {
    storageKey: key,
    fileName: cleanName,
    fileFormat: ext.slice(1).toUpperCase(),
    fileSizeBytes: buf.length,
    sha256: crypto.createHash('sha256').update(buf).digest('hex')
  };
}

async function flushRemoteSaves() {
  if (pendingRemoteWrites > 0) {
    try { await remoteFlushChain; } catch (e) { /* logged above */ }
  }
}

const MAX_PRODUCT_FILE_BYTES = 25 * 1024 * 1024; // 25 MB
const MAX_IMAGE_FILE_BYTES = 5 * 1024 * 1024;    // 5 MB
const MAX_PREVIEW_IMAGES = 8;                    // Up to 8 mockups / product photos
const DOWNLOAD_TOKEN_TTL_MS = 5 * 60 * 1000;     // 5 minutes

const CREDIT_PACKAGES = [
  { credits: 1, price: 10, label: '1 Listing Credit (₱10)' },
  { credits: 5, price: 50, label: '5 Listing Credits (₱50)' },
  { credits: 10, price: 100, label: '10 Listing Credits (₱100)' },
  { credits: 20, price: 200, label: '20 Listing Credits (₱200)' },
  { credits: 50, price: 500, label: '50 Listing Credits (₱500)' }
];

const DEFAULT_CATEGORIES = [
  { id: 'dp_cat_sheets', slug: 'excel-sheets', name: 'Excel and Google Sheets Templates', ico: '📊', active: true, sortOrder: 1 },
  { id: 'dp_cat_canva', slug: 'canva-templates', name: 'Canva Templates', ico: '🎨', active: true, sortOrder: 2 },
  { id: 'dp_cat_ebooks', slug: 'ebooks-pdf', name: 'eBooks and PDF Guides', ico: '📘', active: true, sortOrder: 3 },
  { id: 'dp_cat_business', slug: 'business-systems', name: 'Business Systems', ico: '🗂️', active: true, sortOrder: 4 },
  { id: 'dp_cat_web', slug: 'website-templates', name: 'Website Templates', ico: '🌐', active: true, sortOrder: 5 },
  { id: 'dp_cat_graphics', slug: 'graphic-design', name: 'Graphic Design Assets', ico: '🖼️', active: true, sortOrder: 6 },
  { id: 'dp_cat_ai', slug: 'ai-prompts', name: 'AI Prompts', ico: '✨', active: true, sortOrder: 7 },
  { id: 'dp_cat_edu', slug: 'educational-resources', name: 'Educational Resources', ico: '🎓', active: true, sortOrder: 8 },
  { id: 'dp_cat_courses', slug: 'online-courses', name: 'Online Courses', ico: '🎬', active: true, sortOrder: 9 },
  { id: 'dp_cat_dev', slug: 'programming-resources', name: 'Programming Resources', ico: '💻', active: true, sortOrder: 10 },
  { id: 'dp_cat_planners', slug: 'digital-planners', name: 'Digital Planners', ico: '📅', active: true, sortOrder: 11 },
  { id: 'dp_cat_marketing', slug: 'marketing-materials', name: 'Marketing Materials', ico: '📣', active: true, sortOrder: 12 },
  { id: 'dp_cat_other', slug: 'other-digital', name: 'Other Digital Products', ico: '📦', active: true, sortOrder: 13 }
];

const ALLOWED_PRODUCT_EXTS = new Set([
  '.pdf', '.zip', '.xlsx', '.xls', '.csv', '.docx', '.doc', '.pptx', '.ppt',
  '.txt', '.md', '.json', '.png', '.jpg', '.jpeg', '.webp', '.psd', '.ai',
  '.fig', '.mp3', '.wav', '.mp4', '.epub'
]);

const BLOCKED_EXTS = new Set([
  '.exe', '.bat', '.cmd', '.msi', '.sh', '.bash', '.ps1', '.vbs', '.js',
  '.mjs', '.cjs', '.php', '.jsp', '.asp', '.aspx', '.html', '.htm', '.svg',
  '.dll', '.scr', '.com', '.pif', '.jar', '.apk', '.ipa', '.dmg'
]);

const ALLOWED_IMAGE_MIMES = new Map([
  ['image/jpeg', '.jpg'],
  ['image/jpg', '.jpg'],
  ['image/png', '.png'],
  ['image/webp', '.webp']
]);

// Scopes for direct browser -> Supabase Storage uploads. The browser asks for
// a signed upload URL, puts the file straight into Storage, then sends only
// the small upload key with the post. Max sizes match the normal validators.
const UPLOAD_SCOPES = {
  'media-image': { kind: 'media', maxBytes: MAX_IMAGE_FILE_BYTES, exts: ['.jpg', '.jpeg', '.png', '.webp'] },
  'digital-product-file': { kind: 'vault', maxBytes: MAX_PRODUCT_FILE_BYTES, exts: Array.from(ALLOWED_PRODUCT_EXTS), keyExt: '.dat' },
  'service-doc': { kind: 'vault', maxBytes: 10 * 1024 * 1024, exts: ['.pdf', '.jpg', '.jpeg', '.png', '.webp', '.docx'], keyPrefix: 'srvdoc_', keyExt: '.dat' },
  'job-cv': { kind: 'vault', maxBytes: 10 * 1024 * 1024, exts: ['.pdf', '.doc', '.docx', '.jpg', '.jpeg', '.png'], keyPrefix: 'cv_' }
};

const REVIEW_CHECKLIST_ITEMS = [
  { key: 'quality', label: 'Product quality' },
  { key: 'description', label: 'Description accuracy' },
  { key: 'fileAccess', label: 'File accessibility' },
  { key: 'ownership', label: 'Product ownership' },
  { key: 'copyright', label: 'Copyright compliance' },
  { key: 'category', label: 'Product category accuracy' },
  { key: 'media', label: 'Thumbnail and preview quality' },
  { key: 'safety', label: 'Product safety' },
  { key: 'noMisleading', label: 'No misleading claims' },
  { key: 'noDuplicate', label: 'No duplicate listings' }
];

/* ---------- storage bootstrap & persistence ---------- */
function ensureDirs() {
  for (const dir of [DATA_DIR, VAULT_DIR, MEDIA_DIR]) {
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  }
}

function emptyDb() {
  return {
    version: 1,
    adminCredential: null, // { salt, hash, claimedAt }
    users: {},             // email -> { email, name, salt, hash, createdAt }
    categories: DEFAULT_CATEGORIES.map(c => ({ ...c })),
    sellers: [],           // Seller applications + profiles
    creditAccounts: {},    // sellerId -> { sellerId, email, available, reserved, used, totalGranted, updatedAt }
    creditTransactions: [],
    creditRequests: [],
    products: [],
    reviews: [],
    orders: [],
    downloadAccess: [],
    downloadLogs: [],
    reports: [],
    notifications: [],
    auditLogs: []
  };
}

function loadDb() {
  ensureDirs();
  try {
    if (fs.existsSync(DB_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
      const base = emptyDb();
      return {
        ...base,
        ...parsed,
        categories: Array.isArray(parsed.categories) && parsed.categories.length ? parsed.categories : base.categories,
        creditAccounts: parsed.creditAccounts || {},
        creditRequests: Array.isArray(parsed.creditRequests) ? parsed.creditRequests : [],
        users: parsed.users || {}
      };
    }
  } catch (err) {
    console.warn('[MorionMarket Digital] Primary DB read failed, checking backup:', err.message);
    try {
      if (fs.existsSync(DB_BACKUP)) {
        const parsed = JSON.parse(fs.readFileSync(DB_BACKUP, 'utf8'));
        return { ...emptyDb(), ...parsed };
      }
    } catch (e2) { /* ignore */ }
  }
  const fresh = emptyDb();
  // Seed only the local disk cache. Never queue a remote save here: on a
  // cold serverless instance the remote snapshot has not been loaded yet,
  // so saving now would overwrite live portal data with an empty database.
  try { writeDbDiskOnly(fresh); } catch (e) { /* ignore */ }
  return fresh;
}

function writeDbDiskOnly(dbObj) {
  ensureDirs();
  const payload = JSON.stringify(dbObj, null, 2);
  const tmp = DB_FILE + '.tmp.' + process.pid;
  fs.writeFileSync(tmp, payload, { encoding: 'utf8', mode: 0o600 });
  if (fs.existsSync(DB_FILE)) {
    try { fs.copyFileSync(DB_FILE, DB_BACKUP); } catch (e) { /* ignore */ }
  }
  fs.renameSync(tmp, DB_FILE);
}

function saveDb(dbObj) {
  writeDbDiskOnly(dbObj);
  queueRemoteSave('digital_db', dbObj);
}

const db = loadDb();

async function ensureDigitalHydrated(force) {
  if (!hasRemoteStore()) return { ok: true };
  const now = Date.now();
  if (!force && digitalLastHydratedAt && (now - digitalLastHydratedAt) < REMOTE_CACHE_TTL_MS) return { ok: true };
  if (digitalHydratePromise) return digitalHydratePromise;
  digitalHydratePromise = (async () => {
    const read = await remoteReadStoreResult('digital_db');
    if (!read.ok) {
      storeReadOk.digital_db = false;
      digitalLastHydratedAt = 0;
      return { ok: false, error: read.error || 'Remote snapshot could not be read.' };
    }
    const remote = read.payload;
    if (remote) {
      const base = emptyDb();
      const merged = {
        ...base,
        ...remote,
        categories: Array.isArray(remote.categories) && remote.categories.length ? remote.categories : base.categories,
        creditAccounts: remote.creditAccounts || {},
        creditRequests: Array.isArray(remote.creditRequests) ? remote.creditRequests : [],
        users: remote.users || {}
      };
      Object.assign(db, merged);
      try { writeDbDiskOnly(db); } catch (e) { /* ignore */ }
    }
    storeReadOk.digital_db = true;
    digitalLastHydratedAt = Date.now();
    return { ok: true };
  })().finally(() => {
    digitalHydratePromise = null;
  });
  return digitalHydratePromise;
}

registerHydrateHook('digital_db', () => ensureDigitalHydrated(true));

/* ---------- helpers & security primitives ---------- */
const nowIso = () => new Date().toISOString();
const todayDate = () => new Date().toISOString().slice(0, 10);
const normEmail = e => String(e || '').trim().toLowerCase();
const isAdminEmail = e => ADMIN_EMAILS.includes(normEmail(e));
const makeId = prefix => prefix + '_' + crypto.randomBytes(6).toString('hex');

function sanitizeStr(val, max = 500) {
  return String(val == null ? '' : val).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim().slice(0, max);
}

function safeDecode(val) {
  const s = String(val == null ? '' : val);
  try {
    return decodeURIComponent(s);
  } catch (e) {
    return s;
  }
}

function hashPassword(password, salt) {
  const s = salt || crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(password), s, 64).toString('hex');
  return { salt: s, hash };
}

function verifyPassword(password, salt, expectedHash) {
  if (!salt || !expectedHash) return false;
  const computed = crypto.scryptSync(String(password), salt, 64);
  const expected = Buffer.from(expectedHash, 'hex');
  if (computed.length !== expected.length) return false;
  return crypto.timingSafeEqual(computed, expected);
}

function signToken(payload, secret, ttlMs) {
  const data = { ...payload, iat: Date.now(), exp: Date.now() + ttlMs };
  const body = Buffer.from(JSON.stringify(data)).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(body).digest('base64url');
  return body + '.' + sig;
}

function verifyToken(token, secret) {
  if (!token || typeof token !== 'string') return null;
  const dot = token.indexOf('.');
  if (dot <= 0) return null;
  const body = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const expected = crypto.createHmac('sha256', secret).update(body).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (!parsed || typeof parsed.exp !== 'number' || parsed.exp < Date.now()) return null;
    return parsed;
  } catch (e) {
    return null;
  }
}

/* ---------- sliding-window rate limiter ---------- */
const rateBuckets = new Map();
function checkRateLimit(key, maxHits, windowMs) {
  const now = Date.now();
  const list = (rateBuckets.get(key) || []).filter(t => now - t < windowMs);
  if (list.length >= maxHits) return false;
  list.push(now);
  rateBuckets.set(key, list);
  if (rateBuckets.size > 5000) {
    for (const [k, v] of rateBuckets.entries()) {
      if (!v.length || now - v[v.length - 1] > windowMs) rateBuckets.delete(k);
    }
  }
  return true;
}

function clientIp(req) {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) return fwd.split(',')[0].trim();
  return req.socket?.remoteAddress || 'unknown';
}

function forwardedClientIp(req) {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) return fwd.split(',')[0].trim();
  return '';
}

// Live requests carry the client IP in x-forwarded-for, so auth attempts are limited per IP.
// A local reverse proxy such as the preview proxy sends no such header, and every visitor
// then shares one socket IP. For those requests, limit auth attempts per account instead.
function localAuthKey(scope, account) {
  const who = String(account || '').trim().toLowerCase().slice(0, 160) || 'unknown';
  return 'auth_local:' + scope + ':' + who;
}

// Reads the email claim from a Supabase access token only to pick a rate-limit bucket.
// The token signature is still verified later by verifySupabaseJwt.
function jwtEmailHint(token) {
  try {
    const part = String(token || '').split('.')[1];
    if (!part) return '';
    const json = Buffer.from(part.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
    const payload = JSON.parse(json);
    return typeof payload.email === 'string' ? normEmail(payload.email) : '';
  } catch (e) {
    return '';
  }
}

// Reads the account email from a request only to pick a rate-limit bucket.
// The local cookie uses the signed session token. A Supabase token is decoded as a hint.
function requestAccountHint(req) {
  const local = getSessionUser(req);
  if (local && local.email) return local.email;
  const auth = String(req.headers.authorization || '').trim();
  const bearer = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  const supaHdr = String(req.headers['x-supabase-auth'] || '').trim();
  return jwtEmailHint(bearer) || jwtEmailHint(supaHdr) || 'anon';
}

// Chooses a rate-limit bucket per client. Live requests carry the client IP in
// x-forwarded-for, so they keep per-IP buckets. A local reverse proxy such as the
// preview proxy sends no such header and every visitor shares one socket IP.
// For those requests, use the account email so each signed-in user has their own bucket.
function clientRateKey(req, scope, sep) {
  const fwdIp = forwardedClientIp(req);
  if (fwdIp) return scope + sep + fwdIp;
  return scope + '_local' + sep + requestAccountHint(req);
}

/* ---------- request body & cookie parsing ---------- */
function readJsonBody(req, maxBytes = 38 * 1024 * 1024) {
  // Support serverless runtimes that pre-parse req.body before invoking the handler.
  if (req.body !== undefined && req.body !== null) {
    if (typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
      const size = Buffer.byteLength(JSON.stringify(req.body), 'utf8');
      if (size > maxBytes) {
        return Promise.reject(Object.assign(new Error('Request payload too large.'), { statusCode: 413 }));
      }
      return Promise.resolve(req.body);
    }
    const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.from(String(req.body), 'utf8');
    if (raw.length > maxBytes) {
      return Promise.reject(Object.assign(new Error('Request payload too large.'), { statusCode: 413 }));
    }
    if (!raw.length) return Promise.resolve({});
    try {
      return Promise.resolve(JSON.parse(raw.toString('utf8')));
    } catch (e) {
      return Promise.reject(Object.assign(new Error('Invalid JSON payload.'), { statusCode: 400 }));
    }
  }
  return new Promise((resolve, reject) => {
    let total = 0;
    const chunks = [];
    req.on('data', chunk => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(Object.assign(new Error('Request payload too large.'), { statusCode: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch (e) {
        reject(Object.assign(new Error('Invalid JSON payload.'), { statusCode: 400 }));
      }
    });
    req.on('error', err => reject(err));
  });
}

function parseCookies(req) {
  const out = {};
  const raw = req.headers.cookie || '';
  raw.split(';').forEach(part => {
    const idx = part.indexOf('=');
    if (idx > 0) {
      const k = part.slice(0, idx).trim();
      const v = part.slice(idx + 1).trim();
      try { out[k] = decodeURIComponent(v); } catch (e) { out[k] = v; }
    }
  });
  return out;
}

function isHttpsRequest(req) {
  return req.headers['x-forwarded-proto'] === 'https' || !!req.socket?.encrypted;
}

function setSessionCookie(req, res, token) {
  const attrs = ['mm_dig_sess=' + encodeURIComponent(token), 'Path=/', 'HttpOnly', 'Max-Age=' + (7 * 86400)];
  if (isHttpsRequest(req)) {
    attrs.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    attrs.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', attrs.join('; '));
}

function clearSessionCookie(req, res) {
  const attrs = ['mm_dig_sess=', 'Path=/', 'HttpOnly', 'Max-Age=0'];
  if (isHttpsRequest(req)) {
    attrs.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    attrs.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', attrs.join('; '));
}

function sendJson(res, status, data, extraHeaders) {
  const okBody = JSON.stringify(data);
  const writeFailed = () => !!(res._mmTrackWrites && hasRemoteStore() && remoteFailSeq > (Number(res._mmWriteMark) || 0));
  const finish = () => {
    if (res.writableEnded) return;
    const failed = writeFailed();
    const outStatus = failed ? 503 : status;
    const outBody = failed
      ? JSON.stringify({ error: 'Hindi naka-save sa live database. Hindi sigurado ang pag-save. Subukan ulit.', saved: false })
      : okBody;
    const headers = {
      'Content-Type': 'application/json; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-store'
    };
    if (!failed && extraHeaders) Object.assign(headers, extraHeaders);
    res.writeHead(outStatus, headers);
    res.end(outBody);
  };
  if (pendingRemoteWrites > 0) {
    return flushRemoteSaves().then(finish);
  }
  finish();
}

function verifyMutationOrigin(req) {
  // Enforce CSRF protection on cookie-authenticated or browser mutations.
  const hasCookie = !!(req.headers.cookie && req.headers.cookie.includes('mm_dig_sess='));
  const hasBearer = !!(req.headers.authorization && req.headers.authorization.startsWith('Bearer '));
  if (hasBearer && !hasCookie) return true;
  // The browser marks requests that start on our own page. A reverse proxy can
  // rewrite Host, so Origin and Host may differ on a valid same-origin call.
  const fetchSite = String(req.headers['sec-fetch-site'] || '').toLowerCase();
  if (fetchSite === 'same-origin' || fetchSite === 'none') return true;
  // A custom header needs a CORS preflight from another site, and this API has no CORS.
  if (req.headers['x-requested-with'] === 'MorionMarket') return true;
  const origin = req.headers.origin;
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  if (origin && host) {
    try {
      if (new URL(origin).host !== host) return false;
    } catch (e) {
      return false;
    }
  }
  if (!origin || !host) return !hasCookie;
  return true;
}

function getSessionUser(req) {
  const auth = req.headers.authorization || '';
  let token = '';
  if (auth.startsWith('Bearer ')) token = auth.slice(7).trim();
  if (!token) {
    const cookies = parseCookies(req);
    token = cookies.mm_dig_sess || '';
  }
  const payload = verifyToken(token, SESSION_SECRET);
  if (!payload || !payload.email) return null;
  const email = normEmail(payload.email);
  return {
    email,
    name: payload.name || email.split('@')[0],
    isAdmin: isAdminEmail(email),
    authMode: payload.authMode || 'local'
  };
}

async function verifySupabaseJwt(accessToken) {
  if (!accessToken || typeof accessToken !== 'string') return null;
  const res = await fetch(SUPABASE_URL + '/auth/v1/user', {
    headers: {
      apikey: SUPABASE_ANON_KEY,
      Authorization: 'Bearer ' + accessToken
    }
  });
  if (!res.ok) return null;
  const user = await res.json();
  if (!user || !user.email) return null;
  return {
    email: normEmail(user.email),
    name: sanitizeStr((user.user_metadata && user.user_metadata.name) || user.email.split('@')[0], 120)
  };
}

async function resolveSessionUser(req, res) {
  const local = getSessionUser(req);
  const supaHdr = String(req.headers['x-supabase-auth'] || '').trim();
  const auth = String(req.headers.authorization || '').trim();
  const bearer = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';

  if (local && (local.isAdmin || !supaHdr || (bearer && bearer.split('.').length === 2))) return local;

  const candidate = supaHdr || (bearer.split('.').length === 3 ? bearer : '');
  if (!candidate) return local || null;

  try {
    const verified = await verifySupabaseJwt(candidate);
    if (!verified || !verified.email) return local || null;
    if (res && !res.headersSent) {
      const fresh = signToken({ email: verified.email, name: verified.name, authMode: 'supabase' }, SESSION_SECRET, 7 * 86400 * 1000);
      setSessionCookie(req, res, fresh);
    }
    return {
      email: verified.email,
      name: verified.name,
      isAdmin: isAdminEmail(verified.email),
      authMode: 'supabase'
    };
  } catch (e) {
    return local || null;
  }
}

/* ---------- file validation, malware scan & safe vault ---------- */
function decodeBase64Payload(dataUrlOrBase64) {
  const raw = String(dataUrlOrBase64 || '');
  let mime = '';
  let b64 = raw;
  const m = raw.match(/^data:([^;]+);base64,(.+)$/i);
  if (m) {
    mime = m[1].toLowerCase();
    b64 = m[2];
  }
  const buf = Buffer.from(b64, 'base64');
  return { mime, buf };
}

function validateSafeBuffer(buf, ext) {
  if (!buf || !buf.length) return 'Uploaded file is empty.';
  // Block Windows PE (MZ), ELF, Mach-O binaries regardless of extension.
  if (buf.length >= 2 && buf[0] === 0x4D && buf[1] === 0x5A) {
    return 'Executable binary files are blocked for security.';
  }
  if (buf.length >= 4 && buf[0] === 0x7F && buf[1] === 0x45 && buf[2] === 0x4C && buf[3] === 0x46) {
    return 'Executable ELF binaries are blocked for security.';
  }
  // Verify magic bytes for key formats.
  if (ext === '.pdf' && buf.slice(0, 5).toString('ascii') !== '%PDF-') {
    return 'Invalid PDF file signature.';
  }
  if ((ext === '.zip' || ext === '.xlsx' || ext === '.docx' || ext === '.pptx' || ext === '.epub') &&
      !(buf[0] === 0x50 && buf[1] === 0x4B)) {
    return 'Invalid archive/document signature for ' + ext + ' file.';
  }
  if (ext === '.png' && !(buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4E && buf[3] === 0x47)) {
    return 'Invalid PNG file signature.';
  }
  if ((ext === '.jpg' || ext === '.jpeg') && !(buf[0] === 0xFF && buf[1] === 0xD8 && buf[2] === 0xFF)) {
    return 'Invalid JPEG file signature.';
  }
  // Scan text-like files for embedded script / shell payloads.
  if (['.txt', '.md', '.csv', '.json'].includes(ext)) {
    const sample = buf.slice(0, 65536).toString('utf8').toLowerCase();
    if (/<script[\s>]|javascript:|onerror\s*=|onload\s*=|<\?php/i.test(sample)) {
      return 'Potentially unsafe script content detected in file.';
    }
  }
  return null;
}

function storeVaultFile(fileName, dataPayload) {
  const cleanName = path.basename(sanitizeStr(fileName, 160)).replace(/[^a-zA-Z0-9._ -]/g, '_');
  const ext = path.extname(cleanName).toLowerCase();
  if (!cleanName || !ext) throw Object.assign(new Error('File name with a valid extension is required.'), { statusCode: 400 });
  if (BLOCKED_EXTS.has(ext) || !ALLOWED_PRODUCT_EXTS.has(ext)) {
    throw Object.assign(new Error('File type "' + ext + '" is not permitted.'), { statusCode: 400 });
  }
  const { buf } = decodeBase64Payload(dataPayload);
  if (buf.length > MAX_PRODUCT_FILE_BYTES) {
    throw Object.assign(new Error('File exceeds the 25 MB limit.'), { statusCode: 400 });
  }
  const errMsg = validateSafeBuffer(buf, ext);
  if (errMsg) throw Object.assign(new Error(errMsg), { statusCode: 400 });

  const storageKey = crypto.randomUUID() + '.dat';
  const target = path.resolve(VAULT_DIR, storageKey);
  if (!target.startsWith(VAULT_DIR + path.sep)) {
    throw Object.assign(new Error('Invalid storage path.'), { statusCode: 400 });
  }
  fs.writeFileSync(target, buf, { mode: 0o600 });
  queueStorageUpload('vault', storageKey, buf);
  const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
  return {
    storageKey,
    fileName: cleanName,
    fileFormat: ext.slice(1).toUpperCase(),
    fileSizeBytes: buf.length,
    sha256
  };
}

function storeMediaImage(fileName, dataPayload) {
  const { mime, buf } = decodeBase64Payload(dataPayload);
  if (!buf.length) throw Object.assign(new Error('Empty image.'), { statusCode: 400 });
  if (buf.length > MAX_IMAGE_FILE_BYTES) {
    throw Object.assign(new Error('Image exceeds the 5 MB limit.'), { statusCode: 400 });
  }
  let ext = ALLOWED_IMAGE_MIMES.get(mime);
  if (!ext) {
    const rawExt = path.extname(String(fileName || '')).toLowerCase();
    if (['.jpg', '.jpeg'].includes(rawExt)) ext = '.jpg';
    else if (rawExt === '.png') ext = '.png';
    else if (rawExt === '.webp') ext = '.webp';
  }
  if (!ext) throw Object.assign(new Error('Only JPG, PNG, and WEBP images are allowed.'), { statusCode: 400 });
  const errMsg = validateSafeBuffer(buf, ext);
  if (errMsg && ext !== '.webp') throw Object.assign(new Error(errMsg), { statusCode: 400 });

  const mediaId = crypto.randomUUID() + ext;
  const target = path.resolve(MEDIA_DIR, mediaId);
  if (!target.startsWith(MEDIA_DIR + path.sep)) {
    throw Object.assign(new Error('Invalid media path.'), { statusCode: 400 });
  }
  fs.writeFileSync(target, buf, { mode: 0o600 });
  queueStorageUpload('media', mediaId, buf);
  return '/api/digital/media/' + encodeURIComponent(mediaId);
}

function deleteVaultFile(storageKey) {
  if (!storageKey) return;
  const safeKey = path.basename(String(storageKey));
  const target = path.resolve(VAULT_DIR, safeKey);
  if (target.startsWith(VAULT_DIR + path.sep) && fs.existsSync(target)) {
    try { fs.unlinkSync(target); } catch (e) { /* ignore */ }
  }
  queueStorageDelete('vault', safeKey);
}

/* ---------- audit, notifications & credit ledger ---------- */
function addAudit(actorEmail, action, targetType, targetId, reason, meta) {
  db.auditLogs.unshift({
    id: makeId('aud'),
    actorEmail: normEmail(actorEmail),
    action: sanitizeStr(action, 80),
    targetType: sanitizeStr(targetType, 60),
    targetId: sanitizeStr(targetId, 80),
    reason: sanitizeStr(reason, 400),
    meta: meta || {},
    createdAt: nowIso()
  });
  if (db.auditLogs.length > 2000) db.auditLogs.length = 2000;
}

function addNotification(recipientEmail, audience, type, title, message, refType, refId, dedupeKey) {
  const email = normEmail(recipientEmail);
  if (dedupeKey && db.notifications.some(n => n.dedupeKey === dedupeKey && n.recipientEmail === email)) {
    return;
  }
  db.notifications.unshift({
    id: makeId('ntf'),
    recipientEmail: email,
    audience: audience || 'user', // 'user' | 'seller' | 'admin'
    type: sanitizeStr(type, 80),
    title: sanitizeStr(title, 140),
    message: sanitizeStr(message, 500),
    refType: sanitizeStr(refType, 60),
    refId: sanitizeStr(refId, 80),
    dedupeKey: dedupeKey || '',
    read: false,
    createdAt: nowIso()
  });
  if (db.notifications.length > 3000) db.notifications.length = 3000;
}

function ensureCreditAccount(seller) {
  if (!db.creditAccounts[seller.id]) {
    db.creditAccounts[seller.id] = {
      sellerId: seller.id,
      email: seller.email,
      available: 0,
      reserved: 0,
      used: 0,
      totalGranted: 0,
      updatedAt: nowIso()
    };
  }
  return db.creditAccounts[seller.id];
}

function recordCreditTx(seller, type, deltaAvailable, deltaReserved, deltaUsed, actorEmail, reason, productId, refCode) {
  const acct = ensureCreditAccount(seller);
  const nextAvail = acct.available + deltaAvailable;
  const nextRes = acct.reserved + deltaReserved;
  const nextUsed = acct.used + deltaUsed;
  if (nextAvail < 0 || nextRes < 0 || nextUsed < 0) {
    throw Object.assign(new Error('Insufficient listing credits for this operation.'), { statusCode: 400 });
  }
  acct.available = nextAvail;
  acct.reserved = nextRes;
  acct.used = nextUsed;
  if (type === 'grant' && deltaAvailable > 0) acct.totalGranted += deltaAvailable;
  if (type === 'adjust' && deltaAvailable > 0) acct.totalGranted += deltaAvailable;
  acct.updatedAt = nowIso();

  const tx = {
    id: makeId('ctx'),
    sellerId: seller.id,
    sellerEmail: seller.email,
    type, // 'grant' | 'adjust' | 'reserve' | 'consume' | 'release'
    amount: deltaAvailable || deltaReserved || deltaUsed,
    deltaAvailable,
    deltaReserved,
    deltaUsed,
    balanceAfter: { available: acct.available, reserved: acct.reserved, used: acct.used, totalGranted: acct.totalGranted },
    actorEmail: normEmail(actorEmail),
    reason: sanitizeStr(reason, 300),
    productId: productId || '',
    refCode: sanitizeStr(refCode, 100),
    createdAt: nowIso()
  };
  db.creditTransactions.unshift(tx);
  return { acct, tx };
}

function formatBytes(bytes) {
  const b = Number(bytes) || 0;
  if (b < 1024) return b + ' B';
  if (b < 1024 * 1024) return (b / 1024).toFixed(1) + ' KB';
  return (b / (1024 * 1024)).toFixed(2) + ' MB';
}

function hasVerifiedPurchase(buyerEmail, productId) {
  const email = normEmail(buyerEmail);
  if (!email || !productId) return false;
  const hasAccess = db.downloadAccess.some(a => a.buyerEmail === email && a.productId === productId && !a.revoked);
  if (hasAccess) return true;
  return db.orders.some(o => o.buyerEmail === email && o.productId === productId && o.status === 'completed');
}

function sanitizeReview(r) {
  const prod = db.products.find(p => p.id === r.productId);
  const verifiedPurchase = typeof r.verifiedPurchase === 'boolean'
    ? r.verifiedPurchase
    : hasVerifiedPurchase(r.buyerEmail, r.productId);
  return {
    id: r.id,
    productId: r.productId,
    productName: prod ? prod.name : (r.productName || 'Digital Product'),
    sellerId: r.sellerId,
    buyerName: r.buyerName,
    stars: Number(r.stars) || 5,
    text: r.text,
    verifiedPurchase,
    createdAt: r.createdAt
  };
}

function computeRatingBreakdown(reviews) {
  const counts = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };
  let sum = 0;
  let verifiedCount = 0;
  for (const r of reviews) {
    const st = Math.min(5, Math.max(1, Math.round(Number(r.stars) || 5)));
    counts[st] = (counts[st] || 0) + 1;
    sum += st;
    if (r.verifiedPurchase) verifiedCount += 1;
  }
  const total = reviews.length;
  return {
    average: total ? Number((sum / total).toFixed(1)) : 0,
    total,
    verifiedCount,
    counts
  };
}

function sanitizePublicSeller(s) {
  return {
    id: s.id,
    storeName: s.storeName,
    displayName: s.displayName,
    profileImage: s.profileImage || '',
    bannerImage: s.bannerImage || '',
    storeDescription: s.storeDescription || '',
    status: s.status,
    featured: !!s.featured,
    topSellerWeek: !!s.topSellerWeek,
    verified: s.status === 'approved',
    createdAt: s.createdAt,
    approvedAt: s.approvedAt || ''
  };
}

function enrichSellerSummary(s, weekCutoffIso) {
  const cutoff = weekCutoffIso || new Date(Date.now() - 7 * 86400 * 1000).toISOString();
  const publishedProducts = db.products.filter(p => p.sellerId === s.id && p.status === 'published');
  const pubIds = new Set(publishedProducts.map(p => p.id));
  const totalDownloads = publishedProducts.reduce((a, p) => a + (Number(p.downloads) || 0), 0);
  const completedOrders = db.orders.filter(o => o.sellerId === s.id && o.status === 'completed');
  const totalSales = Math.max(
    completedOrders.length,
    publishedProducts.reduce((a, p) => a + (Number(p.salesCount) || 0), 0)
  );
  const sellerReviews = db.reviews
    .filter(r => r.sellerId === s.id && (pubIds.has(r.productId) || publishedProducts.length === 0))
    .map(sanitizeReview);
  const breakdown = computeRatingBreakdown(sellerReviews);

  const weeklyOrders = completedOrders.filter(o => String(o.completedAt || o.createdAt) >= cutoff).length;
  const weeklyDownloads = db.downloadLogs.filter(d => pubIds.has(d.productId) && d.role === 'buyer' && String(d.createdAt) >= cutoff).length;
  const weeklyScore =
    weeklyOrders * 12 +
    weeklyDownloads * 4 +
    breakdown.verifiedCount * 5 +
    breakdown.average * 3 +
    totalSales * 2 +
    totalDownloads +
    publishedProducts.length;

  return {
    ...sanitizePublicSeller(s),
    productCount: publishedProducts.length,
    totalDownloads,
    totalSales,
    rating: breakdown.average,
    reviewCount: breakdown.total,
    verifiedReviewCount: breakdown.verifiedCount,
    weeklySales: weeklyOrders,
    weeklyDownloads,
    weeklyScore
  };
}

function computeApprovedSellerDirectory() {
  const cutoff = new Date(Date.now() - 7 * 86400 * 1000).toISOString();
  const approved = db.sellers
    .filter(s => s.status === 'approved')
    .map(s => enrichSellerSummary(s, cutoff));

  // Determine Top Seller of the Week: admin pin (if any) or highest weeklyScore with active catalog/engagement
  let topSellerId = '';
  const pinned = approved.find(s => s.topSellerWeek);
  if (pinned) {
    topSellerId = pinned.id;
  } else {
    const candidates = approved.slice().sort((a, b) =>
      (b.weeklyScore - a.weeklyScore) ||
      (b.totalSales - a.totalSales) ||
      (b.totalDownloads - a.totalDownloads) ||
      (b.rating - a.rating) ||
      (b.productCount - a.productCount) ||
      String(a.approvedAt || a.createdAt).localeCompare(String(b.approvedAt || b.createdAt))
    );
    if (candidates[0] && (candidates[0].weeklyScore > 0 || candidates[0].productCount > 0 || approved.length === 1)) {
      topSellerId = candidates[0].id;
    }
  }

  const enriched = approved.map(s => ({
    ...s,
    isTopSellerOfWeek: s.id === topSellerId
  }));

  enriched.sort((a, b) =>
    (Number(b.isTopSellerOfWeek) - Number(a.isTopSellerOfWeek)) ||
    (Number(b.featured) - Number(a.featured)) ||
    (b.weeklyScore - a.weeklyScore) ||
    (b.rating - a.rating) ||
    (b.productCount - a.productCount)
  );

  const topSellerRaw = enriched.find(s => s.isTopSellerOfWeek) || null;
  const topSellerOfTheWeek = topSellerRaw ? {
    ...topSellerRaw,
    previewProducts: db.products
      .filter(p => p.sellerId === topSellerRaw.id && p.status === 'published')
      .slice(0, 3)
      .map(sanitizePublicProduct)
  } : null;

  return { sellers: enriched, topSellerOfTheWeek };
}

function sanitizePublicProduct(p) {
  const seller = db.sellers.find(s => s.id === p.sellerId);
  const cat = db.categories.find(c => c.id === p.categoryId || c.slug === p.categoryId);
  const revs = db.reviews.filter(r => r.productId === p.id);
  const avgRating = revs.length ? Number((revs.reduce((a, r) => a + r.stars, 0) / revs.length).toFixed(1)) : 0;
  return {
    id: p.id,
    sellerId: p.sellerId,
    sellerName: seller ? seller.storeName : 'Verified Seller',
    sellerDisplayName: seller ? seller.displayName : '',
    sellerProfileImage: seller ? seller.profileImage : '',
    sellerVerified: !!(seller && seller.status === 'approved'),
    name: p.name,
    description: p.description,
    categoryId: p.categoryId,
    categoryName: cat ? cat.name : 'Other Digital Products',
    categoryIco: cat ? cat.ico : '📦',
    thumbnail: p.thumbnail || '',
    previewImages: Array.isArray(p.previewImages) ? p.previewImages : [],
    price: Number(p.price) || 0,
    fileName: p.fileName || '',
    fileFormat: p.fileFormat || '',
    fileSizeBytes: Number(p.fileSizeBytes) || 0,
    fileSizeLabel: formatBytes(p.fileSizeBytes),
    instructions: p.instructions || '',
    license: p.license || 'Personal Use',
    status: p.status,
    featured: !!p.featured,
    downloads: Number(p.downloads) || 0,
    salesCount: Number(p.salesCount) || 0,
    views: Number(p.views) || 0,
    rating: avgRating,
    reviewCount: revs.length,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
    publishedAt: p.publishedAt || ''
  };
}

function sellerByEmail(email) {
  const e = normEmail(email);
  return db.sellers.find(s => s.email === e) || null;
}

function ensureAdminSeller(user) {
  if (!user || !user.isAdmin) return null;
  let seller = sellerByEmail(user.email);
  const now = nowIso();
  if (!seller) {
    seller = {
      id: makeId('dsel'),
      email: user.email,
      fullName: sanitizeStr(user.name || 'Lemuel Benjamin Malate', 120) || 'Lemuel Benjamin Malate',
      contactNumber: '',
      displayName: 'MorionMarket Official',
      storeName: 'MorionMarket Official',
      profileImage: '',
      bannerImage: '',
      storeDescription: 'Official MorionMarket administrator digital storefront.',
      verificationInfo: 'Platform Administrator Account',
      verificationDocUrl: '',
      status: 'approved',
      featured: true,
      topSellerWeek: false,
      adminNote: 'Auto-approved platform administrator account.',
      rejectionReason: '',
      history: [{ status: 'approved', at: now, by: user.email, note: 'Administrator seller account ready.' }],
      createdAt: now,
      updatedAt: now,
      approvedAt: now
    };
    db.sellers.unshift(seller);
    ensureCreditAccount(seller);
    addAudit(user.email, 'admin_auto_seller', 'seller', seller.id, 'Auto-provisioned administrator seller storefront', {});
    saveDb(db);
  } else if (seller.status !== 'approved') {
    seller.status = 'approved';
    seller.approvedAt = seller.approvedAt || now;
    seller.rejectionReason = '';
    seller.updatedAt = now;
    seller.history = seller.history || [];
    seller.history.unshift({ status: 'approved', at: now, by: user.email, note: 'Restored approved status for administrator.' });
    ensureCreditAccount(seller);
    saveDb(db);
  } else {
    ensureCreditAccount(seller);
  }
  return seller;
}

function adminHasCredential() {
  return !!(process.env.ADMIN_PASSCODE || (db.adminCredential && db.adminCredential.hash));
}

/* ---------- temporary password (admin recovery fallback) ---------- */
function makeTempPassword() {
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz';
  const digits = '23456789';
  const all = letters + digits;
  const chars = [
    letters[crypto.randomInt(letters.length)], letters[crypto.randomInt(letters.length)],
    digits[crypto.randomInt(digits.length)], digits[crypto.randomInt(digits.length)]
  ];
  while (chars.length < 10) chars.push(all[crypto.randomInt(all.length)]);
  for (let i = chars.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    const t = chars[i]; chars[i] = chars[j]; chars[j] = t;
  }
  return chars.join('');
}

async function findSupabaseUserByEmail(email) {
  if (!hasRemoteStore()) return null;
  const target = normEmail(email);
  if (!target) return null;
  for (let page = 1; page <= 20; page++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 8000);
    try {
      const res = await fetch(`${SUPABASE_URL}/auth/v1/admin/users?page=${page}&per_page=200`, {
        headers: remoteHeaders({ Accept: 'application/json' }),
        signal: ctrl.signal
      });
      if (!res.ok) return null;
      const body = await res.json().catch(() => ({}));
      const users = Array.isArray(body.users) ? body.users : (Array.isArray(body) ? body : []);
      const hit = users.find(u => normEmail(u && u.email) === target);
      if (hit) return hit;
      if (users.length < 200) return null;
    } catch (e) {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }
  return null;
}

async function createSupabaseUserWithPassword(email, password, name) {
  if (!hasRemoteStore()) return { ok: false, error: 'Password reset is not set up on the server.' };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 9000);
  try {
    const r = await fetch(`${SUPABASE_URL}/auth/v1/admin/users`, {
      method: 'POST',
      headers: remoteHeaders({ Accept: 'application/json' }),
      body: JSON.stringify({ email, password, email_confirm: true, user_metadata: { name: name || email.split('@')[0] } }),
      signal: ctrl.signal
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) {
      const msg = String(data.msg || data.message || data.error || ('HTTP ' + r.status));
      if (r.status === 422 || /already|registered|exists/i.test(msg)) return { ok: false, error: 'An account already exists for this email. Try again.' };
      return { ok: false, error: msg };
    }
    return { ok: true };
  } catch (e) {
    return { ok: false, error: 'Could not create the account. Try again.' };
  } finally {
    clearTimeout(timer);
  }
}

async function setSupabaseUserPassword(userId, password) {
  if (!hasRemoteStore() || !userId || !password) return { ok: false, error: 'Password reset is not set up on the server.' };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const res = await fetch(`${SUPABASE_URL}/auth/v1/admin/users/${encodeURIComponent(userId)}`, {
      method: 'PUT',
      headers: remoteHeaders({ Accept: 'application/json' }),
      body: JSON.stringify({ password, email_confirm: true }),
      signal: ctrl.signal
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, error: String(data.msg || data.message || data.error || ('HTTP ' + res.status)) };
    return { ok: true };
  } catch (e) {
    return { ok: false, error: 'Could not set the temporary password. Try again.' };
  } finally {
    clearTimeout(timer);
  }
}

// Owner accounts can sign in with either the portal admin password or their
// real Supabase account password. Check the password against Supabase Auth.
async function verifyOwnerSupabasePassword(email, password) {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY || !email || !password) return false;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const res = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
      method: 'POST',
      headers: {
        apikey: SUPABASE_ANON_KEY,
        Authorization: 'Bearer ' + SUPABASE_ANON_KEY,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ email, password }),
      signal: ctrl.signal
    });
    return res.ok;
  } catch (e) {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

// Start a real Supabase Auth session for the owner so RLS admin policies work
// on the main dashboard (requests, riders, verification files, site settings).
async function createAdminSupabaseSession() {
  if (!hasRemoteStore()) return null;

  async function generateAndVerify() {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 8000);
    try {
      const linkRes = await fetch(`${SUPABASE_URL}/auth/v1/admin/generate_link`, {
        method: 'POST',
        headers: remoteHeaders({ Accept: 'application/json' }),
        body: JSON.stringify({ type: 'magiclink', email: ADMIN_EMAIL }),
        signal: ctrl.signal
      });
      const linkData = await linkRes.json().catch(() => ({}));
      const tokenHash = String(linkData.hashed_token || (linkData.properties && linkData.properties.hashed_token) || '').trim();
      if (!linkRes.ok || !tokenHash) {
        return null;
      }
      const verifyRes = await fetch(`${SUPABASE_URL}/auth/v1/verify`, {
        method: 'POST',
        headers: {
          apikey: SUPABASE_ANON_KEY,
          Authorization: 'Bearer ' + SUPABASE_ANON_KEY,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ type: 'magiclink', token_hash: tokenHash }),
        signal: ctrl.signal
      });
      const session = await verifyRes.json().catch(() => ({}));
      if (!verifyRes.ok || !session.access_token || !session.refresh_token) {
        return null;
      }
      return { access_token: session.access_token, refresh_token: session.refresh_token };
    } catch (e) {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  // Supabase's generate_link creates an unconfirmed auth user on the first
  // call and returns a confirmation link whose verify() fails. A second call
  // returns a recovery link that verifies into a real session. Retry once.
  let session = await generateAndVerify();
  if (!session) {
    session = await generateAndVerify();
  }
  if (!session) {
    console.warn('[MorionMarket] Admin Supabase session skipped');
  }
  return session;
}

/* ---------- main API router ---------- */
async function handleDigitalApi(req, res, urlPath, urlObj) {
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

  // Serialize writes across serverless instances so one request cannot
  // overwrite another request's saved snapshot.
  if (method !== 'GET' && method !== 'OPTIONS') {
    storeLock = await acquireStoreLock({
      storeKey: 'digital_db',
      supabaseUrl: SUPABASE_URL,
      hasRemoteStore,
      remoteHeaders
    }, 8000);
    if (!storeLock.ok) {
      await releaseStoreLock();
      return sendJson(res, 503, { error: 'Hindi mabasa ang live database. Hindi nai-save ang pagbabago. Subukan ulit.', saved: false });
    }
  }

  if (method !== 'OPTIONS' && !(method === 'GET' && urlPath.startsWith('/api/digital/media/'))) {
    const hyd = await ensureDigitalHydrated(method !== 'GET');
    if (method !== 'GET' && hasRemoteStore() && (!hyd || !hyd.ok)) {
      await releaseStoreLock();
      return sendJson(res, 503, { error: 'Hindi mabasa ang live database. Hindi nai-save ang pagbabago. Subukan ulit.', saved: false });
    }
  }
  res._mmTrackWrites = method !== 'GET';
  res._mmWriteMark = remoteWriteMark();

  // Media serving (validated thumbnails, previews, seller avatars — never vault files!)
  if (method === 'GET' && urlPath.startsWith('/api/digital/media/')) {
    const rawId = safeDecode(urlPath.slice('/api/digital/media/'.length));
    const safeId = path.basename(rawId);
    const target = path.resolve(MEDIA_DIR, safeId);
    const ext = path.extname(safeId).toLowerCase();
    const ctype = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
    const localOk = !!(safeId && safeId !== '.' && safeId !== '..' && target.startsWith(MEDIA_DIR + path.sep) && fs.existsSync(target) && fs.statSync(target).isFile());
    if (!localOk) {
      // The local disk cache is gone after a restart. Read the saved copy from Storage.
      const stored = await fetchStoredObject('media', safeId);
      if (!stored) return sendJson(res, 404, { error: 'Image not found.' });
      res.writeHead(200, {
        'Content-Type': ctype,
        'Content-Length': stored.length,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'public, max-age=86400'
      });
      return res.end(stored);
    }
    res.writeHead(200, {
      'Content-Type': ctype,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'public, max-age=86400'
    });
    fs.createReadStream(target).pipe(res);
    return;
  }

  // Protected download stream (token + session + access verification)
  if (method === 'GET' && urlPath === '/api/digital/download/file') {
    if (!checkRateLimit(clientRateKey(req, 'dl', ':'), 40, 60000)) {
      return sendJson(res, 429, { error: 'Too many download requests. Please wait a moment.' });
    }
    const user = await resolveSessionUser(req, res);
    if (!user) return sendJson(res, 401, { error: 'Sign in required to download.' });

    const token = urlObj.searchParams.get('token') || '';
    const payload = verifyToken(token, DOWNLOAD_SECRET);
    if (!payload) return sendJson(res, 403, { error: 'Download link expired or invalid. Generate a new download link.' });
    if (normEmail(payload.email) !== user.email) {
      return sendJson(res, 403, { error: 'Unauthorized: this download link belongs to another account.' });
    }

    const product = db.products.find(p => p.id === payload.productId);
    if (!product || !product.storageKey) return sendJson(res, 404, { error: 'Downloadable file not found.' });

    const seller = db.sellers.find(s => s.id === product.sellerId);
    const isOwner = !!(seller && seller.email === user.email);
    let access = null;
    if (!user.isAdmin && !isOwner) {
      if (product.status !== 'published') {
        return sendJson(res, 403, { error: 'This product is not currently published.' });
      }
      access = db.downloadAccess.find(a =>
        a.id === payload.accessId &&
        a.buyerEmail === user.email &&
        a.productId === product.id &&
        !a.revoked
      );
      if (!access) {
        return sendJson(res, 403, { error: 'Access denied. You do not have verified download rights for this item.' });
      }
    }

    const safeKey = path.basename(product.storageKey);
    const target = path.resolve(VAULT_DIR, safeKey);
    const localOk = target.startsWith(VAULT_DIR + path.sep) && fs.existsSync(target);
    const fileData = localOk ? fs.readFileSync(target) : await fetchStoredObject('vault', safeKey);
    if (!fileData) {
      return sendJson(res, 404, { error: 'Stored file could not be located.' });
    }

    if (access) {
      access.downloadCount = (access.downloadCount || 0) + 1;
      access.lastDownloadedAt = nowIso();
    }
    product.downloads = (product.downloads || 0) + 1;
    db.downloadLogs.unshift({
      id: makeId('dl'),
      productId: product.id,
      productName: product.name,
      buyerEmail: user.email,
      accessId: access ? access.id : (user.isAdmin ? 'admin_inspect' : 'seller_preview'),
      role: user.isAdmin ? 'admin' : isOwner ? 'seller' : 'buyer',
      ip,
      createdAt: nowIso()
    });
    if (db.downloadLogs.length > 3000) db.downloadLogs.length = 3000;
    saveDb(db);

    const safeFileName = (product.fileName || 'digital-product').replace(/["\r\n]/g, '_');
    res.writeHead(200, {
      'Content-Type': 'application/octet-stream',
      'Content-Disposition': `attachment; filename="${safeFileName}"`,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-store, private',
      'Content-Length': fileData.length
    });
    res.end(fileData);
    return;
  }

  // CSRF check on mutations
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method) && !verifyMutationOrigin(req)) {
    return sendJson(res, 403, { error: 'Invalid request origin.' });
  }

  try {
    /* ================= AUTH ================= */
    if (method === 'GET' && urlPath === '/api/digital/auth/session') {
      const user = await resolveSessionUser(req, res);
      const token = user
        ? signToken({ email: user.email, name: user.name, authMode: user.authMode || 'local' }, SESSION_SECRET, 7 * 86400 * 1000)
        : '';
      // Admin recovery: the browser asks for a fresh Supabase admin session when
      // its own session is missing or belongs to another account. This keeps
      // admin dashboard saves accepted by RLS after a reload or token expiry.
      let supabaseSession = null;
      if (user && user.isAdmin && urlObj.searchParams.get('supabaseSession') === '1') {
        try { supabaseSession = await createAdminSupabaseSession(); } catch (e) { supabaseSession = null; }
      }
      return sendJson(res, 200, {
        user,
        token,
        adminClaimed: adminHasCredential(),
        adminEmail: ADMIN_EMAIL,
        adminEmails: ADMIN_EMAILS,
        supabaseSession
      });
    }

    if (method === 'POST' && urlPath === '/api/digital/auth/supabase-exchange') {
      const fwdIp = forwardedClientIp(req);
      if (fwdIp && !checkRateLimit('auth:' + fwdIp, 30, 60000)) return sendJson(res, 429, { error: 'Too many requests.' });
      const body = await readJsonBody(req, 64 * 1024);
      if (!fwdIp && !checkRateLimit(localAuthKey('exchange', jwtEmailHint(body.accessToken)), 30, 60000)) return sendJson(res, 429, { error: 'Too many requests.' });
      const verified = await verifySupabaseJwt(body.accessToken);
      if (!verified) return sendJson(res, 401, { error: 'Could not verify Supabase session.' });
      const token = signToken({ email: verified.email, name: verified.name, authMode: 'supabase' }, SESSION_SECRET, 7 * 86400 * 1000);
      setSessionCookie(req, res, token);
      return sendJson(res, 200, {
        token,
        user: { email: verified.email, name: verified.name, isAdmin: isAdminEmail(verified.email), authMode: 'supabase' }
      });
    }

    if (method === 'POST' && urlPath === '/api/digital/auth/claim-admin') {
      const fwdIp = forwardedClientIp(req);
      if (fwdIp && !checkRateLimit('auth:' + fwdIp, 15, 60000)) return sendJson(res, 429, { error: 'Too many attempts.' });
      if (adminHasCredential()) {
        return sendJson(res, 409, { error: 'Admin password is already configured.' });
      }
      const body = await readJsonBody(req, 16 * 1024);
      if (!fwdIp && !checkRateLimit(localAuthKey('claim', 'admin'), 15, 60000)) return sendJson(res, 429, { error: 'Too many attempts.' });
      const password = String(body.password || '');
      if (password.length < 6) return sendJson(res, 400, { error: 'Admin password must be at least 6 characters.' });
      const { salt, hash } = hashPassword(password);
      const claimEmail = isAdminEmail(body.email) ? normEmail(body.email) : ADMIN_EMAIL;
      db.adminCredential = { salt, hash, claimedAt: nowIso() };
      addAudit(claimEmail, 'admin_claim', 'auth', claimEmail, 'Initial admin password claimed', {});
      saveDb(db);
      const supabaseSession = await createAdminSupabaseSession();
      const token = signToken({ email: claimEmail, name: 'Lemuel Benjamin Malate', authMode: 'local' }, SESSION_SECRET, 7 * 86400 * 1000);
      setSessionCookie(req, res, token);
      return sendJson(res, 200, {
        token,
        user: { email: claimEmail, name: 'Lemuel Benjamin Malate', isAdmin: true, authMode: 'local' },
        supabaseSession
      });
    }

    // Account creation for the main app. Email confirmation is on in the live
    // project and the built-in mailer rate-limits sign-ups, so create the
    // account already confirmed with the service role. The browser signs in
    // with email and password right after this succeeds.
    if (method === 'POST' && urlPath === '/api/digital/auth/signup') {
      const fwdIp = forwardedClientIp(req);
      if (fwdIp && !checkRateLimit('auth:' + fwdIp, 20, 60000)) return sendJson(res, 429, { error: 'Too many attempts.' });
      const body = await readJsonBody(req, 32 * 1024);
      const email = normEmail(body.email);
      if (!fwdIp && !checkRateLimit(localAuthKey('signup', email), 20, 60000)) return sendJson(res, 429, { error: 'Too many attempts.' });
      const password = String(body.password || '');
      const name = sanitizeStr(body.name || (email ? email.split('@')[0] : 'Member'), 120);
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 6) {
        return sendJson(res, 400, { error: 'Use a valid email and a password of 6 or more characters.' });
      }
      if (isAdminEmail(email)) {
        return sendJson(res, 403, { error: 'Owner account cannot be registered here.' });
      }
      if (!hasRemoteStore()) {
        return sendJson(res, 503, { error: 'Sign-up is not set up on the server.' });
      }
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 9000);
      try {
        const r = await fetch(`${SUPABASE_URL}/auth/v1/admin/users`, {
          method: 'POST',
          headers: remoteHeaders({ Accept: 'application/json' }),
          body: JSON.stringify({ email, password, email_confirm: true, user_metadata: { name } }),
          signal: ctrl.signal
        });
        const created = await r.json().catch(() => ({}));
        if (!r.ok) {
          const code = String(created.error_code || created.code || '');
          const msg = String(created.msg || created.message || created.error || '');
          if (r.status === 422 || code === 'email_exists' || code === 'user_already_exists' || /already|registered|exists/i.test(msg)) {
            return sendJson(res, 409, { error: 'Account already exists. Sign in instead.' });
          }
          return sendJson(res, 502, { error: 'Account was not created. ' + (msg || ('HTTP ' + r.status)) });
        }
        return sendJson(res, 200, { ok: true });
      } catch (e) {
        return sendJson(res, 502, { error: 'Account was not created. Try again.' });
      } finally {
        clearTimeout(timer);
      }
    }

    if (method === 'POST' && urlPath === '/api/digital/auth/register') {
      const fwdIp = forwardedClientIp(req);
      if (fwdIp && !checkRateLimit('auth:' + fwdIp, 20, 60000)) return sendJson(res, 429, { error: 'Too many attempts.' });
      const body = await readJsonBody(req, 32 * 1024);
      const email = normEmail(body.email);
      if (!fwdIp && !checkRateLimit(localAuthKey('register', email), 20, 60000)) return sendJson(res, 429, { error: 'Too many attempts.' });
      const password = String(body.password || '');
      const name = sanitizeStr(body.name || email.split('@')[0], 120);
      if (!email || !email.includes('@') || password.length < 6) {
        return sendJson(res, 400, { error: 'Valid email and password (6+ characters) required.' });
      }
      if (isAdminEmail(email)) {
        return sendJson(res, 403, { error: 'Owner account cannot be registered via standard signup.' });
      }
      if (db.users[email]) return sendJson(res, 409, { error: 'Account already exists. Sign in instead.' });
      const { salt, hash } = hashPassword(password);
      db.users[email] = { email, name, salt, hash, createdAt: nowIso() };
      saveDb(db);
      const token = signToken({ email, name, authMode: 'local' }, SESSION_SECRET, 7 * 86400 * 1000);
      setSessionCookie(req, res, token);
      return sendJson(res, 200, { token, user: { email, name, isAdmin: false, authMode: 'local' } });
    }

    if (method === 'POST' && urlPath === '/api/digital/auth/login') {
      const fwdIp = forwardedClientIp(req);
      if (fwdIp && !checkRateLimit('auth:' + fwdIp, 25, 60000)) return sendJson(res, 429, { error: 'Too many login attempts.' });
      const body = await readJsonBody(req, 32 * 1024);
      const email = normEmail(body.email);
      const password = String(body.password || '');
      const name = sanitizeStr(body.name || '', 120);
      if (!fwdIp && !checkRateLimit(localAuthKey('login', email), 25, 60000)) return sendJson(res, 429, { error: 'Too many login attempts.' });
      if (!email || !password) return sendJson(res, 400, { error: 'Email and password are required.' });

      if (isAdminEmail(email)) {
        const envPass = process.env.ADMIN_PASSCODE || '';
        const hasPortalPass = !!(envPass || (db.adminCredential && db.adminCredential.hash));
        let portalPassOk = false;
        if (envPass) {
          const a = Buffer.from(password);
          const b = Buffer.from(envPass);
          portalPassOk = a.length === b.length && crypto.timingSafeEqual(a, b);
        } else if (db.adminCredential && db.adminCredential.hash) {
          portalPassOk = verifyPassword(password, db.adminCredential.salt, db.adminCredential.hash);
        } else if (body.autoClaim && password.length >= 6) {
          const { salt, hash } = hashPassword(password);
          db.adminCredential = { salt, hash, claimedAt: nowIso() };
          addAudit(email, 'admin_claim', 'auth', email, 'Initial admin password claimed via login', {});
          saveDb(db);
          portalPassOk = true;
        }
        if (!portalPassOk) {
          // Accept the real Supabase account password of the owner too.
          portalPassOk = await verifyOwnerSupabasePassword(email, password);
        }
        if (!portalPassOk) {
          if (!hasPortalPass && password.length < 6) {
            return sendJson(res, 403, {
              error: 'First-time admin setup requires a password of at least 6 characters.',
              needsAdminClaim: true
            });
          }
          if (!hasPortalPass && !body.autoClaim) {
            return sendJson(res, 403, { error: 'Claim the admin password first.', needsAdminClaim: true });
          }
          return sendJson(res, 401, { error: 'Invalid admin password.' });
        }
        const supabaseSession = await createAdminSupabaseSession();
        const token = signToken({ email, name: 'Lemuel Benjamin Malate', authMode: 'local' }, SESSION_SECRET, 7 * 86400 * 1000);
        setSessionCookie(req, res, token);
        return sendJson(res, 200, {
          token,
          user: { email, name: 'Lemuel Benjamin Malate', isAdmin: true, authMode: 'local' },
          supabaseSession
        });
      }

      let rec = db.users[email];
      if (!rec) {
        if (body.bootstrapFromDemo && password.length >= 6) {
          const { salt, hash } = hashPassword(password);
          rec = { email, name: name || email.split('@')[0], salt, hash, createdAt: nowIso() };
          db.users[email] = rec;
          saveDb(db);
        } else {
          return sendJson(res, 401, { error: 'Invalid email or password.' });
        }
      } else if (!verifyPassword(password, rec.salt, rec.hash)) {
        return sendJson(res, 401, { error: 'Invalid email or password.' });
      }
      const token = signToken({ email, name: rec.name, authMode: 'local' }, SESSION_SECRET, 7 * 86400 * 1000);
      setSessionCookie(req, res, token);
      return sendJson(res, 200, { token, user: { email, name: rec.name, isAdmin: false, authMode: 'local' } });
    }

    // Direct upload: the browser sends big files straight to Supabase Storage,
    // then only the small upload key goes to the post request. This avoids the
    // ~4.5 MB request body limit on Vercel serverless functions.
    if (method === 'POST' && urlPath === '/api/digital/uploads/sign') {
      const user = await resolveSessionUser(req, res);
      if (!user) return sendJson(res, 401, { error: 'Sign in first to upload a file.' });
      if (!checkRateLimit('upload:' + user.email, 80, 60000)) return sendJson(res, 429, { error: 'Too many uploads. Wait a moment.' });
      if (!hasRemoteStore()) return sendJson(res, 503, { error: 'File uploads are not set up on the server.' });
      const body = await readJsonBody(req, 16 * 1024);
      const scope = sanitizeStr(body.scope, 40);
      const conf = UPLOAD_SCOPES[scope];
      if (!conf) return sendJson(res, 400, { error: 'Unknown upload type.' });
      const rawName = path.basename(sanitizeStr(body.fileName, 160)).replace(/[^a-zA-Z0-9._ -]/g, '_');
      const ext = path.extname(rawName).toLowerCase();
      if (!ext || !conf.exts.includes(ext)) {
        return sendJson(res, 400, { error: 'File type "' + (ext || '?') + '" is not allowed for this upload.' });
      }
      const size = Math.round(Number(body.size) || 0);
      if (size < 1) return sendJson(res, 400, { error: 'The file is empty.' });
      if (size > conf.maxBytes) {
        return sendJson(res, 400, { error: 'File exceeds the ' + Math.round(conf.maxBytes / (1024 * 1024)) + ' MB limit.' });
      }
      const bucket = PORTAL_STORAGE_BUCKETS[conf.kind];
      const ready = await ensureStorageBucket(bucket, conf.kind === 'media');
      if (!ready) return sendJson(res, 503, { error: 'File storage is not ready. Try again.' });
      const key = makeUploadKey(scope, ext);
      const signed = await createSignedUploadUrl(bucket, key);
      if (!signed) return sendJson(res, 502, { error: 'Could not prepare the upload. Try again.' });
      return sendJson(res, 200, { key, bucket, uploadUrl: signed.uploadUrl, apikey: SUPABASE_ANON_KEY });
    }

    if (method === 'POST' && urlPath === '/api/digital/auth/logout') {
      clearSessionCookie(req, res);
      return sendJson(res, 200, { ok: true });
    }

    /* ================= PUBLIC MARKETPLACE ================= */
    if (method === 'GET' && urlPath === '/api/digital/catalog') {
      const user = await resolveSessionUser(req, res);
      const q = sanitizeStr(urlObj.searchParams.get('q') || '', 120).trim().toLowerCase();
      const published = db.products.filter(p => {
        if (p.status !== 'published') return false;
        const s = db.sellers.find(x => x.id === p.sellerId);
        return s && s.status === 'approved';
      });
      const categories = db.categories.filter(c => c.active).sort((a, b) => a.sortOrder - b.sortOrder);
      const { sellers: approvedSellers, topSellerOfTheWeek } = computeApprovedSellerDirectory();
      let products = published.map(sanitizePublicProduct);
      if (q) {
        products = products.filter(p => {
          const hay = [
            p.name, p.description, p.sellerName, p.sellerDisplayName,
            p.categoryName, p.fileFormat, p.fileName, p.license,
            Number(p.price) === 0 ? 'free' : ''
          ].join(' ').toLowerCase();
          return hay.includes(q);
        });
      }
      return sendJson(res, 200, {
        categories,
        creditPackages: CREDIT_PACKAGES,
        sellers: approvedSellers,
        topSellerOfTheWeek,
        products,
        user,
        adminClaimed: adminHasCredential()
      });
    }

    if (method === 'GET' && urlPath === '/api/digital/sellers') {
      const { sellers, topSellerOfTheWeek } = computeApprovedSellerDirectory();
      const totalPublishedProducts = db.products.filter(p => {
        if (p.status !== 'published') return false;
        const s = db.sellers.find(x => x.id === p.sellerId);
        return s && s.status === 'approved';
      }).length;
      return sendJson(res, 200, {
        sellers,
        topSellerOfTheWeek,
        totalVerifiedSellers: sellers.length,
        totalPublishedProducts
      });
    }

    if (method === 'GET' && urlPath.startsWith('/api/digital/products/')) {
      const prodId = safeDecode(urlPath.slice('/api/digital/products/'.length));
      const user = await resolveSessionUser(req, res);
      const p = db.products.find(x => x.id === prodId);
      if (!p) return sendJson(res, 404, { error: 'Product not found.' });
      const seller = db.sellers.find(s => s.id === p.sellerId);
      const isOwner = !!(user && seller && seller.email === user.email);
      if (p.status !== 'published' && !(user && (user.isAdmin || isOwner))) {
        return sendJson(res, 404, { error: 'Product not available.' });
      }
      if (p.status === 'published') {
        // Keep the view counter in memory only. Writing the whole snapshot on
        // every view can overwrite a concurrent portal write.
        p.views = (p.views || 0) + 1;
      }
      const reviews = db.reviews
        .filter(r => r.productId === p.id)
        .map(sanitizeReview)
        .sort((a, b) => (Number(b.verifiedPurchase) - Number(a.verifiedPurchase)) || String(b.createdAt).localeCompare(String(a.createdAt)));
      const ratingBreakdown = computeRatingBreakdown(reviews);
      const { sellers: dirSellers } = computeApprovedSellerDirectory();
      const enrichedSeller = seller ? (dirSellers.find(ds => ds.id === seller.id) || enrichSellerSummary(seller)) : null;

      let access = null;
      let myOrder = null;
      if (user) {
        access = db.downloadAccess.find(a => a.buyerEmail === user.email && a.productId === p.id && !a.revoked) || null;
        myOrder = db.orders.find(o => o.buyerEmail === user.email && o.productId === p.id) || null;
      }
      return sendJson(res, 200, {
        product: sanitizePublicProduct(p),
        seller: enrichedSeller,
        reviews,
        ratingBreakdown,
        hasAccess: !!(access || (user && (user.isAdmin || isOwner))),
        myOrder
      });
    }

    if (method === 'GET' && urlPath.startsWith('/api/digital/sellers/')) {
      const sellerId = safeDecode(urlPath.slice('/api/digital/sellers/'.length));
      const s = db.sellers.find(x => x.id === sellerId);
      if (!s || s.status !== 'approved') return sendJson(res, 404, { error: 'Seller storefront not found.' });
      const products = db.products.filter(p => p.sellerId === s.id && p.status === 'published').map(sanitizePublicProduct);
      const pubIds = new Set(products.map(p => p.id));
      const reviews = db.reviews
        .filter(r => r.sellerId === s.id && pubIds.has(r.productId))
        .map(sanitizeReview)
        .sort((a, b) => (Number(b.verifiedPurchase) - Number(a.verifiedPurchase)) || String(b.createdAt).localeCompare(String(a.createdAt)));
      const ratingBreakdown = computeRatingBreakdown(reviews);
      const { sellers: dirSellers } = computeApprovedSellerDirectory();
      const enrichedSeller = dirSellers.find(ds => ds.id === s.id) || enrichSellerSummary(s);
      return sendJson(res, 200, {
        seller: enrichedSeller,
        products,
        reviews,
        ratingBreakdown
      });
    }

    /* ================= AUTHENTICATED CUSTOMER / BUYER ================= */
    const user = await resolveSessionUser(req, res);
    if (!user) return sendJson(res, 401, { error: 'Please sign in first.' });

    if (method === 'GET' && urlPath === '/api/digital/my/library') {
      const orders = db.orders.filter(o => o.buyerEmail === user.email);
      const accesses = db.downloadAccess.filter(a => a.buyerEmail === user.email && !a.revoked);
      const enriched = accesses.map(a => {
        const p = db.products.find(x => x.id === a.productId);
        return p ? { access: a, product: sanitizePublicProduct(p) } : null;
      }).filter(Boolean);
      const mySeller = sellerByEmail(user.email);
      const unreadNotifications = db.notifications.filter(n =>
        (n.recipientEmail === user.email || (user.isAdmin && n.audience === 'admin')) && !n.read
      ).length;
      return sendJson(res, 200, {
        orders,
        downloads: enriched,
        sellerStatus: mySeller ? mySeller.status : 'not_applied',
        unreadNotifications
      });
    }

    if (method === 'GET' && urlPath === '/api/digital/notifications') {
      const list = db.notifications.filter(n =>
        n.recipientEmail === user.email || (user.isAdmin && n.audience === 'admin')
      );
      return sendJson(res, 200, { notifications: list });
    }

    if (method === 'POST' && urlPath === '/api/digital/notifications/read') {
      const body = await readJsonBody(req, 16 * 1024);
      const id = body.id ? String(body.id) : '';
      db.notifications.forEach(n => {
        const mine = n.recipientEmail === user.email || (user.isAdmin && n.audience === 'admin');
        if (mine && (!id || n.id === id)) n.read = true;
      });
      saveDb(db);
      return sendJson(res, 200, { ok: true });
    }

    if (method === 'POST' && urlPath === '/api/digital/orders') {
      if (!checkRateLimit('order:' + user.email, 20, 60000)) return sendJson(res, 429, { error: 'Too many requests.' });
      const body = await readJsonBody(req, 32 * 1024);
      const productId = sanitizeStr(body.productId, 80);
      const product = db.products.find(p => p.id === productId && p.status === 'published');
      if (!product) return sendJson(res, 404, { error: 'Published product not found.' });
      const seller = db.sellers.find(s => s.id === product.sellerId && s.status === 'approved');
      if (!seller) return sendJson(res, 400, { error: 'Seller is currently unavailable.' });

      const existingAccess = db.downloadAccess.find(a => a.buyerEmail === user.email && a.productId === product.id && !a.revoked);
      if (existingAccess) {
        return sendJson(res, 200, { alreadyOwned: true, access: existingAccess });
      }
      const existingPending = db.orders.find(o => o.buyerEmail === user.email && o.productId === product.id && o.status === 'pending_confirmation');
      if (existingPending) {
        return sendJson(res, 200, { order: existingPending, message: 'You already have a pending order request for this product.' });
      }

      const isFree = Number(product.price) === 0;
      const order = {
        id: makeId('ord'),
        productId: product.id,
        productName: product.name,
        sellerId: seller.id,
        sellerEmail: seller.email,
        sellerName: seller.storeName,
        buyerEmail: user.email,
        buyerName: sanitizeStr(body.buyerName || user.name, 120),
        note: sanitizeStr(body.note || '', 300),
        amount: Number(product.price) || 0,
        status: isFree ? 'completed' : 'pending_confirmation',
        createdAt: nowIso(),
        completedAt: isFree ? nowIso() : ''
      };
      db.orders.unshift(order);

      let access = null;
      if (isFree) {
        access = {
          id: makeId('acc'),
          orderId: order.id,
          productId: product.id,
          buyerEmail: user.email,
          downloadCount: 0,
          revoked: false,
          grantedAt: nowIso(),
          lastDownloadedAt: ''
        };
        db.downloadAccess.unshift(access);
        product.salesCount = (product.salesCount || 0) + 1;
      }

      addNotification(
        seller.email,
        'seller',
        'order_received',
        'New digital product order',
        `${order.buyerName} ${isFree ? 'acquired' : 'requested'} "${product.name}" (${isFree ? 'Free' : '₱' + order.amount}).`,
        'order',
        order.id,
        'ord_' + order.id
      );
      saveDb(db);
      return sendJson(res, 201, { order, access });
    }

    if (method === 'POST' && urlPath === '/api/digital/reviews') {
      if (!checkRateLimit('rev:' + user.email, 15, 60000)) return sendJson(res, 429, { error: 'Too many review submissions.' });
      const body = await readJsonBody(req, 16 * 1024);
      const productId = sanitizeStr(body.productId, 80);
      const stars = Math.min(5, Math.max(1, Math.round(Number(body.stars) || 5)));
      const text = sanitizeStr(body.text, 500);
      const product = db.products.find(p => p.id === productId && p.status === 'published');
      if (!product) return sendJson(res, 404, { error: 'Product not found.' });
      if (!text) return sendJson(res, 400, { error: 'Please write a short review.' });

      const verifiedPurchase = hasVerifiedPurchase(user.email, product.id);
      const review = {
        id: makeId('rev'),
        productId: product.id,
        productName: product.name,
        sellerId: product.sellerId,
        buyerEmail: user.email,
        buyerName: sanitizeStr(body.buyerName || user.name, 120),
        stars,
        text,
        verifiedPurchase,
        createdAt: todayDate()
      };
      db.reviews.unshift(review);

      const seller = db.sellers.find(s => s.id === product.sellerId);
      if (seller) {
        addNotification(
          seller.email,
          'seller',
          'review_received',
          'New product review',
          `${review.buyerName} rated "${product.name}" ${stars}★: "${text.slice(0, 80)}"`,
          'product',
          product.id,
          'rev_' + review.id
        );
      }
      saveDb(db);
      return sendJson(res, 201, { review: sanitizeReview(review) });
    }

    if (method === 'POST' && urlPath === '/api/digital/reports') {
      if (!checkRateLimit('rep:' + user.email, 10, 60000)) return sendJson(res, 429, { error: 'Too many reports.' });
      const body = await readJsonBody(req, 32 * 1024);
      const productId = sanitizeStr(body.productId, 80);
      const kind = body.kind === 'copyright' ? 'copyright' : body.kind === 'dispute' ? 'dispute' : 'report';
      const reason = sanitizeStr(body.reason, 120);
      const details = sanitizeStr(body.details, 600);
      const product = db.products.find(p => p.id === productId);
      if (!product) return sendJson(res, 404, { error: 'Product not found.' });
      if (!reason || !details) return sendJson(res, 400, { error: 'Reason and details are required.' });

      const report = {
        id: makeId('rpt'),
        productId: product.id,
        productName: product.name,
        sellerId: product.sellerId,
        reporterEmail: user.email,
        reporterName: user.name,
        kind, // 'report' | 'copyright' | 'dispute'
        reason,
        details,
        status: 'open', // 'open' | 'reviewing' | 'resolved' | 'dismissed'
        adminNote: '',
        createdAt: nowIso(),
        resolvedAt: ''
      };
      db.reports.unshift(report);
      const notifType = kind === 'copyright' ? 'copyright_complaint' : kind === 'dispute' ? 'seller_dispute' : 'product_report';
      const notifTitle = kind === 'copyright' ? 'Copyright complaint received' : kind === 'dispute' ? 'Seller dispute received' : 'Product report received';
      addNotification(
        ADMIN_EMAIL,
        'admin',
        notifType,
        notifTitle,
        `${user.email} reported "${product.name}" (${reason}).`,
        'report',
        report.id,
        'rpt_' + report.id
      );
      saveDb(db);
      return sendJson(res, 201, { report });
    }

    if (method === 'POST' && urlPath.startsWith('/api/digital/download/request/')) {
      if (!checkRateLimit('dlreq:' + user.email, 30, 60000)) return sendJson(res, 429, { error: 'Too many requests.' });
      const productId = safeDecode(urlPath.slice('/api/digital/download/request/'.length));
      const product = db.products.find(p => p.id === productId);
      if (!product || !product.storageKey) return sendJson(res, 404, { error: 'Digital file unavailable.' });
      const seller = db.sellers.find(s => s.id === product.sellerId);
      const isOwner = !!(seller && seller.email === user.email);
      let access = null;
      if (!user.isAdmin && !isOwner) {
        if (product.status !== 'published') return sendJson(res, 403, { error: 'Product is not published.' });
        access = db.downloadAccess.find(a => a.buyerEmail === user.email && a.productId === product.id && !a.revoked);
        if (!access) return sendJson(res, 403, { error: 'Order confirmation required before downloading this file.' });
      }
      const token = signToken(
        { email: user.email, productId: product.id, accessId: access ? access.id : 'privileged' },
        DOWNLOAD_SECRET,
        DOWNLOAD_TOKEN_TTL_MS
      );
      return sendJson(res, 200, {
        downloadUrl: '/api/digital/download/file?token=' + encodeURIComponent(token),
        expiresInSeconds: Math.round(DOWNLOAD_TOKEN_TTL_MS / 1000)
      });
    }

    /* ================= SELLER PORTAL ================= */
    if (method === 'GET' && urlPath === '/api/digital/seller/dashboard') {
      const seller = user.isAdmin ? ensureAdminSeller(user) : sellerByEmail(user.email);
      if (!seller) {
        return sendJson(res, 200, {
          user,
          seller: null,
          status: 'not_applied',
          unlimitedCredits: !!user.isAdmin,
          creditPackages: CREDIT_PACKAGES,
          categories: db.categories.filter(c => c.active).sort((a, b) => a.sortOrder - b.sortOrder)
        });
      }
      const acct = ensureCreditAccount(seller);
      const txs = db.creditTransactions.filter(t => t.sellerId === seller.id);
      const creditRequests = db.creditRequests.filter(r => r.sellerId === seller.id);
      const products = db.products.filter(p => p.sellerId === seller.id).map(p => ({
        ...sanitizePublicProduct(p),
        creditState: p.creditState || 'none',
        reviewChecklist: p.reviewChecklist || {},
        reviewNote: p.reviewNote || '',
        history: p.history || []
      }));
      const orders = db.orders.filter(o => o.sellerId === seller.id);
      const reviews = db.reviews.filter(r => r.sellerId === seller.id).map(sanitizeReview);
      const ratingBreakdown = computeRatingBreakdown(reviews);
      const notifications = db.notifications.filter(n => n.recipientEmail === seller.email || (user.isAdmin && (n.audience === 'admin' || isAdminEmail(n.recipientEmail))));
      const totalRevenue = orders.filter(o => o.status === 'completed').reduce((a, o) => a + (Number(o.amount) || 0), 0);
      const totalDownloads = products.reduce((a, p) => a + (p.downloads || 0), 0);
      return sendJson(res, 200, {
        serverTime: nowIso(),
        user,
        unlimitedCredits: !!user.isAdmin,
        seller,
        status: seller.status,
        creditAccount: acct,
        creditTransactions: txs,
        creditRequests,
        creditPackages: CREDIT_PACKAGES,
        checklistItems: REVIEW_CHECKLIST_ITEMS,
        categories: db.categories.filter(c => c.active).sort((a, b) => a.sortOrder - b.sortOrder),
        products,
        orders,
        reviews,
        ratingBreakdown,
        notifications,
        analytics: {
          totalRevenue,
          totalOrders: orders.length,
          completedOrders: orders.filter(o => o.status === 'completed').length,
          totalDownloads,
          publishedCount: products.filter(p => p.status === 'published').length
        }
      });
    }

    if (method === 'GET' && urlPath === '/api/digital/seller/status') {
      const seller = user.isAdmin ? ensureAdminSeller(user) : sellerByEmail(user.email);
      if (!seller) {
        return sendJson(res, 200, { serverTime: nowIso(), user, seller: null, status: 'not_applied', unlimitedCredits: !!user.isAdmin });
      }
      const acct = ensureCreditAccount(seller);
      const products = db.products.filter(p => p.sellerId === seller.id).map(p => ({
        ...sanitizePublicProduct(p),
        creditState: p.creditState || 'none',
        reviewChecklist: p.reviewChecklist || {},
        reviewNote: p.reviewNote || '',
        history: p.history || []
      }));
      const creditTransactions = db.creditTransactions.filter(t => t.sellerId === seller.id).slice(0, 40);
      const creditRequests = db.creditRequests.filter(r => r.sellerId === seller.id).slice(0, 20);
      const notifications = db.notifications.filter(n => n.recipientEmail === seller.email || (user.isAdmin && (n.audience === 'admin' || isAdminEmail(n.recipientEmail))));
      const pendingOrders = db.orders.filter(o => o.sellerId === seller.id && o.status === 'pending_confirmation').length;
      return sendJson(res, 200, {
        serverTime: nowIso(),
        user,
        unlimitedCredits: !!user.isAdmin,
        status: seller.status,
        creditAccount: acct,
        creditTransactions,
        creditRequests,
        products,
        unreadNotifications: notifications.filter(n => !n.read).length,
        pendingOrders,
        checklistItems: REVIEW_CHECKLIST_ITEMS
      });
    }

    if (method === 'POST' && urlPath === '/api/digital/seller/credit-request') {
      if (!checkRateLimit('creq:' + user.email, 10, 60000)) return sendJson(res, 429, { error: 'Too many requests.' });
      const seller = sellerByEmail(user.email);
      if (!seller || seller.status !== 'approved') {
        return sendJson(res, 403, { error: 'Only approved sellers can request listing credits.' });
      }
      const body = await readJsonBody(req, 16 * 1024);
      const credits = Math.round(Number(body.credits) || 0);
      if (credits < 1 || credits > 100) {
        return sendJson(res, 400, { error: 'Select between 1 and 100 listing credits.' });
      }
      const refCode = sanitizeStr(body.refCode || '', 100);
      const note = sanitizeStr(body.note || '', 300);
      const pkg = CREDIT_PACKAGES.find(p => p.credits === credits);
      const amountPhp = pkg ? pkg.price : credits * 10;
      const reqRecord = {
        id: makeId('creq'),
        sellerId: seller.id,
        sellerEmail: seller.email,
        storeName: seller.storeName,
        credits,
        amountPhp,
        refCode,
        note,
        status: 'pending', // 'pending' | 'fulfilled' | 'declined'
        adminNote: '',
        createdAt: nowIso(),
        resolvedAt: ''
      };
      db.creditRequests.unshift(reqRecord);
      addNotification(
        ADMIN_EMAIL,
        'admin',
        'credit_request',
        'Listing credit request received',
        `${seller.storeName} requested ${credits} listing credit${credits === 1 ? '' : 's'} (₱${amountPhp} package)${refCode ? ' · Ref: ' + refCode : ''}.`,
        'credit_request',
        reqRecord.id,
        'creq_' + reqRecord.id
      );
      addAudit(user.email, 'request_credits', 'credit_request', reqRecord.id, `${credits} credits (₱${amountPhp})`, { refCode });
      saveDb(db);
      return sendJson(res, 201, { request: reqRecord, creditRequests: db.creditRequests.filter(r => r.sellerId === seller.id) });
    }

    if (method === 'POST' && urlPath === '/api/digital/seller/apply') {
      if (!checkRateLimit('sapply:' + user.email, 10, 60000)) return sendJson(res, 429, { error: 'Too many requests.' });
      const body = await readJsonBody(req, 8 * 1024 * 1024);
      const fullName = sanitizeStr(body.fullName, 120);
      const contactNumber = sanitizeStr(body.contactNumber, 40);
      const displayName = sanitizeStr(body.displayName, 100);
      const storeName = sanitizeStr(body.storeName, 120);
      const storeDescription = sanitizeStr(body.storeDescription, 800);
      const verificationInfo = sanitizeStr(body.verificationInfo, 800);

      if (!fullName || !contactNumber || !displayName || !storeName || !storeDescription || !verificationInfo) {
        return sendJson(res, 400, { error: 'Please complete all required seller application fields.' });
      }

      let profileImage = sanitizeStr(body.profileImageUrl || '', 300);
      if (body.profileImageUploadKey) {
        profileImage = await readUploadedMediaImage(body.profileImageUploadKey);
      } else if (body.profileImageData) {
        profileImage = storeMediaImage(body.profileImageName || 'avatar.jpg', body.profileImageData);
      }
      let bannerImage = sanitizeStr(body.bannerImageUrl || '', 300);
      if (body.bannerImageUploadKey) {
        bannerImage = await readUploadedMediaImage(body.bannerImageUploadKey);
      } else if (body.bannerImageData) {
        bannerImage = storeMediaImage(body.bannerImageName || 'banner.jpg', body.bannerImageData);
      }
      let verificationDocUrl = sanitizeStr(body.verificationDocUrl || '', 300);
      if (body.verificationDocUploadKey) {
        verificationDocUrl = await readUploadedMediaImage(body.verificationDocUploadKey);
      } else if (body.verificationDocData) {
        verificationDocUrl = storeMediaImage(body.verificationDocName || 'id.jpg', body.verificationDocData);
      }

      let seller = sellerByEmail(user.email);
      if (seller && seller.status === 'approved') {
        return sendJson(res, 400, { error: 'Your seller account is already approved.' });
      }
      if (seller && seller.status === 'suspended') {
        return sendJson(res, 403, { error: 'Your seller account is suspended. Contact the admin.' });
      }

      if (!seller) {
        seller = {
          id: makeId('dsel'),
          email: user.email,
          fullName,
          contactNumber,
          displayName,
          storeName,
          profileImage,
          bannerImage,
          storeDescription,
          verificationInfo,
          verificationDocUrl,
          status: 'pending',
          featured: false,
          topSellerWeek: false,
          adminNote: '',
          rejectionReason: '',
          history: [{ status: 'pending', at: nowIso(), by: user.email, note: 'Seller application submitted.' }],
          createdAt: nowIso(),
          updatedAt: nowIso(),
          approvedAt: ''
        };
        db.sellers.unshift(seller);
        ensureCreditAccount(seller);
      } else {
        Object.assign(seller, {
          fullName, contactNumber, displayName, storeName,
          profileImage: profileImage || seller.profileImage,
          bannerImage: bannerImage || seller.bannerImage || '',
          storeDescription, verificationInfo,
          verificationDocUrl: verificationDocUrl || seller.verificationDocUrl,
          status: 'pending',
          rejectionReason: '',
          updatedAt: nowIso()
        });
        seller.history.unshift({ status: 'pending', at: nowIso(), by: user.email, note: 'Seller application updated/resubmitted.' });
      }

      addNotification(
        seller.email, 'seller', 'seller_submitted',
        'Seller application submitted',
        'Your Digital Products seller application is pending admin verification.',
        'seller', seller.id, ''
      );
      addNotification(
        ADMIN_EMAIL, 'admin', 'new_seller_application',
        'New digital seller application',
        `${storeName} (${user.email}) applied to sell in the Digital Products Portal.`,
        'seller', seller.id, ''
      );
      addAudit(user.email, 'seller_apply', 'seller', seller.id, 'Submitted digital seller application', { storeName });
      saveDb(db);
      return sendJson(res, 200, { seller });
    }

    if (method === 'PATCH' && urlPath === '/api/digital/seller/profile') {
      const seller = sellerByEmail(user.email);
      if (!seller || seller.status !== 'approved') {
        return sendJson(res, 403, { error: 'Only approved sellers can update their storefront profile.' });
      }
      const body = await readJsonBody(req, 12 * 1024 * 1024);
      if (body.displayName) seller.displayName = sanitizeStr(body.displayName, 100);
      if (body.storeName) seller.storeName = sanitizeStr(body.storeName, 120);
      if (body.contactNumber) seller.contactNumber = sanitizeStr(body.contactNumber, 40);
      if (body.storeDescription != null) seller.storeDescription = sanitizeStr(body.storeDescription, 800);
      if (body.profileImageUploadKey) {
        seller.profileImage = await readUploadedMediaImage(body.profileImageUploadKey);
      } else if (body.profileImageData) {
        seller.profileImage = storeMediaImage(body.profileImageName || 'avatar.jpg', body.profileImageData);
      }
      if (body.bannerImageUploadKey) {
        seller.bannerImage = await readUploadedMediaImage(body.bannerImageUploadKey);
      } else if (body.bannerImageData) {
        seller.bannerImage = storeMediaImage(body.bannerImageName || 'banner.jpg', body.bannerImageData);
      }
      seller.updatedAt = nowIso();
      saveDb(db);
      return sendJson(res, 200, { seller });
    }

    if (method === 'POST' && urlPath === '/api/digital/seller/support') {
      const seller = sellerByEmail(user.email);
      const body = await readJsonBody(req, 16 * 1024);
      const subject = sanitizeStr(body.subject, 120);
      const message = sanitizeStr(body.message, 600);
      if (!subject || !message) return sendJson(res, 400, { error: 'Subject and message are required.' });
      const report = {
        id: makeId('rpt'),
        productId: '',
        productName: 'Seller Support: ' + subject,
        sellerId: seller ? seller.id : '',
        reporterEmail: user.email,
        reporterName: seller ? seller.storeName : user.name,
        kind: 'dispute',
        reason: subject,
        details: message,
        status: 'open',
        adminNote: '',
        createdAt: nowIso(),
        resolvedAt: ''
      };
      db.reports.unshift(report);
      addNotification(
        ADMIN_EMAIL, 'admin', 'seller_dispute',
        'Seller support / inquiry received',
        `${user.email}: ${subject}`,
        'report', report.id, 'sup_' + report.id
      );
      saveDb(db);
      return sendJson(res, 201, { ok: true, ticket: report });
    }

    if (method === 'POST' && urlPath === '/api/digital/seller/orders/confirm') {
      const seller = sellerByEmail(user.email);
      if (!seller || seller.status !== 'approved') {
        return sendJson(res, 403, { error: 'Approved seller account required.' });
      }
      const body = await readJsonBody(req, 16 * 1024);
      const orderId = sanitizeStr(body.orderId, 80);
      const order = db.orders.find(o => o.id === orderId && o.sellerId === seller.id);
      if (!order) return sendJson(res, 404, { error: 'Order not found.' });
      if (order.status === 'completed') return sendJson(res, 200, { order });

      order.status = 'completed';
      order.completedAt = nowIso();
      let access = db.downloadAccess.find(a => a.buyerEmail === order.buyerEmail && a.productId === order.productId && !a.revoked);
      if (!access) {
        access = {
          id: makeId('acc'),
          orderId: order.id,
          productId: order.productId,
          buyerEmail: order.buyerEmail,
          downloadCount: 0,
          revoked: false,
          grantedAt: nowIso(),
          lastDownloadedAt: ''
        };
        db.downloadAccess.unshift(access);
      }
      const product = db.products.find(p => p.id === order.productId);
      if (product) product.salesCount = (product.salesCount || 0) + 1;
      addNotification(
        order.buyerEmail, 'user', 'download_unlocked',
        'Digital download unlocked',
        `Your order for "${order.productName}" is confirmed. Download it anytime from your Library.`,
        'product', order.productId, 'unlock_' + order.id
      );
      addAudit(user.email, 'confirm_digital_order', 'order', order.id, 'Seller confirmed digital order & unlocked download', {});
      saveDb(db);
      return sendJson(res, 200, { order, access });
    }

    if (method === 'POST' && urlPath === '/api/digital/seller/products') {
      if (!user.isAdmin && !checkRateLimit('sprod:' + user.email, 25, 60000)) return sendJson(res, 429, { error: 'Too many requests.' });
      const seller = user.isAdmin ? ensureAdminSeller(user) : sellerByEmail(user.email);
      if (!seller || seller.status !== 'approved') {
        return sendJson(res, 403, { error: 'Only admin-approved sellers can submit digital products.' });
      }
      const body = await readJsonBody(req, 48 * 1024 * 1024);
      const name = sanitizeStr(body.name, 140);
      const description = sanitizeStr(body.description, 3000);
      const categoryId = sanitizeStr(body.categoryId, 80);
      const price = Math.max(0, Math.round(Number(body.price) || 0));
      const rawInstructions = sanitizeStr(body.instructions, 2000);
      const instructions = rawInstructions || (user.isAdmin ? 'Download and open the included file using a compatible application.' : '');
      const license = sanitizeStr(body.license || 'Personal Use', 120);
      const submitNow = body.submitForReview !== false;

      if (!name || !description || !categoryId || !instructions) {
        return sendJson(res, 400, { error: 'Product name, description, category, and instructions are required.' });
      }
      const cat = db.categories.find(c => c.id === categoryId && (c.active || user.isAdmin));
      if (!cat) return sendJson(res, 400, { error: 'Select a valid active product category.' });

      if (!body.thumbnailData && !body.thumbnailUploadKey) return sendJson(res, 400, { error: 'Product thumbnail image is required.' });
      if ((!body.fileData && !body.fileUploadKey) || !body.fileName) return sendJson(res, 400, { error: 'Downloadable product file is required.' });

      const thumbnail = body.thumbnailUploadKey
        ? await readUploadedMediaImage(body.thumbnailUploadKey)
        : storeMediaImage(body.thumbnailName || 'thumb.jpg', body.thumbnailData);
      const previewImages = [];
      if (Array.isArray(body.previewImages)) {
        for (const img of body.previewImages.slice(0, MAX_PREVIEW_IMAGES)) {
          if (img && img.uploadKey) previewImages.push(await readUploadedMediaImage(img.uploadKey));
          else if (img && img.data) previewImages.push(storeMediaImage(img.name || 'preview.jpg', img.data));
        }
      }
      const vaultFile = body.fileUploadKey
        ? await readUploadedProductFile(body.fileUploadKey, body.fileName)
        : storeVaultFile(body.fileName, body.fileData);

      const acct = ensureCreditAccount(seller);
      if (submitNow && !user.isAdmin && acct.available < 1) {
        deleteVaultFile(vaultFile.storageKey);
        return sendJson(res, 400, {
          error: 'Insufficient listing credits (need 1 credit = ₱10, or ₱50 for 5 credits). Request credits from admin or save as draft.'
        });
      }

      const directPublish = !!user.isAdmin && submitNow;
      const now = nowIso();
      const product = {
        id: makeId('dprd'),
        sellerId: seller.id,
        sellerEmail: seller.email,
        name,
        description,
        categoryId: cat.id,
        thumbnail,
        previewImages,
        price,
        storageKey: vaultFile.storageKey,
        fileName: vaultFile.fileName,
        fileFormat: vaultFile.fileFormat,
        fileSizeBytes: vaultFile.fileSizeBytes,
        fileSha256: vaultFile.sha256,
        instructions,
        license,
        status: directPublish ? 'published' : (submitNow ? 'submitted' : 'draft'),
        creditState: directPublish ? 'waived' : 'none', // 'none' | 'reserved' | 'consumed' | 'released' | 'waived'
        creditTxId: '',
        featured: !!(user.isAdmin && body.featured),
        downloads: 0,
        salesCount: 0,
        views: 0,
        reviewChecklist: {},
        reviewNote: '',
        history: [{
          status: directPublish ? 'published' : (submitNow ? 'submitted' : 'draft'),
          at: now,
          by: user.email,
          note: directPublish
            ? 'Published live immediately by administrator (no approval required; credits waived).'
            : (submitNow ? 'Product submitted for review (1 listing credit reserved).' : 'Saved as draft.')
        }],
        createdAt: now,
        updatedAt: now,
        publishedAt: directPublish ? now : ''
      };

      if (submitNow && !user.isAdmin) {
        const { tx } = recordCreditTx(seller, 'reserve', -1, 1, 0, user.email, 'Reserved 1 credit on submission: ' + name, product.id, '');
        product.creditState = 'reserved';
        product.creditTxId = tx.id;
        addNotification(
          seller.email, 'seller', 'product_submitted',
          'Product submitted for review',
          `"${name}" is submitted. 1 listing credit is reserved while the admin reviews it.`,
          'product', product.id, 'sub_' + product.id
        );
        addNotification(
          ADMIN_EMAIL, 'admin', 'new_product_submission',
          'New digital product submission',
          `${seller.storeName} submitted "${name}" for review.`,
          'product', product.id, 'admsub_' + product.id
        );
      }

      db.products.unshift(product);
      addAudit(user.email, directPublish ? 'admin_publish_product' : (submitNow ? 'submit_product' : 'save_draft'), 'product', product.id, name, { creditState: product.creditState });
      saveDb(db);
      return sendJson(res, 201, { product: sanitizePublicProduct(product), creditAccount: acct });
    }

    if (method === 'PATCH' && urlPath.startsWith('/api/digital/seller/products/')) {
      const prodId = safeDecode(urlPath.slice('/api/digital/seller/products/'.length));
      const seller = user.isAdmin ? ensureAdminSeller(user) : sellerByEmail(user.email);
      if (!seller || seller.status !== 'approved') {
        return sendJson(res, 403, { error: 'Approved seller account required.' });
      }
      const product = db.products.find(p => p.id === prodId && (p.sellerId === seller.id || user.isAdmin));
      if (!product) return sendJson(res, 404, { error: 'Product not found.' });
      if (product.status === 'suspended' && !user.isAdmin) {
        return sendJson(res, 403, { error: 'Suspended products cannot be edited by the seller.' });
      }

      const body = await readJsonBody(req, 48 * 1024 * 1024);
      if (body.name) product.name = sanitizeStr(body.name, 140);
      if (body.description) product.description = sanitizeStr(body.description, 3000);
      if (body.categoryId) {
        const cat = db.categories.find(c => c.id === body.categoryId && (c.active || user.isAdmin));
        if (!cat) return sendJson(res, 400, { error: 'Invalid category.' });
        product.categoryId = cat.id;
      }
      if (body.price != null) product.price = Math.max(0, Math.round(Number(body.price) || 0));
      if (body.instructions) product.instructions = sanitizeStr(body.instructions, 2000);
      if (body.license) product.license = sanitizeStr(body.license, 120);
      if (user.isAdmin && body.featured !== undefined) product.featured = !!body.featured;
      if (body.thumbnailUploadKey) {
        product.thumbnail = await readUploadedMediaImage(body.thumbnailUploadKey);
      } else if (body.thumbnailData) {
        product.thumbnail = storeMediaImage(body.thumbnailName || 'thumb.jpg', body.thumbnailData);
      }
      if (Array.isArray(body.previewImages)) {
        const nextPreviews = [];
        for (const img of body.previewImages.slice(0, MAX_PREVIEW_IMAGES)) {
          if (typeof img === 'string' && img.startsWith('/api/digital/media/')) nextPreviews.push(img);
          else if (img && img.uploadKey) nextPreviews.push(await readUploadedMediaImage(img.uploadKey));
          else if (img && img.data) nextPreviews.push(storeMediaImage(img.name || 'preview.jpg', img.data));
        }
        product.previewImages = nextPreviews;
      }
      if ((body.fileUploadKey || body.fileData) && body.fileName) {
        const oldKey = product.storageKey;
        const vaultFile = body.fileUploadKey
          ? await readUploadedProductFile(body.fileUploadKey, body.fileName)
          : storeVaultFile(body.fileName, body.fileData);
        product.storageKey = vaultFile.storageKey;
        product.fileName = vaultFile.fileName;
        product.fileFormat = vaultFile.fileFormat;
        product.fileSizeBytes = vaultFile.fileSizeBytes;
        product.fileSha256 = vaultFile.sha256;
        deleteVaultFile(oldKey);
      }

      const acct = ensureCreditAccount(seller);
      const wantSubmit = body.action === 'submit';
      const wantArchive = body.action === 'archive';

      if (wantArchive) {
        if (product.creditState === 'reserved') {
          recordCreditTx(seller, 'release', 1, -1, 0, user.email, 'Released reserved credit on archive: ' + product.name, product.id, '');
          product.creditState = 'released';
        }
        product.status = 'archived';
        product.history.unshift({ status: 'archived', at: nowIso(), by: user.email, note: 'Archived by seller.' });
      } else if (wantSubmit) {
        if (user.isAdmin) {
          product.status = 'published';
          product.publishedAt = product.publishedAt || nowIso();
          if (product.creditState === 'none') product.creditState = 'waived';
          product.reviewNote = '';
          product.history.unshift({
            status: 'published',
            at: nowIso(),
            by: user.email,
            note: 'Published live immediately by administrator (no approval required; credits waived).'
          });
        } else {
          if (['draft', 'rejected', 'archived'].includes(product.status) && product.creditState !== 'reserved' && product.creditState !== 'consumed') {
            if (acct.available < 1) {
              return sendJson(res, 400, { error: 'Insufficient listing credits (need 1 credit = ₱10). Request credits from admin.' });
            }
            const { tx } = recordCreditTx(seller, 'reserve', -1, 1, 0, user.email, 'Reserved 1 credit on submission: ' + product.name, product.id, '');
            product.creditState = 'reserved';
            product.creditTxId = tx.id;
          }
          // Revision resubmission keeps the existing reserved credit (no duplicate deduction!)
          product.status = 'submitted';
          product.reviewNote = '';
          product.history.unshift({
            status: 'submitted',
            at: nowIso(),
            by: user.email,
            note: product.creditState === 'consumed' ? 'Updated listing submitted.' : 'Submitted for admin review (credit reserved).'
          });
          addNotification(
            ADMIN_EMAIL, 'admin', 'new_product_submission',
            'Product submitted for review',
            `${seller.storeName} submitted "${product.name}" for review.`,
            'product', product.id, ''
          );
        }
      } else {
        // Editing an existing listing never consumes another credit!
        product.history.unshift({ status: product.status, at: nowIso(), by: user.email, note: 'Listing details updated by seller.' });
      }

      product.updatedAt = nowIso();
      saveDb(db);
      return sendJson(res, 200, { product: sanitizePublicProduct(product), creditAccount: acct });
    }

    /* ================= ADMIN MANAGEMENT ================= */
    if (urlPath.startsWith('/api/digital/admin/')) {
      if (!user.isAdmin) {
        return sendJson(res, 403, { error: 'Forbidden: administrator access required.' });
      }

      // Recovery fallback: set a temporary password for an account. If no
      // Supabase account exists for the email yet, create it. The admin gives
      // the temporary password to the owner, who signs in and then changes it.
      if (method === 'POST' && urlPath === '/api/digital/admin/temp-password') {
        if (!checkRateLimit('temppass:' + user.email, 40, 60000)) return sendJson(res, 429, { error: 'Too many password resets. Wait a moment.' });
        const body = await readJsonBody(req, 16 * 1024);
        const email = normEmail(body.email);
        if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return sendJson(res, 400, { error: 'Use a valid account email.' });
        if (isAdminEmail(email)) return sendJson(res, 403, { error: 'Owner account password cannot be reset here.' });
        if (!hasRemoteStore()) return sendJson(res, 503, { error: 'Password reset is not set up on the server.' });
        const tempPassword = makeTempPassword();
        const found = await findSupabaseUserByEmail(email);
        let created = false;
        if (found) {
          const upd = await setSupabaseUserPassword(found.id, tempPassword);
          if (!upd.ok) return sendJson(res, 502, { error: upd.error || 'Could not set the temporary password.' });
        } else {
          const made = await createSupabaseUserWithPassword(email, tempPassword, email.split('@')[0]);
          if (!made.ok) return sendJson(res, 502, { error: made.error || 'Could not create the account.' });
          created = true;
        }
        addAudit(user.email, created ? 'create_account_temp_password' : 'set_temp_password', 'account', email, created ? 'Account created with a temporary password by admin' : 'Temporary password set by admin', {});
        saveDb(db);
        return sendJson(res, 200, { ok: true, email, tempPassword, created });
      }

      if (method === 'GET' && urlPath === '/api/digital/admin/overview') {
        const categories = db.categories.slice().sort((a, b) => a.sortOrder - b.sortOrder);
        const sellers = db.sellers.map(s => ({
          ...s,
          creditAccount: ensureCreditAccount(s),
          productCount: db.products.filter(p => p.sellerId === s.id).length
        }));
        const products = db.products.map(p => ({
          ...sanitizePublicProduct(p),
          creditState: p.creditState || 'none',
          reviewChecklist: p.reviewChecklist || {},
          reviewNote: p.reviewNote || '',
          history: p.history || []
        }));
        const notifications = db.notifications.filter(n => n.audience === 'admin');
        const totalRevenue = db.orders.filter(o => o.status === 'completed').reduce((a, o) => a + (Number(o.amount) || 0), 0);
        const byCategory = categories.map(c => ({
          id: c.id, name: c.name, ico: c.ico,
          count: db.products.filter(p => p.categoryId === c.id && p.status === 'published').length
        }));
        return sendJson(res, 200, {
          categories,
          creditPackages: CREDIT_PACKAGES,
          checklistItems: REVIEW_CHECKLIST_ITEMS,
          sellers,
          products,
          creditTransactions: db.creditTransactions,
          creditRequests: db.creditRequests,
          orders: db.orders,
          reports: db.reports,
          notifications,
          auditLogs: db.auditLogs,
          downloadLogs: db.downloadLogs.slice(0, 200),
          analytics: {
            totalSellers: sellers.length,
            pendingSellers: sellers.filter(s => ['pending', 'under_review'].includes(s.status)).length,
            approvedSellers: sellers.filter(s => s.status === 'approved').length,
            suspendedSellers: sellers.filter(s => s.status === 'suspended').length,
            totalProducts: products.length,
            pendingProducts: products.filter(p => ['submitted', 'pending_review', 'revision_required'].includes(p.status)).length,
            publishedProducts: products.filter(p => p.status === 'published').length,
            rejectedProducts: products.filter(p => p.status === 'rejected').length,
            openReports: db.reports.filter(r => ['open', 'reviewing'].includes(r.status)).length,
            totalOrders: db.orders.length,
            totalRevenue,
            totalDownloads: products.reduce((a, p) => a + (p.downloads || 0), 0),
            totalCreditsGranted: Object.values(db.creditAccounts).reduce((a, c) => a + (c.totalGranted || 0), 0),
            totalCreditsUsed: Object.values(db.creditAccounts).reduce((a, c) => a + (c.used || 0), 0),
            byCategory
          }
        });
      }

      // Seller moderation
      if (method === 'POST' && urlPath.startsWith('/api/digital/admin/sellers/')) {
        const sellerId = safeDecode(urlPath.slice('/api/digital/admin/sellers/'.length));
        const seller = db.sellers.find(s => s.id === sellerId);
        if (!seller) return sendJson(res, 404, { error: 'Seller not found.' });
        const body = await readJsonBody(req, 32 * 1024);
        const action = sanitizeStr(body.action, 40);
        const reason = sanitizeStr(body.reason || body.note || '', 400);

        if (action === 'approve') {
          seller.status = 'approved';
          seller.approvedAt = seller.approvedAt || nowIso();
          seller.rejectionReason = '';
          seller.adminNote = reason;
          ensureCreditAccount(seller);
          seller.history.unshift({ status: 'approved', at: nowIso(), by: user.email, note: reason || 'Seller verified and approved.' });
          addNotification(seller.email, 'seller', 'seller_approved', 'Seller verification approved', 'Your Digital Products seller account is approved! You can now manage listing credits and submit digital products.', 'seller', seller.id, '');
          addAudit(user.email, 'approve_seller', 'seller', seller.id, reason || 'Approved digital seller', { storeName: seller.storeName });
        } else if (action === 'reject') {
          const finalReason = reason || 'Declined by administrator.';
          seller.status = 'rejected';
          seller.rejectionReason = finalReason;
          seller.history.unshift({ status: 'rejected', at: nowIso(), by: user.email, note: finalReason });
          addNotification(seller.email, 'seller', 'seller_rejected', 'Seller application rejected', 'Reason: ' + finalReason, 'seller', seller.id, '');
          addAudit(user.email, 'reject_seller', 'seller', seller.id, finalReason, { storeName: seller.storeName });
        } else if (action === 'request_info') {
          const finalReason = reason || 'Please provide additional verification details.';
          seller.status = 'under_review';
          seller.adminNote = finalReason;
          seller.history.unshift({ status: 'under_review', at: nowIso(), by: user.email, note: finalReason });
          addNotification(seller.email, 'seller', 'seller_info_requested', 'Additional seller information requested', finalReason, 'seller', seller.id, '');
          addAudit(user.email, 'request_seller_info', 'seller', seller.id, finalReason, {});
        } else if (action === 'suspend') {
          const finalReason = reason || 'Suspended by administrator.';
          seller.status = 'suspended';
          seller.adminNote = finalReason;
          seller.history.unshift({ status: 'suspended', at: nowIso(), by: user.email, note: finalReason });
          addNotification(seller.email, 'seller', 'seller_suspended', 'Seller account suspended', 'Reason: ' + finalReason, 'seller', seller.id, '');
          addAudit(user.email, 'suspend_seller', 'seller', seller.id, finalReason, {});
        } else if (action === 'reactivate') {
          seller.status = 'approved';
          seller.adminNote = reason || 'Reactivated by admin.';
          seller.history.unshift({ status: 'approved', at: nowIso(), by: user.email, note: seller.adminNote });
          addNotification(seller.email, 'seller', 'seller_reactivated', 'Seller account reactivated', seller.adminNote, 'seller', seller.id, '');
          addAudit(user.email, 'reactivate_seller', 'seller', seller.id, seller.adminNote, {});
        } else if (action === 'toggle_feature') {
          seller.featured = !seller.featured;
          addAudit(user.email, 'toggle_feature_seller', 'seller', seller.id, seller.featured ? 'Featured seller' : 'Unfeatured seller', {});
        } else if (action === 'set_top_seller') {
          const next = !seller.topSellerWeek;
          db.sellers.forEach(x => { x.topSellerWeek = false; });
          seller.topSellerWeek = next;
          addAudit(user.email, 'set_top_seller_week', 'seller', seller.id, next ? 'Spotlighted as Top Seller of the Week' : 'Cleared Top Seller of the Week pin', {});
        } else {
          return sendJson(res, 400, { error: 'Unknown seller action.' });
        }

        seller.updatedAt = nowIso();
        saveDb(db);
        return sendJson(res, 200, { seller });
      }

      // Listing credit grants & manual adjustments (no payment processing!)
      if (method === 'POST' && urlPath === '/api/digital/admin/credits') {
        const body = await readJsonBody(req, 32 * 1024);
        const sellerId = sanitizeStr(body.sellerId, 80);
        const seller = db.sellers.find(s => s.id === sellerId);
        if (!seller) return sendJson(res, 404, { error: 'Seller not found.' });
        if (seller.status !== 'approved') {
          return sendJson(res, 400, { error: 'Only approved sellers can receive listing credits.' });
        }
        const delta = Math.round(Number(body.amount) || 0);
        const mode = body.mode === 'adjust' ? 'adjust' : 'grant';
        const reason = sanitizeStr(body.reason, 300);
        const refCode = sanitizeStr(body.refCode || '', 100);

        if (!delta) return sendJson(res, 400, { error: 'Credit amount must be non-zero.' });
        if (mode === 'grant' && delta < 0) return sendJson(res, 400, { error: 'Grant amount must be positive.' });
        if (!reason) return sendJson(res, 400, { error: 'A reason is required for every credit adjustment.' });

        const { acct, tx } = recordCreditTx(seller, mode, delta, 0, 0, user.email, reason, '', refCode);
        const requestId = sanitizeStr(body.requestId || '', 80);
        if (requestId) {
          const creq = db.creditRequests.find(r => r.id === requestId && r.sellerId === seller.id);
          if (creq) {
            creq.status = 'fulfilled';
            creq.adminNote = reason;
            creq.resolvedAt = nowIso();
          }
        }
        if (delta > 0) {
          addNotification(
            seller.email, 'seller', 'credits_granted',
            'Listing credits granted',
            `${delta} listing credit${delta === 1 ? '' : 's'} added to your account (${reason}). Available balance: ${acct.available}.`,
            'credits', tx.id, ''
          );
        }
        addAudit(user.email, mode === 'grant' ? 'grant_credits' : 'adjust_credits', 'credit_account', seller.id, reason, { delta, refCode, requestId, balanceAfter: acct });
        saveDb(db);
        return sendJson(res, 200, { creditAccount: acct, transaction: tx });
      }

      if (method === 'POST' && urlPath.startsWith('/api/digital/admin/credit-requests/')) {
        const reqId = safeDecode(urlPath.slice('/api/digital/admin/credit-requests/'.length));
        const creq = db.creditRequests.find(r => r.id === reqId);
        if (!creq) return sendJson(res, 404, { error: 'Credit request not found.' });
        const body = await readJsonBody(req, 16 * 1024);
        const note = sanitizeStr(body.reason || 'Declined by admin.', 300);
        creq.status = 'declined';
        creq.adminNote = note;
        creq.resolvedAt = nowIso();
        addNotification(creq.sellerEmail, 'seller', 'credit_request_declined', 'Listing credit request update', note, 'credits', creq.id, '');
        addAudit(user.email, 'decline_credit_request', 'credit_request', creq.id, note, {});
        saveDb(db);
        return sendJson(res, 200, { request: creq });
      }

      // Product review & lifecycle transitions
      if (method === 'POST' && urlPath.startsWith('/api/digital/admin/products/')) {
        const prodId = safeDecode(urlPath.slice('/api/digital/admin/products/'.length));
        const product = db.products.find(p => p.id === prodId);
        if (!product) return sendJson(res, 404, { error: 'Product not found.' });
        const seller = db.sellers.find(s => s.id === product.sellerId);
        if (!seller) return sendJson(res, 404, { error: 'Owning seller not found.' });

        const body = await readJsonBody(req, 32 * 1024);
        const action = sanitizeStr(body.action, 40);
        const reason = sanitizeStr(body.reason || body.note || '', 400);
        if (body.checklist && typeof body.checklist === 'object') {
          product.reviewChecklist = body.checklist;
        }

        if (action === 'start_review') {
          product.status = 'pending_review';
          product.history.unshift({ status: 'pending_review', at: nowIso(), by: user.email, note: reason || 'Admin began review.' });
          addNotification(seller.email, 'seller', 'product_under_review', 'Product under review', `"${product.name}" is now under admin review.`, 'product', product.id, '');
          addAudit(user.email, 'start_product_review', 'product', product.id, reason || 'Started review', {});
        } else if (action === 'approve' || action === 'publish') {
          // Consume reserved credit ONLY once!
          if (product.creditState === 'reserved') {
            recordCreditTx(seller, 'consume', 0, -1, 1, user.email, 'Consumed 1 credit on approval/publication: ' + product.name, product.id, '');
            product.creditState = 'consumed';
          }
          product.status = action === 'approve' ? 'approved' : 'published';
          if (product.status === 'published' && !product.publishedAt) product.publishedAt = nowIso();
          product.reviewNote = reason;
          product.history.unshift({ status: product.status, at: nowIso(), by: user.email, note: reason || (product.status === 'published' ? 'Approved and published.' : 'Approved by admin.') });
          addNotification(
            seller.email, 'seller', product.status === 'published' ? 'product_published' : 'product_approved',
            product.status === 'published' ? 'Product approved & published' : 'Product approved',
            `"${product.name}" has been ${product.status === 'published' ? 'approved and published in the Digital Products Portal' : 'approved'}.`,
            'product', product.id, ''
          );
          addAudit(user.email, product.status === 'published' ? 'publish_product' : 'approve_product', 'product', product.id, reason || 'Approved', { creditState: product.creditState });
        } else if (action === 'request_revision') {
          const finalReason = reason || 'Revisions requested by administrator.';
          // Keep reserved credit intact!
          product.status = 'revision_required';
          product.reviewNote = finalReason;
          product.history.unshift({ status: 'revision_required', at: nowIso(), by: user.email, note: finalReason });
          addNotification(seller.email, 'seller', 'product_revision', 'Product revision requested', `"${product.name}" needs revisions: ${finalReason} (Your reserved credit remains held.)`, 'product', product.id, '');
          addAudit(user.email, 'request_product_revision', 'product', product.id, finalReason, {});
        } else if (action === 'reject') {
          const finalReason = reason || 'Declined by administrator.';
          // Release reserved credit back to available!
          if (product.creditState === 'reserved') {
            recordCreditTx(seller, 'release', 1, -1, 0, user.email, 'Released 1 credit on rejection: ' + product.name, product.id, '');
            product.creditState = 'released';
          }
          product.status = 'rejected';
          product.reviewNote = finalReason;
          product.history.unshift({ status: 'rejected', at: nowIso(), by: user.email, note: finalReason });
          addNotification(seller.email, 'seller', 'product_rejected', 'Product rejected', `"${product.name}" was rejected: ${finalReason}. Any reserved listing credit has been released back to your balance.`, 'product', product.id, '');
          addAudit(user.email, 'reject_product', 'product', product.id, finalReason, { creditState: product.creditState });
        } else if (action === 'unpublish') {
          product.status = 'approved';
          product.history.unshift({ status: 'approved', at: nowIso(), by: user.email, note: reason || 'Unpublished by admin.' });
          addAudit(user.email, 'unpublish_product', 'product', product.id, reason || 'Unpublished', {});
        } else if (action === 'suspend') {
          const finalReason = reason || 'Suspended by administrator.';
          if (product.creditState === 'reserved') {
            recordCreditTx(seller, 'release', 1, -1, 0, user.email, 'Released 1 credit on suspension: ' + product.name, product.id, '');
            product.creditState = 'released';
          }
          product.status = 'suspended';
          product.reviewNote = finalReason;
          product.history.unshift({ status: 'suspended', at: nowIso(), by: user.email, note: finalReason });
          addNotification(seller.email, 'seller', 'product_suspended', 'Product suspended', `"${product.name}" was suspended: ${finalReason}`, 'product', product.id, '');
          addAudit(user.email, 'suspend_product', 'product', product.id, finalReason, {});
        } else if (action === 'restore') {
          product.status = 'published';
          if (!product.publishedAt) product.publishedAt = nowIso();
          product.reviewNote = reason || 'Restored by admin.';
          product.history.unshift({ status: 'published', at: nowIso(), by: user.email, note: product.reviewNote });
          addAudit(user.email, 'restore_product', 'product', product.id, product.reviewNote, {});
        } else if (action === 'toggle_feature') {
          product.featured = !product.featured;
          addAudit(user.email, 'toggle_feature_product', 'product', product.id, product.featured ? 'Featured product' : 'Unfeatured product', {});
        } else {
          return sendJson(res, 400, { error: 'Unknown product action.' });
        }

        product.updatedAt = nowIso();
        saveDb(db);
        return sendJson(res, 200, { product: sanitizePublicProduct(product), creditAccount: ensureCreditAccount(seller) });
      }

      // Admin confirm order
      if (method === 'POST' && urlPath === '/api/digital/admin/orders/confirm') {
        const body = await readJsonBody(req, 16 * 1024);
        const order = db.orders.find(o => o.id === sanitizeStr(body.orderId, 80));
        if (!order) return sendJson(res, 404, { error: 'Order not found.' });
        order.status = 'completed';
        order.completedAt = nowIso();
        let access = db.downloadAccess.find(a => a.buyerEmail === order.buyerEmail && a.productId === order.productId && !a.revoked);
        if (!access) {
          access = {
            id: makeId('acc'),
            orderId: order.id,
            productId: order.productId,
            buyerEmail: order.buyerEmail,
            downloadCount: 0,
            revoked: false,
            grantedAt: nowIso(),
            lastDownloadedAt: ''
          };
          db.downloadAccess.unshift(access);
        }
        const product = db.products.find(p => p.id === order.productId);
        if (product) product.salesCount = (product.salesCount || 0) + 1;
        addNotification(order.buyerEmail, 'user', 'download_unlocked', 'Digital download unlocked', `Admin confirmed your order for "${order.productName}".`, 'product', order.productId, 'unlock_' + order.id);
        addAudit(user.email, 'admin_confirm_order', 'order', order.id, 'Admin confirmed digital order', {});
        saveDb(db);
        return sendJson(res, 200, { order, access });
      }

      // Categories management
      if (method === 'POST' && urlPath === '/api/digital/admin/categories') {
        const body = await readJsonBody(req, 16 * 1024);
        const action = body.action || 'upsert';
        if (action === 'toggle') {
          const cat = db.categories.find(c => c.id === body.id);
          if (!cat) return sendJson(res, 404, { error: 'Category not found.' });
          cat.active = !cat.active;
          addAudit(user.email, 'toggle_category', 'category', cat.id, cat.active ? 'Enabled' : 'Disabled', {});
        } else {
          const name = sanitizeStr(body.name, 80);
          const ico = sanitizeStr(body.ico || '📦', 12);
          const sortOrder = Number(body.sortOrder) || (db.categories.length + 1);
          if (!name) return sendJson(res, 400, { error: 'Category name is required.' });
          const existing = body.id ? db.categories.find(c => c.id === body.id) : null;
          if (existing) {
            existing.name = name;
            existing.ico = ico;
            existing.sortOrder = sortOrder;
            addAudit(user.email, 'update_category', 'category', existing.id, name, {});
          } else {
            const cat = {
              id: makeId('dp_cat'),
              slug: name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''),
              name, ico, active: true, sortOrder
            };
            db.categories.push(cat);
            addAudit(user.email, 'create_category', 'category', cat.id, name, {});
          }
        }
        saveDb(db);
        return sendJson(res, 200, { categories: db.categories });
      }

      // Reports & complaints moderation
      if (method === 'POST' && urlPath.startsWith('/api/digital/admin/reports/')) {
        const rptId = safeDecode(urlPath.slice('/api/digital/admin/reports/'.length));
        const rpt = db.reports.find(r => r.id === rptId);
        if (!rpt) return sendJson(res, 404, { error: 'Report not found.' });
        const body = await readJsonBody(req, 16 * 1024);
        const nextStatus = ['open', 'reviewing', 'resolved', 'dismissed'].includes(body.status) ? body.status : 'resolved';
        rpt.status = nextStatus;
        rpt.adminNote = sanitizeStr(body.adminNote || '', 400);
        if (['resolved', 'dismissed'].includes(nextStatus)) rpt.resolvedAt = nowIso();
        addAudit(user.email, 'update_report', 'report', rpt.id, `${nextStatus}: ${rpt.adminNote}`, {});
        saveDb(db);
        return sendJson(res, 200, { report: rpt });
      }
    }

    return sendJson(res, 404, { error: 'Digital API route not found.' });
  } catch (err) {
    const code = err.statusCode || 500;
    return sendJson(res, code, { error: err.message || 'Server error.' });
  }
}

function addSharedNotification(recipientEmail, audience, type, title, message, refType, refId, dedupeKey) {
  addNotification(recipientEmail, audience, type, title, message, refType, refId, dedupeKey);
  saveDb(db);
}

const shared = {
  DATA_DIR,
  VAULT_DIR,
  MEDIA_DIR,
  ADMIN_EMAIL,
  ADMIN_EMAILS,
  CREDIT_PACKAGES,
  BLOCKED_EXTS,
  nowIso,
  todayDate,
  normEmail,
  isAdminEmail,
  makeId,
  sanitizeStr,
  safeDecode,
  checkRateLimit,
  clientIp,
  clientRateKey,
  readJsonBody,
  sendJson,
  verifyMutationOrigin,
  getSessionUser,
  resolveSessionUser,
  decodeBase64Payload,
  validateSafeBuffer,
  storeMediaImage,
  queueStorageUpload,
  queueStorageDelete,
  fetchStoredObject,
  fetchUploadedBuffer,
  readUploadedMediaImage,
  isSafeUploadKey,
  deleteVaultFile,
  addSharedNotification,
  adminHasCredential,
  hasRemoteStore,
  getStorageMode,
  SUPABASE_URL,
  remoteHeaders,
  remoteReadStoreResult,
  queueRemoteSave,
  queueRemoteSyncServiceCategories,
  flushRemoteSaves,
  ensureDigitalHydrated,
  registerHydrateHook,
  remoteWriteMark,
  markStoreRead
};

module.exports = { handleDigitalApi, shared };

