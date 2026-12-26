// MorionMarket — Post & Jobs Portal Frontend (MMJobs)
// Preserves all existing Stores, Digital Products, and Verified Services modules.
// Default listing policy: ₱10 per new job or advertisement post (admin-configurable; no external payment gateway).

window.MMJobs = (function () {
  'use strict';

  const TOWNS = ['Boac', 'Mogpog', 'Gasan', 'Buenavista', 'Torrijos', 'Santa Cruz'];
  const EMP_TYPES = [
    { id: 'full-time', label: 'Full-Time' },
    { id: 'part-time', label: 'Part-Time' },
    { id: 'contract', label: 'Contract' },
    { id: 'freelance', label: 'Freelance' },
    { id: 'internship', label: 'Internship / OJT' },
    { id: 'temporary', label: 'Temporary' },
    { id: 'seasonal', label: 'Seasonal' }
  ];
  const WORK_SETUPS = [
    { id: 'onsite', label: 'On-site' },
    { id: 'hybrid', label: 'Hybrid' },
    { id: 'remote', label: 'Remote' }
  ];
  const APP_STATUSES = [
    { id: 'submitted', label: 'Submitted' },
    { id: 'under_review', label: 'Under Review' },
    { id: 'shortlisted', label: 'Shortlisted' },
    { id: 'interview_scheduled', label: 'Interview Scheduled' },
    { id: 'interview_completed', label: 'Interview Completed' },
    { id: 'accepted', label: 'Accepted' },
    { id: 'rejected', label: 'Rejected' },
    { id: 'withdrawn', label: 'Withdrawn' }
  ];
  const AD_DURATIONS = [7, 14, 30, 60];

  const FALLBACK_JOB_CATS = [
    { id: 'jb_cat_gov', name: 'Government and Public Service', ico: '🏛️', count: 0 },
    { id: 'jb_cat_office', name: 'Office and Administration', ico: '🗂️', count: 0 },
    { id: 'jb_cat_edu', name: 'Education and Teaching', ico: '🎓', count: 0 },
    { id: 'jb_cat_health', name: 'Healthcare and Medical', ico: '🩺', count: 0 },
    { id: 'jb_cat_eng', name: 'Engineering', ico: '📐', count: 0 },
    { id: 'jb_cat_const', name: 'Construction', ico: '🏗️', count: 0 },
    { id: 'jb_cat_it', name: 'IT and Technology', ico: '💻', count: 0 },
    { id: 'jb_cat_cs', name: 'Customer Service', ico: '🎧', count: 0 },
    { id: 'jb_cat_sales', name: 'Sales and Marketing', ico: '📣', count: 0 },
    { id: 'jb_cat_hosp', name: 'Hospitality and Tourism', ico: '🏨', count: 0 },
    { id: 'jb_cat_food', name: 'Food and Restaurant', ico: '🍽️', count: 0 },
    { id: 'jb_cat_trans', name: 'Transportation and Logistics', ico: '🚚', count: 0 },
    { id: 'jb_cat_agri', name: 'Agriculture and Fisheries', ico: '🌾', count: 0 },
    { id: 'jb_cat_skilled', name: 'Skilled Workers', ico: '🔧', count: 0 },
    { id: 'jb_cat_freelance', name: 'Freelance', ico: '✍️', count: 0 },
    { id: 'jb_cat_remote', name: 'Remote Work', ico: '🌐', count: 0 },
    { id: 'jb_cat_parttime', name: 'Part-Time', ico: '⏱️', count: 0 },
    { id: 'jb_cat_fulltime', name: 'Full-Time', ico: '💼', count: 0 },
    { id: 'jb_cat_seasonal', name: 'Seasonal and Temporary Work', ico: '📅', count: 0 }
  ];
  const FALLBACK_AD_CATS = [
    { id: 'ad_cat_biz', name: 'Business Announcements', ico: '📢', count: 0 },
    { id: 'ad_cat_promo', name: 'Local Business Promotions', ico: '🏷️', count: 0 },
    { id: 'ad_cat_hiring', name: 'Hiring Announcements', ico: '📋', count: 0 },
    { id: 'ad_cat_comm', name: 'Community Announcements', ico: '🤝', count: 0 },
    { id: 'ad_cat_events', name: 'Events and Activities', ico: '🎉', count: 0 },
    { id: 'ad_cat_train', name: 'Training and Seminars', ico: '🧑‍🏫', count: 0 },
    { id: 'ad_cat_edu', name: 'Educational Opportunities', ico: '📚', count: 0 },
    { id: 'ad_cat_intern', name: 'Internship Opportunities', ico: '🪪', count: 0 },
    { id: 'ad_cat_fproj', name: 'Freelance Projects', ico: '🎯', count: 0 },
    { id: 'ad_cat_other', name: 'Other Approved Advertisements', ico: '📰', count: 0 }
  ];

  let routeRenderSeq = 0;
  let homeCatMode = 'job';

  /* ---------- utilities ---------- */
  function safeEsc(s) {
    return typeof esc === 'function' ? esc(s == null ? '' : String(s)) : String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function safeUrl(u) {
    const s = String(u || '').trim();
    if (!s) return '';
    if (s.startsWith('/api/digital/media/') && !s.includes('..')) return s;
    try {
      const parsed = new URL(s);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') return parsed.toString();
    } catch (e) { /* invalid url */ }
    return '';
  }

  function say(msg) {
    if (typeof toast === 'function') toast(msg);
  }

  function newSubKey(prefix) {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') {
      return prefix + '_' + window.crypto.randomUUID();
    }
    return prefix + '_' + Date.now() + '_' + Math.random().toString(36).slice(2, 10);
  }

  function initials(name) {
    const parts = String(name || 'MM').trim().split(/\s+/).filter(Boolean);
    return (parts[0]?.[0] || 'M').toUpperCase() + (parts[1]?.[0] || '').toUpperCase();
  }

  function fmtDate(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso);
    return d.toLocaleDateString('en-PH', { year: 'numeric', month: 'short', day: 'numeric' });
  }

  function fmtDateTime(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso).replace('T', ' ');
    return d.toLocaleString('en-PH', { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  }

  function statusLabel(st) {
    const map = {
      draft: 'Draft',
      pending_review: 'Pending Review',
      published: 'Published',
      rejected: 'Rejected',
      closed: 'Closed / Filled',
      expired: 'Expired',
      removed: 'Removed',
      unbilled: 'Not Billed Yet',
      pending_verification: 'Fee Pending Review',
      credit_reserved: 'Credit Reserved',
      credit_released: 'Credit Released',
      settled: 'Fee Settled',
      waived: 'Fee Waived',
      refunded: 'Refunded',
      submitted: 'Submitted',
      under_review: 'Under Review',
      shortlisted: 'Shortlisted',
      interview_scheduled: 'Interview Scheduled',
      interview_completed: 'Interview Completed',
      accepted: 'Accepted',
      withdrawn: 'Withdrawn',
      pending: 'Pending',
      fulfilled: 'Fulfilled',
      declined: 'Declined',
      open: 'Open',
      reviewing: 'Reviewing',
      resolved: 'Resolved',
      dismissed: 'Dismissed'
    };
    return map[st] || String(st || '').replace(/_/g, ' ');
  }

  function badgeHtml(st, customText) {
    return `<span class="jb-badge ${safeEsc(st)}">${safeEsc(customText || statusLabel(st))}</span>`;
  }

  function typeLabel(t) {
    return (EMP_TYPES.find(x => x.id === t) || {}).label || String(t || 'Full-Time');
  }

  function setupLabel(s) {
    return (WORK_SETUPS.find(x => x.id === s) || {}).label || String(s || 'On-site');
  }

  function townOptions(selected, includeAll) {
    const out = includeAll ? `<option value="all">${includeAll}</option>` : `<option value="">Select municipality</option>`;
    return out + TOWNS.map(t => `<option value="${safeEsc(t)}"${t === selected ? ' selected' : ''}>${safeEsc(t)}</option>`).join('');
  }

  function defaultDeadline(days) {
    const d = new Date(Date.now() + (days || 30) * 86400000);
    return d.toISOString().slice(0, 10);
  }

  function getDigital() {
    return typeof MMDigital === 'object' ? MMDigital : (window.MMDigital || null);
  }

  function readStoredSessionTok() {
    try { return sessionStorage.getItem('mm_dig_sess_tok') || localStorage.getItem('mm_dig_sess_tok') || ''; } catch (e) { return ''; }
  }

  function readStoredSupabaseJwt() {
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i) || '';
        if (/^sb-[a-z0-9]+-auth-token$/i.test(k)) {
          const parsed = JSON.parse(localStorage.getItem(k) || '{}');
          const tok = (parsed && typeof parsed.access_token === 'string' && parsed.access_token)
            || (parsed && parsed.currentSession && typeof parsed.currentSession.access_token === 'string' && parsed.currentSession.access_token)
            || '';
          if (tok && tok.split('.').length === 3) {
            return tok;
          }
        }
      }
    } catch (e) { /* ignore */ }
    return '';
  }

  async function getSupabaseJwt(tryRefresh) {
    const db = typeof MMDB === 'object' ? MMDB : (window.MMDB || null);
    if (db && db.client && db.client.auth) {
      try {
        if (tryRefresh) {
          const ref = await db.client.auth.refreshSession();
          const rt = ref && ref.data && ref.data.session && ref.data.session.access_token;
          if (rt) return rt;
        }
        const { data } = await db.client.auth.getSession();
        const at = data && data.session && data.session.access_token;
        if (at) return at;
      } catch (e) { /* ignore */ }
    }
    return readStoredSupabaseJwt();
  }

  function decodeJwtEmail(jwt) {
    try {
      const parts = String(jwt || '').split('.');
      if (parts.length !== 3) return '';
      const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
      const pad = b64 + '==='.slice((b64.length + 3) % 4);
      const obj = JSON.parse(atob(pad));
      return String(obj && obj.email || '').trim().toLowerCase();
    } catch (e) {
      return '';
    }
  }

  async function buildAuthHeaders(extra, syncIfMissing, tryRefresh) {
    const dig = getDigital();
    let tok = (dig && typeof dig.getToken === 'function') ? dig.getToken() : '';
    if (!tok) tok = readStoredSessionTok();
    const hasSessUser = !!(dig && typeof dig.getUser === 'function' && dig.getUser());
    if (syncIfMissing && !tok && !hasSessUser && dig && typeof dig.syncSession === 'function') {
      try {
        await dig.syncSession();
        tok = dig.getToken() || readStoredSessionTok();
      } catch (e) { /* allow server cookie check */ }
    }
    const headers = {
      'X-Requested-With': 'MorionMarket',
      ...(extra || {})
    };
    if (tok) {
      headers.Authorization = 'Bearer ' + tok;
    }
    const supaJwt = await getSupabaseJwt(!!tryRefresh);
    if (supaJwt) {
      const jwtEmail = decodeJwtEmail(supaJwt);
      const curU = (dig && typeof dig.getUser === 'function' && dig.getUser())
        || (typeof currentUser === 'function' ? currentUser() : null);
      const curEmail = String(curU && curU.email || '').trim().toLowerCase();
      if (!tok || !curEmail || !jwtEmail || jwtEmail === curEmail) {
        headers['X-Supabase-Auth'] = supaJwt;
        if (!tok) headers.Authorization = 'Bearer ' + supaJwt;
      }
    }
    return headers;
  }

  // True when this browser holds a real server session or Supabase session.
  // Guests get false, so protected pages show the sign-in gate with no 401 call.
  async function hasAuthSession() {
    const dig = getDigital();
    const known = () => !!(
      (dig && typeof dig.getUser === 'function' && dig.getUser())
      || (dig && typeof dig.getToken === 'function' && dig.getToken())
      || readStoredSessionTok()
    );
    if (known()) return true;
    if (dig && typeof dig.syncSession === 'function') {
      try { await dig.syncSession(); } catch (e) { /* allow graceful fallback */ }
      if (known()) return true;
    }
    if (await getSupabaseJwt(false)) return true;
    return false;
  }

  async function api(endpoint, opts) {
    const options = opts || {};
    if (options.requireAuth && !(await hasAuthSession())) {
      const err = new Error('Please sign in to continue.');
      err.status = 401;
      throw err;
    }
    const doFetch = async forceSync => {
      const dig = getDigital();
      if (forceSync && dig && typeof dig.syncSession === 'function') {
        try { await dig.syncSession(); } catch (e) { /* ignore */ }
      }
      const headers = await buildAuthHeaders(options.headers, !!options.requireAuth && !forceSync, forceSync);
      let body = options.body;
      if (body && typeof body === 'object' && !(body instanceof FormData)) {
        headers['Content-Type'] = 'application/json';
        body = JSON.stringify(body);
      }
      return fetch('/api/jobs' + endpoint, {
        method: options.method || 'GET',
        headers,
        credentials: 'same-origin',
        body
      });
    };

    let res = await doFetch(false);
    if (res.status === 401 && options.requireAuth) {
      res = await doFetch(true);
    }
    const text = await res.text();
    let data = {};
    try { data = text ? JSON.parse(text) : {}; } catch (e) { data = { error: 'Unexpected server response.' }; }
    if (!res.ok) {
      const err = new Error(data.error || `Request failed (${res.status}).`);
      err.status = res.status;
      err.data = data;
      throw err;
    }
    return data;
  }

  function readFileAsDataUrl(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Could not read selected file.'));
      reader.readAsDataURL(file);
    });
  }

  async function uploadImageFile(file) {
    if (!file) throw new Error('No image selected.');
    if (file.size > 6 * 1024 * 1024) throw new Error('Image must be 6 MB or smaller.');
    if (!/^image\/(jpeg|png|webp|gif)$/i.test(file.type)) {
      throw new Error('Allowed image formats: JPG, PNG, WEBP, or GIF.');
    }
    if (window.MMDB && MMDB.online && typeof MMDB.uploadPhoto === 'function') {
      try {
        const remoteUrl = await MMDB.uploadPhoto(file, 'jobs');
        if (remoteUrl && /^https?:\/\//i.test(remoteUrl)) return remoteUrl;
      } catch (e) { /* fall back to signed Storage upload / local API media store */ }
    }
    if (window.MMUpload && /^image\/(jpeg|png|webp)$/i.test(file.type)) {
      try {
        const key = await window.MMUpload.upload(file, 'media-image');
        if (key) return '/api/digital/media/' + encodeURIComponent(key);
      } catch (e) { /* fall back to legacy base64 upload */ }
    }
    const dataUrl = await readFileAsDataUrl(file);
    const out = await api('/upload-image', {
      method: 'POST',
      requireAuth: true,
      body: { name: file.name || 'image.jpg', data: dataUrl }
    });
    return out.url;
  }

  async function openPrivateCv(docId, fileName, downloadMode) {
    if (!docId) return;
    try {
      const headers = await buildAuthHeaders({}, true);
      const q = downloadMode ? '?download=1' : '';
      const res = await fetch('/api/jobs/private-cv/' + encodeURIComponent(docId) + q, {
        headers,
        credentials: 'same-origin'
      });
      if (!res.ok) {
        let msg = 'Could not load resume/CV.';
        try { const j = await res.json(); if (j.error) msg = j.error; } catch (e) { /* ignore */ }
        return say(msg);
      }
      const blob = await res.blob();
      const objUrl = URL.createObjectURL(blob);
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if (downloadMode || (!ct.includes('pdf') && !ct.startsWith('image/'))) {
        const a = document.createElement('a');
        a.href = objUrl;
        a.download = fileName || 'resume';
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(objUrl), 5000);
        return;
      }
      openModal(`
        <h2 style="margin-top:0">Resume / CV</h2>
        <p class="jb-hint" style="margin-bottom:10px">${safeEsc(fileName || 'Attached document')} · Protected access</p>
        ${ct.startsWith('image/')
          ? `<img src="${objUrl}" alt="Resume document" style="max-width:100%;max-height:68vh;border-radius:10px;display:block;margin:0 auto">`
          : `<iframe class="jb-cv-frame" src="${objUrl}" title="Resume preview"></iframe>`}
        <div class="split-actions" style="margin-top:14px">
          <a class="btn sm" href="${objUrl}" download="${safeEsc(fileName || 'resume.pdf')}">Download file</a>
          <button class="btn sm line" id="jbCvClose">Close</button>
        </div>
      `);
      const btn = document.getElementById('jbCvClose');
      if (btn) btn.addEventListener('click', () => { URL.revokeObjectURL(objUrl); closeModal(); });
      const dlg = document.getElementById('modal');
      if (dlg) dlg.addEventListener('close', () => URL.revokeObjectURL(objUrl), { once: true });
    } catch (err) {
      say(err.message || 'Unable to open resume.');
    }
  }

  function logoBox(url, name, large) {
    const clean = safeUrl(url);
    return `<div class="jb-logo${large ? ' lg' : ''}">${clean ? `<img src="${safeEsc(clean)}" alt="${safeEsc(name)}">` : safeEsc(initials(name))}</div>`;
  }

  function subnavHtml(active) {
    const links = [
      { id: 'home', href: '#/jobs', label: 'Overview' },
      { id: 'browse', href: '#/jobs/browse', label: 'Browse Jobs' },
      { id: 'ads', href: '#/jobs/ads', label: 'Advertisements' },
      { id: 'employer', href: '#/jobs/employer', label: 'Employer Dashboard' },
      { id: 'seeker', href: '#/jobs/seeker', label: 'Job Seeker' },
      { id: 'my-ads', href: '#/jobs/my-ads', label: 'My Ads' }
    ];
    return `
      <div class="jb-subnav">
        <div class="jb-subnav-links">
          ${links.map(l => `<a href="${l.href}" class="${l.id === active ? 'active' : ''}">${l.label}</a>`).join('')}
        </div>
        <div class="jb-subnav-cta">
          <a class="btn sm" href="#/jobs/employer/new">Post a Job</a>
          <a class="btn sm sun" href="#/jobs/post-ad">Post an Ad</a>
        </div>
      </div>`;
  }

  function authGateHtml(title, desc) {
    return `
      <div class="jb-empty" style="margin-top:20px">
        <h3>${safeEsc(title)}</h3>
        <p style="max-width:460px;margin:0 auto 16px">${safeEsc(desc)}</p>
        <button class="btn" id="jbAuthTrigger">Sign in or Create Account</button>
      </div>`;
  }

  function bindAuthGate(root) {
    const btn = root.querySelector('#jbAuthTrigger');
    if (btn) btn.addEventListener('click', () => {
      if (typeof openAuth === 'function') openAuth('in', 'Sign in to continue to Post & Jobs Portal.');
      else say('Use the Sign in button in the top menu.');
    });
  }

  function jobCardHtml(j) {
    const loc = [j.barangay, j.municipality, j.province].filter(Boolean).join(', ');
    return `
      <article class="jb-card${j.featured ? ' is-featured' : ''}">
        <div class="jb-card-top">
          ${logoBox(j.employerLogo || j.companyLogo, j.companyName || j.title)}
          <div style="min-width:0;flex:1">
            <h3 class="jb-card-title"><a href="#/jobs/item/${encodeURIComponent(j.id)}">${safeEsc(j.title)}</a></h3>
            <div class="jb-card-org">
              <span>${safeEsc(j.companyName || 'Local Employer')}</span>
              ${j.employerVerified ? '<span class="jb-verified">✓ Verified</span>' : ''}
            </div>
          </div>
        </div>
        <div class="jb-tags">
          ${j.featured ? '<span class="jb-badge featured">★ Featured</span>' : ''}
          ${j.urgent ? '<span class="jb-badge urgent">Urgent Hiring</span>' : ''}
          <span class="jb-badge">${safeEsc(j.categoryIco || '💼')} ${safeEsc(j.categoryName)}</span>
          <span class="jb-badge">${safeEsc(typeLabel(j.employmentType))}</span>
          <span class="jb-badge">${safeEsc(setupLabel(j.workSetup))}</span>
        </div>
        <div class="jb-salary">${safeEsc(j.salaryDisplay)}</div>
        <p class="jb-excerpt">${safeEsc(j.description)}</p>
        <div class="jb-meta-row">
          <span>📍 ${safeEsc(loc || j.workLocation || 'Marinduque')}</span>
          <span>👥 ${Number(j.vacancies) || 1} opening${Number(j.vacancies) === 1 ? '' : 's'}</span>
          <span>🗓 Closes ${safeEsc(fmtDate(j.deadline))}</span>
        </div>
        <div class="jb-card-foot">
          <span class="jb-hint">${Number(j.applicantCount) || 0} applicant${Number(j.applicantCount) === 1 ? '' : 's'}</span>
          <div class="jb-row-actions">
            <button class="btn sm line" data-jb-save="${safeEsc(j.id)}">${j.saved ? '♥ Saved' : '♡ Save'}</button>
            <a class="btn sm" href="#/jobs/item/${encodeURIComponent(j.id)}">View Job</a>
          </div>
        </div>
      </article>`;
  }

  function adCardHtml(a) {
    const img = Array.isArray(a.images) && a.images.length ? safeUrl(a.images[0]) : '';
    const loc = [a.barangay, a.municipality, a.province].filter(Boolean).join(', ');
    return `
      <article class="jb-card${a.featured ? ' is-featured' : ''}">
        ${img ? `<a class="jb-card-banner" href="#/jobs/ad/${encodeURIComponent(a.id)}"><img src="${safeEsc(img)}" alt="${safeEsc(a.title)}"></a>` : ''}
        <div class="jb-tags">
          ${a.featured ? '<span class="jb-badge featured">★ Featured</span>' : ''}
          <span class="jb-badge">${safeEsc(a.categoryIco || '📢')} ${safeEsc(a.categoryName)}</span>
        </div>
        <h3 class="jb-card-title"><a href="#/jobs/ad/${encodeURIComponent(a.id)}">${safeEsc(a.title)}</a></h3>
        <div class="jb-card-org">
          <span>${safeEsc(a.businessName)}</span>
          ${a.employerVerified ? '<span class="jb-verified">✓ Verified</span>' : ''}
        </div>
        <p class="jb-excerpt">${safeEsc(a.description)}</p>
        <div class="jb-meta-row">
          <span>📍 ${safeEsc(loc || a.location || 'Marinduque')}</span>
          ${a.expiresAt ? `<span>Until ${safeEsc(fmtDate(a.expiresAt))}</span>` : ''}
        </div>
        <div class="jb-card-foot">
          <span class="jb-hint">${Number(a.views) || 0} views</span>
          <a class="btn sm" href="#/jobs/ad/${encodeURIComponent(a.id)}">View Post</a>
        </div>
      </article>`;
  }

  function bindSaveButtons(root) {
    root.querySelectorAll('[data-jb-save]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.jbSave;
        try {
          const out = await api('/listings/' + encodeURIComponent(id) + '/save', { method: 'POST', requireAuth: true });
          btn.textContent = out.saved ? '♥ Saved' : '♡ Save';
          say(out.saved ? 'Job saved to your dashboard.' : 'Removed from saved jobs.');
        } catch (err) {
          if (err.status === 401 && typeof openAuth === 'function') {
            openAuth('in', 'Sign in to save job listings.');
            return;
          }
          say(err.message);
        }
      });
    });
  }

  function openReportModal(targetType, targetId, targetTitle) {
    openModal(`
      <h2 style="margin-top:0">Report Listing</h2>
      <p class="jb-hint">Reporting: <strong>${safeEsc(targetTitle)}</strong></p>
      <form id="jbReportForm" class="jb-list" style="margin-top:12px">
        <div class="jb-field">
          <label for="jbRepReason">Reason</label>
          <select id="jbRepReason" required>
            <option value="">Select a reason</option>
            <option value="Suspicious or scam offer">Suspicious or scam offer</option>
            <option value="Misleading salary or details">Misleading salary or details</option>
            <option value="Unauthorized fee asked from applicants">Unauthorized fee asked from applicants</option>
            <option value="Duplicate or spam post">Duplicate or spam post</option>
            <option value="Inappropriate content">Inappropriate content</option>
            <option value="Expired or filled position">Expired or filled position</option>
          </select>
        </div>
        <div class="jb-field">
          <label for="jbRepDetails">Details</label>
          <textarea id="jbRepDetails" required minlength="8" maxlength="1500" placeholder="Share specific details so our admin team can review this post."></textarea>
        </div>
        <div class="split-actions">
          <button class="btn" type="submit">Submit Report</button>
          <button class="btn line" type="button" id="jbRepCancel">Cancel</button>
        </div>
      </form>
    `);
    document.getElementById('jbRepCancel')?.addEventListener('click', closeModal);
    document.getElementById('jbReportForm')?.addEventListener('submit', async e => {
      e.preventDefault();
      try {
        await api('/reports', {
          method: 'POST',
          requireAuth: true,
          body: {
            targetType,
            targetId,
            targetTitle,
            reason: document.getElementById('jbRepReason').value,
            details: document.getElementById('jbRepDetails').value
          }
        });
        closeModal();
        say('Report submitted. Thank you for helping keep MorionMarket safe.');
      } catch (err) {
        if (err.status === 401 && typeof openAuth === 'function') {
          closeModal();
          openAuth('in', 'Sign in to submit a report.');
          return;
        }
        say(err.message);
      }
    });
  }

  /* ---------- 1. HOMEPAGE (#/jobs) ---------- */
  async function mountHome(root, seq, params) {
    const qInit = params.get('q') || '';
    const townInit = params.get('town') || 'all';
    let data;
    let offline = false;
    try {
      const qs = new URLSearchParams();
      if (qInit) qs.set('q', qInit);
      if (townInit && townInit !== 'all') qs.set('town', townInit);
      data = await api('/home' + (qs.toString() ? '?' + qs.toString() : ''));
    } catch (e) {
      offline = true;
      data = {
        listingFeePhp: 10,
        jobCategories: FALLBACK_JOB_CATS,
        adCategories: FALLBACK_AD_CATS,
        featuredJobs: [],
        urgentJobs: [],
        latestJobs: [],
        popularJobs: [],
        recentAds: [],
        employers: [],
        totals: { jobs: 0, urgent: 0, ads: 0, employers: 0, jobCategories: FALLBACK_JOB_CATS.length, adCategories: FALLBACK_AD_CATS.length }
      };
    }
    if (seq !== routeRenderSeq) return;

    const fee = Number(data.listingFeePhp ?? 10);
    const renderCats = mode => {
      const list = mode === 'ad' ? (data.adCategories || []) : (data.jobCategories || []);
      const base = mode === 'ad' ? '#/jobs/ads?cat=' : '#/jobs/browse?cat=';
      return list.map(c => `
        <a class="jb-cat-card" href="${base}${encodeURIComponent(c.id)}">
          <span class="jb-cat-ico">${safeEsc(c.ico || (mode === 'ad' ? '📢' : '💼'))}</span>
          <div>
            <strong>${safeEsc(c.name)}</strong>
            <span>${Number(c.count) || 0} active post${Number(c.count) === 1 ? '' : 's'}</span>
          </div>
        </a>`).join('');
    };

    root.innerHTML = `
      <div class="wrap jb-shell">
        <section class="jb-hero">
          <div class="jb-hero-grid">
            <div>
              <div class="jb-eyebrow">MorionMarket · Marinduque &amp; Beyond</div>
              <h1>Post &amp; Jobs Portal</h1>
              <p class="jb-hero-sub">Discover verified local job openings, freelance projects, business promotions, trainings, and community announcements across Boac, Mogpog, Gasan, Buenavista, Torrijos, and Santa Cruz.</p>
              <form class="jb-searchbar" id="jbHomeSearch">
                <input type="search" id="jbHomeQ" value="${safeEsc(qInit)}" placeholder="Search job title, skill, employer, or announcement...">
                <select id="jbHomeTown" aria-label="Municipality">${townOptions(townInit, 'All Municipalities')}</select>
                <button class="btn" type="submit">Search</button>
              </form>
              <div class="jb-hero-actions">
                <a class="btn sun" href="#/jobs/employer/new">Post a Job (₱${safeEsc(fee)})</a>
                <a class="btn jb-btn-ghost" href="#/jobs/browse">Browse Jobs</a>
                <a class="btn jb-btn-ghost" href="#/jobs/post-ad">Post an Advertisement</a>
                <a class="btn jb-btn-ghost" href="#/jobs/seeker">Job Seeker Profile</a>
              </div>
            </div>
            <div class="jb-hero-side">
              <div class="jb-price-tag">₱${safeEsc(fee)} <span style="font-size:14px;font-weight:500">/ post</span></div>
              <p class="jb-price-caption">Simple flat listing policy for each new job post or advertisement. Job browsing, seeker profiles, applications, and editing existing posts are free.</p>
              <div class="jb-hero-stats">
                <div class="jb-hero-stat"><strong>${data.totals.jobs}</strong><span>Active jobs</span></div>
                <div class="jb-hero-stat"><strong>${data.totals.urgent}</strong><span>Urgent hiring</span></div>
                <div class="jb-hero-stat"><strong>${data.totals.ads}</strong><span>Live ads</span></div>
                <div class="jb-hero-stat"><strong>${data.totals.employers}</strong><span>Employers</span></div>
              </div>
            </div>
          </div>
        </section>

        ${subnavHtml('home')}
        ${offline ? `<div class="jb-fee-banner"><span>Showing available portal categories while connecting to the live server. Refresh shortly to load live postings.</span></div>` : ''}

        <section class="jb-section">
          <div class="jb-section-head">
            <div>
              <h2>Browse by Category</h2>
              <p>${(data.jobCategories || []).length} employment categories and ${(data.adCategories || []).length} classified &amp; advertisement categories.</p>
            </div>
            <div class="jb-seg" role="tablist">
              <button type="button" data-cat-tab="job" class="${homeCatMode === 'job' ? 'active' : ''}">Employment</button>
              <button type="button" data-cat-tab="ad" class="${homeCatMode === 'ad' ? 'active' : ''}">Classifieds &amp; Ads</button>
            </div>
          </div>
          <div class="jb-cat-grid" id="jbHomeCats">${renderCats(homeCatMode)}</div>
        </section>

        ${(data.featuredJobs || []).length ? `
          <section class="jb-section">
            <div class="jb-section-head">
              <div><h2>Featured Job Posts</h2><p>Highlighted openings approved by MorionMarket admins.</p></div>
              <a class="btn sm line" href="#/jobs/browse">See all jobs</a>
            </div>
            <div class="jb-grid">${data.featuredJobs.map(jobCardHtml).join('')}</div>
          </section>` : ''}

        ${(data.urgentJobs || []).length ? `
          <section class="jb-section">
            <div class="jb-section-head">
              <div><h2>Urgent Hiring</h2><p>Employers actively looking to fill these seats soon.</p></div>
              <a class="btn sm line" href="#/jobs/browse?urgent=1">View urgent jobs</a>
            </div>
            <div class="jb-grid">${data.urgentJobs.map(jobCardHtml).join('')}</div>
          </section>` : ''}

        <section class="jb-section">
          <div class="jb-section-head">
            <div><h2>Latest Job Opportunities</h2><p>Recently approved vacancies ready for applications.</p></div>
            <a class="btn sm line" href="#/jobs/browse?sort=newest">Browse all jobs</a>
          </div>
          ${(data.latestJobs || []).length
            ? `<div class="jb-grid">${data.latestJobs.map(jobCardHtml).join('')}</div>`
            : `<div class="jb-empty">
                <h3>No published job openings yet</h3>
                <p style="max-width:480px;margin:0 auto 14px">Be the first local business, organization, or employer in Marinduque to publish an opening — only ₱${safeEsc(fee)} per post after admin review.</p>
                <div class="jb-row-actions" style="justify-content:center">
                  <a class="btn" href="#/jobs/employer/new">Post a Job</a>
                  <a class="btn line" href="#/jobs/seeker/profile">Build Job Seeker Profile</a>
                </div>
              </div>`}
        </section>

        <section class="jb-section">
          <div class="jb-section-head">
            <div><h2>Recently Published Advertisements</h2><p>Local promos, events, trainings, scholarships, and community announcements.</p></div>
            <a class="btn sm line" href="#/jobs/ads">Browse all ads</a>
          </div>
          ${(data.recentAds || []).length
            ? `<div class="jb-grid">${data.recentAds.map(adCardHtml).join('')}</div>`
            : `<div class="jb-empty">
                <h3>No published advertisements yet</h3>
                <p style="max-width:480px;margin:0 auto 14px">Share store promos, events, TESDA trainings, OJT slots, or public notices for ₱${safeEsc(fee)} per post.</p>
                <a class="btn sun" href="#/jobs/post-ad">Post an Advertisement</a>
              </div>`}
        </section>

        ${(data.popularJobs || []).length ? `
          <section class="jb-section">
            <div class="jb-section-head">
              <div><h2>Popular Opportunities</h2><p>Most viewed and applied openings on the island.</p></div>
              <a class="btn sm line" href="#/jobs/browse?sort=popular">Sort by popular</a>
            </div>
            <div class="jb-grid">${data.popularJobs.map(jobCardHtml).join('')}</div>
          </section>` : ''}

        ${(data.employers || []).length ? `
          <section class="jb-section">
            <div class="jb-section-head">
              <div><h2>Employer Highlights</h2><p>Local businesses and organizations registered on MorionMarket.</p></div>
            </div>
            <div class="jb-emp-grid">
              ${data.employers.map(e => `
                <a class="jb-emp-card" href="#/jobs/employer/${encodeURIComponent(e.id)}">
                  ${logoBox(e.logoUrl, e.companyName)}
                  <div style="min-width:0">
                    <strong style="display:block;font-size:14px">${safeEsc(e.companyName)}</strong>
                    <div class="jb-hint">${safeEsc(e.municipality || 'Marinduque')}${e.verifiedBadge ? ' · ✓ Verified' : ''}</div>
                    <div class="jb-hint">${e.stats.publishedJobs} active job${e.stats.publishedJobs === 1 ? '' : 's'}</div>
                  </div>
                </a>`).join('')}
            </div>
          </section>` : ''}
      </div>`;

    root.querySelector('#jbHomeSearch')?.addEventListener('submit', e => {
      e.preventDefault();
      const qs = new URLSearchParams();
      const qv = root.querySelector('#jbHomeQ').value.trim();
      const tv = root.querySelector('#jbHomeTown').value;
      if (qv) qs.set('q', qv);
      if (tv && tv !== 'all') qs.set('town', tv);
      go('#/jobs/browse' + (qs.toString() ? '?' + qs.toString() : ''));
    });

    root.querySelectorAll('[data-cat-tab]').forEach(btn => {
      btn.addEventListener('click', () => {
        homeCatMode = btn.dataset.catTab;
        root.querySelectorAll('[data-cat-tab]').forEach(b => b.classList.toggle('active', b.dataset.catTab === homeCatMode));
        const box = root.querySelector('#jbHomeCats');
        if (box) box.innerHTML = renderCats(homeCatMode);
      });
    });

    bindSaveButtons(root);
  }

  /* ---------- 2. BROWSE JOBS (#/jobs/browse) ---------- */
  async function mountBrowseJobs(root, seq, params) {
    const stateQ = {
      q: params.get('q') || '',
      cat: params.get('cat') || 'all',
      town: params.get('town') || 'all',
      barangay: params.get('barangay') || '',
      type: params.get('type') || 'all',
      setup: params.get('setup') || 'all',
      urgent: params.get('urgent') === '1',
      sort: params.get('sort') || 'newest',
      page: Math.max(1, parseInt(params.get('page') || '1', 10) || 1)
    };

    const qs = new URLSearchParams();
    if (stateQ.q) qs.set('q', stateQ.q);
    if (stateQ.cat !== 'all') qs.set('cat', stateQ.cat);
    if (stateQ.town !== 'all') qs.set('town', stateQ.town);
    if (stateQ.barangay) qs.set('barangay', stateQ.barangay);
    if (stateQ.type !== 'all') qs.set('type', stateQ.type);
    if (stateQ.setup !== 'all') qs.set('setup', stateQ.setup);
    if (stateQ.urgent) qs.set('urgent', '1');
    qs.set('sort', stateQ.sort);
    qs.set('page', String(stateQ.page));

    let data;
    try {
      data = await api('/listings?' + qs.toString());
    } catch (err) {
      data = { items: [], total: 0, page: 1, totalPages: 1, categories: FALLBACK_JOB_CATS, error: err.message };
    }
    if (seq !== routeRenderSeq) return;

    const cats = data.categories || FALLBACK_JOB_CATS;
    root.innerHTML = `
      <div class="wrap jb-shell">
        ${subnavHtml('browse')}
        <div class="jb-section-head" style="margin-top:16px">
          <div>
            <h2>Browse Job Opportunities</h2>
            <p>${data.total} approved vacancy${data.total === 1 ? '' : 's'} matching your filters.</p>
          </div>
          <a class="btn sm" href="#/jobs/employer/new">Post a Job</a>
        </div>

        <form class="jb-filters" id="jbBrowseForm">
          <div class="jb-field">
            <label for="jbfQ">Keyword</label>
            <input type="search" id="jbfQ" value="${safeEsc(stateQ.q)}" placeholder="Title, skill, company...">
          </div>
          <div class="jb-field">
            <label for="jbfCat">Category</label>
            <select id="jbfCat">
              <option value="all">All categories</option>
              ${cats.map(c => `<option value="${safeEsc(c.id)}"${c.id === stateQ.cat ? ' selected' : ''}>${safeEsc(c.ico || '')} ${safeEsc(c.name)}</option>`).join('')}
            </select>
          </div>
          <div class="jb-field">
            <label for="jbfTown">Municipality</label>
            <select id="jbfTown">${townOptions(stateQ.town, 'All municipalities')}</select>
          </div>
          <div class="jb-field">
            <label for="jbfBrgy">Barangay</label>
            <input type="text" id="jbfBrgy" value="${safeEsc(stateQ.barangay)}" placeholder="Optional barangay">
          </div>
          <div class="jb-field">
            <label for="jbfType">Employment Type</label>
            <select id="jbfType">
              <option value="all">All types</option>
              ${EMP_TYPES.map(t => `<option value="${t.id}"${t.id === stateQ.type ? ' selected' : ''}>${t.label}</option>`).join('')}
            </select>
          </div>
          <div class="jb-field">
            <label for="jbfSetup">Work Setup</label>
            <select id="jbfSetup">
              <option value="all">Any setup</option>
              ${WORK_SETUPS.map(s => `<option value="${s.id}"${s.id === stateQ.setup ? ' selected' : ''}>${s.label}</option>`).join('')}
            </select>
          </div>
          <div class="jb-field">
            <label for="jbfSort">Sort By</label>
            <select id="jbfSort">
              <option value="newest"${stateQ.sort === 'newest' ? ' selected' : ''}>Newest</option>
              <option value="featured"${stateQ.sort === 'featured' ? ' selected' : ''}>Featured &amp; Urgent</option>
              <option value="popular"${stateQ.sort === 'popular' ? ' selected' : ''}>Most Popular</option>
              <option value="salary"${stateQ.sort === 'salary' ? ' selected' : ''}>Highest Salary</option>
              <option value="deadline"${stateQ.sort === 'deadline' ? ' selected' : ''}>Closing Soon</option>
            </select>
          </div>
          <div class="jb-field" style="gap:8px">
            <label class="jb-check"><input type="checkbox" id="jbfUrgent"${stateQ.urgent ? ' checked' : ''}> Urgent only</label>
            <div class="jb-row-actions">
              <button class="btn sm" type="submit">Apply</button>
              <a class="btn sm line" href="#/jobs/browse">Reset</a>
            </div>
          </div>
        </form>

        ${data.items.length
          ? `<div class="jb-grid">${data.items.map(jobCardHtml).join('')}</div>`
          : `<div class="jb-empty">
              <h3>No matching jobs found</h3>
              <p>Try clearing a filter or searching another municipality in Marinduque.</p>
              <a class="btn sm line" href="#/jobs/browse">Show all jobs</a>
            </div>`}

        ${data.totalPages > 1 ? `
          <div class="jb-pager">
            <button class="btn sm line" id="jbPrev" ${data.page <= 1 ? 'disabled' : ''}>Previous</button>
            <span class="jb-hint">Page ${data.page} of ${data.totalPages}</span>
            <button class="btn sm line" id="jbNext" ${data.page >= data.totalPages ? 'disabled' : ''}>Next</button>
          </div>` : ''}
      </div>`;

    const navigateWith = page => {
      const next = new URLSearchParams();
      const qv = root.querySelector('#jbfQ').value.trim();
      const cv = root.querySelector('#jbfCat').value;
      const tv = root.querySelector('#jbfTown').value;
      const bv = root.querySelector('#jbfBrgy').value.trim();
      const ty = root.querySelector('#jbfType').value;
      const su = root.querySelector('#jbfSetup').value;
      const so = root.querySelector('#jbfSort').value;
      const ur = root.querySelector('#jbfUrgent').checked;
      if (qv) next.set('q', qv);
      if (cv !== 'all') next.set('cat', cv);
      if (tv !== 'all') next.set('town', tv);
      if (bv) next.set('barangay', bv);
      if (ty !== 'all') next.set('type', ty);
      if (su !== 'all') next.set('setup', su);
      if (ur) next.set('urgent', '1');
      if (so !== 'newest') next.set('sort', so);
      if (page > 1) next.set('page', String(page));
      go('#/jobs/browse' + (next.toString() ? '?' + next.toString() : ''));
    };

    root.querySelector('#jbBrowseForm')?.addEventListener('submit', e => { e.preventDefault(); navigateWith(1); });
    ['#jbfCat', '#jbfTown', '#jbfType', '#jbfSetup', '#jbfSort', '#jbfUrgent'].forEach(sel => {
      root.querySelector(sel)?.addEventListener('change', () => navigateWith(1));
    });
    let debounce;
    root.querySelector('#jbfQ')?.addEventListener('input', () => {
      clearTimeout(debounce);
      debounce = setTimeout(() => navigateWith(1), 420);
    });
    root.querySelector('#jbPrev')?.addEventListener('click', () => navigateWith(data.page - 1));
    root.querySelector('#jbNext')?.addEventListener('click', () => navigateWith(data.page + 1));
    bindSaveButtons(root);
  }

  /* ---------- 3. JOB DETAILS (#/jobs/item/:id) ---------- */
  async function mountJobDetail(root, seq, id) {
    let data;
    try {
      data = await api('/listings/' + encodeURIComponent(id));
    } catch (err) {
      if (seq !== routeRenderSeq) return;
      root.innerHTML = `<div class="wrap jb-shell">${subnavHtml('browse')}<div class="jb-empty" style="margin-top:20px"><h3>Job listing unavailable</h3><p>${safeEsc(err.message)}</p><a class="btn sm" href="#/jobs/browse">Back to Browse Jobs</a></div></div>`;
      return;
    }
    if (seq !== routeRenderSeq) return;

    const { job, employer, isOwner, myApplication, seekerProfile, feeRecord, otherJobs } = data;
    const banner = safeUrl(job.imageUrl);
    const loc = [job.workLocation, job.barangay, job.municipality, job.province].filter(Boolean).join(', ');
    const canApply = job.status === 'published' && !isOwner && (!myApplication || myApplication.status === 'withdrawn');

    root.innerHTML = `
      <div class="wrap jb-shell">
        ${subnavHtml('browse')}
        <div style="margin-top:14px"><a class="jb-hint" href="#/jobs/browse">← Back to Browse Jobs</a></div>
        ${job.status && job.status !== 'published' ? `<div style="margin:0 0 12px;padding:8px 12px;border-radius:8px;background:#fff7ed;color:#9a3412;font-size:13px;border:1px solid #fed7aa">👁️ Preview mode — this listing is <b>${safeEsc(job.status)}</b>. Only you and the admin can see it.</div>` : ''}

        ${isOwner && feeRecord ? `
          <div class="jb-fee-banner" style="margin-top:12px">
            <div>
              <strong>Listing Status:</strong> ${badgeHtml(job.status)} · ${badgeHtml(feeRecord.status)}
              <div class="jb-hint">Reference: <code>${safeEsc(feeRecord.referenceId)}</code> · ₱${safeEsc(feeRecord.amountPhp)} · ${safeEsc(feeRecord.methodNote)}</div>
            </div>
            <a class="btn sm line" href="#/jobs/employer/new?edit=${encodeURIComponent(job.id)}">Edit Job (Free)</a>
          </div>` : ''}

        <div class="jb-detail">
          <div class="jb-list" style="gap:16px">
            <div class="jb-box">
              <div class="jb-card-top">
                ${logoBox(employer?.logoUrl || job.companyLogo, job.companyName, true)}
                <div style="min-width:0;flex:1">
                  <div class="jb-tags" style="margin-bottom:6px">
                    ${badgeHtml(job.status)}
                    ${job.featured ? '<span class="jb-badge featured">★ Featured</span>' : ''}
                    ${job.urgent ? '<span class="jb-badge urgent">Urgent Hiring</span>' : ''}
                    <span class="jb-badge">${safeEsc(job.categoryIco || '💼')} ${safeEsc(job.categoryName)}</span>
                  </div>
                  <h1 style="font-family:'Merriweather',serif;font-size:24px;margin:0 0 6px">${safeEsc(job.title)}</h1>
                  <div class="jb-card-org">
                    ${employer ? `<a href="#/jobs/employer/${encodeURIComponent(employer.id)}" style="font-weight:600;color:var(--brand)">${safeEsc(job.companyName)}</a>` : `<strong>${safeEsc(job.companyName)}</strong>`}
                    ${job.employerVerified ? '<span class="jb-verified">✓ Verified Employer</span>' : ''}
                  </div>
                </div>
              </div>

              ${banner && banner !== safeUrl(employer?.logoUrl) ? `<div class="jb-card-banner" style="margin-top:16px"><img src="${safeEsc(banner)}" alt="${safeEsc(job.title)}"></div>` : ''}

              <div class="jb-specs">
                <div class="jb-spec"><span>Salary</span><strong>${safeEsc(job.salaryDisplay)}</strong></div>
                <div class="jb-spec"><span>Employment Type</span><strong>${safeEsc(typeLabel(job.employmentType))}</strong></div>
                <div class="jb-spec"><span>Work Setup</span><strong>${safeEsc(setupLabel(job.workSetup))}</strong></div>
                <div class="jb-spec"><span>Vacancies</span><strong>${Number(job.vacancies) || 1} opening${Number(job.vacancies) === 1 ? '' : 's'}</strong></div>
                <div class="jb-spec"><span>Application Deadline</span><strong>${safeEsc(fmtDate(job.deadline))}</strong></div>
                <div class="jb-spec"><span>Location</span><strong>${safeEsc(job.municipality || 'Marinduque')}${job.province ? ', ' + safeEsc(job.province) : ''}</strong></div>
              </div>

              <h3>Job Description</h3>
              <div class="jb-prose">${safeEsc(job.description)}</div>

              <h3 style="margin-top:20px">Key Responsibilities</h3>
              <div class="jb-prose">${safeEsc(job.responsibilities)}</div>

              <h3 style="margin-top:20px">Qualifications</h3>
              <div class="jb-prose">${safeEsc(job.qualifications)}</div>

              ${(job.skills || []).length ? `
                <h3 style="margin-top:20px">Required Skills</h3>
                <div class="jb-tags">${job.skills.map(s => `<span class="jb-badge">${safeEsc(s)}</span>`).join('')}</div>` : ''}

              <div class="jb-specs" style="margin-top:20px">
                <div class="jb-spec"><span>Education</span><strong>${safeEsc(job.education || '—')}</strong></div>
                <div class="jb-spec"><span>Experience</span><strong>${safeEsc(job.experience || '—')}</strong></div>
                <div class="jb-spec"><span>Full Work Address</span><strong>${safeEsc(loc || '—')}</strong></div>
              </div>

              <h3 style="margin-top:18px">How to Apply</h3>
              <div class="jb-prose">${safeEsc(job.instructions)}</div>
              <p class="jb-hint" style="margin-top:10px">Contact: <strong>${safeEsc(job.contactInfo)}</strong></p>
            </div>

            ${(otherJobs || []).length ? `
              <div>
                <h3 style="font-family:'Merriweather',serif;margin:4px 0 12px">More Openings from ${safeEsc(job.companyName)}</h3>
                <div class="jb-grid">${otherJobs.map(jobCardHtml).join('')}</div>
              </div>` : ''}
          </div>

          <aside class="jb-detail-side">
            <div class="jb-box">
              <h3>Apply for this Role</h3>
              <p class="jb-hint" style="margin-top:0">Applying on MorionMarket is always free. Never pay placement fees to unverified contacts.</p>
              ${myApplication && myApplication.status !== 'withdrawn' ? `
                <div class="jb-fee-banner" style="margin:12px 0">
                  <div>
                    <strong>Application Sent</strong>
                    <div style="margin-top:4px">${badgeHtml(myApplication.status)}</div>
                    <div class="jb-hint" style="margin-top:4px">Submitted ${safeEsc(fmtDate(myApplication.createdAt))}</div>
                  </div>
                </div>
                <a class="btn" style="width:100%;text-align:center" href="#/jobs/application/${encodeURIComponent(myApplication.id)}">View Application Status</a>
              ` : canApply ? `
                <button class="btn" style="width:100%" id="jbOpenApply">Apply Now</button>
              ` : isOwner ? `
                <a class="btn" style="width:100%;text-align:center" href="#/jobs/employer/new?edit=${encodeURIComponent(job.id)}">Edit This Listing</a>
                <a class="btn line" style="width:100%;text-align:center;margin-top:8px" href="#/jobs/employer/applicants">View Applicants (${Number(job.applicantCount) || 0})</a>
              ` : `<p class="jb-hint">This listing is currently ${safeEsc(statusLabel(job.status).toLowerCase())}.</p>`}
              <div class="jb-row-actions" style="margin-top:10px">
                <button class="btn sm line" style="flex:1" data-jb-save="${safeEsc(job.id)}">${job.saved ? '♥ Saved' : '♡ Save Job'}</button>
                <button class="btn sm line" id="jbReportBtn">Report</button>
              </div>
              <div class="jb-meta-row" style="margin-top:12px">
                <span>👁 ${Number(job.views) || 0} views</span>
                <span>📨 ${Number(job.applicantCount) || 0} applicant${Number(job.applicantCount) === 1 ? '' : 's'}</span>
              </div>
            </div>

            ${employer ? `
              <div class="jb-box">
                <h3>About the Employer</h3>
                <div class="jb-card-top">
                  ${logoBox(employer.logoUrl, employer.companyName)}
                  <div>
                    <strong>${safeEsc(employer.companyName)}</strong>
                    <div class="jb-hint">${safeEsc(employer.industry || employer.accountType)}</div>
                    <div class="jb-hint">${safeEsc([employer.municipality, employer.province].filter(Boolean).join(', '))}</div>
                  </div>
                </div>
                ${employer.description ? `<p class="jb-excerpt" style="margin-top:10px;-webkit-line-clamp:4">${safeEsc(employer.description)}</p>` : ''}
                <a class="btn sm line" style="width:100%;text-align:center;margin-top:12px" href="#/jobs/employer/${encodeURIComponent(employer.id)}">View Employer Profile</a>
              </div>` : ''}
          </aside>
        </div>
      </div>`;

    bindSaveButtons(root);
    root.querySelector('#jbReportBtn')?.addEventListener('click', () => openReportModal('job', job.id, job.title));
    root.querySelector('#jbOpenApply')?.addEventListener('click', () => {
      const u = typeof currentUser === 'function' ? currentUser() : null;
      if (!u) {
        if (typeof openAuth === 'function') openAuth('in', 'Please sign in first to submit your application.');
        else say('Please sign in first to submit your application.');
        return;
      }
      openModal(`
        <h2 style="margin-top:0">Apply: ${safeEsc(job.title)}</h2>
        <p class="jb-hint">${safeEsc(job.companyName)} · ${safeEsc(job.municipality)}</p>
        <form id="jbApplyForm" class="jb-list" style="margin-top:12px">
          <div class="jb-field">
            <label for="jbaName">Full Name *</label>
            <input id="jbaName" required value="${safeEsc(seekerProfile?.fullName || u.name || '')}" maxlength="120">
          </div>
          <div class="jb-form-grid">
            <div class="jb-field">
              <label for="jbaPhone">Contact Number *</label>
              <input id="jbaPhone" required value="${safeEsc(seekerProfile?.contactNumber || '')}" placeholder="09XX XXX XXXX" maxlength="40">
            </div>
            <div class="jb-field">
              <label for="jbaTown">Municipality</label>
              <select id="jbaTown">${townOptions(seekerProfile?.municipality || '', 'Select municipality')}</select>
            </div>
          </div>
          <div class="jb-field">
            <label for="jbaCover">Cover Message / Short Introduction</label>
            <textarea id="jbaCover" maxlength="2500" placeholder="Briefly describe your experience, availability, and why you are a strong fit."></textarea>
          </div>
          <div class="jb-field">
            <label for="jbaCv">Resume / CV (PDF, DOC, DOCX, JPG, PNG · max 10 MB)</label>
            ${seekerProfile?.cvDocId ? `<label class="jb-check" style="margin-bottom:6px"><input type="checkbox" id="jbaUseProfileCv" checked> Attach saved profile resume (${safeEsc(seekerProfile.cvFileName)})</label>` : ''}
            <input type="file" id="jbaCv" accept=".pdf,.doc,.docx,image/jpeg,image/png">
            <span class="jb-hint">Your resume is stored privately and visible only to you, this employer, and authorized admins.</span>
          </div>
          <div class="split-actions">
            <button class="btn" type="submit" id="jbaSubmit">Submit Application</button>
            <button class="btn line" type="button" id="jbaCancel">Cancel</button>
          </div>
        </form>
      `);
      document.getElementById('jbaCancel')?.addEventListener('click', closeModal);
      document.getElementById('jbApplyForm')?.addEventListener('submit', async e => {
        e.preventDefault();
        const btn = document.getElementById('jbaSubmit');
        btn.disabled = true;
        btn.textContent = 'Submitting...';
        try {
          let cvFile = null;
          const fileInput = document.getElementById('jbaCv');
          if (fileInput && fileInput.files && fileInput.files[0]) {
            const f = fileInput.files[0];
            if (f.size > 10 * 1024 * 1024) throw new Error('Resume/CV exceeds 10 MB.');
            btn.textContent = 'Uploading resume...';
            cvFile = { name: f.name, mime: f.type || '', uploadKey: await window.MMUpload.upload(f, 'job-cv') };
            btn.textContent = 'Submitting...';
          }
          const out = await api('/listings/' + encodeURIComponent(job.id) + '/apply', {
            method: 'POST',
            requireAuth: true,
            body: {
              fullName: document.getElementById('jbaName').value.trim(),
              contactNumber: document.getElementById('jbaPhone').value.trim(),
              municipality: document.getElementById('jbaTown').value === 'all' ? '' : document.getElementById('jbaTown').value,
              coverMessage: document.getElementById('jbaCover').value.trim(),
              useProfileCv: document.getElementById('jbaUseProfileCv') ? document.getElementById('jbaUseProfileCv').checked : false,
              cvFile
            }
          });
          closeModal();
          say('Application submitted successfully!');
          go('#/jobs/application/' + encodeURIComponent(out.application.id));
        } catch (err) {
          btn.disabled = false;
          btn.textContent = 'Submit Application';
          say(err.message);
        }
      });
    });
  }

  /* ---------- 4. PUBLIC EMPLOYER PROFILE (#/jobs/employer/:id) ---------- */
  async function mountPublicEmployer(root, seq, id) {
    let data;
    try {
      data = await api('/employers/' + encodeURIComponent(id));
    } catch (err) {
      if (seq !== routeRenderSeq) return;
      root.innerHTML = `<div class="wrap jb-shell">${subnavHtml('browse')}<div class="jb-empty" style="margin-top:20px"><h3>Employer not found</h3><p>${safeEsc(err.message)}</p><a class="btn sm" href="#/jobs">Back to Portal</a></div></div>`;
      return;
    }
    if (seq !== routeRenderSeq) return;
    const { employer, jobs, ads } = data;
    const web = safeUrl(employer.websiteUrl);
    root.innerHTML = `
      <div class="wrap jb-shell">
        ${subnavHtml('browse')}
        <div class="jb-box" style="margin-top:16px">
          <div class="jb-card-top">
            ${logoBox(employer.logoUrl, employer.companyName, true)}
            <div style="flex:1">
              <div class="jb-tags" style="margin-bottom:6px">
                <span class="jb-badge">${safeEsc(employer.industry || employer.accountType)}</span>
                ${employer.verifiedBadge ? '<span class="jb-verified">✓ Verified Employer</span>' : ''}
              </div>
              <h1 style="font-family:'Merriweather',serif;margin:0 0 6px;font-size:24px">${safeEsc(employer.companyName)}</h1>
              <div class="jb-meta-row">
                <span>📍 ${safeEsc([employer.address, employer.barangay, employer.municipality, employer.province].filter(Boolean).join(', '))}</span>
                <span>📞 ${safeEsc(employer.contactNumber)}</span>
                ${employer.contactEmail ? `<span>✉️ ${safeEsc(employer.contactEmail)}</span>` : ''}
                ${web ? `<a href="${safeEsc(web)}" target="_blank" rel="noopener noreferrer">🌐 Website</a>` : ''}
              </div>
            </div>
          </div>
          ${employer.description ? `<div class="jb-prose" style="margin-top:14px">${safeEsc(employer.description)}</div>` : ''}
        </div>

        <section class="jb-section">
          <div class="jb-section-head"><h2>Active Job Openings (${jobs.length})</h2></div>
          ${jobs.length ? `<div class="jb-grid">${jobs.map(jobCardHtml).join('')}</div>` : `<div class="jb-empty"><p>No active job postings right now.</p></div>`}
        </section>

        ${ads.length ? `
          <section class="jb-section">
            <div class="jb-section-head"><h2>Published Advertisements (${ads.length})</h2></div>
            <div class="jb-grid">${ads.map(adCardHtml).join('')}</div>
          </section>` : ''}
      </div>`;
    bindSaveButtons(root);
  }

  /* ---------- 5–8. EMPLOYER DASHBOARD (#/jobs/employer[/*]) ---------- */
  function empTabsHtml(active) {
    const items = [
      { id: 'overview', href: '#/jobs/employer', label: 'Overview' },
      { id: 'new', href: '#/jobs/employer/new', label: '+ Post a Job' },
      { id: 'posts', href: '#/jobs/employer/posts', label: 'Manage Job Posts' },
      { id: 'applicants', href: '#/jobs/employer/applicants', label: 'Applicants' },
      { id: 'credits', href: '#/jobs/employer/credits', label: 'Listing Fees & Credits' },
      { id: 'profile', href: '#/jobs/employer/profile', label: 'Employer Profile' }
    ];
    return `<div class="jb-admin-tabs" style="margin-top:14px">${items.map(i => `<a href="${i.href}" class="btn sm ${i.id === active ? '' : 'line'}">${i.label}</a>`).join('')}</div>`;
  }

  async function mountEmployer(root, seq, sub, params) {
    let data;
    try {
      data = await api('/employer/dashboard', { requireAuth: true });
    } catch (err) {
      if (seq !== routeRenderSeq) return;
      if (err.status === 401) {
        root.innerHTML = `<div class="wrap jb-shell">${subnavHtml('employer')}${authGateHtml('Employer Dashboard', 'Sign in to create your employer profile, publish job listings for ₱10 per post, and track applicants.')}</div>`;
        return bindAuthGate(root);
      }
      root.innerHTML = `<div class="wrap jb-shell">${subnavHtml('employer')}<div class="jb-empty" style="margin-top:20px"><h3>Could not load dashboard</h3><p>${safeEsc(err.message)}</p></div></div>`;
      return;
    }
    if (seq !== routeRenderSeq) return;

    const ownerAdmin = !!(data.user && data.user.isAdmin) || (typeof isAdmin === 'function' && isAdmin());
    const section = (!data.employer && sub !== 'profile' && sub !== 'credits' && !ownerAdmin) ? 'profile' : (sub || 'overview');
    const fee = Number(data.listingFeePhp ?? 10);

    let bodyHtml = '';
    if (section === 'overview') {
      const s = data.stats;
      bodyHtml = `
        ${data.employer?.suspended ? `<div class="jb-fee-banner" style="background:#fee2e2;border-color:#fca5a5"><strong>Employer account suspended:</strong> ${safeEsc(data.employer.suspendReason || 'Contact MorionMarket admin.')}</div>` : ''}
        <div class="jb-kpis">
          <div class="jb-kpi"><strong>${s.totalJobs}</strong><span>Total Job Posts</span></div>
          <div class="jb-kpi"><strong>${s.publishedJobs}</strong><span>Published Jobs</span></div>
          <div class="jb-kpi"><strong>${s.pendingJobs}</strong><span>Pending Review</span></div>
          <div class="jb-kpi"><strong>${s.rejectedJobs}</strong><span>Rejected</span></div>
          <div class="jb-kpi"><strong>${s.totalApplicants}</strong><span>Total Applicants</span></div>
          <div class="jb-kpi"><strong>${s.shortlisted}</strong><span>Shortlisted</span></div>
          <div class="jb-kpi"><strong>${s.interviews}</strong><span>Interviews</span></div>
          <div class="jb-kpi"><strong>${s.filled}</strong><span>Filled / Accepted</span></div>
          <div class="jb-kpi"><strong>${s.totalViews}</strong><span>Total Views</span></div>
        </div>
        <div class="jb-fee-banner">
          <div>
            <strong>${ownerAdmin ? 'Admin Unlimited Mode (∞ · ₱0 fee · Live Immediately)' : `Post Credits Balance: ${data.credits.available} available`}</strong>${ownerAdmin ? '' : ` · ${data.credits.reserved} reserved · ${data.credits.used} used`}
            <div class="jb-hint">${ownerAdmin ? 'Signed in as administrator. Publish unlimited jobs &amp; ads with ₱0 fee and instant live status.' : `Official listing rate: ₱${safeEsc(fee)} per new job or advertisement post. Editing an existing listing is free.`}</div>
          </div>
          <div class="jb-row-actions">
            <a class="btn sm" href="#/jobs/employer/new">${ownerAdmin ? '+ Publish Job Now (₱0)' : 'Create Job Post'}</a>
            ${ownerAdmin ? '<a class="btn sm sun" href="#/jobs/post-ad">+ Publish Ad Now (₱0)</a>' : '<a class="btn sm line" href="#/jobs/employer/credits">Fees &amp; Credits</a>'}
          </div>
        </div>
        <div class="jb-section-head"><h3>Recent Applicants</h3><a class="btn sm line" href="#/jobs/employer/applicants">Open all (${data.applications.length})</a></div>
        ${data.applications.length ? `<div class="jb-list">${data.applications.slice(0, 5).map(a => `
          <div class="jb-row-card">
            <div class="jb-row-main">
              <strong>${safeEsc(a.seekerName)}</strong> ${badgeHtml(a.status)}
              <div class="jb-hint">Applied for <strong>${safeEsc(a.jobTitle)}</strong> · ${safeEsc(a.municipality || '—')} · ${safeEsc(fmtDate(a.createdAt))}</div>
            </div>
            <a class="btn sm line" href="#/jobs/employer/applicants">Review</a>
          </div>`).join('')}</div>` : `<div class="jb-empty"><p>No applicants yet. Once your job listing is approved and live, applications will appear here.</p></div>`}`;
    } else if (section === 'profile') {
      const e = data.employer || {};
      bodyHtml = `
        <div class="jb-box">
          <h3>${data.employer ? 'Edit Employer Profile' : 'Create Your Employer Profile (Free)'}</h3>
          <p class="jb-hint" style="margin-top:0">Set up your business, office, organization, or individual employer profile before posting job openings.</p>
          <form id="jbEmpProfileForm" class="jb-form-grid" style="margin-top:14px">
            <div class="jb-field">
              <label for="jepName">Company / Employer Name *</label>
              <input id="jepName" required maxlength="120" value="${safeEsc(e.companyName || '')}">
            </div>
            <div class="jb-field">
              <label for="jepType">Account Type</label>
              <select id="jepType">
                ${[
                  ['business', 'Business / Store'],
                  ['local_employer', 'Local Employer'],
                  ['organization', 'Organization / NGO'],
                  ['government', 'Government / School'],
                  ['individual', 'Individual Hiring']
                ].map(([v, l]) => `<option value="${v}"${e.accountType === v ? ' selected' : ''}>${l}</option>`).join('')}
              </select>
            </div>
            <div class="jb-field">
              <label for="jepIndustry">Industry</label>
              <input id="jepIndustry" maxlength="80" value="${safeEsc(e.industry || '')}" placeholder="e.g., Retail, Hospitality, Construction, IT">
            </div>
            <div class="jb-field">
              <label for="jepPhone">Contact Number *</label>
              <input id="jepPhone" required maxlength="40" value="${safeEsc(e.contactNumber || '')}" placeholder="09XX XXX XXXX">
            </div>
            <div class="jb-field">
              <label for="jepEmail">Public Contact Email</label>
              <input type="email" id="jepEmail" maxlength="120" value="${safeEsc(e.contactEmail || data.user.email || '')}">
            </div>
            <div class="jb-field">
              <label for="jepWeb">Website or Page Link</label>
              <input type="url" id="jepWeb" maxlength="400" value="${safeEsc(e.websiteUrl || '')}" placeholder="https://...">
            </div>
            <div class="jb-field">
              <label for="jepTown">Municipality *</label>
              <select id="jepTown" required>${townOptions(e.municipality || 'Boac')}</select>
            </div>
            <div class="jb-field">
              <label for="jepBrgy">Barangay</label>
              <input id="jepBrgy" maxlength="80" value="${safeEsc(e.barangay || '')}">
            </div>
            <div class="jb-field">
              <label for="jepProv">Province</label>
              <input id="jepProv" maxlength="80" value="${safeEsc(e.province || 'Marinduque')}">
            </div>
            <div class="jb-field">
              <label for="jepAddr">Street / Building Address</label>
              <input id="jepAddr" maxlength="220" value="${safeEsc(e.address || '')}">
            </div>
            <div class="jb-field span-2">
              <label for="jepDesc">About the Company / Employer</label>
              <textarea id="jepDesc" maxlength="2000" placeholder="Tell applicants what your business or team does.">${safeEsc(e.description || '')}</textarea>
            </div>
            <div class="jb-field span-2">
              <label for="jepLogoFile">Company Logo / Profile Photo</label>
              <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap">
                <div id="jepLogoPreview">${logoBox(e.logoUrl, e.companyName || 'Logo', true)}</div>
                <input type="file" id="jepLogoFile" accept="image/jpeg,image/png,image/webp,image/gif" style="max-width:300px">
              </div>
            </div>
            <div class="span-2 split-actions">
              <button class="btn" type="submit" id="jepSaveBtn">Save Employer Profile</button>
              ${data.employer ? `<a class="btn line" href="#/jobs/employer">Cancel</a>` : ''}
            </div>
          </form>
        </div>`;
    } else if (section === 'new') {
      const editId = params.get('edit') || '';
      const editing = editId ? data.jobs.find(j => j.id === editId) : null;
      const emp = data.employer || {};
      const g = editing || {
        companyName: emp.companyName || (ownerAdmin ? 'MorionMarket Official' : ''),
        municipality: emp.municipality || 'Boac',
        barangay: emp.barangay || '',
        province: emp.province || 'Marinduque',
        workLocation: emp.address || '',
        contactInfo: [emp.contactNumber, emp.contactEmail || (ownerAdmin ? data.user?.email : '')].filter(Boolean).join(' / '),
        vacancies: 1,
        employmentType: 'full-time',
        workSetup: 'onsite',
        deadline: defaultDeadline(30)
      };
      bodyHtml = `
        <div class="jb-fee-banner">
          <div>
            <strong>${editing
              ? 'Editing existing job listing — ₱0 extra fee'
              : (ownerAdmin ? 'Admin Publishing — Published immediately (₱0 fee, no approval required)' : `Official listing rate: ₱${safeEsc(fee)} per new job post`)}</strong>
            <div class="jb-hint">${editing
              ? 'Updating an existing listing never generates a duplicate charge.'
              : (ownerAdmin
                ? 'Signed in as administrator. Your job post goes live right away and your listing fee is automatically waived.'
                : (data.credits.available >= 1
                  ? `You have ${data.credits.available} post credit(s) available — 1 credit will be reserved on submit and automatically released if rejected.`
                  : 'No online checkout required. Submitting creates a unique listing-fee reference (JBF-...) verified manually by admin before publication.'))}
            </div>
          </div>
        </div>
        <div class="jb-box">
          <h3>${editing ? 'Edit Job Listing' : 'Create a New Job Listing'}</h3>
          <form id="jbJobForm" class="jb-form-grid" style="margin-top:12px" data-edit-id="${safeEsc(editing ? editing.id : '')}" data-sub-key="${safeEsc(newSubKey('job'))}">
            <div class="jb-field">
              <label for="jjTitle">Job Title *</label>
              <input id="jjTitle" required maxlength="120" value="${safeEsc(g.title || '')}" placeholder="e.g., Store Cashier, Civil Engineer, Cook">
            </div>
            <div class="jb-field">
              <label for="jjCompany">Company / Employer Name ${ownerAdmin ? '(optional)' : '*'}</label>
              <input id="jjCompany" ${ownerAdmin ? '' : 'required '}maxlength="120" value="${safeEsc(g.companyName || '')}">
            </div>
            <div class="jb-field">
              <label for="jjCat">Job Category *</label>
              <select id="jjCat" required>
                ${data.jobCategories.map(c => `<option value="${safeEsc(c.id)}"${c.id === g.categoryId ? ' selected' : ''}>${safeEsc(c.ico || '')} ${safeEsc(c.name)}</option>`).join('')}
              </select>
            </div>
            <div class="jb-field">
              <label for="jjType">Employment Type *</label>
              <select id="jjType">
                ${EMP_TYPES.map(t => `<option value="${t.id}"${t.id === g.employmentType ? ' selected' : ''}>${t.label}</option>`).join('')}
              </select>
            </div>
            <div class="jb-field">
              <label for="jjSetup">Work Setup</label>
              <select id="jjSetup">
                ${WORK_SETUPS.map(s => `<option value="${s.id}"${s.id === g.workSetup ? ' selected' : ''}>${s.label}</option>`).join('')}
              </select>
            </div>
            <div class="jb-field">
              <label for="jjVac">Number of Vacancies ${ownerAdmin ? '' : '*'}</label>
              <input type="number" id="jjVac" min="1" max="999" value="${Number(g.vacancies) || 1}">
            </div>
            <div class="jb-field">
              <label for="jjSalMin">Minimum Salary (₱, optional)</label>
              <input type="number" id="jjSalMin" min="0" step="100" value="${g.salaryMin != null ? safeEsc(g.salaryMin) : ''}" placeholder="e.g., 12000">
            </div>
            <div class="jb-field">
              <label for="jjSalMax">Maximum Salary (₱, optional)</label>
              <input type="number" id="jjSalMax" min="0" step="100" value="${g.salaryMax != null ? safeEsc(g.salaryMax) : ''}" placeholder="e.g., 18000">
            </div>
            <div class="jb-field">
              <label for="jjSalNote">Salary Note (optional)</label>
              <input id="jjSalNote" maxlength="80" value="${safeEsc(g.salaryNote || '')}" placeholder="e.g., / month, / day, negotiable">
            </div>
            <div class="jb-field">
              <label for="jjDeadline">Application Deadline ${ownerAdmin ? '(optional)' : '*'}</label>
              <input type="date" id="jjDeadline" ${ownerAdmin ? '' : 'required '}value="${safeEsc(g.deadline || defaultDeadline(30))}">
            </div>
            <div class="jb-field">
              <label for="jjTown">Municipality *</label>
              <select id="jjTown" required>${townOptions(g.municipality || 'Boac')}</select>
            </div>
            <div class="jb-field">
              <label for="jjBrgy">Barangay</label>
              <input id="jjBrgy" maxlength="80" value="${safeEsc(g.barangay || '')}">
            </div>
            <div class="jb-field">
              <label for="jjProv">Province</label>
              <input id="jjProv" maxlength="80" value="${safeEsc(g.province || 'Marinduque')}">
            </div>
            <div class="jb-field">
              <label for="jjLoc">Exact Work Location ${ownerAdmin ? '(optional)' : '*'}</label>
              <input id="jjLoc" ${ownerAdmin ? '' : 'required '}maxlength="220" value="${safeEsc(g.workLocation || '')}" placeholder="Street, landmark, or office name">
            </div>
            <div class="jb-field span-2">
              <label for="jjDesc">Job Description * (${ownerAdmin ? 'min 5 chars' : 'min 25 chars'})</label>
              <textarea id="jjDesc" required minlength="${ownerAdmin ? 5 : 25}" maxlength="4000">${safeEsc(g.description || '')}</textarea>
            </div>
            <div class="jb-field span-2">
              <label for="jjResp">Key Responsibilities ${ownerAdmin ? '(optional)' : '*'}</label>
              <textarea id="jjResp" ${ownerAdmin ? '' : 'required '}maxlength="3000">${safeEsc(g.responsibilities || '')}</textarea>
            </div>
            <div class="jb-field span-2">
              <label for="jjQual">Qualifications ${ownerAdmin ? '(optional)' : '*'}</label>
              <textarea id="jjQual" ${ownerAdmin ? '' : 'required '}maxlength="3000">${safeEsc(g.qualifications || '')}</textarea>
            </div>
            <div class="jb-field span-2">
              <label for="jjSkills">Required Skills ${ownerAdmin ? '(optional, comma-separated)' : '* (comma-separated)'}</label>
              <input id="jjSkills" ${ownerAdmin ? '' : 'required '}value="${safeEsc(Array.isArray(g.skills) ? g.skills.join(', ') : '')}" placeholder="e.g., Customer service, Basic Excel, Cashiering">
            </div>
            <div class="jb-field">
              <label for="jjEdu">Educational Requirement ${ownerAdmin ? '(optional)' : '*'}</label>
              <input id="jjEdu" ${ownerAdmin ? '' : 'required '}maxlength="200" value="${safeEsc(g.education || '')}" placeholder="e.g., High School Graduate / College Level">
            </div>
            <div class="jb-field">
              <label for="jjExp">Work Experience ${ownerAdmin ? '(optional)' : '*'}</label>
              <input id="jjExp" ${ownerAdmin ? '' : 'required '}maxlength="200" value="${safeEsc(g.experience || '')}" placeholder="e.g., At least 1 year / Fresh graduates welcome">
            </div>
            <div class="jb-field span-2">
              <label for="jjContact">Contact Information ${ownerAdmin ? '(optional)' : '*'}</label>
              <input id="jjContact" ${ownerAdmin ? '' : 'required '}maxlength="220" value="${safeEsc(g.contactInfo || '')}" placeholder="Phone number, email, or office drop-off">
            </div>
            <div class="jb-field span-2">
              <label for="jjInstr">Application Instructions ${ownerAdmin ? '(optional)' : '*'}</label>
              <textarea id="jjInstr" ${ownerAdmin ? '' : 'required '}maxlength="1200" placeholder="Explain how applicants should apply or what documents to prepare.">${safeEsc(g.instructions || 'Click Apply Now on MorionMarket and attach your updated resume/CV.')}</textarea>
            </div>
            <div class="jb-field span-2">
              <label for="jjImgFile">Optional Job Banner / Flyer Image</label>
              <input type="file" id="jjImgFile" accept="image/jpeg,image/png,image/webp,image/gif">
              <div id="jjImgPreview" style="margin-top:8px">${safeUrl(g.imageUrl) ? `<img src="${safeEsc(safeUrl(g.imageUrl))}" alt="Job banner" style="max-height:140px;border-radius:10px">` : ''}</div>
            </div>
            <div class="jb-field span-2" style="display:flex;gap:18px;flex-wrap:wrap;flex-direction:row">
              <label class="jb-check"><input type="checkbox" id="jjUrgent"${g.urgent ? ' checked' : ''}> Mark as Urgent Hiring</label>
              ${ownerAdmin ? `<label class="jb-check"><input type="checkbox" id="jjFeatured"${g.featured ? ' checked' : ''}> Feature on Homepage</label>` : ''}
            </div>
            <div class="span-2 split-actions">
              <button class="btn" type="submit" data-mode="submit">${editing && editing.status === 'published'
                ? 'Save Changes (Free)'
                : (ownerAdmin ? 'Publish Immediately (₱0 · Admin)' : `Submit for Review${editing && editing.feeRecordId ? '' : ` (₱${fee})`}`)}</button>
              <button class="btn line" type="button" id="jjDraftBtn">Save as Draft</button>
              <button class="btn line" type="button" id="jjPreviewBtn">Preview</button>
            </div>
          </form>
        </div>`;
    } else if (section === 'posts') {
      const fStatus = params.get('status') || 'all';
      const rows = fStatus === 'all' ? data.jobs : data.jobs.filter(j => j.status === fStatus);
      bodyHtml = `
        <div class="jb-section-head">
          <h3>Your Job Posts (${rows.length})</h3>
          <select id="jbEmpPostFilter" style="padding:7px 10px;border-radius:8px;border:1px solid var(--line)">
            <option value="all">All statuses</option>
            ${['draft', 'pending_review', 'published', 'closed', 'rejected', 'expired'].map(st => `<option value="${st}"${fStatus === st ? ' selected' : ''}>${statusLabel(st)}</option>`).join('')}
          </select>
        </div>
        ${rows.length ? `<div class="jb-list">${rows.map(j => `
          <div class="jb-row-card">
            <div class="jb-row-main">
              <div class="jb-tags" style="margin-bottom:5px">
                ${badgeHtml(j.status)}
                ${badgeHtml(j.feeStatus)}
                ${j.featured ? '<span class="jb-badge featured">★ Featured</span>' : ''}
                ${j.urgent ? '<span class="jb-badge urgent">Urgent</span>' : ''}
              </div>
              <strong><a href="#/jobs/item/${encodeURIComponent(j.id)}">${safeEsc(j.title)}</a></strong>
              <div class="jb-hint">${safeEsc(j.categoryName)} · ${safeEsc(j.municipality)} · Closes ${safeEsc(fmtDate(j.deadline))} · ${j.applicantCount} applicant${j.applicantCount === 1 ? '' : 's'} · ${j.views} views</div>
              ${j.reviewReason ? `<div class="jb-hint" style="color:#991b1b;margin-top:4px">Admin note: ${safeEsc(j.reviewReason)}</div>` : ''}
            </div>
            <div class="jb-row-actions">
              <a class="btn sm line" href="#/jobs/employer/new?edit=${encodeURIComponent(j.id)}">Edit</a>
              ${['published', 'pending_review'].includes(j.status) ? `<button class="btn sm line" data-job-act="close" data-id="${safeEsc(j.id)}">Close</button>` : ''}
              ${j.status === 'closed' ? `<button class="btn sm ok" data-job-act="reopen" data-id="${safeEsc(j.id)}">Reopen</button>` : ''}
              <a class="btn sm" href="#/jobs/item/${encodeURIComponent(j.id)}">View</a>
            </div>
          </div>`).join('')}</div>` : `<div class="jb-empty"><p>No job posts in this filter.</p><a class="btn sm" href="#/jobs/employer/new">Post a Job</a></div>`}`;
    } else if (section === 'applicants') {
      const fJob = params.get('job') || 'all';
      const fSt = params.get('status') || 'all';
      const apps = data.applications.filter(a => (fJob === 'all' || a.jobId === fJob) && (fSt === 'all' || a.status === fSt));
      bodyHtml = `
        <div class="jb-filters">
          <div class="jb-field">
            <label for="jaJobF">Filter by Job</label>
            <select id="jaJobF">
              <option value="all">All job posts</option>
              ${data.jobs.map(j => `<option value="${safeEsc(j.id)}"${fJob === j.id ? ' selected' : ''}>${safeEsc(j.title)}</option>`).join('')}
            </select>
          </div>
          <div class="jb-field">
            <label for="jaStF">Filter by Status</label>
            <select id="jaStF">
              <option value="all">All statuses</option>
              ${APP_STATUSES.map(s => `<option value="${s.id}"${fSt === s.id ? ' selected' : ''}>${s.label}</option>`).join('')}
            </select>
          </div>
        </div>
        ${apps.length ? `<div class="jb-list">${apps.map(a => `
          <div class="jb-row-card">
            <div class="jb-row-main">
              <div class="jb-tags" style="margin-bottom:4px">${badgeHtml(a.status)} <span class="jb-badge">${safeEsc(a.jobTitle)}</span></div>
              <strong>${safeEsc(a.seekerName)}</strong>
              <div class="jb-hint">📞 ${safeEsc(a.contactNumber)} · 📍 ${safeEsc(a.municipality || 'Marinduque')} · Applied ${safeEsc(fmtDate(a.createdAt))}</div>
              ${a.interviewAt ? `<div class="jb-hint" style="color:#1e40af">🗓 Interview: ${safeEsc(fmtDateTime(a.interviewAt))}${a.interviewLocation ? ' · ' + safeEsc(a.interviewLocation) : ''}</div>` : ''}
            </div>
            <div class="jb-row-actions">
              ${a.cvDocId ? `<button class="btn sm line" data-open-cv="${safeEsc(a.cvDocId)}" data-cv-name="${safeEsc(a.cvFileName || 'resume.pdf')}">View CV</button>` : ''}
              <button class="btn sm" data-manage-app="${safeEsc(a.id)}">Update / Respond</button>
              <a class="btn sm line" href="#/jobs/application/${encodeURIComponent(a.id)}">Timeline</a>
            </div>
          </div>`).join('')}</div>` : `<div class="jb-empty"><p>No applications match your filter.</p></div>`}`;
    } else if (section === 'credits') {
      bodyHtml = `
        <div class="jb-kpis">
          <div class="jb-kpi"><strong>${ownerAdmin ? '∞' : data.credits.available}</strong><span>${ownerAdmin ? 'Unlimited Admin Credits' : 'Available Credits'}</span></div>
          <div class="jb-kpi"><strong>${data.credits.reserved}</strong><span>Reserved (Pending)</span></div>
          <div class="jb-kpi"><strong>${data.credits.used}</strong><span>Used Credits</span></div>
          <div class="jb-kpi"><strong>${ownerAdmin ? '₱0' : `₱${safeEsc(fee)}`}</strong><span>${ownerAdmin ? 'Admin Rate (Waived)' : 'Current Fee / Post'}</span></div>
        </div>
        ${ownerAdmin ? `
        <div class="jb-box" style="margin-bottom:16px">
          <h3>Admin Unlimited Publishing (₱0)</h3>
          <p class="jb-hint" style="margin-top:0">You are signed in as the platform administrator. Job openings and classified ads publish live immediately with ₱0 fees and zero credit deductions.</p>
          <div class="split-actions">
            <a class="btn sm" href="#/jobs/employer/new">+ Post Job Live (₱0)</a>
            <a class="btn sm sun" href="#/jobs/post-ad">+ Post Ad Live (₱0)</a>
          </div>
        </div>` : `
        <div class="jb-box" style="margin-bottom:16px">
          <h3>Request Post Credits (Manual Admin Verification)</h3>
          <p class="jb-hint" style="margin-top:0">No online payment gateway is used here. Choose a pack below to log a request; once settled with MorionMarket admin, credits are added to your balance and auto-applied when posting jobs or ads.</p>
          <form id="jbCredReqForm" class="jb-form-grid" style="margin-top:10px">
            <div class="jb-field">
              <label for="jcrCredits">Credit Package</label>
              <select id="jcrCredits">
                ${(data.creditPackages || []).map(p => `<option value="${p.credits}">${safeEsc(p.label)} (${safeEsc(p.tag)})</option>`).join('')}
              </select>
            </div>
            <div class="jb-field">
              <label for="jcrNote">Reference / Note (optional)</label>
              <input id="jcrNote" maxlength="300" placeholder="Optional message or receipt reference for admin">
            </div>
            <div class="span-2"><button class="btn sm" type="submit">Submit Credit Request</button></div>
          </form>
        </div>`}

        <div class="jb-section-head"><h3>Listing Fee Records (${data.feeRecords.length})</h3></div>
        ${data.feeRecords.length ? `
          <div class="jb-table-wrap"><table class="jb-table">
            <thead><tr><th>Reference</th><th>Post</th><th>Type</th><th>Amount</th><th>Status</th><th>Notes</th></tr></thead>
            <tbody>${data.feeRecords.map(f => `
              <tr>
                <td><code>${safeEsc(f.referenceId)}</code><div class="jb-hint">${safeEsc(fmtDate(f.createdAt))}</div></td>
                <td>${safeEsc(f.targetTitle)}</td>
                <td>${safeEsc(f.targetType)}</td>
                <td>₱${safeEsc(f.amountPhp)}</td>
                <td>${badgeHtml(f.status)}</td>
                <td>${safeEsc(f.methodNote)}</td>
              </tr>`).join('')}</tbody>
          </table></div>` : `<div class="jb-empty"><p>No listing fee records yet.</p></div>`}

        ${data.creditRequests.length ? `
          <div class="jb-section-head" style="margin-top:20px"><h3>Credit Requests</h3></div>
          <div class="jb-list">${data.creditRequests.map(r => `
            <div class="jb-row-card">
              <div><strong>${r.credits} credit(s) — ₱${safeEsc(r.amountPhp)}</strong> ${badgeHtml(r.status)}<div class="jb-hint"><code>${safeEsc(r.referenceId)}</code> · ${safeEsc(fmtDate(r.createdAt))}${r.note ? ' · ' + safeEsc(r.note) : ''}</div></div>
              <span class="jb-hint">${safeEsc(r.adminNote || '')}</span>
            </div>`).join('')}</div>` : ''}`;
    }

    root.innerHTML = `
      <div class="wrap jb-shell">
        ${subnavHtml('employer')}
        <div class="jb-section-head" style="margin-top:16px">
          <div>
            <h2>Employer Dashboard${data.employer ? ' · ' + safeEsc(data.employer.companyName) : ''}</h2>
            <p>${data.employer ? safeEsc([data.employer.municipality, data.employer.province].filter(Boolean).join(', ')) + (data.employer.verifiedBadge ? ' · ✓ Verified Employer' : '') : (ownerAdmin ? 'Admin mode · post jobs and ads with ₱0 fee and live publishing.' : 'Complete your employer profile to publish openings.')}</p>
          </div>
          ${data.employer ? `<a class="btn sm line" href="#/jobs/employer/${encodeURIComponent(data.employer.id)}">View Public Profile</a>` : ''}
        </div>
        ${empTabsHtml(section)}
        ${bodyHtml}
      </div>`;

    // Bind profile form
    const empForm = root.querySelector('#jbEmpProfileForm');
    if (empForm) {
      let uploadedLogo;
      root.querySelector('#jepLogoFile')?.addEventListener('change', async e => {
        const f = e.target.files && e.target.files[0];
        if (!f) return;
        try {
          say('Uploading logo...');
          uploadedLogo = await uploadImageFile(f);
          const pv = root.querySelector('#jepLogoPreview');
          if (pv) pv.innerHTML = logoBox(uploadedLogo, 'Logo', true);
          say('Logo uploaded.');
        } catch (err) { say(err.message); }
      });
      empForm.addEventListener('submit', async e => {
        e.preventDefault();
        const btn = root.querySelector('#jepSaveBtn');
        btn.disabled = true;
        try {
          const payload = {
            companyName: root.querySelector('#jepName').value.trim(),
            accountType: root.querySelector('#jepType').value,
            industry: root.querySelector('#jepIndustry').value.trim(),
            contactNumber: root.querySelector('#jepPhone').value.trim(),
            contactEmail: root.querySelector('#jepEmail').value.trim(),
            websiteUrl: root.querySelector('#jepWeb').value.trim(),
            municipality: root.querySelector('#jepTown').value,
            barangay: root.querySelector('#jepBrgy').value.trim(),
            province: root.querySelector('#jepProv').value.trim() || 'Marinduque',
            address: root.querySelector('#jepAddr').value.trim(),
            description: root.querySelector('#jepDesc').value.trim()
          };
          if (uploadedLogo !== undefined) payload.logo = uploadedLogo;
          await api('/employer/profile', { method: 'POST', requireAuth: true, body: payload });
          say('Employer profile saved!');
          go('#/jobs/employer');
        } catch (err) {
          btn.disabled = false;
          say(err.message);
        }
      });
    }

    // Bind job post form
    const jobForm = root.querySelector('#jbJobForm');
    if (jobForm) {
      let uploadedJobImg;
      root.querySelector('#jjImgFile')?.addEventListener('change', async e => {
        const f = e.target.files && e.target.files[0];
        if (!f) return;
        try {
          say('Uploading image...');
          uploadedJobImg = await uploadImageFile(f);
          const pv = root.querySelector('#jjImgPreview');
          if (pv) pv.innerHTML = `<img src="${safeEsc(safeUrl(uploadedJobImg))}" alt="Job banner" style="max-height:140px;border-radius:10px">`;
          say('Image uploaded.');
        } catch (err) { say(err.message); }
      });

      const collectJob = mode => {
        const body = {
          id: jobForm.dataset.editId || undefined,
          mode,
          submissionKey: jobForm.dataset.subKey,
          title: root.querySelector('#jjTitle').value.trim(),
          companyName: root.querySelector('#jjCompany').value.trim(),
          categoryId: root.querySelector('#jjCat').value,
          employmentType: root.querySelector('#jjType').value,
          workSetup: root.querySelector('#jjSetup').value,
          vacancies: Number(root.querySelector('#jjVac').value) || 1,
          salaryMin: root.querySelector('#jjSalMin').value,
          salaryMax: root.querySelector('#jjSalMax').value,
          salaryNote: root.querySelector('#jjSalNote').value.trim(),
          deadline: root.querySelector('#jjDeadline').value,
          municipality: root.querySelector('#jjTown').value,
          barangay: root.querySelector('#jjBrgy').value.trim(),
          province: root.querySelector('#jjProv').value.trim() || 'Marinduque',
          workLocation: root.querySelector('#jjLoc').value.trim(),
          description: root.querySelector('#jjDesc').value.trim(),
          responsibilities: root.querySelector('#jjResp').value.trim(),
          qualifications: root.querySelector('#jjQual').value.trim(),
          skills: root.querySelector('#jjSkills').value.trim(),
          education: root.querySelector('#jjEdu').value.trim(),
          experience: root.querySelector('#jjExp').value.trim(),
          contactInfo: root.querySelector('#jjContact').value.trim(),
          instructions: root.querySelector('#jjInstr').value.trim(),
          urgent: root.querySelector('#jjUrgent').checked
        };
        const featEl = root.querySelector('#jjFeatured');
        if (featEl) body.featured = featEl.checked;
        if (uploadedJobImg !== undefined) body.image = uploadedJobImg;
        return body;
      };

      const submitJob = async mode => {
        const subBtn = jobForm.querySelector('button[type="submit"]');
        const draftBtn = root.querySelector('#jjDraftBtn');
        if (subBtn && subBtn.disabled) return;
        if (subBtn) subBtn.disabled = true;
        if (draftBtn) draftBtn.disabled = true;
        try {
          const prevJob = jobForm.dataset.editId ? data.jobs.find(j => j.id === jobForm.dataset.editId) : null;
          const out = await api('/employer/listings', { method: 'POST', requireAuth: true, body: collectJob(mode) });
          if (mode === 'draft') {
            say('Draft saved.');
          } else if (out.job && out.job.status === 'published' && (!prevJob || prevJob.status !== 'published')) {
            say('Job published immediately! It is now live on the portal.');
          } else if (out.feeRecord) {
            say(`Job submitted! Listing reference: ${out.feeRecord.referenceId} (${statusLabel(out.feeRecord.status)}).`);
          } else {
            say('Job listing updated.');
          }
          go('#/jobs/employer/posts');
        } catch (err) {
          if (subBtn) subBtn.disabled = false;
          if (draftBtn) draftBtn.disabled = false;
          say(err.message);
        }
      };

      jobForm.addEventListener('submit', e => { e.preventDefault(); submitJob('submit'); });
      root.querySelector('#jjDraftBtn')?.addEventListener('click', () => submitJob('draft'));
      root.querySelector('#jjPreviewBtn')?.addEventListener('click', () => {
        const p = collectJob('submit');
        openModal(`
          <h2 style="margin-top:0">Job Post Preview</h2>
          <div class="jb-tags" style="margin-bottom:8px">
            ${p.urgent ? '<span class="jb-badge urgent">Urgent Hiring</span>' : ''}
            <span class="jb-badge">${safeEsc(typeLabel(p.employmentType))}</span>
            <span class="jb-badge">${safeEsc(setupLabel(p.workSetup))}</span>
          </div>
          <h3 style="margin:0 0 4px">${safeEsc(p.title || '(Untitled job)')}</h3>
          <div class="jb-hint">${safeEsc(p.companyName)} · ${safeEsc([p.barangay, p.municipality, p.province].filter(Boolean).join(', '))} · Closes ${safeEsc(fmtDate(p.deadline))}</div>
          <p class="jb-prose" style="margin-top:12px"><strong>Description:</strong>\n${safeEsc(p.description)}</p>
          <p class="jb-prose"><strong>Responsibilities:</strong>\n${safeEsc(p.responsibilities)}</p>
          <p class="jb-prose"><strong>Qualifications:</strong>\n${safeEsc(p.qualifications)}</p>
          <p class="jb-hint"><strong>Skills:</strong> ${safeEsc(p.skills)}</p>
          <p class="jb-hint"><strong>Contact:</strong> ${safeEsc(p.contactInfo)}</p>
          <div class="split-actions" style="margin-top:14px">
            <button class="btn" id="jjPvSubmit">${ownerAdmin ? 'Publish Immediately' : 'Submit for Review'}</button>
            <button class="btn line" id="jjPvClose">Back to Edit</button>
          </div>
        `);
        document.getElementById('jjPvClose')?.addEventListener('click', closeModal);
        document.getElementById('jjPvSubmit')?.addEventListener('click', () => { closeModal(); submitJob('submit'); });
      });
    }

    // Bind post filters & close/reopen
    root.querySelector('#jbEmpPostFilter')?.addEventListener('change', e => {
      const v = e.target.value;
      go('#/jobs/employer/posts' + (v === 'all' ? '' : '?status=' + encodeURIComponent(v)));
    });
    root.querySelectorAll('[data-job-act]').forEach(btn => {
      btn.addEventListener('click', async () => {
        try {
          await api('/employer/listings/' + encodeURIComponent(btn.dataset.id) + '/status', {
            method: 'POST', requireAuth: true, body: { action: btn.dataset.jobAct }
          });
          say(btn.dataset.jobAct === 'close' ? 'Listing closed.' : 'Listing reopened.');
          mountEmployer(root, seq, 'posts', params);
        } catch (err) { say(err.message); }
      });
    });

    // Bind applicant filters, CV view, and status modal
    const navApps = () => {
      const qs = new URLSearchParams();
      const jv = root.querySelector('#jaJobF')?.value;
      const sv = root.querySelector('#jaStF')?.value;
      if (jv && jv !== 'all') qs.set('job', jv);
      if (sv && sv !== 'all') qs.set('status', sv);
      go('#/jobs/employer/applicants' + (qs.toString() ? '?' + qs.toString() : ''));
    };
    root.querySelector('#jaJobF')?.addEventListener('change', navApps);
    root.querySelector('#jaStF')?.addEventListener('change', navApps);
    root.querySelectorAll('[data-open-cv]').forEach(btn => {
      btn.addEventListener('click', () => openPrivateCv(btn.dataset.openCv, btn.dataset.cvName, false));
    });
    root.querySelectorAll('[data-manage-app]').forEach(btn => {
      btn.addEventListener('click', () => {
        const app = data.applications.find(x => x.id === btn.dataset.manageApp);
        if (!app) return;
        const sp = app.seekerProfile;
        openModal(`
          <h2 style="margin-top:0">${safeEsc(app.seekerName)}</h2>
          <p class="jb-hint">${safeEsc(app.jobTitle)} · 📞 ${safeEsc(app.contactNumber)} · 📍 ${safeEsc(app.municipality || '—')}</p>
          ${app.coverMessage ? `<div class="jb-box" style="padding:12px;margin:10px 0"><div class="jb-hint">Cover Message</div><div class="jb-prose">${safeEsc(app.coverMessage)}</div></div>` : ''}
          ${sp ? `<div class="jb-box" style="padding:12px;margin:10px 0">
            <div class="jb-hint"><strong>Profile Summary</strong></div>
            ${sp.summary ? `<p style="margin:4px 0;font-size:13px">${safeEsc(sp.summary)}</p>` : ''}
            ${sp.skills?.length ? `<div class="jb-tags" style="margin-top:6px">${sp.skills.map(s => `<span class="jb-badge">${safeEsc(s)}</span>`).join('')}</div>` : ''}
            ${sp.education ? `<div class="jb-hint" style="margin-top:6px"><strong>Education:</strong> ${safeEsc(sp.education)}</div>` : ''}
            ${sp.experience ? `<div class="jb-hint" style="margin-top:4px"><strong>Experience:</strong> ${safeEsc(sp.experience)}</div>` : ''}
          </div>` : ''}
          <form id="jbAppUpdForm" class="jb-list" style="margin-top:12px">
            <div class="jb-form-grid">
              <div class="jb-field">
                <label for="jauStatus">Application Status</label>
                <select id="jauStatus" ${app.status === 'withdrawn' ? 'disabled' : ''}>
                  ${APP_STATUSES.filter(s => s.id !== 'withdrawn').map(s => `<option value="${s.id}"${s.id === app.status ? ' selected' : ''}>${s.label}</option>`).join('')}
                </select>
              </div>
              <div class="jb-field">
                <label for="jauIntAt">Interview Date &amp; Time</label>
                <input type="datetime-local" id="jauIntAt" value="${safeEsc((app.interviewAt || '').slice(0, 16))}">
              </div>
            </div>
            <div class="jb-field">
              <label for="jauIntLoc">Interview Location / Meeting Link</label>
              <input id="jauIntLoc" maxlength="240" value="${safeEsc(app.interviewLocation || '')}" placeholder="Office address or video call link">
            </div>
            <div class="jb-field">
              <label for="jauIntNotes">Interview Instructions (visible to applicant)</label>
              <input id="jauIntNotes" maxlength="600" value="${safeEsc(app.interviewNotes || '')}" placeholder="What to bring or who to look for">
            </div>
            <div class="jb-field">
              <label for="jauResp">Message to Applicant (visible to applicant)</label>
              <textarea id="jauResp" maxlength="1500">${safeEsc(app.employerResponse || '')}</textarea>
            </div>
            <div class="jb-field">
              <label for="jauPriv">Private Employer Notes (never shown to applicant)</label>
              <textarea id="jauPriv" maxlength="1500">${safeEsc(app.privateNotes || '')}</textarea>
            </div>
            <div class="split-actions">
              <button class="btn" type="submit" ${app.status === 'withdrawn' ? 'disabled' : ''}>Save Update</button>
              <button class="btn line" type="button" id="jauCancel">Close</button>
            </div>
          </form>
        `);
        document.getElementById('jauCancel')?.addEventListener('click', closeModal);
        document.getElementById('jbAppUpdForm')?.addEventListener('submit', async e => {
          e.preventDefault();
          try {
            await api('/employer/applications/' + encodeURIComponent(app.id), {
              method: 'POST',
              requireAuth: true,
              body: {
                status: document.getElementById('jauStatus').value,
                interviewAt: document.getElementById('jauIntAt').value,
                interviewLocation: document.getElementById('jauIntLoc').value.trim(),
                interviewNotes: document.getElementById('jauIntNotes').value.trim(),
                employerResponse: document.getElementById('jauResp').value.trim(),
                privateNotes: document.getElementById('jauPriv').value.trim()
              }
            });
            closeModal();
            say('Applicant updated and notified.');
            mountEmployer(root, seq, 'applicants', params);
          } catch (err) { say(err.message); }
        });
      });
    });

    // Bind credit request
    root.querySelector('#jbCredReqForm')?.addEventListener('submit', async e => {
      e.preventDefault();
      try {
        const out = await api('/credits/request', {
          method: 'POST',
          requireAuth: true,
          body: {
            credits: Number(root.querySelector('#jcrCredits').value),
            note: root.querySelector('#jcrNote').value.trim()
          }
        });
        say(`Credit request logged (${out.request.referenceId}).`);
        mountEmployer(root, seq, 'credits', params);
      } catch (err) { say(err.message); }
    });
  }

  /* ---------- 9–11. JOB SEEKER DASHBOARD (#/jobs/seeker[/*]) ---------- */
  async function mountSeeker(root, seq, sub, params) {
    let data;
    try {
      data = await api('/seeker/dashboard', { requireAuth: true });
    } catch (err) {
      if (seq !== routeRenderSeq) return;
      if (err.status === 401) {
        root.innerHTML = `<div class="wrap jb-shell">${subnavHtml('seeker')}${authGateHtml('Job Seeker Dashboard', 'Sign in to build your free resume profile, bookmark job openings, and track every application status.')}</div>`;
        return bindAuthGate(root);
      }
      root.innerHTML = `<div class="wrap jb-shell">${subnavHtml('seeker')}<div class="jb-empty" style="margin-top:20px"><p>${safeEsc(err.message)}</p></div></div>`;
      return;
    }
    if (seq !== routeRenderSeq) return;

    const section = sub || 'overview';
    const tabs = `
      <div class="jb-admin-tabs" style="margin-top:14px">
        <a href="#/jobs/seeker" class="btn sm ${section === 'overview' ? '' : 'line'}">Overview</a>
        <a href="#/jobs/seeker/profile" class="btn sm ${section === 'profile' ? '' : 'line'}">My Profile &amp; Resume</a>
        <a href="#/jobs/seeker/applications" class="btn sm ${section === 'applications' ? '' : 'line'}">My Applications (${data.applications.length})</a>
      </div>`;

    let bodyHtml = '';
    if (section === 'overview') {
      const c = data.counts;
      bodyHtml = `
        <div class="jb-kpis">
          <div class="jb-kpi"><strong>${c.total}</strong><span>Applications</span></div>
          <div class="jb-kpi"><strong>${c.shortlisted}</strong><span>Shortlisted</span></div>
          <div class="jb-kpi"><strong>${c.interviews}</strong><span>Interviews</span></div>
          <div class="jb-kpi"><strong>${c.accepted}</strong><span>Accepted</span></div>
          <div class="jb-kpi"><strong>${c.saved}</strong><span>Saved Jobs</span></div>
        </div>
        ${!data.profile ? `<div class="jb-fee-banner"><span>Complete your Job Seeker Profile and upload your resume once for faster applying.</span><a class="btn sm" href="#/jobs/seeker/profile">Complete Profile</a></div>` : ''}
        <div class="jb-section-head"><h3>Recent Applications</h3><a class="btn sm line" href="#/jobs/seeker/applications">View all</a></div>
        ${data.applications.length ? `<div class="jb-list">${data.applications.slice(0, 5).map(a => `
          <div class="jb-row-card">
            <div class="jb-row-main">
              <strong>${safeEsc(a.jobTitle)}</strong> ${badgeHtml(a.status)}
              <div class="jb-hint">${safeEsc(a.companyName)} · Applied ${safeEsc(fmtDate(a.createdAt))}${a.interviewAt ? ' · 🗓 ' + safeEsc(fmtDateTime(a.interviewAt)) : ''}</div>
            </div>
            <a class="btn sm line" href="#/jobs/application/${encodeURIComponent(a.id)}">Details</a>
          </div>`).join('')}</div>` : `<div class="jb-empty"><p>You haven't applied to any jobs yet.</p><a class="btn sm" href="#/jobs/browse">Browse Jobs</a></div>`}
        <div class="jb-section-head" style="margin-top:24px"><h3>Saved Jobs (${data.savedJobs.length})</h3></div>
        ${data.savedJobs.length ? `<div class="jb-grid">${data.savedJobs.map(jobCardHtml).join('')}</div>` : `<div class="jb-empty"><p>Save openings you want to revisit later.</p></div>`}`;
    } else if (section === 'profile') {
      const p = data.profile || {};
      bodyHtml = `
        <div class="jb-box">
          <h3>Job Seeker Profile &amp; Private Resume / CV</h3>
          <form id="jbSeekerForm" class="jb-form-grid" style="margin-top:12px">
            <div class="jb-field">
              <label for="jsName">Full Name *</label>
              <input id="jsName" required maxlength="120" value="${safeEsc(p.fullName || data.user.name || '')}">
            </div>
            <div class="jb-field">
              <label for="jsPhone">Contact Number</label>
              <input id="jsPhone" maxlength="40" value="${safeEsc(p.contactNumber || '')}" placeholder="09XX XXX XXXX">
            </div>
            <div class="jb-field">
              <label for="jsTown">Municipality</label>
              <select id="jsTown">${townOptions(p.municipality || 'Boac')}</select>
            </div>
            <div class="jb-field">
              <label for="jsBrgy">Barangay</label>
              <input id="jsBrgy" maxlength="80" value="${safeEsc(p.barangay || '')}">
            </div>
            <div class="jb-field">
              <label for="jsProv">Province</label>
              <input id="jsProv" maxlength="80" value="${safeEsc(p.province || 'Marinduque')}">
            </div>
            <div class="jb-field">
              <label for="jsAddr">Street Address</label>
              <input id="jsAddr" maxlength="220" value="${safeEsc(p.address || '')}">
            </div>
            <div class="jb-field span-2">
              <label for="jsSummary">Professional Summary</label>
              <textarea id="jsSummary" maxlength="1500">${safeEsc(p.summary || '')}</textarea>
            </div>
            <div class="jb-field span-2">
              <label for="jsEdu">Education</label>
              <textarea id="jsEdu" maxlength="2000">${safeEsc(p.education || '')}</textarea>
            </div>
            <div class="jb-field span-2">
              <label for="jsExp">Work Experience</label>
              <textarea id="jsExp" maxlength="2500">${safeEsc(p.experience || '')}</textarea>
            </div>
            <div class="jb-field">
              <label for="jsSkills">Skills (comma-separated)</label>
              <input id="jsSkills" value="${safeEsc(Array.isArray(p.skills) ? p.skills.join(', ') : '')}">
            </div>
            <div class="jb-field">
              <label for="jsCerts">Certifications / Licenses (comma-separated)</label>
              <input id="jsCerts" value="${safeEsc(Array.isArray(p.certifications) ? p.certifications.join(', ') : '')}">
            </div>
            <div class="jb-field">
              <label for="jsPhoto">Profile Photo</label>
              <input type="file" id="jsPhoto" accept="image/jpeg,image/png,image/webp,image/gif">
              <div id="jsPhotoPv" style="margin-top:6px">${logoBox(p.photoUrl, p.fullName || data.user.name || 'JS')}</div>
            </div>
            <div class="jb-field">
              <label for="jsCv">Private Resume / CV (PDF, DOC, DOCX, JPG, PNG · max 10 MB)</label>
              <input type="file" id="jsCv" accept=".pdf,.doc,.docx,image/jpeg,image/png">
              ${p.cvDocId ? `<div class="jb-row-actions" style="margin-top:6px">
                <button type="button" class="btn sm line" id="jsViewCv">View: ${safeEsc(p.cvFileName)}</button>
                <label class="jb-check"><input type="checkbox" id="jsRemoveCv"> Remove</label>
              </div>` : '<span class="jb-hint">Stored privately — shared only with employers you apply to.</span>'}
            </div>
            <div class="span-2">
              <button class="btn" type="submit" id="jsSaveBtn">Save Profile</button>
            </div>
          </form>
        </div>`;
    } else if (section === 'applications') {
      const fSt = params.get('status') || 'all';
      const rows = fSt === 'all' ? data.applications : data.applications.filter(a => a.status === fSt);
      bodyHtml = `
        <div class="jb-section-head">
          <h3>My Applications (${rows.length})</h3>
          <select id="jsAppFilter" style="padding:7px 10px;border-radius:8px;border:1px solid var(--line)">
            <option value="all">All statuses</option>
            ${APP_STATUSES.map(s => `<option value="${s.id}"${fSt === s.id ? ' selected' : ''}>${s.label}</option>`).join('')}
          </select>
        </div>
        ${rows.length ? `<div class="jb-list">${rows.map(a => `
          <div class="jb-row-card">
            <div class="jb-row-main">
              ${badgeHtml(a.status)}
              <strong style="margin-left:6px">${safeEsc(a.jobTitle)}</strong>
              <div class="jb-hint">${safeEsc(a.companyName)} · ${safeEsc(a.jobMunicipality || 'Marinduque')} · Submitted ${safeEsc(fmtDate(a.createdAt))}</div>
              ${a.interviewAt ? `<div class="jb-hint" style="color:#1e40af">🗓 Interview: ${safeEsc(fmtDateTime(a.interviewAt))}</div>` : ''}
            </div>
            <div class="jb-row-actions">
              <a class="btn sm" href="#/jobs/application/${encodeURIComponent(a.id)}">View Details</a>
              ${!['accepted', 'rejected', 'withdrawn'].includes(a.status) ? `<button class="btn sm line" data-withdraw="${safeEsc(a.id)}">Withdraw</button>` : ''}
            </div>
          </div>`).join('')}</div>` : `<div class="jb-empty"><p>No applications found.</p><a class="btn sm" href="#/jobs/browse">Browse Jobs</a></div>`}`;
    }

    root.innerHTML = `
      <div class="wrap jb-shell">
        ${subnavHtml('seeker')}
        <div class="jb-section-head" style="margin-top:16px">
          <div><h2>Job Seeker Dashboard</h2><p>${safeEsc(data.user.email)}</p></div>
          <a class="btn sm" href="#/jobs/browse">Find Jobs</a>
        </div>
        ${tabs}
        ${bodyHtml}
      </div>`;

    bindSaveButtons(root);
    let uploadedPhoto;
    root.querySelector('#jsPhoto')?.addEventListener('change', async e => {
      const f = e.target.files && e.target.files[0];
      if (!f) return;
      try {
        uploadedPhoto = await uploadImageFile(f);
        const pv = root.querySelector('#jsPhotoPv');
        if (pv) pv.innerHTML = logoBox(uploadedPhoto, 'Photo');
        say('Photo uploaded.');
      } catch (err) { say(err.message); }
    });
    root.querySelector('#jsViewCv')?.addEventListener('click', () => {
      if (data.profile?.cvDocId) openPrivateCv(data.profile.cvDocId, data.profile.cvFileName, false);
    });
    root.querySelector('#jbSeekerForm')?.addEventListener('submit', async e => {
      e.preventDefault();
      const btn = root.querySelector('#jsSaveBtn');
      btn.disabled = true;
      try {
        let cvFile;
        const cf = root.querySelector('#jsCv')?.files?.[0];
        if (cf) {
          if (cf.size > 10 * 1024 * 1024) throw new Error('Resume/CV exceeds 10 MB.');
          cvFile = { name: cf.name, mime: cf.type || '', uploadKey: await window.MMUpload.upload(cf, 'job-cv') };
        }
        const payload = {
          fullName: root.querySelector('#jsName').value.trim(),
          contactNumber: root.querySelector('#jsPhone').value.trim(),
          municipality: root.querySelector('#jsTown').value,
          barangay: root.querySelector('#jsBrgy').value.trim(),
          province: root.querySelector('#jsProv').value.trim() || 'Marinduque',
          address: root.querySelector('#jsAddr').value.trim(),
          summary: root.querySelector('#jsSummary').value.trim(),
          education: root.querySelector('#jsEdu').value.trim(),
          experience: root.querySelector('#jsExp').value.trim(),
          skills: root.querySelector('#jsSkills').value.trim(),
          certifications: root.querySelector('#jsCerts').value.trim(),
          removeCv: !!root.querySelector('#jsRemoveCv')?.checked
        };
        if (uploadedPhoto !== undefined) payload.photo = uploadedPhoto;
        if (cvFile) payload.cvFile = cvFile;
        await api('/seeker/profile', { method: 'POST', requireAuth: true, body: payload });
        say('Profile saved!');
        mountSeeker(root, seq, 'profile', params);
      } catch (err) {
        btn.disabled = false;
        say(err.message);
      }
    });
    root.querySelector('#jsAppFilter')?.addEventListener('change', e => {
      const v = e.target.value;
      go('#/jobs/seeker/applications' + (v === 'all' ? '' : '?status=' + encodeURIComponent(v)));
    });
    root.querySelectorAll('[data-withdraw]').forEach(btn => {
      btn.addEventListener('click', async () => {
        try {
          await api('/applications/' + encodeURIComponent(btn.dataset.withdraw) + '/withdraw', { method: 'POST', requireAuth: true });
          say('Application withdrawn.');
          mountSeeker(root, seq, 'applications', params);
        } catch (err) { say(err.message); }
      });
    });
  }

  /* ---------- 12. APPLICATION DETAILS (#/jobs/application/:id) ---------- */
  async function mountApplicationDetail(root, seq, id) {
    let data;
    try {
      data = await api('/applications/' + encodeURIComponent(id), { requireAuth: true });
    } catch (err) {
      if (seq !== routeRenderSeq) return;
      if (err.status === 401) {
        root.innerHTML = `<div class="wrap jb-shell">${subnavHtml('seeker')}${authGateHtml('Application Details', 'Sign in to view this application timeline.')}</div>`;
        return bindAuthGate(root);
      }
      root.innerHTML = `<div class="wrap jb-shell">${subnavHtml('seeker')}<div class="jb-empty" style="margin-top:20px"><h3>Unavailable</h3><p>${safeEsc(err.message)}</p></div></div>`;
      return;
    }
    if (seq !== routeRenderSeq) return;

    const { role, application: a, job, history } = data;
    const steps = ['submitted', 'under_review', 'shortlisted', 'interview_scheduled', 'interview_completed', 'accepted'];
    const curIdx = steps.indexOf(a.status);
    const backHref = role === 'employer' ? '#/jobs/employer/applicants' : '#/jobs/seeker/applications';

    root.innerHTML = `
      <div class="wrap jb-shell">
        ${subnavHtml(role === 'employer' ? 'employer' : 'seeker')}
        <div style="margin-top:14px"><a class="jb-hint" href="${backHref}">← Back to Applications</a></div>
        <div class="jb-box" style="margin-top:12px">
          <div class="jb-row-card" style="border:0;padding:0">
            <div>
              <div class="jb-tags" style="margin-bottom:6px">${badgeHtml(a.status)}</div>
              <h2 style="font-family:'Merriweather',serif;margin:0 0 4px">${safeEsc(a.jobTitle)}</h2>
              <div class="jb-hint">${safeEsc(a.companyName || job?.companyName || '')} · Applicant: <strong>${safeEsc(a.seekerName)}</strong> · 📞 ${safeEsc(a.contactNumber)}</div>
            </div>
            <div class="jb-row-actions">
              ${a.cvDocId ? `<button class="btn sm line" id="jadViewCv">View Attached CV</button>` : ''}
              ${job ? `<a class="btn sm line" href="#/jobs/item/${encodeURIComponent(job.id)}">View Job</a>` : ''}
              ${role === 'seeker' && !['accepted', 'rejected', 'withdrawn'].includes(a.status) ? `<button class="btn sm line" id="jadWithdraw">Withdraw</button>` : ''}
            </div>
          </div>

          ${curIdx >= 0 ? `
            <div class="jb-steps">
              ${steps.map((st, idx) => `<div class="jb-step ${idx < curIdx ? 'done' : (idx === curIdx ? 'current' : '')}">${safeEsc(statusLabel(st))}</div>`).join('')}
            </div>` : ''}

          ${a.interviewAt ? `
            <div class="jb-interview-box">
              <strong>🗓 Scheduled Interview</strong>
              <div style="margin-top:4px">${safeEsc(fmtDateTime(a.interviewAt))}</div>
              ${a.interviewLocation ? `<div><strong>Location / Link:</strong> ${safeEsc(a.interviewLocation)}</div>` : ''}
              ${a.interviewNotes ? `<div class="jb-hint" style="margin-top:4px">${safeEsc(a.interviewNotes)}</div>` : ''}
            </div>` : ''}

          ${a.employerResponse ? `
            <div style="margin-top:16px">
              <h3>Employer Response</h3>
              <div class="jb-prose">${safeEsc(a.employerResponse)}</div>
            </div>` : ''}

          ${role !== 'seeker' && a.privateNotes ? `
            <div class="jb-fee-banner" style="margin-top:16px">
              <div><strong>Private Employer Notes (hidden from applicant):</strong><div class="jb-prose">${safeEsc(a.privateNotes)}</div></div>
            </div>` : ''}

          ${a.coverMessage ? `
            <div style="margin-top:16px">
              <h3>Cover Message</h3>
              <div class="jb-prose">${safeEsc(a.coverMessage)}</div>
            </div>` : ''}

          <h3 style="margin-top:20px">Application Timeline</h3>
          <div class="jb-timeline">
            ${(history || []).map(h => `
              <div class="jb-tl-item">
                <div>${badgeHtml(h.toStatus)} <span class="jb-hint" style="margin-left:6px">${safeEsc(fmtDateTime(h.createdAt))}</span></div>
                ${h.note ? `<div style="font-size:13.5px;margin-top:3px">${safeEsc(h.note)}</div>` : ''}
              </div>`).join('')}
          </div>
        </div>
      </div>`;

    root.querySelector('#jadViewCv')?.addEventListener('click', () => openPrivateCv(a.cvDocId, a.cvFileName, false));
    root.querySelector('#jadWithdraw')?.addEventListener('click', async () => {
      try {
        await api('/applications/' + encodeURIComponent(a.id) + '/withdraw', { method: 'POST', requireAuth: true });
        say('Application withdrawn.');
        mountApplicationDetail(root, seq, id);
      } catch (err) { say(err.message); }
    });
  }

  /* ---------- 13–15. ADVERTISEMENTS (BROWSE, POST, DETAIL, MY ADS) ---------- */
  async function mountBrowseAds(root, seq, params) {
    const q = params.get('q') || '';
    const cat = params.get('cat') || 'all';
    const town = params.get('town') || 'all';
    const page = Math.max(1, parseInt(params.get('page') || '1', 10) || 1);
    const qs = new URLSearchParams();
    if (q) qs.set('q', q);
    if (cat !== 'all') qs.set('cat', cat);
    if (town !== 'all') qs.set('town', town);
    qs.set('page', String(page));

    let data;
    try { data = await api('/ads?' + qs.toString()); }
    catch (err) { data = { items: [], total: 0, page: 1, totalPages: 1, categories: FALLBACK_AD_CATS }; }
    if (seq !== routeRenderSeq) return;

    const cats = data.categories || FALLBACK_AD_CATS;
    root.innerHTML = `
      <div class="wrap jb-shell">
        ${subnavHtml('ads')}
        <div class="jb-section-head" style="margin-top:16px">
          <div><h2>Advertisements &amp; Classifieds</h2><p>${data.total} approved local post${data.total === 1 ? '' : 's'}.</p></div>
          <a class="btn sm sun" href="#/jobs/post-ad">Post an Advertisement</a>
        </div>
        <form class="jb-filters" id="jbAdFilterForm">
          <div class="jb-field"><label for="jafQ">Keyword</label><input type="search" id="jafQ" value="${safeEsc(q)}" placeholder="Promo, event, training..."></div>
          <div class="jb-field"><label for="jafCat">Category</label>
            <select id="jafCat"><option value="all">All categories</option>
              ${cats.map(c => `<option value="${safeEsc(c.id)}"${c.id === cat ? ' selected' : ''}>${safeEsc(c.ico || '')} ${safeEsc(c.name)}</option>`).join('')}
            </select>
          </div>
          <div class="jb-field"><label for="jafTown">Municipality</label><select id="jafTown">${townOptions(town, 'All municipalities')}</select></div>
          <div class="jb-row-actions"><button class="btn sm" type="submit">Filter</button><a class="btn sm line" href="#/jobs/ads">Reset</a></div>
        </form>
        ${data.items.length
          ? `<div class="jb-grid">${data.items.map(adCardHtml).join('')}</div>`
          : `<div class="jb-empty"><h3>No advertisements match your filter</h3><p>Share an announcement, promo, or event with Marinduque.</p><a class="btn sm sun" href="#/jobs/post-ad">Post an Advertisement</a></div>`}
        ${data.totalPages > 1 ? `
          <div class="jb-pager">
            <button class="btn sm line" id="jaPrev" ${data.page <= 1 ? 'disabled' : ''}>Previous</button>
            <span class="jb-hint">Page ${data.page} of ${data.totalPages}</span>
            <button class="btn sm line" id="jaNext" ${data.page >= data.totalPages ? 'disabled' : ''}>Next</button>
          </div>` : ''}
      </div>`;

    const nav = p => {
      const next = new URLSearchParams();
      const qv = root.querySelector('#jafQ').value.trim();
      const cv = root.querySelector('#jafCat').value;
      const tv = root.querySelector('#jafTown').value;
      if (qv) next.set('q', qv);
      if (cv !== 'all') next.set('cat', cv);
      if (tv !== 'all') next.set('town', tv);
      if (p > 1) next.set('page', String(p));
      go('#/jobs/ads' + (next.toString() ? '?' + next.toString() : ''));
    };
    root.querySelector('#jbAdFilterForm')?.addEventListener('submit', e => { e.preventDefault(); nav(1); });
    root.querySelector('#jafCat')?.addEventListener('change', () => nav(1));
    root.querySelector('#jafTown')?.addEventListener('change', () => nav(1));
    root.querySelector('#jaPrev')?.addEventListener('click', () => nav(data.page - 1));
    root.querySelector('#jaNext')?.addEventListener('click', () => nav(data.page + 1));
  }

  async function mountPostAd(root, seq, params) {
    let data;
    try { data = await api('/my-ads', { requireAuth: true }); }
    catch (err) {
      if (seq !== routeRenderSeq) return;
      if (err.status === 401) {
        root.innerHTML = `<div class="wrap jb-shell">${subnavHtml('ads')}${authGateHtml('Post an Advertisement', 'Sign in to publish announcements, business promotions, events, or training notices for ₱10 per post.')}</div>`;
        return bindAuthGate(root);
      }
      root.innerHTML = `<div class="wrap jb-shell">${subnavHtml('ads')}<div class="jb-empty" style="margin-top:20px"><p>${safeEsc(err.message)}</p></div></div>`;
      return;
    }
    if (seq !== routeRenderSeq) return;

    const ownerAdmin = !!(data.user && data.user.isAdmin) || (typeof isAdmin === 'function' && isAdmin());
    const editId = params.get('edit') || '';
    const editing = editId ? data.ads.find(a => a.id === editId) : null;
    const fee = Number(data.listingFeePhp ?? 10);
    const g = editing || {
      businessName: data.employer?.companyName || (ownerAdmin ? 'MorionMarket Official' : (data.user.name || '')),
      municipality: data.employer?.municipality || 'Boac',
      barangay: data.employer?.barangay || '',
      province: data.employer?.province || 'Marinduque',
      location: data.employer?.address || '',
      contactInfo: data.employer?.contactNumber || (ownerAdmin ? (data.user?.email || '') : ''),
      durationDays: 30,
      images: []
    };
    const images = Array.isArray(g.images) ? g.images.slice(0, 6) : [];

    root.innerHTML = `
      <div class="wrap jb-shell">
        ${subnavHtml('my-ads')}
        <div class="jb-fee-banner" style="margin-top:16px">
          <div>
            <strong>${editing
              ? 'Editing advertisement — ₱0 extra fee'
              : (ownerAdmin ? 'Admin Publishing — Published immediately (₱0 fee, no approval required)' : `Official listing rate: ₱${safeEsc(fee)} per new advertisement`)}</strong>
            <div class="jb-hint">${ownerAdmin && !editing
              ? 'Signed in as administrator. Your advertisement or announcement goes live right away with the listing fee waived.'
              : (data.credits.available >= 1 && !editing
                ? `You have ${data.credits.available} post credit(s) available — 1 credit will be reserved on submit.`
                : 'All advertisements are reviewed by an administrator prior to publication. No external payment checkout is required.')}</div>
          </div>
        </div>
        <div class="jb-box">
          <h3>${editing ? 'Edit Advertisement' : 'Post an Advertisement or Announcement'}</h3>
          <form id="jbAdForm" class="jb-form-grid" style="margin-top:12px" data-edit-id="${safeEsc(editing ? editing.id : '')}" data-sub-key="${safeEsc(newSubKey('ad'))}">
            <div class="jb-field">
              <label for="jaTitle">Post Title *</label>
              <input id="jaTitle" required maxlength="120" value="${safeEsc(g.title || '')}" placeholder="e.g., Grand Opening Promo or Free TESDA Workshop">
            </div>
            <div class="jb-field">
              <label for="jaCat">Category *</label>
              <select id="jaCat" required>
                ${(data.adCategories || FALLBACK_AD_CATS).map(c => `<option value="${safeEsc(c.id)}"${c.id === g.categoryId ? ' selected' : ''}>${safeEsc(c.ico || '')} ${safeEsc(c.name)}</option>`).join('')}
              </select>
            </div>
            <div class="jb-field">
              <label for="jaBiz">Business / Organization Name ${ownerAdmin ? '(optional)' : '*'}</label>
              <input id="jaBiz" ${ownerAdmin ? '' : 'required '}maxlength="120" value="${safeEsc(g.businessName || '')}">
            </div>
            <div class="jb-field">
              <label for="jaDur">Display Duration</label>
              <select id="jaDur">
                ${AD_DURATIONS.map(d => `<option value="${d}"${Number(g.durationDays) === d ? ' selected' : ''}>${d} days</option>`).join('')}
              </select>
            </div>
            <div class="jb-field">
              <label for="jaTown">Municipality *</label>
              <select id="jaTown" required>${townOptions(g.municipality || 'Boac')}</select>
            </div>
            <div class="jb-field">
              <label for="jaBrgy">Barangay</label>
              <input id="jaBrgy" maxlength="80" value="${safeEsc(g.barangay || '')}">
            </div>
            <div class="jb-field">
              <label for="jaProv">Province</label>
              <input id="jaProv" maxlength="80" value="${safeEsc(g.province || 'Marinduque')}">
            </div>
            <div class="jb-field">
              <label for="jaLoc">Venue / Address ${ownerAdmin ? '(optional)' : '*'}</label>
              <input id="jaLoc" ${ownerAdmin ? '' : 'required '}maxlength="220" value="${safeEsc(g.location || '')}">
            </div>
            <div class="jb-field">
              <label for="jaContact">Contact Information ${ownerAdmin ? '(optional)' : '*'}</label>
              <input id="jaContact" ${ownerAdmin ? '' : 'required '}maxlength="220" value="${safeEsc(g.contactInfo || '')}">
            </div>
            <div class="jb-field">
              <label for="jaLink">External Link (optional, https://...)</label>
              <input type="url" id="jaLink" maxlength="400" value="${safeEsc(g.externalUrl || '')}" placeholder="https://...">
            </div>
            <div class="jb-field span-2">
              <label for="jaDesc">Full Description * (${ownerAdmin ? 'min 5 chars' : 'min 20 chars'})</label>
              <textarea id="jaDesc" required minlength="${ownerAdmin ? 5 : 20}" maxlength="3500">${safeEsc(g.description || '')}</textarea>
            </div>
            <div class="jb-field span-2">
              <label for="jaImgs">Photos / Flyers (up to 6 images)</label>
              <input type="file" id="jaImgs" accept="image/jpeg,image/png,image/webp,image/gif" multiple>
              <div class="jb-gallery" id="jaImgGrid"></div>
            </div>
            ${ownerAdmin ? `<div class="jb-field span-2"><label class="jb-check"><input type="checkbox" id="jaFeatured"${g.featured ? ' checked' : ''}> Feature on Homepage</label></div>` : ''}
            <div class="span-2 split-actions">
              <button class="btn sun" type="submit">${editing && editing.status === 'published'
                ? 'Save Changes (Free)'
                : (ownerAdmin ? 'Publish Immediately (₱0 · Admin)' : `Submit for Review${editing && editing.feeRecordId ? '' : ` (₱${fee})`}`)}</button>
              <button class="btn line" type="button" id="jaDraftBtn">Save as Draft</button>
              <button class="btn line" type="button" id="jaPreviewBtn">Preview</button>
            </div>
          </form>
        </div>
      </div>`;

    const paintImgs = () => {
      const grid = root.querySelector('#jaImgGrid');
      if (!grid) return;
      grid.innerHTML = images.map((u, i) => `
        <div class="jb-thumb">
          <img src="${safeEsc(safeUrl(u))}" alt="Ad photo ${i + 1}">
          <button type="button" data-rm-img="${i}" aria-label="Remove image">×</button>
        </div>`).join('');
      grid.querySelectorAll('[data-rm-img]').forEach(b => {
        b.addEventListener('click', () => { images.splice(Number(b.dataset.rmImg), 1); paintImgs(); });
      });
    };
    paintImgs();

    root.querySelector('#jaImgs')?.addEventListener('change', async e => {
      const files = Array.from(e.target.files || []);
      for (const f of files) {
        if (images.length >= 6) { say('Maximum of 6 images allowed.'); break; }
        try {
          const url = await uploadImageFile(f);
          images.push(url);
          paintImgs();
        } catch (err) { say(err.message); }
      }
      e.target.value = '';
    });

    const form = root.querySelector('#jbAdForm');
    const collectAd = mode => {
      const body = {
        id: form.dataset.editId || undefined,
        mode,
        submissionKey: form.dataset.subKey,
        title: root.querySelector('#jaTitle').value.trim(),
        categoryId: root.querySelector('#jaCat').value,
        businessName: root.querySelector('#jaBiz').value.trim(),
        durationDays: Number(root.querySelector('#jaDur').value) || 30,
        municipality: root.querySelector('#jaTown').value,
        barangay: root.querySelector('#jaBrgy').value.trim(),
        province: root.querySelector('#jaProv').value.trim() || 'Marinduque',
        location: root.querySelector('#jaLoc').value.trim(),
        contactInfo: root.querySelector('#jaContact').value.trim(),
        externalUrl: root.querySelector('#jaLink').value.trim(),
        description: root.querySelector('#jaDesc').value.trim(),
        images
      };
      const featEl = root.querySelector('#jaFeatured');
      if (featEl) body.featured = featEl.checked;
      return body;
    };
    const submitAd = async mode => {
      const subBtn = form?.querySelector('button[type="submit"]');
      const draftBtn = root.querySelector('#jaDraftBtn');
      if (subBtn && subBtn.disabled) return;
      if (subBtn) subBtn.disabled = true;
      if (draftBtn) draftBtn.disabled = true;
      try {
        const out = await api('/my-ads', { method: 'POST', requireAuth: true, body: collectAd(mode) });
        if (mode === 'draft') say('Advertisement draft saved.');
        else if (out.ad && out.ad.status === 'published' && (!editing || editing.status !== 'published')) say('Advertisement published immediately! It is now live on the portal.');
        else if (out.feeRecord) say(`Advertisement submitted! Ref: ${out.feeRecord.referenceId}.`);
        else say('Advertisement updated.');
        go('#/jobs/my-ads');
      } catch (err) {
        if (subBtn) subBtn.disabled = false;
        if (draftBtn) draftBtn.disabled = false;
        say(err.message);
      }
    };
    form?.addEventListener('submit', e => { e.preventDefault(); submitAd('submit'); });
    root.querySelector('#jaDraftBtn')?.addEventListener('click', () => submitAd('draft'));
    root.querySelector('#jaPreviewBtn')?.addEventListener('click', () => {
      const p = collectAd('submit');
      openModal(`
        <h2 style="margin-top:0">Advertisement Preview</h2>
        ${images.length ? `<div class="jb-card-banner" style="margin-bottom:12px"><img src="${safeEsc(safeUrl(images[0]))}" alt="Preview"></div>` : ''}
        <h3 style="margin:0 0 4px">${safeEsc(p.title || '(Untitled)')}</h3>
        <div class="jb-hint">${safeEsc(p.businessName)} · ${safeEsc([p.location, p.municipality, p.province].filter(Boolean).join(', '))} · ${p.durationDays} days</div>
        <div class="jb-prose" style="margin-top:12px">${safeEsc(p.description)}</div>
        <p class="jb-hint" style="margin-top:10px">Contact: ${safeEsc(p.contactInfo)}</p>
        <div class="split-actions" style="margin-top:14px">
          <button class="btn sun" id="jaPvSub">${ownerAdmin ? 'Publish Immediately' : 'Submit for Review'}</button>
          <button class="btn line" id="jaPvCls">Back to Edit</button>
        </div>
      `);
      document.getElementById('jaPvCls')?.addEventListener('click', closeModal);
      document.getElementById('jaPvSub')?.addEventListener('click', () => { closeModal(); submitAd('submit'); });
    });
  }

  async function mountAdDetail(root, seq, id) {
    let data;
    try { data = await api('/ads/' + encodeURIComponent(id)); }
    catch (err) {
      if (seq !== routeRenderSeq) return;
      root.innerHTML = `<div class="wrap jb-shell">${subnavHtml('ads')}<div class="jb-empty" style="margin-top:20px"><h3>Advertisement unavailable</h3><p>${safeEsc(err.message)}</p><a class="btn sm" href="#/jobs/ads">Back to Ads</a></div></div>`;
      return;
    }
    if (seq !== routeRenderSeq) return;
    const { ad, employer, isOwner, feeRecord } = data;
    const imgs = (ad.images || []).map(safeUrl).filter(Boolean);
    const ext = safeUrl(ad.externalUrl);

    root.innerHTML = `
      <div class="wrap jb-shell">
        ${subnavHtml('ads')}
        <div style="margin-top:14px"><a class="jb-hint" href="#/jobs/ads">← Back to Advertisements</a></div>
        ${isOwner && feeRecord ? `
          <div class="jb-fee-banner" style="margin-top:12px">
            <div>${badgeHtml(ad.status)} ${badgeHtml(feeRecord.status)} · Ref <code>${safeEsc(feeRecord.referenceId)}</code> (₱${safeEsc(feeRecord.amountPhp)})</div>
            <a class="btn sm line" href="#/jobs/post-ad?edit=${encodeURIComponent(ad.id)}">Edit Ad (Free)</a>
          </div>` : ''}
        <div class="jb-detail">
          <div class="jb-box">
            <div class="jb-tags" style="margin-bottom:8px">
              ${badgeHtml(ad.status)}
              ${ad.featured ? '<span class="jb-badge featured">★ Featured</span>' : ''}
              <span class="jb-badge">${safeEsc(ad.categoryIco || '📢')} ${safeEsc(ad.categoryName)}</span>
            </div>
            <h1 style="font-family:'Merriweather',serif;font-size:24px;margin:0 0 8px">${safeEsc(ad.title)}</h1>
            <div class="jb-hint" style="margin-bottom:14px">${safeEsc(ad.businessName)} · 📍 ${safeEsc([ad.location, ad.barangay, ad.municipality, ad.province].filter(Boolean).join(', '))}</div>
            ${imgs.length ? `
              <div class="jb-card-banner"><img id="jbAdMainImg" src="${safeEsc(imgs[0])}" alt="${safeEsc(ad.title)}"></div>
              ${imgs.length > 1 ? `<div class="jb-gallery">${imgs.map((u, i) => `<div class="jb-thumb" style="cursor:pointer" data-ad-thumb="${safeEsc(u)}"><img src="${safeEsc(u)}" alt="Photo ${i + 1}"></div>`).join('')}</div>` : ''}
            ` : ''}
            <div class="jb-prose" style="margin-top:16px">${safeEsc(ad.description)}</div>
          </div>
          <aside class="jb-detail-side">
            <div class="jb-box">
              <h3>Contact &amp; Details</h3>
              <p style="margin:0 0 8px"><strong>${safeEsc(ad.businessName)}</strong>${ad.employerVerified ? ' <span class="jb-verified">✓ Verified</span>' : ''}</p>
              <p class="jb-hint">📞 ${safeEsc(ad.contactInfo)}</p>
              <p class="jb-hint">📍 ${safeEsc([ad.location, ad.municipality, ad.province].filter(Boolean).join(', '))}</p>
              <p class="jb-hint">⏱ Duration: ${ad.durationDays} days${ad.expiresAt ? ' · Expires ' + safeEsc(fmtDate(ad.expiresAt)) : ''}</p>
              <p class="jb-hint">👁 ${Number(ad.views) || 0} views</p>
              ${ext ? `<a class="btn sm" style="width:100%;text-align:center;margin-top:10px" href="${safeEsc(ext)}" target="_blank" rel="noopener noreferrer">Open External Link</a>` : ''}
              ${employer ? `<a class="btn sm line" style="width:100%;text-align:center;margin-top:8px" href="#/jobs/employer/${encodeURIComponent(employer.id)}">View Organization</a>` : ''}
              <button class="btn sm line" style="width:100%;margin-top:8px" id="jbAdReport">Report Post</button>
            </div>
          </aside>
        </div>
      </div>`;

    root.querySelectorAll('[data-ad-thumb]').forEach(el => {
      el.addEventListener('click', () => {
        const main = root.querySelector('#jbAdMainImg');
        if (main) main.src = el.dataset.adThumb;
      });
    });
    root.querySelector('#jbAdReport')?.addEventListener('click', () => openReportModal('ad', ad.id, ad.title));
  }

  async function mountMyAds(root, seq) {
    let data;
    try { data = await api('/my-ads', { requireAuth: true }); }
    catch (err) {
      if (seq !== routeRenderSeq) return;
      if (err.status === 401) {
        root.innerHTML = `<div class="wrap jb-shell">${subnavHtml('my-ads')}${authGateHtml('My Advertisements', 'Sign in to view and manage the advertisements you have posted.')}</div>`;
        return bindAuthGate(root);
      }
      root.innerHTML = `<div class="wrap jb-shell">${subnavHtml('my-ads')}<div class="jb-empty" style="margin-top:20px"><p>${safeEsc(err.message)}</p></div></div>`;
      return;
    }
    if (seq !== routeRenderSeq) return;

    const ownerAdminAds = !!(data.user && data.user.isAdmin) || (typeof isAdmin === 'function' && isAdmin());
    root.innerHTML = `
      <div class="wrap jb-shell">
        ${subnavHtml('my-ads')}
        <div class="jb-section-head" style="margin-top:16px">
          <div><h2>My Advertisements (${data.ads.length})</h2><p>${ownerAdminAds ? '<strong>Admin Unlimited Mode (∞)</strong> · ₱0 / post · Published immediately' : `Post credits available: <strong>${data.credits.available}</strong> · Listing rate: ₱${safeEsc(data.listingFeePhp)} / post`}</p></div>
          <a class="btn sm sun" href="#/jobs/post-ad">+ Post an Advertisement</a>
        </div>
        ${data.ads.length ? `<div class="jb-list">${data.ads.map(a => `
          <div class="jb-row-card">
            <div class="jb-row-main">
              <div class="jb-tags" style="margin-bottom:5px">${badgeHtml(a.status)} ${badgeHtml(a.feeStatus)} <span class="jb-badge">${safeEsc(a.categoryIco || '📢')} ${safeEsc(a.categoryName)}</span></div>
              <strong><a href="#/jobs/ad/${encodeURIComponent(a.id)}">${safeEsc(a.title)}</a></strong>
              <div class="jb-hint">${safeEsc(a.municipality)} · ${a.durationDays} days · ${a.views} views${a.expiresAt ? ' · Expires ' + safeEsc(fmtDate(a.expiresAt)) : ''}</div>
              ${a.reviewReason ? `<div class="jb-hint" style="color:#991b1b;margin-top:4px">Admin note: ${safeEsc(a.reviewReason)}</div>` : ''}
            </div>
            <div class="jb-row-actions">
              <a class="btn sm line" href="#/jobs/post-ad?edit=${encodeURIComponent(a.id)}">Edit</a>
              <a class="btn sm" href="#/jobs/ad/${encodeURIComponent(a.id)}">View</a>
            </div>
          </div>`).join('')}</div>` : `<div class="jb-empty"><h3>No advertisements yet</h3><p>Publish announcements, promos, or events for only ₱${safeEsc(data.listingFeePhp)} per post.</p><a class="btn sun" href="#/jobs/post-ad">Post an Advertisement</a></div>`}
      </div>`;
  }

  /* ---------- ROUTE DISPATCHER ---------- */
  function renderRoute(path, params) {
    const seq = ++routeRenderSeq;
    const parts = String(path || '').split('/').filter(Boolean);
    const sub1 = (parts[1] || '').toLowerCase();
    const sub2 = parts[2] || '';
    const sp = params instanceof URLSearchParams ? params : new URLSearchParams(params || '');

    const decSeg = v => {
      const s = String(v == null ? '' : v);
      try { return decodeURIComponent(s); } catch (e) { return s; }
    };

    queueMicrotask(() => {
      const root = document.getElementById('jbRoot');
      if (!root || seq !== routeRenderSeq) return;
      if (!sub1) return mountHome(root, seq, sp);
      if (sub1 === 'browse' || sub1 === 'search') return mountBrowseJobs(root, seq, sp);
      if ((sub1 === 'item' || sub1 === 'view') && sub2) return mountJobDetail(root, seq, decSeg(sub2));
      if (sub1 === 'employer') {
        const low2 = sub2.toLowerCase();
        if (!sub2 || ['overview', 'new', 'posts', 'applicants', 'profile', 'credits'].includes(low2)) {
          return mountEmployer(root, seq, low2 || 'overview', sp);
        }
        return mountPublicEmployer(root, seq, decSeg(sub2));
      }
      if (sub1 === 'seeker') {
        return mountSeeker(root, seq, (sub2 || 'overview').toLowerCase(), sp);
      }
      if (sub1 === 'application' && sub2) return mountApplicationDetail(root, seq, decSeg(sub2));
      if (sub1 === 'ads') return mountBrowseAds(root, seq, sp);
      if (sub1 === 'post-ad') return mountPostAd(root, seq, sp);
      if (sub1 === 'ad' && sub2) return mountAdDetail(root, seq, decSeg(sub2));
      if (sub1 === 'my-ads') return mountMyAds(root, seq);
      return mountHome(root, seq, sp);
    });

    return `<div id="jbRoot"><div class="wrap jb-shell"><div class="jb-empty" style="margin-top:28px"><p>Loading Post &amp; Jobs Portal...</p></div></div></div>`;
  }

  function renderAdminSection() {
    if (window.MMJobsAdmin && typeof window.MMJobsAdmin.render === 'function') {
      return window.MMJobsAdmin.render();
    }
    return '<div class="panel">Post &amp; Jobs admin module is loading. Please refresh.</div>';
  }

  return {
    renderRoute,
    renderAdminSection,
    _shared: { api, safeEsc, safeUrl, say, fmtDate, fmtDateTime, statusLabel, badgeHtml, openPrivateCv, AD_DURATIONS, TOWNS, EMP_TYPES, WORK_SETUPS, townOptions, uploadImageFile, newSubKey, defaultDeadline }
  };
})();
