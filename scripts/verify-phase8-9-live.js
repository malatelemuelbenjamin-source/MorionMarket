#!/usr/bin/env node
// MorionMarket — live Phase 8 + Phase 9 verification against the isolated TEST project.
//
// SAFETY: this script refuses to run unless SUPABASE_URL points at the isolated
// test project (ref frogjclbysokffmlulur). It never reads or writes production.
//
// Usage:
//   set -a; . ./.env.test; set +a; node scripts/verify-phase8-9-live.js
//
// Requires: SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY (test project),
// TEST_ADMIN_EMAIL, TEST_ADMIN_PASSWORD, TEST_USER_EMAIL, TEST_USER_PASSWORD.
// Optional: APP_URL (default http://127.0.0.1:3004) for attachment API checks.

const ALLOWED_REF = 'frogjclbysokffmlulur';

const URL_ = String(process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
const ANON = String(process.env.SUPABASE_ANON_KEY || '').trim();
const SERVICE = String(process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
const ADMIN_EMAIL = String(process.env.TEST_ADMIN_EMAIL || '').trim().toLowerCase();
const ADMIN_PASSWORD = String(process.env.TEST_ADMIN_PASSWORD || '');
const USER_EMAIL = String(process.env.TEST_USER_EMAIL || '').trim().toLowerCase();
const USER_PASSWORD = String(process.env.TEST_USER_PASSWORD || '');
const APP_URL = String(process.env.APP_URL || 'http://127.0.0.1:3004').replace(/\/+$/, '');

if (!URL_.includes(ALLOWED_REF)) {
  console.error('REFUSED: SUPABASE_URL is not the isolated test project (' + ALLOWED_REF + ').');
  process.exit(2);
}
for (const [k, v] of Object.entries({ SUPABASE_ANON_KEY: ANON, SUPABASE_SERVICE_ROLE_KEY: SERVICE, TEST_ADMIN_EMAIL: ADMIN_EMAIL, TEST_ADMIN_PASSWORD: ADMIN_PASSWORD, TEST_USER_EMAIL: USER_EMAIL, TEST_USER_PASSWORD: USER_PASSWORD })) {
  if (!v) { console.error('Missing env: ' + k); process.exit(2); }
}

const TAG = 't' + Date.now().toString(36);
const results = [];
function check(name, ok, detail) {
  results.push({ name, ok: !!ok });
  console.log((ok ? 'PASS ' : 'FAIL ') + name + (ok ? '' : ' :: ' + String(detail || '').slice(0, 300)));
}

async function http(method, url, { token, apikey, body, headers, raw } = {}) {
  const h = Object.assign({}, headers || {});
  if (apikey) h.apikey = apikey;
  if (token) h.Authorization = 'Bearer ' + token;
  let payload = raw;
  if (body !== undefined) {
    if (raw !== undefined) { payload = body; } else { h['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
  }
  const res = await fetch(url, { method, headers: h, body: payload });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: res.status, data, text };
}

const rest = (method, pathAndQuery, token, body, prefer) => http(method, URL_ + '/rest/v1/' + pathAndQuery, {
  token, apikey: ANON, body,
  headers: prefer ? { Prefer: prefer } : undefined
});

const rpc = (fn, args, token) => rest('POST', 'rpc/' + fn, token, args || {});
const get = (table, query, token) => rest('GET', table + (query ? '?' + query : ''), token);
const ins = (table, rows, token) => rest('POST', table, token, rows, 'return=representation');
const patch = (table, query, values, token) => rest('PATCH', table + '?' + query, token, values, 'return=representation');

async function signIn(email, password) {
  const r = await http('POST', URL_ + '/auth/v1/token?grant_type=password', {
    apikey: ANON, body: { email, password }
  });
  if (r.status !== 200 || !r.data || !r.data.access_token) throw new Error('Sign-in failed for ' + email + ' HTTP ' + r.status + ' ' + String(r.text).slice(0, 200));
  return { token: r.data.access_token, user: r.data.user };
}

function one(data) { return Array.isArray(data) ? data[0] : data; }
function failed(r) { return r.status >= 400; }
function errText(r) { return JSON.stringify(r.data || r.text || ''); }

async function main() {
  console.log('Testing isolated project:', URL_, '| run tag:', TAG);

  const admin = await signIn(ADMIN_EMAIL, ADMIN_PASSWORD);
  const user = await signIn(USER_EMAIL, USER_PASSWORD);
  check('auth_admin_signin', admin.user && admin.user.email === ADMIN_EMAIL, admin.user && admin.user.email);
  check('auth_user_signin', user.user && user.user.email === USER_EMAIL, user.user && user.user.email);

  // ---------- A. Base privileges / RLS boot ----------
  let r = await http('GET', URL_ + '/rest/v1/site_settings?select=id', { apikey: ANON });
  check('anon_reads_public_settings', r.status === 200 && one(r.data) && one(r.data).id === 1, r.status + ' ' + JSON.stringify(r.data));

  r = await http('GET', URL_ + '/rest/v1/stores?select=id', { apikey: ANON });
  check('anon_reads_stores_public_columns', r.status === 200, r.status + ' ' + errText(r));

  r = await http('GET', URL_ + '/rest/v1/stores?select=storefront', { apikey: ANON });
  check('anon_blocked_from_storefront_column', failed(r), r.status);

  r = await http('GET', URL_ + '/rest/v1/admin_users?select=email', { apikey: ANON });
  check('anon_blocked_from_admin_users', failed(r), r.status);

  r = await get('admin_users', 'select=email', user.token);
  check('user_blocked_from_admin_users', failed(r), r.status + ' ' + errText(r));

  r = await rpc('is_admin', {}, admin.token);
  check('is_admin_true_for_admin_claim', r.status === 200 && r.data === true, r.status + ' ' + JSON.stringify(r.data));
  r = await rpc('is_admin', {}, user.token);
  check('is_admin_false_for_regular_user', r.status === 200 && r.data === false, r.status + ' ' + JSON.stringify(r.data));
  r = await http('POST', URL_ + '/rest/v1/rpc/is_admin', { apikey: ANON, body: {} });
  check('is_admin_false_for_anon', r.status === 200 && r.data === false, r.status + ' ' + JSON.stringify(r.data));

  // ---------- B. Messaging (Phase 8) ----------
  r = await rpc('comm_start_conversation', { p_store: 'test-store-admin', p_context_type: 'store', p_context_ref: '', p_subject: 'Test subject ' + TAG, p_customer_name: 'MM Test Buyer' }, user.token);
  const conv = r.status === 200 ? r.data : null;
  const convId = conv && conv.id;
  check('conv_start_user', r.status === 200 && !!convId && String(conv.customer_email).toLowerCase() === USER_EMAIL, r.status + ' ' + errText(r));

  r = await rpc('comm_start_conversation', { p_store: 'test-store-admin', p_context_type: 'store', p_context_ref: '', p_subject: 'Test subject ' + TAG, p_customer_name: 'MM Test Buyer' }, user.token);
  check('conv_dedupe_returns_same_id', r.status === 200 && r.data && r.data.id === convId, r.status + ' ' + errText(r));

  r = await rpc('comm_start_conversation', { p_store: 'test-store-buyer', p_context_type: 'store' }, user.token);
  check('conv_own_store_denied', failed(r), r.status + ' ' + errText(r));

  r = await http('POST', URL_ + '/rest/v1/rpc/comm_start_conversation', { apikey: ANON, body: { p_store: 'test-store-admin' } });
  check('conv_anon_denied', failed(r), r.status + ' ' + errText(r));

  const userMsgBody = 'Hello from buyer ' + TAG;
  r = await ins('messages', [{ conversation_id: convId, sender_email: USER_EMAIL, body: userMsgBody, client_id: 'cid-' + TAG }], user.token);
  const userMsg = one(r.data);
  check('msg_user_send', r.status === 201 && userMsg && userMsg.sender_role === 'customer' && userMsg.sender_email === USER_EMAIL, r.status + ' ' + errText(r));

  r = await get('conversations', 'id=eq.' + convId + '&select=last_message_preview,last_sender_email', admin.token);
  const convRow = one(r.data) || {};
  check('conv_preview_updated_by_trigger', convRow.last_message_preview === userMsgBody && convRow.last_sender_email === USER_EMAIL, JSON.stringify(convRow));

  r = await get('communication_notifications', 'ref_id=eq.' + convId + '&recipient_email=eq.' + encodeURIComponent(ADMIN_EMAIL) + '&select=*', admin.token);
  check('notif_created_for_store_owner', Array.isArray(r.data) && r.data.length >= 1 && r.data[0].kind === 'message', r.status + ' ' + errText(r));

  const sellerBody = 'Reply from admin seller ' + TAG;
  r = await ins('messages', [{ conversation_id: convId, sender_email: ADMIN_EMAIL, body: sellerBody, client_id: 'cid-a-' + TAG }], admin.token);
  const sellerMsg = one(r.data);
  check('msg_seller_reply_and_role', r.status === 201 && sellerMsg && sellerMsg.sender_role === 'seller', r.status + ' ' + errText(r));

  r = await get('communication_notifications', 'ref_id=eq.' + convId + '&recipient_email=eq.' + encodeURIComponent(USER_EMAIL) + '&select=*', user.token);
  check('notif_created_for_customer', Array.isArray(r.data) && r.data.some(n => n.kind === 'message'), r.status + ' ' + errText(r));

  r = await ins('messages', [{ conversation_id: convId, sender_email: ADMIN_EMAIL, body: 'spoofed', client_id: 'spoof-' + TAG }], user.token);
  // The BEFORE INSERT trigger forces the sender to the signed-in email, so a forged
  // sender_email can never be stored. Accept a rejection or a row owned by the real user.
  const spoofRow = one(r.data);
  check('msg_spoof_sender_neutralized', failed(r) || (r.status === 201 && spoofRow && spoofRow.sender_email === USER_EMAIL && spoofRow.sender_role === 'customer'), r.status + ' ' + errText(r));

  r = await get('conversations', 'select=id', admin.token);
  check('admin_reads_all_conversations', r.status === 200 && Array.isArray(r.data) && r.data.some(c => c.id === convId), r.status + ' ' + errText(r));

  r = await rpc('comm_rpc_mark_delivered', { p_conversation: convId }, user.token);
  check('mark_delivered_rpc', r.status === 200 && typeof r.data === 'number' && r.data >= 0, r.status + ' ' + errText(r));

  r = await rpc('comm_rpc_mark_read', { p_conversation: convId }, user.token);
  check('mark_read_rpc', r.status === 200 && typeof r.data === 'number' && r.data >= 1, r.status + ' ' + errText(r));

  r = await http('POST', URL_ + '/rest/v1/rpc/comm_rpc_mark_read', { apikey: ANON, body: { p_conversation: convId } });
  check('mark_read_anon_denied', failed(r), r.status + ' ' + errText(r));

  r = await rpc('comm_rpc_report_conversation', { p_conversation: convId, p_message: sellerMsg && sellerMsg.id, p_reason: 'spam', p_details: 'test report ' + TAG }, user.token);
  const report = r.status === 200 ? r.data : null;
  const reportId = report && report.id;
  check('report_conversation_rpc', r.status === 200 && !!reportId && report.status === 'open', r.status + ' ' + errText(r));

  r = await rpc('comm_admin_resolve_report', { p_report: reportId, p_status: 'resolved', p_note: 'Resolved in test' }, user.token);
  check('report_resolve_nonadmin_denied', failed(r), r.status + ' ' + errText(r));

  r = await rpc('comm_admin_resolve_report', { p_report: reportId, p_status: 'resolved', p_note: 'Resolved in test' }, admin.token);
  const resolvedReport = r.status === 200 ? r.data : null;
  check('report_resolve_admin', r.status === 200 && resolvedReport && resolvedReport.status === 'resolved' && resolvedReport.resolved_by === ADMIN_EMAIL, r.status + ' ' + errText(r));

  r = await get('comm_audit_logs', 'target_id=eq.' + reportId + '&select=*', user.token);
  check('audit_logs_hidden_from_user', r.status === 200 && Array.isArray(r.data) && r.data.length === 0, r.status + ' ' + errText(r));

  r = await rpc('comm_rpc_delete_message', { p_message: sellerMsg && sellerMsg.id }, user.token);
  check('delete_other_message_denied', failed(r), r.status + ' ' + errText(r));

  r = await rpc('comm_rpc_delete_message', { p_message: userMsg && userMsg.id }, user.token);
  check('delete_own_message_rpc', r.status === 200 && r.data === true, r.status + ' ' + errText(r));
  r = await get('messages', 'id=eq.' + (userMsg && userMsg.id) + '&select=body,deleted_at,attachment_path', admin.token);
  const deletedMsg = one(r.data) || {};
  check('deleted_message_cleared', deletedMsg.body === '' && !!deletedMsg.deleted_at, JSON.stringify(deletedMsg));

  // ---------- C. Support tickets (Phase 8) ----------
  r = await rpc('support_create_ticket', { p_category: 'order', p_subject: 'Test support ' + TAG, p_description: 'Support test description ' + TAG }, user.token);
  const ticket = r.status === 200 ? r.data : null;
  const ticketId = ticket && ticket.id;
  check('ticket_create_rpc', r.status === 200 && !!ticketId && /^SUP-/.test(String(ticket.ref || '')) && ticket.status === 'open', r.status + ' ' + errText(r));

  r = await get('support_messages', 'ticket_id=eq.' + ticketId + '&select=*', user.token);
  check('ticket_first_message_exists', r.status === 200 && Array.isArray(r.data) && r.data.length === 1 && r.data[0].sender_role === 'customer', r.status + ' ' + errText(r));

  r = await get('support_tickets', 'id=eq.' + ticketId + '&select=*', admin.token);
  check('ticket_admin_visible', r.status === 200 && Array.isArray(r.data) && r.data.length === 1, r.status + ' ' + errText(r));

  r = await ins('support_messages', [{ ticket_id: ticketId, sender_email: ADMIN_EMAIL, body: 'Admin reply ' + TAG }], admin.token);
  const adminTicketMsg = one(r.data);
  check('ticket_admin_reply_role', r.status === 201 && adminTicketMsg && adminTicketMsg.sender_role === 'admin' && !adminTicketMsg.is_internal, r.status + ' ' + errText(r));

  r = await get('communication_notifications', 'ref_id=eq.' + ticketId + '&recipient_email=eq.' + encodeURIComponent(USER_EMAIL) + '&select=*', user.token);
  check('ticket_reply_notifies_customer', Array.isArray(r.data) && r.data.some(n => n.kind === 'support_reply'), r.status + ' ' + errText(r));

  r = await ins('support_messages', [{ ticket_id: ticketId, sender_email: ADMIN_EMAIL, body: 'Internal note ' + TAG, is_internal: true }], admin.token);
  const noteMsg = one(r.data);
  check('ticket_internal_note_admin', r.status === 201 && noteMsg && noteMsg.is_internal === true, r.status + ' ' + errText(r));

  r = await get('support_messages', 'ticket_id=eq.' + ticketId + '&select=*', user.token);
  check('ticket_internal_note_hidden_from_customer', r.status === 200 && Array.isArray(r.data) && r.data.every(m => m.is_internal !== true), r.status + ' ' + errText(r));

  r = await ins('support_messages', [{ ticket_id: ticketId, sender_email: USER_EMAIL, body: 'Customer follow up ' + TAG }], user.token);
  check('ticket_user_reply', r.status === 201, r.status + ' ' + errText(r));
  r = await get('support_tickets', 'id=eq.' + ticketId + '&select=status', admin.token);
  check('ticket_reopens_to_in_progress', r.status === 200 && one(r.data) && one(r.data).status === 'in_progress', JSON.stringify(r.data));

  r = await ins('support_messages', [{ ticket_id: ticketId, sender_email: USER_EMAIL, body: 'Trying internal ' + TAG, is_internal: true }], user.token);
  const forced = one(r.data);
  check('ticket_user_internal_flag_forced_false', r.status === 201 && forced && forced.is_internal === false, r.status + ' ' + errText(r));

  r = await rpc('support_rpc_update_ticket', { p_ticket: ticketId, p_status: 'resolved', p_priority: 'high', p_assigned_to: ADMIN_EMAIL }, admin.token);
  const updatedTicket = r.status === 200 ? r.data : null;
  check('ticket_update_admin', r.status === 200 && updatedTicket && updatedTicket.status === 'resolved' && updatedTicket.priority === 'high' && updatedTicket.assigned_to === ADMIN_EMAIL, r.status + ' ' + errText(r));

  r = await rpc('support_rpc_update_ticket', { p_ticket: ticketId, p_assigned_to: USER_EMAIL }, admin.token);
  check('ticket_assign_nonadmin_denied', failed(r), r.status + ' ' + errText(r));

  r = await rpc('support_rpc_update_ticket', { p_ticket: ticketId, p_status: 'closed' }, user.token);
  check('ticket_update_nonadmin_denied', failed(r), r.status + ' ' + errText(r));

  await rpc('support_rpc_update_ticket', { p_ticket: ticketId, p_status: 'closed' }, admin.token);
  r = await ins('support_messages', [{ ticket_id: ticketId, sender_email: USER_EMAIL, body: 'Reply to closed ' + TAG }], user.token);
  check('ticket_closed_blocks_customer_reply', failed(r), r.status + ' ' + errText(r));
  await rpc('support_rpc_update_ticket', { p_ticket: ticketId, p_status: 'in_progress' }, admin.token);

  // ---------- D. Phase 9 — Security, Trust & Fraud ----------
  r = await rpc('comm_rpc_record_security_event', { p_email: USER_EMAIL, p_event_type: 'login_success', p_risk_score: 100, p_risk_level: 'critical', p_reason: 'test event ' + TAG, p_ip_address: '127.0.0.1', p_user_agent: 'live-test' }, user.token);
  const evId = r.status === 200 ? r.data : null;
  check('sec_event_self_recorded', r.status === 200 && typeof evId === 'string', r.status + ' ' + errText(r));
  r = await get('security_events', 'id=eq.' + evId + '&select=*', user.token);
  const ev = one(r.data) || {};
  check('sec_event_risk_capped_for_nonadmin', ev.risk_score <= 30 && ev.risk_level === 'medium', JSON.stringify({ s: ev.risk_score, l: ev.risk_level }));

  r = await rpc('comm_rpc_record_security_event', { p_email: ADMIN_EMAIL, p_event_type: 'login_success' }, user.token);
  check('sec_event_other_email_denied', failed(r), r.status + ' ' + errText(r));

  r = await rpc('comm_rpc_create_risk_event', { p_category: 'seller', p_risk_score: 75, p_risk_level: 'high', p_detection_reason: 'test' }, user.token);
  check('risk_create_nonadmin_denied', failed(r), r.status + ' ' + errText(r));

  r = await rpc('comm_rpc_create_risk_event', { p_category: 'seller', p_risk_score: 75, p_risk_level: 'high', p_detection_reason: 'test risk ' + TAG, p_related_account: USER_EMAIL, p_related_ref: 'test-store-buyer', p_recommended_action: 'review', p_metadata: { tag: TAG } }, admin.token);
  const riskId = r.status === 200 ? r.data : null;
  check('risk_create_admin', r.status === 200 && typeof riskId === 'string', r.status + ' ' + errText(r));

  r = await get('risk_events', 'id=eq.' + riskId + '&select=*', user.token);
  check('risk_hidden_from_user', r.status === 200 && Array.isArray(r.data) && r.data.length === 0, r.status + ' ' + errText(r));
  r = await get('risk_events', 'id=eq.' + riskId + '&select=*', admin.token);
  check('risk_visible_to_admin', r.status === 200 && Array.isArray(r.data) && r.data.length === 1, r.status + ' ' + errText(r));

  r = await rpc('comm_rpc_review_risk_event', { p_risk_event_id: riskId, p_review_status: 'resolved', p_notes: 'reviewed in test' }, admin.token);
  check('risk_review_admin', r.status === 200 || r.status === 204, r.status + ' ' + errText(r));
  r = await get('risk_events', 'id=eq.' + riskId + '&select=review_status,reviewed_by', admin.token);
  const rv = one(r.data) || {};
  check('risk_review_persisted', rv.review_status === 'resolved' && rv.reviewed_by === ADMIN_EMAIL, JSON.stringify(rv));

  r = await rpc('comm_rpc_file_security_report', { p_target_type: 'seller', p_target_id: 'test-store-buyer', p_target_email: USER_EMAIL, p_reason: 'test security report ' + TAG, p_details: 'details' }, user.token);
  const secReportId = r.status === 200 ? r.data : null;
  check('sec_report_file', r.status === 200 && typeof secReportId === 'string', r.status + ' ' + errText(r));

  r = await get('security_reports', 'id=eq.' + secReportId + '&select=*', user.token);
  check('sec_report_visible_to_reporter', r.status === 200 && one(r.data) && one(r.data).reporter_email === USER_EMAIL, r.status + ' ' + errText(r));

  r = await rpc('comm_rpc_resolve_security_report', { p_report_id: secReportId, p_status: 'resolved', p_resolution: 'x' }, user.token);
  check('sec_report_resolve_nonadmin_denied', failed(r), r.status + ' ' + errText(r));

  r = await rpc('comm_rpc_resolve_security_report', { p_report_id: secReportId, p_status: 'resolved', p_resolution: 'resolved in test' }, admin.token);
  check('sec_report_resolve_admin', r.status === 200 || r.status === 204, r.status + ' ' + errText(r));
  r = await get('security_reports', 'id=eq.' + secReportId + '&select=status,resolved_by', admin.token);
  const sr = one(r.data) || {};
  check('sec_report_resolution_persisted', sr.status === 'resolved' && sr.resolved_by === ADMIN_EMAIL, JSON.stringify(sr));

  r = await rpc('comm_rpc_set_account_restriction', { p_email: USER_EMAIL, p_restricted: true, p_reason: 'test restriction' }, user.token);
  check('restriction_nonadmin_denied', failed(r), r.status + ' ' + errText(r));

  r = await rpc('comm_rpc_set_account_restriction', { p_email: USER_EMAIL, p_restricted: true, p_reason: 'test restriction ' + TAG }, admin.token);
  check('restriction_admin_set', r.status === 200 || r.status === 204, r.status + ' ' + errText(r));
  r = await get('account_security', 'email=eq.' + encodeURIComponent(USER_EMAIL) + '&select=restricted,restricted_reason', user.token);
  const acc = one(r.data) || {};
  check('restriction_visible_to_owner', acc.restricted === true, JSON.stringify(acc));

  r = await patch('account_security', 'email=eq.' + encodeURIComponent(USER_EMAIL), { restricted: false }, user.token);
  r = await get('account_security', 'email=eq.' + encodeURIComponent(USER_EMAIL) + '&select=restricted', user.token);
  check('restriction_self_clear_denied', r.status === 200 && one(r.data) && one(r.data).restricted === true, r.status + ' ' + errText(r));

  r = await ins('account_security', [{ email: 'someone.' + TAG + '@example.com', restricted: false }], user.token);
  check('account_security_direct_insert_denied', failed(r), r.status + ' ' + errText(r));

  r = await rpc('comm_rpc_set_account_restriction', { p_email: USER_EMAIL, p_restricted: false }, admin.token);
  r = await get('account_security', 'email=eq.' + encodeURIComponent(USER_EMAIL) + '&select=restricted', user.token);
  check('restriction_admin_clear', r.status === 200 && one(r.data) && one(r.data).restricted === false, r.status + ' ' + errText(r));

  r = await rpc('comm_rpc_set_seller_trust', { p_store_id: 'test-store-buyer', p_verification_status: 'verified', p_trust_score: 82, p_risk_level: 'low', p_notes: 'test verify' }, user.token);
  check('seller_trust_nonadmin_denied', failed(r), r.status + ' ' + errText(r));
  r = await rpc('comm_rpc_set_seller_trust', { p_store_id: 'test-store-buyer', p_verification_status: 'verified', p_trust_score: 82, p_risk_level: 'low', p_notes: 'test verify ' + TAG }, admin.token);
  check('seller_trust_admin_set', r.status === 200 || r.status === 204, r.status + ' ' + errText(r));
  r = await http('GET', URL_ + '/rest/v1/seller_trust?store_id=eq.test-store-buyer&select=verification_status,trust_score', { apikey: ANON });
  const st = one(r.data) || {};
  check('seller_trust_public_read', r.status === 200 && st.verification_status === 'verified' && st.trust_score === 82, r.status + ' ' + JSON.stringify(r.data));

  r = await rpc('comm_rpc_set_security_settings', { p_data: { test_run: TAG } }, user.token);
  check('security_settings_nonadmin_denied', failed(r), r.status + ' ' + errText(r));
  r = await rpc('comm_rpc_set_security_settings', { p_data: { test_run: TAG } }, admin.token);
  check('security_settings_admin_set', r.status === 200 || r.status === 204, r.status + ' ' + errText(r));
  r = await get('security_settings', 'select=*', user.token);
  check('security_settings_hidden_from_user', r.status === 200 && Array.isArray(r.data) && r.data.length === 0, r.status + ' ' + errText(r));
  r = await get('security_settings', 'id=eq.1&select=data', admin.token);
  check('security_settings_visible_to_admin', r.status === 200 && one(r.data) && one(r.data).data && one(r.data).data.test_run === TAG, r.status + ' ' + errText(r));

  r = await get('security_audit_log', 'select=*', user.token);
  check('security_audit_log_hidden_from_user', r.status === 200 && Array.isArray(r.data) && r.data.length === 0, r.status + ' ' + errText(r));
  r = await get('security_audit_log', 'select=*', admin.token);
  check('security_audit_log_visible_to_admin', r.status === 200 && Array.isArray(r.data) && r.data.length > 0, r.status + ' ' + errText(r));

  // ---------- E. Attachments through the local server ----------
  let serverUp = false;
  try {
    const h = await fetch(APP_URL + '/api/chat/health');
    serverUp = h.ok;
  } catch (e) { serverUp = false; }
  if (!serverUp) {
    check('attachment_server_available', false, 'local server not reachable at ' + APP_URL);
  } else {
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=', 'base64');
    const upRes = await fetch(APP_URL + '/api/chat/attachment-upload?kind=conv&id=' + convId, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + user.token, 'Content-Type': 'image/png' },
      body: png
    });
    const upData = await upRes.json().catch(() => null);
    check('attachment_upload_conv', upRes.status === 200 && upData && String(upData.path || '').startsWith('conv/' + convId + '/' + USER_EMAIL + '/'), upRes.status + ' ' + JSON.stringify(upData));

    let upPath = upData && upData.path;
    let upType = (upData && upData.type) || 'image/png';
    let upSize = (upData && upData.size) || png.length;

    const urlRes = await fetch(APP_URL + '/api/chat/attachment-url', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + user.token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: upPath })
    });
    const urlData = await urlRes.json().catch(() => null);
    check('attachment_signed_url_member', urlRes.status === 200 && urlData && /^https?:\/\//.test(String(urlData.url || '')), urlRes.status + ' ' + JSON.stringify(urlData).slice(0, 200));
    if (urlData && urlData.url) {
      const fileRes = await fetch(urlData.url);
      check('attachment_signed_url_download', fileRes.status === 200, 'HTTP ' + fileRes.status);
    }

    const adminUrlRes = await fetch(APP_URL + '/api/chat/attachment-url', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + admin.token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: upPath })
    });
    check('attachment_signed_url_store_owner', adminUrlRes.status === 200, 'HTTP ' + adminUrlRes.status);

    const anonUrlRes = await fetch(APP_URL + '/api/chat/attachment-url', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: upPath })
    });
    check('attachment_signed_url_anon_denied', anonUrlRes.status === 401 || anonUrlRes.status === 403, 'HTTP ' + anonUrlRes.status);

    const msgAtt = await ins('messages', [{
      conversation_id: convId, sender_email: USER_EMAIL, body: '', client_id: 'att-' + TAG,
      attachment_path: upPath, attachment_name: 'pixel.png', attachment_type: upType, attachment_size: upSize
    }], user.token);
    const attMsg = one(msgAtt.data);
    check('attachment_message_send', msgAtt.status === 201 && attMsg && attMsg.message_type === 'image' && attMsg.attachment_path === upPath, msgAtt.status + ' ' + errText(msgAtt));

    const spoofRes = await fetch(APP_URL + '/api/chat/attachment-upload?kind=conv&id=' + convId, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + user.token, 'Content-Type': 'image/png' },
      body: Buffer.from('not a real png')
    });
    check('attachment_spoofed_type_rejected', spoofRes.status === 400, 'HTTP ' + spoofRes.status);

    const adminDel = await fetch(APP_URL + '/api/chat/attachment-delete', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + admin.token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: upPath })
    });
    check('attachment_delete_other_user_denied', adminDel.status === 403, 'HTTP ' + adminDel.status);

    const userDel = await fetch(APP_URL + '/api/chat/attachment-delete', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + user.token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: upPath })
    });
    const delData = await userDel.json().catch(() => null);
    check('attachment_delete_own', userDel.status === 200 && delData && delData.deleted === true, userDel.status + ' ' + JSON.stringify(delData));

    // Support attachment on the first message of the user's own ticket.
    const txt = Buffer.from('support attachment ' + TAG);
    const supUp = await fetch(APP_URL + '/api/chat/attachment-upload?kind=support&id=' + ticketId, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + user.token, 'Content-Type': 'text/plain' },
      body: txt
    });
    const supUpData = await supUp.json().catch(() => null);
    check('attachment_upload_support', supUp.status === 200 && supUpData && String(supUpData.path || '').startsWith('support/' + ticketId + '/' + USER_EMAIL + '/'), supUp.status + ' ' + JSON.stringify(supUpData));
    if (supUpData && supUpData.path) {
      const attachFirst = await rpc('support_rpc_attach_first_message', {
        p_ticket: ticketId, p_path: supUpData.path, p_name: 'note.txt', p_type: supUpData.type || 'text/plain', p_size: supUpData.size || txt.length
      }, user.token);
      check('support_attach_first_message_rpc', attachFirst.status === 200 && attachFirst.data && attachFirst.data.attachment_path === supUpData.path, attachFirst.status + ' ' + errText(attachFirst));

      const adminAttach = await rpc('support_rpc_attach_first_message', {
        p_ticket: ticketId, p_path: supUpData.path, p_name: 'note.txt', p_type: 'text/plain', p_size: txt.length
      }, admin.token);
      check('support_attach_other_user_denied', failed(adminAttach), adminAttach.status + ' ' + errText(adminAttach));

      await fetch(APP_URL + '/api/chat/attachment-delete', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + user.token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: supUpData.path })
      });
    }
  }

  // ---------- Summary ----------
  const failedList = results.filter(x => !x.ok);
  console.log('\nSUMMARY: ' + (results.length - failedList.length) + '/' + results.length + ' passed, ' + failedList.length + ' failed.');
  if (failedList.length) {
    console.log('FAILED: ' + failedList.map(x => x.name).join(', '));
    process.exitCode = 1;
  }
}

main().catch(err => { console.error('LIVE TEST CRASHED:', err && err.stack ? err.stack : err); process.exitCode = 1; });
