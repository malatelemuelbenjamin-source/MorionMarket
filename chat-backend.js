// MorionMarket — Phase 8: communication service (Supabase-only, Phase 8.2.3).
// Messaging, support, attachments and Realtime all use Supabase (same project as accounts,
// stores, products and orders). Vercel + Supabase only.
// Routes: GET /api/chat/health, GET /api/chat/config, GET /api/chat/metrics,
// POST /api/chat/attachment-url, POST /api/chat/attachment-upload,
// POST /api/chat/attachment-delete, POST /api/chat/gemini.
'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const STARTED_AT = new Date().toISOString();
// Gemini timeout budget: 2 attempts x 10 s + 300 ms pause = 20.3 s, under the
// Vercel function limit (maxDuration 30 s) with room for session checks.
const GEMINI_ATTEMPT_TIMEOUT_MS = 10000;
const GEMINI_RETRY_DELAY_MS = 300;
// Admin status comes from public.admin_users through is_admin_email(). No email
// list is stored in this file.
const adminCache = new Map();
const GEMINI_MODELS = ['gemini-1.5-flash', 'gemini-1.5-pro', 'gemini-2.0-flash', 'gemini-2.5-flash'];
const geminiHits = new Map();
// 4 MB keeps uploads safely under the Vercel Functions 4.5 MB request-body limit (a hard platform cap).
// Self-hosted Node (server.js / VPS) also uses this same limit so client and server always agree.
const ATTACHMENT_MAX_BYTES = 4 * 1024 * 1024;
const ATTACHMENT_MAX_LABEL = '4 MB';
const ATTACHMENT_BUCKET = 'chat-attachments';
const SIGNED_URL_SECONDS = 900;
const ATTACHMENT_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'application/pdf', 'text/plain'];
const ATTACHMENT_EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'application/pdf': 'pdf', 'text/plain': 'txt' };
const ATTACHMENT_ID_RE = /^[A-Za-z0-9_-]{1,128}$/;
const SENSITIVE_ENV_KEYS = ['SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_ANON_KEY', 'GEMINI_API_KEY'];
const GEMINI_USER_LIMIT = 20;
const GEMINI_GLOBAL_LIMIT = 120;
const GEMINI_WINDOW_MS = 60000;
const GEMINI_MAX_KEYS = 5000;
let geminiGlobal = { count: 0, resetAt: 0 };

function em(e) { return String(e || '').trim().toLowerCase(); }

// Returns true only when public.admin_users contains this email. Uses the
// is_admin_email(text) RPC with the service role; fails closed on errors.
async function isAdminEmail(email) {
  const who = em(email);
  if (!who) return false;
  if (adminCache.has(who)) return adminCache.get(who);
  const c = supabaseServerConfig();
  if (!c.url || !c.service) return false;
  try {
    const r = await fetch(c.url + '/rest/v1/rpc/is_admin_email', {
      method: 'POST',
      headers: serviceHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ p_email: who })
    });
    if (!r.ok) return false;
    const ok = (await r.json().catch(() => false)) === true;
    if (adminCache.size > 200) adminCache.clear();
    adminCache.set(who, ok);
    return ok;
  } catch (e) {
    return false;
  }
}

// Removes credentials, tokens and long secrets from text before it goes to server logs.
function redactSensitive(value) {
  let s = String(value == null ? '' : value);
  for (const key of SENSITIVE_ENV_KEYS) {
    const secret = String(process.env[key] || '').trim();
    if (secret && secret.length >= 6) s = s.split(secret).join('[redacted]');
  }
  s = s.replace(/-----BEGIN [^-]+-----[\s\S]*?-----END [^-]+-----/g, '[redacted-key]');
  s = s.replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, '[redacted-token]');
  s = s.replace(/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [redacted]');
  s = s.replace(/[A-Za-z0-9+/=_-]{32,}/g, '[redacted]');
  return s.slice(0, 300);
}

function logServerError(scope, err) {
  try {
    const detail = err && typeof err === 'object' && err.message ? err.message : err;
    console.error(String(scope || 'chat-api') + ' failed:', redactSensitive(detail));
  } catch (e) {}
}

// Returns null when the signed-in user may access the conversation/ticket, or an error object.
// A conversation record must carry customer_email and seller_email (store owner email).
function attachmentTargetError(kind, record, email, isAdmin) {
  if (!record) return { status: 404, error: kind === 'conv' ? 'Conversation not found.' : 'Support ticket not found.' };
  if (isAdmin) return null;
  const who = em(email);
  const seller = em(record.seller_email || record.owner_email || '');
  const allowed = kind === 'conv'
    ? (em(record.customer_email) === who || seller === who)
    : (em(record.customer_email) === who);
  if (!allowed) return { status: 403, error: kind === 'conv' ? 'You do not have access to this conversation.' : 'You do not have access to this ticket.' };
  return null;
}

// Validates conv/<convId>/<email>/<file> and support/<ticketId>/<email>/<file>.
function parseAttachmentPath(filePath) {
  const p = String(filePath || '').trim().replace(/^\/+/, '');
  const parts = p.split('/');
  const ok = parts.length === 4 && (parts[0] === 'conv' || parts[0] === 'support') &&
    ATTACHMENT_ID_RE.test(parts[1]) && /^[A-Za-z0-9._@+-]{1,120}$/.test(parts[2]) && /^[A-Za-z0-9._-]{1,120}$/.test(parts[3]) &&
    !p.includes('..');
  return ok ? { path: p, kind: parts[0], id: parts[1], owner: em(parts[2]), fileName: parts[3] } : null;
}

// Checks the real file signature (magic bytes) against the declared Content-Type.
// Returns the safe MIME type when the bytes match, otherwise null.
function sniffAttachmentType(buf, declaredType) {
  const type = String(declaredType || '').split(';')[0].trim().toLowerCase();
  if (!Buffer.isBuffer(buf) || !buf.length) return null;
  const b = buf;
  if (type === 'image/jpeg') return (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) ? type : null;
  if (type === 'image/png') return (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) ? type : null;
  if (type === 'image/gif') {
    const sig = b.length >= 6 ? b.slice(0, 6).toString('ascii') : '';
    return (sig === 'GIF87a' || sig === 'GIF89a') ? type : null;
  }
  if (type === 'image/webp') return (b.length >= 12 && b.slice(0, 4).toString('ascii') === 'RIFF' && b.slice(8, 12).toString('ascii') === 'WEBP') ? type : null;
  if (type === 'application/pdf') return (b.length >= 5 && b.slice(0, 5).toString('ascii') === '%PDF-') ? type : null;
  if (type === 'text/plain') {
    if (b.includes(0)) return null;
    try { new TextDecoder('utf-8', { fatal: true }).decode(b); } catch (e) { return null; }
    return type;
  }
  return null;
}

// Keeps only the base file name and removes characters that are unsafe in UI and logs.
function sanitizeFileName(name) {
  let s = String(name || '').replace(/^.*[\\/]/, '').replace(/[\u0000-\u001f\u007f]/g, '');
  s = s.replace(/[\\/:*?"<>|]/g, '_').trim();
  if (!s) s = 'file';
  return s.slice(0, 160);
}

function readRawBody(req, limitBytes) {
  const max = Number(limitBytes) || ATTACHMENT_MAX_BYTES;
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let done = false;
    const fail = (err) => { if (done) return; done = true; reject(err); try { req.destroy(); } catch (e) {} };
    req.on('data', ch => {
      if (done) return;
      total += ch.length;
      if (total > max) return fail(Object.assign(new Error('File is too large. Maximum size is ' + ATTACHMENT_MAX_LABEL + '.'), { code: 'TOO_LARGE' }));
      chunks.push(ch);
    });
    req.on('end', () => { if (!done) { done = true; resolve(Buffer.concat(chunks)); } });
    req.on('error', () => fail(new Error('Could not read the upload.')));
  });
}

function readConfig() {
  try {
    const sandbox = { window: {} };
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, 'config.js'), 'utf8'), sandbox);
    return sandbox.window.MM_CONFIG || {};
  } catch (e) {
    return {};
  }
}

function supabaseServerConfig() {
  const cfg = readConfig();
  const url = String(process.env.SUPABASE_URL || cfg.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const anon = String(process.env.SUPABASE_ANON_KEY || cfg.SUPABASE_ANON_KEY || '').trim();
  const service = String(process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  return { url: url, anon: anon, service: service };
}

function sendJson(res, code, body, extraHeaders) {
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'no-store'
  };
  if (extraHeaders && typeof extraHeaders === 'object') {
    for (const k of Object.keys(extraHeaders)) headers[k] = String(extraHeaders[k]);
  }
  res.writeHead(code, headers);
  res.end(JSON.stringify(body));
}

function readJsonBody(req, limitBytes) {
  const max = Number(limitBytes) || 65536;
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let done = false;
    const fail = (err) => { if (done) return; done = true; reject(err); try { req.destroy(); } catch (e) {} };
    req.on('data', ch => {
      if (done) return;
      total += ch.length;
      if (total > max) return fail(Object.assign(new Error('Request body is too large.'), { code: 'TOO_LARGE' }));
      chunks.push(ch);
    });
    req.on('end', () => {
      if (done) return;
      done = true;
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); }
      catch (e) { reject(Object.assign(new Error('Invalid JSON body.'), { code: 'BAD_JSON' })); }
    });
    req.on('error', () => fail(new Error('Could not read the request body.')));
  });
}

function getAccessToken(req, body) {
  const h = String(req.headers.authorization || '').trim();
  if (h.toLowerCase().startsWith('bearer ')) return h.slice(7).trim();
  return String((body && (body.accessToken || body.access_token)) || '').trim();
}

async function verifySupabaseUser(accessToken) {
  const c = supabaseServerConfig();
  if (!c.url || !c.anon) return { error: 'Supabase account settings are not set on the server.', status: 503 };
  if (!accessToken) return { error: 'Sign in to the live account first.', status: 401 };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const r = await fetch(c.url + '/auth/v1/user', { headers: { apikey: c.anon, Authorization: 'Bearer ' + accessToken }, signal: ctrl.signal });
    if (!r.ok) return { error: 'Live session is not valid.', status: 401 };
    const user = await r.json();
    const uid = String(user && user.id || '').trim();
    const email = em(user && user.email);
    if (!uid || !email) return { error: 'Live session has no user.', status: 401 };
    return { uid: uid, email: email };
  } catch (e) {
    return { error: 'Could not verify the live session.', status: 502 };
  } finally {
    clearTimeout(timer);
  }
}

function serviceHeaders(extra) {
  const c = supabaseServerConfig();
  const headers = { apikey: c.service };
  // New sb_secret_ keys use the apikey header only; JWT service keys also use Bearer.
  if (!c.service.startsWith('sb_secret_')) headers.Authorization = 'Bearer ' + c.service;
  if (extra && typeof extra === 'object') {
    for (const k of Object.keys(extra)) headers[k] = extra[k];
  }
  return headers;
}

function serviceMissing() {
  const c = supabaseServerConfig();
  if (!c.url) return { status: 503, error: 'SUPABASE_URL is not set on the server.' };
  if (!c.service) return { status: 503, error: 'SUPABASE_SERVICE_ROLE_KEY is not set on the server.' };
  return null;
}

// Reads the conversation/ticket row and its membership emails with the service role.
// Returns { record } or { status, error }.
async function loadAttachmentTarget(kind, id) {
  const missing = serviceMissing();
  if (missing) return missing;
  const c = supabaseServerConfig();
  try {
    if (kind === 'conv') {
      const r = await fetch(c.url + '/rest/v1/conversations?id=eq.' + encodeURIComponent(id) + '&select=id,store_id,customer_email&limit=1', {
        headers: serviceHeaders()
      });
      if (!r.ok) { logServerError('attachment-target', new Error('conversation status ' + r.status)); return { status: 502, error: 'Could not check the conversation.' }; }
      const rows = await r.json().catch(() => []);
      const conv = Array.isArray(rows) ? rows[0] : null;
      if (!conv) return { status: 404, error: 'Conversation not found.' };
      let sellerEmail = '';
      if (conv.store_id) {
        const sr = await fetch(c.url + '/rest/v1/stores?id=eq.' + encodeURIComponent(String(conv.store_id)) + '&select=owner_email&limit=1', {
          headers: serviceHeaders()
        });
        if (sr.ok) {
          const srows = await sr.json().catch(() => []);
          if (Array.isArray(srows) && srows[0]) sellerEmail = em(srows[0].owner_email);
        }
      }
      return { record: { id: conv.id, store_id: conv.store_id, customer_email: conv.customer_email, seller_email: sellerEmail } };
    }
    if (kind === 'support') {
      const r = await fetch(c.url + '/rest/v1/support_tickets?id=eq.' + encodeURIComponent(id) + '&select=id,customer_email&limit=1', {
        headers: serviceHeaders()
      });
      if (!r.ok) { logServerError('attachment-target', new Error('ticket status ' + r.status)); return { status: 502, error: 'Could not check the support ticket.' }; }
      const rows = await r.json().catch(() => []);
      const ticket = Array.isArray(rows) ? rows[0] : null;
      if (!ticket) return { status: 404, error: 'Support ticket not found.' };
      return { record: { id: ticket.id, customer_email: ticket.customer_email } };
    }
    return { status: 400, error: 'Invalid attachment target.' };
  } catch (e) {
    logServerError('attachment-target', e);
    return { status: 502, error: 'Could not check the attachment target.' };
  }
}

function encodeStoragePath(filePath) {
  return String(filePath || '').split('/').map(encodeURIComponent).join('/');
}

// Lists one attachment folder and returns true when the exact file exists.
async function storageFileExists(filePath) {
  const c = supabaseServerConfig();
  const parts = String(filePath).split('/');
  const fileName = parts.pop();
  const prefix = parts.join('/') + '/';
  const r = await fetch(c.url + '/storage/v1/object/list/' + ATTACHMENT_BUCKET, {
    method: 'POST',
    headers: serviceHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ prefix: prefix, limit: 100, offset: 0, search: fileName })
  });
  if (!r.ok) return false;
  const rows = await r.json().catch(() => []);
  return Array.isArray(rows) && rows.some(x => x && x.name === fileName);
}

async function storageUpload(filePath, buf, contentType) {
  const c = supabaseServerConfig();
  const r = await fetch(c.url + '/storage/v1/object/' + ATTACHMENT_BUCKET + '/' + encodeStoragePath(filePath), {
    method: 'POST',
    headers: serviceHeaders({ 'Content-Type': contentType, 'x-upsert': 'false' }),
    body: buf
  });
  if (!r.ok) {
    logServerError('attachment-upload', new Error('storage status ' + r.status));
    return { ok: false };
  }
  return { ok: true };
}

async function storageSignedUrl(filePath) {
  const c = supabaseServerConfig();
  const r = await fetch(c.url + '/storage/v1/object/sign/' + ATTACHMENT_BUCKET + '/' + encodeStoragePath(filePath), {
    method: 'POST',
    headers: serviceHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ expiresIn: SIGNED_URL_SECONDS })
  });
  if (!r.ok) return null;
  const j = await r.json().catch(() => null);
  const signed = j && (j.signedURL || j.signedUrl);
  if (!signed) return null;
  if (/^https?:\/\//i.test(signed)) return signed;
  // Supabase Storage returns a path relative to /storage/v1 (for example /object/sign/...).
  // Older responses already include /storage/v1. Never drop the prefix: that returns 404.
  if (String(signed).startsWith('/storage/v1/')) return c.url + signed;
  if (String(signed).startsWith('/object/')) return c.url + '/storage/v1' + signed;
  return c.url + '/storage/v1/' + String(signed).replace(/^\/+/, '');
}

async function storageDelete(filePath) {
  const c = supabaseServerConfig();
  const r = await fetch(c.url + '/storage/v1/object/' + ATTACHMENT_BUCKET + '/' + encodeStoragePath(filePath), {
    method: 'DELETE',
    headers: serviceHeaders()
  });
  return r.ok;
}

async function checkDatabase() {
  // Environment variables first, then config.js. Never reports key values.
  const c = supabaseServerConfig();
  const key = String(c.anon || '').trim();
  const url = String(c.url || '').trim().replace(/\/+$/, '');
  if (!url || !key) return { configured: false, reachable: false };
  const started = Date.now();
  try {
    const res = await fetch(url + '/rest/v1/site_settings?select=id&limit=1', {
      headers: { apikey: key, Authorization: 'Bearer ' + key }
    });
    return { configured: true, reachable: res.ok, latencyMs: Date.now() - started };
  } catch (e) {
    return { configured: true, reachable: false, latencyMs: Date.now() - started };
  }
}

async function checkSupabaseChat() {
  const c = supabaseServerConfig();
  const out = { configured: Boolean(c.url && c.anon), serviceRoleConfigured: Boolean(c.service), tablesReady: false, storageReady: false };
  if (!c.url || !c.service) return out;
  try {
    const t = await fetch(c.url + '/rest/v1/conversations?select=id&limit=0', { method: 'HEAD', headers: serviceHeaders() });
    out.tablesReady = t.ok;
  } catch (e) { out.tablesReady = false; }
  try {
    const b = await fetch(c.url + '/storage/v1/bucket/' + ATTACHMENT_BUCKET, { headers: serviceHeaders() });
    out.storageReady = b.ok;
  } catch (e) { out.storageReady = false; }
  return out;
}

// Fixed-window counter for one key. Removes expired keys and caps memory use.
function rateLimitHit(store, key, now, limit, windowMs, maxKeys) {
  const t = Number.isFinite(now) ? now : Date.now();
  const win = Number(windowMs) > 0 ? Number(windowMs) : GEMINI_WINDOW_MS;
  const cap = Number(maxKeys) > 0 ? Number(maxKeys) : GEMINI_MAX_KEYS;
  for (const [k, v] of store) {
    if (!v || v.resetAt <= t) store.delete(k);
  }
  const cur = store.get(key);
  if (cur && cur.count >= limit) {
    return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil((cur.resetAt - t) / 1000)) };
  }
  if (cur) cur.count += 1;
  else {
    if (store.size >= cap) {
      const oldest = store.keys().next().value;
      store.delete(oldest);
    }
    store.set(key, { count: 1, resetAt: t + win });
  }
  return { allowed: true, retryAfterSeconds: 0 };
}

// Per-user AND per-instance limits. This is in-memory, so each Vercel instance has its own
// counters and a cold start resets them. A shared store would need extra infrastructure.
function geminiRateLimit(key, now) {
  const t = Number.isFinite(now) ? now : Date.now();
  if (!key) return { allowed: false, reason: 'missing-user', retryAfterSeconds: 1 };
  const user = rateLimitHit(geminiHits, String(key), t, GEMINI_USER_LIMIT, GEMINI_WINDOW_MS, GEMINI_MAX_KEYS);
  if (!user.allowed) return { allowed: false, reason: 'user', retryAfterSeconds: user.retryAfterSeconds };
  if (!geminiGlobal || geminiGlobal.resetAt <= t) geminiGlobal = { count: 0, resetAt: t + GEMINI_WINDOW_MS };
  if (geminiGlobal.count >= GEMINI_GLOBAL_LIMIT) {
    return { allowed: false, reason: 'instance', retryAfterSeconds: Math.max(1, Math.ceil((geminiGlobal.resetAt - t) / 1000)) };
  }
  geminiGlobal.count += 1;
  return { allowed: true, reason: '', retryAfterSeconds: 0 };
}

async function callGemini(key, model, contents) {
  const url = 'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent';
  const attempt = async () => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), GEMINI_ATTEMPT_TIMEOUT_MS);
    try {
      return await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({ contents: contents, generationConfig: { temperature: 0.4, maxOutputTokens: 512 } }),
        signal: ctrl.signal
      });
    } finally {
      clearTimeout(timer);
    }
  };
  let r = await attempt();
  if (r.status === 429 || r.status === 503) {
    await new Promise(resolve => setTimeout(resolve, GEMINI_RETRY_DELAY_MS));
    r = await attempt();
  }
  return r;
}

async function handleChatApi(req, res, urlPath, urlObj) {
  const method = String(req.method || 'GET').toUpperCase();
  const p = String(urlPath || '');

  if (p === '/api/chat/attachment-url') {
    if (method !== 'POST') return sendJson(res, 405, { error: 'Method not allowed.' });
    const missing = serviceMissing();
    if (missing) return sendJson(res, missing.status, { error: missing.error });
    let body = {};
    try { body = await readJsonBody(req, 16384); }
    catch (e) { if (e.code === 'TOO_LARGE') return sendJson(res, 413, { error: e.message }); return sendJson(res, 400, { error: e.message }); }
    const who = await verifySupabaseUser(getAccessToken(req, body));
    if (who.error) return sendJson(res, who.status, { error: who.error });
    const parsed = parseAttachmentPath(body.path);
    if (!parsed) return sendJson(res, 400, { error: 'Invalid attachment path.' });
    const target = await loadAttachmentTarget(parsed.kind, parsed.id);
    if (target.error) return sendJson(res, target.status, { error: target.error });
    const isAdmin = await isAdminEmail(who.email);
    const targetError = attachmentTargetError(parsed.kind, target.record, who.email, isAdmin);
    if (targetError) return sendJson(res, targetError.status, { error: targetError.error });
    try {
      const exists = await storageFileExists(parsed.path);
      if (!exists) return sendJson(res, 404, { error: 'Attachment not found.' });
      const url = await storageSignedUrl(parsed.path);
      if (!url) return sendJson(res, 500, { error: 'Could not create the attachment URL.' });
      return sendJson(res, 200, { url: url, expiresInSeconds: SIGNED_URL_SECONDS });
    } catch (e) {
      logServerError('attachment-url', e);
      return sendJson(res, 500, { error: 'Could not create the attachment URL.' });
    }
  }

  if (p === '/api/chat/attachment-upload') {
    if (method !== 'POST') return sendJson(res, 405, { error: 'Method not allowed.' });
    const missing = serviceMissing();
    if (missing) return sendJson(res, missing.status, { error: missing.error });
    const u = urlObj || new URL(String(req.url || '/'), 'http://localhost');
    const drain = () => { try { req.resume(); } catch (e) {} };
    const kind = String(u.searchParams.get('kind') || '');
    const id = String(u.searchParams.get('id') || '');
    if ((kind !== 'conv' && kind !== 'support') || !ATTACHMENT_ID_RE.test(id)) {
      drain();
      return sendJson(res, 400, { error: 'Invalid attachment target.' });
    }
    const contentType = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
    if (ATTACHMENT_TYPES.indexOf(contentType) < 0) { drain(); return sendJson(res, 400, { error: 'File type not allowed.' }); }
    if (Number(req.headers['content-length'] || 0) > ATTACHMENT_MAX_BYTES) {
      drain();
      return sendJson(res, 413, { error: 'File is too large. Maximum size is ' + ATTACHMENT_MAX_LABEL + '.' });
    }
    const who = await verifySupabaseUser(getAccessToken(req, null));
    if (who.error) { drain(); return sendJson(res, who.status, { error: who.error }); }
    let buf;
    try { buf = await readRawBody(req, ATTACHMENT_MAX_BYTES); }
    catch (e) { return sendJson(res, e.code === 'TOO_LARGE' ? 413 : 400, { error: e.message }); }
    if (!buf || !buf.length) return sendJson(res, 400, { error: 'That file is empty.' });
    // Reject spoofed Content-Type headers before any database lookup or Storage write.
    if (!sniffAttachmentType(buf, contentType)) return sendJson(res, 400, { error: 'File content does not match its declared type.' });
    const isAdmin = await isAdminEmail(who.email);
    const target = await loadAttachmentTarget(kind, id);
    if (target.error) return sendJson(res, target.status, { error: target.error });
    const targetError = attachmentTargetError(kind, target.record, who.email, isAdmin);
    if (targetError) return sendJson(res, targetError.status, { error: targetError.error });
    try {
      const filePath = kind + '/' + id + '/' + who.email + '/' + crypto.randomUUID() + '.' + ATTACHMENT_EXT[contentType];
      const up = await storageUpload(filePath, buf, contentType);
      if (!up.ok) return sendJson(res, 500, { error: 'Could not upload the attachment.' });
      return sendJson(res, 200, { path: filePath, type: contentType, size: buf.length });
    } catch (e) {
      logServerError('attachment-upload', e);
      return sendJson(res, 500, { error: 'Could not upload the attachment.' });
    }
  }

  if (p === '/api/chat/attachment-delete') {
    if (method !== 'POST') return sendJson(res, 405, { error: 'Method not allowed.' });
    const missing = serviceMissing();
    if (missing) return sendJson(res, missing.status, { error: missing.error });
    let body = {};
    try { body = await readJsonBody(req, 16384); }
    catch (e) { if (e.code === 'TOO_LARGE') return sendJson(res, 413, { error: e.message }); return sendJson(res, 400, { error: e.message }); }
    const who = await verifySupabaseUser(getAccessToken(req, body));
    if (who.error) return sendJson(res, who.status, { error: who.error });
    const parsed = parseAttachmentPath(body.path);
    if (!parsed) return sendJson(res, 400, { error: 'Invalid attachment path.' });
    if (parsed.owner !== who.email) return sendJson(res, 403, { error: 'You can delete only your own attachments.' });
    const isAdmin = await isAdminEmail(who.email);
    const target = await loadAttachmentTarget(parsed.kind, parsed.id);
    if (target.error) return sendJson(res, target.status, { error: target.error });
    const targetError = attachmentTargetError(parsed.kind, target.record, who.email, isAdmin);
    if (targetError) return sendJson(res, targetError.status, { error: targetError.error });
    try {
      const exists = await storageFileExists(parsed.path);
      if (!exists) return sendJson(res, 404, { error: 'Attachment not found.' });
      const deleted = await storageDelete(parsed.path);
      if (!deleted) return sendJson(res, 500, { error: 'Could not delete the attachment.' });
      return sendJson(res, 200, { deleted: true });
    } catch (e) {
      logServerError('attachment-delete', e);
      return sendJson(res, 500, { error: 'Could not delete the attachment.' });
    }
  }

  if (p === '/api/chat/gemini') {
    if (method !== 'POST') return sendJson(res, 405, { error: 'Method not allowed.' });
    const key = String(process.env.GEMINI_API_KEY || '').trim();
    if (!key) return sendJson(res, 503, { error: 'GEMINI_API_KEY is not set on the server.' });
    let body = {};
    try { body = await readJsonBody(req, 32768); }
    catch (e) { if (e.code === 'TOO_LARGE') return sendJson(res, 413, { error: e.message }); return sendJson(res, 400, { error: e.message }); }
    const who = await verifySupabaseUser(getAccessToken(req, body));
    if (who.error) return sendJson(res, who.status, { error: who.error });
    const rl = geminiRateLimit(who.uid);
    if (!rl.allowed) {
      return sendJson(res, 429, { error: 'Too many AI requests. Try again in a minute.' }, { 'Retry-After': String(rl.retryAfterSeconds || 60) });
    }
    const prompt = String(body.prompt || '').trim();
    if (!prompt) return sendJson(res, 400, { error: 'prompt is required.' });
    if (prompt.length > 8000) return sendJson(res, 400, { error: 'prompt is too long. Maximum is 8000 characters.' });
    const system = String(body.system || '').trim().slice(0, 4000);
    const model = String(body.model || 'gemini-1.5-flash').trim();
    if (GEMINI_MODELS.indexOf(model) < 0) return sendJson(res, 400, { error: 'Unsupported Gemini model.' });
    try {
      const contents = [];
      if (system) contents.push({ role: 'user', parts: [{ text: system }] });
      contents.push({ role: 'user', parts: [{ text: prompt }] });
      const r = await callGemini(key, model, contents);
      let j = null;
      try { j = await r.json(); } catch (e) { j = null; }
      if (!r.ok) {
        const upstream = String((j && j.error && j.error.message) || 'status ' + r.status);
        try { console.error('gemini upstream failed:', redactSensitive(upstream)); } catch (e) {}
        return sendJson(res, 502, { error: 'Gemini request failed.' });
      }
      const parts = (((j && j.candidates) || [])[0] || {}).content || {};
      const out = (parts.parts || []).map(x => x.text || '').join('\n').trim();
      return sendJson(res, 200, { text: out || '', model: model });
    } catch (e) {
      const aborted = e && (e.name === 'AbortError' || /abort/i.test(String(e.message || '')));
      if (!aborted) logServerError('gemini', e);
      return sendJson(res, aborted ? 504 : 500, { error: aborted ? 'Gemini request timed out.' : 'Gemini request failed.' });
    }
  }

  if (p === '/api/chat/health' || p === '/api/chat') {
    if (method !== 'GET' && method !== 'HEAD') return sendJson(res, 405, { error: 'Method not allowed.' });
    const db = await checkDatabase();
    const chat = await checkSupabaseChat();
    const supabaseReady = chat.configured && chat.serviceRoleConfigured;
    const geminiEnabled = Boolean(String(process.env.GEMINI_API_KEY || '').trim());
    const body = {
      ok: Boolean(db.reachable && supabaseReady && chat.tablesReady && chat.storageReady),
      service: 'morionmarket-chat',
      phase: '8.2.3',
      time: new Date().toISOString(),
      startedAt: STARTED_AT,
      uptimeSeconds: Math.round(process.uptime()),
      realtime: {
        provider: 'Supabase Realtime',
        mode: 'postgres_changes + private broadcast/presence',
        tables: ['conversations', 'messages', 'support_tickets', 'support_messages', 'communication_notifications', 'message_reports']
      },
      database: db,
      supabase: {
        configured: chat.configured,
        serviceRoleConfigured: chat.serviceRoleConfigured,
        messagingTablesReady: chat.tablesReady,
        storageBucketReady: chat.storageReady
      },
      storage: {
        provider: 'Supabase Storage',
        bucket: ATTACHMENT_BUCKET,
        private: true,
        maxFileBytes: ATTACHMENT_MAX_BYTES,
        signedUrlSeconds: SIGNED_URL_SECONDS,
        signedUrls: 'server-only',
        uploads: 'server-only'
      },
      ai: {
        provider: 'Gemini API',
        enabled: geminiEnabled,
        rateLimit: { perUserPerMinute: GEMINI_USER_LIMIT, perInstancePerMinute: GEMINI_GLOBAL_LIMIT, sharedAcrossInstances: false }
      },
      push: {
        provider: 'none',
        optional: true,
        coreMessagingRequiresPush: false,
        note: 'Browser alerts work while the app is open. Server push is an optional future integration.'
      }
    };
    if (method === 'HEAD') {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      return res.end();
    }
    return sendJson(res, 200, body);
  }
  if (p === '/api/chat/config') {
    if (method !== 'GET' && method !== 'HEAD') return sendJson(res, 405, { error: 'Method not allowed.' });
    const cfg = readConfig();
    const c = supabaseServerConfig();
    return sendJson(res, 200, {
      supabaseUrl: cfg.SUPABASE_URL || c.url || '',
      realtimeEnabled: Boolean(c.url && c.anon),
      realtimeProvider: 'Supabase Realtime',
      attachmentBucket: ATTACHMENT_BUCKET,
      attachmentMaxBytes: ATTACHMENT_MAX_BYTES,
      attachmentTypes: ATTACHMENT_TYPES,
      attachmentUploadEndpoint: '/api/chat/attachment-upload',
      signedUrlSeconds: SIGNED_URL_SECONDS,
      pushEnabled: false
    });
  }
  if (p === '/api/chat/metrics') {
    if (method !== 'GET' && method !== 'HEAD') return sendJson(res, 405, { error: 'Method not allowed.' });
    return sendJson(res, 200, {
      service: 'morionmarket-chat',
      uptimeSeconds: Math.round(process.uptime()),
      startedAt: STARTED_AT,
      memoryMb: Math.round(process.memoryUsage().rss / 1048576),
      node: process.version
    });
  }
  return sendJson(res, 404, { error: 'Chat API route not found.' });
}

module.exports = {
  handleChatApi,
  attachmentTargetError,
  parseAttachmentPath,
  sniffAttachmentType,
  sanitizeFileName,
  redactSensitive,
  logServerError,
  verifySupabaseUser,
  supabaseServerConfig,
  loadAttachmentTarget,
  readRawBody,
  rateLimitHit,
  geminiRateLimit,
  isAdminEmail,
  checkDatabase,
  callGemini,
  GEMINI_ATTEMPT_TIMEOUT_MS,
  GEMINI_RETRY_DELAY_MS,
  ATTACHMENT_MAX_BYTES,
  ATTACHMENT_TYPES,
  ATTACHMENT_BUCKET,
  SIGNED_URL_SECONDS
};
