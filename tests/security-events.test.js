// Phase 9 security event integration checks: auth hooks call the RPCs and the
// admin screen uses every admin RPC with confirmation and audit logging.
'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');

describe('auth workflows record security events', () => {
  const db = read('db.js');

  it('sign-in success, logout and failed sign-in are recorded', () => {
    assert.match(db, /comm_rpc_record_security_event/);
    assert.equal((db.match(/recordSecurityEvent\('login_success'/g) || []).length >= 3, true, 'signIn, signUp and admin adoptSession record login_success');
    assert.match(db, /recordSecurityEvent\('logout'/);
    assert.match(db, /recordLoginFailure\(email, error\.message/);
  });

  it('failed sign-in uses the anonymous-safe RPC with the public key only', () => {
    const fn = /async function recordLoginFailure[\s\S]*?\n  \}/.exec(db);
    assert.ok(fn, 'recordLoginFailure function');
    assert.match(fn[0], /rpc\/comm_rpc_record_login_failure/);
    assert.match(fn[0], /apikey: c\.SUPABASE_ANON_KEY/);
    assert.equal(/SERVICE_ROLE/.test(fn[0]), false, 'frontend never uses the service key');
  });

  it('auth event types sent from the frontend are allowed by the RPC', () => {
    const mig = read('supabase/migrations/20261228_phase9_security.sql');
    const allowed = /event_type\s+in\s*\(([^)]+)\)/.exec(mig);
    assert.ok(allowed);
    for (const t of ['login_success', 'logout', 'report_filed', 'account_restricted', 'account_unrestricted']) {
      assert.ok(allowed[1].includes("'" + t + "'"), 'event type allowed: ' + t);
    }
    // 'login_failure' is inserted by the dedicated login-failure RPC.
    const hardening = read('supabase/migrations/20261228_phase9z_rls_hardening.sql');
    assert.match(hardening, /'login_failure'/);
  });

  it('the restart-safe auth hook refreshes the admin role from the database, not a stored role', () => {
    assert.match(db, /checkIsAdmin\(em\)\.then\(admin =>/);
    assert.match(db, /adminCache = null;/);
  });
});

describe('Phase 9 admin screen completes every workflow', () => {
  const sec = read('security.js');

  it('every Phase 9 RPC is used by an admin action', () => {
    for (const rpc of [
      'comm_rpc_record_security_event', 'comm_rpc_create_risk_event', 'comm_rpc_file_security_report',
      'comm_rpc_resolve_security_report', 'comm_rpc_review_risk_event', 'comm_rpc_set_account_restriction',
      'comm_rpc_set_seller_trust', 'comm_rpc_set_security_settings'
    ]) {
      assert.match(sec, new RegExp("rpc\\('" + rpc + "'"), 'missing UI action for ' + rpc);
    }
  });

  it('has the required tabs', () => {
    for (const key of ['overview', 'accounts', 'sellers', 'fraud', 'reports', 'audit', 'settings']) {
      assert.match(sec, new RegExp("key: '" + key + "'"), 'missing tab ' + key);
    }
  });

  it('admin actions ask for confirmation and report errors', () => {
    assert.match(sec, /window\.confirm/);
    assert.match(sec, /Action failed:/);
    assert.match(sec, /if \(!isAdminUser\(\)\)/);
  });

  it('admin RPCs in the migrations enforce is_admin and validate inputs', () => {
    const mig = read('supabase/migrations/20261228_phase9_security.sql');
    for (const fn of ['comm_rpc_create_risk_event', 'comm_rpc_resolve_security_report', 'comm_rpc_review_risk_event', 'comm_rpc_set_account_restriction', 'comm_rpc_set_seller_trust', 'comm_rpc_set_security_settings']) {
      const start = mig.indexOf('function public.' + fn + '(');
      assert.ok(start > 0, fn);
      const body = mig.slice(start, mig.indexOf('$$;', start));
      assert.match(body, /if not is_admin\(\) then raise exception/i, fn + ' must be admin only');
    }
    const record = mig.indexOf('function public.comm_rpc_record_security_event(');
    const recordBody = mig.slice(record, mig.indexOf('$$;', record));
    assert.match(recordBody, /Non-admins may only record events for their own email/i);
    assert.match(recordBody, /v_email <> lower\(coalesce\(auth\.jwt\(\) ->> 'email', ''\)\)/i);
    const file = mig.indexOf('function public.comm_rpc_file_security_report(');
    const fileBody = mig.slice(file, mig.indexOf('$$;', file));
    assert.match(fileBody, /v_reporter text := lower\(coalesce\(auth\.jwt\(\) ->> 'email', ''\)\)/i);
    assert.equal(/p_reporter/.test(fileBody), false, 'reporter is derived from the JWT, not a parameter');
  });
});
