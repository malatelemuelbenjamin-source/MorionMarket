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
    const { api, safeEsc, safeUrl, say, fmtDate, fmtDateTime, statusLabel, badgeHtml, openPrivateCv, AD_DURATIONS, EMP_TYPES, townOptions, uploadImageFile, newSubKey, defaultDeadline } = sh();

    if ((typeof MMDigital === 'object' ? MMDigital : null) && typeof MMDigital.syncSession === 'function') {
      try { await MMDigital.syncSession(); } catch (e) { /* server call handles final check */ }
    }
    if (seq !== mountSeq) return;

    let data;
    try {
      data = await api('/admin/overview', { requireAuth: true });
    } catch (err) {
      if (seq !== mountSeq) return;
      if (err.status === 403) {
        host.innerHTML = `<div class="panel" style="max-width:540px">
          <h3 style="margin-top:0">Owner Access Only</h3>
          <p style="color:var(--muted)">Only the MorionMarket owner account can approve or manage Post &amp; Jobs listings.</p>
        </div>`;
        return;
      }
      if (err.status === 401) {
        const localU = typeof currentUser === 'function' ? currentUser() : null;
        const clientAdmin = !!(localU && typeof isAdmin === 'function' && isAdmin());
        if (clientAdmin) {
          host.innerHTML = `<div class="panel" style="max-width:480px">
            <h3 style="margin-top:0">Unlock Post &amp; Jobs Admin</h3>
            <p class="jb-hint" style="margin-top:0">Recognized administrator: <strong>${safeEsc(localU.email)}</strong>. Enter your admin password once to start posting, approving, and declining directly.</p>
            <form id="jbaQuickUnlockForm" class="jb-list" style="margin-top:10px">
              <div class="jb-field">
                <label for="jbaUnlockPass">Admin Password</label>
                <input id="jbaUnlockPass" type="password" minlength="4" required placeholder="Enter admin password" autocomplete="current-password">
              </div>
              <div class="split-actions">
                <button class="btn" type="submit" id="jbaUnlockBtn">Unlock Admin Access</button>
              </div>
            </form>
          </div>`;
          host.querySelector('#jbaQuickUnlockForm')?.addEventListener('submit', async ev => {
            ev.preventDefault();
            const pass = host.querySelector('#jbaUnlockPass')?.value || '';
            const btn = host.querySelector('#jbaUnlockBtn');
            if (btn) { btn.disabled = true; btn.textContent = 'Unlocking...'; }
            const dig = typeof MMDigital === 'object' ? MMDigital : (window.MMDigital || null);
            const res = dig && typeof dig.onAuthSuccess === 'function'
              ? await dig.onAuthSuccess('in', localU.email, pass, localU.name || 'Lemuel Benjamin Malate')
              : { ok: false, error: 'Auth service unavailable.' };
            if (res && res.ok) {
              say('Admin access unlocked across all portals.');
              mount(seq);
            } else {
              if (btn) { btn.disabled = false; btn.textContent = 'Unlock Admin Access'; }
              say((res && res.error) || 'Incorrect admin password.');
            }
          });
          return;
        }
        host.innerHTML = `<div class="panel" style="max-width:480px">
          <h3 style="margin-top:0">Owner Sign In Required</h3>
          <p class="jb-hint" style="margin-top:0">Sign in with your administrator email (<code>lemuebenjamin.malate@gmail.com</code>) to approve, decline, and publish jobs &amp; ads immediately.</p>
          <div class="split-actions" style="margin-top:12px">
            <button class="btn" type="button" id="jbaOpenSignIn">Sign In as Admin</button>
          </div>
        </div>`;
        host.querySelector('#jbaOpenSignIn')?.addEventListener('click', () => {
          if (typeof openAuth === 'function') openAuth('in', () => mount(seq));
        });
        return;
      }
      host.innerHTML = `<div class="panel">
        <h3 style="margin-top:0">Could not load Post &amp; Jobs</h3>
        <p style="color:var(--muted)">${safeEsc(err.message)}</p>
      </div>`;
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
      const pendingJobRows = data.jobs.filter(j => j.status === 'pending_review');
      const pendingAdRows = data.ads.filter(a => a.status === 'pending_review');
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
        ${(pendingJobRows.length || pendingAdRows.length) ? `
        <div class="jb-box" style="margin-bottom:16px">
          <div class="jb-section-head" style="margin-bottom:10px">
            <h3 style="margin:0">Waiting for Your Approval (${pendingJobRows.length + pendingAdRows.length})</h3>
          </div>
          <div class="jb-list">
            ${pendingJobRows.map(j => `
              <div class="jb-row-card">
                <div class="jb-row-main">
                  <div class="jb-tags" style="margin-bottom:4px">
                    <span class="jb-badge">Job</span> ${badgeHtml(j.feeStatus)}
                    ${j.feeRef ? `<span class="jb-badge">${safeEsc(j.feeRef)}</span>` : ''}
                  </div>
                  <strong>${safeEsc(j.title)}</strong>
                  <div class="jb-hint">${safeEsc(j.companyName)} (${safeEsc(j.ownerEmail)}) · ${safeEsc(j.categoryName)} · ${safeEsc(j.municipality)}</div>
                </div>
                <div class="jb-row-actions">
                  ${j.feeStatus === 'pending_verification'
                    ? `<button class="btn sm ok" data-adm-job="approve_settle" data-id="${safeEsc(j.id)}">Settle &amp; Approve</button>
                       <button class="btn sm line" data-adm-job="approve_waive" data-id="${safeEsc(j.id)}">Waive &amp; Approve</button>`
                    : `<button class="btn sm ok" data-adm-job="approve" data-id="${safeEsc(j.id)}">Approve</button>`}
                  <button class="btn sm line" data-adm-job="reject" data-id="${safeEsc(j.id)}">Decline</button>
                  <button class="btn sm line" data-edit-job="${safeEsc(j.id)}">Edit</button>
                </div>
              </div>`).join('')}
            ${pendingAdRows.map(a => `
              <div class="jb-row-card">
                <div class="jb-row-main">
                  <div class="jb-tags" style="margin-bottom:4px">
                    <span class="jb-badge">Ad</span> ${badgeHtml(a.feeStatus)}
                    ${a.feeRef ? `<span class="jb-badge">${safeEsc(a.feeRef)}</span>` : ''}
                  </div>
                  <strong>${safeEsc(a.title)}</strong>
                  <div class="jb-hint">${safeEsc(a.businessName)} (${safeEsc(a.ownerEmail)}) · ${safeEsc(a.categoryName)} · ${safeEsc(a.municipality)} · ${a.durationDays} days</div>
                </div>
                <div class="jb-row-actions">
                  ${a.feeStatus === 'pending_verification'
                    ? `<button class="btn sm ok" data-adm-ad="approve_settle" data-id="${safeEsc(a.id)}">Settle &amp; Approve</button>
                       <button class="btn sm line" data-adm-ad="approve_waive" data-id="${safeEsc(a.id)}">Waive &amp; Approve</button>`
                    : `<button class="btn sm ok" data-adm-ad="approve" data-id="${safeEsc(a.id)}">Approve</button>`}
                  <button class="btn sm line" data-adm-ad="reject" data-id="${safeEsc(a.id)}">Decline</button>
                  <button class="btn sm line" data-edit-ad="${safeEsc(a.id)}">Edit</button>
                </div>
              </div>`).join('')}
          </div>
        </div>` : ''}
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
              ${['pending_review', 'published'].includes(j.status) ? `<button class="btn sm line" data-adm-job="reject" data-id="${safeEsc(j.id)}">Decline</button>` : ''}
              <button class="btn sm line" data-edit-job="${safeEsc(j.id)}">Edit</button>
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
              ${['pending_review', 'published'].includes(a.status) ? `<button class="btn sm line" data-adm-ad="reject" data-id="${safeEsc(a.id)}">Decline</button>` : ''}
              <button class="btn sm line" data-edit-ad="${safeEsc(a.id)}">Edit</button>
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
          <div class="jb-row-actions">
            <button type="button" class="btn sm" id="jbaQuickPostJob">+ Post Job Now</button>
            <button type="button" class="btn sm sun" id="jbaQuickPostAd">+ Post Ad Now</button>
            <a class="btn sm line" href="#/jobs">Open Portal</a>
          </div>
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

    // Direct in-dashboard Quick-Post Job modal (publishes live immediately, fee waived)
    const activeJobCats = (data.jobCategories || []).filter(cat => cat.active);
    const activeAdCats = (data.adCategories || []).filter(cat => cat.active);
    const adminContact = (typeof currentUser === 'function' && currentUser()?.email) || (typeof ADMIN_EMAIL === 'string' ? ADMIN_EMAIL : 'lemuebenjamin.malate@gmail.com');

    host.querySelector('#jbaQuickPostJob')?.addEventListener('click', () => {
      let uploadedImg;
      const subKey = newSubKey('admjob');
      openModal(`
        <h2 style="margin-top:0">Post Job Directly (Live Immediately)</h2>
        <p class="jb-hint" style="margin-top:0">Admin post — bypasses approval and waives the listing fee automatically.</p>
        <form id="jbaQpJobForm" class="jb-form-grid" style="margin-top:12px">
          <div class="jb-field">
            <label for="qpjTitle">Job Title *</label>
            <input id="qpjTitle" required minlength="3" maxlength="120" placeholder="e.g., Store Cashier or Delivery Rider">
          </div>
          <div class="jb-field">
            <label for="qpjCat">Category</label>
            <select id="qpjCat">${activeJobCats.map(cat => `<option value="${safeEsc(cat.id)}">${safeEsc(cat.ico || '💼')} ${safeEsc(cat.name)}</option>`).join('')}</select>
          </div>
          <div class="jb-field">
            <label for="qpjComp">Company / Office</label>
            <input id="qpjComp" maxlength="120" value="MorionMarket Official">
          </div>
          <div class="jb-field">
            <label for="qpjTown">Municipality</label>
            <select id="qpjTown">${townOptions('Boac')}</select>
          </div>
          <div class="jb-field">
            <label for="qpjType">Employment Type</label>
            <select id="qpjType">${EMP_TYPES.map(t => `<option value="${safeEsc(t.id)}">${safeEsc(t.label)}</option>`).join('')}</select>
          </div>
          <div class="jb-field">
            <label for="qpjDeadline">Application Deadline</label>
            <input id="qpjDeadline" type="date" value="${safeEsc(defaultDeadline(30))}">
          </div>
          <div class="jb-field">
            <label for="qpjSal">Salary Note (optional)</label>
            <input id="qpjSal" maxlength="80" placeholder="e.g., ₱15,000/month or Negotiable">
          </div>
          <div class="jb-field">
            <label for="qpjContact">Contact Info (optional)</label>
            <input id="qpjContact" maxlength="220" value="${safeEsc(adminContact)}" placeholder="Phone number or email">
          </div>
          <div class="jb-field span-2">
            <label for="qpjDesc">Job Details / Description *</label>
            <textarea id="qpjDesc" required minlength="5" maxlength="4000" rows="4" placeholder="Role summary, key duties, requirements, and how to apply."></textarea>
          </div>
          <div class="jb-field span-2">
            <label for="qpjImg">Banner / Flyer Image (optional)</label>
            <input id="qpjImg" type="file" accept="image/jpeg,image/png,image/webp,image/gif">
            <div id="qpjImgPv" style="margin-top:6px"></div>
          </div>
          <div class="jb-field span-2" style="display:flex;gap:18px;flex-wrap:wrap;flex-direction:row">
            <label class="jb-check"><input type="checkbox" id="qpjUrgent"> Urgent Hiring</label>
            <label class="jb-check"><input type="checkbox" id="qpjFeatured"> Feature on Homepage</label>
          </div>
          <div class="span-2 split-actions">
            <button class="btn" type="submit" id="qpjSubmit">Publish Live Now (₱0)</button>
            <a class="btn line" href="#/jobs/employer/new" id="qpjFull">Full Form</a>
            <button class="btn line" type="button" id="qpjCancel">Cancel</button>
          </div>
        </form>
      `);
      document.getElementById('qpjCancel')?.addEventListener('click', closeModal);
      document.getElementById('qpjFull')?.addEventListener('click', closeModal);
      document.getElementById('qpjImg')?.addEventListener('change', async e => {
        const f = e.target.files && e.target.files[0];
        if (!f) return;
        try {
          uploadedImg = await uploadImageFile(f);
          const pv = document.getElementById('qpjImgPv');
          if (pv && safeUrl(uploadedImg)) pv.innerHTML = `<img src="${safeEsc(safeUrl(uploadedImg))}" alt="Preview" style="max-height:110px;border-radius:8px">`;
        } catch (err) { say(err.message); }
      });
      document.getElementById('jbaQpJobForm')?.addEventListener('submit', async e => {
        e.preventDefault();
        const btn = document.getElementById('qpjSubmit');
        if (btn && btn.disabled) return;
        if (btn) { btn.disabled = true; btn.textContent = 'Publishing...'; }
        try {
          const payload = {
            mode: 'submit',
            submissionKey: subKey,
            title: document.getElementById('qpjTitle').value.trim(),
            categoryId: document.getElementById('qpjCat').value,
            companyName: document.getElementById('qpjComp').value.trim(),
            municipality: document.getElementById('qpjTown').value,
            employmentType: document.getElementById('qpjType').value,
            deadline: document.getElementById('qpjDeadline').value,
            salaryNote: document.getElementById('qpjSal').value.trim(),
            contactInfo: document.getElementById('qpjContact').value.trim(),
            description: document.getElementById('qpjDesc').value.trim(),
            urgent: document.getElementById('qpjUrgent').checked,
            featured: document.getElementById('qpjFeatured').checked
          };
          if (uploadedImg) payload.image = uploadedImg;
          await api('/employer/listings', { method: 'POST', requireAuth: true, body: payload });
          closeModal();
          say('Job published live immediately!');
          activeTab = 'jobs';
          mount(seq);
        } catch (err) {
          if (btn) { btn.disabled = false; btn.textContent = 'Publish Live Now (₱0)'; }
          say(err.message);
        }
      });
    });

    // Direct in-dashboard Quick-Post Advertisement modal (publishes live immediately, fee waived)
    host.querySelector('#jbaQuickPostAd')?.addEventListener('click', () => {
      const images = [];
      const subKey = newSubKey('admad');
      openModal(`
        <h2 style="margin-top:0">Post Advertisement Directly (Live Immediately)</h2>
        <p class="jb-hint" style="margin-top:0">Admin post — bypasses approval and waives the listing fee automatically.</p>
        <form id="jbaQpAdForm" class="jb-form-grid" style="margin-top:12px">
          <div class="jb-field">
            <label for="qpaTitle">Title *</label>
            <input id="qpaTitle" required minlength="3" maxlength="120" placeholder="e.g., Official Announcement or Grand Promo">
          </div>
          <div class="jb-field">
            <label for="qpaCat">Category</label>
            <select id="qpaCat">${activeAdCats.map(cat => `<option value="${safeEsc(cat.id)}">${safeEsc(cat.ico || '📢')} ${safeEsc(cat.name)}</option>`).join('')}</select>
          </div>
          <div class="jb-field">
            <label for="qpaBiz">Business / Organization</label>
            <input id="qpaBiz" maxlength="120" value="MorionMarket Official">
          </div>
          <div class="jb-field">
            <label for="qpaTown">Municipality</label>
            <select id="qpaTown">${townOptions('Boac')}</select>
          </div>
          <div class="jb-field">
            <label for="qpaDur">Display Duration</label>
            <select id="qpaDur">${AD_DURATIONS.map(d => `<option value="${d}"${d === Number(data.settings.defaultAdDays || 30) ? ' selected' : ''}>${d} days</option>`).join('')}</select>
          </div>
          <div class="jb-field">
            <label for="qpaContact">Contact Info (optional)</label>
            <input id="qpaContact" maxlength="220" value="${safeEsc(adminContact)}" placeholder="Phone number or email">
          </div>
          <div class="jb-field">
            <label for="qpaLoc">Venue / Address (optional)</label>
            <input id="qpaLoc" maxlength="220" placeholder="e.g., Boac Town Plaza">
          </div>
          <div class="jb-field">
            <label for="qpaLink">External Link (optional)</label>
            <input id="qpaLink" type="url" maxlength="400" placeholder="https://...">
          </div>
          <div class="jb-field span-2">
            <label for="qpaDesc">Details / Announcement *</label>
            <textarea id="qpaDesc" required minlength="5" maxlength="3500" rows="4" placeholder="Write your announcement, promo, or event details."></textarea>
          </div>
          <div class="jb-field span-2">
            <label for="qpaImgs">Photos / Flyers (optional, up to 6)</label>
            <input id="qpaImgs" type="file" accept="image/jpeg,image/png,image/webp,image/gif" multiple>
            <div class="jb-hint" id="qpaImgCount"></div>
          </div>
          <div class="jb-field span-2">
            <label class="jb-check"><input type="checkbox" id="qpaFeatured"> Feature on Homepage</label>
          </div>
          <div class="span-2 split-actions">
            <button class="btn sun" type="submit" id="qpaSubmit">Publish Live Now (₱0)</button>
            <a class="btn line" href="#/jobs/post-ad" id="qpaFull">Full Form</a>
            <button class="btn line" type="button" id="qpaCancel">Cancel</button>
          </div>
        </form>
      `);
      document.getElementById('qpaCancel')?.addEventListener('click', closeModal);
      document.getElementById('qpaFull')?.addEventListener('click', closeModal);
      document.getElementById('qpaImgs')?.addEventListener('change', async e => {
        for (const f of Array.from(e.target.files || [])) {
          if (images.length >= 6) break;
          try {
            const url = await uploadImageFile(f);
            images.push(url);
            const cnt = document.getElementById('qpaImgCount');
            if (cnt) cnt.textContent = `${images.length} photo(s) attached.`;
          } catch (err) { say(err.message); }
        }
        e.target.value = '';
      });
      document.getElementById('jbaQpAdForm')?.addEventListener('submit', async e => {
        e.preventDefault();
        const btn = document.getElementById('qpaSubmit');
        if (btn && btn.disabled) return;
        if (btn) { btn.disabled = true; btn.textContent = 'Publishing...'; }
        try {
          await api('/my-ads', {
            method: 'POST',
            requireAuth: true,
            body: {
              mode: 'submit',
              submissionKey: subKey,
              title: document.getElementById('qpaTitle').value.trim(),
              categoryId: document.getElementById('qpaCat').value,
              businessName: document.getElementById('qpaBiz').value.trim(),
              municipality: document.getElementById('qpaTown').value,
              durationDays: Number(document.getElementById('qpaDur').value) || 30,
              contactInfo: document.getElementById('qpaContact').value.trim(),
              location: document.getElementById('qpaLoc').value.trim(),
              externalUrl: document.getElementById('qpaLink').value.trim(),
              description: document.getElementById('qpaDesc').value.trim(),
              featured: document.getElementById('qpaFeatured').checked,
              images
            }
          });
          closeModal();
          say('Advertisement published live immediately!');
          activeTab = 'ads';
          mount(seq);
        } catch (err) {
          if (btn) { btn.disabled = false; btn.textContent = 'Publish Live Now (₱0)'; }
          say(err.message);
        }
      });
    });

    // Reason modal helper (never uses window.prompt; optional note for fast admin decisions)
    const askReason = (title, placeholder, onConfirm) => {
      openModal(`
        <h2 style="margin-top:0">${safeEsc(title)}</h2>
        <form id="jbaReasonForm" class="jb-list">
          <div class="jb-field"><textarea id="jbaReasonTxt" maxlength="400" placeholder="${safeEsc(placeholder)} (optional)"></textarea></div>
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

    const openAdminEditJob = id => {
      const j = (data.jobs || []).find(x => x.id === id);
      if (!j) return;
      const jcats = (data.jobCategories || []).filter(c => c.active || c.id === j.categoryId);
      const imgUrl = safeUrl(j.imageUrl) || '';
      let newJobImg = '';
      openModal(`
        <h2 style="margin-top:0">Edit Job (Admin)</h2>
        <p class="jb-hint" style="margin-top:0">Admin edit keeps the owner, status, and fee. You can replace the banner photo from your browser.</p>
        <form id="jbaEditJobForm" class="jb-form-grid" style="margin-top:12px">
          <div class="jb-field"><label for="ejTitle">Job Title *</label><input id="ejTitle" required minlength="3" maxlength="120" value="${safeEsc(j.title)}"></div>
          <div class="jb-field"><label for="ejCat">Category</label><select id="ejCat">${jcats.map(c => `<option value="${safeEsc(c.id)}"${c.id === j.categoryId ? ' selected' : ''}>${safeEsc(c.ico || '💼')} ${safeEsc(c.name)}</option>`).join('')}</select></div>
          <div class="jb-field"><label for="ejComp">Company / Office</label><input id="ejComp" maxlength="120" value="${safeEsc(j.companyName || '')}"></div>
          <div class="jb-field"><label for="ejTown">Municipality</label><select id="ejTown">${townOptions(j.municipality || 'Boac')}</select></div>
          <div class="jb-field"><label for="ejType">Employment Type</label><select id="ejType">${EMP_TYPES.map(t => `<option value="${safeEsc(t.id)}"${t.id === j.employmentType ? ' selected' : ''}>${safeEsc(t.label)}</option>`).join('')}</select></div>
          <div class="jb-field"><label for="ejDeadline">Deadline</label><input id="ejDeadline" type="date" value="${safeEsc(String(j.deadline || '').slice(0, 10))}"></div>
          <div class="jb-field"><label for="ejSal">Salary Note</label><input id="ejSal" maxlength="80" value="${safeEsc(j.salaryNote || '')}"></div>
          <div class="jb-field"><label for="ejContact">Contact Info</label><input id="ejContact" maxlength="220" value="${safeEsc(j.contactInfo || '')}"></div>
          <div class="jb-field span-2"><label for="ejDesc">Description *</label><textarea id="ejDesc" required minlength="5" maxlength="4000" rows="4">${safeEsc(j.description || '')}</textarea></div>
          <div class="jb-field span-2">
            <label for="ejImg">Banner / Flyer Image (optional)</label>
            <input id="ejImg" type="file" accept="image/jpeg,image/png,image/webp,image/gif">
            <div id="ejImgPv" style="margin-top:6px">${imgUrl ? `<img src="${safeEsc(imgUrl)}" alt="Job banner" style="max-height:110px;border-radius:8px">` : ''}</div>
          </div>
          <div class="jb-field span-2" style="display:flex;gap:18px;flex-wrap:wrap;flex-direction:row">
            <label class="jb-check"><input type="checkbox" id="ejUrgent"${j.urgent ? ' checked' : ''}> Urgent Hiring</label>
            <label class="jb-check"><input type="checkbox" id="ejFeatured"${j.featured ? ' checked' : ''}> Feature on Homepage</label>
          </div>
          <div class="span-2 split-actions">
            <button class="btn" type="submit" id="ejSave">Save Changes</button>
            <button class="btn line" type="button" id="ejCancel">Cancel</button>
          </div>
        </form>
      `);
      document.getElementById('ejCancel')?.addEventListener('click', closeModal);
      document.getElementById('ejImg')?.addEventListener('change', async e => {
        const f = e.target.files && e.target.files[0];
        if (!f) return;
        try {
          newJobImg = await uploadImageFile(f);
          const pv = document.getElementById('ejImgPv');
          if (pv && safeUrl(newJobImg)) pv.innerHTML = `<img src="${safeEsc(safeUrl(newJobImg))}" alt="Job banner" style="max-height:110px;border-radius:8px">`;
        } catch (err) { say(err.message); }
        e.target.value = '';
      });
      document.getElementById('jbaEditJobForm')?.addEventListener('submit', async e => {
        e.preventDefault();
        const btn = document.getElementById('ejSave');
        if (btn && btn.disabled) return;
        if (btn) { btn.disabled = true; btn.textContent = 'Saving...'; }
        try {
          const payload = {
            action: 'edit',
            title: document.getElementById('ejTitle').value.trim(),
            categoryId: document.getElementById('ejCat').value,
            companyName: document.getElementById('ejComp').value.trim(),
            municipality: document.getElementById('ejTown').value,
            employmentType: document.getElementById('ejType').value,
            deadline: document.getElementById('ejDeadline').value,
            salaryNote: document.getElementById('ejSal').value.trim(),
            contactInfo: document.getElementById('ejContact').value.trim(),
            description: document.getElementById('ejDesc').value.trim(),
            urgent: document.getElementById('ejUrgent').checked,
            featured: document.getElementById('ejFeatured').checked
          };
          if (newJobImg) payload.image = newJobImg;
          await api('/admin/jobs/' + encodeURIComponent(j.id), { method: 'POST', requireAuth: true, body: payload });
          closeModal();
          say('Job updated.');
          mount(seq);
        } catch (err) {
          if (btn && btn.isConnected) { btn.disabled = false; btn.textContent = 'Save Changes'; }
          say(err.message);
        }
      });
    };

    const openAdminEditAd = id => {
      const a = (data.ads || []).find(x => x.id === id);
      if (!a) return;
      const acats = (data.adCategories || []).filter(c => c.active || c.id === a.categoryId);
      let adImgs = (a.images || []).map(safeUrl).filter(Boolean);
      openModal(`
        <h2 style="margin-top:0">Edit Advertisement (Admin)</h2>
        <p class="jb-hint" style="margin-top:0">Admin edit keeps the owner, status, and fee. You can add or remove photos from your browser.</p>
        <form id="jbaEditAdForm" class="jb-form-grid" style="margin-top:12px">
          <div class="jb-field"><label for="aaTitle">Post Title *</label><input id="aaTitle" required minlength="3" maxlength="120" value="${safeEsc(a.title)}"></div>
          <div class="jb-field"><label for="aaCat">Category</label><select id="aaCat">${acats.map(c => `<option value="${safeEsc(c.id)}"${c.id === a.categoryId ? ' selected' : ''}>${safeEsc(c.ico || '📢')} ${safeEsc(c.name)}</option>`).join('')}</select></div>
          <div class="jb-field"><label for="aaBiz">Business / Organization</label><input id="aaBiz" maxlength="120" value="${safeEsc(a.businessName || '')}"></div>
          <div class="jb-field"><label for="aaTown">Municipality</label><select id="aaTown">${townOptions(a.municipality || 'Boac')}</select></div>
          <div class="jb-field"><label for="aaDur">Duration</label><select id="aaDur">${AD_DURATIONS.map(d => `<option value="${d}"${Number(a.durationDays) === Number(d) ? ' selected' : ''}>${d} days</option>`).join('')}</select></div>
          <div class="jb-field"><label for="aaContact">Contact Info</label><input id="aaContact" maxlength="220" value="${safeEsc(a.contactInfo || '')}"></div>
          <div class="jb-field"><label for="aaLoc">Venue / Address</label><input id="aaLoc" maxlength="220" value="${safeEsc(a.location || '')}"></div>
          <div class="jb-field"><label for="aaLink">External Link</label><input id="aaLink" type="url" maxlength="400" value="${safeEsc(a.externalUrl || '')}"></div>
          <div class="jb-field span-2"><label for="aaDesc">Details / Announcement *</label><textarea id="aaDesc" required minlength="5" maxlength="3500" rows="4">${safeEsc(a.description || '')}</textarea></div>
          <div class="jb-field span-2">
            <label for="aaImgs">Photos / Flyers (up to 6)</label>
            <input id="aaImgs" type="file" accept="image/jpeg,image/png,image/webp,image/gif" multiple>
            <div id="aaImgChips" style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px"></div>
          </div>
          <div class="jb-field span-2"><label class="jb-check"><input type="checkbox" id="aaFeatured"${a.featured ? ' checked' : ''}> Feature on Homepage</label></div>
          <div class="span-2 split-actions">
            <button class="btn sun" type="submit" id="aaSave">Save Changes</button>
            <button class="btn line" type="button" id="aaCancel">Cancel</button>
          </div>
        </form>
      `);
      const paintAdImgs = () => {
        const box = document.getElementById('aaImgChips');
        if (!box) return;
        box.innerHTML = adImgs.map((u, i) => `<span style="display:inline-flex;align-items:center;gap:4px;background:#f5f1ea;padding:3px 6px;border-radius:8px;font-size:12px"><img src="${safeEsc(safeUrl(u))}" alt="Ad photo" style="width:44px;height:36px;object-fit:cover;border-radius:5px"><button type="button" class="btn sm line" data-rm-adimg="${i}">×</button></span>`).join('');
        box.querySelectorAll('[data-rm-adimg]').forEach(b => b.addEventListener('click', () => {
          adImgs.splice(Number(b.dataset.rmAdimg), 1);
          paintAdImgs();
        }));
      };
      paintAdImgs();
      document.getElementById('aaCancel')?.addEventListener('click', closeModal);
      document.getElementById('aaImgs')?.addEventListener('change', async e => {
        for (const f of Array.from(e.target.files || [])) {
          if (adImgs.length >= 6) { say('Maximum 6 photos reached.'); break; }
          try {
            const u = await uploadImageFile(f);
            if (safeUrl(u)) adImgs.push(u);
          } catch (err) { say(err.message); }
        }
        e.target.value = '';
        paintAdImgs();
      });
      document.getElementById('jbaEditAdForm')?.addEventListener('submit', async e => {
        e.preventDefault();
        const btn = document.getElementById('aaSave');
        if (btn && btn.disabled) return;
        if (btn) { btn.disabled = true; btn.textContent = 'Saving...'; }
        try {
          await api('/admin/ads/' + encodeURIComponent(a.id), {
            method: 'POST', requireAuth: true,
            body: {
              action: 'edit',
              title: document.getElementById('aaTitle').value.trim(),
              categoryId: document.getElementById('aaCat').value,
              businessName: document.getElementById('aaBiz').value.trim(),
              municipality: document.getElementById('aaTown').value,
              durationDays: Number(document.getElementById('aaDur').value) || 30,
              contactInfo: document.getElementById('aaContact').value.trim(),
              location: document.getElementById('aaLoc').value.trim(),
              externalUrl: document.getElementById('aaLink').value.trim(),
              description: document.getElementById('aaDesc').value.trim(),
              featured: document.getElementById('aaFeatured').checked,
              images: adImgs
            }
          });
          closeModal();
          say('Advertisement updated.');
          mount(seq);
        } catch (err) {
          if (btn && btn.isConnected) { btn.disabled = false; btn.textContent = 'Save Changes'; }
          say(err.message);
        }
      });
    };

    host.querySelectorAll('[data-edit-job]').forEach(btn => btn.addEventListener('click', () => openAdminEditJob(btn.dataset.editJob)));
    host.querySelectorAll('[data-edit-ad]').forEach(btn => btn.addEventListener('click', () => openAdminEditAd(btn.dataset.editAd)));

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
        b.addEventListener('click', () => {
          const icoEl = document.getElementById('jbcIco');
          if (icoEl) icoEl.value = b.dataset.em;
        });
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
