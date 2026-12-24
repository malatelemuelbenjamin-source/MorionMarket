// Phase 8.2.3 production configuration audit tests (no network, no secret printing).
'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { auditProductionConfig, formatAuditReport, jwtPayload } = require('../scripts/audit-production-config');

function b64(obj) { return Buffer.from(JSON.stringify(obj)).toString('base64url'); }
function jwt(payload) { return b64({ alg: 'HS256', typ: 'JWT' }) + '.' + b64(payload) + '.sig'; }

const ANON = jwt({ role: 'anon', exp: 9999999999 });
const SERVICE = jwt({ role: 'service_role', exp: 9999999999 });
const COMPLETE = {
  SUPABASE_URL: 'https://ofetqprrcpomjnrhdfga.supabase.co',
  SUPABASE_ANON_KEY: ANON,
  SUPABASE_SERVICE_ROLE_KEY: SERVICE
};

describe('auditProductionConfig', () => {
  it('marks a complete Supabase-only configuration as ready and optional items as missing', () => {
    const audit = auditProductionConfig(COMPLETE);
    assert.equal(audit.ok, true);
    assert.deepEqual(audit.missingRequired, []);
    assert.deepEqual(audit.invalidRequired, []);
    const gemini = audit.checks.find(c => c.name === 'GEMINI_API_KEY');
    assert.equal(gemini.status, 'missing');
    assert.equal(gemini.level, 'optional');
  });

  it('reports missing required variables by name only', () => {
    const audit = auditProductionConfig({});
    assert.equal(audit.ok, false);
    assert.deepEqual(audit.missingRequired.slice().sort(), ['SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_URL']);
    const text = formatAuditReport(audit);
    assert.match(text, /Missing required: SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY/);
    assert.match(text, /Result: NOT READY/);
  });

  it('rejects a service_role key in SUPABASE_ANON_KEY without printing it', () => {
    const audit = auditProductionConfig(Object.assign({}, COMPLETE, { SUPABASE_ANON_KEY: SERVICE }));
    assert.equal(audit.ok, false);
    assert.deepEqual(audit.invalidRequired, ['SUPABASE_ANON_KEY']);
    const text = formatAuditReport(audit);
    assert.equal(text.includes(SERVICE), false);
    assert.match(text, /service_role/);
  });

  it('rejects a public key in SUPABASE_SERVICE_ROLE_KEY', () => {
    const audit = auditProductionConfig(Object.assign({}, COMPLETE, { SUPABASE_SERVICE_ROLE_KEY: ANON }));
    assert.equal(audit.ok, false);
    assert.deepEqual(audit.invalidRequired, ['SUPABASE_SERVICE_ROLE_KEY']);
    assert.equal(formatAuditReport(audit).includes(ANON), false);
  });

  it('accepts the new sb_secret_ service key format and rejects non-Supabase URLs', () => {
    const audit = auditProductionConfig(Object.assign({}, COMPLETE, {
      SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_placeholder-not-a-real-key',
      SUPABASE_URL: 'https://example.com'
    }));
    assert.equal(audit.ok, false);
    assert.deepEqual(audit.invalidRequired, ['SUPABASE_URL']);
    assert.match(formatAuditReport(audit), /https Supabase project URL/);
  });

  it('does not list Firebase variables as required', () => {
    const audit = auditProductionConfig(COMPLETE);
    assert.equal(audit.checks.some(c => /FIREBASE|FCM|VAPID/i.test(c.name)), false);
  });

  it('never prints secret values in the report', () => {
    const audit = auditProductionConfig(Object.assign({}, COMPLETE, { GEMINI_API_KEY: 'AIza-secret-value-123456' }));
    const text = formatAuditReport(audit);
    for (const secret of [ANON, SERVICE, 'AIza-secret-value-123456']) assert.equal(text.includes(secret), false);
    assert.equal(JSON.stringify(audit).includes(SERVICE), false);
  });

  it('decodes JWT payloads safely', () => {
    assert.equal(jwtPayload(ANON).role, 'anon');
    assert.equal(jwtPayload('not-a-jwt'), null);
    assert.equal(jwtPayload(''), null);
  });
});
