// MorionMarket — Phase 9: Advanced Security, Trust & Fraud Prevention.
// Supabase-only (Auth + Postgres RLS + Supabase Realtime). Reuses existing admin dashboard.
// Exposes window.MMSecurity. Degrades gracefully when Phase 9 tables are not applied.
window.MMSecurity = (function () {
  const em = (e) => (typeof normEmail === 'function' ? normEmail(e) : String(e || '').trim().toLowerCase());
  function escH(s) { if (typeof esc === 'function') return esc(s); return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; }); }

  let secTab = 'overview';
  let secData = { events: [], risks: [], reports: [], audits: [], settings: null, accounts: [], sellers: [] };
  let secLoaded = false;

  function supa() { return (window.MMDB && window.MMDB.online && window.MMDB.client) ? window.MMDB.client : null; }
  function isAdminUser() { return typeof isAdmin === 'function' && isAdmin(); }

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

  function badge(label, cls) { return `<span class="mm-chip ${cls || ''}">${escH(label)}</span>`; }
  function riskBadge(level) {
    const cls = level === 'critical' ? 'bad' : level === 'high' ? 'warn' : level === 'medium' ? 'warn' : '';
    return badge(level || 'low', cls);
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
      { key: 'fraud', label: 'Fraud Monitoring' },
      { key: 'reports', label: 'Reports & Investigations' },
      { key: 'audit', label: 'Security Audit Logs' },
      { key: 'settings', label: 'Security Settings' }
    ];
    const tabHtml = tabs.map(t => `<button class="tab ${secTab === t.key ? 'on' : ''}" data-sectab="${t.key}">${t.label}</button>`).join('');
    let body = '';
    if (secTab === 'overview') body = overviewHtml();
    else if (secTab === 'accounts') body = accountsHtml();
    else if (secTab === 'fraud') body = fraudHtml();
    else if (secTab === 'reports') body = reportsHtml();
    else if (secTab === 'audit') body = auditHtml();
    else if (secTab === 'settings') body = settingsHtml();
    el.innerHTML = `<div class="tabbar" id="secTabs" style="margin-bottom:12px">${tabHtml}</div>${body}`;
    // bind tab clicks
    const tabsEl = document.getElementById('secTabs');
    if (tabsEl) tabsEl.querySelectorAll('[data-sectab]').forEach(b => {
      b.addEventListener('click', () => { secTab = b.dataset.sectab; renderSecurity(); });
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
      <div class="statbox"><b>${suspiciousLogins}</b><small>suspicious logins</small></div>
      <div class="statbox"><b>${highRisk}</b><small>high-risk accounts</small></div>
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
      ${accs.length ? `<table class="table"><thead><tr><th>Email</th><th>Failed logins</th><th>Last login</th><th>Restricted</th><th>MFA</th></tr></thead><tbody>
        ${accs.slice(0,50).map(a => `<tr><td>${escH(a.email)}</td><td>${a.failed_login_count || 0}</td><td>${escH(a.last_login_at || '—')}</td><td>${a.restricted ? badge('restricted','bad') : badge('ok','')}</td><td>${a.mfa_enabled ? 'on' : 'off'}</td></tr>`).join('')}</tbody></table>` : '<p style="color:var(--muted)">No account security records yet.</p>'}
    </div>
    <div class="panel"><h2>Recent login events</h2>
      ${ev.filter(e => /login/i.test(e.event_type)).length ? `<div class="admin-list">${ev.filter(e => /login/i.test(e.event_type)).slice(0,30).map(e => `<div class="admin-item"><div class="info"><b>${escH(e.event_type)}</b> ${riskBadge(e.risk_level)}<p>${escH(e.email)} · ${escH(e.ip_address || '')}</p><small style="color:var(--muted)">${escH(e.created_at)}</small></div></div>`).join('')}</div>` : '<p style="color:var(--muted)">No login events yet.</p>'}
    </div>`;
  }

  function fraudHtml() {
    const risks = secData.risks || [];
    return `<div class="panel"><h2>Risk events</h2>
      ${risks.length ? `<div class="admin-list">${risks.slice(0,50).map(r => `<div class="admin-item"><div class="info"><b>${escH(r.category)}</b> ${riskBadge(r.risk_level)} <small>score ${r.risk_score}</small><p>${escH(r.detection_reason)}</p><small style="color:var(--muted)">${escH(r.related_account || '')} · ${escH(r.review_status)} · ${escH(r.created_at)}</small></div>
        <div class="acts">${r.review_status === 'pending' ? `<button class="btn sm" data-secrisk="${escH(r.id)}" data-act="resolve">Resolve</button><button class="btn sm line" data-secrisk="${escH(r.id)}" data-act="dismiss">Dismiss</button>` : ''}</div></div>`).join('')}</div>` : '<p style="color:var(--muted)">No risk events yet.</p>'}
    </div>`;
  }

  function reportsHtml() {
    const reps = secData.reports || [];
    return `<div class="panel"><h2>Reports & investigations</h2>
      ${reps.length ? `<div class="admin-list">${reps.slice(0,50).map(r => `<div class="admin-item"><div class="info"><b>${escH(r.target_type)}</b> ${badge(r.status,'')}<p>${escH(r.reason)}</p><small style="color:var(--muted)">${escH(r.reporter_email)} → ${escH(r.target_email || r.target_id)} · ${escH(r.created_at)}</small></div>
        <div class="acts">${r.status === 'open' || r.status === 'in_review' ? `<button class="btn sm" data-secrep="${escH(r.id)}" data-act="resolved">Resolve</button><button class="btn sm line" data-secrep="${escH(r.id)}" data-act="dismissed">Dismiss</button>` : ''}</div></div>`).join('')}</div>` : '<p style="color:var(--muted)">No reports yet.</p>'}
    </div>`;
  }

  function auditHtml() {
    const audits = secData.audits || [];
    return `<div class="panel"><h2>Security audit log</h2>
      ${audits.length ? `<div class="admin-list">${audits.slice(0,50).map(a => `<div class="admin-item"><div class="info"><b>${escH(a.action)}</b><p>${escH(a.details || '')}</p><small style="color:var(--muted)">${escH(a.admin_email)} · ${escH(a.target_type)} ${escH(a.target_id)} · ${escH(a.created_at)}</small></div></div>`).join('')}</div>` : '<p style="color:var(--muted)">No audit entries yet.</p>'}
    </div>`;
  }

  function settingsHtml() {
    const s = secData.settings;
    return `<div class="panel"><h2>Security settings</h2>
      <p style="color:var(--muted)">Configurable risk thresholds, rate limits, alert preferences. Stored in security_settings table.</p>
      <pre style="background:#f5f5f5;padding:8px;border-radius:6px;max-height:300px;overflow:auto;font-size:12px">${escH(JSON.stringify(s ? s.data : {}, null, 2))}</pre>
      <p class="formnote">Edit via comm_rpc_set_security_settings RPC. UI editor coming in next iteration.</p>
    </div>`;
  }

  // Click handlers for resolve/dismiss
  document.addEventListener('click', (e) => {
    const riskBtn = e.target.closest('[data-secrisk]');
    if (riskBtn) {
      const id = riskBtn.dataset.secrisk; const act = riskBtn.dataset.act;
      const sc = supa(); if (!sc) return;
      const status = act === 'resolve' ? 'resolved' : 'dismissed';
      sc.rpc('comm_rpc_review_risk_event', { p_risk_event_id: id, p_review_status: status, p_notes: '' }).then(() => loadAll().then(renderSecurity)).catch(() => {});
      return;
    }
    const repBtn = e.target.closest('[data-secrep]');
    if (repBtn) {
      const id = repBtn.dataset.secrep; const act = repBtn.dataset.act;
      const sc = supa(); if (!sc) return;
      sc.rpc('comm_rpc_resolve_security_report', { p_report_id: id, p_status: act, p_resolution: '' }).then(() => loadAll().then(renderSecurity)).catch(() => {});
      return;
    }
  });

  return {
    adminSection: adminSection,
    loadAll: loadAll,
    renderSecurity: renderSecurity
  };
})();
