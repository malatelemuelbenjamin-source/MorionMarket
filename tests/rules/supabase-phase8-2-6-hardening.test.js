// Phase 8.2.6 static hardening checks for the Phase 8 Supabase messaging migration.
// Focus: admin identity (single source), service-role support inserts, internal
// note double gate, attachment-only guards, trigger-function revocation,
// message_reports retention (no client delete path) and the assignment guard.
// Reads SQL/docs only. Does NOT touch a live database and does NOT prove live
// RLS, Realtime or Storage behavior.
'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const MIG_NAME = '20261227_phase8_messaging.sql';
const sql = fs.readFileSync(path.join(ROOT, 'supabase', 'migrations', MIG_NAME), 'utf8');

const ADMIN_EMAILS = ['lemuelbenjamin.malate@gmail.com', 'lemuebenjamin.malate@gmail.com'];
const EXISTING_ADMIN_EMAILS = ADMIN_EMAILS.slice().sort();

function functionBody(name) {
  // Header through the closing $$; (dollar sign is charCode(36)).
  const dollar = String.fromCharCode(36);
  const start = sql.toLowerCase().indexOf('create or replace function public.' + name.toLowerCase() + '(');
  if (start < 0) return '';
  const end = sql.indexOf(dollar + dollar + ';', start);
  if (end < 0) return sql.slice(start);
  return sql.slice(start, end + 4);
}

function functionBlocks() {
  // Every "create or replace function public.<name>(" definition up to the next "$$;".
  const dollar = String.fromCharCode(36);
  const out = [];
  let searchFrom = 0;
  while (true) {
    const start = sql.toLowerCase().indexOf('create or replace function public.', searchFrom);
    if (start < 0) break;
    const open = sql.indexOf('(', start);
    const close = sql.indexOf(')', open);
    const prefix = 'create or replace function public.'.length;
    const name = sql.slice(start + prefix, open).trim();
    const bodyEnd = sql.indexOf(dollar + dollar + ';', close);
    const end = bodyEnd < 0 ? sql.length : bodyEnd + 4;
    out.push({ name, body: sql.slice(start, end) });
    searchFrom = end;
  }
  return out;
}

function policyBlock(name) {
  const m = new RegExp('create\\s+policy\\s+"' + name + '"[\\s\\S]*?;', 'i').exec(sql);
  return m ? m[0] : '';
}

function extractEmails(text) {
  return [...new Set([...text.matchAll(/[a-z0-9.+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi)].map(m => m[0].toLowerCase()))].sort();
}

describe('8.2.6 admin identity (single source)', () => {
  it('creates one admin_users table with the two authorized accounts and no new ones', () => {
    const table = /create\s+table\s+if\s+not\s+exists\s+public\.admin_users\s*\([^)]*\)/i.exec(sql);
    assert.ok(table, 'admin_users table');
    assert.match(table[0], /email\s+text\s+primary\s+key/i);
    const insert = /insert\s+into\s+public\.admin_users\s*\(\s*email\s*\)\s*values\s*\(([\s\S]*?)\)\s*on\s+conflict/i.exec(sql);
    assert.ok(insert, 'admin_users insert');
    assert.deepEqual(extractEmails(insert[1]), EXISTING_ADMIN_EMAILS);
    assert.equal(extractEmails(insert[1]).length, 2);
  });

  it('defines one is_admin_email helper that is read-only, security definer and search_path locked', () => {
    const blocks = functionBlocks();
    const matches = blocks.filter(b => b.name === 'is_admin_email');
    assert.equal(matches.length, 1, 'is_admin_email must be defined exactly once');
    const fn = matches[0].body;
    assert.ok(fn.length > 100, 'helper body must include the plpgsql/sql body');
    assert.match(fn, /language\s+sql\s+stable\s+security\s+definer\s+set\s+search_path\s*=\s*public/i);
    assert.match(fn, /returns\s+boolean/i, 'helper must be scalar');
    assert.match(fn, /select\s+exists\s*\(\s*select\s+1/i);
    assert.match(fn, /where\s+lower\(email\)\s*=\s*lower\(coalesce\(p_email, ''\)\)/i);
    assert.match(fn, /lower\(email\)\s*=\s*lower\(coalesce\(p_email, ''\)\)/i);
  });

  it('uses admin_users in the notification loop and the assignment guard, not inline arrays', () => {
    assert.equal(/unnest\s*\(\s*array\s*\[/i.test(sql), false, 'inline admin array must be gone');
    const after = sql.slice(sql.indexOf('support_messages_after_insert'));
    assert.match(after, /for\s+v_admin_email\s+in\s+select\s+email\s+from\s+public\.admin_users\s+loop/i);
    const guard = functionBody('support_tickets_before_update');
    assert.match(guard, /select\s+1\s+from\s+public\.admin_users\s+where\s+lower\(email\)\s*=\s*lower\(new\.assigned_to\)/i);
  });

  it('does not add or replace any other admin source', () => {
    assert.equal(/create\s+or\s+replace\s+function\s+public\.is_admin\s*\(/i.test(sql), false);
    assert.equal(/alter\s+function\s+public\.is_admin\b/i.test(sql), false);
    // The two inline copies of the admin lists that used to exist must be gone.
    const inline = [...sql.matchAll(/[a-z0-9.+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi)]
      .filter(m => m.index > sql.indexOf('2c) SUPPORT MESSAGE TRIGGER') && m.index < sql.indexOf('11) REALTIME'))
      .map(m => m[0].toLowerCase());
    // Only the two insert values above are expected before 2c.
    const before2c = sql.slice(0, sql.indexOf('2c) SUPPORT MESSAGE TRIGGER'));
    assert.deepEqual(extractEmails(before2c.slice(before2c.indexOf('insert into public.admin_users'))), EXISTING_ADMIN_EMAILS);
    assert.deepEqual(inline, []);
  });

  it('revokes and grants the new helper privileges without widening public/anon', () => {
    assert.match(sql, /revoke all on function public\.is_admin_email\(text\) from public, anon;/i);
    assert.match(sql, /grant execute on function public\.is_admin_email\(text\) to authenticated, service_role;/i);
    assert.match(sql, /revoke all on public\.admin_users from public;/i);
    assert.match(sql, /revoke all on public\.admin_users from anon;/i);
    assert.match(sql, /revoke all on public\.admin_users from authenticated;/i);
    assert.match(sql, /revoke all on public\.admin_users from service_role;/i);
  });
});

describe('8.2.6 support insert authorization (service role and internal notes)', () => {
  const fn = functionBody('support_messages_before_insert');

  it('rejects service_role support inserts before any sender handling', () => {
    assert.match(fn, /coalesce\(auth\.role\(\),\s*''\)\s*=\s*'service_role'/i);
    assert.match(fn, /raise\s+exception\s+'Service-role support message inserts are disabled\.'/i);
    // The rejection must come before the sender assignment and before any write.
    const rejectAt = fn.search(/Service-role support message inserts are disabled/);
    assert.ok(rejectAt > -1);
    assert.ok(rejectAt < fn.search(/new\.sender_email\s*:=\s*v_me/), 'rejection must precede sender assignment');
    const write = fn.search(/insert\s+into\s+public\.support_messages/);
    assert.ok(write < 0 || rejectAt < write, 'rejection must precede any insert');
  });

  it('forces is_internal off for non-admins and recomputes sender_role from identity', () => {
    assert.match(fn, /if not v_admin then\s+new\.is_internal\s*:=\s*false;/i);
    assert.match(fn, /new\.sender_role\s*:=\s*case\s+when\s+public\.is_admin\(\)\s+then\s+'admin'\s+else\s+'customer'\s+end/i);
    assert.match(fn, /The role is recomputed from the authenticated identity/i);
  });

  it('blocks internal notes with two independent gates', () => {
    assert.match(fn, /if coalesce\(new\.is_internal,\s*false\)\s+then\s+-- First gate/i);
    assert.match(fn, /if\s+not\s+public\.is_admin\(\)\s+then\s+raise\s+exception\s+'Only admins can add internal notes\.'/i);
    assert.match(fn, /if\s+not\s+public\.is_admin_email\(new\.sender_email\)\s+then\s+raise\s+exception\s+'Only admins can add internal notes\.'/i);
    const first = fn.search(/First gate/);
    const second = fn.search(/Second gate/);
    assert.ok(first > -1 && second > first, 'second gate must be inside/after the first');
    // The combined single-line form must not be used.
    assert.equal(/if coalesce\(new\.is_internal,\s*false\) and not public\.is_admin\(\)/i.test(fn), false);
  });

  it('blocks attachments on internal notes and keeps the 4 MB / type rules', () => {
    assert.match(fn, /Internal notes cannot include attachments/i);
    assert.match(fn, /4194304/);
    assert.match(fn, /Attachment type not allowed/i);
  });

  it('has a before-update trigger that freezes internal flag, sender, created_at and links', () => {
    const upd = functionBody('support_messages_before_update');
    assert.match(upd, /is_internal is distinct from old\.is_internal/);
    assert.match(upd, /lower\(new\.sender_email\) is distinct from lower\(old\.sender_email\)/);
    assert.match(upd, /new\.ticket_id <> old\.ticket_id or new\.client_id <> old\.client_id/);
    assert.match(upd, /new\.created_at is distinct from old\.created_at/);
    assert.match(sql, /create\s+trigger\s+support_messages_before_update_trg\s+before\s+update\s+on\s+public\.support_messages/i);
  });

  it('never grants execute on trigger functions to client roles', () => {
    for (const fnName of ['support_messages_before_insert', 'support_messages_before_update', 'messages_before_insert', 'messages_after_insert', 'support_messages_after_insert', 'support_tickets_before_update', 'support_tickets_after_update']) {
      assert.match(sql, new RegExp('revoke all on function public\\.' + fnName + '\\(\\) from public, anon, authenticated', 'i'), fnName);
      // No grant execute on trigger functions.
      assert.equal(/grant\s+execute\s+on\s+function\s+public\.' + fnName + '\s*\(/i.test(sql), false, 'grant ' + fnName);
    }
  });
});

describe('8.2.6 support ticket assignment guard', () => {
  it('checks the assignee against admin_users before any field reset', () => {
    const fn = functionBody('support_tickets_before_update');
    const guard = fn.search(/Support tickets can only be assigned to an admin account/);
    const reset = fn.search(/new\.customer_email\s*:=\s*old\.customer_email/);
    assert.ok(guard > -1 && reset > -1 && guard < reset, 'guard must run first');
    assert.match(fn, /if new\.assigned_to is distinct from old\.assigned_to\s+then\s+new\.assigned_to\s*:=\s*lower\(btrim\(coalesce\(new\.assigned_to, ''\)\)\)/i);
  });

  it('still blocks assignment to an address that is not in admin_users', () => {
    const fn = functionBody('support_tickets_before_update');
    assert.match(fn, /not\s+exists\s*\(\s*select\s+1\s+from\s+public\.admin_users\s+where\s+lower\(email\)\s*=\s*lower\(new\.assigned_to\)/i);
  });

  it('locks immutable ticket fields and keeps closed_at behavior', () => {
    const fn = functionBody('support_tickets_before_update');
    for (const field of ['new\.customer_email', 'new\.customer_name', 'new\.ref', 'new\.category', 'new\.subject', 'new\.description', 'new\.created_at']) {
      assert.match(fn, new RegExp('\\b' + field + '\\s*:=\\s*old\\.'), field);
    }
    assert.match(fn, /new\.closed_at\s*:=\s*case\s+when\s+new\.status in \('resolved',\s*'closed'\)/i);
  });
});

describe('8.2.6 message_reports retention and privileges', () => {
  it('has no client delete policy and no delete RPC for reports', () => {
    assert.equal(/create\s+policy[^;]*on\s+public\.message_reports\s+for\s+delete/i.test(sql), false);
    assert.equal(/delete\s+from\s+public\.message_reports/i.test(sql), false);
    const names = functionBlocks().map(b => b.name);
    // The only resolve function must not delete; no RPC targets message_reports for removal.
    const resolve = functionBody('comm_admin_resolve_report');
    assert.equal(/delete\s+from/i.test(resolve), false);
    assert.equal(/delete\s+from/i.test(sql), false, 'no statement may delete report rows');
  });

  it('allows admin update only, through an RPC that writes audit rows', () => {
    const upd = policyBlock('message reports admin update');
    assert.match(upd, /using\s*\(public\.is_admin\(\)\)/i);
    assert.match(upd, /with check\s*\(public\.is_admin\(\)\)/i);
    const resolve = functionBody('comm_admin_resolve_report');
    assert.match(resolve, /if\s+not\s+public\.is_admin\(\)\s+then\s+raise\s+exception\s+'Owner access only\.'/i);
    assert.match(resolve, /insert\s+into\s+public\.comm_audit_logs/i);
    assert.match(resolve, /resolved_by\s*=\s*case/i);
  });

  it('documents that retention purge is service-role only and archive-first', () => {
    assert.match(sql, /no\s+client\s+delete\s+policy/i);
    assert.match(sql, /service\s+role/i);
    assert.match(sql, /archive/i);
  });

  it('does not add table-level GRANT ALL to the new tables', () => {
    assert.equal(/grant\s+all\s+on\s+public\.\w+\s+to\s+public/i.test(sql), false);
    assert.equal(/grant\s+all\s+on\s+public\.\w+\s+to\s+authenticated/i.test(sql), false);
    assert.equal(/grant\s+all\s+on\s+public\.\w+\s+to\s+service_role/i.test(sql), false);
  });
});

describe('8.2.6 privilege review summary', () => {
  it('grants no table privileges beyond what the RLS policies need', () => {
    const grants = [...sql.matchAll(/grant\s+(?:all|select|insert|update|delete)\s+on\s+public\.([a-z0-9_]+)\s+to\s+([a-z_]+)/gi)]
      .map(m => m[1].toLowerCase() + ':' + m[2].toLowerCase());
    // The migration grants EXECUTE on functions, not tables. Any table grant here
    // would be a broad shortcut and is not part of the contract.
    assert.deepEqual(grants, [], 'no table-level GRANTs allowed in the migration');
  });

  it('every SECURITY DEFINER function in the file is in the expected set', () => {
    const allowed = new Set([
      'conv_is_member', 'ticket_access', 'chat_attachment_allowed', 'chat_channel_allowed',
      'comm_start_conversation', 'support_create_ticket', 'support_rpc_attach_first_message',
      'comm_rpc_mark_delivered', 'comm_rpc_mark_read', 'comm_rpc_delete_message',
      'comm_rpc_report_conversation', 'comm_admin_resolve_report', 'support_rpc_update_ticket',
      'is_admin_email',
      'messages_before_insert', 'messages_after_insert', 'support_messages_before_insert',
      'support_messages_after_insert', 'support_messages_before_update',
      'support_tickets_before_update', 'support_tickets_after_update'
    ]);
    const blocks = functionBlocks();
    for (const b of blocks) {
      assert.match(b.body, /security\s+definer/i, b.name);
      assert.match(b.body, /set\s+search_path\s*=\s*public/i, b.name);
      assert.ok(allowed.has(b.name), 'unexpected function ' + b.name);
    }
  });

  it('keeps exactly one admin_users table and one is_admin_email definition in the file', () => {
    assert.equal((sql.match(/create\s+table\s+if\s+not\s+exists\s+public\.admin_users/gi) || []).length, 1);
    assert.equal((sql.match(/create\s+or\s+replace\s+function\s+public\.is_admin_email/gi) || []).length, 1);
    assert.equal((sql.match(/insert\s+into\s+public\.admin_users\s*\(/gi) || []).length, 1);
  });
});