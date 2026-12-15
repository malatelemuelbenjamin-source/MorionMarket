// MorionMarket — PWA install prompt, offline status, #/app download center & Admin APK Auto-Builder/Uploader.
(function () {
  let deferredPrompt = null;
  let apkInfo = null;
  let apkLoaded = false;
  let apkLoading = false;
  let uploading = false;

  let activeBuildJobId = '';
  let buildPollingTimer = null;
  let buildStatusText = '';
  let buildLogs = [];
  let buildBusy = false;

  const DEFAULT_SHARED_URL = 'https://ais-pre-7x6vu2mflmlsfaeihg22c7-268239919586.asia-northeast1.run.app';
  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream;

  function isStandalone() {
    return (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches)
      || window.navigator.standalone === true;
  }

  function escHtml(v) {
    if (typeof esc === 'function') return esc(v);
    return String(v == null ? '' : v)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatSize(bytes) {
    const b = Number(bytes) || 0;
    if (!b) return '0 B';
    if (b < 1024) return b + ' B';
    if (b < 1024 * 1024) return (b / 1024).toFixed(1) + ' KB';
    return (b / (1024 * 1024)).toFixed(2) + ' MB';
  }

  function readTokenFallback() {
    if (typeof MMDigital === 'object' && typeof MMDigital.getToken === 'function') {
      const t = MMDigital.getToken();
      if (t) return t;
    }
    try {
      const s = sessionStorage.getItem('mm_dig_sess_tok') || localStorage.getItem('mm_dig_sess_tok');
      if (s) return s;
    } catch (e) { /* ignore */ }
    return '';
  }

  function readSupabaseJwtSync() {
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i) || '';
        if (/^sb-[a-z0-9]+-auth-token$/i.test(k)) {
          const parsed = JSON.parse(localStorage.getItem(k) || '{}');
          const tok = (parsed && typeof parsed.access_token === 'string' && parsed.access_token)
            || (parsed && parsed.currentSession && typeof parsed.currentSession.access_token === 'string' && parsed.currentSession.access_token)
            || '';
          if (tok && tok.split('.').length === 3) return tok;
        }
      }
    } catch (e) { /* ignore */ }
    return '';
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

  async function buildAuthHeaders(extra) {
    const headers = Object.assign({ 'X-Requested-With': 'MorionMarket' }, extra || {});
    const tok = readTokenFallback();
    if (tok) headers.Authorization = 'Bearer ' + tok;

    let supaJwt = '';
    const db = typeof MMDB === 'object' ? MMDB : (window.MMDB || null);
    if (db && db.client && db.client.auth) {
      try {
        const { data } = await db.client.auth.getSession();
        supaJwt = (data && data.session && data.session.access_token) || '';
      } catch (e) { /* ignore */ }
    }
    if (!supaJwt) supaJwt = readSupabaseJwtSync();
    if (supaJwt) {
      const jwtEmail = decodeJwtEmail(supaJwt);
      const curU = (typeof MMDigital === 'object' && typeof MMDigital.getUser === 'function' && MMDigital.getUser())
        || (typeof currentUser === 'function' ? currentUser() : null);
      const curEmail = String(curU && curU.email || '').trim().toLowerCase();
      if (!tok || !curEmail || !jwtEmail || jwtEmail === curEmail) {
        headers['X-Supabase-Auth'] = supaJwt;
        if (!tok) headers.Authorization = 'Bearer ' + supaJwt;
      }
    }
    return headers;
  }

  async function fetchApkInfo(force) {
    if (apkLoading && !force) return apkInfo;
    apkLoading = true;
    try {
      const res = await fetch('/api/app/apk-info', { cache: 'no-store' });
      if (res.ok) {
        apkInfo = await res.json();
        apkLoaded = true;
      }
    } catch (e) { /* ignore offline */ }
    apkLoading = false;
    updateNavAppButton();
    return apkInfo;
  }

  function updateNavAppButton() {
    const btn = document.getElementById('navAppBtn');
    if (!btn) return;
    if (isStandalone()) {
      btn.textContent = 'App';
      btn.title = 'MorionMarket App options';
    } else if (apkInfo && apkInfo.available) {
      btn.textContent = 'Get APK';
      btn.title = 'Download MorionMarket.apk or install app';
    } else if (deferredPrompt) {
      btn.textContent = 'Install App';
      btn.title = 'Install MorionMarket app';
    } else {
      btn.textContent = 'Get App';
      btn.title = 'Install MorionMarket app on phone or desktop';
    }
  }

  function updateOfflineBanner() {
    const bar = document.getElementById('mmOfflineBar');
    if (!bar) return;
    bar.hidden = navigator.onLine !== false;
  }

  async function triggerNativeInstall() {
    if (!deferredPrompt) return false;
    try {
      deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      deferredPrompt = null;
      updateNavAppButton();
      if (choice && choice.outcome === 'accepted') {
        if (typeof toast === 'function') toast('Installing MorionMarket app…', 'ok');
      }
      refreshActiveViews();
      return true;
    } catch (e) {
      deferredPrompt = null;
      updateNavAppButton();
      return false;
    }
  }

  function refreshActiveViews() {
    const hash = String(location.hash || '');
    if (hash.startsWith('#/app') && typeof render === 'function') {
      render();
    } else if (hash.startsWith('#/admin') && typeof paintAdmin === 'function' && typeof adminTab === 'string' && adminTab === 'app') {
      paintAdmin();
    }
  }

  function defaultBuildUrl() {
    const origin = String(location.origin || '');
    if (origin.includes('ais-dev-')) return DEFAULT_SHARED_URL;
    if (origin.startsWith('https://')) return origin;
    return DEFAULT_SHARED_URL;
  }

  function pwabuilderUrl() {
    const target = defaultBuildUrl();
    return 'https://www.pwabuilder.com/reportcard?site=' + encodeURIComponent(target);
  }

  function viewAppPage() {
    if (!apkLoaded && !apkLoading) {
      fetchApkInfo(true).then(() => {
        if (String(location.hash || '').startsWith('#/app') && typeof render === 'function') render();
      });
    }
    const standalone = isStandalone();
    const hasApk = !!(apkInfo && apkInfo.available);
    const isAdminUser = typeof isAdmin === 'function' && isAdmin();

    return `<section class="block wrap">
      <div class="split mm-app-hero">
        <div class="mm-app-icon-wrap">
          <img src="/icons/pwa-192x192.png" alt="MorionMarket app icon" width="76" height="76" class="mm-app-icon">
        </div>
        <div>
          <span class="kicker">${standalone ? 'Installed App Mode' : 'Mobile & Android App'}</span>
          <h2>MorionMarket Mobile App &amp; APK</h2>
          <p>Use MorionMarket full-screen on Android, iPhone, or desktop — faster loading, offline shell support, and instant access to stores, Digital Products, Services, Jobs, Riders &amp; COM Sakay.</p>
          <div class="split-actions">
            ${hasApk
              ? `<a class="btn ok" href="/downloads/morionmarket.apk" download="MorionMarket.apk">Download MorionMarket.apk (${escHtml(formatSize(apkInfo.sizeBytes))})</a>`
              : ''}
            ${!standalone && deferredPrompt
              ? `<button class="btn sun" type="button" id="mmInstallPromptBtn">Install App Instantly</button>`
              : ''}
            ${standalone
              ? `<span class="badge approved">Installed on this device</span>`
              : ''}
            ${!hasApk && isAdminUser
              ? `<button class="btn sun" type="button" id="mmGoAdminApk">Auto-Build / Upload APK (Admin)</button>`
              : ''}
          </div>
        </div>
      </div>

      <div class="two" style="margin-top:18px">
        <div class="card">
          <h2>1. Install App on Your Phone (Works Right Now)</h2>
          ${standalone ? `
            <p>You are currently using MorionMarket in <b>standalone app mode</b> with home-screen launch and offline shell caching enabled.</p>
          ` : deferredPrompt ? `
            <p>Your device supports instant native installation. Tap the button below to add MorionMarket straight to your home screen and app drawer with zero extra downloads.</p>
            <button class="btn sun" type="button" id="mmInstallPromptBtn2">Install MorionMarket App Now</button>
          ` : isIOS ? `
            <p>On iPhone or iPad Safari, add MorionMarket as an app in two quick taps:</p>
            <ol class="steps">
              <li><b>Tap Share</b> — press the Share button at the bottom of Safari.</li>
              <li><b>Add to Home Screen</b> — scroll down, tap <b>Add to Home Screen</b>, then tap <b>Add</b>.</li>
            </ol>
          ` : `
            <p>Install MorionMarket directly on Android, Windows, or macOS right from this browser — full-screen with its crimson Morion icon:</p>
            <ol class="steps">
              <li><b>Android Chrome / Edge</b> — tap the <b>⋮</b> browser menu, then select <b>Install app</b> or <b>Add to Home screen</b>.</li>
              <li><b>Desktop Chrome / Edge</b> — click the install icon in the address bar or <b>Menu → Install MorionMarket</b>.</li>
            </ol>
          `}
          <div class="hint" style="margin-top:14px;margin-bottom:0">
            Includes offline shell support so recently opened marketplace pages stay accessible even on weak island signal.
          </div>
        </div>

        <div class="card">
          <h2>2. Direct Android APK Download</h2>
          ${hasApk ? `
            <p>The signed Android installer package is hosted inside MorionMarket and ready to download directly.</p>
            <div class="mini" style="margin-bottom:14px">
              <span class="thumb">🤖</span>
              <div>
                <b>${escHtml(apkInfo.fileName || 'MorionMarket.apk')} · v${escHtml(apkInfo.version || '1.0.0')}</b>
                <small>Size: ${escHtml(formatSize(apkInfo.sizeBytes))}${apkInfo.updatedAt ? ' · Updated ' + escHtml(String(apkInfo.updatedAt).slice(0, 10)) : ''}</small>
                ${apkInfo.notes ? `<small style="display:block">${escHtml(apkInfo.notes)}</small>` : ''}
                ${apkInfo.sha256 ? `<small style="display:block;word-break:break-all">SHA-256: ${escHtml(apkInfo.sha256.slice(0, 20))}…</small>` : ''}
              </div>
            </div>
            <a class="btn ok" href="/downloads/morionmarket.apk" download="MorionMarket.apk">Download MorionMarket.apk</a>
            <ol class="steps" style="margin-top:16px">
              <li><b>Download the file</b> — tap the green button above to save <b>MorionMarket.apk</b>.</li>
              <li><b>Open &amp; allow</b> — tap the downloaded file and allow installs from your browser when Android prompts.</li>
              <li><b>Open MorionMarket</b> — launch anytime from your Android app drawer.</li>
            </ol>
          ` : `
            <p>Use <b>Install App</b> on the left for instant Chrome/Safari installation anytime, or install via our direct <code>MorionMarket.apk</code> installer once the marketplace owner publishes the Android APK release.</p>
            <ol class="steps">
              <li><b>Chrome / Edge on Android</b> creates a fast standalone app directly from this site with zero APK warnings.</li>
              <li><b>Direct APK installer</b> will appear here automatically as a green download button once built in Admin.</li>
            </ol>
            ${isAdminUser
              ? `<button class="btn sun" type="button" id="mmGoAdminApk2">Open Admin → Auto-Build APK</button>`
              : `<a class="btn line" href="#/">Back to Marketplace</a>`}
          `}
        </div>
      </div>
    </section>`;
  }

  function renderAdminAppSection() {
    if (!apkLoaded && !apkLoading) {
      fetchApkInfo(true).then(() => {
        if (typeof adminTab === 'string' && adminTab === 'app' && typeof paintAdmin === 'function') {
          paintAdmin();
        }
      });
    }
    const hasApk = !!(apkInfo && apkInfo.available);
    const builderUrl = pwabuilderUrl();
    const suggestedUrl = defaultBuildUrl();

    return `
      <div class="panel">
        <h2>Mobile App &amp; Direct Android APK Hosting</h2>
        <p class="hint">Build a signed Android <code>.apk</code> directly from this Admin dashboard or upload your own compiled <code>.apk</code>. Once published, every buyer, seller, rider, and driver gets a green <b>Download MorionMarket.apk</b> button at <a href="#/app">#/app</a>.</p>

        <div class="mini" style="margin-bottom:16px">
          <span class="thumb">${hasApk ? '✅' : '📦'}</span>
          <div>
            <b>${hasApk ? `${escHtml(apkInfo.fileName)} · v${escHtml(apkInfo.version)}` : 'No Android .apk published yet'}</b>
            <small>${hasApk
              ? `Size: ${escHtml(formatSize(apkInfo.sizeBytes))} · Source: ${escHtml(apkInfo.source)} · Updated ${escHtml(String(apkInfo.updatedAt || '').slice(0, 16).replace('T', ' '))}`
              : 'Instant browser app install is active right now. Build or upload a signed .apk below.'}</small>
            ${hasApk && apkInfo.targetUrl ? `<small style="display:block">Linked URL: ${escHtml(apkInfo.targetUrl)}</small>` : ''}
            ${hasApk && apkInfo.sha256 ? `<small style="display:block;word-break:break-all">SHA-256: ${escHtml(apkInfo.sha256)}</small>` : ''}
          </div>
          <div class="spacer">
            ${hasApk ? `<a class="btn sm ok" href="/downloads/morionmarket.apk" download="MorionMarket.apk">Test Download</a>` : ''}
            ${hasApk && apkInfo.source === 'uploaded' ? `<button class="btn sm bad" type="button" id="admApkDeleteBtn">Remove APK</button>` : ''}
          </div>
        </div>

        <form id="admApkAutoBuildForm" class="card" style="box-shadow:none;margin-bottom:16px">
          <h3 style="margin-top:0">Option A: 1-Click Auto-Build Signed MorionMarket.apk</h3>
          <p style="color:var(--muted);margin-top:0">Compiles a real, Android-signed APK package automatically on PWABuilder Cloud and publishes it straight to <code>/downloads/morionmarket.apk</code> + <code>/.well-known/assetlinks.json</code>. Make sure your website URL below is published and publicly reachable first.</p>
          <div class="grid2">
            <label class="field">
              <span>Live Public Website URL (https://)</span>
              <input id="admBuildUrl" type="url" value="${escHtml(suggestedUrl)}" placeholder="https://your-live-morionmarket-url" required>
            </label>
            <label class="field">
              <span>APK Version (e.g. 1.0.0)</span>
              <input id="admBuildVersion" type="text" value="${escHtml(hasApk ? apkInfo.version : '1.0.0')}" placeholder="1.0.0" maxlength="24">
            </label>
          </div>
          <div class="split-actions">
            <button class="btn sun" type="submit" id="admAutoBuildBtn" ${buildBusy ? 'disabled' : ''}>${buildBusy ? 'Building Android APK…' : 'Auto-Build Signed MorionMarket.apk'}</button>
            <button class="btn sm line" type="button" id="admUseOriginBtn">Use Current Origin</button>
            <button class="btn sm line" type="button" id="admUseSharedBtn">Use Shared URL</button>
          </div>
          ${buildStatusText || buildLogs.length ? `
            <div id="admApkBuildBox" class="hint" style="margin-top:14px;margin-bottom:0">
              <b>Status:</b> ${escHtml(buildStatusText || 'Working…')}
              ${buildLogs.length ? `<pre style="margin:8px 0 0;white-space:pre-wrap;font-size:11.5px;max-height:160px;overflow:auto">${escHtml(buildLogs.join('\n'))}</pre>` : ''}
            </div>
          ` : ''}
        </form>

        <form id="admApkUploadForm" class="card" style="box-shadow:none">
          <h3 style="margin-top:0">Option B: Manual .APK File Upload</h3>
          <div class="grid2">
            <label class="field">
              <span>APK File (.apk, max 60 MB)</span>
              <input id="admApkFile" type="file" accept=".apk,application/vnd.android.package-archive" required>
            </label>
            <label class="field">
              <span>Version label</span>
              <input id="admApkVersion" type="text" value="${escHtml(hasApk ? apkInfo.version : '1.0.0')}" placeholder="e.g. 1.0.0" maxlength="40">
            </label>
          </div>
          <label class="field">
            <span>Release notes (optional)</span>
            <input id="admApkNotes" type="text" value="${escHtml(hasApk ? (apkInfo.notes || '') : '')}" placeholder="e.g. Initial Android release with offline shell & live portals" maxlength="250">
          </label>
          <div class="split-actions">
            <button class="btn ok" type="submit" id="admApkUploadBtn" ${uploading ? 'disabled' : ''}>${uploading ? 'Uploading APK…' : 'Upload & Publish APK'}</button>
            <a class="btn line" href="${escHtml(builderUrl)}" target="_blank" rel="noopener">Open PWABuilder Website</a>
            <a class="btn line" href="#/app">Preview #/app page</a>
          </div>
        </form>
      </div>
    `;
  }

  function stopBuildPolling() {
    if (buildPollingTimer) {
      clearTimeout(buildPollingTimer);
      buildPollingTimer = null;
    }
  }

  async function pollAutoBuildStatus() {
    if (!activeBuildJobId) return;
    try {
      const headers = await buildAuthHeaders();
      const res = await fetch('/api/app/admin/generate-apk/status?jobId=' + encodeURIComponent(activeBuildJobId), {
        headers,
        cache: 'no-store'
      });
      const data = await res.json().catch(() => ({}));
      if (Array.isArray(data.logs) && data.logs.length) {
        buildLogs = data.logs;
      }
      if (!res.ok) {
        buildBusy = false;
        buildStatusText = data.error || 'Failed to check APK build status.';
        stopBuildPolling();
        if (typeof toast === 'function') toast(buildStatusText, 'bad');
        refreshActiveViews();
        return;
      }

      if (data.status === 'Completed' && data.apk) {
        buildBusy = false;
        activeBuildJobId = '';
        stopBuildPolling();
        buildStatusText = 'Signed MorionMarket.apk built & published!';
        apkInfo = data.apk;
        apkLoaded = true;
        updateNavAppButton();
        if (typeof toast === 'function') toast('MorionMarket.apk built and published live!', 'ok');
        refreshActiveViews();
        return;
      }

      if (data.status === 'Failed' || data.ok === false) {
        buildBusy = false;
        activeBuildJobId = '';
        stopBuildPolling();
        buildStatusText = data.error || 'Android Gradle build failed.';
        if (typeof toast === 'function') toast(buildStatusText, 'bad');
        refreshActiveViews();
        return;
      }

      buildStatusText = 'Building & signing APK on Android cloud (' + (data.status || 'InProgress') + ')… usually takes 1–2 minutes.';
      refreshActiveViews();
      buildPollingTimer = setTimeout(pollAutoBuildStatus, 3500);
    } catch (err) {
      buildPollingTimer = setTimeout(pollAutoBuildStatus, 4500);
    }
  }

  async function handleAdminAutoBuild() {
    if (buildBusy) return;
    const urlEl = document.getElementById('admBuildUrl');
    const verEl = document.getElementById('admBuildVersion');
    const targetUrl = (urlEl && urlEl.value.trim()) || defaultBuildUrl();
    const version = (verEl && verEl.value.trim()) || '1.0.0';

    buildBusy = true;
    buildLogs = [];
    buildStatusText = 'Checking public PWA manifest & icons at ' + targetUrl + '…';
    refreshActiveViews();

    try {
      const headers = await buildAuthHeaders({ 'Content-Type': 'application/json' });
      const res = await fetch('/api/app/admin/generate-apk/start', {
        method: 'POST',
        headers,
        body: JSON.stringify({ targetUrl, version })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.jobId) {
        buildBusy = false;
        buildStatusText = data.error || 'Could not start APK build.';
        if (typeof toast === 'function') toast(buildStatusText, 'bad');
        refreshActiveViews();
        return;
      }
      activeBuildJobId = data.jobId;
      buildStatusText = 'Queued APK build job! Compiling & signing Android package…';
      refreshActiveViews();
      stopBuildPolling();
      buildPollingTimer = setTimeout(pollAutoBuildStatus, 3500);
    } catch (err) {
      buildBusy = false;
      buildStatusText = 'Network error starting APK build.';
      if (typeof toast === 'function') toast(buildStatusText, 'bad');
      refreshActiveViews();
    }
  }

  async function handleAdminApkUpload() {
    if (uploading) return;
    const fileInput = document.getElementById('admApkFile');
    const verInput = document.getElementById('admApkVersion');
    const notesInput = document.getElementById('admApkNotes');
    const file = fileInput && fileInput.files && fileInput.files[0];
    if (!file) {
      if (typeof toast === 'function') toast('Select an .apk file first.', 'bad');
      return;
    }
    if (!/\.apk$/i.test(file.name)) {
      if (typeof toast === 'function') toast('File must end with .apk', 'bad');
      return;
    }
    if (file.size > 60 * 1024 * 1024) {
      if (typeof toast === 'function') toast('APK file exceeds 60 MB limit.', 'bad');
      return;
    }

    uploading = true;
    const btn = document.getElementById('admApkUploadBtn');
    if (btn) { btn.disabled = true; btn.textContent = 'Uploading APK…'; }

    try {
      const version = (verInput && verInput.value.trim()) || '1.0.0';
      const notes = (notesInput && notesInput.value.trim()) || '';
      const headers = await buildAuthHeaders({
        'Content-Type': 'application/vnd.android.package-archive',
        'X-Apk-Version': version,
        'X-Apk-Notes': notes,
        'X-Apk-Filename': file.name
      });
      const res = await fetch('/api/app/admin/apk', {
        method: 'POST',
        headers,
        body: file
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (typeof toast === 'function') toast(data.error || 'APK upload failed.', 'bad');
      } else {
        apkInfo = data.apk || apkInfo;
        apkLoaded = true;
        updateNavAppButton();
        if (typeof toast === 'function') toast('Android APK published at /downloads/morionmarket.apk', 'ok');
      }
    } catch (err) {
      if (typeof toast === 'function') toast('Network error while uploading APK.', 'bad');
    } finally {
      uploading = false;
      if (typeof paintAdmin === 'function') paintAdmin();
    }
  }

  async function handleAdminApkDelete() {
    try {
      const headers = await buildAuthHeaders();
      const res = await fetch('/api/app/admin/apk', { method: 'DELETE', headers });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (typeof toast === 'function') toast(data.error || 'Could not remove APK.', 'bad');
        return;
      }
      apkInfo = data.apk || null;
      apkLoaded = true;
      updateNavAppButton();
      if (typeof toast === 'function') toast('Uploaded APK removed.');
      if (typeof paintAdmin === 'function') paintAdmin();
    } catch (err) {
      if (typeof toast === 'function') toast('Network error removing APK.', 'bad');
    }
  }

  window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault();
    deferredPrompt = e;
    updateNavAppButton();
    refreshActiveViews();
  });

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    updateNavAppButton();
    if (typeof toast === 'function') toast('MorionMarket installed on your device!', 'ok');
    refreshActiveViews();
  });

  window.addEventListener('online', updateOfflineBanner);
  window.addEventListener('offline', updateOfflineBanner);

  document.addEventListener('click', e => {
    const t = e.target;
    if (!t) return;
    if (t.closest('#mmInstallPromptBtn') || t.closest('#mmInstallPromptBtn2')) {
      e.preventDefault();
      triggerNativeInstall();
      return;
    }
    if (t.closest('#mmGoAdminApk') || t.closest('#mmGoAdminApk2')) {
      e.preventDefault();
      if (typeof go === 'function') go('#/admin?tab=app');
      else location.hash = '#/admin?tab=app';
      return;
    }
    if (t.closest('#admUseOriginBtn')) {
      const inp = document.getElementById('admBuildUrl');
      if (inp) inp.value = location.origin || DEFAULT_SHARED_URL;
      return;
    }
    if (t.closest('#admUseSharedBtn')) {
      const inp = document.getElementById('admBuildUrl');
      if (inp) inp.value = DEFAULT_SHARED_URL;
      return;
    }
    if (t.closest('#admApkDeleteBtn')) {
      e.preventDefault();
      if (typeof openConfirmModal === 'function') {
        openConfirmModal('Remove uploaded APK?', 'This deletes the uploaded MorionMarket.apk download until you build or upload a new APK.', handleAdminApkDelete, 'Remove');
      } else {
        handleAdminApkDelete();
      }
    }
  });

  document.addEventListener('submit', e => {
    if (e.target && e.target.id === 'admApkUploadForm') {
      e.preventDefault();
      handleAdminApkUpload();
    }
    if (e.target && e.target.id === 'admApkAutoBuildForm') {
      e.preventDefault();
      handleAdminAutoBuild();
    }
  });

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      const hadController = !!navigator.serviceWorker.controller;
      if (hadController) {
        navigator.serviceWorker.addEventListener('controllerchange', () => {
          try {
            if (!sessionStorage.getItem('mm_sw_refreshed')) {
              sessionStorage.setItem('mm_sw_refreshed', '1');
              location.reload();
            }
          } catch (e) { /* ignore */ }
        }, { once: true });
      }
      navigator.serviceWorker.register('/sw.js')
        .then(reg => { if (reg && typeof reg.update === 'function') reg.update().catch(() => {}); })
        .catch(() => {});
    });
  }

  document.addEventListener('DOMContentLoaded', () => {
    updateOfflineBanner();
    updateNavAppButton();
    fetchApkInfo(false);
  });

  window.MMPwa = {
    viewAppPage,
    renderAdminAppSection,
    refreshApkInfo: () => fetchApkInfo(true),
    install: triggerNativeInstall,
    isStandalone: isStandalone,
    hasInstallPrompt: () => !!deferredPrompt
  };
})();
