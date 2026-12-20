// MorionMarket — Supabase adapter.
// The app keeps one state object in memory. When Supabase keys are set in config.js,
// this file loads every table into that state and writes changes back to the database.
// With no keys, the site runs in local demo mode and nothing here is used.

window.MMDB = (function () {
  let client = null;
  let online = false;
  let pushTimer = null;
  let pushing = false;
  let pendingPush = false;
  let lastDocsSig = '';
  let preserveLocalOnNextSignOut = false;

  const cfg = () => window.MM_CONFIG || {};
  const hasKeys = () => !!(cfg().SUPABASE_URL && cfg().SUPABASE_ANON_KEY);

  function clearStoredSupabaseTokens() {
    try {
      const toRemove = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i) || '';
        if (/^sb-[a-z0-9]+-auth-token$/i.test(k)) toRemove.push(k);
      }
      toRemove.forEach(k => localStorage.removeItem(k));
    } catch (e) { /* ignore */ }
  }

  async function init() {
    if (!hasKeys()) return false;
    const mod = await import('https://esm.sh/@supabase/supabase-js@2');
    client = mod.createClient(cfg().SUPABASE_URL, cfg().SUPABASE_ANON_KEY);
    online = true;
    const { data } = await client.auth.getSession();
    if (data && data.session && data.session.user) {
      const em = normEmail(data.session.user.email);
      state.session = { email: em, role: (typeof isAdminEmail === 'function' && isAdminEmail(em)) ? 'admin' : 'buyer' };
    }
    await refresh();
    client.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT') {
        if (preserveLocalOnNextSignOut) {
          preserveLocalOnNextSignOut = false;
          return;
        }
        state.session = null;
        saveLocal();
      } else if ((event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') && session && session.user && session.user.email) {
        const em = normEmail(session.user.email);
        state.session = { email: em, role: (typeof isAdminEmail === 'function' && isAdminEmail(em)) ? 'admin' : (state.session?.role || 'buyer') };
        saveLocal();
        if (window.MMDigital && typeof window.MMDigital.syncSession === 'function') {
          window.MMDigital.syncSession().catch(() => {});
        }
      }
    });
    return true;
  }

  // The public rows keep only the status of the check. The pictures live in
  // verification_docs, a table that only the admin and the owner can read.
  function publicVerify(v) {
    const o = Object.assign({ status: 'none' }, v || {});
    delete o.docs;
    return o;
  }

  function mapStore(r, products, reviews, questions) {
    return {
      id: r.id, name: r.name, cat: r.cat, town: r.town, barangay: r.barangay || '',
      tagline: r.tagline || '', phone: r.phone || '', photo: r.photo || '',
      featured: !!r.featured, hidden: !!r.hidden, paused: !!r.paused,
      openTime: normalizeHhmm(r.open_time, '07:00'),
      closeTime: normalizeHhmm(r.close_time, '19:00'),
      verified: !!r.verified, verify: publicVerify(r.verify),
      photos: Array.isArray(r.photos) ? r.photos : [],
      rating: Number(r.rating) || 0, ownerEmail: r.owner_email || '',
      slug: typeof r.slug === 'string' ? r.slug : '',
      storefront: r.storefront && typeof r.storefront === 'object' ? r.storefront : {},
      products: products.filter(p => p.store_id === r.id)
        .sort((a, b) => (a.position || 0) - (b.position || 0))
        .map(p => [p.name, Number(p.price), p.photo || '', p.description || '', p.available !== false, p.section || '']),
      reviews: reviews.filter(v => v.store_id === r.id).map(v => ({
        by: v.by_name, stars: v.stars, text: v.text, date: v.created_at
      })),
      questions: (questions || []).filter(q => q.store_id === r.id).map(q => ({
        id: q.id, by: q.asked_by, email: q.asker_email || '', question: q.question,
        reply: q.reply || '', repliedBy: q.replied_by || '', repliedAt: q.replied_at || '',
        createdAt: q.created_at || ''
      }))
    };
  }

  async function refresh() {
    if (!online) return false;
    const get = async (table, columns) => {
      const { data, error } = await client.from(table).select(columns || '*');
      if (error) throw error;
      return data || [];
    };
    // stores.storefront is read from the storefront_docs view (published, own, or admin only).
    const storeCols = 'id,name,cat,town,barangay,tagline,phone,photo,featured,hidden,paused,open_time,close_time,rating,owner_email,verified,verify,photos,slug,created_at';
    const [settings, stores, products, reviews, requests, riders, drivers, deliveries, rides, favorites, profiles] =
      await Promise.all([
        get('site_settings'), get('stores', storeCols), get('products'), get('reviews'),
        get('store_requests'), get('riders'), get('drivers'),
        get('deliveries'), get('rides'), get('favorites'), get('profiles')
      ]);
    let questions = [];
    try {
      const qRes = await client.from('store_questions').select('*');
      if (!qRes.error && Array.isArray(qRes.data)) questions = qRes.data;
    } catch (e) { /* store_questions table may not exist yet */ }
    let sfReports = [];
    try {
      const rRes = await client.from('storefront_reports').select('*');
      if (!rRes.error && Array.isArray(rRes.data)) sfReports = rRes.data;
    } catch (e) { /* storefront_reports table may not exist yet */ }
    let qrScans = [];
    try {
      const qRes = await client.from('storefront_qr_scans').select('id,store_id,slug,scanned_at,visitor_hash,device,source');
      if (!qRes.error && Array.isArray(qRes.data)) qrScans = qRes.data;
    } catch (e) { /* storefront_qr_scans table may not exist yet */ }
    let sfDocs = [];
    try {
      const dRes = await client.from('storefront_docs').select('store_id,slug,storefront');
      if (!dRes.error && Array.isArray(dRes.data)) sfDocs = dRes.data;
      else {
        // Before the read-protection migration: fall back to the raw column.
        const alt = await client.from('stores').select('id,slug,storefront');
        if (!alt.error && Array.isArray(alt.data)) sfDocs = alt.data.map(x => ({ store_id: x.id, slug: x.slug, storefront: x.storefront }));
      }
    } catch (e) { /* storefront_docs view may not exist yet */ }
    const sfDocByStore = new Map(sfDocs.filter(d => d && d.store_id).map(d => [d.store_id, d]));

    if (settings && settings[0] && settings[0].data) {
      const site = { ...state.site, ...settings[0].data };
      // Updated rates: store ₱199, rider and COM Sakay ₱99. Migrate legacy defaults automatically.
      if (!site.price || Number(site.price) === 200 || Number(site.price) === 99) site.price = 199;
      if (!site.riderPrice || Number(site.riderPrice) === 100) site.riderPrice = 99;
      if (site.promo === 'Store owners pay ₱200 a month for a storefront. COM Rider and COM Sakay drivers pay ₱100 a month.') {
        site.promo = 'Store owners pay ₱199 a month for a storefront. COM Rider and COM Sakay drivers pay ₱99 a month.';
      }
      state.site = site;
    }
    state.stores = stores.map(s => {
      const mapped = mapStore(s, products, reviews, questions);
      const doc = sfDocByStore.get(s.id);
      if (doc) {
        mapped.storefront = doc.storefront && typeof doc.storefront === 'object' ? doc.storefront : {};
        if (doc.slug) mapped.slug = doc.slug;
      } else {
        // The view withheld the document (unpublished/suspended storefront of another seller).
        mapped.storefront = { status: s.hidden ? 'draft' : 'unpublished' };
      }
      return mapped;
    });
    state.storefrontReports = sfReports.map(r => ({
      id: r.id, storeId: r.store_id, reporterEmail: r.reporter_email || '',
      reason: r.reason || '', details: r.details || '', status: r.status || 'open',
      createdAt: r.created_at || '', resolvedBy: r.resolved_by || '', resolvedAt: r.resolved_at || ''
    }));
    state.qrScans = qrScans.map(r => ({
      id: r.id, storeId: r.store_id, slug: r.slug || '',
      scannedAt: r.scanned_at || '', visitorHash: r.visitor_hash || '',
      device: r.device || '', source: r.source || 'qr'
    }));
    state.requests = requests.map(r => ({
      id: r.id, store: r.store, owner: r.owner, email: r.email, phone: r.phone,
      cat: r.cat, town: r.town, barangay: r.barangay, tagline: r.tagline,
      status: r.status, reason: r.reason || '', date: r.created_at
    }));
    state.riders = riders.map(r => ({
      email: r.email, name: r.name, phone: r.phone, town: r.town, vehicle: r.vehicle,
      plate: r.plate, status: r.status, reason: r.reason || '',
      rating: Number(r.rating) || 0, joined: r.joined,
      verified: !!r.verified, verify: publicVerify(r.verify)
    }));
    state.drivers = drivers.map(r => ({
      email: r.email, name: r.name, phone: r.phone, town: r.town, vehicle: r.vehicle,
      plate: r.plate, status: r.status, reason: r.reason || '',
      rating: Number(r.rating) || 0, joined: r.joined,
      verified: !!r.verified, verify: publicVerify(r.verify)
    }));
    state.deliveries = deliveries.map(d => ({
      id: d.id, storeId: d.store_id, storeName: d.store_name, buyerEmail: d.buyer_email,
      buyerName: d.buyer_name, phone: d.phone, town: d.town, address: d.address,
      note: d.note, fee: d.fee, total: d.total, status: d.status,
      riderEmail: d.rider_email, date: d.created_at
    }));
    state.rides = rides.map(r => ({
      id: r.id, buyerEmail: r.buyer_email, buyerName: r.buyer_name, phone: r.phone,
      from: r.from_town, to: r.to_town, vehicle: r.vehicle, fare: r.fare,
      status: r.status, driverEmail: r.driver_email, date: r.created_at
    }));
    state.favorites = favorites.map(f => ({ email: f.user_email, id: f.store_id }));

    // Documents: the database sends only the rows this account may read.
    // The admin gets every row. A seller, rider or driver gets only their own.
    let docs = [];
    try {
      const res = await client.from('verification_docs').select('*');
      if (res.error) console.warn('MorionMarket: documents not ready', res.error.message);
      else docs = res.data || [];
    } catch (e) { /* the table is not created yet */ }
    const attachDocs = (kind, key, rec) => {
      rec.verify = rec.verify || { status: 'none' };
      rec.verify.docs = {};
      const matchKey = kind === 'store' ? String(key || '') : normEmail(key);
      docs.filter(d => d.owner_kind === kind && (kind === 'store' ? d.owner_key === matchKey : normEmail(d.owner_key) === matchKey)).forEach(d => {
        rec.verify.docs[d.doc_key] = {
          name: d.file_name || 'photo.jpg', data: d.data || '', at: d.uploaded_at || ''
        };
      });
    };
    state.stores.forEach(s => attachDocs('store', s.id, s));
    state.riders.forEach(r => attachDocs('rider', r.email, r));
    state.drivers.forEach(r => attachDocs('driver', r.email, r));

    // People list: profiles plus the emails we can see in the data.
    const people = new Map();
    ADMIN_EMAILS.forEach(em => people.set(normEmail(em), { email: normEmail(em), name: 'Lemuel Benjamin Malate', pass: '', role: 'admin' }));
    profiles.forEach(p => {
      const pe = normEmail(p.email);
      if (pe) people.set(pe, { email: pe, name: p.name, pass: '', role: isAdminEmail(pe) ? 'admin' : (p.role || 'buyer') });
    });
    state.stores.forEach(s => {
      const oe = normEmail(s.ownerEmail);
      if (oe && !people.has(oe)) {
        people.set(oe, { email: oe, name: oe.split('@')[0], pass: '', role: 'seller' });
      }
    });
    state.riders.forEach(r => {
      const re = normEmail(r.email);
      if (re && !people.has(re)) people.set(re, { email: re, name: r.name, pass: '', role: 'rider' });
    });
    state.drivers.forEach(r => {
      const de = normEmail(r.email);
      if (de && !people.has(de)) people.set(de, { email: de, name: r.name, pass: '', role: 'driver' });
    });
    state.users = [...people.values()];

    if (state.session && state.session.email) {
      const se = normEmail(state.session.email);
      const me = state.users.find(u => normEmail(u.email) === se);
      state.session.email = se;
      state.session.role = isAdminEmail(se) ? 'admin' : (me ? me.role : 'buyer');
    }
    saveLocal();
    if (state.session && isAdminEmail(state.session.email)) {
      const adminEm = normEmail(state.session.email);
      const me = state.users.find(u => normEmail(u.email) === adminEm);
      if (!me) state.users.push({ email: adminEm, name: 'Lemuel Benjamin Malate', pass: '', role: 'admin' });
    }
    return true;
  }

  /* ---------- auth ---------- */
  async function adoptSession(tokens) {
    if (!online || !client) return { ok: false, error: 'Supabase is not ready.' };
    const access_token = tokens && tokens.access_token;
    const refresh_token = tokens && tokens.refresh_token;
    if (!access_token || !refresh_token) return { ok: false, error: 'No Supabase admin session tokens.' };
    const { data, error } = await client.auth.setSession({ access_token, refresh_token });
    if (error) return { ok: false, error: error.message || 'Could not start the Supabase admin session.' };
    const em = normEmail(data && data.user && data.user.email);
    if (em) state.session = { email: em, role: isAdminEmail(em) ? 'admin' : 'buyer' };
    await refresh();
    return { ok: true };
  }

  async function signIn(email, pass) {
    if (!online) return { ok: false, error: 'Supabase is not set up yet.' };
    const { data, error } = await client.auth.signInWithPassword({ email, password: pass });
    if (error) return { ok: false, error: error.message };
    const em = normEmail(data.user.email);
    // Keep a profile row for every signed-in buyer so their name and account
    // show correctly on other devices and in the admin People list. Accounts
    // created while email confirmation is on never reached signUp's upsert.
    if (!isAdminEmail(em) && data.user && data.user.id) {
      try {
        const { data: existingProfile } = await client.from('profiles').select('id').eq('id', data.user.id).maybeSingle();
        if (!existingProfile) {
          const metaName = String((data.user.user_metadata && data.user.user_metadata.name) || '').trim();
          await client.from('profiles').insert({
            id: data.user.id,
            email: em,
            name: metaName || em.split('@')[0],
            role: 'buyer'
          });
        }
      } catch (e) { /* profile creation is best-effort */ }
    }
    state.session = { email: em, role: isAdminEmail(em) ? 'admin' : 'buyer' };
    await refresh();
    return { ok: true };
  }

  async function signUp(email, pass, name) {
    if (!online) return { ok: false, error: 'Supabase is not set up yet.' };
    const { data, error } = await client.auth.signUp({
      email, password: pass, options: { data: { name: name || email } }
    });
    if (error) return { ok: false, error: error.message };
    if (!data.session) {
      return { ok: false, error: 'Check your email for the confirm link, then sign in.' };
    }
    const em = normEmail(data.user.email);
    state.session = { email: em, role: isAdminEmail(em) ? 'admin' : 'buyer' };
    await client.from('profiles').upsert({
      id: data.user.id, email: em, name: name || em, role: isAdminEmail(em) ? 'admin' : 'buyer'
    });
    await refresh();
    return { ok: true };
  }

  async function signOut(opts) {
    const keepLocal = !!(opts && opts.keepLocal);
    if (online && client) {
      if (keepLocal) preserveLocalOnNextSignOut = true;
      try { await client.auth.signOut(); } catch (e) { /* ignore */ }
    }
    clearStoredSupabaseTokens();
    if (!keepLocal) {
      state.session = null;
      saveLocal();
    }
    return true;
  }

  /* ---------- write back ---------- */
  function queuePush() {
    if (!online) return;
    clearTimeout(pushTimer);
    pushTimer = setTimeout(() => push(state), 700);
  }

  const idList = arr => '(' + arr.map(x => String(x).replace(/[(),]/g, '')).join(',') + ')';

  async function push(s) {
    if (!online) return;
    if (pushing) { pendingPush = true; return; }
    pushing = true;
    try {
      const me = s.session && normEmail(s.session.email);
      const admin = isAdminEmail(me);
      if (admin) await client.from('site_settings').upsert({ id: 1, data: s.site });

      const writableStores = admin ? s.stores : s.stores.filter(x => normEmail(x.ownerEmail) === me);
      const storeIds = writableStores.map(x => x.id);
      const storeRowsWithHours = writableStores.map(x => ({
        id: x.id, name: x.name, cat: x.cat, town: x.town, barangay: x.barangay,
        tagline: x.tagline, phone: x.phone || '', photo: x.photo || '', featured: !!x.featured, hidden: !!x.hidden,
        paused: !!x.paused, open_time: normalizeHhmm(x.openTime, '07:00'), close_time: normalizeHhmm(x.closeTime, '19:00'),
        rating: Number(x.rating) || 0, owner_email: x.ownerEmail || null,
        verified: !!x.verified, verify: publicVerify(x.verify),
        photos: Array.isArray(x.photos) ? x.photos : [],
        slug: x.slug || ''
      }));
      if (storeRowsWithHours.length) {
        // Safe before the migration: drop new columns/table if the live DB lacks them.
        let rows = storeRowsWithHours;
        let up = await client.from('stores').upsert(rows);
        let msg = (up.error && up.error.message) || '';
        if (msg && /open_time|close_time/i.test(msg)) {
          rows = rows.map(({ open_time, close_time, ...rest }) => rest);
          up = await client.from('stores').upsert(rows);
          msg = (up.error && up.error.message) || '';
        }
        if (msg && /slug/i.test(msg)) {
          rows = rows.map(({ slug, ...rest }) => rest);
          await client.from('stores').upsert(rows);
        }
        // Storefront documents are written with a separate owner/admin-only update.
        // Public and other-seller reads go through the gated storefront_docs view.
        for (const x of writableStores) {
          if (!x.storefront || typeof x.storefront !== 'object') continue;
          try {
            const sfUp = await client.from('stores').update({ storefront: x.storefront }).eq('id', x.id);
            if (sfUp.error && !/storefront/i.test(sfUp.error.message || '')) {
              console.warn('MorionMarket: storefront not saved', sfUp.error.message);
            }
          } catch (e) { /* live DB may not be migrated yet */ }
        }
      }
      if (admin) {
        if (storeIds.length) {
          await client.from('stores').delete().not('id', 'in', idList(storeIds));
        } else {
          await client.from('stores').delete().neq('id', '__none__');
        }
      }

      if (storeIds.length) {
        await client.from('products').delete().in('store_id', storeIds);
      }
      if (admin && storeIds.length) {
        await client.from('reviews').delete().in('store_id', storeIds);
      }
      const products = [];
      writableStores.forEach(x => {
        (x.products || []).forEach((p, j) => products.push({
          store_id: x.id, name: p[0], price: Number(p[1]) || 0, position: j,
          photo: p[2] || '', description: p[3] || '', available: p[4] !== false,
          section: p[5] || ''
        }));
      });
      if (products.length) {
        const pUp = await client.from('products').insert(products);
        if (pUp.error && /description|available|section/i.test(pUp.error.message || '')) {
          await client.from('products').insert(products.map(({ description, available, section, ...rest }) => rest));
        }
      }
      if (admin) {
        const reviews = [];
        s.stores.forEach(x => {
          (x.reviews || []).forEach(v => reviews.push({
            store_id: x.id, by_name: v.by, stars: Number(v.stars) || 5, text: v.text,
            created_at: v.date || new Date().toISOString().slice(0, 10)
          }));
        });
        if (reviews.length) await client.from('reviews').insert(reviews);
      } else {
        const reviewStoreIds = s.stores.map(x => x.id);
        const reviews = [];
        s.stores.forEach(x => {
          (x.reviews || []).forEach(v => reviews.push({
            store_id: x.id, by_name: v.by, stars: Number(v.stars) || 5, text: v.text,
            created_at: v.date || new Date().toISOString().slice(0, 10)
          }));
        });
        if (reviewStoreIds.length && reviews.length) {
          const reviewSig = r => [r.store_id, r.by_name, Number(r.stars), r.text || '', String(r.created_at || '').slice(0, 10)].join('|');
          const { data: existingReviews } = await client.from('reviews')
            .select('store_id,by_name,stars,text,created_at').in('store_id', reviewStoreIds);
          const seen = new Set((existingReviews || []).map(reviewSig));
          const fresh = reviews.filter(r => !seen.has(reviewSig(r)));
          if (fresh.length) await client.from('reviews').insert(fresh);
        }
      }

      // Storefront reports: the reporter writes their own row, the admin updates status.
      const reportRows = (s.storefrontReports || [])
        .filter(r => r && r.id && (admin || (me && normEmail(r.reporterEmail) === me)))
        .map(r => ({
          id: r.id, store_id: r.storeId, reporter_email: r.reporterEmail || '',
          reason: r.reason || '', details: r.details || '', status: r.status || 'open',
          created_at: r.createdAt || '', resolved_by: r.resolvedBy || '', resolved_at: r.resolvedAt || ''
        }));
      if (reportRows.length) {
        try {
          const repUp = await client.from('storefront_reports').upsert(reportRows);
          if (repUp.error) console.warn('MorionMarket: storefront reports not saved', repUp.error.message);
        } catch (e) { /* table not migrated yet */ }
      }

      const writableRequests = admin ? s.requests : s.requests.filter(r => normEmail(r.email) === me);
      if (writableRequests.length) {
        const requestRows = writableRequests.map(r => ({
          id: r.id, store: r.store, owner: r.owner, email: r.email, phone: r.phone,
          cat: r.cat, town: r.town, barangay: r.barangay, tagline: r.tagline,
          status: r.status, reason: r.reason || '', created_at: r.date
        }));
        if (admin) await client.from('store_requests').upsert(requestRows);
        else await client.from('store_requests').upsert(requestRows, { onConflict: 'id', ignoreDuplicates: true });
      }
      if (admin) {
        if (writableRequests.length) {
          await client.from('store_requests').delete().not('id', 'in', idList(writableRequests.map(r => r.id)));
        } else {
          await client.from('store_requests').delete().neq('id', '__none__');
        }
      }

      const writableRiders = admin ? s.riders : s.riders.filter(r => normEmail(r.email) === me);
      if (writableRiders.length) {
        await client.from('riders').upsert(writableRiders.map(r => ({
          email: r.email, name: r.name, phone: r.phone, town: r.town, vehicle: r.vehicle,
          plate: r.plate, status: r.status, reason: r.reason || '',
          rating: Number(r.rating) || 0, joined: r.joined,
          verified: !!r.verified, verify: publicVerify(r.verify)
        })));
      }
      const writableDrivers = admin ? s.drivers : s.drivers.filter(r => normEmail(r.email) === me);
      if (writableDrivers.length) {
        await client.from('drivers').upsert(writableDrivers.map(r => ({
          email: r.email, name: r.name, phone: r.phone, town: r.town, vehicle: r.vehicle,
          plate: r.plate, status: r.status, reason: r.reason || '',
          rating: Number(r.rating) || 0, joined: r.joined,
          verified: !!r.verified, verify: publicVerify(r.verify)
        })));
      }

      // The files go to their own table, one row per file.
      // A seller or rider can write only their own rows. The admin can write all.
      if (me) {
        const docRows = (kind, key, ownerEmail, rec) => {
          const list = (rec.verify && rec.verify.docs) || {};
          return Object.keys(list).map(k => ({
            owner_kind: kind, owner_key: key, owner_email: normEmail(ownerEmail),
            doc_key: k, file_name: list[k].name || '', data: list[k].data || '',
            uploaded_at: list[k].at || new Date().toISOString().slice(0, 10)
          })).filter(d => d.data && (admin || normEmail(d.owner_email) === me));
        };
        const rows = [];
        s.stores.forEach(x => rows.push(...docRows('store', x.id, x.ownerEmail, x)));
        s.riders.forEach(r => rows.push(...docRows('rider', r.email, r.email, r)));
        s.drivers.forEach(r => rows.push(...docRows('driver', r.email, r.email, r)));
        const sig = rows.map(d => d.owner_kind + '|' + d.owner_key + '|' + d.doc_key + '|' + d.data).join(';');
        if (sig !== lastDocsSig) {
          try {
            // Save the current files first. Then remove the rows that are gone.
            if (rows.length) await client.from('verification_docs').upsert(rows);
            const keep = new Set(rows.map(d => d.owner_kind + '|' + d.owner_key + '|' + d.doc_key));
            let mine = client.from('verification_docs').select('owner_kind,owner_key,doc_key');
            if (!admin) mine = mine.eq('owner_email', me);
            const { data: have } = await mine;
            for (const old of have || []) {
              if (keep.has(old.owner_kind + '|' + old.owner_key + '|' + old.doc_key)) continue;
              await client.from('verification_docs').delete()
                .eq('owner_kind', old.owner_kind).eq('owner_key', old.owner_key).eq('doc_key', old.doc_key);
            }
            lastDocsSig = sig;
          } catch (err) {
            console.warn('MorionMarket: document sync skipped', err && err.message);
          }
        }
      }

      const writableDeliveries = admin ? s.deliveries : s.deliveries.filter(d => d.status === 'requested' || normEmail(d.riderEmail) === me);
      if (writableDeliveries.length) {
        await client.from('deliveries').upsert(writableDeliveries.map(d => ({
          id: d.id, store_id: d.storeId, store_name: d.storeName, buyer_email: d.buyerEmail || '',
          buyer_name: d.buyerName, phone: d.phone, town: d.town, address: d.address,
          note: d.note || '', fee: Number(d.fee) || 0, total: Number(d.total) || 0,
          status: d.status, rider_email: d.riderEmail || '', created_at: d.date
        })));
      }
      if (admin) {
        if (writableDeliveries.length) {
          await client.from('deliveries').delete().not('id', 'in', idList(writableDeliveries.map(d => d.id)));
        } else {
          await client.from('deliveries').delete().neq('id', '__none__');
        }
      }

      const writableRides = admin ? s.rides : s.rides.filter(r => r.status === 'requested' || normEmail(r.driverEmail) === me);
      if (writableRides.length) {
        await client.from('rides').upsert(writableRides.map(r => ({
          id: r.id, buyer_email: r.buyerEmail || '', buyer_name: r.buyerName, phone: r.phone,
          from_town: r.from, to_town: r.to, vehicle: r.vehicle, fare: Number(r.fare) || 0,
          status: r.status, driver_email: r.driverEmail || '', created_at: r.date
        })));
      }
      if (admin) {
        if (writableRides.length) {
          await client.from('rides').delete().not('id', 'in', idList(writableRides.map(r => r.id)));
        } else {
          await client.from('rides').delete().neq('id', '__none__');
        }
      }

      if (me) {
        await client.from('favorites').delete().eq('user_email', me);
        const mine = s.favorites.filter(f => normEmail(f.email) === me);
        if (mine.length) {
          await client.from('favorites').insert(mine.map(f => ({ user_email: normEmail(f.email), store_id: f.id })));
        }
      }
    } catch (err) {
      console.warn('MorionMarket: sync failed', err);
    } finally {
      pushing = false;
      if (pendingPush) { pendingPush = false; queuePush(); }
    }
  }

  return {
    hasKeys, init, refresh, signIn, signUp, signOut, adoptSession, queuePush,
    get online() { return online; },
    get client() { return client; },
    // A shop photo goes to Storage. The database keeps only the public URL.
    // The file sits in a folder named after the signed-in user id, so the
    // storage policy can check who owns it.
    async uploadPhoto(blob, folder) {
      if (!online || !client) throw new Error('Supabase is not set up.');
      if (!blob) throw new Error('That image could not be saved.');
      const { data: sess } = await client.auth.getSession();
      const uid = sess && sess.session && sess.session.user ? sess.session.user.id : '';
      if (!uid) throw new Error('Sign in again to upload a photo.');
      const ext = blob && blob.type === 'image/png' ? 'png' : 'jpg';
      const name = Date.now() + '-' + Math.random().toString(36).slice(2, 8) + '.' + ext;
      const path = uid + '/' + (folder || 'photos') + '/' + name;
      const { error } = await client.storage.from('store-photos').upload(path, blob, {
        upsert: false, contentType: blob.type || 'image/jpeg'
      });
      if (error) throw error;
      const { data } = client.storage.from('store-photos').getPublicUrl(path);
      return data.publicUrl;
    },
    // Remove every verification file of one store, rider or driver.
    async deleteDocs(kind, key) {
      if (!online || !client) return false;
      try {
        const { error } = await client.from('verification_docs').delete()
          .eq('owner_kind', kind).eq('owner_key', key);
        if (error) { console.warn('MorionMarket: documents not removed', error.message); return false; }
        return true;
      } catch (e) {
        return false;
      }
    },

    // Remove a photo that the store no longer uses. Only our own bucket.
    async deletePhoto(url) {
      if (!online || !client || !url) return false;
      const marker = '/storage/v1/object/public/store-photos/';
      const at = String(url).indexOf(marker);
      if (at < 0) return false;
      let path = '';
      try { path = decodeURIComponent(String(url).slice(at + marker.length).split('?')[0]); }
      catch (e) { return false; }
      if (!path) return false;
      const { error } = await client.storage.from('store-photos').remove([path]);
      if (error) {
        console.warn('MorionMarket: photo not removed', error.message);
        return false;
      }
      return true;
    },

    async askQuestion(storeId, qObj) {
      if (!online || !client || !storeId || !qObj) return false;
      try {
        const { error } = await client.from('store_questions').insert({
          id: qObj.id,
          store_id: storeId,
          asked_by: qObj.by,
          asker_email: qObj.email || '',
          question: qObj.question,
          reply: qObj.reply || '',
          replied_by: qObj.repliedBy || '',
          replied_at: qObj.repliedAt || '',
          created_at: qObj.createdAt || new Date().toISOString().slice(0, 10)
        });
        return !error;
      } catch (e) { return false; }
    },

    async replyQuestion(qId, reply, repliedBy, repliedAt) {
      if (!online || !client || !qId) return false;
      try {
        const { error } = await client.from('store_questions')
          .update({ reply, replied_by: repliedBy || '', replied_at: repliedAt || '' })
          .eq('id', qId);
        return !error;
      } catch (e) { return false; }
    },

    async deleteQuestion(qId) {
      if (!online || !client || !qId) return false;
      try {
        const { error } = await client.from('store_questions').delete().eq('id', qId);
        return !error;
      } catch (e) { return false; }
    },
    async recordQrScan(row) {
      if (!online || !client || !row || !row.storeId) return false;
      try {
        const { error } = await client.from('storefront_qr_scans').insert({
          id: row.id,
          store_id: row.storeId,
          slug: row.slug || '',
          scanned_at: row.scannedAt || new Date().toISOString(),
          visitor_hash: row.visitorHash || '',
          device: row.device || '',
          source: row.source || 'qr'
        });
        return !error;
      } catch (e) { return false; }
    }
  };
})();
