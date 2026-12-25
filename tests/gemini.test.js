// Chat backend limits: Gemini rate limiting, timeout budget under the Vercel
// function limit, retry behavior and environment-first health check.
'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const chat = require('../chat-backend');

describe('Gemini rate limits', () => {
  it('rejects a missing user key', () => {
    const r = chat.geminiRateLimit('');
    assert.equal(r.allowed, false);
    assert.equal(r.reason, 'missing-user');
  });

  it('allows 20 requests per user per minute, then rejects with a retry delay', () => {
    const t = Date.now();
    for (let i = 0; i < 20; i++) assert.equal(chat.geminiRateLimit('user-1', t).allowed, true, 'hit ' + i);
    const blocked = chat.geminiRateLimit('user-1', t);
    assert.equal(blocked.allowed, false);
    assert.equal(blocked.reason, 'user');
    assert.ok(blocked.retryAfterSeconds >= 1);
    // After the window the same user is allowed again.
    assert.equal(chat.geminiRateLimit('user-1', t + 60001).allowed, true);
  });

  it('caps the shared per-instance budget at 120 per minute', () => {
    const t = Date.now() + 200000;
    let allowed = 0;
    for (let u = 0; u < 6; u++) {
      for (let i = 0; i < 20; i++) {
        if (chat.geminiRateLimit('global-user-' + u, t).allowed) allowed += 1;
      }
    }
    assert.equal(allowed, 120);
    const blocked = chat.geminiRateLimit('global-user-next', t);
    assert.equal(blocked.allowed, false);
    assert.equal(blocked.reason, 'instance');
  });

  it('rateLimitHit cleans expired keys and caps memory', () => {
    const store = new Map();
    assert.equal(chat.rateLimitHit(store, 'a', 1000, 2, 1000, 2).allowed, true);
    assert.equal(chat.rateLimitHit(store, 'a', 1000, 2, 1000, 2).allowed, true);
    assert.equal(chat.rateLimitHit(store, 'a', 1000, 2, 1000, 2).allowed, false);
    assert.equal(store.has('a'), true);
    assert.equal(chat.rateLimitHit(store, 'a', 5000, 2, 1000, 2).allowed, true, 'expired key is cleaned');
    for (let i = 0; i < 10; i++) chat.rateLimitHit(store, 'k' + i, 5000, 5, 1000, 2);
    assert.ok(store.size <= 2, 'store stays capped: ' + store.size);
  });
});

describe('Gemini timeout budget fits the Vercel function limit', () => {
  it('worst case (two attempts plus pause) stays under 30 seconds', () => {
    assert.ok(chat.GEMINI_ATTEMPT_TIMEOUT_MS <= 12000);
    assert.ok(chat.GEMINI_RETRY_DELAY_MS <= 1000);
    const worst = chat.GEMINI_ATTEMPT_TIMEOUT_MS * 2 + chat.GEMINI_RETRY_DELAY_MS;
    assert.ok(worst < 30000, 'worst case ' + worst + ' ms must be under maxDuration 30 s');
    const vercel = JSON.parse(require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'vercel.json'), 'utf8'));
    const maxDuration = vercel.functions['api/**/*.js'].maxDuration;
    assert.ok(worst < maxDuration * 1000, 'worst case must be under vercel maxDuration');
  });

  it('retries once on 429/503 and not on other errors', async () => {
    const realFetch = global.fetch;
    let calls = [];
    let statuses = [429, 200];
    global.fetch = async (url, opts) => {
      calls.push({ url: String(url), opts: opts || {} });
      const status = statuses.length ? statuses.shift() : 200;
      return { ok: status === 200, status, json: async () => ({}) };
    };
    try {
      const r = await chat.callGemini('test-key', 'gemini-1.5-flash', [{ role: 'user', parts: [{ text: 'hi' }] }]);
      assert.equal(r.status, 200);
      assert.equal(calls.length, 2);
      assert.match(calls[0].url, /gemini-1\.5-flash:generateContent$/);
      assert.equal(calls[0].opts.headers['x-goog-api-key'], 'test-key');
      assert.match(calls[0].opts.body, /"contents"/);
      calls = []; statuses = [503, 200];
      const r2 = await chat.callGemini('test-key', 'gemini-1.5-flash', []);
      assert.equal(r2.status, 200);
      assert.equal(calls.length, 2);
      calls = []; statuses = [500, 200];
      const r3 = await chat.callGemini('test-key', 'gemini-1.5-flash', []);
      assert.equal(r3.status, 500);
      assert.equal(calls.length, 1, 'no retry for 500');
    } finally {
      global.fetch = realFetch;
    }
  });
});

describe('health check uses environment first and never prints keys', () => {
  it('reports configured and reachable from SUPABASE_URL / SUPABASE_ANON_KEY', async () => {
    const saved = { url: process.env.SUPABASE_URL, anon: process.env.SUPABASE_ANON_KEY };
    process.env.SUPABASE_URL = 'https://env-project.supabase.co';
    process.env.SUPABASE_ANON_KEY = 'env-anon-key-value';
    const realFetch = global.fetch;
    let seen = null;
    global.fetch = async (url, opts) => {
      seen = { url: String(url), headers: opts.headers };
      return { ok: true, status: 200 };
    };
    try {
      const out = await chat.checkDatabase();
      assert.equal(out.configured, true);
      assert.equal(out.reachable, true);
      assert.match(seen.url, /^https:\/\/env-project\.supabase\.co\/rest\/v1\/site_settings/);
      assert.equal(JSON.stringify(out).includes('env-anon-key-value'), false, 'key value never returned');
    } finally {
      global.fetch = realFetch;
      process.env.SUPABASE_URL = saved.url || '';
      process.env.SUPABASE_ANON_KEY = saved.anon || '';
    }
  });

  it('falls back to config.js when env is empty and never returns the key value', async () => {
    const saved = { url: process.env.SUPABASE_URL, anon: process.env.SUPABASE_ANON_KEY };
    process.env.SUPABASE_URL = '';
    process.env.SUPABASE_ANON_KEY = '';
    const realFetch = global.fetch;
    global.fetch = async () => ({ ok: true, status: 200 });
    try {
      const out = await chat.checkDatabase();
      assert.equal(out.configured, true, 'config.js fallback is bundled on Vercel');
      assert.equal(out.reachable, true);
      assert.equal(/key|anon/i.test(JSON.stringify(Object.keys(out))), false);
    } finally {
      global.fetch = realFetch;
      process.env.SUPABASE_URL = saved.url || '';
      process.env.SUPABASE_ANON_KEY = saved.anon || '';
    }
  });
});
