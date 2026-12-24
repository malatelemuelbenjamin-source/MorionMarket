// Phase 8.2.3 attachment cleanup helper: find orphan files in Supabase Storage.
// Dry run by default. Nothing is deleted without explicit owner approval flags.
//
// Safety:
// - Lists files in the private Supabase Storage bucket chat-attachments.
// - Reads attachment_path from public.messages and public.support_messages (service role).
// - A file referenced by a non-deleted message is NEVER reported as an orphan.
// - Unreferenced files younger than the grace period (default 24 hours) are only reported.
// - Files with an unexpected path shape are reported and skipped.
// - Deletion requires BOTH --apply and --confirm-delete, after explicit owner approval.
// - With --apply, a JSON backup manifest is written first to backups/ (gitignored).
// - This does not change the uploader-only delete API.
//
// Required env:
//   SUPABASE_SERVICE_ROLE_KEY, and SUPABASE_URL (or the URL in config.js)
// Run:
//   node scripts/audit-orphan-attachments.js                          # dry run
//   node scripts/audit-orphan-attachments.js --apply --confirm-delete # delete after approval
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const DEFAULT_GRACE_MS = 24 * 60 * 60 * 1000;
const BUCKET = 'chat-attachments';
const ATTACHMENT_PATH_RE = /^(conv|support)\/([A-Za-z0-9_-]{1,128})\/([A-Za-z0-9._@+-]{1,120})\/([A-Za-z0-9._-]{1,120})$/;

function collectReferencedPathsFromData(data) {
  const set = new Set();
  const add = (m) => {
    if (!m || typeof m !== 'object' || m.deleted_at) return;
    const p = typeof m.attachment_path === 'string' ? m.attachment_path.trim().replace(/^\/+/, '') : '';
    if (p) set.add(p);
  };
  const walk = (node) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) { node.forEach(walk); return; }
    if (Object.prototype.hasOwnProperty.call(node, 'attachment_path') || Object.prototype.hasOwnProperty.call(node, 'deleted_at')) { add(node); return; }
    Object.values(node).forEach(walk);
  };
  const d = data || {};
  walk(d.messages);
  walk(d.support_messages);
  return [...set];
}

// files: [{ path, size, updated }] where updated is ISO string or ms timestamp.
function planOrphanAttachments(files, referencedPaths, opts) {
  const graceMs = opts && Number.isFinite(opts.graceMs) ? opts.graceMs : DEFAULT_GRACE_MS;
  const now = opts && Number.isFinite(opts.now) ? opts.now : Date.now();
  const refSet = new Set((referencedPaths || []).map(p => String(p || '').trim().replace(/^\/+/, '')).filter(Boolean));
  const orphans = [];
  const recent = [];
  const invalid = [];
  for (const f of files || []) {
    const filePath = String((f && f.path) || '').trim().replace(/^\/+/, '');
    const m = ATTACHMENT_PATH_RE.exec(filePath);
    if (!m) {
      invalid.push({ path: filePath, reason: 'path does not match attachment format' });
      continue;
    }
    if (refSet.has(filePath)) continue;
    const updated = new Date((f && f.updated) || 0).getTime();
    if (!Number.isFinite(updated) || updated <= 0) {
      recent.push({ path: filePath, reason: 'unknown creation time; kept' });
      continue;
    }
    if (now - updated < graceMs) {
      recent.push({ path: filePath, ageMs: now - updated });
      continue;
    }
    orphans.push({ path: filePath, owner: m[3], size: Number(f.size) || 0, updated: new Date(updated).toISOString() });
  }
  return { orphans, recent, invalid, referencedCount: refSet.size };
}

function readConfigUrl() {
  try {
    const sandbox = { window: {} };
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'config.js'), 'utf8'), sandbox);
    return String((sandbox.window.MM_CONFIG || {}).SUPABASE_URL || '').trim().replace(/\/+$/, '');
  } catch (e) { return ''; }
}

function serviceHeaders(key, extra) {
  const headers = { apikey: key };
  if (!key.startsWith('sb_secret_')) headers.Authorization = 'Bearer ' + key;
  if (extra) Object.assign(headers, extra);
  return headers;
}

async function fetchAllRows(url, key, table, select) {
  const rows = [];
  const page = 1000;
  for (let offset = 0; offset < 200000; offset += page) {
    const r = await fetch(url + '/rest/v1/' + table + '?select=' + encodeURIComponent(select), {
      headers: serviceHeaders(key, { Range: offset + '-' + (offset + page - 1) })
    });
    if (r.status === 404) throw new Error(table + ' table not found. Apply the Phase 8 Supabase migration first.');
    if (!r.ok) throw new Error(table + ' query failed with status ' + r.status);
    const part = await r.json().catch(() => []);
    if (!Array.isArray(part) || !part.length) break;
    rows.push(...part);
    if (part.length < page) break;
  }
  return rows;
}

async function listAllFiles(url, key) {
  const out = [];
  const walk = async (prefix) => {
    for (let offset = 0; offset < 200000; offset += 1000) {
      const r = await fetch(url + '/storage/v1/object/list/' + BUCKET, {
        method: 'POST',
        headers: serviceHeaders(key, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({ prefix: prefix, limit: 1000, offset: offset })
      });
      if (!r.ok) throw new Error('Storage list failed with status ' + r.status);
      const rows = await r.json().catch(() => []);
      if (!Array.isArray(rows) || !rows.length) break;
      for (const row of rows) {
        if (!row || !row.name) continue;
        if (row.id === null || row.id === undefined) { await walk(prefix + row.name + '/'); continue; }
        const meta = row.metadata || {};
        out.push({ path: prefix + row.name, size: Number(meta.size) || 0, updated: row.updated_at || row.created_at || '' });
      }
      if (rows.length < 1000) break;
    }
  };
  await walk('conv/');
  await walk('support/');
  return out;
}

function encodePath(p) { return String(p).split('/').map(encodeURIComponent).join('/'); }

async function main() {
  const args = process.argv.slice(2);
  let graceMs = DEFAULT_GRACE_MS;
  const gi = args.indexOf('--grace-hours');
  if (gi >= 0 && args[gi + 1] != null) {
    const h = Number(args[gi + 1]);
    if (!Number.isFinite(h) || h < 1) { console.error('--grace-hours must be a number of at least 1.'); process.exitCode = 1; return; }
    graceMs = h * 60 * 60 * 1000;
  }
  const apply = args.includes('--apply');
  const confirmDelete = args.includes('--confirm-delete');
  if (apply && !confirmDelete) {
    console.error('Refusing to delete. Deletion needs both --apply and --confirm-delete after explicit owner approval.');
    process.exitCode = 1;
    return;
  }

  const key = String(process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  const url = String(process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '') || readConfigUrl();
  const missing = [];
  if (!url) missing.push('SUPABASE_URL');
  if (!key) missing.push('SUPABASE_SERVICE_ROLE_KEY');
  if (missing.length) { console.error('Missing server env: ' + missing.join(', ')); process.exitCode = 1; return; }

  const [messages, supportMessages] = await Promise.all([
    fetchAllRows(url, key, 'messages', 'attachment_path,deleted_at'),
    fetchAllRows(url, key, 'support_messages', 'attachment_path,deleted_at')
  ]);
  const referenced = collectReferencedPathsFromData({ messages: messages, support_messages: supportMessages });
  const listed = await listAllFiles(url, key);

  const plan = planOrphanAttachments(listed, referenced, { graceMs: graceMs, now: Date.now() });
  console.log('Mode: ' + (apply ? 'APPLY (delete confirmed)' : 'DRY RUN (nothing is deleted)'));
  console.log('Files listed: ' + listed.length);
  console.log('Referenced attachment paths: ' + referenced.length);
  console.log('Orphans ready for cleanup: ' + plan.orphans.length);
  console.log('Unreferenced but kept (recent or unknown time): ' + plan.recent.length);
  console.log('Invalid paths (kept): ' + plan.invalid.length);
  console.log('Grace period hours: ' + Math.round(graceMs / 3600000));
  plan.orphans.forEach(o => console.log('  orphan ' + o.path + ' (owner ' + o.owner + ', ' + o.size + ' bytes, updated ' + o.updated + ')'));
  plan.recent.forEach(r => console.log('  keep ' + r.path + (r.reason ? ': ' + r.reason : ' (within grace period)')));
  plan.invalid.forEach(i => console.log('  invalid ' + i.path + ': ' + i.reason));

  if (!apply) return;
  if (!plan.orphans.length) { console.log('Deleted files: 0'); return; }
  const backupDir = path.resolve(process.cwd(), 'backups');
  fs.mkdirSync(backupDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupPath = path.join(backupDir, 'orphan-attachments-' + stamp + '.json');
  fs.writeFileSync(backupPath, JSON.stringify({
    created_at: new Date().toISOString(),
    bucket: BUCKET,
    orphans: plan.orphans
  }, null, 2), { mode: 0o600 });
  console.log('Backup manifest written: ' + path.relative(process.cwd(), backupPath));

  let deleted = 0; let failed = 0;
  for (const o of plan.orphans) {
    try {
      const r = await fetch(url + '/storage/v1/object/' + BUCKET + '/' + encodePath(o.path), { method: 'DELETE', headers: serviceHeaders(key) });
      if (!r.ok) throw new Error('status ' + r.status);
      deleted += 1;
    } catch (e) {
      failed += 1;
      console.error('  delete failed ' + o.path + ': ' + String((e && e.message) || e).slice(0, 160));
    }
  }
  console.log('Deleted files: ' + deleted);
  console.log('Failed deletes: ' + failed);
}

if (require.main === module) {
  main().catch(err => {
    console.error('Attachment audit failed: ' + String((err && err.message) || err).slice(0, 200));
    process.exitCode = 1;
  });
}

module.exports = { planOrphanAttachments, collectReferencedPathsFromData, DEFAULT_GRACE_MS };
