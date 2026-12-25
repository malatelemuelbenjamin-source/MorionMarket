// Internal file protection: tests/, docs/, supabase/, scripts/ and backend
// scripts are blocked in both server.js and vercel.json while app assets stay
// reachable.
'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const vercel = JSON.parse(read('vercel.json'));

describe('Vercel blocks internal paths', () => {
  it('has redirects and rewrites for every internal path', () => {
    for (const p of ['/tests/:path*', '/docs/:path*', '/supabase/:path*', '/scripts/:path*']) {
      assert.ok(vercel.redirects.some(r => r.source === p && /__mm_block=1/.test(r.destination)), 'redirect ' + p);
      assert.ok(vercel.rewrites.some(r => r.source === p && /__mm_block=1/.test(r.destination)), 'rewrite ' + p);
    }
    for (const f of ['server.js', 'chat-backend.js', 'digital-backend.js', 'services-backend.js', 'jobs-backend.js', 'app-backend.js']) {
      const src = '/' + f;
      assert.ok(vercel.redirects.some(r => r.source === src), 'backend file blocked: ' + src);
      assert.ok(vercel.rewrites.some(r => r.source === src), 'backend file rewritten: ' + src);
    }
    for (const f of ['package.json', 'package-lock.json']) {
      const src = '/' + f;
      assert.ok(vercel.rewrites.some(r => r.source === src), 'package file rewritten: ' + src);
      assert.ok(vercel.rewrites.some(r => r.source === '/scripts/:path*' && /__mm_block=1/.test(r.destination)), 'scripts rewritten');
    }
  });

  it('chat catch-all still exists and is covered by the function pattern', () => {
    assert.ok(fs.existsSync(path.join(ROOT, 'api', 'chat', '[...path].js')));
    assert.ok(vercel.functions['api/**/*.js']);
    assert.match(vercel.functions['api/**/*.js'].includeFiles, /chat-backend\.js/);
    assert.match(vercel.functions['api/**/*.js'].includeFiles, /config\.js/);
  });

  it('app shell assets are not blocked', () => {
    const html = read('index.html');
    const assets = [...html.matchAll(/(?:src|href)="([A-Za-z0-9_./-]+\.(?:js|css))(?:\?v=[0-9]+)?"/g)].map(m => '/' + m[1]);
    assert.ok(assets.length > 10);
    for (const a of assets) {
      assert.equal(vercel.redirects.some(r => r.source === a), false, 'asset blocked: ' + a);
      assert.equal(vercel.rewrites.some(r => r.source === a), false, 'asset rewritten: ' + a);
    }
  });

  it('SPA fallback rewrite stays last and does not capture API or files', () => {
    const last = vercel.rewrites[vercel.rewrites.length - 1];
    assert.equal(last.destination, '/index.html');
    assert.match(last.source, /\(\?!api\//);
  });
});

describe('server.js blocks internal paths and dotfiles', () => {
  it('blocks tests, docs, supabase, api static and dotfiles', () => {
    const s = read('server.js');
    assert.match(s, /segments\.some\(seg => seg\.startsWith\('\.'\)\)/);
    assert.match(s, /segments\[0\] === 'supabase'/);
    assert.match(s, /segments\[0\] === 'api'/);
    assert.match(s, /segments\[0\] === 'tests'/);
    assert.match(s, /segments\[0\] === 'docs'/);
  });

  it('still serves the chat API before the static block', () => {
    const s = read('server.js');
    const apiAt = s.indexOf("urlPath === '/api/chat'");
    const blockAt = s.indexOf('segments.some(seg => seg.startsWith');
    assert.ok(apiAt > 0 && blockAt > apiAt, 'chat API dispatch must run before the static block');
  });
});
