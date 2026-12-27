// Admin temporary-password route tests for digital-backend.js.
// No live network calls: global.fetch is stubbed for Supabase Auth and REST.
'use strict';

const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Readable } = require('node:stream');
const { EventEmitter } = require('node:events');

process.env.SUPABASE_URL = 'https://example.supabase.co';
process.env.SUPABASE_ANON_KEY = 'test-anon';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-key';
process.env.MM_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-temp-pass-'));

const { handleDigitalApi } = require('../digital-backend');

const ADMIN = 'lemuelbenjamin.malate@gmail.com';
const BUYER = 'buyer@example.com';
const TOKENS = {
  'admin.jwt.token': ADMIN,
  'buyer.jwt.token': BUYER
};
const ROUTE = '/api/digital/admin/temp-password';

const realFetch = global.fetch;
const state = {
  users: [],
  failCreate: false,
  failUpdate: false
};
const calls = { create: [], update: [], listPages: [] };

function jsonRes(body, status) {
  const text = JSON.stringify(body);
  return {
    ok: status >= 200 && status < 300,
    status: status,
    json: async () => body,
    text: async () => text
  };
}

function stubFetch(url, opts) {
  const u = new URL(String(url));
  const method = String((opts && opts.method) || 'GET').toUpperCase();
  const p = u.pathname;

  if (p === '/auth/v1/user') {
    const h = (opts && opts.headers) || {};
    const token = String(h.Authorization || h.authorization || '').replace(/^Bearer\s+/i, '');
    const email = TOKENS[token];
    if (!email) return Promise.resolve(jsonRes({ error: 'invalid' }, 401));
    return Promise.resolve(jsonRes({ id: 'u-' + email, email: email }, 200));
  }

  if (p === '/rest/v1/portal_kv_store') {
    return Promise.resolve(jsonRes([], method === 'POST' ? 201 : 200));
  }

  if (p === '/auth/v1/admin/users' && method === 'GET') {
    const page = Number(u.searchParams.get('page') || 1);
    const perPage = Number(u.searchParams.get('per_page') || 50);
    calls.listPages.push(page);
    const slice = state.users.slice((page - 1) * perPage, page * perPage);
    return Promise.resolve(jsonRes({ users: slice, aud: 'authenticated' }, 200));
  }

  if (p === '/auth/v1/admin/users' && method === 'POST') {
    const body = JSON.parse(String((opts && opts.body) || '{}'));
    calls.create.push(body);
    if (state.failCreate) {
      return Promise.resolve(jsonRes({ msg: 'A user with this email address has already been registered' }, 422));
    }
    const row = { id: 'u-new-' + (state.users.length + 1), email: String(body.email || '').toLowerCase(), password: body.password };
    state.users.push(row);
    return Promise.resolve(jsonRes({ id: row.id, email: row.email }, 200));
  }

  if (p.startsWith('/auth/v1/admin/users/') && method === 'PUT') {
    const id = decodeURIComponent(p.slice('/auth/v1/admin/users/'.length));
    const body = JSON.parse(String((opts && opts.body) || '{}'));
    calls.update.push({ id: id, body: body });
    if (state.failUpdate) {
      return Promise.resolve(jsonRes({ message: 'update failed' }, 500));
    }
    const row = state.users.find(x => x.id === id);
    if (!row) return Promise.resolve(jsonRes({ message: 'User not found' }, 404));
    row.password = body.password;
    return Promise.resolve(jsonRes({ id: row.id, email: row.email }, 200));
  }

  return Promise.resolve(jsonRes({ error: 'unexpected ' + method + ' ' + p }, 404));
}

class MockRes extends EventEmitter {
  constructor() {
    super();
    this.statusCode = 0;
    this.headers = {};
    this.body = '';
    this.writableEnded = false;
  }
  setHeader(k, v) { this.headers[String(k).toLowerCase()] = v; }
  getHeader(k) { return this.headers[String(k).toLowerCase()]; }
  writeHead(code, headers) {
    this.statusCode = code;
    Object.assign(this.headers, headers || {});
  }
  end(b) {
    if (this.writableEnded) return;
    if (b) this.body += String(b);
    this.writableEnded = true;
    this.emit('finish');
  }
}

function makeReq(headers, bodyObj) {
  const raw = bodyObj == null ? '' : JSON.stringify(bodyObj);
  const chunks = raw ? [Buffer.from(raw)] : [];
  const req = new Readable({ read() { this.push(chunks.length ? chunks.shift() : null); } });
  req.method = 'POST';
  req.url = ROUTE;
  req.headers = { 'content-type': 'application/json' };
  for (const [k, v] of Object.entries(headers || {})) req.headers[k.toLowerCase()] = String(v);
  const origDestroy = req.destroy.bind(req);
  req.destroy = () => { try { origDestroy(); } catch (e) {} };
  return req;
}

async function callTempPassword(opts) {
  const o = opts || {};
  const req = makeReq(o.headers, o.body);
  const res = new MockRes();
  await handleDigitalApi(req, res, ROUTE, new URL(ROUTE, 'http://localhost'));
  let json = null;
  try { json = JSON.parse(res.body); } catch (e) {}
  return { status: res.statusCode, json: json, body: res.body };
}

const adminAuth = { Authorization: 'Bearer admin.jwt.token' };
const buyerAuth = { Authorization: 'Bearer buyer.jwt.token' };

before(() => { global.fetch = stubFetch; });
after(() => {
  global.fetch = realFetch;
  try { fs.rmSync(process.env.MM_DATA_DIR, { recursive: true, force: true }); } catch (e) {}
});
beforeEach(() => {
  state.users = [];
  state.failCreate = false;
  state.failUpdate = false;
  calls.create = [];
  calls.update = [];
  calls.listPages = [];
});

describe('POST /api/digital/admin/temp-password: access control', () => {
  it('rejects a request with no session (401)', async () => {
    const r = await callTempPassword({ body: { email: 'owner@example.com' } });
    assert.equal(r.status, 401);
    assert.match(r.json.error, /sign in/i);
    assert.equal(calls.create.length, 0);
    assert.equal(calls.update.length, 0);
  });

  it('rejects a signed-in non-admin account (403)', async () => {
    const r = await callTempPassword({ headers: buyerAuth, body: { email: 'owner@example.com' } });
    assert.equal(r.status, 403);
    assert.match(r.json.error, /administrator/i);
    assert.equal(calls.create.length, 0);
    assert.equal(calls.update.length, 0);
  });

  it('rejects an invalid email (400)', async () => {
    const r = await callTempPassword({ headers: adminAuth, body: { email: 'not-an-email' } });
    assert.equal(r.status, 400);
    assert.match(r.json.error, /valid account email/i);
    assert.equal(calls.create.length + calls.update.length, 0);
  });

  it('does not let the admin reset the owner account here (403)', async () => {
    const r = await callTempPassword({ headers: adminAuth, body: { email: ADMIN } });
    assert.equal(r.status, 403);
    assert.match(r.json.error, /owner/i);
    assert.equal(calls.create.length + calls.update.length, 0);
  });
});

describe('POST /api/digital/admin/temp-password: existing account', () => {
  it('sets a new 10-character temporary password through Supabase admin API', async () => {
    state.users = [{ id: 'u-owner', email: 'owner@example.com', password: 'old-password' }];
    const r = await callTempPassword({ headers: adminAuth, body: { email: 'Owner@Example.com ' } });
    assert.equal(r.status, 200);
    assert.equal(r.json.ok, true);
    assert.equal(r.json.created, false);
    assert.equal(r.json.email, 'owner@example.com');
    assert.match(r.json.tempPassword, /^[A-HJ-NP-Za-km-np-z2-9]{10}$/);
    assert.match(r.json.tempPassword, /[A-Za-z]/);
    assert.match(r.json.tempPassword, /[2-9]/);

    assert.equal(calls.create.length, 0);
    assert.equal(calls.update.length, 1);
    assert.equal(calls.update[0].id, 'u-owner');
    assert.equal(calls.update[0].body.password, r.json.tempPassword);

    // The new password is stored for the account, so sign-in would use it.
    assert.equal(state.users[0].password, r.json.tempPassword);
    assert.notEqual(state.users[0].password, 'old-password');
  });

  it('finds an account that is past the first 200 users (pagination)', async () => {
    state.users = Array.from({ length: 205 }, (_, i) => ({
      id: 'u-' + i,
      email: 'user' + i + '@example.com',
      password: 'x'
    }));
    state.users[204] = { id: 'u-late', email: 'late.owner@example.com', password: 'x' };
    const r = await callTempPassword({ headers: adminAuth, body: { email: 'late.owner@example.com' } });
    assert.equal(r.status, 200);
    assert.equal(r.json.created, false);
    assert.deepEqual(calls.listPages, [1, 2]);
    assert.equal(calls.update.length, 1);
    assert.equal(calls.update[0].id, 'u-late');
  });

  it('returns a fresh password each time', async () => {
    state.users = [{ id: 'u-owner', email: 'owner@example.com', password: 'x' }];
    const a = await callTempPassword({ headers: adminAuth, body: { email: 'owner@example.com' } });
    const b = await callTempPassword({ headers: adminAuth, body: { email: 'owner@example.com' } });
    assert.equal(a.status, 200);
    assert.equal(b.status, 200);
    assert.notEqual(a.json.tempPassword, b.json.tempPassword);
    assert.equal(calls.update.length, 2);
  });

  it('returns 502 when Supabase cannot update the password', async () => {
    state.users = [{ id: 'u-owner', email: 'owner@example.com', password: 'x' }];
    state.failUpdate = true;
    const r = await callTempPassword({ headers: adminAuth, body: { email: 'owner@example.com' } });
    assert.equal(r.status, 502);
    assert.equal(r.json.tempPassword, undefined);
    assert.equal(calls.update.length, 1);
  });
});

describe('POST /api/digital/admin/temp-password: new account', () => {
  it('creates a confirmed account with the temporary password when no account exists', async () => {
    const r = await callTempPassword({ headers: adminAuth, body: { email: 'new.owner@example.com' } });
    assert.equal(r.status, 200);
    assert.equal(r.json.ok, true);
    assert.equal(r.json.created, true);
    assert.equal(r.json.email, 'new.owner@example.com');
    assert.match(r.json.tempPassword, /^[A-HJ-NP-Za-km-np-z2-9]{10}$/);

    assert.equal(calls.update.length, 0);
    assert.equal(calls.create.length, 1);
    assert.equal(calls.create[0].email, 'new.owner@example.com');
    assert.equal(calls.create[0].password, r.json.tempPassword);
    assert.equal(calls.create[0].email_confirm, true);

    assert.equal(state.users.length, 1);
    assert.equal(state.users[0].password, r.json.tempPassword);
  });

  it('returns 502 with a clear message when Supabase reports the email already exists', async () => {
    state.failCreate = true;
    const r = await callTempPassword({ headers: adminAuth, body: { email: 'race@example.com' } });
    assert.equal(r.status, 502);
    assert.match(r.json.error, /already exists/i);
    assert.equal(r.json.tempPassword, undefined);
    assert.equal(calls.create.length, 1);
  });
});
