// MorionMarket — Phase 8: Smart Communication, Real-Time Messaging & Customer Support Center.
// Phase 8.2.3: Supabase-only (Auth + Postgres RLS + Supabase Realtime + Supabase Storage).
// All reads/writes use the signed-in Supabase session and RLS.
// Exposes window.MMMessages. No fake conversations: demo mode shows a live-account gate.
window.MMMessages = (function () {
  const em = (e) => (typeof normEmail === 'function' ? normEmail(e) : String(e || '').trim().toLowerCase());
  const nowIso = () => new Date().toISOString();
  const escH = (s) => (typeof esc === 'function' ? esc(s) : String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
  const toastMsg = (m, k) => { if (typeof toast === 'function') toast(m, k); };
  const newId = () => (typeof newUuid === 'function' ? newUuid() : (window.crypto && crypto.randomUUID ? crypto.randomUUID() : 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10)));

  // 4 MB matches the server limit and stays under the Vercel Functions 4.5 MB body cap.
  const MAX_BYTES = 4 * 1024 * 1024;
  const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'application/pdf', 'text/plain'];
  const PAGE = 30;
  const ADMIN_EMAILS = ['lemuelbenjamin.malate@gmail.com', 'lemuebenjamin.malate@gmail.com'];
  const OUTBOX_KEY = 'mm_chat_outbox_v1';
  const BROWSER_NOTIF_KEY = 'mm_browser_notif_v1';

  const TICKET_STATUS = { open: 'Open', in_progress: 'In Progress', waiting_customer: 'Waiting for Customer', resolved: 'Resolved', closed: 'Closed' };
  const TICKET_CATS = { order: 'Order issue', payment: 'Payment / refund', account: 'Account & sign-in', seller: 'Seller concern', technical: 'Technical problem', safety: 'Safety / abuse', other: 'Other' };
  const REPORT_REASONS = { harassment: 'Harassment or threats', spam: 'Spam or scam', off_platform: 'Asked to pay outside MorionMarket', inappropriate: 'Inappropriate content', fake: 'Fake seller or fake order', other: 'Other concern' };

  let sessionEmail = '', sessionChecked = false, authHooked = false, inited = false;
  let convs = [], unread = {}, notifs = [], msgCache = {}, ticketCache = {}, ticketList = [];
  let msgSearch = '', msgSearchResults = null, convSearch = '', activeConv = '', activeTicket = '';
  let admTab = 'tickets', admTicketId = '', admTickets = [], admReports = [], admAudit = [], admStats = null;
  let admBadge = 0, admRefreshTimer = null;
  let outbox = loadOutbox();
  let presenceMap = {}, connState = 'connecting', typingName = '', typingClearTimer = null, typingSentAt = 0;
  let convChannel = null, convTypingFor = '', browserNotifOn = false, pushEnabled = false;
  try { browserNotifOn = localStorage.getItem(BROWSER_NOTIF_KEY) === '1'; } catch (e) { browserNotifOn = false; }
  const attachCache = {};
  let pollTimer = null;
  let rtChannels = [];

  function supa() {
    return (window.MMDB && window.MMDB.online && window.MMDB.client) ? window.MMDB.client : null;
  }
  function client() { return supa(); }
  function errText(err, fallback) {
    let s = String((err && err.message) || err || fallback || 'Something went wrong.');
    s = s.replace(/^[A-Za-z0-9_.]+: /, '').slice(0, 240);
    return s || fallback || 'Something went wrong.';
  }
  function safeKey(s) { return String(s || '').replace(/[.#$[\]]/g, '_'); }
  function chunk(arr, n) { const out = []; for (let i = 0; i < (arr || []).length; i += n) out.push(arr.slice(i, i + n)); return out; }

  function myEmail() { const u = typeof currentUser === 'function' ? currentUser() : null; return u ? em(u.email) : (sessionEmail || ''); }
  function myName() { const u = typeof currentUser === 'function' ? currentUser() : null; return u ? String(u.name || String(u.email || '').split('@')[0]) : ''; }
  function isAdminUser() { return typeof isAdmin === 'function' && isAdmin(); }
  function storeOf(c) { return (state.stores || []).find(s => s.id === c.store_id) || { id: c.store_id, name: 'Store', ownerEmail: '', slug: '', town: '' }; }
  function convRole(c) { const me = myEmail(); if (!c || !me) return ''; const owner = em(storeOf(c).ownerEmail || ''); if (owner && owner === me) return 'seller'; if (em(c.customer_email) === me) return 'customer'; if (isAdminUser()) return 'admin'; return ''; }
  function peerEmail(c) { return convRole(c) === 'customer' ? em(storeOf(c).ownerEmail || '') : em(c.customer_email || ''); }
  function isPeerOnline(c) { const pe = peerEmail(c); if (!pe) return false; return Object.keys(presenceMap || {}).some(k => em(k) === pe && (presenceMap[k] || []).length > 0); }
  function timeAgo(iso) { if (!iso) return ''; const t = new Date(iso).getTime(); if (Number.isNaN(t)) return ''; const s = Math.max(0, Math.round((Date.now() - t) / 1000)); if (s < 60) return 'just now'; if (s < 3600) return Math.floor(s / 60) + 'm ago'; if (s < 86400) return Math.floor(s / 3600) + 'h ago'; if (s < 604800) return Math.floor(s / 86400) + 'd ago'; return new Date(iso).toLocaleDateString('en-PH', { month: 'short', day: 'numeric' }); }
  function fmtTime(iso) { if (!iso) return ''; const d = new Date(iso); if (Number.isNaN(d.getTime())) return ''; return d.toLocaleString('en-PH', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }); }
  function bytesLabel(n) { const v = Number(n) || 0; if (v < 1024) return v + ' B'; if (v < 1048576) return Math.round(v / 1024) + ' KB'; return (Math.round((v / 1048576) * 10) / 10) + ' MB'; }
  function ctxLabel(c) { const t = c.context_type || 'store'; if (t === 'product') return 'Product: ' + (c.context_ref || 'item'); if (t === 'order') return 'Order ' + String(c.context_ref || '').slice(-8).toUpperCase(); if (t === 'storefront') return 'Storefront inquiry'; return 'Store inquiry'; }
  function ctxLink(c) { const t = c.context_type || 'store'; if (t === 'order' && c.context_ref) return '#/order/' + encodeURIComponent(c.context_ref); if (t === 'product' || t === 'storefront' || t === 'store') { const s = storeOf(c); if (s.slug && typeof sfStatus === 'function' && sfStatus(s) === 'published') return '#/storefront/' + encodeURIComponent(s.slug); } return '#/store/' + encodeURIComponent(c.store_id); }

  function loading(text) { return `<div class="panel mm-panel"><p class="mm-empty">${escH(text || 'Loading…')}</p></div>`; }
  function errorHtml(err) { const msg = errText(err); return `<div class="panel mm-panel"><h3>Could not load this page</h3><p style="color:var(--muted)">${escH(msg)}</p><button class="btn sm line" type="button" onclick="render()">Try again</button></div>`; }
  function liveGateHtml(extra) { return `<div class="panel mm-panel" style="text-align:center;max-width:600px;margin:0 auto"><p style="font-size:40px;margin:0">💬</p><h3>Messaging needs the live database</h3><p style="color:var(--muted)">Real messages are stored in the live MoryonMarket database. This browser is not signed in to the live account (demo mode or no live session). No fake conversations are shown.</p>${extra ? `<p class="formnote">${escH(extra)}</p>` : ''}<a class="btn sm line" href="#/account">Go to my account</a></div>`; }
  function connBadge() { const cls = !navigator.onLine || connState === 'offline' ? 'off' : connState === 'connected' ? 'ok' : 'warn'; const label = !navigator.onLine ? 'Offline' : connState === 'connected' ? 'Connected · live updates' : connState === 'offline' ? 'Offline · reconnecting' : 'Connecting…'; return `<span class="mm-conn ${cls}" id="mmConnState" data-mm-conn>${escH(label)}</span>`; }
  function refreshConnUi() { document.querySelectorAll('[data-mm-conn]').forEach(el => { const cls = !navigator.onLine || connState === 'offline' ? 'off' : connState === 'connected' ? 'ok' : 'warn'; const label = !navigator.onLine ? 'Offline' : connState === 'connected' ? 'Connected · live updates' : connState === 'offline' ? 'Offline · reconnecting' : 'Connecting…'; el.className = 'mm-conn ' + cls; el.textContent = label; }); }

  function loadOutbox() { try { const raw = localStorage.getItem(OUTBOX_KEY); const arr = JSON.parse(raw || '[]'); return Array.isArray(arr) ? arr : []; } catch (e) { return []; } }
  function saveOutbox() { try { localStorage.setItem(OUTBOX_KEY, JSON.stringify(outbox)); } catch (e) {} }
  function queueOutbox(row) { if (outbox.some(x => x.client_id === row.client_id)) return; outbox.push(row); saveOutbox(); }
  function isNetworkError(err) { if (typeof navigator !== 'undefined' && !navigator.onLine) return true; const m = String((err && err.message) || err || ''); return /failed to fetch|networkerror|load failed|fetch|network|timeout|abort/i.test(m) && !/permission|policy|row-level|jwt|rate|not allowed|too fast|slow down/i.test(m); }

  async function ensureSession() {
    const sc = supa();
    if (!sc) { sessionChecked = true; sessionEmail = ''; return ''; }
    hookAuth();
    if (sessionChecked && sessionEmail) return sessionEmail;
    try { const { data } = await sc.auth.getSession(); sessionEmail = em(data && data.session && data.session.user ? data.session.user.email : ''); } catch (e) { sessionEmail = ''; }
    sessionChecked = true;
    return sessionEmail;
  }
  function hookAuth() {
    const sc = supa();
    if (!sc || authHooked) return;
    authHooked = true;
    try {
      sc.auth.onAuthStateChange((event, session) => {
        const next = session && session.user ? em(session.user.email) : '';
        if (event === 'SIGNED_OUT') {
          sessionEmail = ''; sessionChecked = true; inited = false;
          leaveAllChannels(); resetCaches();
        } else if (next && next !== sessionEmail) {
          sessionEmail = next; sessionChecked = true; inited = false;
          resetCaches();
        }
      });
    } catch (e) {}
  }
  function resetCaches() { convs = []; unread = {}; notifs = []; msgCache = {}; ticketCache = {}; ticketList = []; searchResultsReset(); activeConv = ''; activeTicket = ''; admTicketId = ''; admTickets = []; admReports = []; admAudit = []; admStats = null; presenceMap = {}; typingName = ''; Object.keys(attachCache).forEach(k => delete attachCache[k]); refreshBadge(); }
  function searchResultsReset() { msgSearch = ''; msgSearchResults = null; }
  function leaveAllChannels() {
    (rtChannels || []).forEach(ch => { try { ch.unsubscribe(); } catch (e) {} });
    rtChannels = [];
    leaveConvChannel();
  }
  function isOnMessagingRoute() { if (typeof routeInfo !== 'function') return false; const p = routeInfo().path || ''; return p === 'messages' || p.indexOf('messages/') === 0 || p === 'support' || p.indexOf('support/') === 0 || /^admin(\/|\?|$)/.test(p); }

  async function loadConvs() {
    const sc = supa(); if (!sc) return;
    const mine = myEmail(); if (!mine) { convs = []; return; }
    try {
      const { data, error } = await sc.from('conversations').select('*').order('last_message_at', { ascending: false }).limit(200);
      if (error) throw error;
      convs = (data || []).filter(c => convRole(c));
    } catch (e) { convs = []; }
  }
  async function loadUnread() {
    const sc = supa(); if (!sc) return;
    const mine = myEmail(); if (!mine) { unread = {}; return; }
    const ids = (convs || []).filter(c => ['customer', 'seller'].includes(convRole(c))).map(c => c.id);
    const map = {};
    try {
      for (const part of chunk(ids, 40)) {
        const { data, error } = await sc.from('messages').select('conversation_id, sender_email').in('conversation_id', part).is('read_at', null).is('deleted_at', null);
        if (error) continue;
        (data || []).forEach(m => { if (em(m.sender_email) !== mine) map[m.conversation_id] = (map[m.conversation_id] || 0) + 1; });
      }
    } catch (e) {}
    unread = map; refreshBadge();
  }
  async function loadNotifs() {
    const sc = supa(); if (!sc) return;
    const mine = myEmail(); if (!mine) { notifs = []; return; }
    try {
      const { data, error } = await sc.from('communication_notifications').select('*').order('created_at', { ascending: false }).limit(40);
      if (error) throw error;
      notifs = (data || []).filter(n => em(n.recipient_email) === mine || isAdminUser()).slice(0, 40);
    } catch (e) { notifs = []; }
  }
  async function loadConversation(id) {
    const sc = supa(); if (!sc) return;
    if (!convs.length || !convs.some(x => x.id === id)) await loadConvs();
    if (!msgCache[id] || !msgCache[id].loaded) {
      try {
        const { data, error } = await sc.from('messages').select('*').eq('conversation_id', id).order('created_at', { ascending: false }).limit(PAGE);
        if (error) throw error;
        const items = (data || []).slice().reverse();
        msgCache[id] = { items: items, loaded: true, hasMore: items.length === PAGE, oldest: items.length ? items[0].created_at : '' };
      } catch (e) { msgCache[id] = { items: [], loaded: true, hasMore: false, oldest: '' }; }
    }
    try { await sc.rpc('comm_rpc_mark_delivered', { p_conversation: id }); } catch (e) {}
  }
  async function loadOlder(convId) {
    const sc = supa(); const cache = msgCache[convId]; if (!sc || !cache || !cache.hasMore || cache.loadingOlder) return;
    cache.loadingOlder = true;
    try {
      const { data, error } = await sc.from('messages').select('*').eq('conversation_id', convId).lt('created_at', cache.oldest).order('created_at', { ascending: false }).limit(PAGE + 1);
      if (error) throw error;
      const all = (data || []).slice().reverse();
      const older = all.filter(m => String(m.created_at || '') < String(cache.oldest || ''));
      cache.items = older.concat(cache.items); cache.hasMore = all.length >= PAGE; if (older.length) cache.oldest = older[0].created_at;
    } catch (e) { toastMsg('Could not load older messages.', 'bad'); }
    cache.loadingOlder = false;
  }
  async function reloadLatest(convId) {
    const sc = supa(); if (!sc) return;
    try {
      const { data, error } = await sc.from('messages').select('*').eq('conversation_id', convId).order('created_at', { ascending: false }).limit(PAGE);
      if (error) throw error;
      const fresh = (data || []).slice().reverse();
      const cache = msgCache[convId] || { items: [], loaded: true, hasMore: false, oldest: '' };
      const byId = new Map(cache.items.map(m => [m.id, m]));
      fresh.forEach(m => byId.set(m.id, m));
      cache.items = Array.from(byId.values()).sort((a, b) => String(a.created_at || '').localeCompare(String(b.created_at || '')) || String(a.id).localeCompare(String(b.id)));
      if (!cache.oldest && cache.items.length) cache.oldest = cache.items[0].created_at;
      cache.loaded = true; msgCache[convId] = cache;
    } catch (e) {}
  }
  async function loadTickets() {
    const sc = supa(); if (!sc) return;
    const mine = myEmail(); if (!mine) { ticketList = []; return; }
    try {
      const { data, error } = await sc.from('support_tickets').select('*').order('updated_at', { ascending: false }).limit(200);
      if (error) throw error;
      ticketList = data || [];
    } catch (e) { ticketList = []; }
  }
  async function loadTicket(id) {
    const sc = supa(); if (!sc || !id) return;
    try {
      const [{ data: t, error: te }, { data: msgs, error: me }] = await Promise.all([
        sc.from('support_tickets').select('*').eq('id', id).maybeSingle(),
        sc.from('support_messages').select('*').eq('ticket_id', id).order('created_at', { ascending: true })
      ]);
      if (te) throw te;
      if (me) throw me;
      ticketCache[id] = { ticket: t || null, messages: msgs || [] };
    } catch (e) { ticketCache[id] = { ticket: null, messages: [] }; }
  }
  async function searchMessages(q) {
    const sc = supa(); if (!sc) return [];
    const clean = String(q || '').replace(/[%_*,()]/g, ' ').trim(); if (!clean) return [];
    const ids = (convs || []).map(c => c.id); if (!ids.length) return [];
    const lc = clean.toLowerCase(); const out = [];
    try {
      for (const part of chunk(ids, 30)) {
        const { data, error } = await sc.from('messages').select('*').in('conversation_id', part).ilike('body', '%' + clean + '%').order('created_at', { ascending: false }).limit(50);
        if (error) continue;
        (data || []).forEach(m => { if (m && m.body && String(m.body).toLowerCase().indexOf(lc) >= 0) out.push(m); });
      }
    } catch (e) {}
    out.sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
    return out.slice(0, 50);
  }

  function setConn(state) { connState = state; refreshConnUi(); }

  async function init() {
    const sc = supa(); if (!sc) return;
    await ensureSession();
    if (!sessionEmail) return;
    if (inited) return;
    inited = true;
    leaveAllChannels();
    setupRealtime();
    setupPolling();
    try { await flushOutbox(); } catch (e) {}
    try { await loadConvs(); await loadUnread(); await loadNotifs(); refreshBadge(); } catch (e) {}
  }

  // Realtime: Postgres Changes honor table RLS. Each user only receives rows they may read.
  function setupRealtime() {
    const sc = supa(); if (!sc || !sessionEmail) return;
    leaveAllChannels();
    const ch = sc.channel('mm-db-' + safeKey(myEmail()) + '-' + Math.random().toString(36).slice(2, 8), { config: { broadcast: { self: false } } });
    ch.on('postgres_changes', { event: '*', schema: 'public', table: 'conversations' }, payload => {
      if (payload.eventType === 'DELETE') { const id = payload.old && payload.old.id; if (id) { convs = convs.filter(c => c.id !== id); repaint(); } return; }
      onConvUpsert(payload.new);
    });
    ch.on('postgres_changes', { event: '*', schema: 'public', table: 'communication_notifications' }, payload => {
      if (payload.eventType === 'DELETE') { const id = payload.old && payload.old.id; notifs = notifs.filter(n => n.id !== id); repaint(); return; }
      if (payload.eventType === 'INSERT') onNotificationInsert(payload.new);
      else if (payload.eventType === 'UPDATE') { const row = payload.new; const i = notifs.findIndex(n => n.id === row.id); if (i >= 0) notifs[i] = Object.assign({}, notifs[i], row); repaint(); }
    });
    ch.on('postgres_changes', { event: '*', schema: 'public', table: 'support_tickets' }, payload => {
      if (payload.eventType === 'DELETE') { const id = payload.old && payload.old.id; ticketList = ticketList.filter(t => t.id !== id); admTickets = admTickets.filter(t => t.id !== id); scheduleAdminRefresh(); repaint(); return; }
      onTicketEvent(payload.new);
    });
    ch.on('postgres_changes', { event: '*', schema: 'public', table: 'support_messages' }, payload => {
      if (payload.eventType === 'DELETE') { const id = payload.old && payload.old.ticket_id; if (id) loadTicket(id).then(repaint).catch(() => {}); return; }
      onSupportMessageInsert(payload.new);
    });
    ch.subscribe(status => {
      if (status === 'SUBSCRIBED') { setConn('connected'); refreshActiveConvChannel(); }
      else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') setConn('reconnecting');
    });
    rtChannels.push(ch);
  }
  function refreshActiveConvChannel() { if (activeConv && convTypingFor === activeConv) { joinConvChannel(activeConv); } }
  function setupPolling() { if (pollTimer) return; pollTimer = setInterval(() => { if (!sessionEmail || document.visibilityState !== 'visible') return; if (connState !== 'connected' && isOnMessagingRoute() && (activeConv || activeTicket || admTicketId || document.getElementById('mmApp') || document.getElementById('mmAdminApp'))) syncAll(false); }, 15000); }
  let syncBusy = false;
  async function syncAll(showNote) {
    if (syncBusy || !sessionEmail || !supa()) return;
    syncBusy = true;
    try {
      await flushOutbox(); await loadConvs(); await loadUnread(); await loadNotifs();
      if (activeConv && msgCache[activeConv]) await reloadLatest(activeConv);
      if (activeTicket) await loadTicket(activeTicket);
      if (admTicketId) await loadTicket(admTicketId);
      repaint();
      if (showNote && connState === 'connected') toastMsg('Reconnected. Messages are up to date.', 'ok');
    } catch (e) {}
    syncBusy = false;
  }
  async function flushOutbox() {
    const sc = supa(); if (!sc || !outbox.length || !navigator.onLine || !sessionEmail) return;
    const pend = outbox.slice();
    for (const row of pend) {
      try {
        const { error } = await sc.from('messages').insert({
          conversation_id: row.conversation_id, sender_email: row.sender_email, body: row.body || '', client_id: row.client_id
        });
        if (error && String(error.code || '') !== '23505') throw error;
        outbox = outbox.filter(x => x.client_id !== row.client_id); saveOutbox();
        await reloadLatest(row.conversation_id);
      } catch (e) { if (isNetworkError(e)) break; }
    }
    repaint();
  }

  function upsertLocalMessage(row) {
    if (!row || !row.id) return;
    const id = row.conversation_id; const cache = msgCache[id];
    if (!cache || !cache.loaded) return;
    const idx = cache.items.findIndex(m => m.id === row.id || (row.client_id && m.client_id && m.client_id === row.client_id && em(m.sender_email) === em(row.sender_email)));
    if (idx >= 0) cache.items[idx] = Object.assign({}, cache.items[idx], row); else cache.items.push(row);
    cache.items.sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)) || String(a.id).localeCompare(String(b.id)));
  }
  function onMessageInsert(row) {
    if (!row || !row.id) return;
    upsertLocalMessage(row);
    const conv = convs.find(x => x.id === row.conversation_id);
    if (conv) { conv.last_message_at = row.created_at; conv.last_message_preview = row.body ? String(row.body).slice(0, 160) : '[Attachment] ' + (row.attachment_name || ''); conv.last_sender_email = row.sender_email; convs.sort((a, b) => String(b.last_message_at || '').localeCompare(String(a.last_message_at || ''))); }
    const mine = em(row.sender_email) === myEmail();
    if (!mine) { if (isViewingConv(row.conversation_id)) markRead(row.conversation_id); else loadUnread().then(repaint); }
    repaint();
    if (row.conversation_id === activeConv) { if (isViewingConv(activeConv)) markRead(activeConv); scrollChatBottom(); }
  }
  function onMessageUpdate(row) { if (!row) return; upsertLocalMessage(row); repaint(); }
  function onMessageDelete(oldRow) { if (!oldRow || !oldRow.id) return; const id = oldRow.conversation_id; if (!id || !msgCache[id]) return; msgCache[id].items = msgCache[id].items.filter(m => m.id !== oldRow.id); repaint(); }
  function onConvUpsert(row) { if (!row || !row.id) return; const idx = convs.findIndex(x => x.id === row.id); if (idx >= 0) convs[idx] = Object.assign({}, convs[idx], row); else if (convRole(row)) convs.unshift(row); convs.sort((a, b) => String(b.last_message_at || '').localeCompare(String(a.last_message_at || ''))); repaint(); scheduleAdminRefresh(); }
  function onTicketEvent(row) {
    if (!row || !row.id) return;
    if (ticketCache[row.id] && ticketCache[row.id].ticket) ticketCache[row.id].ticket = Object.assign({}, ticketCache[row.id].ticket, row);
    const i = ticketList.findIndex(t => t.id === row.id);
    if (i >= 0) ticketList[i] = Object.assign({}, ticketList[i], row); else if (em(row.customer_email) === myEmail() || isAdminUser()) ticketList.unshift(row);
    const ai = admTickets.findIndex(t => t.id === row.id);
    if (ai >= 0) admTickets[ai] = Object.assign({}, admTickets[ai], row); else if (isAdminUser()) admTickets.unshift(row);
    if (activeTicket === row.id) loadTicket(row.id).then(repaint).catch(() => {});
    if (admTicketId === row.id) loadTicket(row.id).then(paintAdmin).catch(() => {});
    scheduleAdminRefresh();
  }
  function onSupportMessageInsert(row) {
    if (!row) return;
    const tid = row.ticket_id;
    if (tid === activeTicket || tid === admTicketId) {
      const cache = ticketCache[tid];
      const visible = isAdminUser() || !row.is_internal;
      if (cache && visible && !cache.messages.some(m => m.id === row.id)) { cache.messages.push(row); cache.messages.sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)) || String(a.id).localeCompare(String(b.id))); }
      loadTicket(tid).then(() => { if (tid === admTicketId) paintAdmin(); else repaint(); }).catch(() => {});
    }
    scheduleAdminRefresh();
  }
  function onNotificationInsert(n) {
    if (!n) return;
    if (em(n.recipient_email) !== myEmail() && !isAdminUser()) return;
    if (em(n.recipient_email) === myEmail()) {
      if (!notifs.some(x => x.id === n.id)) notifs.unshift(n);
      if (notifs.length > 40) notifs.length = 40;
      const viewingConv = n.ref_type === 'conversation' && isViewingConv(n.ref_id);
      const viewingTicket = n.ref_type === 'support_ticket' && (activeTicket === n.ref_id || admTicketId === n.ref_id);
      if (!viewingConv && !viewingTicket) { toastMsg(n.title, 'ok'); maybeBrowserNotify(n); }
    }
    repaint(); scheduleAdminRefresh();
  }
  function maybeBrowserNotify(n) { if (!browserNotifOn || !('Notification' in window) || Notification.permission !== 'granted') return; if (document.visibilityState === 'visible') return; try { new Notification(n.title || 'MorionMarket', { body: n.body || '', tag: 'mm-' + n.id }); } catch (e) {} }
  function isViewingConv(id) { if (typeof routeInfo !== 'function') return false; const path = routeInfo().path || ''; return path === 'messages/' + id && document.visibilityState === 'visible'; }
  function markRead(convId) {
    const sc = supa(); if (!sc || !convId || !sessionEmail) return;
    const cache = msgCache[convId]; const now = nowIso();
    if (cache && cache.items) cache.items.forEach(m => { if (em(m.sender_email) !== myEmail()) { if (!m.delivered_at) m.delivered_at = now; if (!m.read_at) m.read_at = now; } });
    if (unread[convId]) { delete unread[convId]; refreshBadge(); }
    notifs.forEach(n => { if (em(n.recipient_email) === myEmail() && n.ref_type === 'conversation' && n.ref_id === convId) n.read = true; });
    repaint();
    try { sc.rpc('comm_rpc_mark_read', { p_conversation: convId }).then(() => {}, () => {}); } catch (e) {}
  }
  function scheduleAdminRefresh() { if (!document.getElementById('mmAdminApp')) return; if (admRefreshTimer) clearTimeout(admRefreshTimer); admRefreshTimer = setTimeout(() => { admRefreshTimer = null; if (document.getElementById('mmAdminApp')) loadAdmin().catch(() => {}); }, 600); }

  function totalUnread() { return Object.values(unread || {}).reduce((a, b) => a + (Number(b) || 0), 0); }
  function unreadNotifs() { return (notifs || []).filter(n => !n.read && em(n.recipient_email) === myEmail()).length; }
  function refreshBadge() { const total = totalUnread(); document.querySelectorAll('[data-mm-badge]').forEach(el => { el.textContent = total > 99 ? '99+' : String(total); el.hidden = total === 0; }); }

  // UI VIEW FUNCTIONS
  function messagesCenter() { if (!currentUser()) return portalGate('Messaging Center', 'Sign in to chat with sellers and see your conversations.', 'Ask about a product, a storefront or an order.'); return `<section class="block wrap"><div class="acc-head"><div><span class="kicker">Messaging Center</span><h2 style="margin:0">My conversations</h2><p style="margin:2px 0 0;color:var(--muted)">Chat with sellers about products, storefronts and your orders.</p></div><div style="margin-left:auto;display:flex;gap:8px;flex-wrap:wrap"><a class="btn sm line" href="#/support">Customer Support</a><a class="btn sm line" href="#/orders">My orders</a></div></div><div id="mmApp" class="mm-app">${loading('Loading your conversations…')}</div></section>`; }
  function sellerMessages() { if (!currentUser()) return portalGate('Seller Messaging Center', 'Sign in as a store owner to answer customer messages.'); const store = typeof myStore === 'function' ? myStore() : null; if (!store && !isAdminUser()) return portalDenied('Seller Messaging Center', 'Only approved store owners can open the seller messaging center.'); return `<section class="block wrap"><div class="acc-head"><div><span class="kicker">Seller Messaging Center</span><h2 style="margin:0">Customer messages${store ? ' · ' + escH(store.name) : ''}</h2><p style="margin:2px 0 0;color:var(--muted)">Answer product, storefront and order questions from real customers.</p></div><div style="margin-left:auto;display:flex;gap:8px;flex-wrap:wrap"><a class="btn sm line" href="#/seller">Seller dashboard</a><a class="btn sm line" href="#/seller/orders">Orders</a></div></div><div id="mmApp" class="mm-app">${loading('Loading customer conversations…')}</div></section>`; }
  function conversationView(id) { if (!currentUser()) return portalGate('Conversation', 'Sign in to open this conversation.'); return `<section class="block wrap"><div class="acc-head"><div><span class="kicker">Messaging Center</span><h2 style="margin:0">Conversation</h2></div><div style="margin-left:auto;display:flex;gap:8px;flex-wrap:wrap"><a class="btn sm line" href="#/messages">All messages</a><a class="btn sm line" href="#/support">Support</a></div></div><div id="mmApp" class="mm-app">${loading('Loading conversation…')}</div></section>`; }
  function supportCenter() { if (!currentUser()) return portalGate('Customer Support Center', 'Sign in to create a support request and follow your tickets.', 'Order, payment, account, seller and technical concerns.'); return `<section class="block wrap"><div class="acc-head"><div><span class="kicker">Customer Support Center</span><h2 style="margin:0">Support tickets</h2><p style="margin:2px 0 0;color:var(--muted)">Create a support request, attach a photo or file, and follow every reply.</p></div><div style="margin-left:auto;display:flex;gap:8px;flex-wrap:wrap"><a class="btn sm" href="#/support/new">New support request</a><a class="btn sm line" href="#/messages">Messages</a></div></div><div id="mmApp" class="mm-app">${loading('Loading your support tickets…')}</div></section>`; }
  function supportNew() { if (!currentUser()) return portalGate('New support request', 'Sign in to create a support request.'); return `<section class="block wrap"><div class="acc-head"><div><span class="kicker">Customer Support Center</span><h2 style="margin:0">New support request</h2></div><div style="margin-left:auto"><a class="btn sm line" href="#/support">Back to my tickets</a></div></div><div id="mmApp" class="mm-app">${loading('Loading form…')}</div></section>`; }
  function supportView(id) { if (!currentUser()) return portalGate('Support ticket', 'Sign in to view this support ticket.'); return `<section class="block wrap"><div class="acc-head"><div><span class="kicker">Customer Support Center</span><h2 style="margin:0">Support ticket</h2></div><div style="margin-left:auto;display:flex;gap:8px;flex-wrap:wrap"><a class="btn sm line" href="#/support">All tickets</a><a class="btn sm" href="#/support/new">New request</a></div></div><div id="mmApp" class="mm-app">${loading('Loading ticket…')}</div></section>`; }
  function adminSection() { queueMicrotask(() => { if (document.getElementById('mmAdminApp') && isAdminUser()) { loadAdmin().catch(err => { const el = document.getElementById('mmAdminApp'); if (el) el.innerHTML = errorHtml(err); }); } }); return `<div id="mmAdminApp" class="mm-app">${loading('Loading support dashboard…')}</div>`; }

  async function mount() {
    const app = document.getElementById('mmApp'); if (!app) return;
    if (!client()) { app.innerHTML = liveGateHtml(); return; }
    if (!currentUser()) return;
    app.innerHTML = loading('Checking your secure session…');
    const email = await ensureSession();
    if (!email || email !== myEmail()) { app.innerHTML = liveGateHtml('Sign out and sign in again on the live site to refresh your session.'); return; }
    await init();
    const info = typeof routeInfo === 'function' ? routeInfo() : { path: '' };
    const parts = String(info.path || '').split('/').filter(Boolean);
    if (!(parts[0] === 'messages' && parts[1])) leaveConvChannel();
    try {
      if (parts[0] === 'messages' && parts[1]) { activeConv = safeDecode(parts[1]); activeTicket = ''; await loadConversation(activeConv); paintConversation(); markRead(activeConv); joinConvChannel(activeConv); }
      else if (parts[0] === 'messages') { activeConv = ''; await Promise.all([loadConvs(), loadNotifs()]); await loadUnread(); paintCenter(false); }
      else if (parts[0] === 'seller' && parts[1] === 'messages') { activeConv = ''; await Promise.all([loadConvs(), loadNotifs()]); await loadUnread(); paintCenter(true); }
      else if (parts[0] === 'support' && parts[1] === 'new') { paintSupportNew(); }
      else if (parts[0] === 'support' && parts[1]) { activeTicket = safeDecode(parts[1]); await loadTicket(activeTicket); paintTicket(); }
      else if (parts[0] === 'support') { activeTicket = ''; await Promise.all([loadTickets(), loadNotifs(), loadUnread()]); paintSupportCenter(); }
    } catch (err) { app.innerHTML = errorHtml(err); }
  }
  function repaint() {
    const app = document.getElementById('mmApp'); const adm = document.getElementById('mmAdminApp');
    if (adm) { const ae = document.activeElement; const typing = ae && adm.contains(ae) && (ae.tagName === 'TEXTAREA' || (ae.tagName === 'INPUT' && !['file', 'checkbox', 'radio'].includes(ae.type))); if (!typing) paintAdmin(); return; }
    if (!app) return;
    const info = typeof routeInfo === 'function' ? routeInfo() : { path: '' };
    const parts = String(info.path || '').split('/').filter(Boolean);
    if (parts[0] === 'messages' && parts[1]) { if (activeConv) paintConversation(); return; }
    if (parts[0] === 'messages') { paintCenter(false); return; }
    if (parts[0] === 'seller' && parts[1] === 'messages') { paintCenter(true); return; }
    if (parts[0] === 'support' && parts[1] === 'new') return;
    if (parts[0] === 'support' && parts[1]) { paintTicket(); return; }
    if (parts[0] === 'support') { paintSupportCenter(); return; }
  }

  // Typing + presence: private Supabase Realtime channel conv:<uuid>.
  // realtime.messages RLS allows only conversation members and admins.
  function joinConvChannel(convId) {
    const sc = supa(); if (!sc || !convId || !sessionEmail) return;
    if (convTypingFor === convId && convChannel) return;
    leaveConvChannel();
    convTypingFor = convId; typingName = '';
    const key = myEmail() || 'me';
    const ch = sc.channel('conv:' + convId, { config: { private: true, broadcast: { self: false }, presence: { key: key } } });
    try {
      ch.on('postgres_changes', { event: '*', schema: 'public', table: 'messages', filter: 'conversation_id=eq.' + convId }, payload => {
        if (payload.eventType === 'INSERT') onMessageInsert(payload.new);
        else if (payload.eventType === 'UPDATE') onMessageUpdate(payload.new);
        else if (payload.eventType === 'DELETE') onMessageDelete(payload.old && payload.old.id ? payload.old : null);
      });
      ch.on('broadcast', { event: 'typing' }, msg => {
        const p = (msg && msg.payload) || {}; const conv = convs.find(x => x.id === convId); const peer = conv ? em(peerEmail(conv)) : '';
        const from = em(p.email || '');
        if (!peer || !from || from !== peer || from === myEmail()) return;
        const role = convRole(conv);
        const name = role === 'customer' ? (storeOf(conv).name || 'Seller') : (conv.customer_name || conv.customer_email || 'Customer');
        typingName = name;
        const el = document.getElementById('mmTyping'); if (el) el.textContent = typingName + ' is typing…';
        if (typingClearTimer) clearTimeout(typingClearTimer);
        typingClearTimer = setTimeout(() => { typingName = ''; const e2 = document.getElementById('mmTyping'); if (e2) e2.textContent = ''; }, 3500);
      });
      ch.on('presence', { event: 'sync' }, () => {
        const st = ch.presenceState() || {}; const map = {};
        Object.keys(st).forEach(k => { (st[k] || []).forEach(meta => { const e = em(meta && meta.email); if (e) { if (!map[e]) map[e] = []; map[e].push(meta); } }); });
        presenceMap = map; updatePresenceUi();
      });
    } catch (e) {}
    ch.subscribe(status => {
      if (status === 'SUBSCRIBED') {
        try { ch.track({ email: myEmail(), name: myName() || 'Someone', at: Date.now() }).catch(() => {}); } catch (e) {}
      }
    });
    convChannel = ch;
  }
  function leaveConvChannel() {
    if (convChannel) {
      try { convChannel.untrack(); } catch (e) {}
      try { convChannel.unsubscribe(); } catch (e) {}
      const i = rtChannels.indexOf(convChannel); if (i >= 0) rtChannels.splice(i, 1);
    }
    convChannel = null; convTypingFor = ''; typingName = ''; presenceMap = {};
    if (typingClearTimer) { clearTimeout(typingClearTimer); typingClearTimer = null; }
    const el = document.getElementById('mmTyping'); if (el) el.textContent = '';
  }
  function sendTyping() {
    if (!convChannel || !convTypingFor) return;
    const now = Date.now(); if (now - typingSentAt < 1500) return; typingSentAt = now;
    try { convChannel.send({ type: 'broadcast', event: 'typing', payload: { email: myEmail(), name: myName() || 'Someone', at: now } }).catch(() => {}); } catch (e) {}
  }
  function updatePresenceUi() { const dot = document.getElementById('mmPeerDot'); const txt = document.getElementById('mmPeerPresenceText'); if (!dot || !txt) return; const conv = convs.find(x => x.id === activeConv); if (!conv) return; const online = isPeerOnline(conv); dot.className = 'mm-dot' + (online ? ' on' : ''); txt.textContent = online ? 'Online now' : 'Offline'; }

  function notifsPanelHtml() { const mine = (notifs || []).filter(n => em(n.recipient_email) === myEmail() || isAdminUser()); if (!mine.length) return ''; const unreadCount = mine.filter(n => !n.read).length; return `<div class="mm-panel"><div class="mm-tools" style="align-items:center;justify-content:space-between"><h3 style="margin:0">Notifications ${unreadCount ? `<span class="mm-chip warn">${unreadCount} unread</span>` : ''}</h3><div style="display:flex;gap:6px;flex-wrap:wrap">${browserNotifBtnHtml()}<button class="btn sm line" type="button" data-mm-notifs-read ${unreadCount ? '' : 'disabled'}>Mark all read</button></div></div><div class="mm-notifs">${mine.slice(0, 8).map(n => `<div class="mm-notif ${n.read ? '' : 'unread'}"><b>${escH(n.title)}</b> <small>${escH(timeAgo(n.created_at))}</small><div>${escH(n.body || '')}</div></div>`).join('')}</div></div>`; }
  function browserNotifBtnHtml() { if (!('Notification' in window)) return '<span class="formnote">Browser alerts are not supported here. Push is an optional integration.</span>'; if (Notification.permission === 'granted') return `<button class="btn sm line" type="button" data-mm-browser-notif>${browserNotifOn ? '🔔 Browser alerts on' : '🔕 Browser alerts off'}</button>`; return '<button class="btn sm line" type="button" data-mm-browser-notif>Enable browser alerts</button>'; }
  function filteredConvs(sellerMode) { let list = convs.filter(c => { const role = convRole(c); if (sellerMode) return role === 'seller' || (isAdminUser() && role === 'seller'); if (isAdminUser()) return role !== ''; return role === 'customer'; }); const q = convSearch.trim().toLowerCase(); if (q) list = list.filter(c => { const s = storeOf(c); return [s.name, c.customer_name, c.customer_email, c.subject, c.last_message_preview, ctxLabel(c), c.context_ref].join(' ').toLowerCase().includes(q); }); return list; }
  function convCardHtml(c) { const s = storeOf(c); const role = convRole(c); const name = role === 'customer' ? s.name : (c.customer_name || c.customer_email); const n = unread[c.id] || 0; return `<a class="mm-conv ${c.id === activeConv ? 'on' : ''}" href="#/messages/${encodeURIComponent(c.id)}"><div class="mm-conv-head"><span class="mm-conv-name">${escH(name)}</span><span class="mm-conv-time">${escH(timeAgo(c.last_message_at))}</span></div><div class="mm-conv-prev">${escH(c.last_message_preview || 'No messages yet.')}</div><div class="mm-conv-meta"><span class="mm-chip ctx">${escH(ctxLabel(c))}</span>${n ? `<span class="mm-unread">${n}</span>` : ''}</div></a>`; }
  function paintCenter(sellerMode) { const app = document.getElementById('mmApp'); if (!app) return; const list = filteredConvs(sellerMode); app.innerHTML = `<div class="mm-panel"><div class="mm-tools" style="align-items:center;justify-content:space-between"><div class="mm-status-row">${connBadge()}</div><div class="mm-status-row">${browserNotifBtnHtml()}</div></div></div>${notifsPanelHtml()}<div class="mm-panel"><div class="mm-tools"><input class="input" id="mmConvSearch" type="search" placeholder="Search conversations…" value="${escH(convSearch)}"><form id="mmSearchForm" style="display:flex;gap:6px"><input class="input" id="mmMsgSearch" name="q" type="search" placeholder="Search message text…" value="${escH(msgSearch)}"><button class="btn sm line" type="submit">Search</button></form></div>${msgSearchResults ? `<div class="mm-panel"><div class="mm-tools" style="justify-content:space-between"><b>Search results (${msgSearchResults.length})</b><button class="btn sm line" type="button" data-mm-search-clear>Clear</button></div>${msgSearchResults.length ? msgSearchResults.map(m => `<a class="mm-conv" href="#/messages/${encodeURIComponent(m.conversation_id)}"><div class="mm-conv-prev">${escH(m.body)}</div><div class="mm-conv-meta"><span class="mm-chip">${escH(fmtTime(m.created_at))}</span></div></a>`).join('') : '<p class="mm-empty">No messages found.</p>'}</div>` : ''}${list.length ? `<div class="mm-conv-list">${list.map(convCardHtml).join('')}</div>` : `<p class="mm-empty">No conversations yet.</p>`}</div>`; }
  function ticksHtml(m) { if (m._pending) return '<span class="mm-tick">Sending…</span>'; if (m.read_at) return '<span class="mm-tick read">✓✓ Read</span>'; if (m.delivered_at) return '<span class="mm-tick delivered">✓✓ Delivered</span>'; return '<span class="mm-tick">✓ Sent</span>'; }
  function msgHtml(m, opts) { const mine = em(m.sender_email) === myEmail(); const deleted = !!m.deleted_at; const who = mine ? '' : `<span class="mm-msg-who">${escH(m.sender_role === 'seller' ? storeOf(opts.conv).name : m.sender_role === 'admin' ? 'MorionMarket admin' : (opts.conv.customer_name || 'Customer'))}</span>`; const att = (!deleted && m.attachment_path) ? `<span class="mm-att note" data-mm-att="${escH(m.attachment_path)}" data-mm-att-name="${escH(m.attachment_name || 'file')}" data-mm-att-type="${escH(m.attachment_type || '')}">Loading attachment…</span>` : ''; const body = deleted ? '<span class="mm-msg-body">This message was deleted.</span>' : (m.body ? `<span class="mm-msg-body">${escH(m.body)}</span>` : ''); const canDel = !deleted && !m._pending && (mine || opts.adminMode); return `<div class="mm-msg ${mine ? 'mine' : ''} ${deleted ? 'deleted' : ''}" data-mm-msg="${escH(m.id || m.client_id || '')}">${who}${body}${att}<div class="mm-msg-foot"><span>${escH(fmtTime(m.created_at))}</span>${mine && !opts.adminMode && !m._pending ? ticksHtml(m) : ''}${m._pending ? ticksHtml(m) : ''}${canDel ? `<button type="button" class="mm-del" data-mm-del-msg="${escH(m.id)}">Delete</button>` : ''}</div></div>`; }
  function reportBoxHtml(convId) {
    return `<details class="mm-panel" id="mmReportBox" style="margin-top:8px"><summary style="cursor:pointer;font-size:13px">Report this conversation</summary><form id="mmReportForm" data-mm-conv="${escH(convId)}" style="display:grid;gap:8px;margin-top:8px"><label class="field"><span>Reason</span><select class="input" name="reason" required>${Object.keys(REPORT_REASONS).map(k => `<option value="${k}">${escH(REPORT_REASONS[k])}</option>`).join('')}</select></label><label class="field"><span>Details (optional)</span><textarea class="input" name="details" rows="2" maxlength="1000"></textarea></label><div class="mm-status-row"><button class="btn sm line" type="submit">Send report</button></div><p class="formnote">Reports are visible only to you and the MorionMarket admin.</p></form></details>`;
  }
  function paintConversation() {
    const app = document.getElementById('mmApp'); if (!app) return;
    const convId = activeConv; const conv = convs.find(c => c.id === convId); const cache = msgCache[convId];
    if (!conv) { app.innerHTML = `<div class="panel mm-panel"><h3>Conversation not found</h3><p style="color:var(--muted)">This conversation does not exist.</p><a class="btn sm line" href="#/messages">Back to messages</a></div>`; return; }
    const msgs = (cache && cache.items) || []; const pending = outbox.filter(x => x.conversation_id === convId).map(x => Object.assign({}, x, { _pending: true, created_at: nowIso() })); const thread = msgs.concat(pending);
    const role = convRole(conv); const s = storeOf(conv); const title = role === 'customer' ? s.name : (conv.customer_name || conv.customer_email || 'Customer');
    app.innerHTML = `<div class="mm-panel mm-chat"><div class="mm-chat-head"><a class="btn sm line" href="#/messages">← Back</a><div class="mm-grow"><h3>${escH(title)}</h3><div style="font-size:12px;color:var(--muted)"><span class="mm-dot" id="mmPeerDot"></span> <span id="mmPeerPresenceText">Offline</span> · ${escH(ctxLabel(conv))}</div></div><div class="mm-status-row">${connBadge()}</div></div><div class="mm-msgs" id="mmMsgs">${thread.length ? thread.map(m => msgHtml(m, { conv, adminMode: isAdminUser() && role === 'admin' })).join('') : '<p class="mm-empty">No messages yet.</p>'}</div><div class="mm-typing" id="mmTyping"></div><form class="mm-composer" id="mmComposerForm" data-mm-conv="${escH(convId)}"><div class="mm-composer-row"><textarea class="input" name="body" id="mmComposerInput" rows="2" maxlength="4000" placeholder="Write a message…"></textarea><label class="btn sm line mm-attach-btn">📎 Attach<input type="file" id="mmFileInput" accept="image/jpeg,image/png,image/webp,image/gif,application/pdf,text/plain"></label><button class="btn sm" type="submit" id="mmSendBtn">Send</button></div><div class="formnote" id="mmFileName">Attachments: JPG, PNG, WEBP, GIF, PDF or TXT, up to 4 MB.</div></form>${reportBoxHtml(convId)}</div>`;
    hydrateAttachments(document.getElementById('mmMsgs')); updatePresenceUi(); scrollChatBottom();
  }
  function scrollChatBottom() { const box = document.getElementById('mmMsgs'); if (box) box.scrollTop = box.scrollHeight; }
  async function hydrateAttachments(root) { if (!root) return; const els = Array.from(root.querySelectorAll('[data-mm-att]')); for (const el of els) { const path = el.getAttribute('data-mm-att'); const name = el.getAttribute('data-mm-att-name') || 'file'; const type = el.getAttribute('data-mm-att-type') || ''; if (!path) continue; try { const url = await signedUrl(path); el.innerHTML = ''; el.classList.remove('note'); if (/^image\//i.test(type)) { const a = document.createElement('a'); a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer'; const img = document.createElement('img'); img.src = url; img.alt = name; img.loading = 'lazy'; a.appendChild(img); el.appendChild(a); } else { const a = document.createElement('a'); a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.textContent = '📎 ' + name; el.appendChild(a); } } catch (e) { el.classList.add('note'); el.textContent = 'Attachment unavailable.'; } } }
  async function sessionToken() {
    const sc = supa(); if (!sc) return '';
    try { const { data } = await sc.auth.getSession(); return (data && data.session && data.session.access_token) ? data.session.access_token : ''; } catch (e) { return ''; }
  }
  async function signedUrl(path) {
    const hit = attachCache[path]; if (hit && hit.exp > Date.now() + 120000) return hit.url;
    const token = await sessionToken(); if (!token) throw new Error('Sign in to view this attachment.');
    const r = await fetch('/api/chat/attachment-url', { method: 'POST', headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token }, body: JSON.stringify({ path: path }) });
    if (!r.ok) { let msg = 'Attachment unavailable.'; try { const j = await r.json(); if (j && j.error) msg = j.error; } catch (e) {} throw new Error(msg); }
    const j = await r.json();
    if (!j || !j.url) throw new Error('Attachment unavailable.');
    attachCache[path] = { url: j.url, exp: Date.now() + (Number(j.expiresInSeconds) || 900) * 1000 };
    return j.url;
  }
  function validateFile(file) { if (!file) return 'Choose a file first.'; if (!ALLOWED_TYPES.includes(file.type)) return 'File type not allowed.'; if (file.size > MAX_BYTES) return 'File is too large. Maximum size is 4 MB.'; if (!file.size) return 'That file is empty.'; return ''; }
  function attName(name) { let s = String(name || '').replace(/^.*[\\/]/, '').replace(/[\u0000-\u001f\u007f]/g, ''); s = s.replace(/[\\/:*?"<>|]/g, '_').trim(); if (!s) s = 'file'; return s.slice(0, 160); }
  async function uploadAttachment(kind, id, file) {
    const token = await sessionToken();
    if (!token) throw new Error('Sign in to attach a file.');
    const r = await fetch('/api/chat/attachment-upload?kind=' + encodeURIComponent(kind) + '&id=' + encodeURIComponent(id), { method: 'POST', headers: { 'Content-Type': file.type, 'Authorization': 'Bearer ' + token }, body: file });
    if (!r.ok) { let msg = r.status === 413 ? 'File is too large. Maximum size is 4 MB.' : 'Could not upload the file.'; try { const j = await r.json(); if (j && j.error) msg = j.error; } catch (e) {} throw new Error(msg); }
    const j = await r.json();
    if (!j || !j.path) throw new Error('Could not upload the file.');
    return j.path;
  }
  async function removeUploaded(path) {
    if (!path) return;
    try { const token = await sessionToken(); if (!token) return; await fetch('/api/chat/attachment-delete', { method: 'POST', headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token }, body: JSON.stringify({ path: path }) }); } catch (e) {}
  }

  function paintSupportCenter() { const app = document.getElementById('mmApp'); if (!app) return; const admin = isAdminUser(); const list = admin ? ticketList : ticketList.filter(t => em(t.customer_email) === myEmail()); app.innerHTML = `<div class="mm-panel"><div class="mm-tools" style="justify-content:space-between;align-items:center;margin:0"><div class="mm-status-row">${connBadge()}<span class="mm-chip">${list.length} ticket${list.length === 1 ? '' : 's'}</span></div><div class="mm-status-row"><button class="btn sm" type="button" data-mm-new-ticket>+ New support request</button></div></div></div>${notifsPanelHtml()}<div class="mm-panel">${list.length ? list.map(t => `<a class="mm-ticket-card" href="#/support/${encodeURIComponent(t.id)}" style="text-decoration:none;color:inherit"><div class="mm-grow"><b>${escH(t.subject)}</b><div class="mm-ticket-ref">${escH(t.ref || '')} · ${escH(TICKET_CATS[t.category] || t.category)} · ${escH(TICKET_STATUS[t.status] || t.status)}</div></div></a>`).join('') : '<p class="mm-empty">No support tickets yet.</p>'}</div>`; }
  function paintSupportNew() { const app = document.getElementById('mmApp'); if (!app) return; app.innerHTML = `<div class="mm-panel"><h3>Create a support request</h3><form id="mmTicketNewForm" style="display:grid;gap:10px"><label class="field"><span>Category</span><select class="input" name="category" required>${Object.keys(TICKET_CATS).map(k => `<option value="${k}">${escH(TICKET_CATS[k])}</option>`).join('')}</select></label><label class="field"><span>Subject</span><input class="input" name="subject" required minlength="3" maxlength="160"></label><label class="field"><span>Describe the problem</span><textarea class="input" name="description" required maxlength="4000" rows="5"></textarea></label><label class="field"><span>Attachment (optional)</span><input type="file" id="mmTicketFile" accept="image/jpeg,image/png,image/webp,image/gif,application/pdf,text/plain"></label><div class="mm-status-row"><button class="btn" type="submit" id="mmTicketCreateBtn">Create support request</button><a class="btn line" href="#/support">Cancel</a></div></form></div>`; }
  function ticketMsgHtml(m) { const att = m.attachment_path ? `<span class="mm-att note" data-mm-att="${escH(m.attachment_path)}" data-mm-att-name="${escH(m.attachment_name || 'file')}" data-mm-att-type="${escH(m.attachment_type || '')}">Loading attachment…</span>` : ''; return `<div class="mm-msg ${em(m.sender_email) === myEmail() ? 'mine' : ''}"><span class="mm-msg-who">${escH(m.is_internal ? 'Internal note' : (m.sender_role === 'admin' ? 'MorionMarket admin' : 'Customer'))}</span><span class="mm-msg-body">${escH(m.body || '')}</span>${att}<div class="mm-msg-foot"><span>${escH(fmtTime(m.created_at))}</span></div></div>`; }
  function paintTicket() {
    const app = document.getElementById('mmApp'); if (!app) return;
    const cache = ticketCache[activeTicket]; const t = cache && cache.ticket;
    if (!t) { app.innerHTML = `<div class="panel mm-panel"><h3>Ticket not found</h3><a class="btn sm line" href="#/support">Back</a></div>`; return; }
    const msgs = (cache.messages || []).filter(m => isAdminUser() || !m.is_internal);
    app.innerHTML = `<div class="mm-panel"><div class="mm-tools" style="justify-content:space-between;align-items:center"><div class="mm-status-row"><b>${escH(t.ref || '')}</b><span class="mm-chip">${escH(TICKET_STATUS[t.status] || t.status)}</span></div><div class="mm-status-row">${connBadge()}<a class="btn sm line" href="#/support">All tickets</a></div></div><h3 style="margin:4px 0">${escH(t.subject)}</h3></div><div class="mm-panel mm-chat"><div class="mm-msgs" id="mmTicketMsgs">${msgs.map(ticketMsgHtml).join('')}</div><form class="mm-composer" id="mmTicketReplyForm" data-mm-ticket="${escH(t.id)}" data-mm-admin="${isAdminUser() ? '1' : '0'}"><div class="mm-composer-row"><textarea class="input" name="body" rows="2" maxlength="4000" placeholder="${isAdminUser() ? 'Reply to the customer…' : 'Add more details…'}"></textarea><label class="btn sm line mm-attach-btn">📎 Attach<input type="file" id="mmTicketReplyFile" accept="image/jpeg,image/png,image/webp,image/gif,application/pdf,text/plain"></label><button class="btn sm" type="submit">Send reply</button></div>${isAdminUser() ? `<label class="formnote" style="display:flex;gap:6px;align-items:center;margin-top:6px"><input type="checkbox" name="internal" id="mmInternalNote"> Internal note (hidden from the customer, no attachments)</label>` : ''}</form></div>`;
    hydrateAttachments(document.getElementById('mmTicketMsgs')); const box = document.getElementById('mmTicketMsgs'); if (box) box.scrollTop = box.scrollHeight;
  }
  function adminTicketHtml() {
    const cache = ticketCache[admTicketId]; const t = cache && cache.ticket;
    if (!t) return `<div class="mm-panel"><button class="btn sm line" type="button" data-mm-adm-back>← Back to tickets</button><p class="mm-empty">Loading ticket…</p></div>`;
    const msgs = cache.messages || [];
    const statusBtns = Object.keys(TICKET_STATUS).map(k => `<button class="btn sm line" type="button" data-mm-adm-ticket-set="${k}" data-mm-ticket-id="${escH(t.id)}" ${t.status === k ? 'disabled' : ''}>${escH(TICKET_STATUS[k])}</button>`).join('');
    return `<div class="mm-panel"><div class="mm-tools" style="justify-content:space-between;align-items:center"><button class="btn sm line" type="button" data-mm-adm-back>← Back to tickets</button><span class="mm-chip">${escH(TICKET_STATUS[t.status] || t.status)}</span></div><h3 style="margin:6px 0">${escH(t.ref || '')} · ${escH(t.subject)}</h3><p style="color:var(--muted);margin:0">From ${escH(t.customer_name || t.customer_email)} · ${escH(TICKET_CATS[t.category] || t.category)}</p><div class="mm-status-row" style="margin-top:8px">${statusBtns}</div></div><div class="mm-panel mm-chat"><div class="mm-msgs" id="mmAdminTicketMsgs">${msgs.map(ticketMsgHtml).join('')}</div><form class="mm-composer" id="mmTicketReplyForm" data-mm-ticket="${escH(t.id)}" data-mm-admin="1"><div class="mm-composer-row"><textarea class="input" name="body" rows="2" maxlength="4000" placeholder="Reply to the customer or add an internal note…"></textarea><label class="btn sm line mm-attach-btn">📎 Attach<input type="file" id="mmTicketReplyFile" accept="image/jpeg,image/png,image/webp,image/gif,application/pdf,text/plain"></label><button class="btn sm" type="submit">Send</button></div><label class="formnote" style="display:flex;gap:6px;align-items:center;margin-top:6px"><input type="checkbox" name="internal" id="mmInternalNote"> Internal note (hidden from the customer, no attachments)</label></form></div>`;
  }
  function paintAdmin() {
    const root = document.getElementById('mmAdminApp'); if (!root) return;
    if (!isAdminUser()) { root.innerHTML = '<div class="mm-panel"><p class="mm-empty">Owner access only.</p></div>'; return; }
    const tabs = [['tickets', 'Support tickets'], ['conversations', 'Conversations'], ['reports', 'Reports'], ['activity', 'Activity']];
    let body = '';
    if (admTicketId) body = adminTicketHtml();
    else if (admTab === 'tickets') {
      body = admTickets.length ? admTickets.map(t => `<button class="mm-ticket-card" type="button" data-mm-adm-ticket="${escH(t.id)}" style="width:100%;text-align:left;cursor:pointer;background:none;border:0;color:inherit"><div class="mm-grow"><b>${escH(t.subject)}</b><div class="mm-ticket-ref">${escH(t.ref || '')} · ${escH(t.customer_email)} · ${escH(TICKET_STATUS[t.status] || t.status)} · ${escH(timeAgo(t.updated_at))}</div></div></button>`).join('') : '<p class="mm-empty">No support tickets yet.</p>';
    } else if (admTab === 'conversations') {
      body = convs.length ? `<div class="mm-conv-list">${convs.map(c => { const s = storeOf(c); return `<a class="mm-conv" href="#/messages/${encodeURIComponent(c.id)}"><div class="mm-conv-head"><span class="mm-conv-name">${escH(c.customer_name || c.customer_email)} → ${escH(s.name)}</span><span class="mm-conv-time">${escH(timeAgo(c.last_message_at))}</span></div><div class="mm-conv-prev">${escH(c.last_message_preview || 'No messages yet.')}</div></a>`; }).join('')}</div>` : '<p class="mm-empty">No conversations yet.</p>';
    } else if (admTab === 'reports') {
      body = admReports.length ? admReports.map(r => `<div class="mm-panel" style="margin-bottom:8px"><b>${escH(r.reason)}</b> <span class="mm-chip">${escH(r.status)}</span><div style="font-size:12px;color:var(--muted)">By ${escH(r.reporter_email)} · ${escH(timeAgo(r.created_at))}</div><p style="margin:6px 0">${escH(r.details || '')}</p>${r.conversation_id ? `<a class="btn sm line" href="#/messages/${encodeURIComponent(r.conversation_id)}">Open conversation</a>` : ''}<div style="margin-top:8px"><textarea class="input" rows="2" maxlength="1000" placeholder="Admin note…" data-mm-report-note="${escH(r.id)}">${escH(r.admin_note || '')}</textarea><div class="mm-status-row" style="margin-top:6px"><button class="btn sm line" type="button" data-mm-report-act="reviewing" data-id="${escH(r.id)}">Reviewing</button><button class="btn sm line" type="button" data-mm-report-act="resolved" data-id="${escH(r.id)}">Resolved</button><button class="btn sm line" type="button" data-mm-report-act="dismissed" data-id="${escH(r.id)}">Dismissed</button></div></div></div>`).join('') : '<p class="mm-empty">No reports.</p>';
    } else {
      body = admAudit.length ? admAudit.map(a => `<div class="mm-panel" style="margin-bottom:6px"><b>${escH(a.action)}</b> <small>${escH(timeAgo(a.created_at))} · ${escH(a.actor_email || 'system')}</small><div class="formnote">${escH(a.target_type)} ${escH(a.target_id)} ${escH(a.details ? JSON.stringify(a.details) : '')}</div></div>`).join('') : '<p class="mm-empty">No admin activity yet.</p>';
    }
    const stats = admStats ? `<div class="mm-status-row" style="flex-wrap:wrap;gap:8px"><span class="mm-chip">Conversations: ${admStats.conversations}</span><span class="mm-chip">Active tickets: ${admStats.activeTickets}</span><span class="mm-chip">Open reports: ${admStats.openReports}</span><span class="mm-chip">Messages today: ${admStats.messagesToday}</span></div>` : '';
    root.innerHTML = `<div class="mm-panel"><h3>Phase 8 · Messaging &amp; Support</h3><div class="mm-status-row" style="justify-content:space-between"><div class="mm-status-row">${connBadge()}<button class="btn sm line" type="button" data-mm-adm-refresh>Refresh</button></div>${stats}</div><div class="mm-tabs">${tabs.map(([k, label]) => `<button type="button" class="tab mm-tab ${admTab === k && !admTicketId ? 'on' : ''}" data-mm-adm-tab="${k}">${escH(label)}${k === 'tickets' && admStats && admStats.activeTickets ? ` (${admStats.activeTickets})` : ''}${k === 'reports' && admStats && admStats.openReports ? ` (${admStats.openReports})` : ''}</button>`).join('')}</div></div><div class="mm-panel">${body}</div>`;
    if (admTicketId) hydrateAttachments(document.getElementById('mmAdminTicketMsgs'));
  }

  // ACTIONS
  async function submitComposer(form) {
    const sc = supa(); if (!sc) { toastMsg('Messaging needs the live database.', 'bad'); return; }
    const convId = form.dataset.mmConv;
    const ta = form.querySelector('textarea[name=body]');
    const fileInput = form.querySelector('input[type=file]');
    const file = fileInput && fileInput.files && fileInput.files[0] ? fileInput.files[0] : null;
    const body = String(ta ? ta.value : '').trim();
    if (!body && !file) { toastMsg('Write a message or attach a file.', 'bad'); return; }
    if (!convId) return;
    if (!navigator.onLine) {
      if (file) { toastMsg('You are offline. Connect to attach a file.', 'bad'); return; }
      queueOutbox({ conversation_id: convId, sender_email: myEmail(), body, client_id: newId() });
      if (ta) ta.value = ''; toastMsg('Queued. Will send when online.', 'ok'); paintConversation(); return;
    }
    const btn = form.querySelector('button[type=submit]'); if (btn) btn.disabled = true;
    const clientId = newId();
    let uploadedPath = '';
    try {
      const row = { conversation_id: convId, sender_email: myEmail(), body: body, client_id: clientId };
      if (file) {
        const bad = validateFile(file); if (bad) { toastMsg(bad, 'bad'); if (btn) btn.disabled = false; return; }
        uploadedPath = await uploadAttachment('conv', convId, file);
        row.attachment_path = uploadedPath; row.attachment_name = attName(file.name); row.attachment_type = file.type; row.attachment_size = file.size;
      }
      const { data, error } = await sc.from('messages').insert(row).select().single();
      if (error) throw new Error(error.message || 'Message not sent.');
      if (ta) ta.value = ''; if (fileInput) fileInput.value = '';
      if (data) { upsertLocalMessage(data); const conv = convs.find(c => c.id === convId); if (conv && data.created_at) { conv.last_message_at = data.created_at; conv.last_message_preview = data.body ? String(data.body).slice(0, 160) : '[Attachment] ' + (data.attachment_name || ''); } }
      paintConversation();
    } catch (err) {
      const msg = errText(err, 'Message not sent.');
      if (!file && isNetworkError(err)) { queueOutbox({ conversation_id: convId, sender_email: myEmail(), body, client_id: clientId }); if (ta) ta.value = ''; toastMsg('Network problem. Queued.', 'bad'); paintConversation(); }
      else { if (uploadedPath) await removeUploaded(uploadedPath); toastMsg('Message not sent: ' + msg, 'bad'); if (btn) btn.disabled = false; }
    }
  }
  async function sendSupportReply(form) {
    const sc = supa(); if (!sc) { toastMsg('Messaging needs the live database.', 'bad'); return; }
    const ticketId = form.dataset.mmTicket;
    const adminMode = form.dataset.mmAdmin === '1' && isAdminUser();
    const ta = form.querySelector('textarea[name=body]');
    const fileInput = form.querySelector('input[type=file]');
    const file = fileInput && fileInput.files && fileInput.files[0] ? fileInput.files[0] : null;
    const internal = adminMode && form.querySelector('input[name=internal]') && form.querySelector('input[name=internal]').checked;
    const body = String(ta ? ta.value : '').trim();
    if (!body && !file) { toastMsg('Write a reply or attach a file.', 'bad'); return; }
    if (!navigator.onLine) { toastMsg('You are offline. Reconnect to send.', 'bad'); return; }
    if (internal && file) { toastMsg('Internal notes cannot include attachments.', 'bad'); return; }
    const btn = form.querySelector('button[type=submit]'); if (btn) btn.disabled = true;
    const clientId = newId();
    let uploadedPath = '';
    try {
      const row = { ticket_id: ticketId, sender_email: myEmail(), body: body, client_id: clientId, is_internal: !!internal };
      if (file) {
        const bad = validateFile(file); if (bad) { toastMsg(bad, 'bad'); if (btn) btn.disabled = false; return; }
        if (btn) btn.textContent = 'Uploading…';
        uploadedPath = await uploadAttachment('support', ticketId, file);
        row.attachment_path = uploadedPath; row.attachment_name = attName(file.name); row.attachment_type = file.type; row.attachment_size = file.size;
      }
      const { error } = await sc.from('support_messages').insert(row);
      if (error) throw new Error(error.message || 'Reply not sent.');
      await loadTicket(ticketId);
      toastMsg(internal ? 'Internal note saved.' : 'Reply sent.', 'ok');
      if (admTicketId === ticketId) paintAdmin(); else repaint();
    } catch (err) { if (uploadedPath) await removeUploaded(uploadedPath); toastMsg('Reply not sent: ' + errText(err), 'bad'); if (btn) { btn.disabled = false; btn.textContent = 'Send reply'; } }
  }
  async function createTicket(form) {
    const sc = supa(); if (!sc) { toastMsg('Messaging needs the live database.', 'bad'); return; }
    const fd = new FormData(form);
    const category = String(fd.get('category') || 'other');
    const subject = String(fd.get('subject') || '').trim();
    const description = String(fd.get('description') || '').trim();
    const fileInput = form.querySelector('input[type=file]');
    const file = fileInput && fileInput.files && fileInput.files[0] ? fileInput.files[0] : null;
    if (subject.length < 3) { toastMsg('Subject must be at least 3 characters.', 'bad'); return; }
    if (!description) { toastMsg('Describe the problem first.', 'bad'); return; }
    if (file) { const bad = validateFile(file); if (bad) { toastMsg(bad, 'bad'); return; } }
    if (!navigator.onLine) { toastMsg('You are offline. Reconnect to create a ticket.', 'bad'); return; }
    const btn = form.querySelector('button[type=submit]'); if (btn) btn.disabled = true;
    let uploadedPath = '';
    try {
      const { data: ticket, error } = await sc.rpc('support_create_ticket', { p_category: category, p_subject: subject, p_description: description });
      if (error) throw new Error(error.message || 'Could not create the ticket.');
      if (!ticket || !ticket.id) throw new Error('Could not create the ticket.');
      if (file) {
        try {
          if (btn) btn.textContent = 'Uploading…';
          uploadedPath = await uploadAttachment('support', ticket.id, file);
          const { data: firstMsg, error: fe } = await sc.from('support_messages').select('id').eq('ticket_id', ticket.id).eq('client_id', 'first_' + ticket.id).limit(1).maybeSingle();
          if (fe) throw fe;
          if (firstMsg) {
            const { error: ae } = await sc.rpc('support_rpc_attach_first_message', { p_ticket: ticket.id, p_path: uploadedPath, p_name: attName(file.name), p_type: file.type, p_size: file.size });
            if (ae) throw ae;
          } else { await removeUploaded(uploadedPath); uploadedPath = ''; }
        } catch (attErr) { if (uploadedPath) await removeUploaded(uploadedPath); toastMsg('Ticket created, but the attachment could not be added: ' + errText(attErr), 'bad'); }
      }
      await loadTickets();
      toastMsg('Support request ' + (ticket.ref || '') + ' created.', 'ok');
      if (typeof go === 'function') go('#/support/' + encodeURIComponent(ticket.id));
    } catch (err) { toastMsg('Could not create the ticket: ' + errText(err), 'bad'); if (btn) { btn.disabled = false; btn.textContent = 'Create support request'; } }
  }
  async function markNotifsRead() {
    const sc = supa(); if (!sc) return; const mine = myEmail();
    try {
      const { error } = await sc.from('communication_notifications').update({ read: true }).eq('recipient_email', mine).eq('read', false);
      if (error) throw error;
      notifs.forEach(n => { if (em(n.recipient_email) === mine) n.read = true; });
      repaint();
    } catch (e) { toastMsg('Could not update notifications.', 'bad'); }
  }
  async function loadAdmin() {
    const sc = supa(); if (!sc || !isAdminUser()) return;
    await loadTickets(); await loadConvs();
    try {
      const [rRes, aRes, totalRes, todayRes] = await Promise.all([
        sc.from('message_reports').select('*').order('created_at', { ascending: false }).limit(200),
        sc.from('comm_audit_logs').select('*').order('created_at', { ascending: false }).limit(60),
        sc.from('messages').select('id', { count: 'exact', head: true }),
        sc.from('messages').select('id', { count: 'exact', head: true }).gte('created_at', new Date(Date.now() - 86400000).toISOString())
      ]);
      admReports = rRes.data || [];
      admAudit = aRes.data || [];
      admTickets = ticketList.slice().sort((a, b) => String(b.updated_at || '').localeCompare(String(a.updated_at || '')));
      const activeTickets = admTickets.filter(t => ['open', 'in_progress', 'waiting_customer'].includes(t.status)).length;
      admStats = { conversations: convs.length, messagesToday: todayRes.count || 0, messagesTotal: totalRes.count || 0, activeTickets, openReports: admReports.filter(r => r.status === 'open' || r.status === 'reviewing').length, resolvedTickets: admTickets.filter(t => ['resolved', 'closed'].includes(t.status)).length };
      admBadge = activeTickets + admStats.openReports;
    } catch (e) { admBadge = 0; }
    if (admTicketId) await loadTicket(admTicketId);
    paintAdmin();
  }

  async function startStoreChat(storeId, opts) {
    const options = opts || {};
    const sc = supa();
    const u = typeof currentUser === 'function' ? currentUser() : null;
    const store = (state.stores || []).find(s => s.id === storeId);
    if (!store) { toastMsg('Store not found.', 'bad'); return; }
    if (!u) { if (typeof openAuth === 'function') openAuth('in', 'Sign in to message the seller.'); return; }
    if (!sc) { toastMsg('Messaging needs the live database.', 'bad'); return; }
    const email = await ensureSession();
    if (!email || email !== myEmail()) { toastMsg('Sign in again on the live site.', 'bad'); return; }
    if (em(store.ownerEmail) === email) { toastMsg('This is your own store.', 'ok'); go('#/seller/messages'); return; }
    await init();
    try {
      const { data, error } = await sc.rpc('comm_start_conversation', {
        p_store: storeId,
        p_context_type: options.contextType || 'store',
        p_context_ref: options.contextRef || '',
        p_subject: options.subject || '',
        p_customer_name: u.name || ''
      });
      if (error) throw new Error(error.message || 'Could not start the conversation.');
      if (!data || !data.id) throw new Error('Could not start the conversation.');
      if (typeof closeModal === 'function') closeModal();
      go('#/messages/' + encodeURIComponent(data.id));
    } catch (err) { toastMsg('Could not start the conversation: ' + errText(err), 'bad'); }
  }
  async function startOrderChat(orderId) {
    const sc = supa();
    const order = (state.deliveries || []).find(d => String(d.id) === String(orderId));
    if (!order) { toastMsg('Order not found.', 'bad'); return; }
    const u = typeof currentUser === 'function' ? currentUser() : null;
    if (!u) { if (typeof openAuth === 'function') openAuth('in', 'Sign in to message the seller.'); return; }
    if (!sc) { toastMsg('Messaging needs the live database.', 'bad'); return; }
    const email = await ensureSession();
    if (!email || email !== myEmail()) { toastMsg('Sign in again.', 'bad'); return; }
    await init();
    const store = (state.stores || []).find(s => s.id === order.storeId);
    const owner = store ? em(store.ownerEmail) : '';
    try {
      const dedupeKey = 'order:' + order.id;
      if (owner && owner === email) {
        const buyerEmail = em(order.buyerEmail || '');
        if (!buyerEmail) { toastMsg('The customer has not started an order conversation yet.', 'ok'); return; }
        const { data: rows, error } = await sc.from('conversations').select('*').eq('store_id', order.storeId).eq('customer_email', buyerEmail).eq('dedupe_key', dedupeKey).limit(1);
        if (error) throw error;
        const found = (rows || [])[0];
        if (!found) { toastMsg('The customer has not started an order conversation yet.', 'ok'); return; }
        go('#/messages/' + encodeURIComponent(found.id)); return;
      }
      const refShort = String(order.id || '').replace(/[^a-zA-Z0-9]/g, '').slice(-8).toUpperCase();
      const { data, error } = await sc.rpc('comm_start_conversation', {
        p_store: order.storeId,
        p_context_type: 'order',
        p_context_ref: String(order.id),
        p_subject: 'Order MM-' + refShort,
        p_customer_name: order.buyerName || u.name || ''
      });
      if (error) throw error;
      if (!data || !data.id) throw new Error('Could not open the conversation.');
      go('#/messages/' + encodeURIComponent(data.id));
    } catch (err) { toastMsg('Could not open the conversation: ' + errText(err), 'bad'); }
  }

  // Event wiring
  document.addEventListener('click', e => {
    const t = e.target; if (!t || !t.closest) return;
    const chatStart = t.closest('[data-mm-store-chat]');
    if (chatStart) { e.preventDefault(); startStoreChat(chatStart.dataset.mmStoreChat, { contextType: 'store' }); return; }
    const prodChat = t.closest('[data-mm-product-chat]');
    if (prodChat) { e.preventDefault(); startStoreChat(prodChat.dataset.mmProductChat, { contextType: 'product', contextRef: prodChat.dataset.mmProductName || '', subject: 'Product: ' + (prodChat.dataset.mmProductName || '') }); return; }
    const orderChat = t.closest('[data-mm-order-chat]');
    if (orderChat) { e.preventDefault(); startOrderChat(orderChat.dataset.mmOrderChat); return; }
    const notifsRead = t.closest('[data-mm-notifs-read]');
    if (notifsRead) { e.preventDefault(); markNotifsRead(); return; }
    const bnotif = t.closest('[data-mm-browser-notif]');
    if (bnotif) { e.preventDefault(); if (!('Notification' in window)) return; if (Notification.permission === 'granted') { browserNotifOn = !browserNotifOn; try { localStorage.setItem(BROWSER_NOTIF_KEY, browserNotifOn ? '1' : '0'); } catch (err) {} toastMsg(browserNotifOn ? 'Browser alerts on.' : 'Browser alerts off.', 'ok'); repaint(); } else if (Notification.permission === 'denied') { toastMsg('Browser alerts blocked.', 'bad'); } else { Notification.requestPermission().then(perm => { browserNotifOn = perm === 'granted'; try { localStorage.setItem(BROWSER_NOTIF_KEY, browserNotifOn ? '1' : '0'); } catch (err) {} repaint(); }); } return; }
    const newTicket = t.closest('[data-mm-new-ticket]');
    if (newTicket) { e.preventDefault(); go('#/support/new'); return; }
    const older = t.closest('[data-mm-older]');
    if (older) { e.preventDefault(); loadOlder(older.dataset.mmOlder).then(repaint); return; }
    const searchClear = t.closest('[data-mm-search-clear]');
    if (searchClear) { e.preventDefault(); msgSearch = ''; msgSearchResults = null; repaint(); return; }
    const delMsg = t.closest('[data-mm-del-msg]');
    if (delMsg) {
      e.preventDefault(); const id = delMsg.dataset.mmDelMsg; if (!id) return;
      const run = async () => {
        const sc = supa(); if (!sc) return;
        try {
          const cached = ((msgCache[activeConv] && msgCache[activeConv].items) || []).find(x => x.id === id);
          const ownAtt = cached && em(cached.sender_email) === myEmail() ? cached.attachment_path : '';
          const { error } = await sc.rpc('comm_rpc_delete_message', { p_message: id });
          if (error) throw new Error(error.message || 'Could not delete.');
          if (ownAtt) await removeUploaded(ownAtt);
          toastMsg('Message deleted.', 'ok');
          if (activeConv) { await reloadLatest(activeConv); paintConversation(); }
        } catch (err) { toastMsg('Could not delete: ' + errText(err), 'bad'); }
      };
      if (typeof openConfirmModal === 'function') openConfirmModal('Delete message?', 'The message will be removed for both sides.', run, 'Delete'); else run();
      return;
    }
    const repToggle = t.closest('[data-mm-report-toggle]');
    if (repToggle) { const box = document.getElementById('mmReportBox'); if (box) box.hidden = !box.hidden; return; }
    const repCancel = t.closest('[data-mm-report-cancel]');
    if (repCancel) { const box = document.getElementById('mmReportBox'); if (box) box.hidden = true; return; }
    const admRefresh = t.closest('[data-mm-adm-refresh]');
    if (admRefresh && isAdminUser()) { e.preventDefault(); loadAdmin().catch(err => toastMsg(errText(err), 'bad')); return; }
    const admTabBtn = t.closest('[data-mm-adm-tab]');
    if (admTabBtn && isAdminUser()) { e.preventDefault(); admTab = admTabBtn.dataset.mmAdmTab; admTicketId = ''; paintAdmin(); return; }
    const admBack = t.closest('[data-mm-adm-back]');
    if (admBack && isAdminUser()) { e.preventDefault(); admTicketId = ''; paintAdmin(); return; }
    const admTicket = t.closest('[data-mm-adm-ticket]');
    if (admTicket && isAdminUser()) { e.preventDefault(); admTicketId = admTicket.dataset.mmAdmTicket; paintAdmin(); loadTicket(admTicketId).then(() => paintAdmin()).catch(err => toastMsg('Could not open ticket: ' + errText(err), 'bad')); return; }
    const admSet = t.closest('[data-mm-adm-ticket-set]');
    if (admSet && isAdminUser()) {
      e.preventDefault();
      const sc = supa(); if (!sc) return;
      const id = admSet.dataset.mmTicketId; const status = admSet.dataset.mmAdmTicketSet;
      sc.rpc('support_rpc_update_ticket', { p_ticket: id, p_status: status, p_priority: null, p_assigned_to: null }).then(async res => {
        if (res.error) { toastMsg('Could not update ticket: ' + errText(res.error), 'bad'); return; }
        toastMsg('Ticket marked ' + (TICKET_STATUS[status] || status) + '.', 'ok');
        await loadTicket(id); await loadAdmin();
      }, err => toastMsg('Could not update ticket: ' + errText(err), 'bad'));
      return;
    }
    const repAct = t.closest('[data-mm-report-act]');
    if (repAct && isAdminUser()) {
      e.preventDefault();
      const sc = supa(); if (!sc) return;
      const id = repAct.dataset.id; const status = repAct.dataset.mmReportAct;
      const noteEl = document.querySelector('[data-mm-report-note="' + id + '"]'); const note = noteEl ? noteEl.value : '';
      sc.rpc('comm_admin_resolve_report', { p_report: id, p_status: status, p_note: note }).then(res => {
        if (res.error) { toastMsg('Could not update report: ' + errText(res.error), 'bad'); return; }
        toastMsg('Report marked ' + status + '.', 'ok'); loadAdmin().catch(() => {});
      }, err => toastMsg('Could not update report: ' + errText(err), 'bad'));
      return;
    }
  });

  document.addEventListener('submit', e => {
    const form = e.target; if (!form || !form.id) return;
    const sc = supa();
    if (form.id === 'mmComposerForm') { e.preventDefault(); submitComposer(form); return; }
    if (form.id === 'mmReportForm') {
      e.preventDefault(); const convId = form.dataset.mmConv; const fd = new FormData(form);
      if (!sc) return;
      sc.rpc('comm_rpc_report_conversation', { p_conversation: convId, p_message: null, p_reason: String(fd.get('reason') || 'other'), p_details: String(fd.get('details') || '') }).then(res => {
        if (res.error) { toastMsg('Could not send the report: ' + errText(res.error), 'bad'); return; }
        const box = document.getElementById('mmReportBox'); if (box) box.hidden = true;
        form.reset(); toastMsg('Report sent to the admin. Thank you.', 'ok');
      }, err => toastMsg('Could not send the report: ' + errText(err), 'bad'));
      return;
    }
    if (form.id === 'mmSearchForm') { e.preventDefault(); const q = String(new FormData(form).get('q') || '').trim(); msgSearch = q; if (!q) { msgSearchResults = null; repaint(); return; } searchMessages(q).then(rows => { msgSearchResults = rows; repaint(); }); return; }
    if (form.id === 'mmTicketNewForm') { e.preventDefault(); createTicket(form); return; }
    if (form.id === 'mmTicketReplyForm') { e.preventDefault(); sendSupportReply(form); return; }
  });

  document.addEventListener('input', e => {
    const t = e.target; if (!t) return;
    if (t.id === 'mmConvSearch') { convSearch = t.value || ''; const app = document.getElementById('mmApp'); if (app) { const info = routeInfo(); paintCenter(/^seller\/messages/.test(info.path || '')); const inp = document.getElementById('mmConvSearch'); if (inp) { inp.focus(); inp.setSelectionRange(convSearch.length, convSearch.length); } } return; }
    if (t.id === 'mmMsgSearch') { msgSearch = t.value || ''; return; }
    if (t.id === 'mmComposerInput') { sendTyping(); return; }
  });

  document.addEventListener('change', e => {
    const t = e.target; if (!t) return;
    if (t.id === 'mmFileInput') { const fn = document.getElementById('mmFileName'); const f = t.files && t.files[0]; if (fn) fn.textContent = f ? ('Selected: ' + f.name + ' (' + bytesLabel(f.size) + ')' + (validateFile(f) ? ' · ' + validateFile(f) : '')) : 'Attachments: JPG, PNG, WEBP, GIF, PDF or TXT, up to 4 MB.'; return; }
    if (t.id === 'mmInternalNote') { const file = document.getElementById('mmTicketReplyFile'); if (file) { file.disabled = !!t.checked; if (t.checked) file.value = ''; } return; }
  });

  document.addEventListener('keydown', e => {
    if (e.target && e.target.id === 'mmComposerInput' && e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); const form = document.getElementById('mmComposerForm'); if (form) form.requestSubmit(); }
  });

  window.addEventListener('online', () => { setConn('reconnecting'); if (sessionEmail) syncAll(false); });
  window.addEventListener('offline', () => { setConn('offline'); refreshConnUi(); repaint(); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && sessionEmail && activeConv) { markRead(activeConv); if (connState !== 'connected') syncAll(false); } });

  return {
    init, mount, messagesCenter, sellerMessages, conversationView, supportCenter, supportNew, supportView,
    adminSection, startStoreChat, startOrderChat, refreshBadge, reset: resetCaches,
    adminBadge: () => admBadge,
    _state: () => ({ convs, unread, notifs, msgCache, ticketCache, ticketList, outbox, connState, sessionEmail, inited, activeConv, activeTicket, presenceMap, pushEnabled })
  };
})();
