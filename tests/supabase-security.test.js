// Phase 8.2.3 backend security contract tests (no live database).
// Covers server-side membership lookup, message ownership RPC, internal notes,
// report privacy and secret separation at the source level.
'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const sql = fs.readFileSync(path.join(ROOT, 'supabase', 'migrations', '20261227_phase8_messaging.sql'), 'utf8');
const backendSrc = fs.readFileSync(path.join(ROOT, 'chat-backend.js'), 'utf8');
const messagesSrc = fs.readFileSync(path.join(ROOT, 'messages.js'), 'utf8');

function fn(name) {
  const m = new RegExp('create\\s+or\\s+replace\\s+function\\s+public\\.' + name + '\\s*\\([\\s\\S]*?\\$\\$;', 'i').exec(sql);
  return m ? m[0] : '';
}
function policy(name) {
  const m = new RegExp('create\\s+policy\\s+"' + name + '"[\\s\\S]*?;', 'i').exec(sql);
  return m ? m[0] : '';
}

describe('server-side attachment authorization', () => {
  it('checks membership from Supabase rows before Storage work', () => {
    assert.match(backendSrc, /\/rest\/v1\/conversations\?id=eq\./);
    assert.match(backendSrc, /\/rest\/v1\/stores\?id=eq\./);
    assert.match(backendSrc, /seller_email:\s*sellerEmail/);
    assert.match(backendSrc, /\/rest\/v1\/support_tickets\?id=eq\./);
    const uploadStart = backendSrc.indexOf("p === '/api/chat/attachment-upload'");
    const targetCall = backendSrc.indexOf('await loadAttachmentTarget(kind, id)', uploadStart);
    const uploadCall = backendSrc.indexOf('await storageUpload(filePath', uploadStart);
    assert.ok(uploadStart > 0 && targetCall > uploadStart && uploadCall > targetCall, 'membership check runs before Storage write');
  });

  it('never returns the service role key to the browser', () => {
    const configRoute = backendSrc.slice(backendSrc.indexOf("p === '/api/chat/config'"), backendSrc.indexOf("p === '/api/chat/metrics'"));
    assert.equal(/SUPABASE_SERVICE_ROLE_KEY|service\s*:|\.service\b/.test(configRoute), false);
    assert.equal(/attachmentBucket/.test(configRoute), true);
    const healthRoute = backendSrc.slice(backendSrc.indexOf("p === '/api/chat/health'"), backendSrc.indexOf("p === '/api/chat/config'"));
    assert.equal(healthRoute.includes('SERVICE_ROLE_KEY'), false);
    assert.equal(/serviceRoleConfigured:\s*chat\.serviceRoleConfigured/.test(healthRoute), true);
  });

  it('validates file signatures before Storage and keeps uploader-only delete', () => {
    assert.match(backendSrc, /sniffAttachmentType\(buf, contentType\)/);
    assert.match(backendSrc, /parsed\.owner !== who\.email/);
    assert.match(backendSrc, /You can delete only your own attachments/);
  });
});

describe('message and report ownership', () => {
  it('message delete RPC allows only the sender or an admin and clears attachment fields', () => {
    const f = fn('comm_rpc_delete_message');
    assert.match(f, /if v_me <> lower\(v_m\.sender_email\) and not public\.is_admin\(\) then/i);
    assert.match(f, /set body = '', attachment_path = '', attachment_name = '', attachment_type = '', attachment_size = 0,/i);
    assert.match(f, /deleted_at = now\(\)/i);
  });

  it('report RPC requires membership, limits daily reports and stores reporter from JWT', () => {
    const f = fn('comm_rpc_report_conversation');
    assert.match(f, /not public\.conv_is_member\(p_conversation\)/i);
    assert.match(f, /insert into public\.message_reports \(reporter_email/i);
    assert.match(f, /values \(v_me, p_conversation, p_message, v_reason, v_details\)/i);
    assert.match(f, /v_recent >= 10/);
  });

  it('report policies keep reports private to the reporter and admins', () => {
    assert.match(policy('message reports read'), /lower\(reporter_email\).*public\.is_admin\(\)/is);
    assert.match(policy('message reports admin update'), /public\.is_admin\(\)/);
    assert.equal(/create\s+policy[^;]*on\s+public\.message_reports\s+for\s+insert/i.test(sql), false);
  });

  it('support ticket trigger prevents customers from marking notes internal or adding attachments to them', () => {
    const f = fn('support_messages_before_insert');
    // Two independent gates: live is_admin() first, then admin_users membership.
    assert.match(f, /if\s+coalesce\(new\.is_internal,\s*false\)\s+then\s*\n\s*-- First gate/i);
    assert.match(f, /if\s+not\s+public\.is_admin\(\)\s+then\s+raise\s+exception\s+'Only admins can add internal notes\.'/i);
    assert.match(f, /if\s+not\s+public\.is_admin_email\(new\.sender_email\)\s+then\s+raise\s+exception/i);
    assert.match(f, /if not v_admin then\s+new\.is_internal := false;/i);
    assert.match(f, /Internal notes cannot include attachments/i);
  });

  it('admin ticket updates are restricted by RPC and validation', () => {
    const f = fn('support_rpc_update_ticket');
    assert.match(f, /if not public\.is_admin\(\) then raise exception 'Owner access only\.'/i);
    assert.match(f, /Invalid ticket status/);
    assert.match(f, /Invalid priority/);
    assert.match(policy('support tickets admin update'), /public\.is_admin\(\)/);
    assert.equal(/create\s+policy[^;]*on\s+public\.support_tickets\s+for\s+update\s+to\s+authenticated\s+using\s*\(true\)/i.test(sql), false);
  });
});

describe('frontend uses Supabase RPCs, not direct privileged writes', () => {
  it('message, report, ticket and notification actions go through the expected Supabase calls', () => {
    assert.match(messagesSrc, /from\('messages'\)\.insert\(/);
    assert.match(messagesSrc, /rpc\('comm_rpc_mark_read'/);
    assert.match(messagesSrc, /rpc\('comm_rpc_delete_message'/);
    assert.match(messagesSrc, /rpc\('comm_rpc_report_conversation'/);
    assert.match(messagesSrc, /rpc\('comm_admin_resolve_report'/);
    assert.match(messagesSrc, /rpc\('support_rpc_update_ticket'/);
    assert.match(messagesSrc, /rpc\('support_create_ticket'/);
    assert.match(messagesSrc, /rpc\('support_rpc_attach_first_message'/);
    assert.equal(/from\('message_reports'\)\.insert/.test(messagesSrc), false);
    assert.equal(/from\('communication_notifications'\)\.insert/.test(messagesSrc), false);
    assert.equal(/from\('support_tickets'\)\.insert/.test(messagesSrc), false);
  });

  it('client never writes to attachments from the browser directly', () => {
    assert.equal(/\.storage\s*\./.test(messagesSrc), false);
    assert.match(messagesSrc, /\/api\/chat\/attachment-upload/);
    assert.match(messagesSrc, /\/api\/chat\/attachment-url/);
    assert.match(messagesSrc, /\/api\/chat\/attachment-delete/);
  });

  it('internal notes are sent only from the admin mode form', () => {
    const reply = messagesSrc.slice(messagesSrc.indexOf('async function sendSupportReply'), messagesSrc.indexOf('async function createTicket'));
    assert.match(reply, /const adminMode = form\.dataset\.mmAdmin === '1' && isAdminUser\(\);/);
    assert.match(reply, /const internal = adminMode && form\.querySelector\('input\[name=internal\]'\)/);
    assert.match(reply, /if \(internal && file\)/);
  });
});
