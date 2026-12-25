// Phase 8.2.4 static migration-safety checks for the Phase 8 Supabase migration.
// Reads SQL and docs only. Does NOT touch a live database and does NOT prove
// live RLS, Realtime or Storage behavior.
'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const MIG_DIR = path.join(ROOT, 'supabase', 'migrations');
const MIG_NAME = '20261227_phase8_messaging.sql';
const sql = fs.readFileSync(path.join(MIG_DIR, MIG_NAME), 'utf8');

const NEW_TABLES = [
  'conversations', 'messages', 'support_tickets', 'support_messages',
  'message_reports', 'communication_notifications', 'comm_audit_logs', 'admin_users'
];
const PUBLICATION_TABLES = [
  'messages', 'conversations', 'support_tickets', 'support_messages',
  'communication_notifications', 'message_reports'
];

function functionBlocks() {
  const out = [];
  const re = /create\s+or\s+replace\s+function\s+public\.([a-z0-9_]+)\s*\([\s\S]*?\$\$;/gi;
  let m;
  while ((m = re.exec(sql))) out.push({ name: m[1], body: m[0] });
  return out;
}

function readOtherSchemaSql() {
  let text = fs.readFileSync(path.join(ROOT, 'supabase', 'schema.sql'), 'utf8');
  for (const file of fs.readdirSync(MIG_DIR)) {
    if (!file.endsWith('.sql') || file === MIG_NAME) continue;
    text += '\n' + fs.readFileSync(path.join(MIG_DIR, file), 'utf8');
  }
  return text;
}

describe('migration ordering and timestamp', () => {
  const PHASE9_MIG_NAME = '20261228_phase9_security.sql';
  const HARDENING_MIG_NAME = '20261228_phase9z_rls_hardening.sql';
  it('Phase 8 sorts before Phase 9', () => {
    const files = fs.readdirSync(MIG_DIR).filter(f => f.endsWith('.sql')).sort();
    assert.ok(files.indexOf(MIG_NAME) < files.indexOf(PHASE9_MIG_NAME), 'Phase 8 must sort before Phase 9');
  });

  it('Phase 9 hardening sorts before the base-insert hardening migration', () => {
    const files = fs.readdirSync(MIG_DIR).filter(f => f.endsWith('.sql')).sort();
    assert.ok(files.indexOf(PHASE9_MIG_NAME) < files.indexOf(HARDENING_MIG_NAME), 'Phase 9 must sort before its hardening');
    assert.ok(files.indexOf(HARDENING_MIG_NAME) < files.indexOf('20261229_phase10_base_insert_hardening.sql'), 'base-insert hardening must sort last');
  });

  it('does not share a timestamp prefix that could reorder earlier phases', () => {
    const prefix = MIG_NAME.slice(0, 8);
    const peers = fs.readdirSync(MIG_DIR).filter(f => f.endsWith('.sql') && f !== MIG_NAME && f.startsWith(prefix));
    assert.deepEqual(peers, []);
  });
});

describe('existing database compatibility (static)', () => {
  it('does not recreate any table that already exists in schema or other migrations', () => {
    const other = readOtherSchemaSql();
    for (const t of NEW_TABLES) {
      // admin_users is now defined once in schema.sql as the single admin source;
      // Phase 8 keeps a compatible if-not-exists guard.
      if (t === 'admin_users') continue;
      const re = new RegExp('create\\s+table\\s+if\\s+not\\s+exists\\s+public\\.' + t + '\\b', 'i');
      assert.equal(re.test(other), false, 'table already defined elsewhere: ' + t);
    }
    const schema = fs.readFileSync(path.join(ROOT, 'supabase', 'schema.sql'), 'utf8');
    assert.match(schema, /create\s+table\s+if\s+not\s+exists\s+public\.admin_users\s*\(/i, 'schema.sql defines admin_users');
  });

  it('only alters its own new tables (no Phase 1-7 table changes)', () => {
    const targets = [...sql.matchAll(/alter\s+table\s+(?:only\s+)?([a-z0-9_]+)\.([a-z0-9_]+)/gi)]
      .map(m => (m[1] + '.' + m[2]).toLowerCase());
    assert.ok(targets.length >= NEW_TABLES.length);
    for (const target of targets) {
      const [schema, table] = target.split('.');
      assert.equal(schema, 'public', 'unexpected alter target ' + target);
      assert.ok(NEW_TABLES.includes(table), 'unexpected alter of existing table ' + target);
    }
  });

  it('does not add or drop columns on existing tables', () => {
    assert.equal(/alter\s+table[^;]*\b(add|drop)\s+column/i.test(sql), false);
    assert.equal(/alter\s+table[^;]*\brename\b/i.test(sql), false);
  });

  it('does not drop tables, functions, schemas, truncate, or delete data', () => {
    assert.equal(/drop\s+table/i.test(sql), false);
    assert.equal(/drop\s+function/i.test(sql), false);
    assert.equal(/drop\s+schema/i.test(sql), false);
    assert.equal(/truncate\s+/i.test(sql), false);
    assert.equal(/delete\s+from/i.test(sql), false);
  });

  it('does not replace or alter the existing admin helper public.is_admin()', () => {
    assert.equal(/create\s+or\s+replace\s+function\s+public\.is_admin\s*\(/i.test(sql), false);
    assert.equal(/alter\s+function\s+public\.is_admin\b/i.test(sql), false);
    assert.equal(/drop\s+function\s+if\s+exists\s+public\.is_admin\b/i.test(sql), false);
  });

  it('only writes rows into its own tables or the new Storage bucket row', () => {
    const allowed = new Set(NEW_TABLES.map(t => 'public.' + t));
    allowed.add('storage.buckets');
    const writes = [...sql.matchAll(/\b(?:insert\s+into|update|delete\s+from)\s+([a-z0-9_]+)\.([a-z0-9_]+)/gi)]
      .map(m => (m[1] + '.' + m[2]).toLowerCase());
    assert.ok(writes.length > 0);
    for (const target of writes) {
      assert.ok(allowed.has(target), 'unexpected write target ' + target);
    }
  });

  it('creates policies only on its new tables, storage.objects, or realtime.messages', () => {
    const policies = [...sql.matchAll(/create\s+policy\s+"[^"]+"\s+on\s+([a-z0-9_]+)\.([a-z0-9_]+)/gi)]
      .map(m => ({ schema: m[1].toLowerCase(), table: m[2].toLowerCase() }));
    assert.ok(policies.length >= 17);
    for (const p of policies) {
      if (p.schema === 'public') assert.ok(NEW_TABLES.includes(p.table), 'unexpected policy on public.' + p.table);
      else assert.ok(
        (p.schema === 'storage' && p.table === 'objects') || (p.schema === 'realtime' && p.table === 'messages'),
        'unexpected policy target ' + p.schema + '.' + p.table
      );
    }
  });

  it('drops only its own named storage and realtime policies', () => {
    const drops = [...sql.matchAll(/drop\s+policy\s+if\s+exists\s+"([^"]+)"\s+on\s+([a-z0-9_]+)\.([a-z0-9_]+)/gi)];
    const allowedStorage = new Set(['chat attachments upload', 'chat attachments delete', 'chat attachments update', 'chat attachments read']);
    const allowedRealtime = new Set(['chat realtime receive', 'chat realtime send']);
    for (const m of drops) {
      const name = m[1];
      const target = m[2].toLowerCase() + '.' + m[3].toLowerCase();
      if (target === 'storage.objects') assert.ok(allowedStorage.has(name), 'unexpected storage policy drop ' + name);
      else if (target === 'realtime.messages') assert.ok(allowedRealtime.has(name), 'unexpected realtime policy drop ' + name);
      else if (target.startsWith('public.')) assert.ok(NEW_TABLES.includes(m[3].toLowerCase()), 'unexpected public policy drop ' + target);
      else assert.fail('unexpected drop policy target ' + target);
    }
  });
});

describe('SECURITY DEFINER and RPC safety (static)', () => {
  const expectedFunctions = [
    'conv_is_member', 'ticket_access', 'chat_attachment_allowed', 'chat_channel_allowed',
    'comm_start_conversation', 'support_create_ticket', 'support_rpc_attach_first_message',
    'comm_rpc_mark_delivered', 'comm_rpc_mark_read', 'comm_rpc_delete_message',
    'comm_rpc_report_conversation', 'comm_admin_resolve_report', 'support_rpc_update_ticket',
    'messages_before_insert', 'messages_after_insert', 'support_messages_before_insert',
    'support_messages_after_insert', 'support_tickets_before_update', 'support_tickets_after_update'
  ];

  it('defines every Phase 8 function as SECURITY DEFINER with a fixed search_path', () => {
    const blocks = functionBlocks();
    const names = blocks.map(b => b.name);
    for (const name of expectedFunctions) assert.ok(names.includes(name), 'missing function ' + name);
    for (const f of blocks) {
      assert.match(f.body, /security\s+definer/i, f.name);
      assert.match(f.body, /set\s+search_path\s*=\s*public/i, f.name);
    }
  });

  it('does not build dynamic SQL inside any function body', () => {
    for (const f of functionBlocks()) {
      assert.equal(/\bexecute\b/i.test(f.body), false, 'dynamic SQL in ' + f.name);
    }
  });

  it('admin-only RPCs reject non-admin callers first', () => {
    for (const name of ['comm_admin_resolve_report', 'support_rpc_update_ticket']) {
      const f = functionBlocks().find(b => b.name === name);
      assert.match(f.body, /if\s+not\s+public\.is_admin\(\)\s+then\s+raise\s+exception/i, name);
    }
  });

  it('member RPCs verify membership or sender ownership before changing rows', () => {
    const get = n => functionBlocks().find(b => b.name === n).body;
    assert.match(get('comm_rpc_mark_delivered'), /not public\.conv_is_member\(p_conversation\)/i);
    assert.match(get('comm_rpc_mark_read'), /not public\.conv_is_member\(p_conversation\)/i);
    assert.match(get('comm_rpc_report_conversation'), /not public\.conv_is_member\(p_conversation\)/i);
    assert.match(get('comm_rpc_delete_message'), /v_me\s*<>\s*lower\(v_m\.sender_email\)\s+and\s+not\s+public\.is_admin\(\)/i);
    assert.match(get('support_rpc_attach_first_message'), /v_me\s*<>\s*lower\(v_t\.customer_email\)/i);
  });

  it('keeps the same two admin emails in admin_users and no hardcoded list in backend or messaging frontend', () => {
    const expected = ['lemuelbenjamin.malate@gmail.com', 'lemuebenjamin.malate@gmail.com'];
    const extract = text => [...new Set([...text.matchAll(/[a-z0-9.+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi)].map(m => m[0].toLowerCase()))].sort();
    const schema = fs.readFileSync(path.join(ROOT, 'supabase', 'schema.sql'), 'utf8');
    const seed = /insert\s+into\s+public\.admin_users\s*\(\s*email\s*\)\s*values\s*\(([\s\S]*?)\)\s*on\s+conflict/i.exec(schema);
    assert.ok(seed, 'admin_users seed in schema.sql');
    assert.deepEqual(extract(seed[1]), expected.slice().sort());
    // is_admin() must read public.admin_users and contain no email literal.
    const isAdminFn = /create\s+or\s+replace\s+function\s+public\.is_admin\(\)[\s\S]*?\$\$;/i.exec(schema);
    assert.ok(isAdminFn, 'public.is_admin() definition');
    assert.match(isAdminFn[0], /from\s+public\.admin_users/i);
    assert.deepEqual(extract(isAdminFn[0]), []);
    // No trigger or function may inline an admin list: both guards read
    // public.admin_users, so any email literal outside the insert values is a
    // second admin source and must fail.
    const inline = [...sql.matchAll(/[a-z0-9.+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi)]
      .map(m => m[0].toLowerCase());
    const allowed = [...expected].sort();
    assert.deepEqual([...inline].sort(), allowed, 'email literals in the migration must be the two admin rows only');
    // Hardening migration: exactly the same two admin rows, and is_admin() reads admin_users.
    const hardening = fs.readFileSync(path.join(MIG_DIR, '20261228_phase9z_rls_hardening.sql'), 'utf8');
    assert.deepEqual(extract(hardening), allowed);
    assert.match(hardening, /create\s+or\s+replace\s+function\s+public\.is_admin\(\)[\s\S]*?from\s+public\.admin_users/i);
    // Backend and messaging frontend must not carry an admin email list any more.
    const backend = fs.readFileSync(path.join(ROOT, 'chat-backend.js'), 'utf8');
    assert.equal(/const\s+ADMIN_EMAILS\s*=/i.test(backend), false, 'chat-backend.js must not hardcode admin emails');
    assert.match(backend, /rpc\/is_admin_email/);
    assert.deepEqual(extract(backend), [], 'chat-backend.js must not contain email literals');
    const msgFront = fs.readFileSync(path.join(ROOT, 'messages.js'), 'utf8');
    assert.equal(/const\s+ADMIN_EMAILS\s*=/i.test(msgFront), false, 'messages.js must not hardcode admin emails');
    assert.deepEqual(extract(msgFront), [], 'messages.js must not contain email literals');
  });

  it('documents the service-role support message trigger limitation instead of trusting sender_role', () => {
    const fn = functionBlocks().find(b => b.name === 'support_messages_before_insert').body;
    assert.match(fn, /coalesce\(auth\.role\(\),\s*''\)\s*=\s*'service_role'/i);
    assert.match(fn, /new\.sender_role\s*:=\s*case\s+when\s+public\.is_admin\(\)\s+then\s+'admin'\s+else\s+'customer'/i);
    // Two independent gates inside the internal-note branch: live is_admin(),
    // then the admin_users membership for the sender email.
    assert.match(fn, /if\s+coalesce\(new\.is_internal,\s*false\)\s+then\s*\n\s*-- First gate/i);
    assert.match(fn, /if\s+not\s+public\.is_admin\(\)\s+then\s+raise\s+exception\s+'Only admins can add internal notes\.'/i);
    assert.match(fn, /if\s+not\s+public\.is_admin_email\(new\.sender_email\)\s+then/i);
    const backend = fs.readFileSync(path.join(ROOT, 'chat-backend.js'), 'utf8');
    assert.equal(/rest\/v1\/support_messages|\/api\/chat\/support/.test(backend), false, 'backend must not write support messages');
  });

  it('publishes only the six intended tables with an idempotent publication guard', () => {
    const m = /foreach\s+t\s+in\s+array\s+array\[([^\]]+)\]\s+loop/i.exec(sql);
    assert.ok(m, 'publication loop');
    const names = [...m[1].matchAll(/'([a-z_]+)'/g)].map(x => x[1]).sort();
    assert.deepEqual(names, PUBLICATION_TABLES.slice().sort());
    assert.match(sql, /if\s+not\s+exists\s*\(\s*select\s+1\s+from\s+pg_publication\s+where\s+pubname\s*=\s*'supabase_realtime'/i);
    assert.match(sql, /if\s+not\s+exists\s*\(\s*select\s+1\s+from\s+pg_publication_tables/i);
  });
});
