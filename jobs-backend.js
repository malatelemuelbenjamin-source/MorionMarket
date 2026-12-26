// MorionMarket — Post & Jobs Portal Backend API (zero external dependencies).
// Native extension of MorionMarket coexisting with physical stores, Digital Products Portal,
// and Verified Services Portal without modifying any of their tables or records.
// Default listing policy: ₱10 per new job or advertisement post (admin-configurable).
// No unauthorized payment gateway, checkout integration, or webhooks — manual listing-fee
// records and optional listing-credit accounting only.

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
  todayDate,
  normEmail,
  makeId,
  sanitizeStr,
  checkRateLimit,
  clientIp,
  clientRateKey,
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
  ensureDigitalHydrated,
  registerHydrateHook,
  remoteWriteMark,
  markStoreRead
} = shared;

const JOBS_DB_FILE = path.resolve(DATA_DIR, 'jobs-db.json');
const JOBS_BACKUP_FILE = path.resolve(DATA_DIR, 'jobs-db.bak.json');

const MARINDUQUE_TOWNS = ['Boac', 'Mogpog', 'Gasan', 'Buenavista', 'Torrijos', 'Santa Cruz'];
const DEFAULT_PROVINCE = 'Marinduque';

const EMPLOYMENT_TYPES = [
  'full-time', 'part-time', 'contract', 'freelance', 'internship', 'temporary', 'seasonal'
];

const WORK_SETUPS = ['onsite', 'hybrid', 'remote'];

const AD_DURATIONS = [7, 14, 30, 60];

const APPLICATION_STATUSES = [
  'submitted',
  'under_review',
  'shortlisted',
  'interview_scheduled',
  'interview_completed',
  'accepted',
  'rejected',
  'withdrawn'
];

const MAX_AD_IMAGES = 6;
const MAX_CV_BYTES = 10 * 1024 * 1024; // 10 MB

const ALLOWED_CV_MIMES = new Map([
  ['application/pdf', { ext: '.pdf', contentType: 'application/pdf' }],
  ['application/msword', { ext: '.doc', contentType: 'application/msword' }],
  ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', {
    ext: '.docx',
    contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  }],
  ['image/jpeg', { ext: '.jpg', contentType: 'image/jpeg' }],
  ['image/jpg', { ext: '.jpg', contentType: 'image/jpeg' }],
  ['image/png', { ext: '.png', contentType: 'image/png' }]
]);

const ALLOWED_CV_EXT_CT = {
  '.pdf': 'application/pdf',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png'
};

const DEFAULT_JOB_CATEGORIES = [
  { id: 'jb_cat_gov', group: 'job', slug: 'government-public-service', name: 'Government and Public Service', ico: '🏛️', description: 'LGU, agencies, barangay, and civil service vacancies.', active: true, sortOrder: 1 },
  { id: 'jb_cat_office', group: 'job', slug: 'office-administration', name: 'Office and Administration', ico: '🗂️', description: 'Clerks, receptionists, encoders, HR, and admin staff.', active: true, sortOrder: 2 },
  { id: 'jb_cat_edu', group: 'job', slug: 'education-teaching', name: 'Education and Teaching', ico: '🎓', description: 'Teachers, tutors, instructors, and school support roles.', active: true, sortOrder: 3 },
  { id: 'jb_cat_health', group: 'job', slug: 'healthcare-medical', name: 'Healthcare and Medical', ico: '🩺', description: 'Nurses, midwives, pharmacy assistants, clinic and lab staff.', active: true, sortOrder: 4 },
  { id: 'jb_cat_eng', group: 'job', slug: 'engineering', name: 'Engineering', ico: '📐', description: 'Civil, electrical, mechanical, and site engineering roles.', active: true, sortOrder: 5 },
  { id: 'jb_cat_const', group: 'job', slug: 'construction', name: 'Construction', ico: '🏗️', description: 'Masons, carpenters, foremen, welders, and helpers.', active: true, sortOrder: 6 },
  { id: 'jb_cat_it', group: 'job', slug: 'it-technology', name: 'IT and Technology', ico: '💻', description: 'Developers, IT support, networking, and technicians.', active: true, sortOrder: 7 },
  { id: 'jb_cat_cs', group: 'job', slug: 'customer-service', name: 'Customer Service', ico: '🎧', description: 'Support specialists, cashiers, and front-desk reps.', active: true, sortOrder: 8 },
  { id: 'jb_cat_sales', group: 'job', slug: 'sales-marketing', name: 'Sales and Marketing', ico: '📣', description: 'Sales associates, merchandisers, agents, and digital marketers.', active: true, sortOrder: 9 },
  { id: 'jb_cat_hosp', group: 'job', slug: 'hospitality-tourism', name: 'Hospitality and Tourism', ico: '🏨', description: 'Resorts, hotels, housekeeping, and tour guides.', active: true, sortOrder: 10 },
  { id: 'jb_cat_food', group: 'job', slug: 'food-restaurant', name: 'Food and Restaurant', ico: '🍽️', description: 'Cooks, bakers, baristas, servers, and kitchen crew.', active: true, sortOrder: 11 },
  { id: 'jb_cat_trans', group: 'job', slug: 'transportation-logistics', name: 'Transportation and Logistics', ico: '🚚', description: 'Drivers, riders, dispatchers, and warehouse crew.', active: true, sortOrder: 12 },
  { id: 'jb_cat_agri', group: 'job', slug: 'agriculture-fisheries', name: 'Agriculture and Fisheries', ico: '🌾', description: 'Farm caretakers, agribusiness, aquaculture, and fisheries.', active: true, sortOrder: 13 },
  { id: 'jb_cat_skilled', group: 'job', slug: 'skilled-workers', name: 'Skilled Workers', ico: '🔧', description: 'Electricians, plumbers, mechanics, AC techs, and tailors.', active: true, sortOrder: 14 },
  { id: 'jb_cat_freelance', group: 'job', slug: 'freelance', name: 'Freelance', ico: '✍️', description: 'Project-based design, video, writing, and consulting.', active: true, sortOrder: 15 },
  { id: 'jb_cat_remote', group: 'job', slug: 'remote-work', name: 'Remote Work', ico: '🌐', description: 'Work-from-home virtual assistants, BPO, and online roles.', active: true, sortOrder: 16 },
  { id: 'jb_cat_parttime', group: 'job', slug: 'part-time', name: 'Part-Time', ico: '⏱️', description: 'Flexible shifts, weekend help, and student-friendly roles.', active: true, sortOrder: 17 },
  { id: 'jb_cat_fulltime', group: 'job', slug: 'full-time', name: 'Full-Time', ico: '💼', description: 'Regular full-time employment opportunities.', active: true, sortOrder: 18 },
  { id: 'jb_cat_seasonal', group: 'job', slug: 'seasonal-temporary', name: 'Seasonal and Temporary Work', ico: '📅', description: 'Fiesta, harvest, holiday, and short-term staffing.', active: true, sortOrder: 19 }
];

const DEFAULT_AD_CATEGORIES = [
  { id: 'ad_cat_biz', group: 'ad', slug: 'business-announcements', name: 'Business Announcements', ico: '📢', description: 'Store openings, branch updates, hours, and official notices.', active: true, sortOrder: 1 },
  { id: 'ad_cat_promo', group: 'ad', slug: 'local-business-promotions', name: 'Local Business Promotions', ico: '🏷️', description: 'Sales, discounts, grand opening promos, and bundles.', active: true, sortOrder: 2 },
  { id: 'ad_cat_hiring', group: 'ad', slug: 'hiring-announcements', name: 'Hiring Announcements', ico: '📋', description: 'Job fairs, walk-in interview notices, and mass hiring flyers.', active: true, sortOrder: 3 },
  { id: 'ad_cat_comm', group: 'ad', slug: 'community-announcements', name: 'Community Announcements', ico: '🤝', description: 'Barangay drives, civic initiatives, and public advisories.', active: true, sortOrder: 4 },
  { id: 'ad_cat_events', group: 'ad', slug: 'events-activities', name: 'Events and Activities', ico: '🎉', description: 'Town events, concerts, sports leagues, and trade fairs.', active: true, sortOrder: 5 },
  { id: 'ad_cat_train', group: 'ad', slug: 'training-seminars', name: 'Training and Seminars', ico: '🧑‍🏫', description: 'TESDA trainings, workshops, livelihood sessions, and talks.', active: true, sortOrder: 6 },
  { id: 'ad_cat_edu', group: 'ad', slug: 'educational-opportunities', name: 'Educational Opportunities', ico: '📚', description: 'Enrollments, scholarships, review centers, and tutorials.', active: true, sortOrder: 7 },
  { id: 'ad_cat_intern', group: 'ad', slug: 'internship-opportunities', name: 'Internship Opportunities', ico: '🪪', description: 'OJT placements, immersion programs, and apprenticeships.', active: true, sortOrder: 8 },
  { id: 'ad_cat_fproj', group: 'ad', slug: 'freelance-projects', name: 'Freelance Projects', ico: '🎯', description: 'Short-term commissions, bids, and creative project calls.', active: true, sortOrder: 9 },
  { id: 'ad_cat_other', group: 'ad', slug: 'other-approved-ads', name: 'Other Approved Advertisements', ico: '📰', description: 'Other legitimate local notices subject to admin review.', active: true, sortOrder: 10 }
];

const DEFAULT_CATEGORIES = [...DEFAULT_JOB_CATEGORIES, ...DEFAULT_AD_CATEGORIES];

/* ---------- storage bootstrap & persistence ---------- */
function ensureDirs() {
  for (const dir of [DATA_DIR, VAULT_DIR, MEDIA_DIR]) {
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  }
}

function emptyJobsDb() {
  return {
    version: 1,
    createdAt: nowIso(),
    updatedAt: nowIso(),
    settings: {
      listingFeePhp: 10,
      defaultAdDays: 30,
      updatedBy: '',
      updatedAt: nowIso()
    },
    categories: DEFAULT_CATEGORIES.map(c => ({ ...c })),
    employers: [],
    seekers: [],
    privateCvs: [],
    jobs: [],
    jobHistory: [],
    savedJobs: [], // { userEmail, jobId, createdAt }
    applications: [],
    applicationHistory: [],
    ads: [],
    feeRecords: [],
    creditAccounts: [],
    creditTransactions: [],
    creditRequests: [],
    reports: [],
    auditLogs: []
  };
}

function mergeWithDefaults(parsed) {
  const base = emptyJobsDb();
  const merged = { ...base, ...(parsed || {}) };
  merged.settings = {
    ...base.settings,
    ...(parsed && parsed.settings ? parsed.settings : {})
  };
  if (typeof merged.settings.listingFeePhp !== 'number' || Number.isNaN(merged.settings.listingFeePhp) || merged.settings.listingFeePhp < 0) {
    merged.settings.listingFeePhp = 10;
  }
  if (!Array.isArray(merged.categories) || !merged.categories.length) {
    merged.categories = base.categories;
  } else {
    const hasJob = merged.categories.some(c => c.group === 'job');
    const hasAd = merged.categories.some(c => c.group === 'ad');
    if (!hasJob) merged.categories.push(...DEFAULT_JOB_CATEGORIES.map(c => ({ ...c })));
    if (!hasAd) merged.categories.push(...DEFAULT_AD_CATEGORIES.map(c => ({ ...c })));
  }
  return merged;
}

function writeJobsDbDiskOnly(obj) {
  ensureDirs();
  obj.updatedAt = nowIso();
  const payload = JSON.stringify(obj, null, 2);
  const tmp = JOBS_DB_FILE + '.' + process.pid + '.' + Date.now() + '.tmp';
  fs.writeFileSync(tmp, payload, { mode: 0o600 });
  if (fs.existsSync(JOBS_DB_FILE)) {
    try { fs.copyFileSync(JOBS_DB_FILE, JOBS_BACKUP_FILE); } catch (e) { /* ignore */ }
  }
  fs.renameSync(tmp, JOBS_DB_FILE);
}

function loadJobsDb() {
  ensureDirs();
  if (!fs.existsSync(JOBS_DB_FILE)) {
    const fresh = emptyJobsDb();
    writeJobsDbDiskOnly(fresh);
    return fresh;
  }
  try {
    return mergeWithDefaults(JSON.parse(fs.readFileSync(JOBS_DB_FILE, 'utf8')));
  } catch (e) {
    if (fs.existsSync(JOBS_BACKUP_FILE)) {
      try {
        return mergeWithDefaults(JSON.parse(fs.readFileSync(JOBS_BACKUP_FILE, 'utf8')));
      } catch (e2) { /* ignore */ }
    }
    return emptyJobsDb();
  }
}

function saveJobsDb(obj) {
  writeJobsDbDiskOnly(obj);
  queueRemoteSave('jobs_db', obj);
}

const jdb = loadJobsDb();

const REMOTE_TTL_MS = 2000;
let lastHydratedAt = 0;
let hydratePromise = null;

async function ensureJobsHydrated(force) {
  if (!hasRemoteStore()) return { ok: true };
  const now = Date.now();
  if (!force && lastHydratedAt && (now - lastHydratedAt) < REMOTE_TTL_MS) return { ok: true };
  if (hydratePromise) return hydratePromise;
  hydratePromise = (async () => {
    const read = await remoteReadStoreResult('jobs_db');
    if (!read.ok) {
      markStoreRead('jobs_db', false);
      lastHydratedAt = 0;
      return { ok: false, error: read.error || 'Remote snapshot could not be read.' };
    }
    const remote = read.payload;
    if (remote) {
      Object.assign(jdb, mergeWithDefaults(remote));
      try { writeJobsDbDiskOnly(jdb); } catch (e) { /* ignore */ }
    }
    markStoreRead('jobs_db', true);
    lastHydratedAt = Date.now();
    return { ok: true };
  })().finally(() => {
    hydratePromise = null;
  });
  return hydratePromise;
}

registerHydrateHook('jobs_db', () => ensureJobsHydrated(true));

/* ---------- helpers ---------- */
function safeDecode(v) {
  try { return decodeURIComponent(String(v || '')); } catch (e) { return String(v || ''); }
}

function safeExternalUrl(val) {
  const s = sanitizeStr(val, 400);
  if (!s) return '';
  try {
    const u = new URL(s);
    if (u.protocol === 'http:' || u.protocol === 'https:') return u.toString();
  } catch (e) { /* invalid url */ }
  return '';
}

function safeMediaOrHttpsUrl(val) {
  const s = String(val || '').trim();
  if (!s) return '';
  if (s.startsWith('/api/digital/media/') && !s.includes('..')) return s.slice(0, 300);
  return safeExternalUrl(s);
}

function cleanTags(val, maxItems = 20, maxLen = 48) {
  const arr = Array.isArray(val) ? val : String(val || '').split(',');
  const out = [];
  const seen = new Set();
  for (const raw of arr) {
    const s = sanitizeStr(raw, maxLen);
    const key = s.toLowerCase();
    if (!s || seen.has(key)) continue;
    seen.add(key);
    out.push(s);
    if (out.length >= maxItems) break;
  }
  return out;
}

function makeSlug(name) {
  return String(name || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 64);
}

function listingFeePhp() {
  const n = Number(jdb.settings && jdb.settings.listingFeePhp);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : 10;
}

function getCreditPackages() {
  const fee = listingFeePhp() || 10;
  return [
    { id: 'jpkg_1', credits: 1, amount: fee * 1, label: `1 Post Credit — ₱${fee * 1}`, tag: 'Single' },
    { id: 'jpkg_5', credits: 5, amount: fee * 5, label: `5 Post Credits — ₱${fee * 5}`, tag: 'Starter' },
    { id: 'jpkg_10', credits: 10, amount: fee * 10, label: `10 Post Credits — ₱${fee * 10}`, tag: 'Growing' },
    { id: 'jpkg_20', credits: 20, amount: fee * 20, label: `20 Post Credits — ₱${fee * 20}`, tag: 'Employer' },
    { id: 'jpkg_50', credits: 50, amount: fee * 50, label: `50 Post Credits — ₱${fee * 50}`, tag: 'Agency' }
  ];
}

function mapById(list) {
  const m = new Map();
  for (const item of list) m.set(item.id, item);
  return m;
}

function formatSalaryDisplay(minVal, maxVal, note) {
  const min = Number(minVal);
  const max = Number(maxVal);
  const fmt = n => '₱' + Math.round(n).toLocaleString('en-PH');
  if (min > 0 && max > 0 && max >= min) return `${fmt(min)} – ${fmt(max)}${note ? ' ' + note : ''}`;
  if (min > 0) return `From ${fmt(min)}${note ? ' ' + note : ''}`;
  if (max > 0) return `Up to ${fmt(max)}${note ? ' ' + note : ''}`;
  return note || 'Salary discussed during interview';
}

function makeFeeRef() {
  const stamp = todayDate().replace(/-/g, '');
  const code = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `JBF-${stamp}-${code}`;
}

function addJobAudit(actorEmail, action, targetType, targetId, reason, meta) {
  jdb.auditLogs.unshift({
    id: makeId('jaud'),
    actorEmail: normEmail(actorEmail),
    action,
    targetType,
    targetId: String(targetId || ''),
    reason: sanitizeStr(reason || '', 500),
    meta: meta || {},
    createdAt: nowIso()
  });
  if (jdb.auditLogs.length > 2000) jdb.auditLogs.length = 2000;
}

function addJobHistory(jobId, actorEmail, action, note) {
  jdb.jobHistory.unshift({
    id: makeId('jhist'),
    jobId,
    actorEmail: normEmail(actorEmail),
    action,
    note: sanitizeStr(note || '', 300),
    createdAt: nowIso()
  });
  if (jdb.jobHistory.length > 2500) jdb.jobHistory.length = 2500;
}

function addAppHistory(applicationId, fromStatus, toStatus, actorEmail, note) {
  jdb.applicationHistory.push({
    id: makeId('ahist'),
    applicationId,
    fromStatus: fromStatus || '',
    toStatus,
    actorEmail: normEmail(actorEmail),
    note: sanitizeStr(note || '', 400),
    createdAt: nowIso()
  });
}

function ensureCreditAccount(email) {
  const e = normEmail(email);
  let acc = jdb.creditAccounts.find(a => normEmail(a.email) === e);
  if (!acc) {
    acc = { email: e, available: 0, reserved: 0, used: 0, totalGranted: 0, updatedAt: nowIso() };
    jdb.creditAccounts.push(acc);
  }
  return acc;
}

function recordCreditTx(email, txType, credits, amountPhp, refId, reason, actorEmail) {
  jdb.creditTransactions.unshift({
    id: makeId('jctx'),
    email: normEmail(email),
    txType,
    credits: Number(credits) || 0,
    amountPhp: Number(amountPhp) || 0,
    refId: String(refId || ''),
    reason: sanitizeStr(reason || '', 300),
    actorEmail: normEmail(actorEmail),
    createdAt: nowIso()
  });
  if (jdb.creditTransactions.length > 2500) jdb.creditTransactions.length = 2500;
}

function ensureFeeRecordForSubmission(userEmail, targetType, target) {
  const e = normEmail(userEmail);
  const fee = listingFeePhp();
  // Never duplicate fee records when editing or resubmitting an already-billed/active post.
  const existingActive = jdb.feeRecords.find(f =>
    f.targetType === targetType &&
    f.targetId === target.id &&
    ['pending_verification', 'credit_reserved', 'settled', 'waived'].includes(f.status)
  );
  if (existingActive) {
    existingActive.targetTitle = target.title;
    existingActive.updatedAt = nowIso();
    target.feeRecordId = existingActive.id;
    target.feeStatus = existingActive.status;
    return { feeRecord: existingActive, created: false };
  }

  const acc = ensureCreditAccount(e);
  let status = fee === 0 ? 'waived' : 'pending_verification';
  let methodNote = fee === 0 ? 'Zero-fee policy active' : 'Awaiting admin listing-fee verification (₱' + fee + ' per post)';
  let settledAt = fee === 0 ? nowIso() : null;
  let recordedBy = fee === 0 ? 'system' : '';

  if (fee > 0 && acc.available >= 1) {
    acc.available -= 1;
    acc.reserved += 1;
    acc.updatedAt = nowIso();
    status = 'credit_reserved';
    methodNote = `1 post credit reserved (₱${fee} value)`;
  }

  const rec = {
    id: makeId('jfee'),
    referenceId: makeFeeRef(),
    ownerEmail: e,
    targetType,
    targetId: target.id,
    targetTitle: target.title,
    amountPhp: fee,
    status,
    methodNote,
    recordedBy,
    settledAt,
    createdAt: nowIso(),
    updatedAt: nowIso()
  };
  jdb.feeRecords.unshift(rec);
  target.feeRecordId = rec.id;
  target.feeStatus = rec.status;

  if (status === 'credit_reserved') {
    recordCreditTx(e, 'reserve', -1, fee, rec.referenceId, `Reserved 1 credit for ${targetType}: ${target.title}`, e);
  }
  addJobAudit(e, 'create_fee_record', 'fee', rec.id, `${rec.referenceId} · ₱${fee} · ${status} (${targetType}: ${target.title})`, { targetId: target.id });
  if (status === 'pending_verification') {
    addSharedNotification(
      null, 'admin', 'job_fee_pending',
      `Listing fee pending review (${rec.referenceId})`,
      `${e} submitted a ${targetType} ("${target.title}") with ₱${fee} listing fee record.`,
      'job_fee', rec.id
    );
  }
  return { feeRecord: rec, created: true };
}

function ensureAdminWaivedFeeRecord(adminEmail, targetType, target) {
  const e = normEmail(adminEmail);
  const fee = listingFeePhp();
  const note = 'Published directly by administrator (owner fee waived)';
  const existing = jdb.feeRecords.find(f =>
    f.targetType === targetType &&
    f.targetId === target.id &&
    ['pending_verification', 'settled', 'waived'].includes(f.status)
  );
  if (existing) {
    existing.targetTitle = target.title;
    if (existing.status === 'pending_verification') {
      existing.status = 'waived';
      existing.methodNote = note;
      existing.recordedBy = e;
      existing.settledAt = nowIso();
    }
    existing.updatedAt = nowIso();
    target.feeRecordId = existing.id;
    target.feeStatus = existing.status;
    return { feeRecord: existing, created: false };
  }
  const now = nowIso();
  const rec = {
    id: makeId('jfee'),
    referenceId: makeFeeRef(),
    ownerEmail: e,
    targetType,
    targetId: target.id,
    targetTitle: target.title,
    amountPhp: fee,
    status: 'waived',
    methodNote: note,
    recordedBy: e,
    settledAt: now,
    createdAt: now,
    updatedAt: now
  };
  jdb.feeRecords.unshift(rec);
  target.feeRecordId = rec.id;
  target.feeStatus = 'waived';
  addJobAudit(e, 'create_fee_record', 'fee', rec.id, `${rec.referenceId} · ₱${fee} · waived (${targetType}: ${target.title})`, { targetId: target.id, adminDirect: true });
  return { feeRecord: rec, created: true };
}

function finalizeFeeOnApprove(target, adminEmail, settleMode, note) {
  const fee = jdb.feeRecords.find(f => f.id === target.feeRecordId)
    || jdb.feeRecords.find(f => f.targetType === (target.vacancies !== undefined ? 'job' : 'ad') && f.targetId === target.id);
  if (!fee) return { ok: true, fee: null };

  if (fee.status === 'settled' || fee.status === 'waived') {
    target.feeStatus = fee.status;
    return { ok: true, fee };
  }
  if (fee.status === 'credit_reserved') {
    const acc = ensureCreditAccount(fee.ownerEmail);
    if (acc.reserved > 0) acc.reserved -= 1;
    acc.used += 1;
    acc.updatedAt = nowIso();
    fee.status = 'settled';
    fee.settledAt = nowIso();
    fee.recordedBy = normEmail(adminEmail);
    fee.methodNote = note || `1 reserved credit consumed on publication (₱${fee.amountPhp})`;
    fee.updatedAt = nowIso();
    target.feeStatus = 'settled';
    recordCreditTx(fee.ownerEmail, 'consume', 0, fee.amountPhp, fee.referenceId, `Consumed reserved credit upon approving "${target.title}"`, adminEmail);
    return { ok: true, fee };
  }
  if (fee.status === 'pending_verification') {
    if (settleMode === 'settle') {
      fee.status = 'settled';
      fee.settledAt = nowIso();
      fee.recordedBy = normEmail(adminEmail);
      fee.methodNote = sanitizeStr(note || `Listing fee (₱${fee.amountPhp}) verified and recorded by admin on approval`, 300);
      fee.updatedAt = nowIso();
      target.feeStatus = 'settled';
      addJobAudit(adminEmail, 'settle_fee', 'fee', fee.id, `${fee.referenceId}: ${fee.methodNote}`, {});
      return { ok: true, fee };
    }
    fee.status = 'waived';
    fee.settledAt = nowIso();
    fee.recordedBy = normEmail(adminEmail);
    fee.methodNote = sanitizeStr(note || 'Listing fee waived by admin on approval', 300);
    fee.updatedAt = nowIso();
    target.feeStatus = 'waived';
    addJobAudit(adminEmail, 'waive_fee', 'fee', fee.id, `${fee.referenceId}: ${fee.methodNote}`, {});
    return { ok: true, fee };
  }
  return { ok: true, fee };
}

function releaseFeeOnReject(target, adminEmail) {
  if (!target.feeRecordId) return;
  const fee = jdb.feeRecords.find(f => f.id === target.feeRecordId);
  if (!fee) return;
  if (fee.status === 'credit_reserved') {
    const acc = ensureCreditAccount(fee.ownerEmail);
    if (acc.reserved > 0) acc.reserved -= 1;
    acc.available += 1;
    acc.updatedAt = nowIso();
    fee.status = 'credit_released';
    fee.methodNote = 'Reserved credit automatically released because listing was rejected';
    fee.recordedBy = normEmail(adminEmail);
    fee.updatedAt = nowIso();
    target.feeStatus = 'credit_released';
    recordCreditTx(fee.ownerEmail, 'release', 1, fee.amountPhp, fee.referenceId, `Released 1 credit after rejection of "${target.title}"`, adminEmail);
  }
}

function validateCvInput(fileName, mime, buf) {
  if (!buf || !buf.length) throw Object.assign(new Error('Uploaded resume/CV file is empty.'), { statusCode: 400 });
  if (buf.length > MAX_CV_BYTES) throw Object.assign(new Error('Resume/CV exceeds the 10 MB limit.'), { statusCode: 400 });
  const rawBase = path.basename(sanitizeStr(fileName || 'resume.pdf', 120)).replace(/[^\w.\-() ]+/g, '_');
  const rawExt = path.extname(rawBase).toLowerCase();
  if (rawExt && BLOCKED_EXTS.has(rawExt)) {
    throw Object.assign(new Error('That file type is blocked for security.'), { statusCode: 400 });
  }
  let info = ALLOWED_CV_MIMES.get(String(mime || '').toLowerCase());
  if (!info && rawExt && ALLOWED_CV_EXT_CT[rawExt]) {
    info = { ext: rawExt, contentType: ALLOWED_CV_EXT_CT[rawExt] };
  }
  if (!info) {
    throw Object.assign(new Error('Allowed Resume/CV formats: PDF, DOC, DOCX, JPG, or PNG.'), { statusCode: 400 });
  }
  const errMsg = validateSafeBuffer(buf, info.ext);
  if (errMsg && !['.doc', '.docx'].includes(info.ext)) {
    throw Object.assign(new Error(errMsg), { statusCode: 400 });
  }
  return { rawBase, info };
}

function persistPrivateCv(ownerEmail, rawBase, info, buf, existingKey) {
  ensureDirs();
  const storageKey = existingKey || ('cv_' + crypto.randomUUID() + info.ext);
  const target = path.resolve(VAULT_DIR, storageKey);
  if (!target.startsWith(VAULT_DIR + path.sep)) {
    throw Object.assign(new Error('Invalid CV storage path.'), { statusCode: 400 });
  }
  fs.writeFileSync(target, buf, { mode: 0o600 });
  queueStorageUpload('vault', storageKey, buf);
  const doc = {
    id: makeId('jcv'),
    ownerEmail: normEmail(ownerEmail),
    fileName: rawBase || ('resume' + info.ext),
    contentType: info.contentType,
    sizeBytes: buf.length,
    storageKey,
    uploadedAt: nowIso()
  };
  jdb.privateCvs.push(doc);
  return doc;
}

function storePrivateCv(ownerEmail, fileName, dataPayload) {
  const { mime, buf } = decodeBase64Payload(dataPayload);
  const v = validateCvInput(fileName, mime, buf);
  return persistPrivateCv(ownerEmail, v.rawBase, v.info, buf);
}

// Direct upload path: the browser already placed the CV in Storage; validate again here.
async function storePrivateCvUpload(ownerEmail, fileName, mime, uploadKey) {
  const key = path.basename(String(uploadKey || ''));
  const buf = await fetchUploadedBuffer('vault', key);
  const v = validateCvInput(fileName, mime, buf);
  return persistPrivateCv(ownerEmail, v.rawBase, v.info, buf, key);
}

async function resolveUploadedImage(val, label) {
  if (!val) return '';
  if (typeof val === 'string') {
    const clean = safeMediaOrHttpsUrl(val);
    if (clean) return clean;
    if (val.startsWith('data:image/')) return storeMediaImage((label || 'image') + '.jpg', val);
    return '';
  }
  if (typeof val === 'object' && val.uploadKey) {
    return readUploadedMediaImage(val.uploadKey);
  }
  if (typeof val === 'object' && val.data) {
    return storeMediaImage(val.name || ((label || 'image') + '.jpg'), val.data);
  }
  return '';
}

function getEmployerByEmail(email) {
  const e = normEmail(email);
  return jdb.employers.find(x => normEmail(x.email) === e) || null;
}

function getSeekerByEmail(email) {
  const e = normEmail(email);
  return jdb.seekers.find(x => normEmail(x.email) === e) || null;
}

function refreshExpiredListings() {
  const today = todayDate();
  const nowMs = Date.now();
  const threeDaysMs = 3 * 86400 * 1000;
  let changed = false;

  for (const job of jdb.jobs) {
    if (job.status !== 'published') continue;
    if (job.deadline && /^\d{4}-\d{2}-\d{2}$/.test(job.deadline)) {
      if (job.deadline < today) {
        job.status = 'expired';
        job.updatedAt = nowIso();
        changed = true;
        addSharedNotification(
          job.ownerEmail, 'user', 'job_expired',
          'Job listing expired',
          `Your job post "${job.title}" reached its application deadline (${job.deadline}).`,
          'job', job.id, `job_exp_${job.id}_${job.deadline}`
        );
      } else {
        const dlMs = Date.parse(job.deadline + 'T23:59:59Z');
        if (Number.isFinite(dlMs) && dlMs - nowMs <= threeDaysMs) {
          addSharedNotification(
            job.ownerEmail, 'user', 'job_expiring_soon',
            'Job listing deadline approaching',
            `Your job post "${job.title}" closes on ${job.deadline}.`,
            'job', job.id, `job_soon_${job.id}_${job.deadline}`
          );
        }
      }
    }
  }

  for (const ad of jdb.ads) {
    if (ad.status !== 'published') continue;
    if (ad.expiresAt && Date.parse(ad.expiresAt) < nowMs) {
      ad.status = 'expired';
      ad.updatedAt = nowIso();
      changed = true;
      addSharedNotification(
        ad.ownerEmail, 'user', 'ad_expired',
        'Advertisement expired',
        `Your advertisement "${ad.title}" has ended its publication period.`,
        'ad', ad.id, `ad_exp_${ad.id}_${ad.expiresAt.slice(0, 10)}`
      );
    }
  }

  // Expiry changes stay in memory. Persisting them from a read path can
  // overwrite a concurrent portal write; the next mutation persists them.
  if (changed) { /* views/expired status updated in memory only */ }
}

function publicEmployerShape(emp, jobCounts, adCounts) {
  return {
    id: emp.id,
    companyName: emp.companyName,
    accountType: emp.accountType || 'business',
    industry: emp.industry || '',
    logoUrl: emp.logoUrl || '',
    description: emp.description || '',
    address: emp.address || '',
    province: emp.province || DEFAULT_PROVINCE,
    municipality: emp.municipality || '',
    barangay: emp.barangay || '',
    contactNumber: emp.contactNumber || '',
    contactEmail: emp.contactEmail || '',
    websiteUrl: emp.websiteUrl || '',
    verifiedBadge: !!emp.verifiedBadge,
    suspended: !!emp.suspended,
    createdAt: emp.createdAt,
    stats: {
      publishedJobs: jobCounts ? (jobCounts.get(emp.id) || 0) : jdb.jobs.filter(j => j.employerId === emp.id && j.status === 'published').length,
      publishedAds: adCounts ? (adCounts.get(emp.id) || 0) : jdb.ads.filter(a => a.employerId === emp.id && a.status === 'published').length
    }
  };
}

function publicJobShape(job, empMap, catMap, appCountMap, savedSet) {
  const emp = empMap ? empMap.get(job.employerId) : jdb.employers.find(e => e.id === job.employerId);
  const cat = catMap ? catMap.get(job.categoryId) : jdb.categories.find(c => c.id === job.categoryId);
  return {
    id: job.id,
    employerId: job.employerId,
    title: job.title,
    companyName: job.companyName || (emp ? emp.companyName : ''),
    companyLogo: job.imageUrl || (emp ? emp.logoUrl : ''),
    employerLogo: emp ? emp.logoUrl : '',
    employerVerified: !!(emp && emp.verifiedBadge),
    categoryId: job.categoryId,
    categoryName: cat ? cat.name : 'General',
    categoryIco: cat ? cat.ico : '💼',
    description: job.description,
    responsibilities: job.responsibilities,
    qualifications: job.qualifications,
    skills: job.skills || [],
    education: job.education,
    experience: job.experience,
    employmentType: job.employmentType,
    workSetup: job.workSetup || 'onsite',
    salaryMin: job.salaryMin,
    salaryMax: job.salaryMax,
    salaryNote: job.salaryNote || '',
    salaryDisplay: formatSalaryDisplay(job.salaryMin, job.salaryMax, job.salaryNote),
    vacancies: Number(job.vacancies) || 1,
    workLocation: job.workLocation,
    province: job.province || DEFAULT_PROVINCE,
    municipality: job.municipality,
    barangay: job.barangay || '',
    deadline: job.deadline,
    contactInfo: job.contactInfo,
    instructions: job.instructions,
    imageUrl: job.imageUrl || '',
    urgent: !!job.urgent,
    featured: !!job.featured,
    status: job.status,
    views: Number(job.views) || 0,
    applicantCount: appCountMap ? (appCountMap.get(job.id) || 0) : jdb.applications.filter(a => a.jobId === job.id && a.status !== 'withdrawn').length,
    saved: savedSet ? savedSet.has(job.id) : false,
    publishedAt: job.publishedAt,
    createdAt: job.createdAt,
    updatedAt: job.updatedAt
  };
}

function publicAdShape(ad, catMap, empMap) {
  const cat = catMap ? catMap.get(ad.categoryId) : jdb.categories.find(c => c.id === ad.categoryId);
  const emp = ad.employerId && empMap ? empMap.get(ad.employerId) : null;
  return {
    id: ad.id,
    employerId: ad.employerId || '',
    employerVerified: !!(emp && emp.verifiedBadge),
    title: ad.title,
    categoryId: ad.categoryId,
    categoryName: cat ? cat.name : 'Announcement',
    categoryIco: cat ? cat.ico : '📢',
    description: ad.description,
    images: Array.isArray(ad.images) ? ad.images : [],
    businessName: ad.businessName,
    contactInfo: ad.contactInfo,
    location: ad.location,
    province: ad.province || DEFAULT_PROVINCE,
    municipality: ad.municipality,
    barangay: ad.barangay || '',
    durationDays: Number(ad.durationDays) || 30,
    externalUrl: ad.externalUrl || '',
    featured: !!ad.featured,
    status: ad.status,
    views: Number(ad.views) || 0,
    publishedAt: ad.publishedAt,
    expiresAt: ad.expiresAt,
    createdAt: ad.createdAt,
    updatedAt: ad.updatedAt
  };
}

function applicationForSeeker(app, jobMap, empMap) {
  const job = jobMap ? jobMap.get(app.jobId) : jdb.jobs.find(j => j.id === app.jobId);
  const emp = empMap ? empMap.get(app.employerId) : jdb.employers.find(e => e.id === app.employerId);
  return {
    id: app.id,
    jobId: app.jobId,
    jobTitle: job ? job.title : 'Job Listing',
    jobMunicipality: job ? job.municipality : '',
    jobEmploymentType: job ? job.employmentType : '',
    employerId: app.employerId,
    companyName: (job && job.companyName) || (emp && emp.companyName) || '',
    seekerName: app.seekerName,
    contactNumber: app.contactNumber,
    municipality: app.municipality,
    coverMessage: app.coverMessage,
    cvDocId: app.cvDocId || '',
    cvFileName: app.cvFileName || '',
    status: app.status,
    employerResponse: app.employerResponse || '',
    interviewAt: app.interviewAt || '',
    interviewLocation: app.interviewLocation || '',
    interviewNotes: app.interviewNotes || '',
    respondedAt: app.respondedAt || '',
    createdAt: app.createdAt,
    updatedAt: app.updatedAt
    // privateNotes intentionally omitted for job seekers
  };
}

function applicationForEmployer(app, jobMap, seekerMap) {
  const job = jobMap ? jobMap.get(app.jobId) : jdb.jobs.find(j => j.id === app.jobId);
  const sk = seekerMap ? seekerMap.get(normEmail(app.seekerEmail)) : getSeekerByEmail(app.seekerEmail);
  return {
    ...app,
    jobTitle: job ? job.title : 'Job Listing',
    seekerProfile: sk ? {
      fullName: sk.fullName,
      photoUrl: sk.photoUrl || '',
      contactNumber: sk.contactNumber || app.contactNumber,
      address: sk.address || '',
      province: sk.province || DEFAULT_PROVINCE,
      municipality: sk.municipality || app.municipality,
      barangay: sk.barangay || '',
      summary: sk.summary || '',
      education: sk.education || '',
      experience: sk.experience || '',
      skills: sk.skills || [],
      certifications: sk.certifications || []
    } : null
  };
}

function enrichedCategories(group) {
  const counts = new Map();
  for (const j of jdb.jobs) counts.set(j.categoryId, (counts.get(j.categoryId) || 0) + 1);
  for (const a of jdb.ads) counts.set(a.categoryId, (counts.get(a.categoryId) || 0) + 1);
  return jdb.categories
    .filter(c => !group || c.group === group)
    .slice()
    .sort((a, b) => (a.group === b.group ? (a.sortOrder || 99) - (b.sortOrder || 99) : (a.group === 'job' ? -1 : 1)))
    .map(c => ({ ...c, listingCount: counts.get(c.id) || 0 }));
}

function validateJobPayload(body, isDraft, isAdminDirect, fallbackEmail) {
  const title = sanitizeStr(body.title, 120);
  const rawCompany = sanitizeStr(body.companyName, 120);
  const companyName = rawCompany || (isAdminDirect ? 'MorionMarket Official' : '');
  const categoryId = sanitizeStr(body.categoryId, 80);
  const description = sanitizeStr(body.description, 4000);
  const rawResp = sanitizeStr(body.responsibilities, 3000);
  const responsibilities = rawResp || (isAdminDirect ? description : '');
  const rawQual = sanitizeStr(body.qualifications, 3000);
  const qualifications = rawQual || (isAdminDirect ? 'See job description for full qualifications.' : '');
  const rawSkills = cleanTags(body.skills, 25, 48);
  const skills = rawSkills.length ? rawSkills : (isAdminDirect ? ['General'] : []);
  const education = sanitizeStr(body.education, 200) || (isAdminDirect ? 'Open' : '');
  const experience = sanitizeStr(body.experience, 200) || (isAdminDirect ? 'Open' : '');
  const employmentType = EMPLOYMENT_TYPES.includes(String(body.employmentType || '').toLowerCase())
    ? String(body.employmentType).toLowerCase() : 'full-time';
  const workSetup = WORK_SETUPS.includes(String(body.workSetup || '').toLowerCase())
    ? String(body.workSetup).toLowerCase() : 'onsite';
  const salaryMin = body.salaryMin !== '' && body.salaryMin != null ? Math.max(0, Math.round(Number(body.salaryMin) || 0)) : null;
  const salaryMax = body.salaryMax !== '' && body.salaryMax != null ? Math.max(0, Math.round(Number(body.salaryMax) || 0)) : null;
  const salaryNote = sanitizeStr(body.salaryNote, 80);
  const vacancies = Math.max(1, Math.min(999, Math.round(Number(body.vacancies) || 1)));
  const province = sanitizeStr(body.province || DEFAULT_PROVINCE, 80) || DEFAULT_PROVINCE;
  const municipality = sanitizeStr(body.municipality, 80) || (isAdminDirect ? 'Boac' : '');
  const barangay = sanitizeStr(body.barangay, 80);
  const rawLoc = sanitizeStr(body.workLocation, 220);
  const workLocation = rawLoc || (isAdminDirect ? [barangay, municipality, province].filter(Boolean).join(', ') : '');
  const fallbackDeadline = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
  const rawDeadline = sanitizeStr(body.deadline, 20);
  const deadline = rawDeadline || (isAdminDirect ? fallbackDeadline : '');
  const contactInfo = sanitizeStr(body.contactInfo, 220) || (isAdminDirect ? (fallbackEmail || ADMIN_EMAIL) : '');
  const instructions = sanitizeStr(body.instructions, 1200)
    || (isAdminDirect ? 'Click Apply Now on MorionMarket or reach out through the listed contact details.' : '');
  const urgent = !!body.urgent;
  const submissionKey = sanitizeStr(body.submissionKey, 80);

  if (title.length < 3) throw Object.assign(new Error('Job title must be at least 3 characters.'), { statusCode: 400 });
  const fallbackJobCat = jdb.categories.find(c => c.group === 'job' && c.active) || DEFAULT_JOB_CATEGORIES[0];
  const cat = jdb.categories.find(c => c.id === categoryId && c.group === 'job' && (isDraft || c.active))
    || (isAdminDirect ? fallbackJobCat : null);
  if (!isDraft && !cat) throw Object.assign(new Error('Please select an active job category.'), { statusCode: 400 });
  if (!isDraft && isAdminDirect) {
    if (description.length < 5) throw Object.assign(new Error('Please enter a short job description.'), { statusCode: 400 });
  } else if (!isDraft) {
    if (companyName.length < 2) throw Object.assign(new Error('Company or employer name is required.'), { statusCode: 400 });
    if (description.length < 25) throw Object.assign(new Error('Job description must be at least 25 characters.'), { statusCode: 400 });
    if (responsibilities.length < 10) throw Object.assign(new Error('Responsibilities are required.'), { statusCode: 400 });
    if (qualifications.length < 10) throw Object.assign(new Error('Qualifications are required.'), { statusCode: 400 });
    if (!skills.length) throw Object.assign(new Error('Please list at least one required skill.'), { statusCode: 400 });
    if (education.length < 2) throw Object.assign(new Error('Educational requirements are required.'), { statusCode: 400 });
    if (experience.length < 2) throw Object.assign(new Error('Work experience requirement is required.'), { statusCode: 400 });
    if (workLocation.length < 3) throw Object.assign(new Error('Work location is required.'), { statusCode: 400 });
    if (!municipality) throw Object.assign(new Error('Municipality is required.'), { statusCode: 400 });
    if (!/^\d{4}-\d{2}-\d{2}$/.test(deadline)) throw Object.assign(new Error('Valid application deadline (YYYY-MM-DD) is required.'), { statusCode: 400 });
    if (deadline < todayDate()) throw Object.assign(new Error('Application deadline cannot be in the past.'), { statusCode: 400 });
    if (contactInfo.length < 5) throw Object.assign(new Error('Contact information is required.'), { statusCode: 400 });
    if (instructions.length < 8) throw Object.assign(new Error('Application instructions are required.'), { statusCode: 400 });
  }
  if (salaryMin && salaryMax && salaryMax < salaryMin) {
    throw Object.assign(new Error('Maximum salary cannot be lower than minimum salary.'), { statusCode: 400 });
  }

  return {
    title, companyName, categoryId: cat ? cat.id : (categoryId || DEFAULT_JOB_CATEGORIES[0].id),
    description, responsibilities, qualifications, skills, education, experience,
    employmentType, workSetup, salaryMin, salaryMax, salaryNote, vacancies,
    workLocation, province, municipality: municipality || 'Boac', barangay,
    deadline: /^\d{4}-\d{2}-\d{2}$/.test(deadline) ? deadline : fallbackDeadline,
    contactInfo, instructions, urgent, submissionKey
  };
}

function validateAdPayload(body, isDraft, isAdminDirect, fallbackEmail) {
  const title = sanitizeStr(body.title, 120);
  const categoryId = sanitizeStr(body.categoryId, 80);
  const description = sanitizeStr(body.description, 3500);
  const businessName = sanitizeStr(body.businessName, 120) || (isAdminDirect ? 'MorionMarket Official' : '');
  const contactInfo = sanitizeStr(body.contactInfo, 220) || (isAdminDirect ? (fallbackEmail || ADMIN_EMAIL) : '');
  const province = sanitizeStr(body.province || DEFAULT_PROVINCE, 80) || DEFAULT_PROVINCE;
  const municipality = sanitizeStr(body.municipality, 80) || (isAdminDirect ? 'Boac' : '');
  const barangay = sanitizeStr(body.barangay, 80);
  const location = sanitizeStr(body.location, 220) || (isAdminDirect ? [barangay, municipality, province].filter(Boolean).join(', ') : '');
  const rawDays = Number(body.durationDays) || 30;
  const durationDays = AD_DURATIONS.includes(rawDays) ? rawDays : 30;
  const externalUrl = safeExternalUrl(body.externalUrl || '');
  const submissionKey = sanitizeStr(body.submissionKey, 80);

  if (body.externalUrl && String(body.externalUrl).trim() && !externalUrl) {
    throw Object.assign(new Error('External link must start with http:// or https://.'), { statusCode: 400 });
  }
  if (title.length < 3) throw Object.assign(new Error('Post title must be at least 3 characters.'), { statusCode: 400 });
  const fallbackAdCat = jdb.categories.find(c => c.group === 'ad' && c.active) || DEFAULT_AD_CATEGORIES[0];
  const cat = jdb.categories.find(c => c.id === categoryId && c.group === 'ad' && (isDraft || c.active))
    || (isAdminDirect ? fallbackAdCat : null);
  if (!isDraft && !cat) throw Object.assign(new Error('Please select an active advertisement category.'), { statusCode: 400 });
  if (!isDraft && isAdminDirect) {
    if (description.length < 5) throw Object.assign(new Error('Please enter a short advertisement description.'), { statusCode: 400 });
  } else if (!isDraft) {
    if (description.length < 20) throw Object.assign(new Error('Description must be at least 20 characters.'), { statusCode: 400 });
    if (businessName.length < 2) throw Object.assign(new Error('Business or organization name is required.'), { statusCode: 400 });
    if (contactInfo.length < 5) throw Object.assign(new Error('Contact information is required.'), { statusCode: 400 });
    if (location.length < 3) throw Object.assign(new Error('Location is required.'), { statusCode: 400 });
    if (!municipality) throw Object.assign(new Error('Municipality is required.'), { statusCode: 400 });
  }

  return {
    title, categoryId: cat ? cat.id : (categoryId || DEFAULT_AD_CATEGORIES[0].id),
    description, businessName, contactInfo, location, province,
    municipality: municipality || 'Boac', barangay, durationDays, externalUrl, submissionKey
  };
}

function filterJobs(list, params) {
  const q = sanitizeStr(params.get('q') || '', 120).toLowerCase();
  const cat = sanitizeStr(params.get('cat') || '', 80);
  const town = sanitizeStr(params.get('town') || '', 80).toLowerCase();
  const brgy = sanitizeStr(params.get('barangay') || '', 80).toLowerCase();
  const type = sanitizeStr(params.get('type') || '', 40).toLowerCase();
  const setup = sanitizeStr(params.get('setup') || '', 20).toLowerCase();
  const urgentOnly = params.get('urgent') === '1';

  return list.filter(j => {
    if (cat && cat !== 'all' && j.categoryId !== cat) return false;
    if (town && town !== 'all' && String(j.municipality || '').toLowerCase() !== town) return false;
    if (brgy && !String(j.barangay || '').toLowerCase().includes(brgy) && !String(j.workLocation || '').toLowerCase().includes(brgy)) return false;
    if (type && type !== 'all' && String(j.employmentType || '').toLowerCase() !== type) return false;
    if (setup && setup !== 'all' && String(j.workSetup || '').toLowerCase() !== setup) return false;
    if (urgentOnly && !j.urgent) return false;
    if (q) {
      const hay = [
        j.title, j.companyName, j.categoryName, j.description, j.workLocation,
        j.municipality, j.barangay, j.province, j.employmentType, j.workSetup,
        ...(j.skills || [])
      ].join(' ').toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

function sortJobs(list, sort) {
  return list.slice().sort((a, b) => {
    if (sort === 'newest') return String(b.publishedAt || b.createdAt || '').localeCompare(String(a.publishedAt || a.createdAt || ''));
    if (sort === 'popular') return ((b.views + b.applicantCount * 3) - (a.views + a.applicantCount * 3)) || String(b.publishedAt || '').localeCompare(String(a.publishedAt || ''));
    if (sort === 'deadline') return String(a.deadline || '9999').localeCompare(String(b.deadline || '9999'));
    if (sort === 'salary') return (Number(b.salaryMax || b.salaryMin || 0) - Number(a.salaryMax || a.salaryMin || 0));
    return (Number(b.featured) - Number(a.featured))
      || (Number(b.urgent) - Number(a.urgent))
      || String(b.publishedAt || b.createdAt || '').localeCompare(String(a.publishedAt || a.createdAt || ''));
  });
}

/* ---------- main API router ---------- */
async function handleJobsApi(req, res, urlPath, urlObj) {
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
    if (!['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'].includes(method)) {
      await releaseStoreLock();
      return sendJson(res, 405, { error: 'Method not allowed.' });
    }
    if (method === 'OPTIONS') {
      await releaseStoreLock();
      res.writeHead(204);
      return res.end();
    }
    if (method !== 'GET' && !verifyMutationOrigin(req)) {
      await releaseStoreLock();
      return sendJson(res, 403, { error: 'Cross-origin request blocked.' });
    }
    if (method !== 'GET' && !checkRateLimit(clientRateKey(req, 'jobs_mut', '_'), 90, 60 * 1000)) {
      await releaseStoreLock();
      return sendJson(res, 429, { error: 'Too many requests. Please wait a moment and try again.' });
    }

    const isMutation = method !== 'GET';
    if (isMutation) {
      storeLock = await acquireStoreLock({
        storeKey: 'jobs_db',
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
      ensureJobsHydrated(isMutation),
      isMutation ? ensureDigitalHydrated(true) : Promise.resolve({ ok: true })
    ]);
    if (isMutation && hasRemoteStore() && hyd.some(h => !h || !h.ok)) {
      await releaseStoreLock();
      return sendJson(res, 503, { error: 'Hindi mabasa ang live database. Hindi nai-save ang pagbabago. Subukan ulit.', saved: false });
    }
    res._mmTrackWrites = method !== 'GET';
    res._mmWriteMark = remoteWriteMark();
    if (!hasRemoteStore() || hyd[0] && hyd[0].ok) refreshExpiredListings();

    /* ================= PRIVATE RESUME / CV VAULT ================= */
    if (method === 'GET' && urlPath.startsWith('/api/jobs/private-cv/')) {
      const user = await resolveSessionUser(req, res);
      if (!user) return sendJson(res, 401, { error: 'Authentication required to access resumes.' });
      const docId = safeDecode(urlPath.slice('/api/jobs/private-cv/'.length));
      const doc = jdb.privateCvs.find(d => d.id === docId);
      if (!doc) return sendJson(res, 404, { error: 'Resume/CV not found.' });
      const emp = getEmployerByEmail(user.email);
      const employerCanView = emp && jdb.applications.some(a =>
        a.employerId === emp.id && (a.cvDocId === doc.id || normEmail(a.seekerEmail) === doc.ownerEmail)
      );
      if (!user.isAdmin && normEmail(doc.ownerEmail) !== user.email && !employerCanView) {
        return sendJson(res, 403, { error: 'You do not have permission to view this resume.' });
      }
      const safeKey = path.basename(doc.storageKey || '');
      const target = path.resolve(VAULT_DIR, safeKey);
      const localOk = !!(safeKey && target.startsWith(VAULT_DIR + path.sep) && fs.existsSync(target));
      const data = localOk ? fs.readFileSync(target) : await fetchStoredObject('vault', safeKey);
      if (!data) {
        return sendJson(res, 404, { error: 'Stored resume file is unavailable.' });
      }
      const isInline = doc.contentType.startsWith('image/') || doc.contentType === 'application/pdf';
      const downloadMode = urlObj.searchParams.get('download') === '1';
      const disposition = (!downloadMode && isInline) ? 'inline' : 'attachment';
      const safeName = path.basename(doc.fileName || 'resume.pdf').replace(/["\r\n]/g, '_');
      res.writeHead(200, {
        'Content-Type': doc.contentType || 'application/octet-stream',
        'Content-Length': data.length,
        'Content-Disposition': `${disposition}; filename="${safeName}"`,
        'Cache-Control': 'no-store, private, max-age=0',
        'Pragma': 'no-cache',
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer'
      });
      return res.end(data);
    }

    /* ================= PUBLIC PORTAL HOME & BROWSE ================= */
    if (method === 'GET' && urlPath === '/api/jobs/home') {
      const user = await resolveSessionUser(req, res);
      const savedSet = user ? new Set(jdb.savedJobs.filter(s => normEmail(s.userEmail) === user.email).map(s => s.jobId)) : new Set();
      const activeEmployers = jdb.employers.filter(e => !e.suspended);
      const empMap = mapById(activeEmployers);
      const catMap = mapById(jdb.categories);
      const appCounts = new Map();
      for (const a of jdb.applications) {
        if (a.status !== 'withdrawn') appCounts.set(a.jobId, (appCounts.get(a.jobId) || 0) + 1);
      }

      const allPubJobs = jdb.jobs
        .filter(j => j.status === 'published' && empMap.has(j.employerId))
        .map(j => publicJobShape(j, empMap, catMap, appCounts, savedSet));

      const allPubAds = jdb.ads
        .filter(a => a.status === 'published')
        .map(a => publicAdShape(a, catMap, empMap))
        .sort((a, b) => (Number(b.featured) - Number(a.featured)) || String(b.publishedAt || b.createdAt).localeCompare(String(a.publishedAt || a.createdAt)));

      const jobCountsByCat = new Map();
      const jobCountsByEmp = new Map();
      for (const j of allPubJobs) {
        jobCountsByCat.set(j.categoryId, (jobCountsByCat.get(j.categoryId) || 0) + 1);
        jobCountsByEmp.set(j.employerId, (jobCountsByEmp.get(j.employerId) || 0) + 1);
      }
      const adCountsByCat = new Map();
      const adCountsByEmp = new Map();
      for (const a of allPubAds) {
        adCountsByCat.set(a.categoryId, (adCountsByCat.get(a.categoryId) || 0) + 1);
        if (a.employerId) adCountsByEmp.set(a.employerId, (adCountsByEmp.get(a.employerId) || 0) + 1);
      }

      const jobCategories = jdb.categories
        .filter(c => c.group === 'job' && c.active)
        .sort((a, b) => (a.sortOrder || 99) - (b.sortOrder || 99))
        .map(c => ({ ...c, count: jobCountsByCat.get(c.id) || 0 }));
      const adCategories = jdb.categories
        .filter(c => c.group === 'ad' && c.active)
        .sort((a, b) => (a.sortOrder || 99) - (b.sortOrder || 99))
        .map(c => ({ ...c, count: adCountsByCat.get(c.id) || 0 }));

      const filteredJobs = sortJobs(filterJobs(allPubJobs, urlObj.searchParams), urlObj.searchParams.get('sort') || 'featured');
      const q = sanitizeStr(urlObj.searchParams.get('q') || '', 120).toLowerCase();
      const town = sanitizeStr(urlObj.searchParams.get('town') || '', 80).toLowerCase();
      const filteredAds = allPubAds.filter(a => {
        if (town && town !== 'all' && String(a.municipality || '').toLowerCase() !== town) return false;
        if (q) {
          const hay = [a.title, a.businessName, a.categoryName, a.description, a.location, a.municipality, a.barangay].join(' ').toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });

      const employerHighlights = activeEmployers
        .map(e => publicEmployerShape(e, jobCountsByEmp, adCountsByEmp))
        .sort((a, b) => (b.stats.publishedJobs - a.stats.publishedJobs) || (Number(b.verifiedBadge) - Number(a.verifiedBadge)))
        .slice(0, 6);

      return sendJson(res, 200, {
        storageMode: getStorageMode(),
        listingFeePhp: listingFeePhp(),
        creditPackages: getCreditPackages(),
        towns: MARINDUQUE_TOWNS,
        defaultProvince: DEFAULT_PROVINCE,
        employmentTypes: EMPLOYMENT_TYPES,
        workSetups: WORK_SETUPS,
        jobCategories,
        adCategories,
        featuredJobs: filteredJobs.filter(j => j.featured).slice(0, 6),
        urgentJobs: filteredJobs.filter(j => j.urgent).slice(0, 6),
        latestJobs: sortJobs(filteredJobs, 'newest').slice(0, 9),
        popularJobs: sortJobs(filteredJobs, 'popular').slice(0, 6),
        recentAds: filteredAds.slice(0, 6),
        employers: employerHighlights,
        totals: {
          jobs: allPubJobs.length,
          urgent: allPubJobs.filter(j => j.urgent).length,
          ads: allPubAds.length,
          employers: activeEmployers.length,
          jobCategories: jobCategories.length,
          adCategories: adCategories.length
        }
      });
    }

    if (method === 'GET' && urlPath === '/api/jobs/listings') {
      const user = await resolveSessionUser(req, res);
      const savedSet = user ? new Set(jdb.savedJobs.filter(s => normEmail(s.userEmail) === user.email).map(s => s.jobId)) : new Set();
      const activeEmployers = jdb.employers.filter(e => !e.suspended);
      const empMap = mapById(activeEmployers);
      const catMap = mapById(jdb.categories);
      const appCounts = new Map();
      for (const a of jdb.applications) {
        if (a.status !== 'withdrawn') appCounts.set(a.jobId, (appCounts.get(a.jobId) || 0) + 1);
      }
      const all = jdb.jobs
        .filter(j => j.status === 'published' && empMap.has(j.employerId))
        .map(j => publicJobShape(j, empMap, catMap, appCounts, savedSet));
      const filtered = sortJobs(filterJobs(all, urlObj.searchParams), urlObj.searchParams.get('sort') || 'newest');
      const page = Math.max(1, parseInt(urlObj.searchParams.get('page') || '1', 10) || 1);
      const limit = Math.max(1, Math.min(50, parseInt(urlObj.searchParams.get('limit') || '12', 10) || 12));
      const start = (page - 1) * limit;
      return sendJson(res, 200, {
        items: filtered.slice(start, start + limit),
        total: filtered.length,
        page,
        limit,
        totalPages: Math.max(1, Math.ceil(filtered.length / limit)),
        towns: MARINDUQUE_TOWNS,
        categories: jdb.categories.filter(c => c.group === 'job' && c.active).sort((a, b) => (a.sortOrder || 99) - (b.sortOrder || 99))
      });
    }

    if (method === 'GET' && urlPath.startsWith('/api/jobs/listings/')) {
      const id = safeDecode(urlPath.slice('/api/jobs/listings/'.length));
      const job = jdb.jobs.find(j => j.id === id);
      if (!job) return sendJson(res, 404, { error: 'Job listing not found.' });
      const emp = jdb.employers.find(e => e.id === job.employerId);
      const user = await resolveSessionUser(req, res);
      const isOwner = !!(user && normEmail(job.ownerEmail) === user.email);
      const canSeeUnpublished = isOwner || !!(user && user.isAdmin);
      if (!canSeeUnpublished && (job.status !== 'published' || !emp || emp.suspended)) {
        return sendJson(res, 404, { error: 'This job listing is not publicly available.' });
      }
      if (job.status === 'published' && !isOwner) {
        // Keep the view counter in memory only to avoid whole-snapshot writes on reads.
        job.views = (Number(job.views) || 0) + 1;
      }
      const catMap = mapById(jdb.categories);
      const empMap = mapById(jdb.employers);
      const savedSet = user ? new Set(jdb.savedJobs.filter(s => normEmail(s.userEmail) === user.email).map(s => s.jobId)) : new Set();
      const myApp = user ? jdb.applications.find(a => a.jobId === job.id && normEmail(a.seekerEmail) === user.email) : null;
      const otherJobs = emp && !emp.suspended
        ? jdb.jobs.filter(j => j.employerId === emp.id && j.id !== job.id && j.status === 'published').slice(0, 4).map(j => publicJobShape(j, empMap, catMap, null, savedSet))
        : [];
      const feeRecord = canSeeUnpublished && job.feeRecordId ? jdb.feeRecords.find(f => f.id === job.feeRecordId) || null : null;
      return sendJson(res, 200, {
        job: publicJobShape(job, empMap, catMap, null, savedSet),
        employer: emp ? publicEmployerShape(emp) : null,
        isOwner,
        myApplication: myApp ? applicationForSeeker(myApp, mapById([job]), empMap) : null,
        seekerProfile: user ? getSeekerByEmail(user.email) : null,
        feeRecord,
        otherJobs
      });
    }

    if (method === 'GET' && urlPath === '/api/jobs/ads') {
      const catMap = mapById(jdb.categories);
      const empMap = mapById(jdb.employers);
      const q = sanitizeStr(urlObj.searchParams.get('q') || '', 120).toLowerCase();
      const cat = sanitizeStr(urlObj.searchParams.get('cat') || '', 80);
      const town = sanitizeStr(urlObj.searchParams.get('town') || '', 80).toLowerCase();
      const all = jdb.ads
        .filter(a => a.status === 'published')
        .map(a => publicAdShape(a, catMap, empMap))
        .filter(a => {
          if (cat && cat !== 'all' && a.categoryId !== cat) return false;
          if (town && town !== 'all' && String(a.municipality || '').toLowerCase() !== town) return false;
          if (q) {
            const hay = [a.title, a.businessName, a.categoryName, a.description, a.location, a.municipality, a.barangay].join(' ').toLowerCase();
            if (!hay.includes(q)) return false;
          }
          return true;
        })
        .sort((a, b) => (Number(b.featured) - Number(a.featured)) || String(b.publishedAt || b.createdAt).localeCompare(String(a.publishedAt || a.createdAt)));
      const page = Math.max(1, parseInt(urlObj.searchParams.get('page') || '1', 10) || 1);
      const limit = Math.max(1, Math.min(50, parseInt(urlObj.searchParams.get('limit') || '12', 10) || 12));
      const start = (page - 1) * limit;
      return sendJson(res, 200, {
        items: all.slice(start, start + limit),
        total: all.length,
        page,
        limit,
        totalPages: Math.max(1, Math.ceil(all.length / limit)),
        towns: MARINDUQUE_TOWNS,
        categories: jdb.categories.filter(c => c.group === 'ad' && c.active).sort((a, b) => (a.sortOrder || 99) - (b.sortOrder || 99))
      });
    }

    if (method === 'GET' && urlPath.startsWith('/api/jobs/ads/')) {
      const id = safeDecode(urlPath.slice('/api/jobs/ads/'.length));
      const ad = jdb.ads.find(a => a.id === id);
      if (!ad) return sendJson(res, 404, { error: 'Advertisement not found.' });
      const user = await resolveSessionUser(req, res);
      const isOwner = !!(user && normEmail(ad.ownerEmail) === user.email);
      const canSeeUnpublished = isOwner || !!(user && user.isAdmin);
      if (!canSeeUnpublished && ad.status !== 'published') {
        return sendJson(res, 404, { error: 'This advertisement is not publicly available.' });
      }
      if (ad.status === 'published' && !isOwner) {
        // Keep the view counter in memory only to avoid whole-snapshot writes on reads.
        ad.views = (Number(ad.views) || 0) + 1;
      }
      const catMap = mapById(jdb.categories);
      const empMap = mapById(jdb.employers);
      const emp = ad.employerId ? empMap.get(ad.employerId) : null;
      return sendJson(res, 200, {
        ad: publicAdShape(ad, catMap, empMap),
        employer: emp && !emp.suspended ? publicEmployerShape(emp) : null,
        isOwner,
        feeRecord: canSeeUnpublished && ad.feeRecordId ? jdb.feeRecords.find(f => f.id === ad.feeRecordId) || null : null
      });
    }

    if (method === 'GET' && urlPath.startsWith('/api/jobs/employers/')) {
      const id = safeDecode(urlPath.slice('/api/jobs/employers/'.length));
      const emp = jdb.employers.find(e => e.id === id);
      if (!emp || emp.suspended) return sendJson(res, 404, { error: 'Employer profile not found.' });
      const catMap = mapById(jdb.categories);
      const empMap = mapById([emp]);
      const jobs = jdb.jobs.filter(j => j.employerId === emp.id && j.status === 'published')
        .sort((a, b) => String(b.publishedAt || b.createdAt).localeCompare(String(a.publishedAt || a.createdAt)))
        .map(j => publicJobShape(j, empMap, catMap));
      const ads = jdb.ads.filter(a => a.employerId === emp.id && a.status === 'published')
        .map(a => publicAdShape(a, catMap, empMap));
      return sendJson(res, 200, { employer: publicEmployerShape(emp), jobs, ads });
    }

    /* ================= AUTHENTICATED IMAGE / CV UPLOAD ================= */
    if (method === 'POST' && urlPath === '/api/jobs/upload-image') {
      const user = await resolveSessionUser(req, res);
      if (!user) return sendJson(res, 401, { error: 'Sign in to upload an image.' });
      const body = await readJsonBody(req, 8 * 1024 * 1024);
      const url = storeMediaImage(body.name || 'upload.jpg', body.data);
      return sendJson(res, 200, { url });
    }

    /* ================= SAVE JOB / APPLY / REPORT ================= */
    if (method === 'POST' && /^\/api\/jobs\/listings\/[^/]+\/save$/.test(urlPath)) {
      const user = await resolveSessionUser(req, res);
      if (!user) return sendJson(res, 401, { error: 'Sign in to save jobs.' });
      const id = safeDecode(urlPath.split('/')[4]);
      const job = jdb.jobs.find(j => j.id === id && j.status === 'published');
      if (!job) return sendJson(res, 404, { error: 'Job listing not found.' });
      const idx = jdb.savedJobs.findIndex(s => normEmail(s.userEmail) === user.email && s.jobId === job.id);
      let saved;
      if (idx >= 0) { jdb.savedJobs.splice(idx, 1); saved = false; }
      else { jdb.savedJobs.unshift({ userEmail: user.email, jobId: job.id, createdAt: nowIso() }); saved = true; }
      saveJobsDb(jdb);
      return sendJson(res, 200, { saved });
    }

    if (method === 'POST' && /^\/api\/jobs\/listings\/[^/]+\/apply$/.test(urlPath)) {
      const user = await resolveSessionUser(req, res);
      if (!user) return sendJson(res, 401, { error: 'Sign in to apply for this job.' });
      const id = safeDecode(urlPath.split('/')[4]);
      const job = jdb.jobs.find(j => j.id === id);
      if (!job || job.status !== 'published') return sendJson(res, 400, { error: 'This vacancy is no longer accepting applications.' });
      if (normEmail(job.ownerEmail) === user.email) return sendJson(res, 400, { error: 'You cannot apply to your own job listing.' });
      const emp = jdb.employers.find(e => e.id === job.employerId);
      if (!emp || emp.suspended) return sendJson(res, 400, { error: 'Employer is not currently accepting applications.' });

      const existing = jdb.applications.find(a => a.jobId === job.id && normEmail(a.seekerEmail) === user.email && a.status !== 'withdrawn');
      if (existing) return sendJson(res, 409, { error: 'You have already submitted an active application for this vacancy.', applicationId: existing.id });

      const body = await readJsonBody(req, 15 * 1024 * 1024);
      const sk = getSeekerByEmail(user.email);
      const seekerName = sanitizeStr(body.fullName || (sk && sk.fullName) || user.name || user.email.split('@')[0], 120);
      const contactNumber = sanitizeStr(body.contactNumber || (sk && sk.contactNumber) || '', 40);
      const municipality = sanitizeStr(body.municipality || (sk && sk.municipality) || '', 80);
      const coverMessage = sanitizeStr(body.coverMessage || '', 2500);
      if (seekerName.length < 2) return sendJson(res, 400, { error: 'Full name is required.' });
      if (contactNumber.length < 7) return sendJson(res, 400, { error: 'Contact number is required.' });

      let cvDocId = '';
      let cvFileName = '';
      if (body.cvFile && body.cvFile.uploadKey) {
        const doc = await storePrivateCvUpload(user.email, body.cvFile.name, body.cvFile.mime || '', body.cvFile.uploadKey);
        cvDocId = doc.id;
        cvFileName = doc.fileName;
      } else if (body.cvFile && body.cvFile.data) {
        const doc = storePrivateCv(user.email, body.cvFile.name, body.cvFile.data);
        cvDocId = doc.id;
        cvFileName = doc.fileName;
      } else if (body.useProfileCv !== false && sk && sk.cvDocId) {
        cvDocId = sk.cvDocId;
        cvFileName = sk.cvFileName || 'resume.pdf';
      }

      const app = {
        id: makeId('japp'),
        jobId: job.id,
        employerId: emp.id,
        seekerEmail: user.email,
        seekerName,
        contactNumber,
        municipality,
        coverMessage,
        cvDocId,
        cvFileName,
        status: 'submitted',
        employerResponse: '',
        privateNotes: '',
        interviewAt: '',
        interviewLocation: '',
        interviewNotes: '',
        respondedAt: '',
        createdAt: nowIso(),
        updatedAt: nowIso()
      };
      jdb.applications.unshift(app);
      addAppHistory(app.id, '', 'submitted', user.email, 'Application submitted.');
      saveJobsDb(jdb);

      addSharedNotification(
        job.ownerEmail, 'user', 'job_new_applicant',
        `New applicant for ${job.title}`,
        `${seekerName}${municipality ? ' (' + municipality + ')' : ''} applied to your job post.`,
        'job_application', app.id
      );
      addSharedNotification(
        user.email, 'user', 'job_app_submitted',
        `Application submitted: ${job.title}`,
        `Your application to ${job.companyName} has been received.`,
        'job_application', app.id
      );
      return sendJson(res, 200, { application: applicationForSeeker(app, mapById([job]), mapById([emp])) });
    }

    if (method === 'POST' && urlPath === '/api/jobs/reports') {
      const user = await resolveSessionUser(req, res);
      if (!user) return sendJson(res, 401, { error: 'Sign in to report a listing.' });
      const body = await readJsonBody(req, 16 * 1024);
      const targetType = ['job', 'ad', 'employer'].includes(body.targetType) ? body.targetType : 'job';
      const targetId = sanitizeStr(body.targetId, 80);
      const targetTitle = sanitizeStr(body.targetTitle, 140);
      const reason = sanitizeStr(body.reason, 160);
      const details = sanitizeStr(body.details, 1500);
      if (!targetId || reason.length < 3 || details.length < 8) {
        return sendJson(res, 400, { error: 'Please provide a reason and at least 8 characters of details.' });
      }
      const rpt = {
        id: makeId('jrpt'),
        targetType,
        targetId,
        targetTitle,
        reporterEmail: user.email,
        reason,
        details,
        status: 'open',
        adminNote: '',
        resolvedAt: null,
        createdAt: nowIso()
      };
      jdb.reports.unshift(rpt);
      addJobAudit(user.email, 'create_report', targetType, targetId, reason, { reportId: rpt.id });
      saveJobsDb(jdb);
      addSharedNotification(null, 'admin', 'job_report', `New ${targetType} report`, `${reason} — ${targetTitle || targetId}`, 'job_report', rpt.id);
      return sendJson(res, 200, { report: rpt });
    }

    /* ================= JOB SEEKER DASHBOARD & APPLICATIONS ================= */
    if (method === 'GET' && urlPath === '/api/jobs/seeker/dashboard') {
      const user = await resolveSessionUser(req, res);
      if (!user) return sendJson(res, 401, { error: 'Sign in to open the Job Seeker Dashboard.' });
      const profile = getSeekerByEmail(user.email);
      const jobMap = mapById(jdb.jobs);
      const empMap = mapById(jdb.employers);
      const catMap = mapById(jdb.categories);
      const myApps = jdb.applications
        .filter(a => normEmail(a.seekerEmail) === user.email)
        .map(a => applicationForSeeker(a, jobMap, empMap));
      const savedSet = new Set(jdb.savedJobs.filter(s => normEmail(s.userEmail) === user.email).map(s => s.jobId));
      const savedList = jdb.savedJobs
        .filter(s => normEmail(s.userEmail) === user.email)
        .map(s => jobMap.get(s.jobId))
        .filter(j => j && j.status === 'published')
        .map(j => publicJobShape(j, empMap, catMap, null, savedSet));
      return sendJson(res, 200, {
        user: { email: user.email, name: user.name },
        towns: MARINDUQUE_TOWNS,
        defaultProvince: DEFAULT_PROVINCE,
        profile,
        applications: myApps,
        savedJobs: savedList,
        counts: {
          saved: savedList.length,
          total: myApps.length,
          shortlisted: myApps.filter(a => a.status === 'shortlisted').length,
          interviews: myApps.filter(a => ['interview_scheduled', 'interview_completed'].includes(a.status)).length,
          accepted: myApps.filter(a => a.status === 'accepted').length
        }
      });
    }

    if (method === 'POST' && urlPath === '/api/jobs/seeker/profile') {
      const user = await resolveSessionUser(req, res);
      if (!user) return sendJson(res, 401, { error: 'Sign in required.' });
      const body = await readJsonBody(req, 16 * 1024 * 1024);
      const fullName = sanitizeStr(body.fullName, 120);
      if (fullName.length < 2) return sendJson(res, 400, { error: 'Full name is required.' });
      let sk = getSeekerByEmail(user.email);
      const photoUrl = body.photo !== undefined ? await resolveUploadedImage(body.photo, 'avatar') : (sk ? sk.photoUrl : '');
      let cvDocId = sk ? sk.cvDocId : '';
      let cvFileName = sk ? sk.cvFileName : '';
      if (body.cvFile && body.cvFile.uploadKey) {
        const doc = await storePrivateCvUpload(user.email, body.cvFile.name, body.cvFile.mime || '', body.cvFile.uploadKey);
        cvDocId = doc.id;
        cvFileName = doc.fileName;
      } else if (body.cvFile && body.cvFile.data) {
        const doc = storePrivateCv(user.email, body.cvFile.name, body.cvFile.data);
        cvDocId = doc.id;
        cvFileName = doc.fileName;
      } else if (body.removeCv) {
        cvDocId = '';
        cvFileName = '';
      }
      const next = {
        id: sk ? sk.id : makeId('jsk'),
        email: user.email,
        fullName,
        photoUrl,
        contactNumber: sanitizeStr(body.contactNumber, 40),
        address: sanitizeStr(body.address, 220),
        province: sanitizeStr(body.province || DEFAULT_PROVINCE, 80) || DEFAULT_PROVINCE,
        municipality: sanitizeStr(body.municipality, 80),
        barangay: sanitizeStr(body.barangay, 80),
        summary: sanitizeStr(body.summary, 1500),
        education: sanitizeStr(body.education, 2000),
        experience: sanitizeStr(body.experience, 2500),
        skills: cleanTags(body.skills, 30, 48),
        certifications: cleanTags(body.certifications, 20, 80),
        cvDocId,
        cvFileName,
        createdAt: sk ? sk.createdAt : nowIso(),
        updatedAt: nowIso()
      };
      if (sk) Object.assign(sk, next);
      else jdb.seekers.push(next);
      saveJobsDb(jdb);
      return sendJson(res, 200, { profile: next });
    }

    if (method === 'GET' && urlPath.startsWith('/api/jobs/applications/')) {
      const user = await resolveSessionUser(req, res);
      if (!user) return sendJson(res, 401, { error: 'Sign in required.' });
      const id = safeDecode(urlPath.slice('/api/jobs/applications/'.length));
      const app = jdb.applications.find(a => a.id === id);
      if (!app) return sendJson(res, 404, { error: 'Application not found.' });
      const emp = getEmployerByEmail(user.email);
      const isSeeker = normEmail(app.seekerEmail) === user.email;
      const isEmployer = !!(emp && emp.id === app.employerId);
      if (!isSeeker && !isEmployer && !user.isAdmin) {
        return sendJson(res, 403, { error: 'You do not have permission to view this application.' });
      }
      const jobMap = mapById(jdb.jobs);
      const empMap = mapById(jdb.employers);
      const history = jdb.applicationHistory.filter(h => h.applicationId === app.id);
      const job = jobMap.get(app.jobId);
      return sendJson(res, 200, {
        role: isEmployer ? 'employer' : (user.isAdmin ? 'admin' : 'seeker'),
        application: (isEmployer || user.isAdmin) ? applicationForEmployer(app, jobMap) : applicationForSeeker(app, jobMap, empMap),
        job: job ? publicJobShape(job, empMap, mapById(jdb.categories)) : null,
        history
      });
    }

    if (method === 'POST' && /^\/api\/jobs\/applications\/[^/]+\/withdraw$/.test(urlPath)) {
      const user = await resolveSessionUser(req, res);
      if (!user) return sendJson(res, 401, { error: 'Sign in required.' });
      const id = safeDecode(urlPath.split('/')[4]);
      const app = jdb.applications.find(a => a.id === id);
      if (!app) return sendJson(res, 404, { error: 'Application not found.' });
      if (normEmail(app.seekerEmail) !== user.email) return sendJson(res, 403, { error: 'You can only withdraw your own application.' });
      if (['accepted', 'rejected', 'withdrawn'].includes(app.status)) {
        return sendJson(res, 400, { error: `Cannot withdraw an application that is already ${app.status}.` });
      }
      const prev = app.status;
      app.status = 'withdrawn';
      app.updatedAt = nowIso();
      addAppHistory(app.id, prev, 'withdrawn', user.email, 'Withdrawn by applicant.');
      saveJobsDb(jdb);
      const job = jdb.jobs.find(j => j.id === app.jobId);
      if (job) {
        addSharedNotification(job.ownerEmail, 'user', 'job_app_withdrawn', 'Application withdrawn', `${app.seekerName} withdrew their application for "${job.title}".`, 'job_application', app.id);
      }
      return sendJson(res, 200, { application: applicationForSeeker(app) });
    }

    /* ================= EMPLOYER DASHBOARD & JOB CRUD ================= */
    if (method === 'GET' && urlPath === '/api/jobs/employer/dashboard') {
      const user = await resolveSessionUser(req, res);
      if (!user) return sendJson(res, 401, { error: 'Sign in to open the Employer Dashboard.' });
      const employer = getEmployerByEmail(user.email);
      const catMap = mapById(jdb.categories);
      const myJobs = jdb.jobs
        .filter(j => normEmail(j.ownerEmail) === user.email)
        .sort((a, b) => String(b.updatedAt || b.createdAt).localeCompare(String(a.updatedAt || a.createdAt)))
        .map(j => ({
          ...j,
          categoryName: catMap.get(j.categoryId)?.name || 'General',
          categoryIco: catMap.get(j.categoryId)?.ico || '💼',
          salaryDisplay: formatSalaryDisplay(j.salaryMin, j.salaryMax, j.salaryNote),
          applicantCount: jdb.applications.filter(a => a.jobId === j.id && a.status !== 'withdrawn').length
        }));
      const myJobMap = mapById(myJobs);
      const seekerMap = new Map(jdb.seekers.map(s => [normEmail(s.email), s]));
      const myApps = employer
        ? jdb.applications.filter(a => a.employerId === employer.id).map(a => applicationForEmployer(a, myJobMap, seekerMap))
        : [];
      const myFees = jdb.feeRecords.filter(f => normEmail(f.ownerEmail) === user.email);
      const myCredits = ensureCreditAccount(user.email);
      const myCreditTxs = jdb.creditTransactions.filter(t => normEmail(t.email) === user.email).slice(0, 100);
      const myCreditReqs = jdb.creditRequests.filter(r => normEmail(r.email) === user.email).slice(0, 50);

      return sendJson(res, 200, {
        user: { email: user.email, name: user.name, isAdmin: !!user.isAdmin },
        unlimitedCredits: !!user.isAdmin,
        listingFeePhp: listingFeePhp(),
        creditPackages: getCreditPackages(),
        towns: MARINDUQUE_TOWNS,
        defaultProvince: DEFAULT_PROVINCE,
        employmentTypes: EMPLOYMENT_TYPES,
        workSetups: WORK_SETUPS,
        applicationStatuses: APPLICATION_STATUSES,
        jobCategories: jdb.categories.filter(c => c.group === 'job' && c.active).sort((a, b) => (a.sortOrder || 99) - (b.sortOrder || 99)),
        employer,
        jobs: myJobs,
        applications: myApps,
        feeRecords: myFees,
        credits: myCredits,
        creditTransactions: myCreditTxs,
        creditRequests: myCreditReqs,
        stats: {
          totalJobs: myJobs.length,
          publishedJobs: myJobs.filter(j => j.status === 'published').length,
          pendingJobs: myJobs.filter(j => j.status === 'pending_review').length,
          rejectedJobs: myJobs.filter(j => j.status === 'rejected').length,
          totalApplicants: myApps.filter(a => a.status !== 'withdrawn').length,
          shortlisted: myApps.filter(a => a.status === 'shortlisted').length,
          interviews: myApps.filter(a => ['interview_scheduled', 'interview_completed'].includes(a.status)).length,
          filled: myJobs.filter(j => j.status === 'closed').length + myApps.filter(a => a.status === 'accepted').length,
          totalViews: myJobs.reduce((sum, j) => sum + (Number(j.views) || 0), 0)
        }
      });
    }

    if (method === 'POST' && urlPath === '/api/jobs/employer/profile') {
      const user = await resolveSessionUser(req, res);
      if (!user) return sendJson(res, 401, { error: 'Sign in required.' });
      const body = await readJsonBody(req, 8 * 1024 * 1024);
      const companyName = sanitizeStr(body.companyName, 120);
      const municipality = sanitizeStr(body.municipality, 80);
      const contactNumber = sanitizeStr(body.contactNumber, 40);
      if (companyName.length < 2) return sendJson(res, 400, { error: 'Company or employer name is required.' });
      if (!municipality) return sendJson(res, 400, { error: 'Municipality is required.' });
      if (contactNumber.length < 7) return sendJson(res, 400, { error: 'Contact number is required.' });
      const websiteUrl = safeExternalUrl(body.websiteUrl || '');
      if (body.websiteUrl && String(body.websiteUrl).trim() && !websiteUrl) {
        return sendJson(res, 400, { error: 'Website link must start with http:// or https://.' });
      }
      let emp = getEmployerByEmail(user.email);
      const isNew = !emp;
      const logoUrl = body.logo !== undefined ? await resolveUploadedImage(body.logo, 'logo') : (emp ? emp.logoUrl : '');
      const allowedTypes = ['business', 'local_employer', 'organization', 'government', 'individual'];
      const accountType = allowedTypes.includes(body.accountType) ? body.accountType : 'business';
      const next = {
        id: emp ? emp.id : makeId('jemp'),
        email: user.email,
        companyName,
        accountType,
        industry: sanitizeStr(body.industry, 80),
        logoUrl,
        description: sanitizeStr(body.description, 2000),
        address: sanitizeStr(body.address, 220),
        province: sanitizeStr(body.province || DEFAULT_PROVINCE, 80) || DEFAULT_PROVINCE,
        municipality,
        barangay: sanitizeStr(body.barangay, 80),
        contactNumber,
        contactEmail: sanitizeStr(body.contactEmail || user.email, 120),
        websiteUrl,
        verifiedBadge: emp ? !!emp.verifiedBadge : false,
        suspended: emp ? !!emp.suspended : false,
        suspendReason: emp ? emp.suspendReason : '',
        createdAt: emp ? emp.createdAt : nowIso(),
        updatedAt: nowIso()
      };
      if (emp) Object.assign(emp, next);
      else jdb.employers.push(next);
      addJobAudit(user.email, isNew ? 'employer_register' : 'employer_update', 'employer', next.id, companyName, {});
      saveJobsDb(jdb);
      if (isNew) {
        addSharedNotification(null, 'admin', 'job_new_employer', 'New employer registered', `${companyName} (${municipality}) registered in Post & Jobs Portal.`, 'employer', next.id);
      }
      return sendJson(res, 200, { employer: next });
    }

    if (method === 'POST' && urlPath === '/api/jobs/employer/listings') {
      const user = await resolveSessionUser(req, res);
      if (!user) return sendJson(res, 401, { error: 'Sign in required.' });
      let emp = getEmployerByEmail(user.email);
      if (!emp && !user.isAdmin) {
        return sendJson(res, 400, { error: 'Please create your Employer Profile first before posting a job.' });
      }
      if (emp && emp.suspended && !user.isAdmin) {
        return sendJson(res, 403, { error: 'Your employer account is currently suspended: ' + (emp.suspendReason || 'Contact admin.') });
      }

      const body = await readJsonBody(req, 8 * 1024 * 1024);
      const isDraft = body.mode === 'draft';
      const fields = validateJobPayload(body, isDraft, !!user.isAdmin, user.email);

      // Idempotency protection: prevent duplicate job posts or duplicate ₱10 fees on double-submit/refresh.
      if (!body.id && fields.submissionKey) {
        const dup = jdb.jobs.find(j => normEmail(j.ownerEmail) === user.email && j.submissionKey === fields.submissionKey);
        if (dup) {
          const feeRecord = dup.feeRecordId ? jdb.feeRecords.find(f => f.id === dup.feeRecordId) || null : null;
          return sendJson(res, 200, { job: dup, feeRecord, deduplicated: true });
        }
      }

      // Auto-provision a verified employer profile for the authenticated owner admin so they can post immediately.
      if (!emp && user.isAdmin) {
        const now = nowIso();
        emp = {
          id: makeId('jemp'),
          email: user.email,
          companyName: sanitizeStr(fields.companyName || 'MorionMarket Official', 120) || 'MorionMarket Official',
          accountType: 'business',
          industry: 'Marketplace Administration',
          logoUrl: '',
          description: 'Official MorionMarket administrator employer account.',
          address: sanitizeStr(fields.workLocation || '', 220),
          province: sanitizeStr(fields.province || DEFAULT_PROVINCE, 80) || DEFAULT_PROVINCE,
          municipality: sanitizeStr(fields.municipality || 'Boac', 80) || 'Boac',
          barangay: sanitizeStr(fields.barangay || '', 80),
          contactNumber: sanitizeStr(fields.contactInfo || '', 40),
          contactEmail: user.email,
          websiteUrl: '',
          verifiedBadge: true,
          suspended: false,
          suspendReason: '',
          createdAt: now,
          updatedAt: now
        };
        jdb.employers.push(emp);
        addJobAudit(user.email, 'admin_auto_employer_profile', 'employer', emp.id, emp.companyName, {});
      }

      const directPublish = !!user.isAdmin && !isDraft;
      let job;
      let feeResult = { feeRecord: null, created: false };
      if (body.id) {
        job = jdb.jobs.find(j => j.id === body.id && normEmail(j.ownerEmail) === user.email);
        if (!job) return sendJson(res, 404, { error: 'Job listing not found.' });
        const nextImg = body.image !== undefined ? await resolveUploadedImage(body.image, 'job') : job.imageUrl;
        Object.assign(job, fields, { imageUrl: nextImg, updatedAt: nowIso() });
        if (directPublish && body.featured !== undefined) job.featured = !!body.featured;
        if (directPublish && body.urgent !== undefined) job.urgent = !!body.urgent;
        if (directPublish && ['draft', 'rejected', 'pending_review'].includes(job.status)) {
          job.status = 'published';
          job.publishedAt = job.publishedAt || nowIso();
          job.reviewReason = '';
          feeResult = ensureAdminWaivedFeeRecord(user.email, 'job', job);
          addJobHistory(job.id, user.email, 'published', 'Published directly by administrator (no approval required; fee waived).');
          addJobAudit(user.email, 'admin_publish_job', 'job', job.id, job.title, { feeStatus: job.feeStatus });
        } else if (!isDraft && !user.isAdmin && ['draft', 'rejected'].includes(job.status)) {
          job.status = 'pending_review';
          job.reviewReason = '';
          feeResult = ensureFeeRecordForSubmission(user.email, 'job', job);
          addJobHistory(job.id, user.email, 'submitted', `Submitted for review (${feeResult.feeRecord.referenceId}).`);
          addSharedNotification(null, 'admin', 'job_submitted', 'New job post pending approval', `"${job.title}" by ${job.companyName} (${job.municipality}).`, 'job', job.id);
        } else {
          // Editing an existing listing never generates a new ₱10 fee record.
          addJobHistory(job.id, user.email, 'edited', 'Updated job listing details (no extra listing charge).');
        }
      } else {
        const imageUrl = body.image ? await resolveUploadedImage(body.image, 'job') : (emp.logoUrl || '');
        const now = nowIso();
        job = {
          id: makeId('job'),
          employerId: emp.id,
          ownerEmail: user.email,
          ...fields,
          imageUrl,
          featured: directPublish && !!body.featured,
          status: isDraft ? 'draft' : (directPublish ? 'published' : 'pending_review'),
          reviewReason: '',
          feeRecordId: '',
          feeStatus: 'unbilled',
          views: 0,
          publishedAt: directPublish ? now : null,
          createdAt: now,
          updatedAt: now
        };
        jdb.jobs.unshift(job);
        if (directPublish) {
          feeResult = ensureAdminWaivedFeeRecord(user.email, 'job', job);
          addJobHistory(job.id, user.email, 'published', 'Published directly by administrator (no approval required; fee waived).');
          addJobAudit(user.email, 'admin_publish_job', 'job', job.id, job.title, { feeStatus: job.feeStatus });
        } else if (!isDraft) {
          feeResult = ensureFeeRecordForSubmission(user.email, 'job', job);
          addJobHistory(job.id, user.email, 'submitted', `Submitted for review (${feeResult.feeRecord.referenceId}).`);
          addSharedNotification(
            user.email, 'user', 'job_submitted',
            'Job submission received',
            `"${job.title}" is pending admin review. Listing ref: ${feeResult.feeRecord.referenceId} (₱${feeResult.feeRecord.amountPhp}).`,
            'job', job.id
          );
          addSharedNotification(
            null, 'admin', 'job_submitted',
            'New job post pending approval',
            `"${job.title}" by ${job.companyName} (${job.municipality}) — ref ${feeResult.feeRecord.referenceId}.`,
            'job', job.id
          );
        } else {
          addJobHistory(job.id, user.email, 'draft_saved', 'Saved as draft.');
        }
      }

      saveJobsDb(jdb);
      return sendJson(res, 200, {
        job,
        feeRecord: feeResult.feeRecord || (job.feeRecordId ? jdb.feeRecords.find(f => f.id === job.feeRecordId) || null : null)
      });
    }

    if (method === 'POST' && /^\/api\/jobs\/employer\/listings\/[^/]+\/status$/.test(urlPath)) {
      const user = await resolveSessionUser(req, res);
      if (!user) return sendJson(res, 401, { error: 'Sign in required.' });
      const id = safeDecode(urlPath.split('/')[5]);
      const job = jdb.jobs.find(j => j.id === id && normEmail(j.ownerEmail) === user.email);
      if (!job) return sendJson(res, 404, { error: 'Job listing not found.' });
      const body = await readJsonBody(req, 8 * 1024);
      if (body.action === 'close') {
        if (!['published', 'pending_review'].includes(job.status)) return sendJson(res, 400, { error: 'Only published or pending listings can be closed.' });
        job.status = 'closed';
        job.updatedAt = nowIso();
        addJobHistory(job.id, user.email, 'closed', 'Marked as filled / closed by employer.');
      } else if (body.action === 'reopen') {
        if (job.status !== 'closed') return sendJson(res, 400, { error: 'Only closed listings can be reopened.' });
        if (job.deadline < todayDate()) return sendJson(res, 400, { error: 'Extend the application deadline first before reopening.' });
        if (!['settled', 'waived'].includes(job.feeStatus)) {
          if (user.isAdmin) ensureAdminWaivedFeeRecord(user.email, 'job', job);
          else return sendJson(res, 400, { error: 'Submit the listing for admin approval first.' });
        }
        job.status = 'published';
        job.updatedAt = nowIso();
        addJobHistory(job.id, user.email, 'reopened', 'Reopened by employer (no extra listing charge).');
      } else {
        return sendJson(res, 400, { error: 'Unknown status action.' });
      }
      saveJobsDb(jdb);
      return sendJson(res, 200, { job });
    }

    if (method === 'POST' && /^\/api\/jobs\/employer\/applications\/[^/]+$/.test(urlPath)) {
      const user = await resolveSessionUser(req, res);
      if (!user) return sendJson(res, 401, { error: 'Sign in required.' });
      const emp = getEmployerByEmail(user.email);
      if (!emp && !user.isAdmin) return sendJson(res, 403, { error: 'Employer profile required.' });
      const id = safeDecode(urlPath.split('/')[5]);
      const app = jdb.applications.find(a => a.id === id && (user.isAdmin || (emp && a.employerId === emp.id)));
      if (!app) return sendJson(res, 404, { error: 'Application not found.' });
      if (app.status === 'withdrawn') return sendJson(res, 400, { error: 'This application was withdrawn by the applicant.' });

      const body = await readJsonBody(req, 16 * 1024);
      const prev = app.status;
      const nextStatus = APPLICATION_STATUSES.includes(body.status) && body.status !== 'withdrawn' ? body.status : prev;
      app.status = nextStatus;
      if (body.employerResponse !== undefined) app.employerResponse = sanitizeStr(body.employerResponse, 1500);
      if (body.privateNotes !== undefined) app.privateNotes = sanitizeStr(body.privateNotes, 1500);
      if (body.interviewAt !== undefined) app.interviewAt = sanitizeStr(body.interviewAt, 60);
      if (body.interviewLocation !== undefined) app.interviewLocation = sanitizeStr(body.interviewLocation, 240);
      if (body.interviewNotes !== undefined) app.interviewNotes = sanitizeStr(body.interviewNotes, 600);
      app.respondedAt = nowIso();
      app.updatedAt = nowIso();

      const note = sanitizeStr(body.note || body.employerResponse || `Status updated to ${nextStatus}`, 400);
      if (nextStatus !== prev || body.employerResponse || body.interviewAt) {
        addAppHistory(app.id, prev, nextStatus, user.email, note);
        const job = jdb.jobs.find(j => j.id === app.jobId);
        const label = nextStatus.replace(/_/g, ' ');
        addSharedNotification(
          app.seekerEmail, 'user', 'job_app_update',
          `Application ${label}: ${job ? job.title : 'Vacancy'}`,
          body.interviewAt
            ? `Interview scheduled (${body.interviewAt.replace('T', ' ')})${body.interviewLocation ? ' at ' + body.interviewLocation : ''}.`
            : (app.employerResponse ? app.employerResponse.slice(0, 140) : `Your application status is now ${label}.`),
          'job_application', app.id
        );
      }
      saveJobsDb(jdb);
      return sendJson(res, 200, { application: applicationForEmployer(app) });
    }

    if (method === 'POST' && urlPath === '/api/jobs/credits/request') {
      const user = await resolveSessionUser(req, res);
      if (!user) return sendJson(res, 401, { error: 'Sign in required.' });
      const body = await readJsonBody(req, 8 * 1024);
      const credits = Math.max(1, Math.min(200, Math.round(Number(body.credits) || 1)));
      const fee = listingFeePhp();
      const amountPhp = credits * fee;
      const reqRec = {
        id: makeId('jcreq'),
        referenceId: makeFeeRef(),
        email: user.email,
        credits,
        amountPhp,
        note: sanitizeStr(body.note || '', 300),
        status: 'pending',
        adminNote: '',
        createdAt: nowIso(),
        updatedAt: nowIso()
      };
      jdb.creditRequests.unshift(reqRec);
      addJobAudit(user.email, 'request_credits', 'credit_request', reqRec.id, `${credits} post credit(s) — ₱${amountPhp}`, {});
      saveJobsDb(jdb);
      addSharedNotification(null, 'admin', 'job_credit_req', `Post credit request (${credits} credits)`, `${user.email} requested ${credits} Post & Jobs credits (₱${amountPhp}).`, 'job_credit_request', reqRec.id);
      return sendJson(res, 200, { request: reqRec });
    }

    /* ================= USER ADVERTISEMENTS & CLASSIFIEDS ================= */
    if (method === 'GET' && urlPath === '/api/jobs/my-ads') {
      const user = await resolveSessionUser(req, res);
      if (!user) return sendJson(res, 401, { error: 'Sign in to manage your advertisements.' });
      const catMap = mapById(jdb.categories);
      const emp = getEmployerByEmail(user.email);
      const myAds = jdb.ads
        .filter(a => normEmail(a.ownerEmail) === user.email)
        .sort((a, b) => String(b.updatedAt || b.createdAt).localeCompare(String(a.updatedAt || a.createdAt)))
        .map(a => ({
          ...a,
          categoryName: catMap.get(a.categoryId)?.name || 'Announcement',
          categoryIco: catMap.get(a.categoryId)?.ico || '📢'
        }));
      return sendJson(res, 200, {
        user: { email: user.email, name: user.name, isAdmin: !!user.isAdmin },
        unlimitedCredits: !!user.isAdmin,
        listingFeePhp: listingFeePhp(),
        towns: MARINDUQUE_TOWNS,
        defaultProvince: DEFAULT_PROVINCE,
        durations: AD_DURATIONS,
        employer: emp,
        adCategories: jdb.categories.filter(c => c.group === 'ad' && c.active).sort((a, b) => (a.sortOrder || 99) - (b.sortOrder || 99)),
        credits: ensureCreditAccount(user.email),
        ads: myAds,
        feeRecords: jdb.feeRecords.filter(f => normEmail(f.ownerEmail) === user.email && f.targetType === 'ad')
      });
    }

    if (method === 'POST' && urlPath === '/api/jobs/my-ads') {
      const user = await resolveSessionUser(req, res);
      if (!user) return sendJson(res, 401, { error: 'Sign in to post an advertisement.' });
      const emp = getEmployerByEmail(user.email);
      if (emp && emp.suspended && !user.isAdmin) return sendJson(res, 403, { error: 'Your account is currently suspended from posting.' });
      const body = await readJsonBody(req, 18 * 1024 * 1024);
      const isDraft = body.mode === 'draft';
      const fields = validateAdPayload(body, isDraft, !!user.isAdmin, user.email);

      if (!body.id && fields.submissionKey) {
        const dup = jdb.ads.find(a => normEmail(a.ownerEmail) === user.email && a.submissionKey === fields.submissionKey);
        if (dup) {
          return sendJson(res, 200, {
            ad: dup,
            feeRecord: dup.feeRecordId ? jdb.feeRecords.find(f => f.id === dup.feeRecordId) || null : null,
            deduplicated: true
          });
        }
      }

      let images = [];
      if (Array.isArray(body.images)) {
        for (const item of body.images.slice(0, MAX_AD_IMAGES)) {
          const u = await resolveUploadedImage(item, 'ad');
          if (u) images.push(u);
        }
      }

      const directPublish = !!user.isAdmin && !isDraft;
      let ad;
      let feeResult = { feeRecord: null, created: false };
      if (body.id) {
        ad = jdb.ads.find(a => a.id === body.id && normEmail(a.ownerEmail) === user.email);
        if (!ad) return sendJson(res, 404, { error: 'Advertisement not found.' });
        Object.assign(ad, fields, { images: body.images !== undefined ? images : ad.images, updatedAt: nowIso() });
        if (directPublish && body.featured !== undefined) ad.featured = !!body.featured;
        if (directPublish && ['draft', 'rejected', 'pending_review'].includes(ad.status)) {
          ad.status = 'published';
          ad.publishedAt = ad.publishedAt || nowIso();
          ad.expiresAt = ad.expiresAt || new Date(Date.now() + (Number(ad.durationDays) || 30) * 86400000).toISOString();
          ad.reviewReason = '';
          feeResult = ensureAdminWaivedFeeRecord(user.email, 'ad', ad);
          addJobAudit(user.email, 'admin_publish_ad', 'ad', ad.id, ad.title, { feeStatus: ad.feeStatus });
        } else if (!isDraft && !user.isAdmin && ['draft', 'rejected'].includes(ad.status)) {
          ad.status = 'pending_review';
          ad.reviewReason = '';
          feeResult = ensureFeeRecordForSubmission(user.email, 'ad', ad);
          addSharedNotification(null, 'admin', 'ad_submitted', 'New advertisement pending review', `"${ad.title}" by ${ad.businessName} (${ad.municipality}).`, 'ad', ad.id);
        }
      } else {
        const now = nowIso();
        ad = {
          id: makeId('jad'),
          ownerEmail: user.email,
          employerId: emp ? emp.id : '',
          ...fields,
          images,
          featured: directPublish && !!body.featured,
          status: isDraft ? 'draft' : (directPublish ? 'published' : 'pending_review'),
          reviewReason: '',
          feeRecordId: '',
          feeStatus: 'unbilled',
          views: 0,
          publishedAt: directPublish ? now : null,
          expiresAt: directPublish ? new Date(Date.now() + (Number(fields.durationDays) || 30) * 86400000).toISOString() : null,
          createdAt: now,
          updatedAt: now
        };
        jdb.ads.unshift(ad);
        if (directPublish) {
          feeResult = ensureAdminWaivedFeeRecord(user.email, 'ad', ad);
          addJobAudit(user.email, 'admin_publish_ad', 'ad', ad.id, ad.title, { feeStatus: ad.feeStatus });
        } else if (!isDraft) {
          feeResult = ensureFeeRecordForSubmission(user.email, 'ad', ad);
          addSharedNotification(
            user.email, 'user', 'ad_submitted',
            'Advertisement submitted',
            `"${ad.title}" is pending admin review. Listing ref: ${feeResult.feeRecord.referenceId} (₱${feeResult.feeRecord.amountPhp}).`,
            'ad', ad.id
          );
          addSharedNotification(
            null, 'admin', 'ad_submitted',
            'New advertisement pending review',
            `"${ad.title}" by ${ad.businessName} (${ad.municipality}) — ref ${feeResult.feeRecord.referenceId}.`,
            'ad', ad.id
          );
        }
      }
      saveJobsDb(jdb);
      return sendJson(res, 200, {
        ad,
        feeRecord: feeResult.feeRecord || (ad.feeRecordId ? jdb.feeRecords.find(f => f.id === ad.feeRecordId) || null : null)
      });
    }

    /* ================= ADMIN MODERATION & MANAGEMENT ================= */
    if (urlPath.startsWith('/api/jobs/admin/')) {
      const user = await resolveSessionUser(req, res);
      if (!user) return sendJson(res, 401, { error: 'Admin sign-in required.' });
      if (!user.isAdmin) return sendJson(res, 403, { error: 'Administrator permission required.' });

      if (method === 'GET' && urlPath === '/api/jobs/admin/overview') {
        const catMap = mapById(jdb.categories);
        const empMap = mapById(jdb.employers);
        const jobMap = mapById(jdb.jobs);
        const settledTotal = jdb.feeRecords.filter(f => f.status === 'settled').reduce((s, f) => s + (Number(f.amountPhp) || 0), 0);
        const pendingFees = jdb.feeRecords.filter(f => f.status === 'pending_verification').length;
        const pendingJobs = jdb.jobs.filter(j => j.status === 'pending_review').length;
        const pendingAds = jdb.ads.filter(a => a.status === 'pending_review').length;
        const openReports = jdb.reports.filter(r => ['open', 'reviewing'].includes(r.status)).length;
        const pendingCreditReqs = jdb.creditRequests.filter(r => r.status === 'pending').length;

        return sendJson(res, 200, {
          storageMode: getStorageMode(),
          adminClaimed: adminHasCredential(),
          settings: jdb.settings,
          counts: {
            totalPending: pendingJobs + pendingAds + openReports + pendingCreditReqs,
            pendingJobs,
            publishedJobs: jdb.jobs.filter(j => j.status === 'published').length,
            rejectedJobs: jdb.jobs.filter(j => j.status === 'rejected').length,
            expiredJobs: jdb.jobs.filter(j => j.status === 'expired').length,
            closedJobs: jdb.jobs.filter(j => j.status === 'closed').length,
            pendingAds,
            publishedAds: jdb.ads.filter(a => a.status === 'published').length,
            rejectedAds: jdb.ads.filter(a => a.status === 'rejected').length,
            expiredAds: jdb.ads.filter(a => a.status === 'expired').length,
            employers: jdb.employers.length,
            seekers: jdb.seekers.length,
            applications: jdb.applications.length,
            openReports,
            pendingFees,
            settledTotal,
            pendingCreditReqs
          },
          jobs: jdb.jobs.map(j => ({
            ...j,
            categoryName: catMap.get(j.categoryId)?.name || 'General',
            categoryIco: catMap.get(j.categoryId)?.ico || '💼',
            salaryDisplay: formatSalaryDisplay(j.salaryMin, j.salaryMax, j.salaryNote),
            applicantCount: jdb.applications.filter(a => a.jobId === j.id && a.status !== 'withdrawn').length,
            feeRef: jdb.feeRecords.find(f => f.id === j.feeRecordId)?.referenceId || ''
          })),
          ads: jdb.ads.map(a => ({
            ...a,
            categoryName: catMap.get(a.categoryId)?.name || 'Announcement',
            categoryIco: catMap.get(a.categoryId)?.ico || '📢',
            feeRef: jdb.feeRecords.find(f => f.id === a.feeRecordId)?.referenceId || ''
          })),
          employers: jdb.employers.map(e => ({
            ...e,
            jobCount: jdb.jobs.filter(j => j.employerId === e.id).length,
            publishedJobCount: jdb.jobs.filter(j => j.employerId === e.id && j.status === 'published').length
          })),
          seekers: jdb.seekers.map(s => ({
            id: s.id,
            email: s.email,
            fullName: s.fullName,
            municipality: s.municipality,
            contactNumber: s.contactNumber,
            hasCv: !!s.cvDocId,
            cvDocId: s.cvDocId || '',
            cvFileName: s.cvFileName || '',
            skillsCount: (s.skills || []).length,
            appCount: jdb.applications.filter(a => normEmail(a.seekerEmail) === normEmail(s.email)).length,
            createdAt: s.createdAt
          })),
          applications: jdb.applications.slice(0, 200).map(a => ({
            id: a.id,
            jobId: a.jobId,
            jobTitle: jobMap.get(a.jobId)?.title || 'Job Listing',
            companyName: empMap.get(a.employerId)?.companyName || '',
            seekerName: a.seekerName,
            seekerEmail: a.seekerEmail,
            municipality: a.municipality,
            status: a.status,
            createdAt: a.createdAt
          })),
          jobCategories: enrichedCategories('job'),
          adCategories: enrichedCategories('ad'),
          feeRecords: jdb.feeRecords.slice(0, 300),
          creditRequests: jdb.creditRequests.slice(0, 150),
          creditTransactions: jdb.creditTransactions.slice(0, 200),
          reports: jdb.reports.slice(0, 200),
          auditLogs: jdb.auditLogs.slice(0, 300)
        });
      }

      if (method === 'POST' && urlPath === '/api/jobs/admin/settings') {
        const body = await readJsonBody(req, 8 * 1024);
        const fee = Number(body.listingFeePhp);
        if (!Number.isFinite(fee) || fee < 0 || fee > 10000) {
          return sendJson(res, 400, { error: 'Listing fee must be a valid amount between ₱0 and ₱10,000.' });
        }
        const defaultAdDays = AD_DURATIONS.includes(Number(body.defaultAdDays)) ? Number(body.defaultAdDays) : jdb.settings.defaultAdDays;
        jdb.settings.listingFeePhp = Math.round(fee * 100) / 100;
        jdb.settings.defaultAdDays = defaultAdDays;
        jdb.settings.updatedBy = user.email;
        jdb.settings.updatedAt = nowIso();
        addJobAudit(user.email, 'update_settings', 'settings', 'jobs', `Listing fee set to ₱${jdb.settings.listingFeePhp} per post`, jdb.settings);
        saveJobsDb(jdb);
        return sendJson(res, 200, { settings: jdb.settings });
      }

      if (method === 'POST' && urlPath.startsWith('/api/jobs/admin/jobs/')) {
        const id = safeDecode(urlPath.slice('/api/jobs/admin/jobs/'.length));
        const job = jdb.jobs.find(j => j.id === id);
        if (!job) return sendJson(res, 404, { error: 'Job listing not found.' });
        const body = await readJsonBody(req, 16 * 1024);
        const action = String(body.action || '');
        const reason = sanitizeStr(body.reason || '', 500);

        if (action === 'edit') {
          const merged = Object.assign({}, job, body);
          const cleaned = validateJobPayload(merged, false, true, job.ownerEmail || ADMIN_EMAIL);
          delete cleaned.submissionKey;
          Object.assign(job, cleaned);
          if (body.image !== undefined) job.imageUrl = body.image ? await resolveUploadedImage(body.image, 'job') : '';
          if (body.featured !== undefined) job.featured = !!body.featured;
          if (body.urgent !== undefined) job.urgent = !!body.urgent;
          addJobHistory(job.id, user.email, 'edited_by_admin', 'Listing details edited by administrator.');
          addJobAudit(user.email, 'edit_job', 'job', job.id, job.title, {});
        } else if (action === 'approve') {
          const settleMode = body.waiveFee ? 'waive' : (body.settleFee ? 'settle' : '');
          const feeRes = finalizeFeeOnApprove(job, user.email, settleMode, body.feeNote);
          if (!feeRes.ok) return sendJson(res, 400, { error: feeRes.error, needsFeeSettlement: true });
          job.status = 'published';
          job.publishedAt = job.publishedAt || nowIso();
          job.reviewReason = '';
          addJobHistory(job.id, user.email, 'approved', 'Approved and published by admin.');
          addJobAudit(user.email, 'approve_job', 'job', job.id, job.title, { feeStatus: job.feeStatus });
          addSharedNotification(job.ownerEmail, 'user', 'job_approved', 'Job post approved!', `Your job listing "${job.title}" is now live in the Post & Jobs Portal.`, 'job', job.id);
        } else if (action === 'reject') {
          const finalReason = reason || 'Declined by administrator.';
          job.status = 'rejected';
          job.reviewReason = finalReason;
          releaseFeeOnReject(job, user.email);
          addJobHistory(job.id, user.email, 'rejected', finalReason);
          addJobAudit(user.email, 'reject_job', 'job', job.id, `${job.title}: ${finalReason}`, {});
          addSharedNotification(job.ownerEmail, 'user', 'job_rejected', 'Job post not approved', `"${job.title}" was declined: ${finalReason}`, 'job', job.id);
        } else if (action === 'unpublish' || action === 'remove') {
          job.status = 'rejected';
          job.reviewReason = reason || 'Removed by administrator.';
          addJobHistory(job.id, user.email, 'removed', job.reviewReason);
          addJobAudit(user.email, 'remove_job', 'job', job.id, `${job.title}: ${job.reviewReason}`, {});
        } else if (action === 'expire') {
          job.status = 'expired';
          addJobHistory(job.id, user.email, 'expired', 'Marked expired by administrator.');
          addJobAudit(user.email, 'expire_job', 'job', job.id, job.title, {});
        } else if (action === 'toggle_featured') {
          job.featured = !job.featured;
          addJobAudit(user.email, 'toggle_featured_job', 'job', job.id, `${job.title} featured=${job.featured}`, {});
        } else if (action === 'toggle_urgent') {
          job.urgent = !job.urgent;
          addJobAudit(user.email, 'toggle_urgent_job', 'job', job.id, `${job.title} urgent=${job.urgent}`, {});
        } else {
          return sendJson(res, 400, { error: 'Unknown admin job action.' });
        }
        job.updatedAt = nowIso();
        saveJobsDb(jdb);
        return sendJson(res, 200, { job });
      }

      if (method === 'POST' && urlPath.startsWith('/api/jobs/admin/ads/')) {
        const id = safeDecode(urlPath.slice('/api/jobs/admin/ads/'.length));
        const ad = jdb.ads.find(a => a.id === id);
        if (!ad) return sendJson(res, 404, { error: 'Advertisement not found.' });
        const body = await readJsonBody(req, 16 * 1024);
        const action = String(body.action || '');
        const reason = sanitizeStr(body.reason || '', 500);

        if (action === 'edit') {
          const merged = Object.assign({}, ad, body);
          const cleaned = validateAdPayload(merged, false, true, ad.ownerEmail || ADMIN_EMAIL);
          delete cleaned.submissionKey;
          Object.assign(ad, cleaned);
          if (Array.isArray(body.images)) {
            const imgs = [];
            for (const item of body.images.slice(0, 6)) {
              const u = await resolveUploadedImage(item, 'ad');
              if (u) imgs.push(u);
            }
            ad.images = imgs;
          }
          if (body.featured !== undefined) ad.featured = !!body.featured;
          addJobAudit(user.email, 'edit_ad', 'ad', ad.id, ad.title, {});
        } else if (action === 'approve') {
          const settleMode = body.waiveFee ? 'waive' : (body.settleFee ? 'settle' : '');
          const feeRes = finalizeFeeOnApprove(ad, user.email, settleMode, body.feeNote);
          if (!feeRes.ok) return sendJson(res, 400, { error: feeRes.error, needsFeeSettlement: true });
          const now = Date.now();
          ad.status = 'published';
          ad.publishedAt = ad.publishedAt || new Date(now).toISOString();
          ad.expiresAt = new Date(now + (Number(ad.durationDays) || 30) * 86400000).toISOString();
          ad.reviewReason = '';
          addJobAudit(user.email, 'approve_ad', 'ad', ad.id, ad.title, { feeStatus: ad.feeStatus });
          addSharedNotification(ad.ownerEmail, 'user', 'ad_approved', 'Advertisement approved!', `Your advertisement "${ad.title}" is now published.`, 'ad', ad.id);
        } else if (action === 'reject') {
          const finalReason = reason || 'Declined by administrator.';
          ad.status = 'rejected';
          ad.reviewReason = finalReason;
          releaseFeeOnReject(ad, user.email);
          addJobAudit(user.email, 'reject_ad', 'ad', ad.id, `${ad.title}: ${finalReason}`, {});
          addSharedNotification(ad.ownerEmail, 'user', 'ad_rejected', 'Advertisement not approved', `"${ad.title}" was declined: ${finalReason}`, 'ad', ad.id);
        } else if (action === 'remove') {
          ad.status = 'rejected';
          ad.reviewReason = reason || 'Removed by administrator.';
          addJobAudit(user.email, 'remove_ad', 'ad', ad.id, `${ad.title}: ${ad.reviewReason}`, {});
        } else if (action === 'toggle_featured') {
          ad.featured = !ad.featured;
          addJobAudit(user.email, 'toggle_featured_ad', 'ad', ad.id, `${ad.title} featured=${ad.featured}`, {});
        } else {
          return sendJson(res, 400, { error: 'Unknown admin ad action.' });
        }
        ad.updatedAt = nowIso();
        saveJobsDb(jdb);
        return sendJson(res, 200, { ad });
      }

      if (method === 'POST' && urlPath.startsWith('/api/jobs/admin/employers/')) {
        const id = safeDecode(urlPath.slice('/api/jobs/admin/employers/'.length));
        const emp = jdb.employers.find(e => e.id === id);
        if (!emp) return sendJson(res, 404, { error: 'Employer not found.' });
        const body = await readJsonBody(req, 8 * 1024);
        if (body.action === 'suspend') {
          emp.suspended = true;
          emp.suspendReason = sanitizeStr(body.reason || 'Suspended by administrator.', 300);
          addJobAudit(user.email, 'suspend_employer', 'employer', emp.id, `${emp.companyName}: ${emp.suspendReason}`, {});
          addSharedNotification(emp.email, 'user', 'employer_suspended', 'Employer account suspended', emp.suspendReason, 'employer', emp.id);
        } else if (body.action === 'restore') {
          emp.suspended = false;
          emp.suspendReason = '';
          addJobAudit(user.email, 'restore_employer', 'employer', emp.id, emp.companyName, {});
          addSharedNotification(emp.email, 'user', 'employer_restored', 'Employer account restored', `Your employer profile "${emp.companyName}" has been restored.`, 'employer', emp.id);
        } else if (body.action === 'toggle_verified') {
          emp.verifiedBadge = !emp.verifiedBadge;
          addJobAudit(user.email, 'verify_employer', 'employer', emp.id, `${emp.companyName} verified=${emp.verifiedBadge}`, {});
        } else {
          return sendJson(res, 400, { error: 'Unknown employer action.' });
        }
        emp.updatedAt = nowIso();
        saveJobsDb(jdb);
        return sendJson(res, 200, { employer: emp });
      }

      if (method === 'POST' && urlPath.startsWith('/api/jobs/admin/fees/')) {
        const id = safeDecode(urlPath.slice('/api/jobs/admin/fees/'.length));
        const fee = jdb.feeRecords.find(f => f.id === id);
        if (!fee) return sendJson(res, 404, { error: 'Listing fee record not found.' });
        const body = await readJsonBody(req, 8 * 1024);
        const note = sanitizeStr(body.note || '', 300);
        if (body.action === 'settle') {
          fee.status = 'settled';
          fee.settledAt = nowIso();
          fee.recordedBy = user.email;
          fee.methodNote = note || `Settled (₱${fee.amountPhp}) recorded by admin`;
          addJobAudit(user.email, 'settle_fee', 'fee', fee.id, `${fee.referenceId}: ${fee.methodNote}`, {});
        } else if (body.action === 'waive') {
          fee.status = 'waived';
          fee.settledAt = nowIso();
          fee.recordedBy = user.email;
          fee.methodNote = note || 'Fee waived by admin';
          addJobAudit(user.email, 'waive_fee', 'fee', fee.id, `${fee.referenceId}: ${fee.methodNote}`, {});
        } else if (body.action === 'refund') {
          fee.status = 'refunded';
          fee.recordedBy = user.email;
          fee.methodNote = note || 'Marked refunded by admin';
          addJobAudit(user.email, 'refund_fee', 'fee', fee.id, `${fee.referenceId}: ${fee.methodNote}`, {});
        } else {
          return sendJson(res, 400, { error: 'Unknown fee action.' });
        }
        fee.updatedAt = nowIso();
        const target = fee.targetType === 'job'
          ? jdb.jobs.find(j => j.id === fee.targetId)
          : jdb.ads.find(a => a.id === fee.targetId);
        if (target) target.feeStatus = fee.status;
        saveJobsDb(jdb);
        return sendJson(res, 200, { fee });
      }

      if (method === 'POST' && urlPath === '/api/jobs/admin/credits') {
        const body = await readJsonBody(req, 8 * 1024);
        const email = normEmail(body.email);
        const credits = Math.max(1, Math.min(500, Math.round(Number(body.credits) || 0)));
        const reason = sanitizeStr(body.reason || 'Admin credit grant', 300);
        if (!email || !email.includes('@')) return sendJson(res, 400, { error: 'Valid user email is required.' });
        if (!credits) return sendJson(res, 400, { error: 'Credits must be at least 1.' });
        const acc = ensureCreditAccount(email);
        acc.available += credits;
        acc.totalGranted += credits;
        acc.updatedAt = nowIso();
        const fee = listingFeePhp();
        recordCreditTx(email, 'grant', credits, credits * fee, makeFeeRef(), reason, user.email);
        addJobAudit(user.email, 'grant_credits', 'credit', email, `+${credits} credits: ${reason}`, {});
        saveJobsDb(jdb);
        addSharedNotification(email, 'user', 'job_credits_granted', `Received ${credits} Post & Jobs credit(s)`, `${reason}. Current balance: ${acc.available} credit(s).`, 'job_credits', email);
        return sendJson(res, 200, { account: acc });
      }

      if (method === 'POST' && urlPath.startsWith('/api/jobs/admin/credit-requests/')) {
        const id = safeDecode(urlPath.slice('/api/jobs/admin/credit-requests/'.length));
        const cr = jdb.creditRequests.find(r => r.id === id);
        if (!cr) return sendJson(res, 404, { error: 'Credit request not found.' });
        if (cr.status !== 'pending') return sendJson(res, 400, { error: 'Credit request already processed.' });
        const body = await readJsonBody(req, 8 * 1024);
        const note = sanitizeStr(body.note || '', 300);
        if (body.action === 'approve') {
          cr.status = 'fulfilled';
          cr.adminNote = note || 'Approved by admin';
          const acc = ensureCreditAccount(cr.email);
          acc.available += cr.credits;
          acc.totalGranted += cr.credits;
          acc.updatedAt = nowIso();
          recordCreditTx(cr.email, 'grant', cr.credits, cr.amountPhp, cr.referenceId, `Fulfilled credit request: ${cr.adminNote}`, user.email);
          addJobAudit(user.email, 'approve_credit_req', 'credit_request', cr.id, `+${cr.credits} to ${cr.email}`, {});
          addSharedNotification(cr.email, 'user', 'job_credits_granted', 'Post credit request approved', `${cr.credits} Post & Jobs credit(s) added to your account.`, 'job_credit_request', cr.id);
        } else {
          cr.status = 'declined';
          cr.adminNote = note || 'Declined by admin';
          addJobAudit(user.email, 'decline_credit_req', 'credit_request', cr.id, `${cr.email}: ${cr.adminNote}`, {});
          addSharedNotification(cr.email, 'user', 'job_credits_declined', 'Post credit request declined', cr.adminNote, 'job_credit_request', cr.id);
        }
        cr.updatedAt = nowIso();
        saveJobsDb(jdb);
        return sendJson(res, 200, { request: cr });
      }

      if (method === 'GET' && urlPath === '/api/jobs/admin/categories') {
        return sendJson(res, 200, {
          jobCategories: enrichedCategories('job'),
          adCategories: enrichedCategories('ad')
        });
      }

      if (method === 'POST' && urlPath === '/api/jobs/admin/categories') {
        const body = await readJsonBody(req, 32 * 1024);
        const group = body.group === 'ad' ? 'ad' : 'job';

        if (body.action === 'reorder' && Array.isArray(body.orderedIds)) {
          const orderMap = new Map();
          let rank = 1;
          for (const rawId of body.orderedIds) {
            const cid = sanitizeStr(rawId, 80);
            if (cid && !orderMap.has(cid)) orderMap.set(cid, rank++);
          }
          jdb.categories.filter(c => c.group === group).forEach(c => {
            c.sortOrder = orderMap.has(c.id) ? orderMap.get(c.id) : rank++;
          });
          addJobAudit(user.email, 'reorder_categories', 'category', group, `Reordered ${group} categories`, {});
          saveJobsDb(jdb);
          return sendJson(res, 200, { jobCategories: enrichedCategories('job'), adCategories: enrichedCategories('ad') });
        }

        if (body.id) {
          const cat = jdb.categories.find(c => c.id === body.id);
          if (!cat) return sendJson(res, 404, { error: 'Category not found.' });
          if (body.name !== undefined) {
            const nm = sanitizeStr(body.name, 80);
            if (nm.length < 2) return sendJson(res, 400, { error: 'Category name must be at least 2 characters.' });
            const slug = makeSlug(nm);
            if (!slug) return sendJson(res, 400, { error: 'Category name must include letters or numbers.' });
            if (jdb.categories.some(c => c.id !== cat.id && c.group === cat.group && c.slug === slug)) {
              return sendJson(res, 409, { error: 'Another category in this group already uses that name.' });
            }
            cat.name = nm;
            cat.slug = slug;
          }
          if (body.ico !== undefined) cat.ico = sanitizeStr(body.ico || (cat.group === 'ad' ? '📢' : '💼'), 8);
          if (body.description !== undefined) cat.description = sanitizeStr(body.description, 220);
          if (body.active !== undefined) cat.active = !!body.active;
          if (body.sortOrder !== undefined) cat.sortOrder = Math.max(1, Math.min(999, Math.round(Number(body.sortOrder) || cat.sortOrder)));
          addJobAudit(user.email, 'update_category', 'category', cat.id, `${cat.name} (active=${cat.active})`, {});
        } else {
          const name = sanitizeStr(body.name, 80);
          if (name.length < 2) return sendJson(res, 400, { error: 'Category name is required.' });
          const slug = makeSlug(name);
          if (!slug) return sendJson(res, 400, { error: 'Category name must include letters or numbers.' });
          if (jdb.categories.some(c => c.group === group && c.slug === slug)) {
            return sendJson(res, 409, { error: 'A category with that name already exists.' });
          }
          const groupCount = jdb.categories.filter(c => c.group === group).length;
          const cat = {
            id: makeId(group === 'ad' ? 'ad_cat' : 'jb_cat'),
            group,
            slug,
            name,
            ico: sanitizeStr(body.ico || (group === 'ad' ? '📢' : '💼'), 8),
            description: sanitizeStr(body.description || '', 220),
            active: body.active === undefined ? true : !!body.active,
            sortOrder: Math.max(1, Math.min(999, Math.round(Number(body.sortOrder) || (groupCount + 1))))
          };
          jdb.categories.push(cat);
          addJobAudit(user.email, 'create_category', 'category', cat.id, `${group}: ${name}`, {});
        }
        saveJobsDb(jdb);
        return sendJson(res, 200, { jobCategories: enrichedCategories('job'), adCategories: enrichedCategories('ad') });
      }

      if (method === 'DELETE' && urlPath.startsWith('/api/jobs/admin/categories/')) {
        const id = safeDecode(urlPath.slice('/api/jobs/admin/categories/'.length));
        const idx = jdb.categories.findIndex(c => c.id === id);
        if (idx < 0) return sendJson(res, 404, { error: 'Category not found.' });
        const cat = jdb.categories[idx];
        const attached = cat.group === 'job'
          ? jdb.jobs.filter(j => j.categoryId === id).length
          : jdb.ads.filter(a => a.categoryId === id).length;
        if (attached > 0) {
          return sendJson(res, 409, { error: `Cannot delete "${cat.name}" because ${attached} post(s) use it. Disable it instead.` });
        }
        jdb.categories.splice(idx, 1);
        addJobAudit(user.email, 'delete_category', 'category', cat.id, cat.name, {});
        saveJobsDb(jdb);
        return sendJson(res, 200, { jobCategories: enrichedCategories('job'), adCategories: enrichedCategories('ad') });
      }

      if (method === 'POST' && urlPath.startsWith('/api/jobs/admin/reports/')) {
        const id = safeDecode(urlPath.slice('/api/jobs/admin/reports/'.length));
        const rpt = jdb.reports.find(r => r.id === id);
        if (!rpt) return sendJson(res, 404, { error: 'Report not found.' });
        const body = await readJsonBody(req, 8 * 1024);
        rpt.status = ['open', 'reviewing', 'resolved', 'dismissed'].includes(body.status) ? body.status : 'resolved';
        rpt.adminNote = sanitizeStr(body.adminNote || '', 500);
        if (['resolved', 'dismissed'].includes(rpt.status)) rpt.resolvedAt = nowIso();
        addJobAudit(user.email, 'update_report', 'report', rpt.id, `${rpt.status}: ${rpt.adminNote}`, {});
        saveJobsDb(jdb);
        return sendJson(res, 200, { report: rpt });
      }
    }

    return sendJson(res, 404, { error: 'Post & Jobs API route not found.' });
  } catch (err) {
    const code = err.statusCode || 500;
    return sendJson(res, code, { error: err.message || 'Server error.' });
  }
}

module.exports = { handleJobsApi };
