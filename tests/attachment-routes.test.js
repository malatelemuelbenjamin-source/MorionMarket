// Phase 8.2.3 tests for the Supabase-only chat attachment routes in chat-backend.js.
// No live network calls: global.fetch is stubbed for Supabase Auth, REST and Storage.
'use strict';

const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { Readable } = require('node:stream');

process.env.SUPABASE_URL = 'https://example.supabase.co';
process.env.SUPABASE_ANON_KEY = 'test-anon-key';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-key';
delete process.env.GEMINI_API_KEY;

const chat = require('../chat-backend');
const {
  handleChatApi, verifySupabaseUser, sniffAttachmentType, sanitizeFileName,
  redactSensitive, logServerError, ATTACHMENT_MAX_BYTES, ATTACHMENT_BUCKET, SIGNED_URL_SECONDS
} = chat;

const CUSTOMER = 'customer@example.com';
const SELLER = 'seller@example.com';
const ADMIN = 'lemuelbenjamin.malate@gmail.com';
const OUTSIDER = 'outsider@example.com';
const TOKENS = {
  'tok-customer': { id: 'u-customer', email: CUSTOMER },
  'tok-seller': { id: 'u-seller', email: SELLER },
  'tok-admin': { id: 'u-admin', email: ADMIN },
  'tok-outsider': { id: 'u-outsider', email: OUTSIDER }
};

const PNG_BYTES = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
const JPEG_BYTES = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
const GIF_BYTES = Buffer.from('GIF89a' + 'x'.repeat(8), 'ascii');
const WEBP_BYTES = Buffer.concat([Buffer.from('RIFF', 'ascii'), Buffer.alloc(4), Buffer.from('WEBP', 'ascii')]);
const PDF_BYTES = Buffer.from('%PDF-1.4\n1 0 obj\n', 'ascii');
const TXT_BYTES = Buffer.from('hello world', 'utf8');

const realFetch = global.fetch;
const state = {
  objects: new Map(),
  conversations: {
    c1: { id: 'c1', store_id: 's1', customer_email: CUSTOMER },
    c2: { id: 'c2', store_id: 's2', customer_email: 'other@example.com' }
  },
  stores: { s1: { owner_email: SELLER }, s2: { owner_email: 'other-seller@example.com' } },
  tickets: {
    t1: { id: 't1', customer_email: CUSTOMER },
    t2: { id: 't2', customer_email: 'other@example.com' }
  },
  failUpload: false
};
const calls = { sign: [], delete: [], upload: [] };

function jsonRes(body, status) {
  return { ok: status >= 200 && status < 300, status: status, json: async () => body, text: async () => JSON.stringify(body) };
}

function storageKeyFromUrl(pathname, marker) {
  const idx = pathname.indexOf(marker);
  if (idx < 0) return '';
  return pathname.slice(idx + marker.length).split('/').map(decodeURIComponent).join('/');
}

function stubFetch(url, opts) {
  const u = new URL(String(url));
  const method = String((opts && opts.method) || 'GET').toUpperCase();
  const p = u.pathname;

  if (p === '/auth/v1/user') {
    const h = (opts && opts.headers) || {};
    const auth = String(h.Authorization || h.authorization || '');
    const token = auth.replace(/^Bearer\s+/i, '');
    const user = TOKENS[token];
    if (!user) return Promise.resolve(jsonRes({ error: 'invalid' }, 401));
    return Promise.resolve(jsonRes(Object.assign({ email: user.email }, user), 200));
  }

  if (p === '/rest/v1/rpc/is_admin_email') {
    const body = JSON.parse(String((opts && opts.body) || '{}'));
    const who = String(body.p_email || '').trim().toLowerCase();
    return Promise.resolve(jsonRes(who === ADMIN.toLowerCase(), 200));
  }

  if (p === '/rest/v1/conversations') {
    const id = String(u.searchParams.get('id') || '').replace(/^eq\./, '');
    const row = state.conversations[id];
    return Promise.resolve(jsonRes(row ? [row] : [], 200));
  }
  if (p === '/rest/v1/stores') {
    const id = String(u.searchParams.get('id') || '').replace(/^eq\./, '');
    const row = state.stores[id];
    return Promise.resolve(jsonRes(row ? [row] : [], 200));
  }
  if (p === '/rest/v1/support_tickets') {
    const id = String(u.searchParams.get('id') || '').replace(/^eq\./, '');
    const row = state.tickets[id];
    return Promise.resolve(jsonRes(row ? [row] : [], 200));
  }

  if (p === '/storage/v1/object/list/' + ATTACHMENT_BUCKET) {
    const body = JSON.parse(String((opts && opts.body) || '{}'));
    const prefix = String(body.prefix || '');
    const search = String(body.search || '');
    if (search) return Promise.resolve(jsonRes(state.objects.has(prefix + search) ? [{ name: search, id: 'obj-' + search }] : [], 200));
    const rows = [];
    for (const key of state.objects.keys()) {
      if (key.startsWith(prefix)) rows.push({ name: key.slice(prefix.length).split('/')[0], id: 'obj' });
    }
    return Promise.resolve(jsonRes(rows, 200));
  }

  if (p.startsWith('/storage/v1/object/sign/' + ATTACHMENT_BUCKET + '/')) {
    const path = storageKeyFromUrl(p, '/storage/v1/object/sign/' + ATTACHMENT_BUCKET + '/');
    const body = JSON.parse(String((opts && opts.body) || '{}'));
    calls.sign.push({ path: path, expiresIn: body.expiresIn });
    if (!state.objects.has(path)) return Promise.resolve(jsonRes({ error: 'not found' }, 400));
    return Promise.resolve(jsonRes({ signedURL: '/object/sign/' + ATTACHMENT_BUCKET + '/' + path.split('/').map(encodeURIComponent).join('/') + '?token=test-signed-token' }, 200));
  }

  if (p.startsWith('/storage/v1/object/' + ATTACHMENT_BUCKET + '/')) {
    const path = storageKeyFromUrl(p, '/storage/v1/object/' + ATTACHMENT_BUCKET + '/');
    if (method === 'POST') {
      calls.upload.push({ path: path, contentType: (opts.headers || {})['Content-Type'] || '', upsert: (opts.headers || {})['x-upsert'] });
      if (state.failUpload) return Promise.resolve(jsonRes({ error: 'upload failed' }, 500));
      state.objects.set(path, Buffer.isBuffer(opts.body) ? opts.body.length : 0);
      return Promise.resolve(jsonRes({ Key: ATTACHMENT_BUCKET + '/' + path }, 200));
    }
    if (method === 'DELETE') {
      calls.delete.push(path);
      state.objects.delete(path);
      return Promise.resolve(jsonRes([], 200));
    }
  }

  return Promise.reject(new Error('Unexpected network call: ' + method + ' ' + p));
}

function makeReq(opts) {
  const o = opts || {};
  const body = o.body == null ? null : (Buffer.isBuffer(o.body) ? o.body : Buffer.from(String(o.body)));
  const chunks = body ? [body] : [];
  const req = new Readable({ read() { if (chunks.length) this.push(chunks.shift()); else this.push(null); } });
  req.method = o.method || 'GET';
  req.url = o.url || '/';
  req.headers = {};
  for (const [k, v] of Object.entries(o.headers || {})) req.headers[k.toLowerCase()] = String(v);
  const origDestroy = req.destroy.bind(req);
  req.destroy = () => { try { origDestroy(); } catch (e) {} };
  return req;
}
function makeRes() {
  return {
    statusCode: 0, headers: {}, body: '',
    writeHead(code, headers) { this.statusCode = code; this.headers = headers || {}; },
    end(b) { if (b) this.body += String(b); }
  };
}
async function call(method, path, opts) {
  const o = opts || {};
  const req = makeReq({ method: method, url: path, headers: o.headers || {}, body: o.body });
  const res = makeRes();
  await handleChatApi(req, res, path.split('?')[0], new URL(path, 'http://localhost'));
  let json = null;
  try { json = JSON.parse(res.body); } catch (e) {}
  return { status: res.statusCode, body: res.body, json: json, headers: res.headers };
}
function auth(token, extra) { return Object.assign({ Authorization: 'Bearer ' + token }, extra || {}); }

global.fetch = stubFetch;
before(() => { global.fetch = stubFetch; });
after(() => { global.fetch = realFetch; });
beforeEach(() => { state.objects.clear(); state.failUpload = false; calls.sign = []; calls.delete = []; calls.upload = []; });

describe('Supabase session validation', () => {
  it('rejects a missing token with 401', async () => {
    const who = await verifySupabaseUser('');
    assert.equal(who.status, 401);
  });
  it('rejects an expired or invalid session with 401', async () => {
    const who = await verifySupabaseUser('not-a-real-token');
    assert.equal(who.status, 401);
  });
  it('maps the session user to uid and lower-case email', async () => {
    const who = await verifySupabaseUser('tok-customer');
    assert.equal(who.uid, 'u-customer');
    assert.equal(who.email, CUSTOMER);
  });
  it('returns 502 when the auth server cannot be reached', async () => {
    global.fetch = () => Promise.reject(new Error('network down'));
    const who = await verifySupabaseUser('tok-customer');
    global.fetch = stubFetch;
    assert.equal(who.status, 502);
  });
});

describe('file signature validation', () => {
  it('accepts the file signature only when bytes match the declared type', () => {
    assert.equal(sniffAttachmentType(PNG_BYTES, 'image/png'), 'image/png');
    assert.equal(sniffAttachmentType(JPEG_BYTES, 'image/jpeg'), 'image/jpeg');
    assert.equal(sniffAttachmentType(GIF_BYTES, 'image/gif'), 'image/gif');
    assert.equal(sniffAttachmentType(WEBP_BYTES, 'image/webp'), 'image/webp');
    assert.equal(sniffAttachmentType(PDF_BYTES, 'application/pdf'), 'application/pdf');
    assert.equal(sniffAttachmentType(TXT_BYTES, 'text/plain'), 'text/plain');
    assert.equal(sniffAttachmentType(PNG_BYTES, 'image/jpeg'), null);
    assert.equal(sniffAttachmentType(Buffer.from('not a png'), 'image/png'), null);
    assert.equal(sniffAttachmentType(Buffer.from('a\u0000b'), 'text/plain'), null);
    assert.equal(sniffAttachmentType(Buffer.from('<svg></svg>'), 'image/svg+xml'), null);
    assert.equal(sniffAttachmentType(Buffer.alloc(0), 'image/png'), null);
  });
});

describe('upload request validation and authorization', () => {
  it('rejects bad targets, bad ids and disallowed content types', async () => {
    assert.equal((await call('POST', '/api/chat/attachment-upload?kind=other&id=c1', { headers: auth('tok-customer', { 'Content-Type': 'image/png' }) })).status, 400);
    assert.equal((await call('POST', '/api/chat/attachment-upload?kind=conv&id=bad..id', { headers: auth('tok-customer', { 'Content-Type': 'image/png' }) })).status, 400);
    assert.equal((await call('POST', '/api/chat/attachment-upload?kind=conv&id=c1', { headers: auth('tok-customer', { 'Content-Type': 'image/svg+xml' }) })).status, 400);
  });

  it('rejects uploads with an expired or missing Supabase session', async () => {
    const body = { 'Content-Type': 'image/png', 'Content-Length': PNG_BYTES.length };
    assert.equal((await call('POST', '/api/chat/attachment-upload?kind=conv&id=c1', { headers: body, body: PNG_BYTES })).status, 401);
    assert.equal((await call('POST', '/api/chat/attachment-upload?kind=conv&id=c1', { headers: Object.assign(auth('bad-token'), body), body: PNG_BYTES })).status, 401);
  });

  it('rejects an oversized Content-Length with 413 before reading the body', async () => {
    const r = await call('POST', '/api/chat/attachment-upload?kind=conv&id=c1', {
      headers: auth('tok-customer', { 'Content-Type': 'image/png', 'Content-Length': ATTACHMENT_MAX_BYTES + 1 }), body: PNG_BYTES
    });
    assert.equal(r.status, 413);
  });

  it('rejects an oversized streamed body without Content-Length with 413', async () => {
    const big = Buffer.alloc(ATTACHMENT_MAX_BYTES + 10, 0x41);
    const r = await call('POST', '/api/chat/attachment-upload?kind=conv&id=c1', {
      headers: auth('tok-customer', { 'Content-Type': 'text/plain' }), body: big
    });
    assert.equal(r.status, 413);
  });

  it('rejects an empty file with 400', async () => {
    const r = await call('POST', '/api/chat/attachment-upload?kind=conv&id=c1', {
      headers: auth('tok-customer', { 'Content-Type': 'text/plain' }), body: Buffer.alloc(0)
    });
    assert.equal(r.status, 400);
  });

  it('rejects spoofed MIME types with 400 and writes nothing', async () => {
    const r = await call('POST', '/api/chat/attachment-upload?kind=conv&id=c1', {
      headers: auth('tok-customer', { 'Content-Type': 'image/png' }), body: Buffer.from('plain text pretending to be png')
    });
    assert.equal(r.status, 400);
    assert.equal(calls.upload.length, 0);
    assert.equal(state.objects.size, 0);
  });

  it('rejects a non-member and unknown conversation before any Storage write', async () => {
    const outsider = await call('POST', '/api/chat/attachment-upload?kind=conv&id=c1', {
      headers: auth('tok-outsider', { 'Content-Type': 'image/png' }), body: PNG_BYTES
    });
    assert.equal(outsider.status, 403);
    const outsiderTicket = await call('POST', '/api/chat/attachment-upload?kind=support&id=t1', {
      headers: auth('tok-outsider', { 'Content-Type': 'image/png' }), body: PNG_BYTES
    });
    assert.equal(outsiderTicket.status, 403);
    const missing = await call('POST', '/api/chat/attachment-upload?kind=conv&id=missing', {
      headers: auth('tok-customer', { 'Content-Type': 'image/png' }), body: PNG_BYTES
    });
    assert.equal(missing.status, 404);
    assert.equal(calls.upload.length, 0);
  });

  it('allows the customer, the seller and an admin to upload to a conversation', async () => {
    for (const [token, email] of [['tok-customer', CUSTOMER], ['tok-seller', SELLER], ['tok-admin', ADMIN]]) {
      const r = await call('POST', '/api/chat/attachment-upload?kind=conv&id=c1', {
        headers: auth(token, { 'Content-Type': 'image/png' }), body: PNG_BYTES
      });
      assert.equal(r.status, 200, 'token ' + token);
      assert.match(r.json.path, new RegExp('^conv/c1/' + email.replace(/[.+]/g, '\\$&') + '/[0-9a-f-]+\\.png$'));
      assert.equal(state.objects.has(r.json.path), true);
      assert.equal(r.json.size, PNG_BYTES.length);
      assert.equal(r.json.type, 'image/png');
    }
    assert.equal(calls.upload.length, 3);
    assert.equal(calls.upload[0].upsert, 'false');
    assert.equal(calls.upload[0].contentType, 'image/png');
  });

  it('allows the ticket customer and an admin to upload to a support ticket', async () => {
    const cust = await call('POST', '/api/chat/attachment-upload?kind=support&id=t1', {
      headers: auth('tok-customer', { 'Content-Type': 'application/pdf' }), body: PDF_BYTES
    });
    assert.equal(cust.status, 200);
    assert.match(cust.json.path, /^support\/t1\/customer@example\.com\/.+\.pdf$/);
    const adm = await call('POST', '/api/chat/attachment-upload?kind=support&id=t1', {
      headers: auth('tok-admin', { 'Content-Type': 'application/pdf' }), body: PDF_BYTES
    });
    assert.equal(adm.status, 200);
  });

  it('returns 500 and keeps no object when Storage upload fails', async () => {
    state.failUpload = true;
    const r = await call('POST', '/api/chat/attachment-upload?kind=conv&id=c1', {
      headers: auth('tok-customer', { 'Content-Type': 'text/plain' }), body: TXT_BYTES
    });
    assert.equal(r.status, 500);
    assert.equal(state.objects.size, 0);
  });

  it('returns 503 when the service role key is not set', async () => {
    const old = process.env.SUPABASE_SERVICE_ROLE_KEY;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    try {
      const r = await call('POST', '/api/chat/attachment-upload?kind=conv&id=c1', {
        headers: auth('tok-customer', { 'Content-Type': 'image/png' }), body: PNG_BYTES
      });
      assert.equal(r.status, 503);
      assert.match(r.body, /SUPABASE_SERVICE_ROLE_KEY/);
    } finally { process.env.SUPABASE_SERVICE_ROLE_KEY = old; }
  });
});

describe('expiring signed URLs', () => {
  const filePath = 'conv/c1/customer@example.com/a.png';

  it('rejects invalid paths, missing sessions and invalid JSON with 400/401', async () => {
    assert.equal((await call('POST', '/api/chat/attachment-url', { headers: auth('tok-customer', { 'Content-Type': 'application/json' }), body: JSON.stringify({ path: '../etc/passwd' }) })).status, 400);
    assert.equal((await call('POST', '/api/chat/attachment-url', { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path: filePath }) })).status, 401);
    assert.equal((await call('POST', '/api/chat/attachment-url', { headers: auth('tok-customer', { 'Content-Type': 'application/json' }), body: '{bad' })).status, 400);
  });

  it('denies non-members and allows members with a 15-minute signed URL', async () => {
    state.objects.set(filePath, 10);
    const outsider = await call('POST', '/api/chat/attachment-url', {
      headers: auth('tok-outsider', { 'Content-Type': 'application/json' }), body: JSON.stringify({ path: filePath })
    });
    assert.equal(outsider.status, 403);
    assert.equal(calls.sign.length, 0);

    for (const token of ['tok-customer', 'tok-seller', 'tok-admin']) {
      const r = await call('POST', '/api/chat/attachment-url', {
        headers: auth(token, { 'Content-Type': 'application/json' }), body: JSON.stringify({ path: filePath })
      });
      assert.equal(r.status, 200);
      assert.equal(r.json.expiresInSeconds, 900);
      assert.equal(SIGNED_URL_SECONDS, 900);
      assert.match(r.json.url, /^https:\/\/example\.supabase\.co\/storage\/v1\/object\/sign\/chat-attachments\/conv\/c1\/customer%40example\.com\/a\.png\?token=test-signed-token$/);
    }
    assert.equal(calls.sign.length, 3);
    assert.ok(calls.sign.every(s => s.expiresIn === 900));
  });

  it('returns 404 when the recorded file does not exist in Storage', async () => {
    const r = await call('POST', '/api/chat/attachment-url', {
      headers: auth('tok-customer', { 'Content-Type': 'application/json' }), body: JSON.stringify({ path: filePath })
    });
    assert.equal(r.status, 404);
    assert.equal(calls.sign.length, 0);
  });

  it('does not accept a support ticket path for a conversation and vice versa', async () => {
    const wrong = 'conv/t1/customer@example.com/a.png';
    const r = await call('POST', '/api/chat/attachment-url', {
      headers: auth('tok-customer', { 'Content-Type': 'application/json' }), body: JSON.stringify({ path: wrong })
    });
    assert.equal(r.status, 404);
  });
});

describe('attachment delete (uploader only)', () => {
  const ownPath = 'conv/c1/customer@example.com/own.png';

  it('rejects invalid JSON, malformed paths and path traversal with 400', async () => {
    for (const body of ['{bad', JSON.stringify({ path: 'conv/../x' }), JSON.stringify({ path: 'other/c1/customer@example.com/a.png' }), JSON.stringify({})]) {
      const r = await call('POST', '/api/chat/attachment-delete', { headers: auth('tok-customer', { 'Content-Type': 'application/json' }), body: body });
      assert.equal(r.status, 400);
    }
  });

  it('rejects users deleting another person\'s attachment with 403, including admins', async () => {
    state.objects.set(ownPath, 10);
    for (const token of ['tok-seller', 'tok-outsider', 'tok-admin']) {
      const r = await call('POST', '/api/chat/attachment-delete', {
        headers: auth(token, { 'Content-Type': 'application/json' }), body: JSON.stringify({ path: ownPath })
      });
      assert.equal(r.status, 403, token);
      assert.equal(state.objects.has(ownPath), true);
    }
    assert.equal(calls.delete.length, 0);
  });

  it('rejects delete requests without a valid session', async () => {
    const r = await call('POST', '/api/chat/attachment-delete', {
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path: ownPath })
    });
    assert.equal(r.status, 401);
  });

  it('returns 404 when the caller\'s file is missing', async () => {
    const r = await call('POST', '/api/chat/attachment-delete', {
      headers: auth('tok-customer', { 'Content-Type': 'application/json' }), body: JSON.stringify({ path: ownPath })
    });
    assert.equal(r.status, 404);
  });

  it('lets the uploader delete their own attachment', async () => {
    state.objects.set(ownPath, 10);
    const r = await call('POST', '/api/chat/attachment-delete', {
      headers: auth('tok-customer', { 'Content-Type': 'application/json' }), body: JSON.stringify({ path: ownPath })
    });
    assert.equal(r.status, 200);
    assert.equal(r.json.deleted, true);
    assert.equal(state.objects.has(ownPath), false);
    assert.deepEqual(calls.delete, [ownPath]);
  });
});

describe('config, limits and logging safety', () => {
  it('keeps the 4 MB application limit under the 4.5 MB Vercel body cap', () => {
    assert.equal(ATTACHMENT_MAX_BYTES, 4 * 1024 * 1024);
    assert.ok(ATTACHMENT_MAX_BYTES < 4.5 * 1024 * 1024);
  });

  it('reports the same limit, Supabase provider and endpoint in /api/chat/config without keys', async () => {
    const r = await call('GET', '/api/chat/config');
    assert.equal(r.status, 200);
    assert.equal(r.json.attachmentMaxBytes, 4 * 1024 * 1024);
    assert.equal(r.json.attachmentBucket, 'chat-attachments');
    assert.equal(r.json.attachmentUploadEndpoint, '/api/chat/attachment-upload');
    assert.equal(r.json.signedUrlSeconds, 900);
    assert.equal(r.json.realtimeProvider, 'Supabase Realtime');
    assert.equal(r.json.pushEnabled, false);
    assert.equal(r.body.includes('test-service-key'), false);
    assert.equal(r.body.includes('test-anon-key'), false);
    assert.equal(r.body.includes('firebase'), false);
  });

  it('redacts credentials, keys and long tokens before logging', () => {
    const prev = process.env.SUPABASE_SERVICE_ROLE_KEY;
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'super-secret-service-key-value';
    try {
      const out = redactSensitive('failed for super-secret-service-key-value and eyJhbGciOiJIUzI1NiJ9.eyJlbWFpbCI6ImFAYi5jIn0.abcdefghij and Bearer abc.def-ghi');
      assert.equal(out.includes('super-secret-service-key-value'), false);
      assert.match(out, /\[redacted\]/);
      assert.equal(out.includes('eyJhbGciOiJIUzI1NiJ9.eyJlbWFpbCI6ImFAYi5jIn0'), false);
      assert.equal(out.includes('abc.def-ghi'), false);
    } finally { process.env.SUPABASE_SERVICE_ROLE_KEY = prev; }
  });

  it('logServerError writes only the redacted message for the scope', () => {
    const lines = [];
    const orig = console.error;
    console.error = (...a) => lines.push(a.join(' '));
    try { logServerError('attachment-test', new Error('token super-secret-token-value-1234567890 failed')); }
    finally { console.error = orig; }
    assert.equal(lines.length, 1);
    assert.match(lines[0], /^attachment-test failed:/);
    assert.equal(lines[0].includes('super-secret-token-value-1234567890'), false);
  });

  it('strips paths, control characters and unsafe characters and limits length', () => {
    assert.equal(sanitizeFileName('../../etc/passwd'), 'passwd');
    assert.equal(sanitizeFileName('bad:*?"<>|name.txt'), 'bad_______name.txt');
    assert.equal(sanitizeFileName('a\u0000b\u001fc.txt'), 'abc.txt');
    assert.equal(sanitizeFileName(''), 'file');
    assert.equal(sanitizeFileName('x'.repeat(300)).length, 160);
  });
});
