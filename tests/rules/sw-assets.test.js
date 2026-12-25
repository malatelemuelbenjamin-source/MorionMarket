// Service worker shell list must match the exact asset versions in index.html.
'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');

function indexAssets() {
  const out = {};
  for (const m of html.matchAll(/(?:src|href)="([A-Za-z0-9_./-]+\.(?:js|css))\?v=([0-9]+)"/g)) out[m[1]] = m[2];
  return out;
}
function shellAssets() {
  const out = {};
  for (const m of sw.matchAll(/'(\/[A-Za-z0-9_./-]+)\?v=([0-9]+)'/g)) out[m[1].slice(1)] = m[2];
  return out;
}

describe('service worker shell list matches index.html', () => {
  it('has no stale versions and no missing scripts', () => {
    const idx = indexAssets();
    const shell = shellAssets();
    const problems = [];
    for (const [file, v] of Object.entries(idx)) {
      if (!(file in shell)) problems.push('missing in sw.js: ' + file + '?v=' + v);
      else if (shell[file] !== v) problems.push('stale in sw.js: ' + file + ' index v' + v + ' sw v' + shell[file]);
    }
    for (const file of Object.keys(shell)) {
      if (!(file in idx)) problems.push('in sw.js but not in index.html: ' + file);
    }
    assert.deepEqual(problems, []);
  });

  it('precaches every Phase 3-9 module', () => {
    const shell = shellAssets();
    for (const file of ['suki.js', 'reviews.js', 'promotions.js', 'analytics.js', 'orders.js', 'messages.js', 'security.js']) {
      assert.ok(file in shell, 'missing Phase 3-9 module in shell list: ' + file);
    }
  });

  it('cache version was bumped so old assets are invalidated', () => {
    const m = /const CACHE_NAME = 'mm-shell-v(\d+)'/.exec(sw);
    assert.ok(m, 'CACHE_NAME');
    assert.ok(Number(m[1]) >= 19, 'cache version must be at least v19');
    assert.match(sw, /caches\.keys\(\)\.then\(keys =>[\s\S]*?caches\.delete\(k\)/, 'old caches are deleted on activate');
  });
});
