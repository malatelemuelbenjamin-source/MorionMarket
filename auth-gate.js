// MorionMarket — guest guard for sign-in-only API calls.
// When nobody is signed in, these calls get a local 401 response instead of
// a server request. The pages already show their sign-in gate on a 401, so
// guests see the same gate and the browser console stays clean of failed
// network entries.
(function () {
  if (typeof window.fetch !== 'function') return;
  const realFetch = window.fetch.bind(window);

  // Endpoints that always require a signed-in session.
  const GUARDED = [
    /^\/api\/digital\/seller\/dashboard(?:\?|$)/,
    /^\/api\/services\/provider\/dashboard(?:\?|$)/,
    /^\/api\/services\/my(?:\?|$)/,
    /^\/api\/jobs\/employer\/dashboard(?:\?|$)/,
    /^\/api\/jobs\/seeker\/dashboard(?:\?|$)/,
    /^\/api\/jobs\/my-ads(?:\?|$)/,
    /^\/api\/jobs\/applications\/[^/?]+(?:\?|$)/
  ];

  function readSessionToken() {
    try { return sessionStorage.getItem('mm_dig_sess_tok') || localStorage.getItem('mm_dig_sess_tok') || ''; }
    catch (e) { return ''; }
  }

  function hasSupabaseSession() {
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i) || '';
        if (!/^sb-[a-z0-9]+-auth-token$/i.test(k)) continue;
        const raw = localStorage.getItem(k) || '';
        if (!raw || !raw.includes('access_token')) continue;
        const parsed = JSON.parse(raw);
        const tok = (parsed && typeof parsed.access_token === 'string' && parsed.access_token)
          || (parsed && parsed.currentSession && typeof parsed.currentSession.access_token === 'string' && parsed.currentSession.access_token)
          || '';
        if (tok && tok.split('.').length === 3) return true;
      }
    } catch (e) { /* ignore */ }
    return false;
  }

  function hasClientSession() {
    try {
      if (window.MMDigital && typeof window.MMDigital.getUser === 'function' && window.MMDigital.getUser()) return true;
      if (window.MMDigital && typeof window.MMDigital.getToken === 'function' && window.MMDigital.getToken()) return true;
      if (readSessionToken()) return true;
      if (hasSupabaseSession()) return true;
    } catch (e) { /* ignore */ }
    return false;
  }

  function pathOf(input) {
    let raw = '';
    if (typeof input === 'string') raw = input;
    else if (input && typeof input.url === 'string') raw = input.url;
    if (!raw) return '';
    try {
      const u = new URL(raw, location.origin);
      if (u.origin !== location.origin) return '';
      return u.pathname + u.search;
    } catch (e) { return ''; }
  }

  window.fetch = function (input, init) {
    const path = pathOf(input);
    if (path && !hasClientSession() && GUARDED.some(re => re.test(path))) {
      return Promise.resolve(new Response(JSON.stringify({ error: 'Please sign in to continue.' }), {
        status: 401,
        statusText: 'Unauthorized',
        headers: { 'Content-Type': 'application/json' }
      }));
    }
    return realFetch(input, init);
  };
})();
