// Admin authorization checks: one source (public.admin_users), database
// verified in the backend and frontend, no hardcoded lists in app code.
'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const ADMIN = ['lemuelbenjamin.malate@gmail.com', 'lemuebenjamin.malate@gmail.com'].sort();
const emailRe = /[a-z0-9.+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi;

describe('single database administrator source', () => {
  it('schema.sql creates admin_users, seeds exactly the two existing admins, and is_admin reads it', () => {
    const schema = read('supabase/schema.sql');
    assert.match(schema, /create\s+table\s+if\s+not\s+exists\s+public\.admin_users\s*\(\s*email\s+text\s+primary\s+key\s*\)/i);
    const seed = /insert\s+into\s+public\.admin_users\s*\(\s*email\s*\)\s*values\s*\(([\s\S]*?)\)\s*on\s+conflict/i.exec(schema);
    assert.ok(seed);
    assert.deepEqual([...new Set((seed[1].match(emailRe) || []).map(e => e.toLowerCase()))].sort(), ADMIN);
    const fn = /create\s+or\s+replace\s+function\s+public\.is_admin\(\)[\s\S]*?\$\$;/i.exec(schema);
    assert.ok(fn);
    assert.match(fn[0], /from\s+public\.admin_users/i);
    assert.equal((fn[0].match(emailRe) || []).length, 0, 'is_admin() has no hardcoded emails');
    assert.match(schema, /revoke\s+all\s+on\s+public\.admin_users\s+from\s+authenticated/i);
  });

  it('hardening migration keeps the same admins and the same database check', () => {
    const mig = read('supabase/migrations/20261228_phase9z_rls_hardening.sql');
    const seed = /insert\s+into\s+public\.admin_users\s*\(\s*email\s*\)\s*values\s*\(([\s\S]*?)\)\s*on\s+conflict/i.exec(mig);
    assert.ok(seed);
    assert.deepEqual([...new Set((seed[1].match(emailRe) || []).map(e => e.toLowerCase()))].sort(), ADMIN);
  });

  it('messages.js has no admin email list', () => {
    const text = read('messages.js');
    assert.equal(/ADMIN_EMAILS/.test(text), false);
    assert.equal(emailRe.test(text), false);
  });
});

describe('backend admin check uses the database', () => {
  const chat = require('../chat-backend');

  it('chat-backend.js has no hardcoded admin emails and calls is_admin_email', () => {
    const text = read('chat-backend.js');
    assert.equal(/const\s+ADMIN_EMAILS/i.test(text), false);
    assert.match(text, /rpc\/is_admin_email/);
    assert.match(text, /async function isAdminEmail/);
    assert.equal((text.match(/await isAdminEmail\(who\.email\)/g) || []).length, 3, 'all three attachment routes use the database check');
    assert.equal((text.match(/ADMIN_EMAILS/g) || []).length, 0);
    assert.deepEqual([...new Set((text.match(emailRe) || []).map(e => e.toLowerCase()))].sort(), []);
  });

  it('isAdminEmail returns true only for a true answer from the RPC and fails closed', async () => {
    const saved = { url: process.env.SUPABASE_URL, anon: process.env.SUPABASE_ANON_KEY, service: process.env.SUPABASE_SERVICE_ROLE_KEY };
    process.env.SUPABASE_URL = 'https://test-project.supabase.co';
    process.env.SUPABASE_ANON_KEY = 'test-anon';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'sb_secret_test_service_key_value';
    const realFetch = global.fetch;
    let calls = [];
    let answer = true;
    global.fetch = async (url, opts) => {
      calls.push({ url: String(url), opts: opts || {} });
      return { ok: true, status: 200, json: async () => answer };
    };
    try {
      assert.equal(await chat.isAdminEmail('Admin.Test@Example.com'), true);
      const call = calls[0];
      assert.match(call.url, /\/rest\/v1\/rpc\/is_admin_email$/);
      assert.deepEqual(JSON.parse(call.opts.body), { p_email: 'admin.test@example.com' });
      assert.equal(call.opts.headers.apikey, process.env.SUPABASE_SERVICE_ROLE_KEY);
      assert.equal(call.opts.headers.Authorization, undefined, 'sb_secret keys use apikey only');
      // Cached: no second network call for the same email.
      await chat.isAdminEmail('admin.test@example.com');
      assert.equal(calls.length, 1);
      answer = false;
      assert.equal(await chat.isAdminEmail('buyer@example.com'), false);
      answer = 'yes';
      assert.equal(await chat.isAdminEmail('string-answer@example.com'), false);
    } finally {
      global.fetch = realFetch;
      process.env.SUPABASE_URL = saved.url || '';
      process.env.SUPABASE_ANON_KEY = saved.anon || '';
      process.env.SUPABASE_SERVICE_ROLE_KEY = saved.service || '';
    }
  });

  it('isAdminEmail fails closed when no service key is set or fetch throws', async () => {
    const saved = process.env.SUPABASE_SERVICE_ROLE_KEY;
    process.env.SUPABASE_SERVICE_ROLE_KEY = '';
    assert.equal(await chat.isAdminEmail('nokey@example.com'), false);
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'sb_secret_test_service_key_value';
    const realFetch = global.fetch;
    global.fetch = async () => { throw new Error('network down'); };
    try {
      assert.equal(await chat.isAdminEmail('throw@example.com'), false);
    } finally {
      global.fetch = realFetch;
      process.env.SUPABASE_SERVICE_ROLE_KEY = saved || '';
    }
  });
});

describe('frontend admin gating follows the database when online', () => {
  it('data.js uses a database role when Supabase is online and a demo list only offline', () => {
    const text = read('data.js');
    assert.match(text, /const DEMO_ADMIN_EMAILS/);
    assert.equal(/const ADMIN_EMAILS/.test(text), false);
    const fn = /const isAdminEmail = email => \{([\s\S]*?)\n\};/.exec(text);
    assert.ok(fn, 'isAdminEmail definition');
    assert.match(fn[1], /state\.session\.role === 'admin'/);
    assert.match(fn[1], /window\.MMDB && window\.MMDB\.online\) return false/);
    assert.match(fn[1], /return DEMO_ADMIN_EMAILS\.includes\(em\)/);
  });

  it('db.js asks the is_admin RPC and never trusts a stored profile role for admin', () => {
    const text = read('db.js');
    assert.match(text, /client\.rpc\('is_admin'\)/);
    assert.match(text, /async function checkIsAdmin/);
    assert.match(text, /state\.session = \{ email: em, role: admin \? 'admin' : 'buyer' \}/);
    assert.match(text, /me\.role !== 'admin'/);
    assert.equal(/ADMIN_EMAILS/.test(text), false);
  });
});
