'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const MIG_DIR = path.join(ROOT, 'supabase', 'migrations');
const MIG_NAME = '20261228_phase9_security.sql';
const sql = fs.readFileSync(path.join(MIG_DIR, MIG_NAME), 'utf8');

const NEW_TABLES = [
  'account_security', 'security_events', 'risk_events', 'security_reports',
  'security_audit_log', 'seller_trust', 'security_settings'
];
const NEW_FUNCTIONS = [
  'comm_rpc_record_security_event', 'comm_rpc_create_risk_event', 'comm_rpc_file_security_report',
  'comm_rpc_resolve_security_report', 'comm_rpc_review_risk_event', 'comm_rpc_set_account_restriction',
  'comm_rpc_set_seller_trust', 'comm_rpc_set_security_settings'
];
const ADMIN_ONLY = [
  'comm_rpc_create_risk_event', 'comm_rpc_resolve_security_report', 'comm_rpc_review_risk_event',
  'comm_rpc_set_account_restriction', 'comm_rpc_set_seller_trust', 'comm_rpc_set_security_settings'
];

function functionBlocks() {
  const out = [];
  const re = /create\s+or\s+replace\s+function\s+public\.([a-z0-9_]+)\s*\([\s\S]*?\$\$;/gi;
  let m;
  while ((m = re.exec(sql))) out.push({ name: m[1], body: m[0] });
  return out;
}

describe('Phase 9 migration file', () => {
  it('exists and is non-empty', () => {
    assert.ok(fs.existsSync(path.join(MIG_DIR, MIG_NAME)));
    assert.ok(sql.length > 1000);
  });

  it('defines all seven new tables', () => {
    for (const t of NEW_TABLES) {
      const re = new RegExp('create\\s+table\\s+if\\s+not\\s+exists\\s+public\\.' + t + '\\b', 'i');
      assert.ok(re.test(sql), 'missing table ' + t);
    }
  });

  it('defines all eight SECURITY DEFINER RPCs', () => {
    const blocks = functionBlocks();
    const names = blocks.map(b => b.name);
    for (const n of NEW_FUNCTIONS) assert.ok(names.includes(n), 'missing function ' + n);
  });

  it('every function is SECURITY DEFINER with fixed search_path', () => {
    for (const f of functionBlocks()) {
      assert.match(f.body, /security\s+definer/i, f.name);
      assert.match(f.body, /set\s+search_path\s*=\s*public/i, f.name);
    }
  });

  it('no dynamic SQL inside functions', () => {
    for (const f of functionBlocks()) {
      assert.equal(/\bexecute\b/i.test(f.body), false, 'dynamic SQL in ' + f.name);
    }
  });

  it('admin-only RPCs check is_admin() first', () => {
    const blocks = functionBlocks();
    for (const n of ADMIN_ONLY) {
      const f = blocks.find(b => b.name === n);
      assert.ok(f, 'missing ' + n);
      assert.match(f.body, /if\s+not\s+is_admin\(\)\s+then\s+raise\s+exception/i, n);
    }
  });

  it('record_security_event restricts non-admin to own email', () => {
    const f = functionBlocks().find(b => b.name === 'comm_rpc_record_security_event');
    assert.match(f.body, /if\s+not\s+is_admin\(\)\s+and\s+v_email\s*<>\s*lower\(coalesce\(auth\.jwt\(\)\s*->>\s*'email',\s*''\)\)\s+then/i);
  });

  it('file_security_report derives reporter from JWT', () => {
    const f = functionBlocks().find(b => b.name === 'comm_rpc_file_security_report');
    assert.match(f.body, /v_reporter\s+text\s*:=\s*lower\(coalesce\(auth\.jwt\(\)\s*->>\s*'email',\s*''\)\)/i);
  });

  it('does not redefine is_admin()', () => {
    assert.equal(/create\s+or\s+replace\s+function\s+public\.is_admin\s*\(/i.test(sql), false);
    assert.equal(/alter\s+function\s+public\.is_admin\b/i.test(sql), false);
  });

  it('enables RLS on all seven tables', () => {
    for (const t of NEW_TABLES) {
      const re = new RegExp('alter\\s+table\\s+public\\.' + t + '\\s+enable\\s+row\\s+level\\s+security', 'i');
      assert.ok(re.test(sql), 'RLS not enabled for ' + t);
    }
  });

  it('does not drop tables, functions, schemas, truncate, or delete data', () => {
    assert.equal(/drop\s+table/i.test(sql), false);
    assert.equal(/drop\s+function/i.test(sql), false);
    assert.equal(/drop\s+schema/i.test(sql), false);
    assert.equal(/truncate\s+/i.test(sql), false);
    assert.equal(/delete\s+from/i.test(sql), false);
  });

  it('does not alter existing Phase 1-8 tables', () => {
    const targets = [...sql.matchAll(/alter\s+table\s+(?:only\s+)?([a-z0-9_]+)\.([a-z0-9_]+)/gi)]
      .map(m => (m[1] + '.' + m[2]).toLowerCase());
    for (const t of targets) {
      const tbl = t.split('.')[1];
      assert.ok(NEW_TABLES.includes(tbl), 'unexpected alter of ' + t);
    }
  });

  it('does not inline admin emails (relies on is_admin())', () => {
    const inline = [...sql.matchAll(/[a-z0-9.+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi)].map(m => m[0].toLowerCase());
    assert.deepEqual([...new Set(inline)], [], 'Phase 9 must not inline admin email literals');
  });

  it('account_security writes restricted to admins (no user escalation)', () => {
    // update/insert policies for account_security must be admin-only
    assert.match(sql, /create\s+policy\s+account_security_insert\s+on\s+public\.account_security\s+for\s+insert\s+with\s+check\s*\(\s*is_admin\(\)\s*\)/i);
    assert.match(sql, /create\s+policy\s+account_security_update\s+on\s+public\.account_security\s+for\s+update\s+using\s*\(\s*is_admin\(\)\s*\)\s+with\s+check\s*\(\s*is_admin\(\)\s*\)/i);
  });

  it('security_audit_log has no public insert/update policy', () => {
    const inserts = [...sql.matchAll(/create\s+policy\s+"[^"]+"\s+on\s+public\.security_audit_log\s+for\s+insert/gi)];
    const updates = [...sql.matchAll(/create\s+policy\s+"[^"]+"\s+on\s+public\.security_audit_log\s+for\s+update/gi)];
    assert.equal(inserts.length, 0);
    assert.equal(updates.length, 0);
  });
});

describe('Phase 9 frontend integration', () => {
  it('security.js exists and defines MMSecurity', () => {
    const txt = fs.readFileSync(path.join(ROOT, 'security.js'), 'utf8');
    assert.match(txt, /window\.MMSecurity/);
    assert.match(txt, /function\s+adminSection/);
  });

  it('security.js degrades gracefully and guards admin access', () => {
    const txt = fs.readFileSync(path.join(ROOT, 'security.js'), 'utf8');
    assert.match(txt, /isAdminUser\(\)/);
    assert.match(txt, /Access denied/);
    assert.match(txt, /catch\s*\(\s*e\s*\)\s*\{\s*return\s*\[\]\s*;\s*\}/);
  });

  it('admin.js includes Phase 9 security tab and branch', () => {
    const txt = fs.readFileSync(path.join(ROOT, 'admin.js'), 'utf8');
    assert.match(txt, /data-tab="security"/);
    assert.match(txt, /adminTab === 'security'/);
    assert.match(txt, /MMSecurity/);
  });

  it('index.html loads security.js', () => {
    const txt = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    assert.match(txt, /security\.js/);
  });
});
