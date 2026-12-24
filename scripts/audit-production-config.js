// Phase 8.2.3 production configuration audit (Supabase-only architecture).
// Checks that required environment variables are present and have a sane shape.
// It NEVER prints, echoes or logs any value. Only variable names and status are shown.
//
// Required (server):
//   SUPABASE_URL                (may also come from config.js)
//   SUPABASE_ANON_KEY           (public anon key; may also come from config.js)
//   SUPABASE_SERVICE_ROLE_KEY   (server-only; used for attachment checks and Storage)
// Optional:
//   GEMINI_API_KEY              (when unset, /api/chat/gemini returns 503)
//
// Run:
//   node scripts/audit-production-config.js
//
// Exit code 0 when all required settings are valid, 1 otherwise.
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function em(v) { return String(v || '').trim().toLowerCase(); }

function jwtPayload(token) {
  try {
    const part = String(token || '').split('.')[1];
    if (!part) return null;
    const json = Buffer.from(part.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
    const obj = JSON.parse(json);
    return obj && typeof obj === 'object' ? obj : null;
  } catch (e) { return null; }
}

function keyRole(token) {
  const raw = String(token || '').trim();
  if (!raw) return '';
  if (raw.startsWith('sb_secret_')) return 'service_role';
  if (raw.startsWith('sb_publishable_')) return 'anon';
  const payload = jwtPayload(raw);
  return payload && payload.role ? String(payload.role) : '';
}

// Pure audit over an env-like object. Never copies secret values into the result.
function auditProductionConfig(env) {
  const e = env || {};
  const checks = [];
  const has = (name) => Boolean(String(e[name] || '').trim());
  const add = (name, level, status, note) => checks.push({ name, level, status, note: note || '' });

  // Supabase URL (public project URL).
  if (!has('SUPABASE_URL')) add('SUPABASE_URL', 'required', 'missing', 'Public Supabase project URL. Needed by the app and the chat API.');
  else {
    let ok = false;
    try { const u = new URL(String(e.SUPABASE_URL).trim()); ok = u.protocol === 'https:' && /\.supabase\.(co|in)$/i.test(u.hostname); } catch (err) { ok = false; }
    add('SUPABASE_URL', 'required', ok ? 'ok' : 'invalid', ok ? '' : 'Must be the https Supabase project URL.');
  }

  // Supabase anon key (public frontend key).
  if (!has('SUPABASE_ANON_KEY')) add('SUPABASE_ANON_KEY', 'required', 'missing', 'Public anon key. Safe for the browser, never the service role key.');
  else {
    const role = keyRole(e.SUPABASE_ANON_KEY);
    if (role === 'service_role') add('SUPABASE_ANON_KEY', 'required', 'invalid', 'This looks like a service_role key. Use the public anon or publishable key.');
    else add('SUPABASE_ANON_KEY', 'required', 'ok', role ? 'Key role: ' + role : '');
  }

  // Supabase service role key (server-only).
  if (!has('SUPABASE_SERVICE_ROLE_KEY')) add('SUPABASE_SERVICE_ROLE_KEY', 'required', 'missing', 'Server-only key for attachment membership checks, signed URLs and Storage writes.');
  else {
    const role = keyRole(e.SUPABASE_SERVICE_ROLE_KEY);
    if (role && role !== 'service_role') add('SUPABASE_SERVICE_ROLE_KEY', 'required', 'invalid', 'This looks like a public key, not the service role key.');
    else add('SUPABASE_SERVICE_ROLE_KEY', 'required', 'ok', 'Server-only. Never put this in config.js or any frontend file.');
  }

  // Optional integrations.
  add('GEMINI_API_KEY', 'optional', has('GEMINI_API_KEY') ? 'ok' : 'missing', 'When unset, /api/chat/gemini returns 503 and AI support stays off.');

  const uniqueChecks = checks.slice();
  // Existing platform variables (not required for chat; noted for Vercel completeness).
  const platform = [
    ['SESSION_SECRET', 'Optional server-only. Derived from the service key when unset.'],
    ['DOWNLOAD_SECRET', 'Optional server-only. Derived from the service key when unset.'],
    ['ADMIN_PASSCODE', 'Optional server-only passcode for the existing digital admin UI.']
  ];
  for (const [name, note] of platform) {
    if (has(name)) uniqueChecks.push({ name, level: 'optional', status: 'ok', note: '' });
    else uniqueChecks.push({ name, level: 'optional', status: 'missing', note: note });
  }

  const runtime = e.VERCEL ? 'Vercel' : 'local or Node';
  const requiredFailed = uniqueChecks.filter(c => c.level === 'required' && c.status !== 'ok');
  return {
    ok: requiredFailed.length === 0,
    runtime: runtime,
    checks: uniqueChecks,
    missingRequired: requiredFailed.filter(c => c.status === 'missing').map(c => c.name),
    invalidRequired: requiredFailed.filter(c => c.status === 'invalid').map(c => c.name)
  };
}

// Builds a printable report. Only names, levels, statuses and short notes appear.
function formatAuditReport(audit) {
  const lines = [];
  lines.push('MorionMarket production configuration audit (Supabase-only chat)');
  lines.push('Runtime: ' + audit.runtime);
  lines.push('Value policy: values are never printed. Only names and status are shown.');
  for (const c of audit.checks) {
    lines.push('[' + c.status.toUpperCase() + '] ' + c.name + ' (' + c.level + ')' + (c.note ? ' - ' + c.note : ''));
  }
  lines.push('Result: ' + (audit.ok ? 'READY' : 'NOT READY'));
  if (audit.missingRequired.length) lines.push('Missing required: ' + audit.missingRequired.join(', '));
  if (audit.invalidRequired.length) lines.push('Invalid required: ' + audit.invalidRequired.join(', '));
  return lines.join('\n');
}

// Public URL and anon key may come from config.js (same values the frontend uses).
function readConfigDefaults() {
  try {
    const sandbox = { window: {} };
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'config.js'), 'utf8'), sandbox);
    const cfg = sandbox.window.MM_CONFIG || {};
    return { SUPABASE_URL: cfg.SUPABASE_URL || '', SUPABASE_ANON_KEY: cfg.SUPABASE_ANON_KEY || '' };
  } catch (e) {
    return {};
  }
}

function main() {
  const defaults = readConfigDefaults();
  const effective = Object.assign({}, defaults);
  for (const key of Object.keys(process.env)) {
    if (process.env[key] !== undefined && String(process.env[key]).trim() !== '') effective[key] = process.env[key];
  }
  const audit = auditProductionConfig(effective);
  const report = formatAuditReport(audit);
  if (audit.ok) console.log(report); else console.error(report);
  process.exitCode = audit.ok ? 0 : 1;
}

if (require.main === module) main();

module.exports = { auditProductionConfig, formatAuditReport, jwtPayload };
