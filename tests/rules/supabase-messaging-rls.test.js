// Phase 8.2.3 static security tests for the Supabase messaging migration.
// These tests read the SQL file only. They do NOT touch a live database and do NOT
// prove live RLS behavior. Live verification is a separate owner-approved step.
'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SQL_PATH = path.join(__dirname, '..', '..', 'supabase', 'migrations', '20261227_phase8_messaging.sql');
const sql = fs.readFileSync(SQL_PATH, 'utf8');

function hasTable(name) { return new RegExp('create\\s+table\\s+if\\s+not\\s+exists\\s+public\\.' + name + '\\b', 'i').test(sql); }
function hasRls(name) { return new RegExp('alter\\s+table\\s+public\\.' + name + '\\s+enable\\s+row\\s+level\\s+security', 'i').test(sql); }
function policyBlock(name) {
  const m = new RegExp('create\\s+policy\\s+"' + name + '"[\\s\\S]*?;', 'i').exec(sql);
  return m ? m[0] : '';
}
function functionBody(name) {
  const m = new RegExp('create\\s+or\\s+replace\\s+function\\s+public\\.' + name + '\\s*\\([\\s\\S]*?\\$\\$;', 'i').exec(sql);
  return m ? m[0] : '';
}

const TABLES = ['conversations', 'messages', 'support_tickets', 'support_messages', 'message_reports', 'communication_notifications', 'comm_audit_logs'];

describe('Supabase schema: additive tables with RLS', () => {
  for (const t of TABLES) {
    it('defines ' + t + ' with row level security enabled', () => {
      assert.equal(hasTable(t), true, 'table ' + t);
      assert.equal(hasRls(t), true, 'rls ' + t);
    });
  }

  it('uses create table if not exists and never drops or recreates Phase 1-7 tables', () => {
    assert.equal(/drop\s+table/i.test(sql), false);
    assert.equal(/truncate\s+/i.test(sql), false);
    assert.equal(/delete\s+from/i.test(sql), false);
  });
});

describe('conversation and message privacy', () => {
  it('conversation read policy is limited to members and admins via conv_is_member', () => {
    const p = policyBlock('conversations member read');
    assert.match(p, /for select/i);
    assert.match(p, /conv_is_member\(id\)/i);
  });

  it('messages are readable and insertable only by conversation members', () => {
    const read = policyBlock('messages member read');
    const ins = policyBlock('messages member insert');
    assert.match(read, /conv_is_member\(conversation_id\)/i);
    assert.match(ins, /conv_is_member\(conversation_id\)/i);
    assert.match(ins, /lower\(sender_email\)\s*=\s*lower\(coalesce\(auth\.jwt\(\)\s*->>\s*'email'/i);
  });

  it('messages have no client update or delete policy; ownership changes use RPCs', () => {
    assert.equal(/create\s+policy[^;]*on\s+public\.messages\s+for\s+(update|delete)/i.test(sql), false);
    const del = functionBody('comm_rpc_delete_message');
    assert.match(del, /v_me\s*<>\s*lower\(v_m\.sender_email\)\s*and\s+not\s+public\.is_admin\(\)/i);
    const read = functionBody('comm_rpc_mark_read');
    assert.match(read, /conv_is_member\(p_conversation\)/i);
    assert.match(read, /lower\(sender_email\)\s*<>\s*v_me/i);
  });

  it('message insert trigger enforces membership, sender identity, body length and 4 MB attachments', () => {
    const fn = functionBody('messages_before_insert');
    assert.match(fn, /v_me\s*<>\s*lower\(v_c\.customer_email\)\s*and\s+v_me\s*<>\s*v_owner\s+and\s+not\s+public\.is_admin\(\)/i);
    assert.match(fn, /new\.sender_email\s*:=\s*v_me/i);
    assert.match(fn, /4000/);
    assert.match(fn, /4194304/);
    assert.match(fn, /attachment_path not like 'conv\/'/i);
    assert.match(fn, /You are sending messages too fast/i);
  });

  it('conv_is_member includes customer, store owner and admin only', () => {
    const fn = functionBody('conv_is_member');
    assert.match(fn, /lower\(c\.customer_email\)\s*=\s*lower\(coalesce\(auth\.jwt\(\)\s*->>\s*'email'/i);
    assert.match(fn, /lower\(coalesce\(s\.owner_email/i);
    assert.match(fn, /public\.is_admin\(\)/i);
  });
});

describe('support tickets, internal notes and reports', () => {
  it('customers read only their own tickets; admins read and update all', () => {
    const read = policyBlock('support tickets read');
    assert.match(read, /lower\(customer_email\)\s*=\s*lower\(coalesce\(auth\.jwt\(\)\s*->>\s*'email'/i);
    assert.match(read, /public\.is_admin\(\)/i);
    const upd = policyBlock('support tickets admin update');
    assert.match(upd, /using\s*\(public\.is_admin\(\)\)/i);
    assert.equal(/create\s+policy[^;]*on\s+public\.support_tickets\s+for\s+insert/i.test(sql), false);
  });

  it('support messages hide internal notes from customers with RLS', () => {
    const read = policyBlock('support messages read');
    assert.match(read, /ticket_access\(ticket_id\)/i);
    assert.match(read, /public\.is_admin\(\)\s+or\s+not\s+is_internal/i);
    const ins = policyBlock('support messages insert');
    assert.match(ins, /ticket_access\(ticket_id\)/i);
    assert.match(ins, /lower\(sender_email\)\s*=\s*lower\(coalesce\(auth\.jwt\(\)\s*->>\s*'email'/i);
  });

  it('trigger forces internal notes to admins only and blocks attachments on internal notes', () => {
    const fn = functionBody('support_messages_before_insert');
    // Two independent gates in the internal-note branch: live is_admin(), then
    // admin_users membership for the sender email.
    assert.match(fn, /if\s+coalesce\(new\.is_internal,\s*false\)\s+then\s*\n\s*-- First gate/i);
    assert.match(fn, /if\s+not\s+public\.is_admin\(\)\s+then\s+raise\s+exception\s+'Only admins can add internal notes\.'/i);
    assert.match(fn, /if\s+not\s+public\.is_admin_email\(new\.sender_email\)\s+then\s+raise\s+exception/i);
    assert.match(fn, /Internal notes cannot include attachments/i);
    assert.match(fn, /if not v_admin then\s+new\.is_internal\s*:=\s*false;/i);
    assert.match(fn, /4194304/);
    assert.match(fn, /support\/'/i);
  });

  it('reports are visible only to the reporter and admins; only admins resolve them', () => {
    const read = policyBlock('message reports read');
    assert.match(read, /lower\(reporter_email\)\s*=\s*lower\(coalesce\(auth\.jwt\(\)\s*->>\s*'email'/i);
    assert.match(read, /public\.is_admin\(\)/i);
    const upd = policyBlock('message reports admin update');
    assert.match(upd, /using\s*\(public\.is_admin\(\)\)/i);
    assert.equal(/create\s+policy[^;]*on\s+public\.message_reports\s+for\s+insert/i.test(sql), false);
    const resolve = functionBody('comm_admin_resolve_report');
    assert.match(resolve, /if not public\.is_admin\(\) then raise exception 'Owner access only\.'/i);
  });

  it('notifications are readable and updatable only by the recipient or an admin', () => {
    const read = policyBlock('communication notifications read');
    assert.match(read, /lower\(recipient_email\)\s*=\s*lower\(coalesce\(auth\.jwt\(\)\s*->>\s*'email'/i);
    assert.match(read, /public\.is_admin\(\)/i);
    assert.equal(/create\s+policy[^;]*on\s+public\.communication_notifications\s+for\s+insert/i.test(sql), false);
  });

  it('audit logs are admin-only', () => {
    const read = policyBlock('comm audit admin read');
    const ins = policyBlock('comm audit admin insert');
    assert.match(read, /public\.is_admin\(\)/i);
    assert.match(ins, /public\.is_admin\(\)/i);
  });
});

describe('attachment storage and upload rules', () => {
  it('creates a private 4 MB bucket with strict allowed MIME types', () => {
    assert.match(sql, /values \('chat-attachments', 'chat-attachments', false, 4194304,/);
    assert.match(sql, /'image\/jpeg', 'image\/png', 'image\/webp', 'image\/gif', 'application\/pdf', 'text\/plain'/);
    assert.equal(/5242880|max 5 MB/i.test(sql), false);
  });

  it('has no browser insert, update or delete policy on chat attachments', () => {
    assert.equal(/create\s+policy[^;]*chat attachments (upload|delete|update)/i.test(sql), false);
    assert.match(sql, /drop policy if exists "chat attachments upload" on storage\.objects;/);
    assert.match(sql, /drop policy if exists "chat attachments delete" on storage\.objects;/);
    const read = policyBlock('chat attachments read');
    assert.match(read, /bucket_id = 'chat-attachments' and public\.chat_attachment_allowed\(name\)/i);
  });

  it('chat_attachment_allowed checks conv membership and ticket access for the folder id', () => {
    const fn = functionBody('chat_attachment_allowed');
    assert.match(fn, /parts\[1\] = 'conv'[\s\S]*conv_is_member\(parts\[2\]::uuid\)/i);
    assert.match(fn, /parts\[1\] = 'support'[\s\S]*ticket_access\(parts\[2\]::uuid\)/i);
  });

  it('attachment RPC paths are bound to the ticket and 4 MB limit', () => {
    const fn = functionBody('support_rpc_attach_first_message');
    assert.match(fn, /p_path not like 'support\/' \|\| p_ticket::text/i);
    assert.match(fn, /4194304/);
    assert.match(fn, /v_me <> lower\(v_t\.customer_email\)/i);
  });
});

describe('function permissions', () => {
  const fns = ['conv_is_member', 'ticket_access', 'chat_attachment_allowed', 'comm_start_conversation',
    'support_create_ticket', 'comm_rpc_mark_delivered', 'comm_rpc_mark_read', 'comm_rpc_delete_message',
    'comm_rpc_report_conversation', 'comm_admin_resolve_report', 'support_rpc_update_ticket',
    'support_rpc_attach_first_message', 'chat_channel_allowed'];
  for (const fn of fns) {
    it('revokes ' + fn + ' from public and anon and grants authenticated', () => {
      const revoke = new RegExp('revoke all on function public\\.' + fn + '\\([^)]*\\) from public, anon', 'i');
      const grant = new RegExp('grant execute on function public\\.' + fn + '\\([^)]*\\) to authenticated, service_role', 'i');
      assert.match(sql, revoke, 'revoke ' + fn);
      assert.match(sql, grant, 'grant ' + fn);
    });
  }

  it('trigger functions are not callable by clients', () => {
    for (const fn of ['messages_before_insert', 'messages_after_insert', 'support_messages_before_insert', 'support_messages_after_insert', 'support_tickets_before_update', 'support_tickets_after_update']) {
      assert.match(sql, new RegExp('revoke all on function public\\.' + fn + '\\(\\) from public, anon, authenticated', 'i'), fn);
    }
  });

  it('RPCs that change data are security definer with a fixed search_path', () => {
    const rpcs = ['comm_start_conversation', 'support_create_ticket', 'comm_rpc_mark_delivered', 'comm_rpc_mark_read', 'comm_rpc_delete_message', 'comm_rpc_report_conversation', 'comm_admin_resolve_report', 'support_rpc_update_ticket', 'support_rpc_attach_first_message'];
    for (const fn of rpcs) {
      const body = functionBody(fn);
      assert.match(body, /security definer/i, fn);
      assert.match(body, /set search_path = public/i, fn);
    }
  });
});
