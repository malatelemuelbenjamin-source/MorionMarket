// MorionMarket — Post & Jobs Portal Admin Section (MMJobsAdmin)
// Rendered natively inside admin.js under the "Post & Jobs" tab.

window.MMJobsAdmin = (function () {
  'use strict';

  const EMOJIS = ['🏛️', '🗂️', '🎓', '🩺', '📐', '🏗️', '💻', '🎧', '📣', '🏨', '🍽️', '🚚', '🌾', '🔧', '✍️', '🌐', '⏱️', '💼', '📅', '📢', '🏷️', '📋', '🤝', '🎉', '🧑‍🏫', '📚', '🪪', '🎯', '📰', '⭐'];
  let activeTab = 'overview';
  let jobFilter = 'all';
  let adFilter = 'all';
  let mountSeq = 0;

  function sh() {
    return window.MMJobs._shared;
  }

  async function mount(seq) {
    const host = document.getElementById('jbAdminHost');
    if (!host || seq !== mountSeq) return;
    const { api, safeEsc, say, fmtDate, fmtDateTime, statusLabel, badgeHtml, openPrivateCv, AD_DURATIONS } = sh();

    let data;
    try {
      data = await api('/admin/overview', { requireAuth: true });
    } catch (err) {
      if (seq !== mountSeq) return;
      host.innerHTML = `<div class="panel">
        <h3>Post &amp; Jobs Admin Access</h3>
        <p style="color:var(--muted)">${safeEsc(err.message)}</p>
        <div class="split-actions">
          <button class="btn sm" id="jbaRetry">Retry</button>
          ${window.MMDigital && typeof MMDigital.openAdminClaimModal === 'function'
            ? '<button class="btn sm sun" id="jbaClaim">Verify Admin Session</button>' : ''}
        </div>
      </div>`;
      host.querySelector('#jbaRetry')?.addEventListener('click', () => mount(seq));
      host.querySelector('#jbaClaim')?.addEventListener('click', () => MMDigital.openAdminClaimModal());
      return;
    }
    if (seq !== mountSeq) return;

    const badge = document.getElementById('jbCount');
    if (badge) badge.textContent = data.counts.totalPending > 0 ? String(data.counts.totalPending) : '';

    const c = data.counts;
    const tabs = [
      ['overview', 'Overview & Pricing'],
      ['jobs', `Jobs (${c.pendingJobs} pending)`],
      ['ads', `Ads (${c.pendingAds} pending)`],
      ['employers', `Employers (${c.employers})`],
      ['seekers', `Job Seekers (${c.seekers})`],
      ['applications', `Applications (${c.applications})`],
      ['job_cats', `Job Categories (${data.jobCategories.length})`],
      ['ad_cats', `Ad Categories (${data.adCategories.length})`],
      ['fees', `Fees & Credits (${c.pendingFees + c.pendingCreditReqs})`],
      ['reports', `Reports (${c.openReports})`],
      ['audit', 'Audit Log']
    ];

    const renderCatsTable = (group, list) => `
      <div class="jb-section-head">
        <div>
          <h3 style="margin:0">${group === 'ad' ? 'Classified & Advertisement Categories' : 'Employment Categories'}</h3>
          <p class="jb-hint" style="margin:2px 0 0">Add, edit, reorder, activate/deactivate, or remove unused categories.</p>
        </div>
        <button class="btn sm" data-add-cat="${group}">+ Add Category</button>
      </div>
      <div class="jb-table-wrap"><table class="jb-table">
        <thead><tr><th>Order</th><th>Category</th><th>Description</th><th>Posts</th><th>Status</th><th>Actions</th></tr></thead>
        <tbody>${list.map((cat, idx) => `
          <tr>
            <td style="white-space:nowrap">
              <button class="btn sm line" data-move-cat="${safeEsc(cat.id)}" data-group="${group}" data-dir="-1" ${idx === 0 ? 'disabled' : ''}>↑</button>
              <button class="btn sm line" data-move-cat="${safeEsc(cat.id)}" data-group="${group}" data-dir="1" ${idx === list.length - 1 ? 'disabled' : ''}>↓</button>
            </td>
            <td><strong>${safeEsc(cat.ico || '💼')} ${safeEsc(cat.name)}</strong><div class="jb-hint">${safeEsc(cat.slug)}</div></td>
            <td>${safeEsc(cat.description || '—')}</td>
            <td>${Number(cat.listingCount) || 0}</td>
            <td>${badgeHtml(cat.active ? 'published' : 'muted', cat.active ? 'Active' : 'Inactive')}</td>
            <td class="jb-row-actions">
              <button class="btn sm line" data-edit-cat="${safeEsc(cat.id)}" data-group="${group}">Edit</button>
              <button class="btn sm line" data-toggle-cat="${safeEsc(cat.id)}" data-active="${cat.active ? '1' : '0'}">${cat.active ? 'Disable' : 'Enable'}</button>
              <button class="btn sm line" data-del-cat="${safeEsc(cat.id)}" data-name="${safeEsc(cat.name)}" ${cat.listingCount > 0 ? 'disabled title="In use — disable instead"' : ''}>Delete</button>
            </td>
          </tr>`).join('')}</tbody>
      </table></div>`;

    let body = '';
    if (activeTab === 'overview') {
      body = `
        <div class="jb-kpis">
          <div class="jb-kpi"><strong>${c.pendingJobs}</strong><span>Pending Jobs</span></div>
          <div class="jb-kpi"><strong>${c.publishedJobs}</strong><span>Published Jobs</span></div>
          <div class="jb-kpi"><strong>${c.pendingAds}</strong><span>Pending Ads</span></div>
          <div class="jb-kpi"><strong>${c.publishedAds}</strong><span>Published Ads</span></div>
          <div class="jb-kpi"><strong>${c.employers}</strong><span>Employers</span></div>
          <div class="jb-kpi"><strong>${c.seekers}</strong><span>Job Seekers</span></div>
          <div class="jb-kpi"><strong>${c.applications}</strong><span>Applications</span></div>
          <div class="jb-kpi"><strong>${c.openReports}</strong><span>Open Reports</span></div>
          <div class="jb-kpi"><strong>₱${safeEsc(c.settledTotal)}</strong><span>Settled Fees</span></div>
        </div>
        <div class="jb-box">
          <h3>Listing Fee Policy Settings</h3>
          <p class="jb-hint" style="margin-top:0">Configure the per-post listing rate for new job listings and advertisements. No external payment gateway is connected — fees are tracked as manual reference records or post credits.</p>
          <form id="jbaSettingsForm" class="jb-form-grid" style="max-width:520px;margin-top:12px">
            <div class="jb-field">
              <label for="jbsFee">Fee per New Post (₱ PHP)</label>
              <input type="number" id="jbsFee" min="0" max="10000" step="1" value="${safeEsc(data.settings.listingFeePhp)}">
            </div>
            <div class="jb-field">
              <label for="jbsDays">Default Ad Duration</label>
              <select id="jbsDays">
                ${AD_DURATIONS.map(d => `<option value="${d}"${Number(data.settings.defaultAdDays) === d ? ' selected' : ''}>${d} days</option>`).join('')}
              </select>
            </div>
            <div class="span-2">
              <button class="btn sm" type="submit">Save Pricing Policy</button>
              <span class="jb-hint" style="margin-left:10px">Storage: ${safeEsc(data.storageMode || 'local')}</span>
            </div>
          </form>
        </div>`;
    } else if (activeTab === 'jobs') {
      const list = jobFilter === 'all' ? data.jobs : data.jobs.filter(j => j.status === jobFilter);
      body = `
        <div class="jb-section-head">
          <h3 style="margin:0">Job Listings (${list.length})</h3>
          <select id="jbaJobFilter" style="padding:6px 10px;border-radius:8px;border:1px solid var(--line)">
            <option value="all">All statuses</option>
            ${['pending_review', 'published', 'draft', 'rejected', 'closed', 'expired'].map(st => `<option value="${st}"${jobFilter === st ? ' selected' : ''}>${statusLabel(st)}</option>`).join('')}
          </select>
        </div>
        ${list.length ? `<div class="jb-list">${list.map(j => `
          <div class="jb-row-card">
            <div class="jb-row-main">
              <div class="jb-tags" style="margin-bottom:4px">
                ${badgeHtml(j.status)} ${badgeHtml(j.feeStatus)}
                ${j.feeRef ? `<span class="jb-badge">${safeEsc(j.feeRef)}</span>` : ''}
                ${j.featured ? '<span class="jb-badge featured">★ Featured</span>' : ''}
                ${j.urgent ? '<span class="jb-badge urgent">Urgent</span>' : ''}
              </div>
              <strong><a href="#/jobs/item/${encodeURIComponent(j.id)}">${safeEsc(j.title)}</a></strong>
              <div class="jb-hint">${safeEsc(j.companyName)} (${safeEsc(j.ownerEmail)}) · ${safeEsc(j.categoryName)} · ${safeEsc(j.municipality)} · Closes ${safeEsc(fmtDate(j.deadline))}</div>
              ${j.reviewReason ? `<div class="jb-hint" style="color:#991b1b">Note: ${safeEsc(j.reviewReason)}</div>` : ''}
            </div>
            <div class="jb-row-actions">
              ${j.status !== 'published' ? (j.feeStatus === 'pending_verification'
                ? `<button class="btn sm ok" data-adm-job="approve_settle" data-id="${safeEsc(j.id)}">Settle &amp; Approve</button>
                   <button class="btn sm line" data-adm-job="approve_waive" data-id="${safeEsc(j.id)}">Waive &amp; Approve</button>`
                : `<button class="btn sm ok" data-adm-job="approve" data-id="${safeEsc(j.id)}">Approve</button>`) : ''}
              ${['pending_review', 'published'].includes(j.status) ? `<button class="btn sm line" data-adm-job="reject" data-id="${safeEsc(j.id)}">Reject</button>` : ''}
              <button class="btn sm line" data-adm-job="toggle_featured" data-id="${safeEsc(j.id)}">${j.featured ? 'Unfeature' : 'Feature'}</button>
              <button class="btn sm line" data-adm-job="toggle_urgent" data-id="${safeEsc(j.id)}">${j.urgent ? 'Clear Urgent' : 'Mark Urgent'}</button>
              ${j.status === 'published' ? `<button class="btn sm line" data-adm-job="expire" data-id="${safeEsc(j.id)}">Expire</button>` : ''}
            </div>
          </div>`).join('')}</div>` : '<div class="jb-empty"><p>No job listings in this view.</p></div>'}`;
    } else if (activeTab === 'ads') {
      const list = adFilter === 'all' ? data.ads : data.ads.filter(a => a.status === adFilter);
      body = `
        <div class="jb-section-head">
          <h3 style="margin:0">Advertisements (${list.length})</h3>
          <select id="jbaAdFilter" style="padding:6px 10px;border-radius:8px;border:1px solid var(--line)">
            <option value="all">All statuses</option>
            ${['pending_review', 'published', 'draft', 'rejected', 'expired'].map(st => `<option value="${st}"${adFilter === st ? ' selected' : ''}>${statusLabel(st)}</option>`).join('')}
          </select>
        </div>
        ${list.length ? `<div class="jb-list">${list.map(a => `
          <div class="jb-row-card">
            <div class="jb-row-main">
              <div class="jb-tags" style="margin-bottom:4px">
                ${badgeHtml(a.status)} ${badgeHtml(a.feeStatus)}
                ${a.feeRef ? `<span class="jb-badge">${safeEsc(a.feeRef)}</span>` : ''}
                ${a.featured ? '<span class="jb-badge featured">★ Featured</span>' : ''}
              </div>
              <strong><a href="#/jobs/ad/${encodeURIComponent(a.id)}">${safeEsc(a.title)}</a></strong>
              <div class="jb-hint">${safeEsc(a.businessName)} (${safeEsc(a.ownerEmail)}) · ${safeEsc(a.categoryName)} · ${safeEsc(a.municipality)} · ${a.durationDays} days</div>
              ${a.reviewReason ? `<div class="jb-hint" style="color:#991b1b">Note: ${safeEsc(a.reviewReason)}</div>` : ''}
            </div>
            <div class="jb-row-actions">
              ${a.status !== 'published' ? (a.feeStatus === 'pending_verification'
                ? `<button class="btn sm ok" data-adm-ad="approve_settle" data-id="${safeEsc(a.id)}">Settle &amp; Approve</button>
                   <button class="btn sm line" data-adm-ad="approve_waive" data-id="${safeEsc(a.id)}">Waive &amp; Approve</button>`
                : `<button class="btn sm ok" data-adm-ad="approve" data-id="${safeEsc(a.id)}">Approve</button>`) : ''}
              ${['pending_review', 'published'].includes(a.status) ? `<button class="btn sm line" data-adm-ad="reject" data-id="${safeEsc(a.id)}">Reject</button>` : ''}
              <button class="btn sm line" data-adm-ad="toggle_featured" data-id="${safeEsc(a.id)}">${a.featured ? 'Unfeature' : 'Feature'}</button>
            </div>
          </div>`).join('')}</div>` : '<div class="jb-empty"><p>No advertisements in this view.</p></div>'}`;
    } else if (activeTab === 'employers') {
      body = data.employers.length ? `<div class="jb-list">${data.employers.map(e => `
        <div class="jb-row-card">
          <div class="jb-row-main">
            <strong>${safeEsc(e.companyName)}</strong>
            ${e.verifiedBadge ? '<span class="jb-verified">✓ Verified</span>' : ''}
            ${e.suspended ? badgeHtml('suspended', 'Suspended') : badgeHtml('published', 'Active')}
            <div class="jb-hint">${safeEsc(e.email)} · ${safeEsc(e.municipality)} · ${e.publishedJobCount}/${e.jobCount} live jobs</div>
            ${e.suspendReason ? `<div class="jb-hint" style="color:#991b1b">${safeEsc(e.suspendReason)}</div>` : ''}
          </div>
          <div class="jb-row-actions">
            <button class="btn sm line" data-adm-emp="toggle_verified" data-id="${safeEsc(e.id)}">${e.verifiedBadge ? 'Remove Badge' : 'Verify Badge'}</button>
            <button class="btn sm ${e.suspended ? 'ok' : 'line'}" data-adm-emp="${e.suspended ? 'restore' : 'suspend'}" data-id="${safeEsc(e.id)}">${e.suspended ? 'Restore' : 'Suspend'}</button>
          </div>
        </div>`).join('')}</div>` : '<div class="jb-empty"><p>No employers registered yet.</p></div>';
    } else if (activeTab === 'seekers') {
      body = data.seekers.length ? `<div class="jb-table-wrap"><table class="jb-table">
        <thead><tr><th>Name</th><th>Email</th><th>Municipality</th><th>Skills</th><th>Applications</th><th>Resume</th></tr></thead>
        <tbody>${data.seekers.map(s => `
          <tr>
            <td><strong>${safeEsc(s.fullName)}</strong><div class="jb-hint">${safeEsc(s.contactNumber || '')}</div></td>
            <td>${safeEsc(s.email)}</td>
            <td>${safeEsc(s.municipality || '—')}</td>
            <td>${s.skillsCount}</td>
            <td>${s.appCount}</td>
            <td>${s.hasCv ? `<button class="btn sm line" data-adm-cv="${safeEsc(s.cvDocId)}" data-cv-name="${safeEsc(s.cvFileName || 'resume.pdf')}">View CV</button>` : '—'}</td>
          </tr>`).join('')}</tbody>
      </table></div>` : '<div class="jb-empty"><p>No job seeker profiles yet.</p></div>';
    } else if (activeTab === 'applications') {
      body = data.applications.length ? `<div class="jb-table-wrap"><table class="jb-table">
        <thead><tr><th>Applicant</th><th>Job Title</th><th>Employer</th><th>Status</th><th>Submitted</th><th></th></tr></thead>
        <tbody>${data.applications.map(a => `
          <tr>
            <td><strong>${safeEsc(a.seekerName)}</strong><div class="jb-hint">${safeEsc(a.seekerEmail)}</div></td>
            <td>${safeEsc(a.jobTitle)}</td>
            <td>${safeEsc(a.companyName)}</td>
            <td>${badgeHtml(a.status)}</td>
            <td>${safeEsc(fmtDate(a.createdAt))}</td>
            <td><a class="btn sm line" href="#/jobs/application/${encodeURIComponent(a.id)}">Inspect</a></td>
          </tr>`).join('')}</tbody>
      </table></div>` : '<div class="jb-empty"><p>No applications submitted yet.</p></div>';
    } else if (activeTab === 'job_cats') {
      body = renderCatsTable('job', data.jobCategories);
    } else if (activeTab === 'ad_cats') {
      body = renderCatsTable('ad', data.adCategories);
    } else if (activeTab === 'fees') {
      body = `
        <div class="jb-box" style="margin-bottom:16px">
          <h3>Grant Post Credits Manually</h3>
          <form id="jbaGrantForm" class="jb-filters" style="border:0;padding:0;margin:10px 0 0">
            <div class="jb-field"><label for="jbgEmail">User Email</label><input type="email" id="jbgEmail" required placeholder="employer@example.com"></div>
            <div class="jb-field"><label for="jbgQty">Credits</label><input type="number" id="jbgQty" min="1" max="500" value="5" required></div>
            <div class="jb-field"><label for="jbgReason">Reason / Reference</label><input id="jbgReason" maxlength="300" placeholder="e.g., Manual receipt verified"></div>
            <button class="btn sm" type="submit">Grant Credits</button>
          </form>
        </div>
        ${data.creditRequests.length ? `
          <h3>Credit Requests (${data.creditRequests.length})</h3>
          <div class="jb-list" style="margin-bottom:18px">${data.creditRequests.map(r => `
            <div class="jb-row-card">
              <div>
                <strong>${safeEsc(r.email)}</strong> — ${r.credits} credit(s) (₱${safeEsc(r.amountPhp)}) ${badgeHtml(r.status)}
                <div class="jb-hint"><code>${safeEsc(r.referenceId)}</code> · ${safeEsc(fmtDateTime(r.createdAt))}${r.note ? ' · ' + safeEsc(r.note) : ''}</div>
              </div>
              ${r.status === 'pending' ? `<div class="jb-row-actions">
                <button class="btn sm ok" data-adm-creq="approve" data-id="${safeEsc(r.id)}">Approve</button>
                <button class="btn sm line" data-adm-creq="decline" data-id="${safeEsc(r.id)}">Decline</button>
              </div>` : `<span class="jb-hint">${safeEsc(r.adminNote)}</span>`}
            </div>`).join('')}</div>` : ''}
        <h3>Listing Fee Ledger (${data.feeRecords.length})</h3>
        ${data.feeRecords.length ? `<div class="jb-table-wrap"><table class="jb-table">
          <thead><tr><th>Reference</th><th>Owner</th><th>Post</th><th>Amount</th><th>Status</th><th>Actions</th></tr></thead>
          <tbody>${data.feeRecords.map(f => `
            <tr>
              <td><code>${safeEsc(f.referenceId)}</code><div class="jb-hint">${safeEsc(fmtDate(f.createdAt))}</div></td>
              <td>${safeEsc(f.ownerEmail)}</td>
              <td>${safeEsc(f.targetTitle)} <span class="jb-hint">(${safeEsc(f.targetType)})</span></td>
              <td>₱${safeEsc(f.amountPhp)}</td>
              <td>${badgeHtml(f.status)}<div class="jb-hint">${safeEsc(f.methodNote)}</div></td>
              <td class="jb-row-actions">
                ${f.status === 'pending_verification' ? `
                  <button class="btn sm ok" data-adm-fee="settle" data-id="${safeEsc(f.id)}">Settle</button>
                  <button class="btn sm line" data-adm-fee="waive" data-id="${safeEsc(f.id)}">Waive</button>` : ''}
                ${f.status === 'settled' ? `<button class="btn sm line" data-adm-fee="refund" data-id="${safeEsc(f.id)}">Mark Refunded</button>` : ''}
              </td>
            </tr>`).join('')}</tbody>
        </table></div>` : '<div class="jb-empty"><p>No fee records yet.</p></div>'}`;
    } else if (activeTab === 'reports') {
      body = data.reports.length ? `<div class="jb-list">${data.reports.map(r => `
        <div class="jb-row-card">
          <div class="jb-row-main">
            ${badgeHtml(r.status)} <span class="jb-badge">${safeEsc(r.targetType)}</span>
            <strong style="margin-left:6px">${safeEsc(r.reason)}</strong>
            <div class="jb-hint">${safeEsc(r.targetTitle || r.targetId)} · Reported by ${safeEsc(r.reporterEmail)} · ${safeEsc(fmtDateTime(r.createdAt))}</div>
            <div style="font-size:13px;margin-top:4px">${safeEsc(r.details)}</div>
          </div>
          <div class="jb-row-actions">
            ${['open', 'reviewing'].includes(r.status) ? `
              <button class="btn sm ok" data-adm-rpt="resolved" data-id="${safeEsc(r.id)}">Resolve</button>
              <button class="btn sm line" data-adm-rpt="dismissed" data-id="${safeEsc(r.id)}">Dismiss</button>` : `<span class="jb-hint">${safeEsc(r.adminNote)}</span>`}
          </div>
        </div>`).join('')}</div>` : '<div class="jb-empty"><p>No reports submitted.</p></div>';
    } else if (activeTab === 'audit') {
      body = data.auditLogs.length ? `<div class="jb-table-wrap"><table class="jb-table">
        <thead><tr><th>Time</th><th>Actor</th><th>Action</th><th>Target</th><th>Details</th></tr></thead>
        <tbody>${data.auditLogs.map(l => `
          <tr>
            <td style="white-space:nowrap">${safeEsc(fmtDateTime(l.createdAt))}</td>
            <td>${safeEsc(l.actorEmail)}</td>
            <td><code>${safeEsc(l.action)}</code></td>
            <td>${safeEsc(l.targetType)}</td>
            <td>${safeEsc(l.reason)}</td>
          </tr>`).join('')}</tbody>
      </table></div>` : '<div class="jb-empty"><p>No audit log entries yet.</p></div>';
    }

    host.innerHTML = `
      <div class="panel">
        <div class="jb-section-head" style="margin-bottom:12px">
          <div>
            <h2 style="margin:0">Post &amp; Jobs Portal Management</h2>
            <p class="jb-hint" style="margin:2px 0 0">Moderate job posts, advertisements, categories, employers, applications, reports, and ₱${safeEsc(data.settings.listingFeePhp)} listing-fee records.</p>
          </div>
          <a class="btn sm line" href="#/jobs">Open Portal</a>
        </div>
        <div class="jb-admin-tabs">
          ${tabs.map(([id, lbl]) => `<button type="button" data-jba-tab="${id}" class="${activeTab === id ? 'active' : ''}">${safeEsc(lbl)}</button>`).join('')}
        </div>
        ${body}
      </div>`;

    // Tab switching
    host.querySelectorAll('[data-jba-tab]').forEach(btn => {
      btn.addEventListener('click', () => { activeTab = btn.dataset.jbaTab; mount(seq); });
    });

    // Settings
    host.querySelector('#jbaSettingsForm')?.addEventListener('submit', async e => {
      e.preventDefault();
      try {
        await api('/admin/settings', {
          method: 'POST', requireAuth: true,
          body: {
            listingFeePhp: Number(host.querySelector('#jbsFee').value),
            defaultAdDays: Number(host.querySelector('#jbsDays').value)
          }
        });
        say('Listing fee policy saved.');
        mount(seq);
      } catch (err) { say(err.message); }
    });

    // Reason modal helper (never uses window.prompt)
    const askReason = (title, placeholder, onConfirm) => {
      openModal(`
        <h2 style="margin-top:0">${safeEsc(title)}</h2>
        <form id="jbaReasonForm" class="jb-list">
          <div class="jb-field"><textarea id="jbaReasonTxt" required minlength="4" maxlength="400" placeholder="${safeEsc(placeholder)}"></textarea></div>
          <div class="split-actions">
            <button class="btn" type="submit">Confirm</button>
            <button class="btn line" type="button" id="jbaReasonNo">Cancel</button>
          </div>
        </form>
      `);
      document.getElementById('jbaReasonNo')?.addEventListener('click', closeModal);
      document.getElementById('jbaReasonForm')?.addEventListener('submit', async e => {
        e.preventDefault();
        const reason = document.getElementById('jbaReasonTxt').value.trim();
        closeModal();
        await onConfirm(reason);
      });
    };

    // Jobs actions
    host.querySelector('#jbaJobFilter')?.addEventListener('change', e => { jobFilter = e.target.value; mount(seq); });
    host.querySelectorAll('[data-adm-job]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.id;
        const act = btn.dataset.admJob;
        const send = async payload => {
          try {
            await api('/admin/jobs/' + encodeURIComponent(id), { method: 'POST', requireAuth: true, body: payload });
            say('Job updated.');
            mount(seq);
          } catch (err) { say(err.message); }
        };
        if (act === 'reject') return askReason('Reject Job Listing', 'Explain what needs to be fixed so the employer can revise.', r => send({ action: 'reject', reason: r }));
        if (act === 'approve_settle') return send({ action: 'approve', settleFee: true });
        if (act === 'approve_waive') return send({ action: 'approve', waiveFee: true });
        return send({ action: act });
      });
    });

    // Ads actions
    host.querySelector('#jbaAdFilter')?.addEventListener('change', e => { adFilter = e.target.value; mount(seq); });
    host.querySelectorAll('[data-adm-ad]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.id;
        const act = btn.dataset.admAd;
        const send = async payload => {
          try {
            await api('/admin/ads/' + encodeURIComponent(id), { method: 'POST', requireAuth: true, body: payload });
            say('Advertisement updated.');
            mount(seq);
          } catch (err) { say(err.message); }
        };
        if (act === 'reject') return askReason('Reject Advertisement', 'Provide a reason for rejection.', r => send({ action: 'reject', reason: r }));
        if (act === 'approve_settle') return send({ action: 'approve', settleFee: true });
        if (act === 'approve_waive') return send({ action: 'approve', waiveFee: true });
        return send({ action: act });
      });
    });

    // Employers actions
    host.querySelectorAll('[data-adm-emp]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.id;
        const act = btn.dataset.admEmp;
        const send = async payload => {
          try {
            await api('/admin/employers/' + encodeURIComponent(id), { method: 'POST', requireAuth: true, body: payload });
            say('Employer updated.');
            mount(seq);
          } catch (err) { say(err.message); }
        };
        if (act === 'suspend') return askReason('Suspend Employer Account', 'Enter reason for suspension.', r => send({ action: 'suspend', reason: r }));
        return send({ action: act });
      });
    });

    // Seeker CV viewer
    host.querySelectorAll('[data-adm-cv]').forEach(btn => {
      btn.addEventListener('click', () => openPrivateCv(btn.dataset.admCv, btn.dataset.cvName, false));
    });

    // Category create / edit / toggle / reorder / delete
    const openCatModal = (group, cat) => {
      openModal(`
        <h2 style="margin-top:0">${cat ? 'Edit' : 'Add'} ${group === 'ad' ? 'Advertisement' : 'Job'} Category</h2>
        <form id="jbaCatForm" class="jb-list">
          <div class="jb-field">
            <label for="jbcName">Category Name *</label>
            <input id="jbcName" required minlength="2" maxlength="80" value="${safeEsc(cat?.name || '')}">
          </div>
          <div class="jb-field">
            <label for="jbcIco">Icon Emoji</label>
            <input id="jbcIco" maxlength="8" value="${safeEsc(cat?.ico || (group === 'ad' ? '📢' : '💼'))}">
            <div class="jb-emoji-strip">${EMOJIS.map(em => `<button type="button" class="jb-emoji-btn" data-em="${em}">${em}</button>`).join('')}</div>
          </div>
          <div class="jb-field">
            <label for="jbcDesc">Description</label>
            <input id="jbcDesc" maxlength="220" value="${safeEsc(cat?.description || '')}">
          </div>
          <div class="split-actions">
            <button class="btn" type="submit">Save Category</button>
            <button class="btn line" type="button" id="jbcCancel">Cancel</button>
          </div>
        </form>
      `);
      document.querySelectorAll('[data-em]').forEach(b => {
        b.addEventListener('click', () => { document.getElementById('jbcIco').value = b.dataset.em; });
      });
      document.getElementById('jbcCancel')?.addEventListener('click', closeModal);
      document.getElementById('jbaCatForm')?.addEventListener('submit', async e => {
        e.preventDefault();
        try {
          await api('/admin/categories', {
            method: 'POST', requireAuth: true,
            body: {
              id: cat?.id,
              group,
              name: document.getElementById('jbcName').value.trim(),
              ico: document.getElementById('jbcIco').value.trim(),
              description: document.getElementById('jbcDesc').value.trim()
            }
          });
          closeModal();
          say('Category saved.');
          mount(seq);
        } catch (err) { say(err.message); }
      });
    };

    host.querySelectorAll('[data-add-cat]').forEach(b => b.addEventListener('click', () => openCatModal(b.dataset.addCat, null)));
    host.querySelectorAll('[data-edit-cat]').forEach(b => {
      b.addEventListener('click', () => {
        const list = b.dataset.group === 'ad' ? data.adCategories : data.jobCategories;
        openCatModal(b.dataset.group, list.find(x => x.id === b.dataset.editCat));
      });
    });
    host.querySelectorAll('[data-toggle-cat]').forEach(b => {
      b.addEventListener('click', async () => {
        try {
          await api('/admin/categories', {
            method: 'POST', requireAuth: true,
            body: { id: b.dataset.toggleCat, active: b.dataset.active !== '1' }
          });
          say('Category status updated.');
          mount(seq);
        } catch (err) { say(err.message); }
      });
    });
    host.querySelectorAll('[data-move-cat]').forEach(b => {
      b.addEventListener('click', async () => {
        const group = b.dataset.group;
        const dir = Number(b.dataset.dir);
        const ids = (group === 'ad' ? data.adCategories : data.jobCategories).map(x => x.id);
        const i = ids.indexOf(b.dataset.moveCat);
        const j = i + dir;
        if (i < 0 || j < 0 || j >= ids.length) return;
        [ids[i], ids[j]] = [ids[j], ids[i]];
        try {
          await api('/admin/categories', { method: 'POST', requireAuth: true, body: { action: 'reorder', group, orderedIds: ids } });
          mount(seq);
        } catch (err) { say(err.message); }
      });
    });
    host.querySelectorAll('[data-del-cat]').forEach(b => {
      b.addEventListener('click', async () => {
        try {
          await api('/admin/categories/' + encodeURIComponent(b.dataset.delCat), { method: 'DELETE', requireAuth: true });
          say(`Deleted "${b.dataset.name}".`);
          mount(seq);
        } catch (err) { say(err.message); }
      });
    });

    // Fees & Credits
    host.querySelector('#jbaGrantForm')?.addEventListener('submit', async e => {
      e.preventDefault();
      try {
        await api('/admin/credits', {
          method: 'POST', requireAuth: true,
          body: {
            email: host.querySelector('#jbgEmail').value.trim(),
            credits: Number(host.querySelector('#jbgQty').value),
            reason: host.querySelector('#jbgReason').value.trim()
          }
        });
        say('Credits granted.');
        mount(seq);
      } catch (err) { say(err.message); }
    });
    host.querySelectorAll('[data-adm-creq]').forEach(b => {
      b.addEventListener('click', async () => {
        try {
          await api('/admin/credit-requests/' + encodeURIComponent(b.dataset.id), {
            method: 'POST', requireAuth: true, body: { action: b.dataset.admCreq }
          });
          say('Credit request processed.');
          mount(seq);
        } catch (err) { say(err.message); }
      });
    });
    host.querySelectorAll('[data-adm-fee]').forEach(b => {
      b.addEventListener('click', async () => {
        try {
          await api('/admin/fees/' + encodeURIComponent(b.dataset.id), {
            method: 'POST', requireAuth: true, body: { action: b.dataset.admFee }
          });
          say('Fee record updated.');
          mount(seq);
        } catch (err) { say(err.message); }
      });
    });

    // Reports
    host.querySelectorAll('[data-adm-rpt]').forEach(b => {
      b.addEventListener('click', () => {
        askReason('Update Report', 'Add resolution note.', async note => {
          try {
            await api('/admin/reports/' + encodeURIComponent(b.dataset.id), {
              method: 'POST', requireAuth: true, body: { status: b.dataset.admRpt, adminNote: note }
            });
            say('Report updated.');
            mount(seq);
          } catch (err) { say(err.message); }
        });
      });
    });
  }

  function render() {
    const seq = ++mountSeq;
    queueMicrotask(() => mount(seq));
    return '<div id="jbAdminHost"><div class="panel">Loading Post &amp; Jobs management...</div></div>';
  }

  return { render };
})();
