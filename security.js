// MorionMarket — Phase 9: Advanced Security, Trust & Fraud Prevention.
// Supabase-only (Auth + Postgres RLS + Supabase Realtime). Reuses existing admin dashboard.
// Exposes window.MMSecurity. Every write goes through the admin-only Phase 9 RPCs,
// which check public.is_admin() (public.admin_users) and write an audit row.
window.MMSecurity = (function () {
  const em = (e) => (typeof normEmail === 'function' ? normEmail(e) : String(e || '').trim().toLowerCase());
  function escH(s) { if (typeof esc === 'function') return esc(s); return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; }); }

  const EVENT_TYPES = ['login_success', 'login_failure', 'logout', 'session_revoked', 'suspicious_login', 'password_change', 'mfa_change', 'account_restricted', 'account_unrestricted', 'verification_change', 'report_filed', 'risk_event'];
  const RISK_LEVELS = ['low', 'medium', 'high', 'critical'];
  const REPORT_TYPES = ['seller', 'product', 'message', 'conversation', 'review', 'account', 'other'];
  const RISK_CATS = ['transaction', 'account', 'listing', 'review', 'message', 'report', 'seller', 'buyer', 'other'];
  const TRUST_STATUS = ['unverified', 'pending', 'verified', 'rejected', 'restricted'];

  let secTab = 'overview';
  let secData = { events: [], risks: [], reports: [], audits: [], settings: null, accounts: [], sellers: [] };
  let secLoaded = false;

  function supa() { return (window.MMDB && window.MMDB.online && window.MMDB.client) ? window.MMDB.client : null; }
  function isAdminUser() { return typeof isAdmin === 'function' && isAdmin(); }
  function toastMsg(m, k) { if (typeof toast === 'function') toast(m, k); }

  async function loadAll() {
    if (!isAdminUser()) { secLoaded = true; return; }
    const sc = supa(); if (!sc) { secLoaded = true; return; }
    const safe = async (table, order) => {
      try {
        const { data, error } = await sc.from(table).select('*').order(order || 'created_at', { ascending: false }).limit(100);
        if (error) return [];
        return data || [];
      } catch (e) { return []; }
    };
    const [events, risks, reports, audits, accounts, sellers, settings] = await Promise.all([
      safe('security_events'),
      safe('risk_events'),
      safe('security_reports'),
      safe('security_audit_log'),
      safe('account_security', 'updated_at'),
      safe('seller_trust', 'updated_at'),
      (async () => { try { const { data } = await sc.from('security_settings').select('*').eq('id', 1).maybeSingle(); return data || null; } catch (e) { return null; } })()
    ]);
    secData = { events, risks, reports, audits, settings, accounts, sellers };
    secLoaded = true;
  }

  // Runs one admin RPC after a confirmation step, then reloads the screen.
  async function runRpc(label, fn, okText) {
    const sc = supa(); if (!sc) { toastMsg('Live database is not ready.', 'bad'); return; }
    if (!isAdminUser()) { toastMsg('Admin access only.', 'bad'); return; }
    if (typeof window.confirm === 'function' && !window.confirm(label)) return;
    try {
      const { error } = await fn(sc);
      if (error) { toastMsg('Action failed: ' + String(error.message || error).slice(0, 180), 'bad'); return; }
      toastMsg(okText || 'Saved.', 'ok');
      await loadAll();
      renderSecurity();
    } catch (e) {
      toastMsg('Action failed: ' + String((e && e.message) || e).slice(0, 180), 'bad');
    }
  }

  function badge(label, cls) { return `<span class="mm-chip ${cls || ''}">${escH(label)}</span>`; }
  function riskBadge(level) {
    const cls = level === 'critical' ? 'bad' : level === 'high' ? 'warn' : level === 'medium' ? 'warn' : '';
    return badge(level || 'low', cls);
  }
  function options(list, current) {
    return list.map(v => `<option value="${escH(v)}"${String(v) === String(current) ? ' selected' : ''}>${escH(v)}</option>`).join('');
  }
  function storeName(id) {
    const s = (typeof state !== 'undefined' && state.stores ? state.stores : []).find(x => x.id === id);
    return s ? s.name : id;
  }

  function adminSection() {
    if (!isAdminUser()) {
      return `<div id="mmSecurityApp" class="mm-app"><div class="panel mm-panel"><h3>Access denied</h3><p style="color:var(--muted)">The Security Trust Center is restricted to authorized administrators.</p></div></div>`;
    }
    queueMicrotask(() => { if (document.getElementById('mmSecurityApp')) { loadAll().then(renderSecurity).catch(() => {}); } });
    return `<div id="mmSecurityApp" class="mm-app"><div class="panel mm-panel"><p class="mm-empty">Loading Security Trust Center…</p></div></div>`;
  }

  function renderSecurity() {
    const el = document.getElementById('mmSecurityApp'); if (!el) return;
    const tabs = [
      { key: 'overview', label: 'Security Overview' },
      { key: 'accounts', label: 'Account Monitoring' },
      { key: 'sellers', label: 'Seller Trust' },
      { key: 'fraud', label: 'Fraud Monitoring' },
      { key: 'reports', label: 'Reports & Investigations' },
      { key: 'audit', label: 'Security Activity' },
      { key: 'settings', label: 'Security Settings' }
    ];
    const tabHtml = tabs.map(t => `<button class="tab ${secTab === t.key ? 'on' : ''}" data-sectab="${t.key}">${t.label}</button>`).join('');
    let body = '';
    if (secTab === 'overview') body = overviewHtml();
    else if (secTab === 'accounts') body = accountsHtml();
    else if (secTab === 'sellers') body = sellersHtml();
    else if (secTab === 'fraud') body = fraudHtml();
    else if (secTab === 'reports') body = reportsHtml();
    else if (secTab === 'audit') body = auditHtml();
    else if (secTab === 'settings') body = settingsHtml();
    el.innerHTML = `<div class="tabbar" id="secTabs" style="margin-bottom:12px">${tabHtml}</div>${body}`;
    const tabsEl = document.getElementById('secTabs');
    if (tabsEl) tabsEl.querySelectorAll('[data-sectab]').forEach(b => {
      b.addEventListener('click', () => { secTab = b.dataset.sectab; renderSecurity(); });
    });
    bindForms(el);
  }

  function bindForms(root) {
    // Account restriction buttons
    root.querySelectorAll('[data-secaccount]').forEach(btn => {
      btn.addEventListener('click', () => {
        const email = btn.dataset.secemail || '';
        const restrict = btn.dataset.secaccount === 'restrict';
        const reason = restrict ? String(window.prompt('Reason for restricting ' + email + ':', '') || '') : '';
        runRpc(restrict ? ('Restrict ' + email + '?') : ('Remove restriction from ' + email + '?'),
          sc => sc.rpc('comm_rpc_set_account_restriction', { p_email: email, p_restricted: restrict, p_reason: reason }),
          restrict ? 'Account restricted.' : 'Restriction removed.');
      });
    });
    // Risk resolve/dismiss
    root.querySelectorAll('[data-secrisk]').forEach(btn => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.secrisk; const status = btn.dataset.act === 'resolve' ? 'resolved' : 'dismissed';
        runRpc('Mark this risk event as ' + status + '?',
          sc => sc.rpc('comm_rpc_review_risk_event', { p_risk_event_id: id, p_review_status: status, p_notes: btn.dataset.act || '' }),
          'Risk event updated.');
      });
    });
    // Security report resolve/dismiss
    root.querySelectorAll('[data-secrep]').forEach(btn => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.secrep; const status = btn.dataset.act;
        runRpc('Mark this security report as ' + status + '?',
          sc => sc.rpc('comm_rpc_resolve_security_report', { p_report_id: id, p_status: status, p_resolution: '' }),
          'Security report updated.');
      });
    });
    // Seller trust form
    const trustForm = root.querySelector('#secTrustForm');
    if (trustForm) trustForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const f = trustForm.elements;
      const storeId = String(f.storeId.value || '').trim();
      if (!storeId) { toastMsg('Pick a store first.', 'bad'); return; }
      runRpc('Save seller trust for this store?',
        sc => sc.rpc('comm_rpc_set_seller_trust', {
          p_store_id: storeId,
          p_verification_status: f.status.value,
          p_trust_score: Number(f.score.value) || 0,
          p_risk_level: f.risk.value,
          p_notes: String(f.notes.value || '').slice(0, 300)
        }), 'Seller trust saved.');
    });
    // New risk event form
    const riskForm = root.querySelector('#secRiskForm');
    if (riskForm) riskForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const f = riskForm.elements;
      const reason = String(f.reason.value || '').trim();
      if (!reason) { toastMsg('A reason is required.', 'bad'); return; }
      runRpc('Create this risk event?',
        sc => sc.rpc('comm_rpc_create_risk_event', {
          p_category: f.category.value,
          p_risk_score: Number(f.score.value) || 0,
          p_risk_level: f.level.value,
          p_detection_reason: reason.slice(0, 300),
          p_related_account: String(f.account.value || '').trim(),
          p_related_ref: '',
          p_recommended_action: 'review',
          p_metadata: {}
        }), 'Risk event created.');
    });
    // New security report form
    const reportForm = root.querySelector('#secReportForm');
    if (reportForm) reportForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const f = reportForm.elements;
      const reason = String(f.reason.value || '').trim();
      if (!reason) { toastMsg('A reason is required.', 'bad'); return; }
      runRpc('File this security report?',
        sc => sc.rpc('comm_rpc_file_security_report', {
          p_target_type: f.targetType.value,
          p_target_id: String(f.targetId.value || '').trim(),
          p_target_email: String(f.targetEmail.value || '').trim(),
          p_reason: reason.slice(0, 300),
          p_details: String(f.details.value || '').slice(0, 500)
        }), 'Security report filed.');
    });
    // Manual security event form
    const eventForm = root.querySelector('#secEventForm');
    if (eventForm) eventForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const f = eventForm.elements;
      const email = String(f.email.value || '').trim();
      if (!email) { toastMsg('Email is required.', 'bad'); return; }
      runRpc('Record this security event?',
        sc => sc.rpc('comm_rpc_record_security_event', {
          p_email: email,
          p_event_type: f.eventType.value,
          p_risk_score: 0,
          p_risk_level: 'low',
          p_reason: String(f.reason.value || '').slice(0, 200),
          p_ip_address: '',
          p_user_agent: '',
          p_metadata: {}
        }), 'Security event recorded.');
    });
    // Settings form
    const settingsForm = root.querySelector('#secSettingsForm');
    if (settingsForm) settingsForm.addEventListener('submit', (e) => {
      e.preventDefault();
      let parsed = {};
      try { parsed = JSON.parse(settingsForm.elements.data.value || '{}'); }
      catch (err) { toastMsg('Settings must be valid JSON.', 'bad'); return; }
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) { toastMsg('Settings must be a JSON object.', 'bad'); return; }
      runRpc('Save security settings?',
        sc => sc.rpc('comm_rpc_set_security_settings', { p_data: parsed }),
        'Security settings saved.');
    });
  }

  function overviewHtml() {
    const ev = secData.events || [];
    const risks = secData.risks || [];
    const reports = secData.reports || [];
    const openReports = reports.filter(r => r.status === 'open' || r.status === 'in_review').length;
    const highRisk = risks.filter(r => r.risk_level === 'high' || r.risk_level === 'critical').length;
    const suspiciousLogins = ev.filter(e => e.event_type === 'suspicious_login' || e.event_type === 'login_failure').length;
    const restricted = (secData.accounts || []).filter(a => a.restricted).length;
    return `<div class="stats">
      <div class="statbox"><b>${ev.length}</b><small>security events</small></div>
      <div class="statbox"><b>${suspiciousLogins}</b><small>failed or suspicious logins</small></div>
      <div class="statbox"><b>${highRisk}</b><small>high-risk events</small></div>
      <div class="statbox"><b>${openReports}</b><small>open reports</small></div>
      <div class="statbox"><b>${risks.length}</b><small>risk events</small></div>
      <div class="statbox"><b>${restricted}</b><small>restricted accounts</small></div>
    </div>
    <div class="panel"><h2>Recent security events</h2>
      ${ev.length ? `<div class="admin-list">${ev.slice(0,20).map(e => `<div class="admin-item"><div class="info"><b>${escH(e.event_type)}</b> ${riskBadge(e.risk_level)}<p>${escH(e.email)} · ${escH(e.reason || '')}</p><small style="color:var(--muted)">${escH(e.created_at)}</small></div></div>`).join('')}</div>` : '<p style="color:var(--muted)">No security events yet. Phase 9 tables may not be applied.</p>'}
    </div>`;
  }

  function accountsHtml() {
    const accs = secData.accounts || [];
    const ev = secData.events || [];
    return `<div class="panel"><h2>Account security</h2>
      <p style="color:var(--muted)">Restricting an account is recorded in the security event log and the admin audit log.</p>
      ${accs.length ? `<table class="table"><thead><tr><th>Email</th><th>Failed logins</th><th>Last login</th><th>Restricted</th><th>MFA</th><th>Action</th></tr></thead><tbody>
        ${accs.slice(0,50).map(a => `<tr><td>${escH(a.email)}</td><td>${a.failed_login_count || 0}</td><td>${escH(a.last_login_at || '—')}</td><td>${a.restricted ? badge('restricted','bad') : badge('ok','')}</td><td>${a.mfa_enabled ? 'on' : 'off'}</td>
          <td><button class="btn sm ${a.restricted ? 'line' : 'bad'}" type="button" data-secaccount="${a.restricted ? 'unrestrict' : 'restrict'}" data-secemail="${escH(a.email)}">${a.restricted ? 'Remove restriction' : 'Restrict'}</button></td></tr>`).join('')}</tbody></table>` : '<p style="color:var(--muted)">No account security records yet. Records appear after sign-in activity or an admin restriction.</p>'}
    </div>
    <div class="panel"><h2>Recent login events</h2>
      ${ev.filter(e => /login|logout/i.test(e.event_type)).length ? `<div class="admin-list">${ev.filter(e => /login|logout/i.test(e.event_type)).slice(0,30).map(e => `<div class="admin-item"><div class="info"><b>${escH(e.event_type)}</b> ${riskBadge(e.risk_level)}<p>${escH(e.email)} · ${escH(e.reason || '')}</p><small style="color:var(--muted)">${escH(e.created_at)}</small></div></div>`).join('')}</div>` : '<p style="color:var(--muted)">No login events yet.</p>'}
    </div>`;
  }

  function sellersHtml() {
    const sellers = secData.sellers || [];
    const stores = (typeof state !== 'undefined' && state.stores ? state.stores : []);
    return `<div class="panel"><h2>Seller trust records</h2>
      ${sellers.length ? `<table class="table"><thead><tr><th>Store</th><th>Verification</th><th>Trust score</th><th>Risk</th><th>Last verified</th><th>Notes</th></tr></thead><tbody>
        ${sellers.slice(0,50).map(s => `<tr><td>${escH(storeName(s.store_id))}</td><td>${badge(s.verification_status || 'unverified', s.verification_status === 'verified' ? 'ok' : '')}</td><td>${Number(s.trust_score) || 0}</td><td>${riskBadge(s.risk_level)}</td><td>${escH(s.last_verified_at || '—')}</td><td>${escH((s.notes || '').slice(0, 80))}</td></tr>`).join('')}</tbody></table>` : '<p style="color:var(--muted)">No seller trust records yet.</p>'}
    </div>
    <div class="panel"><h2>Set seller trust</h2>
      <form id="secTrustForm" class="form">
        <label class="field"><span>Store</span><select name="storeId"><option value="">Pick a store…</option>${stores.map(s => `<option value="${escH(s.id)}">${escH(s.name)}</option>`).join('')}</select></label>
        <label class="field"><span>Verification status</span><select name="status">${options(TRUST_STATUS, 'pending')}</select></label>
        <label class="field"><span>Trust score (0-100)</span><input name="score" type="number" min="0" max="100" value="50"></label>
        <label class="field"><span>Risk level</span><select name="risk">${options(RISK_LEVELS, 'low')}</select></label>
        <label class="field"><span>Notes</span><input name="notes" maxlength="300" placeholder="Reason or note"></label>
        <button class="btn sm" type="submit">Save seller trust</button>
      </form>
    </div>`;
  }

  function fraudHtml() {
    const risks = secData.risks || [];
    return `<div class="panel"><h2>Risk events</h2>
      ${risks.length ? `<div class="admin-list">${risks.slice(0,50).map(r => `<div class="admin-item"><div class="info"><b>${escH(r.category)}</b> ${riskBadge(r.risk_level)} <small>score ${r.risk_score}</small><p>${escH(r.detection_reason)}</p><small style="color:var(--muted)">${escH(r.related_account || '')} · ${escH(r.review_status)} · ${escH(r.created_at)}</small></div>
        <div class="acts">${r.review_status === 'pending' ? `<button class="btn sm" data-secrisk="${escH(r.id)}" data-act="resolve">Resolve</button><button class="btn sm line" data-secrisk="${escH(r.id)}" data-act="dismiss">Dismiss</button>` : ''}</div></div>`).join('')}</div>` : '<p style="color:var(--muted)">No risk events yet.</p>'}
    </div>
    <div class="panel"><h2>Create risk event</h2>
      <form id="secRiskForm" class="form">
        <label class="field"><span>Category</span><select name="category">${options(RISK_CATS, 'account')}</select></label>
        <label class="field"><span>Risk score (0-100)</span><input name="score" type="number" min="0" max="100" value="50"></label>
        <label class="field"><span>Risk level</span><select name="level">${options(RISK_LEVELS, 'medium')}</select></label>
        <label class="field"><span>Related account</span><input name="account" placeholder="email or store id"></label>
        <label class="field"><span>Reason</span><input name="reason" maxlength="300" placeholder="What was detected" required></label>
        <button class="btn sm" type="submit">Create risk event</button>
      </form>
    </div>`;
  }

  function reportsHtml() {
    const reps = secData.reports || [];
    return `<div class="panel"><h2>Reports & investigations</h2>
      ${reps.length ? `<div class="admin-list">${reps.slice(0,50).map(r => `<div class="admin-item"><div class="info"><b>${escH(r.target_type)}</b> ${badge(r.status,'')}<p>${escH(r.reason)}</p><small style="color:var(--muted)">${escH(r.reporter_email)} → ${escH(r.target_email || r.target_id)} · ${escH(r.created_at)}</small></div>
        <div class="acts">${r.status === 'open' || r.status === 'in_review' ? `<button class="btn sm" data-secrep="${escH(r.id)}" data-act="resolved">Resolve</button><button class="btn sm line" data-secrep="${escH(r.id)}" data-act="dismissed">Dismiss</button>` : ''}</div></div>`).join('')}</div>` : '<p style="color:var(--muted)">No reports yet.</p>'}
    </div>
    <div class="panel"><h2>File security report</h2>
      <form id="secReportForm" class="form">
        <label class="field"><span>Target type</span><select name="targetType">${options(REPORT_TYPES, 'account')}</select></label>
        <label class="field"><span>Target id or reference</span><input name="targetId" maxlength="120"></label>
        <label class="field"><span>Target email</span><input name="targetEmail" type="email"></label>
        <label class="field"><span>Reason</span><input name="reason" maxlength="300" required></label>
        <label class="field"><span>Details</span><input name="details" maxlength="500"></label>
        <button class="btn sm" type="submit">File report</button>
      </form>
    </div>`;
  }

  function auditHtml() {
    const audits = secData.audits || [];
    const events = secData.events || [];
    return `<div class="panel"><h2>Security activity</h2>
      ${events.length ? `<table class="table"><thead><tr><th>Time</th><th>Type</th><th>Account</th><th>Risk</th><th>Reason</th></tr></thead><tbody>
        ${events.slice(0,50).map(e => `<tr><td>${escH(e.created_at || '')}</td><td>${escH(e.event_type)}</td><td>${escH(e.email)}</td><td>${riskBadge(e.risk_level)}</td><td>${escH(e.reason || '')}</td></tr>`).join('')}</tbody></table>` : '<p style="color:var(--muted)">No security events yet.</p>'}
    </div>
    <div class="panel"><h2>Admin audit log</h2>
      ${audits.length ? `<div class="admin-list">${audits.slice(0,50).map(a => `<div class="admin-item"><div class="info"><b>${escH(a.action)}</b><p>${escH(a.details || '')}</p><small style="color:var(--muted)">${escH(a.admin_email)} · ${escH(a.target_type)} ${escH(a.target_id)} · ${escH(a.created_at)}</small></div></div>`).join('')}</div>` : '<p style="color:var(--muted)">No audit entries yet.</p>'}
    </div>
    <div class="panel"><h2>Record security event</h2>
      <form id="secEventForm" class="form">
        <label class="field"><span>Account email</span><input name="email" type="email" required></label>
        <label class="field"><span>Event type</span><select name="eventType">${options(EVENT_TYPES, 'verification_change')}</select></label>
        <label class="field"><span>Reason</span><input name="reason" maxlength="200"></label>
        <button class="btn sm" type="submit">Record event</button>
      </form>
    </div>`;
  }

  function settingsHtml() {
    const s = secData.settings;
    const json = JSON.stringify(s && s.data ? s.data : {}, null, 2);
    return `<div class="panel"><h2>Security settings</h2>
      <p style="color:var(--muted)">Configurable risk thresholds, rate limits and alert preferences. Saved to security_settings through the admin-only RPC.</p>
      <form id="secSettingsForm" class="form">
        <label class="field"><span>Settings (JSON object)</span><textarea name="data" rows="10" spellcheck="false">${escH(json)}</textarea></label>
        <button class="btn sm" type="submit">Save settings</button>
      </form>
      ${s && s.updated_at ? `<p class="formnote">Last updated ${escH(s.updated_at)}${s.updated_by ? ' by ' + escH(s.updated_by) : ''}</p>` : ''}
    </div>`;
  }

  return {
    adminSection: adminSection,
    loadAll: loadAll,
    renderSecurity: renderSecurity
  };
})();
