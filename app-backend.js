// MorionMarket — Android APK hosting, CloudAPK auto-builder, verification, upload & assetlinks API.
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const { shared } = require('./digital-backend');

const APK_DIR = path.join(shared.DATA_DIR, 'apk');
const RUNTIME_APK_PATH = path.join(APK_DIR, 'morionmarket.apk');
const RUNTIME_META_PATH = path.join(APK_DIR, 'meta.json');
const RUNTIME_ASSETLINKS_PATH = path.join(APK_DIR, 'assetlinks.json');

const BUNDLED_APK_PATH = path.join(__dirname, 'downloads', 'morionmarket.apk');
const BUNDLED_META_PATH = path.join(__dirname, 'downloads', 'apk-meta.json');
const BUNDLED_ASSETLINKS_PATH = path.join(__dirname, '.well-known', 'assetlinks.json');

const PWABUILDER_CLOUDAPK_BASE = 'https://pwabuilder-cloudapk.azurewebsites.net';
const MAX_APK_BYTES = 60 * 1024 * 1024;
const MAX_UPLOAD_JSON_BYTES = 85 * 1024 * 1024;

// In-memory job registry so PWABuilder access tokens stay on the server only.
const activeBuildJobs = new Map();

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function validateApkBuffer(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 1024) {
    return { ok: false, error: 'The uploaded file is too small to be a valid Android APK.' };
  }
  if (buf.length > MAX_APK_BYTES) {
    return { ok: false, error: 'APK exceeds the 60 MB upload limit.' };
  }
  // Every Android APK is a ZIP archive starting with PK\x03\x04 and containing AndroidManifest.xml.
  if (buf[0] !== 0x50 || buf[1] !== 0x4b || buf[2] !== 0x03 || buf[3] !== 0x04) {
    return { ok: false, error: 'Invalid file format. Please upload a compiled Android .apk archive.' };
  }
  if (buf.indexOf(Buffer.from('AndroidManifest.xml')) === -1) {
    return { ok: false, error: 'Missing AndroidManifest.xml inside package. Please upload a real built Android .apk file.' };
  }
  return { ok: true };
}

// Pure-Node ZIP extractor via Central Directory (supports Stored=0 & Deflated=8, including data descriptors).
function extractZipEntries(zipBuf) {
  if (!Buffer.isBuffer(zipBuf) || zipBuf.length < 22) {
    throw new Error('Invalid ZIP buffer.');
  }
  // Locate End of Central Directory (EOCD: 0x06054b50) scanning from tail.
  let eocdOffset = -1;
  const minOffset = Math.max(0, zipBuf.length - 65557);
  for (let i = zipBuf.length - 22; i >= minOffset; i--) {
    if (zipBuf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) throw new Error('ZIP End-of-Central-Directory record missing.');

  const totalEntries = zipBuf.readUInt16LE(eocdOffset + 10);
  const cdOffset = zipBuf.readUInt32LE(eocdOffset + 16);
  const entries = [];
  let ptr = cdOffset;

  for (let idx = 0; idx < totalEntries && ptr + 46 <= zipBuf.length; idx++) {
    if (zipBuf.readUInt32LE(ptr) !== 0x02014b50) break;
    const compressionMethod = zipBuf.readUInt16LE(ptr + 10);
    const compressedSize = zipBuf.readUInt32LE(ptr + 20);
    const nameLen = zipBuf.readUInt16LE(ptr + 28);
    const extraLen = zipBuf.readUInt16LE(ptr + 30);
    const commentLen = zipBuf.readUInt16LE(ptr + 32);
    const localHeaderOffset = zipBuf.readUInt32LE(ptr + 42);
    const name = zipBuf.subarray(ptr + 46, ptr + 46 + nameLen).toString('utf8');
    ptr += 46 + nameLen + extraLen + commentLen;

    if (name.endsWith('/') || localHeaderOffset + 30 > zipBuf.length) continue;
    if (zipBuf.readUInt32LE(localHeaderOffset) !== 0x04034b50) continue;

    const lNameLen = zipBuf.readUInt16LE(localHeaderOffset + 26);
    const lExtraLen = zipBuf.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + lNameLen + lExtraLen;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > zipBuf.length) continue;

    const rawSlice = zipBuf.subarray(dataStart, dataEnd);
    let data = null;
    if (compressionMethod === 0) {
      data = Buffer.from(rawSlice);
    } else if (compressionMethod === 8) {
      data = zlib.inflateRawSync(rawSlice);
    }
    if (data) entries.push({ name, data });
  }
  return entries;
}

function readJsonSafe(filePath) {
  try {
    if (!fs.existsSync(filePath)) return null;
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (e) {
    return null;
  }
}

function writeAtomic(filePath, content) {
  ensureDir(path.dirname(filePath));
  const tmp = filePath + '.tmp-' + process.pid + '-' + Date.now();
  fs.writeFileSync(tmp, content);
  fs.renameSync(tmp, filePath);
}

function saveApkBinary(apkBuf, { fileName, version, notes, uploadedBy, targetUrl, packageId }) {
  const check = validateApkBuffer(apkBuf);
  if (!check.ok) {
    const err = new Error(check.error);
    err.statusCode = 400;
    throw err;
  }
  writeAtomic(RUNTIME_APK_PATH, apkBuf);
  const sha256 = crypto.createHash('sha256').update(apkBuf).digest('hex');
  const meta = {
    fileName: shared.sanitizeStr(fileName || 'MorionMarket.apk', 80) || 'MorionMarket.apk',
    version: shared.sanitizeStr(version || '1.0.0', 40) || '1.0.0',
    notes: shared.sanitizeStr(notes || '', 300),
    targetUrl: shared.sanitizeStr(targetUrl || '', 260),
    packageId: shared.sanitizeStr(packageId || 'com.morionmarket.app', 100),
    sizeBytes: apkBuf.length,
    sha256,
    updatedAt: shared.nowIso(),
    uploadedBy: shared.sanitizeStr(uploadedBy || '', 120)
  };
  writeAtomic(RUNTIME_META_PATH, JSON.stringify(meta, null, 2));
  return meta;
}

function getActiveApkRecord() {
  if (fs.existsSync(RUNTIME_APK_PATH)) {
    try {
      const st = fs.statSync(RUNTIME_APK_PATH);
      if (st.isFile() && st.size >= 1024) {
        const meta = readJsonSafe(RUNTIME_META_PATH) || {};
        return {
          available: true,
          source: 'uploaded',
          filePath: RUNTIME_APK_PATH,
          fileName: shared.sanitizeStr(meta.fileName || 'MorionMarket.apk', 80) || 'MorionMarket.apk',
          version: shared.sanitizeStr(meta.version || '1.0.0', 40) || '1.0.0',
          notes: shared.sanitizeStr(meta.notes || '', 300),
          targetUrl: shared.sanitizeStr(meta.targetUrl || '', 260),
          sizeBytes: st.size,
          sha256: shared.sanitizeStr(meta.sha256 || '', 80),
          updatedAt: meta.updatedAt || st.mtime.toISOString(),
          uploadedBy: shared.sanitizeStr(meta.uploadedBy || '', 120),
          downloadUrl: '/downloads/morionmarket.apk',
          manifestUrl: '/manifest.webmanifest'
        };
      }
    } catch (e) { /* fall through */ }
  }

  if (fs.existsSync(BUNDLED_APK_PATH)) {
    try {
      const st = fs.statSync(BUNDLED_APK_PATH);
      if (st.isFile() && st.size >= 1024) {
        const meta = readJsonSafe(BUNDLED_META_PATH) || {};
        return {
          available: true,
          source: 'bundled',
          filePath: BUNDLED_APK_PATH,
          fileName: shared.sanitizeStr(meta.fileName || 'MorionMarket.apk', 80) || 'MorionMarket.apk',
          version: shared.sanitizeStr(meta.version || '1.0.0', 40) || '1.0.0',
          notes: shared.sanitizeStr(meta.notes || '', 300),
          targetUrl: shared.sanitizeStr(meta.targetUrl || '', 260),
          sizeBytes: st.size,
          sha256: shared.sanitizeStr(meta.sha256 || '', 80),
          updatedAt: meta.updatedAt || st.mtime.toISOString(),
          uploadedBy: shared.sanitizeStr(meta.uploadedBy || 'MorionMarket Release', 120),
          downloadUrl: '/downloads/morionmarket.apk',
          manifestUrl: '/manifest.webmanifest'
        };
      }
    } catch (e) { /* ignore */ }
  }

  return {
    available: false,
    source: 'none',
    filePath: '',
    fileName: 'MorionMarket.apk',
    version: '',
    notes: '',
    targetUrl: '',
    sizeBytes: 0,
    sha256: '',
    updatedAt: '',
    uploadedBy: '',
    downloadUrl: '/downloads/morionmarket.apk',
    manifestUrl: '/manifest.webmanifest'
  };
}

function publicApkInfo(rec) {
  return {
    available: !!rec.available,
    source: rec.source || 'none',
    fileName: rec.fileName || 'MorionMarket.apk',
    version: rec.version || '',
    notes: rec.notes || '',
    targetUrl: rec.targetUrl || '',
    sizeBytes: Number(rec.sizeBytes) || 0,
    sha256: rec.sha256 || '',
    updatedAt: rec.updatedAt || '',
    uploadedBy: rec.uploadedBy || '',
    downloadUrl: '/downloads/morionmarket.apk',
    manifestUrl: '/manifest.webmanifest'
  };
}

function readRawBuffer(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', chunk => {
      total += chunk.length;
      if (total > maxBytes) {
        const err = new Error('APK payload exceeds maximum allowed upload size.');
        err.statusCode = 413;
        reject(err);
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function streamApkDownload(req, res) {
  const rec = getActiveApkRecord();
  if (!rec.available || !rec.filePath || !fs.existsSync(rec.filePath)) {
    return shared.sendJson(res, 404, {
      error: 'No signed Android APK has been uploaded yet. Install MorionMarket directly from this browser or build/upload the APK in Admin.'
    });
  }
  const st = fs.statSync(rec.filePath);
  const safeName = (rec.fileName || 'MorionMarket.apk').replace(/[^a-zA-Z0-9._-]/g, '') || 'MorionMarket.apk';
  res.writeHead(200, {
    'Content-Type': 'application/vnd.android.package-archive',
    'Content-Disposition': `attachment; filename="${safeName}"`,
    'Content-Length': st.size,
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'no-store'
  });
  if ((req.method || 'GET').toUpperCase() === 'HEAD') {
    return res.end();
  }
  fs.createReadStream(rec.filePath).on('error', () => {
    if (!res.headersSent) res.writeHead(500);
    res.end();
  }).pipe(res);
}

function serveAssetLinks(res) {
  let body = '[]';
  if (fs.existsSync(RUNTIME_ASSETLINKS_PATH)) {
    try { body = fs.readFileSync(RUNTIME_ASSETLINKS_PATH, 'utf8'); } catch (e) { /* ignore */ }
  } else if (fs.existsSync(BUNDLED_ASSETLINKS_PATH)) {
    try { body = fs.readFileSync(BUNDLED_ASSETLINKS_PATH, 'utf8'); } catch (e) { /* ignore */ }
  }
  res.writeHead(200, {
    'Content-Type': 'application/json; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'no-cache'
  });
  res.end(body);
}

function normalizePublicAppUrl(rawUrl) {
  const raw = String(rawUrl || '').trim();
  let parsed;
  try {
    parsed = new URL(raw);
  } catch (e) {
    return { ok: false, error: 'Enter a valid public https:// website URL.' };
  }
  if (parsed.protocol !== 'https:') {
    return { ok: false, error: 'Android TWA APK builds require a public https:// website URL.' };
  }
  const host = (parsed.hostname || '').toLowerCase();
  if (!host || host === 'localhost' || host === '127.0.0.1' || host.endsWith('.local') || /^10\.|^192\.168\.|^172\.(1[6-9]|2\d|3[01])\./.test(host)) {
    return { ok: false, error: 'Localhost/private URLs cannot be reached by Android build servers. Use your published https:// URL.' };
  }
  return { ok: true, origin: parsed.origin };
}

async function preflightPublicPwaAssets(origin) {
  try {
    const iconRes = await fetch(origin + '/icons/pwa-512x512.png', { redirect: 'manual' });
    if (iconRes.status >= 300 && iconRes.status < 400) {
      return {
        ok: false,
        error: 'This URL redirects to login (private preview). Publish/Share your app first or enter your public Vercel/custom domain before building the APK.'
      };
    }
    if (iconRes.status !== 200) {
      return {
        ok: false,
        error: `Could not reach ${origin}/icons/pwa-512x512.png (HTTP ${iconRes.status}). Make sure your app is published live at that URL first.`
      };
    }
    const ct = String(iconRes.headers.get('content-type') || '').toLowerCase();
    if (!ct.includes('image/png')) {
      return {
        ok: false,
        error: `Icon endpoint at ${origin}/icons/pwa-512x512.png returned ${ct || 'unexpected content'} instead of PNG. Verify the URL is live and public.`
      };
    }
  } catch (err) {
    return {
      ok: false,
      error: `Could not connect to ${origin} (${err && err.message ? err.message : 'network error'}).`
    };
  }
  return { ok: true };
}

async function startCloudApkBuild({ targetUrl, version, notes, uploadedBy }) {
  const checked = normalizePublicAppUrl(targetUrl);
  if (!checked.ok) {
    const err = new Error(checked.error);
    err.statusCode = 400;
    throw err;
  }
  const origin = checked.origin;
  const preflight = await preflightPublicPwaAssets(origin);
  if (!preflight.ok) {
    const err = new Error(preflight.error);
    err.statusCode = 400;
    throw err;
  }

  const cleanVer = shared.sanitizeStr(version || '1.0.0', 24) || '1.0.0';
  const verParts = cleanVer.split('.').map(n => parseInt(n, 10)).filter(n => Number.isFinite(n) && n >= 0);
  const verCode = Math.max(1, (verParts[0] || 1) * 10000 + (verParts[1] || 0) * 100 + (verParts[2] || 0));
  const payload = {
    additionalTrustedOrigins: [],
    appVersion: cleanVer,
    appVersionCode: verCode,
    backgroundColor: '#fbf7f1',
    display: 'standalone',
    enableSiteSettingsShortcut: true,
    enableNotifications: false,
    includeSourceCode: false,
    fallbackType: 'customtabs',
    features: {
      locationDelegation: { enabled: true },
      playBilling: { enabled: false }
    },
    host: origin,
    iconUrl: origin + '/icons/pwa-512x512.png',
    maskableIconUrl: origin + '/icons/pwa-maskable-512x512.png',
    launcherName: 'MorionMarket',
    name: 'MorionMarket',
    navigationColor: '#9e1b2b',
    navigationColorDark: '#7c1220',
    navigationDividerColor: '#9e1b2b',
    navigationDividerColorDark: '#7c1220',
    orientation: 'default',
    packageId: 'com.morionmarket.app',
    pwaUrl: origin + '/',
    shortcuts: [],
    signingMode: 'new',
    signing: {
      file: null,
      alias: 'morionmarket-key',
      fullName: 'MorionMarket',
      organization: 'MorionMarket',
      organizationalUnit: 'Marketplace',
      countryCode: 'PH',
      keyPassword: crypto.randomBytes(12).toString('base64url'),
      storePassword: crypto.randomBytes(12).toString('base64url')
    },
    splashScreenFadeOutDuration: 300,
    startUrl: '/',
    themeColor: '#9e1b2b',
    themeColorDark: '#7c1220',
    webManifestUrl: origin + '/manifest.webmanifest'
  };

  const enqRes = await fetch(PWABUILDER_CLOUDAPK_BASE + '/enqueuePackageJob', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'platform-identifier': 'MorionMarket',
      'platform-identifier-version': cleanVer
    },
    body: JSON.stringify(payload)
  });

  if (!enqRes.ok) {
    const txt = await enqRes.text().catch(() => '');
    const err = new Error(`Cloud APK service returned HTTP ${enqRes.status}: ${txt.slice(0, 140) || 'try again shortly'}`);
    err.statusCode = 502;
    throw err;
  }

  const enqJson = await enqRes.json();
  if (!enqJson || !enqJson.id || !enqJson.accessToken) {
    const err = new Error('Cloud APK service did not return a valid build job token.');
    err.statusCode = 502;
    throw err;
  }

  activeBuildJobs.set(enqJson.id, {
    jobId: enqJson.id,
    accessToken: enqJson.accessToken,
    targetUrl: origin,
    version: cleanVer,
    notes: shared.sanitizeStr(notes || `Built for ${origin}`, 300),
    uploadedBy,
    createdAt: Date.now()
  });

  // Prune stale build entries older than 1 hour.
  const cutoff = Date.now() - 3600 * 1000;
  for (const [k, v] of activeBuildJobs.entries()) {
    if (v.createdAt < cutoff) activeBuildJobs.delete(k);
  }

  return { jobId: enqJson.id, targetUrl: origin, version: cleanVer };
}

async function pollCloudApkBuild(jobId) {
  const jobMeta = activeBuildJobs.get(jobId);
  if (!jobMeta) {
    const err = new Error('Build job not found or expired. Start a new APK build.');
    err.statusCode = 404;
    throw err;
  }

  const statusRes = await fetch(PWABUILDER_CLOUDAPK_BASE + '/getPackageJob?id=' + encodeURIComponent(jobId), {
    headers: { Authorization: 'Bearer ' + jobMeta.accessToken },
    cache: 'no-store'
  });
  if (!statusRes.ok) {
    const err = new Error('Unable to read Cloud APK build status (HTTP ' + statusRes.status + ').');
    err.statusCode = 502;
    throw err;
  }

  const job = await statusRes.json();
  const logs = Array.isArray(job.logs) ? job.logs.slice(-15) : [];

  if (job.status === 'Failed') {
    activeBuildJobs.delete(jobId);
    return {
      ok: false,
      status: 'Failed',
      error: (Array.isArray(job.errors) && job.errors.length ? String(job.errors[0]) : 'Android Gradle build failed.'),
      logs
    };
  }

  if (job.status !== 'Completed') {
    return {
      ok: true,
      status: job.status || 'InProgress',
      logs
    };
  }

  // Completed! Download ZIP, extract signed .apk + assetlinks.json, and publish immediately.
  const zipRes = await fetch(PWABUILDER_CLOUDAPK_BASE + '/downloadPackageZip?id=' + encodeURIComponent(jobId), {
    headers: { Authorization: 'Bearer ' + jobMeta.accessToken },
    cache: 'no-store'
  });
  if (!zipRes.ok) {
    const err = new Error('APK build completed but ZIP download failed (HTTP ' + zipRes.status + ').');
    err.statusCode = 502;
    throw err;
  }

  const zipBuf = Buffer.from(await zipRes.arrayBuffer());
  const entries = extractZipEntries(zipBuf);
  const apkEntries = entries.filter(e => /\.apk$/i.test(e.name) && validateApkBuffer(e.data).ok);
  if (!apkEntries.length) {
    activeBuildJobs.delete(jobId);
    const err = new Error('Completed package archive did not contain a valid Android .apk binary.');
    err.statusCode = 502;
    throw err;
  }

  // Prefer signed APK if multiple are returned.
  const pickedApk = apkEntries.find(e => /signed/i.test(e.name) && !/unsigned/i.test(e.name))
    || apkEntries.find(e => !/unsigned/i.test(e.name))
    || apkEntries[0];

  const assetLinksEntry = entries.find(e => /(^|\/)assetlinks\.json$/i.test(e.name));
  if (assetLinksEntry && assetLinksEntry.data && assetLinksEntry.data.length > 2) {
    try {
      const parsedLinks = JSON.parse(assetLinksEntry.data.toString('utf8'));
      writeAtomic(RUNTIME_ASSETLINKS_PATH, JSON.stringify(parsedLinks, null, 2));
    } catch (e) { /* ignore malformed assetlinks */ }
  }

  saveApkBinary(pickedApk.data, {
    fileName: 'MorionMarket.apk',
    version: jobMeta.version,
    notes: jobMeta.notes,
    uploadedBy: jobMeta.uploadedBy,
    targetUrl: jobMeta.targetUrl,
    packageId: 'com.morionmarket.app'
  });

  activeBuildJobs.delete(jobId);
  return {
    ok: true,
    status: 'Completed',
    logs,
    apk: publicApkInfo(getActiveApkRecord())
  };
}

async function handleAppApi(req, res, urlPath, urlObj) {
  const method = (req.method || 'GET').toUpperCase();

  try {
    if (urlPath === '/.well-known/assetlinks.json' && (method === 'GET' || method === 'HEAD')) {
      return serveAssetLinks(res);
    }

    if (urlPath === '/downloads/morionmarket.apk' && (method === 'GET' || method === 'HEAD')) {
      return streamApkDownload(req, res);
    }

    if (urlPath === '/api/app/apk-info' && method === 'GET') {
      return shared.sendJson(res, 200, publicApkInfo(getActiveApkRecord()));
    }

    if (urlPath === '/api/app/admin/generate-apk/start' && method === 'POST') {
      if (!shared.verifyMutationOrigin(req)) {
        return shared.sendJson(res, 403, { error: 'Origin not allowed.' });
      }
      const user = await shared.resolveSessionUser(req);
      if (!user) return shared.sendJson(res, 401, { error: 'Please sign in as the marketplace admin.' });
      if (!user.isAdmin) return shared.sendJson(res, 403, { error: 'Admin permission required.' });

      const body = await shared.readJsonBody(req, 16 * 1024);
      const started = await startCloudApkBuild({
        targetUrl: body.targetUrl,
        version: body.version,
        notes: body.notes,
        uploadedBy: user.email
      });
      return shared.sendJson(res, 200, Object.assign({ ok: true }, started));
    }

    if (urlPath === '/api/app/admin/generate-apk/status' && method === 'GET') {
      const user = await shared.resolveSessionUser(req);
      if (!user) return shared.sendJson(res, 401, { error: 'Please sign in as the marketplace admin.' });
      if (!user.isAdmin) return shared.sendJson(res, 403, { error: 'Admin permission required.' });

      const parsedUrl = urlObj || new URL(req.url || '/', 'http://localhost');
      const jobId = String(parsedUrl.searchParams.get('jobId') || '').trim();
      if (!jobId) return shared.sendJson(res, 400, { error: 'Missing jobId parameter.' });

      const status = await pollCloudApkBuild(jobId);
      return shared.sendJson(res, 200, status);
    }

    if (urlPath === '/api/app/admin/apk' && (method === 'POST' || method === 'DELETE')) {
      if (!shared.verifyMutationOrigin(req)) {
        return shared.sendJson(res, 403, { error: 'Origin not allowed.' });
      }
      const user = await shared.resolveSessionUser(req);
      if (!user) {
        return shared.sendJson(res, 401, { error: 'Please sign in as the marketplace admin.' });
      }
      if (!user.isAdmin) {
        return shared.sendJson(res, 403, { error: 'Admin permission required to manage APK releases.' });
      }

      if (method === 'DELETE') {
        try { if (fs.existsSync(RUNTIME_APK_PATH)) fs.unlinkSync(RUNTIME_APK_PATH); } catch (e) { /* ignore */ }
        try { if (fs.existsSync(RUNTIME_META_PATH)) fs.unlinkSync(RUNTIME_META_PATH); } catch (e) { /* ignore */ }
        return shared.sendJson(res, 200, { ok: true, apk: publicApkInfo(getActiveApkRecord()) });
      }

      const ct = String(req.headers['content-type'] || '').toLowerCase();
      let apkBuf = null;
      let version = '1.0.0';
      let notes = '';
      let fileName = 'MorionMarket.apk';

      if (ct.includes('application/json')) {
        const body = await shared.readJsonBody(req, MAX_UPLOAD_JSON_BYTES);
        const rawB64 = body.fileBase64 || body.apkData || '';
        const decoded = shared.decodeBase64Payload(rawB64);
        if (!decoded || !decoded.buf || !decoded.buf.length) {
          return shared.sendJson(res, 400, { error: 'Missing APK file payload.' });
        }
        apkBuf = decoded.buf;
        version = shared.sanitizeStr(body.version || '1.0.0', 40) || '1.0.0';
        notes = shared.sanitizeStr(body.notes || '', 300);
        fileName = shared.sanitizeStr(body.fileName || 'MorionMarket.apk', 80) || 'MorionMarket.apk';
      } else {
        apkBuf = await readRawBuffer(req, MAX_APK_BYTES + 4096);
        version = shared.sanitizeStr(req.headers['x-apk-version'] || '1.0.0', 40) || '1.0.0';
        notes = shared.sanitizeStr(req.headers['x-apk-notes'] || '', 300);
        fileName = shared.sanitizeStr(req.headers['x-apk-filename'] || 'MorionMarket.apk', 80) || 'MorionMarket.apk';
      }

      if (!/\.apk$/i.test(fileName)) fileName = 'MorionMarket.apk';
      saveApkBinary(apkBuf, { fileName, version, notes, uploadedBy: user.email });
      return shared.sendJson(res, 200, { ok: true, apk: publicApkInfo(getActiveApkRecord()) });
    }

    return shared.sendJson(res, 404, { error: 'App API route not found.' });
  } catch (err) {
    return shared.sendJson(res, err.statusCode || 500, { error: err.message || 'Server error.' });
  }
}

module.exports = { handleAppApi, validateApkBuffer, getActiveApkRecord, extractZipEntries };
