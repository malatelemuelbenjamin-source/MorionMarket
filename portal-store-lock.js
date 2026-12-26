// Shared best-effort distributed lock for portal_kv_store snapshots.
// Each portal backend keeps one JSON snapshot per store key. Without a lock,
// two serverless instances can read the same snapshot, apply different
// changes, and the last writer wins (losing the other change). This lock
// makes mutations run one at a time across instances.

const crypto = require('node:crypto');

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function acquireStoreLock(options, timeoutMs) {
  const storeKey = String((options && options.storeKey) || '').trim();
  const supabaseUrl = String((options && options.supabaseUrl) || '').trim().replace(/\/+$/, '');
  const hasRemoteStore = !!(options && typeof options.hasRemoteStore === 'function' ? options.hasRemoteStore() : options.hasRemoteStore);
  const remoteHeaders = (options && typeof options.remoteHeaders === 'function') ? options.remoteHeaders : null;
  const waitMs = Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : 8000;

  if (!storeKey || !hasRemoteStore || !remoteHeaders || !supabaseUrl) {
    return { ok: true, release: async () => {} };
  }

  const token = crypto.randomUUID();
  const lockKey = storeKey + ':lock';
  const deadline = Date.now() + waitMs;
  let released = false;

  async function release() {
    if (released) return;
    released = true;
    try {
      const url = supabaseUrl + '/rest/v1/portal_kv_store?store_key=eq.' + encodeURIComponent(lockKey) +
        '&payload->>token=eq.' + encodeURIComponent(token);
      await fetch(url, {
        method: 'DELETE',
        headers: remoteHeaders()
      });
    } catch (e) { /* ignore */ }
  }

  while (Date.now() < deadline) {
    const expiresAt = new Date(Date.now() + 15000).toISOString();
    const now = new Date().toISOString();
    try {
      const insertRes = await fetch(supabaseUrl + '/rest/v1/portal_kv_store?on_conflict=store_key', {
        method: 'POST',
        headers: remoteHeaders({ Prefer: 'return=representation' }),
        body: JSON.stringify([{
          store_key: lockKey,
          payload: { token, expiresAt },
          updated_at: now
        }])
      });

      if (insertRes.ok) {
        return { ok: true, token, release };
      }

      if (insertRes.status === 401 || insertRes.status === 403 || insertRes.status === 404) {
        return { ok: false, release: async () => {} };
      }

      // Conflict: read the current lock and wait, or clear it if it expired.
      const readRes = await fetch(
        supabaseUrl + '/rest/v1/portal_kv_store?store_key=eq.' + encodeURIComponent(lockKey) + '&select=payload,updated_at&limit=1',
        { headers: remoteHeaders({ Accept: 'application/json' }) }
      );
      if (readRes.ok) {
        const rows = await readRes.json().catch(() => []);
        const lock = Array.isArray(rows) && rows.length ? rows[0] : null;
        const exp = lock && lock.payload && lock.payload.expiresAt;
        if (exp && Date.parse(exp) <= Date.now()) {
          try {
            await fetch(supabaseUrl + '/rest/v1/portal_kv_store?store_key=eq.' + encodeURIComponent(lockKey), {
              method: 'DELETE',
              headers: remoteHeaders()
            });
          } catch (e) { /* ignore */ }
          continue;
        }
      }
    } catch (e) {
      // Network error: retry until the deadline.
    }
    await sleep(120);
  }

  return { ok: false, release: async () => {} };
}

module.exports = { acquireStoreLock };
