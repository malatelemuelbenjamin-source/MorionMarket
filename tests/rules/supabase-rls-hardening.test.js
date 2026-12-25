// Static checks for the Phase 8/9 hardening migration that repairs the
// permissive Phase 3-7 RLS policies. Reads SQL only. Does NOT touch a database.
'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const MIG_DIR = path.join(ROOT, 'supabase', 'migrations');
const HARDENING = '20261228_phase9z_rls_hardening.sql';
const sql = fs.readFileSync(path.join(MIG_DIR, HARDENING), 'utf8');
const PHASE3_7 = [
  '20261222_suki_rewards.sql',
  '20261223_phase4_reviews.sql',
  '20261224_phase5_promotions.sql',
  '20261225_phase6_analytics.sql',
  '20261226_phase7_orders.sql'
];

function policyBlocks(text) {
  const out = [];
  const re = /create\s+policy\s+"([^"]+)"\s+on\s+([a-z0-9_]+)\.([a-z0-9_]+)\s+for\s+(select|insert|update|delete|all)([\s\S]*?);/gi;
  let m;
  while ((m = re.exec(text))) out.push({ name: m[1], schema: m[2].toLowerCase(), table: m[3].toLowerCase(), cmd: m[4].toLowerCase(), body: m[0] });
  return out;
}

describe('hardening migration ordering and safety', () => {
  it('sorts after Phase 9 (Phase 10 base-insert hardening follows)', () => {
    const files = fs.readdirSync(MIG_DIR).filter(f => f.endsWith('.sql')).sort();
    assert.ok(files.indexOf('20261228_phase9_security.sql') < files.indexOf(HARDENING));
    assert.ok(files.indexOf(HARDENING) < files.indexOf('20261229_phase10_base_insert_hardening.sql'));
  });

  it('has no destructive statements and no table or column changes', () => {
    assert.equal(/drop\s+table/i.test(sql), false);
    assert.equal(/drop\s+column/i.test(sql), false);
    assert.equal(/truncate\s+/i.test(sql), false);
    assert.equal(/delete\s+from/i.test(sql), false);
    assert.equal(/alter\s+table[^;]*\b(add|drop)\s+column/i.test(sql), false);
    assert.equal(/update\s+public\.[a-z_]+\s+set/i.test(sql), false, 'no business row updates');
  });

  it('every guard function is SECURITY DEFINER with a fixed search_path', () => {
    const re = /create\s+or\s+replace\s+function\s+public\.([a-z0-9_]+)\s*\([\s\S]*?\$\$;/gi;
    let m; let count = 0;
    while ((m = re.exec(sql))) {
      count += 1;
      assert.match(m[0], /security\s+definer/i, m[1]);
      assert.match(m[0], /set\s+search_path\s*=\s*public/i, m[1]);
    }
    assert.ok(count >= 4, 'expected is_admin, guards and login-failure function');
  });
});

describe('Phase 3-7 permissive policies are repaired', () => {
  it('drops every Phase 3-7 policy that allows writes with WITH CHECK (true) or USING (true)', () => {
    for (const file of PHASE3_7) {
      const text = fs.readFileSync(path.join(MIG_DIR, file), 'utf8');
      for (const p of policyBlocks(text)) {
        const permissive = /with\s+check\s*\(\s*true\s*\)/i.test(p.body) ||
          (/using\s*\(\s*true\s*\)/i.test(p.body) && p.cmd !== 'select');
        if (!permissive) continue;
        const dropRe = new RegExp('drop\\s+policy\\s+if\\s+exists\\s+"' + p.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '"', 'i');
        assert.match(sql, dropRe, 'hardening must drop ' + p.name + ' from ' + file);
      }
    }
  });

  it('the hardening migration itself has no permissive WITH CHECK (true) or USING (true) write policy', () => {
    for (const p of policyBlocks(sql)) {
      assert.equal(/with\s+check\s*\(\s*true\s*\)/i.test(p.body), false, p.name);
      if (p.cmd !== 'select') assert.equal(/using\s*\(\s*true\s*\)/i.test(p.body), false, p.name);
    }
  });

  it('loyalty points, stamps, claims, redemptions and audit writes require ownership or admin', () => {
    const want = ['suki points tx insert', 'suki stamp cards insert', 'suki stamp cards update', 'suki stamp tx insert',
      'suki voucher claims insert', 'suki voucher claims update', 'suki redemptions insert', 'suki audit insert',
      'suki accounts insert', 'suki accounts update'];
    const got = new Map(policyBlocks(sql).map(p => [p.name, p]));
    for (const name of want) {
      const p = got.get(name);
      assert.ok(p, 'missing policy ' + name);
      assert.match(p.body, /public\.is_admin\(\)|lower\([a-z_.]+\)\s*=\s*lower\(coalesce\(auth\.jwt\(\)/i, name);
    }
    // Points and stamp transactions are store-owner/admin writes only.
    assert.match(got.get('suki points tx insert').body, /stores\s+s\s+where\s+s\.id\s*=\s*suki_points_tx\.store_id/i);
    assert.match(got.get('suki points tx insert').body, /lower\(coalesce\(s\.owner_email/i);
  });

  it('review updates keep ownership on both USING and WITH CHECK and forbid status/verified forgeries', () => {
    for (const name of ['product reviews update', 'seller reviews update']) {
      const p = policyBlocks(sql).find(x => x.name === name);
      assert.ok(p, name);
      const using = /using\s*\(([\s\S]*?)\)\s*with\s+check\s*\(([\s\S]*?)\);/i.exec(p.body);
      assert.ok(using, name + ' must have USING and WITH CHECK');
      assert.match(using[1], /lower\(customer_email\)\s*=\s*lower\(coalesce\(auth\.jwt\(\)/i, name + ' using');
      assert.match(using[2], /lower\(customer_email\)\s*=\s*lower\(coalesce\(auth\.jwt\(\)/i, name + ' with check');
    }
    assert.match(sql, /phase4_guard_product_review/);
    assert.match(sql, /phase4_guard_seller_review/);
    assert.match(sql, /from\s+public\.deliveries\s+d[\s\S]*?d\.status\s*=\s*'delivered'/i, 'verified_purchase comes from delivered orders');
    assert.match(sql, /new\.verified_purchase\s*:=\s*old\.verified_purchase/);
    assert.match(sql, /new\.status\s*:=\s*old\.status/);
    assert.match(sql, /create\s+trigger\s+product_reviews_guard_trg\s+before\s+insert\s+or\s+update\s+on\s+public\.product_reviews/i);
    assert.match(sql, /create\s+trigger\s+seller_reviews_guard_trg\s+before\s+insert\s+or\s+update\s+on\s+public\.seller_reviews/i);
    const reports = policyBlocks(sql).find(x => x.name === 'review reports insert');
    assert.ok(reports);
    assert.match(reports.body, /lower\(reporter_email\)\s*=\s*lower\(coalesce\(auth\.jwt\(\)/i);
  });

  it('review guard status values match the Phase 4 CHECK constraint', () => {
    const phase4 = fs.readFileSync(path.join(MIG_DIR, '20261223_phase4_reviews.sql'), 'utf8');
    const allowed = new Set();
    for (const m of phase4.matchAll(/status text not null default 'published' check \(status in \(([^)]*)\)\)/gi)) {
      for (const v of m[1].matchAll(/'([a-z]+)'/g)) allowed.add(v[1]);
    }
    assert.deepEqual([...allowed].sort(), ['hidden', 'published', 'removed']);
    const assigned = [...sql.matchAll(/new\.status\s*:=\s*'([a-z]+)'/g)].map(m => m[1]);
    assert.ok(assigned.length >= 2, 'guards must set a valid status on insert');
    for (const v of assigned) assert.ok(allowed.has(v), 'guard status is not allowed by the CHECK constraint: ' + v);
  });

  it('analytics and campaign events reject anonymous or foreign writes', () => {
    const analytics = policyBlocks(sql).find(x => x.name === 'analytics events insert');
    assert.ok(analytics);
    assert.match(analytics.body, /lower\(coalesce\(auth\.jwt\(\)\s*->>\s*'email',\s*''\)\)\s*<>\s*''/i);
    assert.match(analytics.body, /exists\s*\(select 1 from public\.stores/i);
    assert.match(sql, /phase6_guard_analytics_event/);
    const campaign = policyBlocks(sql).find(x => x.name === 'campaign events insert');
    assert.ok(campaign);
    assert.match(campaign.body, /public\.is_admin\(\)/i);
    assert.match(campaign.body, /promotions p[\s\S]*?seller_email/i);
  });

  it('anonymous write grants are revoked on all Phase 3-9 tables', () => {
    assert.match(sql, /revoke\s+insert,\s*update,\s*delete,\s*truncate,\s*references,\s*trigger\s+on\s+public\.%I\s+from\s+anon/i);
    for (const t of ['suki_points_tx', 'product_reviews', 'analytics_events', 'promotions', 'order_messages', 'messages', 'security_events']) {
      assert.ok(sql.includes("'" + t + "'"), 'missing table in revoke list: ' + t);
    }
  });
});

describe('single administrator source and login-failure recorder', () => {
  it('is_admin() reads admin_users, is security definer and has no email literal', () => {
    const fn = /create\s+or\s+replace\s+function\s+public\.is_admin\(\)[\s\S]*?\$\$;/i.exec(sql);
    assert.ok(fn);
    assert.match(fn[0], /security\s+definer/i);
    assert.match(fn[0], /from\s+public\.admin_users/i);
    assert.equal(/@/.test(fn[0]), false, 'no hardcoded admin email inside is_admin()');
    assert.match(sql, /revoke\s+all\s+on\s+public\.admin_users\s+from\s+authenticated/i);
    assert.match(sql, /revoke\s+all\s+on\s+public\.admin_users\s+from\s+anon/i);
  });

  it('login-failure RPC is anonymous-safe but rate limited and limited to security tables', () => {
    const fn = /create\s+or\s+replace\s+function\s+public\.comm_rpc_record_login_failure[\s\S]*?\$\$;/i.exec(sql);
    assert.ok(fn, 'login failure function');
    assert.match(fn[0], /security\s+definer[\s\S]*?set\s+search_path\s*=\s*public/i);
    assert.match(fn[0], /event_type\s*=\s*'login_failure'/i);
    assert.match(fn[0], /interval\s+'15 minutes'/i);
    assert.match(fn[0], /invalid email/i);
    assert.match(fn[0], /suspicious_login/i);
    const writes = [...fn[0].matchAll(/insert\s+into\s+public\.([a-z_]+)/gi)].map(m => m[1].toLowerCase());
    assert.deepEqual([...new Set(writes)].sort(), ['risk_events', 'security_events']);
    assert.match(sql, /grant\s+execute\s+on\s+function\s+public\.comm_rpc_record_login_failure\(text,\s*text\)\s+to\s+anon,\s*authenticated,\s*service_role/i);
    assert.match(sql, /revoke\s+all\s+on\s+function\s+public\.comm_rpc_record_login_failure\(text,\s*text\)\s+from\s+public/i);
  });
});
