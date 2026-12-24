// Phase 8.2.3 static tests for Supabase Realtime configuration.
// Reads migration + frontend source only. Does NOT prove live Realtime behavior.
'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const sql = fs.readFileSync(path.join(ROOT, 'supabase', 'migrations', '20261227_phase8_messaging.sql'), 'utf8');
const messages = fs.readFileSync(path.join(ROOT, 'messages.js'), 'utf8');
const backend = fs.readFileSync(path.join(ROOT, 'chat-backend.js'), 'utf8');
const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');

describe('Realtime publication and row data', () => {
  for (const t of ['messages', 'conversations', 'support_tickets', 'support_messages', 'communication_notifications', 'message_reports']) {
    it('adds ' + t + ' to the supabase_realtime publication', () => {
      assert.match(sql, new RegExp("'" + t + "'"));
      assert.match(sql, /alter publication supabase_realtime add table public\.%I/i);
      assert.match(sql, new RegExp('alter\\s+table\\s+public\\.' + t + '\\s+replica identity full', 'i'));
    });
  }
});

describe('private typing and presence channels', () => {
  it('channel authorization helper maps conv and support topics to membership checks', () => {
    assert.match(sql, /create or replace function public\.chat_channel_allowed\(p_topic text\)/i);
    assert.match(sql, /string_to_array\(p_topic, ':'\)/i);
    assert.match(sql, /if parts\[1\] = 'conv' then return public\.conv_is_member\(v_id\); end if;/i);
    assert.match(sql, /if parts\[1\] = 'support' then return public\.ticket_access\(v_id\); end if;/i);
    assert.match(sql, /return false;/i);
  });

  it('realtime.messages policies allow only authenticated members to receive and send', () => {
    const receive = /create policy "chat realtime receive" on realtime\.messages[\s\S]*?\$p\$;/i.exec(sql);
    const send = /create policy "chat realtime send" on realtime\.messages[\s\S]*?\$p\$;/i.exec(sql);
    assert.ok(receive, 'receive policy');
    assert.ok(send, 'send policy');
    assert.match(receive[0], /for select to authenticated/i);
    assert.match(receive[0], /realtime\.messages\.extension in \('broadcast', 'presence'\)/i);
    assert.match(receive[0], /public\.chat_channel_allowed\(\(select realtime\.topic\(\)\)\)/i);
    assert.match(send[0], /for insert to authenticated/i);
    assert.match(send[0], /public\.chat_channel_allowed\(\(select realtime\.topic\(\)\)\)/i);
    assert.equal(/using\s*\(\s*true\s*\)/i.test(sql), false, 'no wide-open realtime policy');
  });

  it('realtime helper is revoked from anon and granted to authenticated', () => {
    assert.match(sql, /revoke all on function public\.chat_channel_allowed\(text\) from public, anon;/i);
    assert.match(sql, /grant execute on function public\.chat_channel_allowed\(text\) to authenticated, service_role;/i);
  });

  it('frontend uses private conv:<uuid> channels without subscribing to conversations the user is not in', () => {
    assert.match(messages, /sc\.channel\('conv:' \+ convId/);
    assert.match(messages, /private:\s*true/);
    assert.match(messages, /presence:\s*\{\s*key:/);
    assert.match(messages, /event:\s*'typing'/);
    assert.match(messages, /ch\.track\(/);
    const filter = /table:\s*'messages',\s*filter:\s*'conversation_id=eq\.' \+ convId/.exec(messages);
    assert.ok(filter, 'active conversation filter');
    assert.equal(/\.channel\('mm-conv-'/.test(messages), false);
  });

  it('frontend uses Postgres Changes for table updates and polling fallback when disconnected', () => {
    for (const t of ['conversations', 'communication_notifications', 'support_tickets', 'support_messages']) {
      assert.match(messages, new RegExp("table:\\s*'" + t + "'"));
    }
    assert.match(messages, /postgres_changes/);
    assert.match(messages, /setupPolling/);
    assert.match(messages, /connState !== 'connected'/);
  });

  it('client session token is taken from Supabase Auth, not a custom token endpoint', () => {
    assert.match(messages, /getSession\(\)/);
    assert.equal(/firebase-token|signInWithCustomToken/.test(messages), false);
  });
});

describe('Firebase removal readiness', () => {
  it('active runtime files contain no Firebase dependency', () => {
    for (const [name, text] of [['messages.js', messages], ['chat-backend.js', backend], ['index.html', indexHtml]]) {
      assert.equal(/firebase|gstatic\.com\/firebase|fcm|vapid/i.test(text), false, name);
    }
  });
});
