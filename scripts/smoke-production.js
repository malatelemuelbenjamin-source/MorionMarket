#!/usr/bin/env node
// Non-destructive production smoke test for MorionMarket.
// Checks only public/read-only endpoints and blocked paths. No data is changed.
// Usage: node scripts/smoke-production.js [baseUrl]

const BASE = (process.argv[2] || process.env.PROD_URL || 'https://morionmarketph.vercel.app').replace(/\/+$/, '');

const checks = [];
function add(name, fn) { checks.push({ name, fn }); }

async function http(pathname, options) {
  const url = BASE + pathname;
  const res = await fetch(url, options || {});
  const text = await res.text();
  return { status: res.status, text, url };
}

function pass(name, detail) { console.log('PASS  ' + name + (detail ? ' - ' + detail : '')); }
function fail(name, detail) { console.log('FAIL  ' + name + (detail ? ' - ' + detail : '')); }

async function run() {
  let failures = 0;
  console.log('Production smoke test: ' + BASE);
  console.log('');

  // Home page
  try {
    const r = await http('/');
    if (r.status === 200 && r.text.includes('<!DOCTYPE html>')) pass('home page', r.status);
    else { fail('home page', r.status); failures++; }
  } catch (e) { fail('home page', e.message); failures++; }

  // Health endpoint
  try {
    const r = await http('/api/chat/health');
    let j = null;
    try { j = JSON.parse(r.text); } catch (e) {}
    const keysExposed = /eyJ|sb_secret|service_role|SUPABASE_SERVICE/i.test(r.text);
    if (r.status === 200 && j && j.ok === true && !keysExposed) pass('health endpoint', 'ok=true, no keys exposed');
    else { fail('health endpoint', r.status + ' ' + r.text.slice(0, 120)); failures++; }
  } catch (e) { fail('health endpoint', e.message); failures++; }

  // Public catalogs
  for (const p of ['/api/digital/catalog', '/api/services/catalog', '/api/digital/auth/session']) {
    try {
      const r = await http(p);
      if (r.status === 200) pass('public endpoint ' + p, r.status);
      else { fail('public endpoint ' + p, r.status); failures++; }
    } catch (e) { fail('public endpoint ' + p, e.message); failures++; }
  }

  // Auth gates (must require sign-in)
  for (const p of ['/api/digital/overview', '/api/services/admin/overview', '/api/jobs/admin/overview']) {
    try {
      const r = await http(p);
      if (r.status === 401 || r.status === 403) pass('auth gate ' + p, r.status);
      else { fail('auth gate ' + p, 'expected 401/403, got ' + r.status); failures++; }
    } catch (e) { fail('auth gate ' + p, e.message); failures++; }
  }

  // Protected paths (must not serve source/docs/tests)
  const blocked = [
    '/digital-backend.js', '/services-backend.js', '/jobs-backend.js',
    '/supabase/migrations/20261230_admin_full_access.sql',
    '/tests/', '/docs/', '/scripts/', '/package.json'
  ];
  for (const p of blocked) {
    try {
      const r = await http(p);
      if (r.status === 403 || r.status === 404 || r.status === 307 || r.status === 308) {
        pass('protected path ' + p, r.status);
      } else {
        fail('protected path ' + p, 'expected blocked status, got ' + r.status);
        failures++;
      }
    } catch (e) { fail('protected path ' + p, e.message); failures++; }
  }

  // No secrets in public responses
  try {
    const r = await http('/api/chat/config');
    if (r.status === 200 && !/sb_secret|service_role|eyJhbGci/i.test(r.text)) pass('config response', 'no secrets exposed');
    else { fail('config response', 'possible secret exposure'); failures++; }
  } catch (e) { fail('config response', e.message); failures++; }

  console.log('');
  if (failures === 0) {
    console.log('RESULT: PASS (0 failures)');
    process.exit(0);
  } else {
    console.log('RESULT: FAIL (' + failures + ' failures)');
    process.exit(1);
  }
}

run().catch(err => {
  console.error('Smoke test crashed:', err && err.message ? err.message : err);
  process.exit(2);
});
