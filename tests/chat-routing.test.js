// Chat routing checks: native catch-all delegates to the shared resolver,
// the shared resolver maps chat paths, and Vercel/server block internal paths.
'use strict';

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');

describe('shared API resolver handles /api/chat/*', () => {
  const stubs = {};
  let apiIndexPath;
  let saved = [];

  before(() => {
    apiIndexPath = require.resolve('../api/index.js');
    const names = ['digital-backend', 'services-backend', 'jobs-backend', 'app-backend', 'chat-backend'];
    const exportName = { 'digital-backend': 'handleDigitalApi', 'services-backend': 'handleServicesApi', 'jobs-backend': 'handleJobsApi', 'app-backend': 'handleAppApi', 'chat-backend': 'handleChatApi' };
    for (const name of names) {
      const resolved = require.resolve('../' + name + '.js');
      const calls = [];
      stubs[name] = calls;
      const exports = {};
      exports[exportName[name]] = (req, res, urlPath, urlObj) => {
        calls.push({ urlPath, urlObj });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, urlPath }));
      };
      saved.push([resolved, require.cache[resolved]]);
      require.cache[resolved] = { id: resolved, filename: resolved, loaded: true, exports };
    }
  });

  after(() => {
    for (const [resolved, old] of saved) {
      if (old) require.cache[resolved] = old; else delete require.cache[resolved];
    }
    delete require.cache[apiIndexPath];
  });

  function freshIndex() {
    delete require.cache[apiIndexPath];
    return require(apiIndexPath);
  }

  function fakeReq(url, method) {
    return { url, method: method || 'GET', headers: { host: 'localhost' }, resume() {} };
  }
  function fakeRes() {
    const out = { status: 0, headers: {}, body: '' };
    out.writeHead = (code, hdrs) => { out.status = code; Object.assign(out.headers, hdrs || {}); };
    out.end = (b) => { out.body = b == null ? '' : String(b); };
    return out;
  }

  it('forced prefix chat resolves /api/chat/health', async () => {
    const handler = freshIndex();
    const calls = stubs['chat-backend']; calls.length = 0;
    const res = fakeRes();
    await handler(fakeReq('/api/chat/health'), res, 'chat');
    assert.equal(calls.length, 1);
    assert.equal(calls[0].urlPath, '/api/chat/health');
    assert.equal(res.status, 200);
  });

  it('forced prefix chat keeps query parameters for attachment upload', async () => {
    const handler = freshIndex();
    const calls = stubs['chat-backend']; calls.length = 0;
    const res = fakeRes();
    await handler(fakeReq('/api/chat/attachment-upload?kind=conv&id=abc'), res, 'chat');
    assert.equal(calls[0].urlPath, '/api/chat/attachment-upload');
    assert.equal(calls[0].urlObj.searchParams.get('kind'), 'conv');
    assert.equal(calls[0].urlObj.searchParams.get('id'), 'abc');
  });

  it('rewrite style (__mm_prefix=chat&__mm_path=...) resolves to /api/chat/*', async () => {
    const handler = freshIndex();
    const calls = stubs['chat-backend']; calls.length = 0;
    const res = fakeRes();
    await handler(fakeReq('/api/index?__mm_prefix=chat&__mm_path=attachment-url'), res);
    assert.equal(calls[0].urlPath, '/api/chat/attachment-url');
  });

  it('blocked requests return 403 and never reach a backend', async () => {
    const handler = freshIndex();
    const calls = stubs['chat-backend']; calls.length = 0;
    const res = fakeRes();
    await handler(fakeReq('/api/index?__mm_block=1&__mm_prefix=chat'), res);
    assert.equal(res.status, 403);
    assert.equal(calls.length, 0);
  });

  it('existing prefixes still dispatch to their own backend', async () => {
    const handler = freshIndex();
    for (const [prefix, backend] of [['digital', 'digital-backend'], ['services', 'services-backend'], ['jobs', 'jobs-backend'], ['app', 'app-backend']]) {
      const calls = stubs[backend]; calls.length = 0;
      const res = fakeRes();
      await handler(fakeReq('/api/' + prefix + '/ping'), res, prefix);
      assert.equal(calls.length, 1, prefix);
      assert.equal(calls[0].urlPath, '/api/' + prefix + '/ping');
    }
  });

  it('native api/chat catch-all delegates to the shared handler with prefix chat', async () => {
    const chatRoutePath = require.resolve('../api/chat/[...path].js');
    const oldIndex = require.cache[apiIndexPath];
    let seen = null;
    require.cache[apiIndexPath] = {
      id: apiIndexPath, filename: apiIndexPath, loaded: true,
      exports: (req, res, prefix) => { seen = { prefix, url: req.url }; res.writeHead(200); res.end('ok'); }
    };
    delete require.cache[chatRoutePath];
    try {
      const route = require(chatRoutePath);
      assert.ok(route.config && route.config.api && route.config.api.bodyParser === false, 'binary uploads need a raw body');
      const res = fakeRes();
      route(fakeReq('/api/chat/health'), res);
      assert.equal(seen.prefix, 'chat');
      assert.equal(seen.url, '/api/chat/health');
    } finally {
      delete require.cache[chatRoutePath];
      if (oldIndex) require.cache[apiIndexPath] = oldIndex; else delete require.cache[apiIndexPath];
    }
  });
});

describe('server and Vercel route configuration', () => {
  it('server.js dispatches /api/chat and blocks chat-backend, tests and docs', () => {
    const s = read('server.js');
    assert.match(s, /urlPath === '\/api\/chat' \|\| urlPath\.startsWith\('\/api\/chat\/'\)/);
    assert.match(s, /'\/chat-backend\.js'/);
    assert.match(s, /segments\[0\] === 'tests' \|\| segments\[0\] === 'docs'/);
    assert.match(s, /segments\.some\(seg => seg\.startsWith\('\.'\)\)/);
  });

  it('vercel.json blocks internal paths and bundles chat-backend.js with config.js', () => {
    const cfg = JSON.parse(read('vercel.json'));
    const redirects = cfg.redirects.map(r => r.source);
    for (const p of ['/chat-backend.js', '/tests/:path*', '/docs/:path*', '/supabase/:path*', '/scripts/:path*']) {
      assert.ok(redirects.includes(p), 'missing redirect block for ' + p);
    }
    const rewrites = cfg.rewrites.map(r => r.source);
    for (const p of ['/tests/:path*', '/docs/:path*', '/chat-backend.js']) assert.ok(rewrites.includes(p), 'missing rewrite block for ' + p);
    assert.ok(cfg.rewrites.some(r => r.source === '/api/chat/:path*' && /__mm_prefix=chat/.test(r.destination)));
    const inc = cfg.functions['api/**/*.js'].includeFiles;
    assert.match(inc, /chat-backend\.js/);
    assert.match(inc, /config\.js/);
  });

  it('legitimate app files are not blocked by Vercel rules', () => {
    const cfg = JSON.parse(read('vercel.json'));
    const blocked = cfg.redirects.map(r => r.source);
    for (const asset of ['/messages.js', '/security.js', '/sw.js', '/index.html', '/docs-not', '/tests-not.js']) {
      assert.equal(blocked.includes(asset), false, asset);
    }
  });
});
