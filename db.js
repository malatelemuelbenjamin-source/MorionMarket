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
  let syncPending = false;
  let lastPushWarnAt = 0;
  let lastDocsSig = '';
  let preserveLocalOnNextSignOut = false;

  function pushWarn(msg) {
    const text = String(msg || 'Could not save to the live database.');
    console.warn('MorionMarket:', text);
    if (typeof toast === 'function' && Date.now() - lastPushWarnAt > 4000) {
      lastPushWarnAt = Date.now();
      try { toast(text, 'bad'); } catch (e) { /* ignore */ }
    }
  }

  function showErr(label, res) {
    if (res && res.error) { pushWarn(label + ': ' + (res.error.message || res.error)); return true; }
    return false;
  }

  const cfg = () => window.MM_CONFIG || {};
  const hasKeys = () => !!(cfg().SUPABASE_URL && cfg().SUPABASE_ANON_KEY);

  // Admin status is decided by the database (public.admin_users via is_admin()).
  let adminCache = null;
  async function checkIsAdmin(email) {
    const em = normEmail(email);
    if (!online || !client || !em) return false;
    if (adminCache && adminCache.email === em) return adminCache.value;
    try {
      const { data, error } = await client.rpc('is_admin');
      const value = !error && data === true;
      adminCache = { email: em, value };
      return value;
    } catch (e) { return false; }
  }

  // Phase 9: record login/logout activity with the signed-in session.
  async function recordSecurityEvent(eventType, email, reason, meta) {
    if (!online || !client) return false;
    const em = normEmail(email);
    if (!em) return false;
    try {
      const ua = (typeof navigator !== 'undefined' && navigator.userAgent) ? String(navigator.userAgent).slice(0, 200) : '';
      const { error } = await client.rpc('comm_rpc_record_security_event', {
        p_email: em,
        p_event_type: eventType,
        p_risk_score: eventType === 'suspicious_login' ? 40 : 0,
        p_risk_level: 'low',
        p_reason: String(reason || '').slice(0, 200),
        p_ip_address: '',
        p_user_agent: ua,
        p_metadata: meta || {}
      });
      return !error;
    } catch (e) { return false; }
  }

  // Failed sign-in happens before a session exists, so use the anonymous-safe,
  // rate-limited login-failure RPC. It only writes security_events rows.
  async function recordLoginFailure(email, reason) {
    const c = cfg();
    const em = normEmail(email);
    if (!c.SUPABASE_URL || !c.SUPABASE_ANON_KEY || !em) return false;
    try {
      const r = await fetch(String(c.SUPABASE_URL).replace(/\/+$/, '') + '/rest/v1/rpc/comm_rpc_record_login_failure', {
        method: 'POST',
        headers: { apikey: c.SUPABASE_ANON_KEY, Authorization: 'Bearer ' + c.SUPABASE_ANON_KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify({ p_email: em, p_reason: String(reason || '').slice(0, 200) })
      });
      return r.ok;
    } catch (e) { return false; }
  }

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
      const admin = await checkIsAdmin(em);
      state.session = { email: em, role: admin ? 'admin' : 'buyer' };
    }
    await refresh();
    client.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT') {
        if (preserveLocalOnNextSignOut) {
          preserveLocalOnNextSignOut = false;
          return;
        }
        state.session = null;
        adminCache = null;
        saveLocal();
      } else if (event === 'PASSWORD_RECOVERY' && session && session.user && session.user.email) {
        const em = normEmail(session.user.email);
        state.session = { email: em, role: 'buyer' };
        saveLocal();
        try { window.dispatchEvent(new CustomEvent('mm-password-recovery')); } catch (e) { /* ignore */ }
      } else if ((event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') && session && session.user && session.user.email) {
        const em = normEmail(session.user.email);
        state.session = { email: em, role: (state.session && state.session.email === em && state.session.role) || 'buyer' };
        checkIsAdmin(em).then(admin => {
          if (state.session && normEmail(state.session.email) === em) {
            state.session.role = admin ? 'admin' : (state.session.role === 'admin' ? 'buyer' : state.session.role);
            saveLocal();
          }
        }).catch(() => {});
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
        .map(p => [p.name, Number(p.price), p.photo || '', p.description || '', p.available !== false, p.section || '', p.id || '']),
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

  const STORE_COLS = 'id,name,cat,town,barangay,tagline,phone,photo,featured,hidden,paused,open_time,close_time,rating,owner_email,verified,verify,photos,slug,created_at';

  /* ---------- shared row mapping for refresh and refreshLive ---------- */
  function applySettings(settings) {
    if (!settings || !settings[0] || !settings[0].data) return;
    const site = { ...state.site, ...settings[0].data };
    // Updated rates: store ₱199, rider and COM Sakay ₱99. Migrate legacy defaults automatically.
    if (!site.price || Number(site.price) === 200 || Number(site.price) === 99) site.price = 199;
    if (!site.riderPrice || Number(site.riderPrice) === 100) site.riderPrice = 99;
    if (site.promo === 'Store owners pay ₱200 a month for a storefront. COM Rider and COM Sakay drivers pay ₱100 a month.') {
      site.promo = 'Store owners pay ₱199 a month for a storefront. COM Rider and COM Sakay drivers pay ₱99 a month.';
    }
    state.site = site;
  }

  const mapRequestRow = r => ({
    id: r.id, store: r.store, owner: r.owner, email: r.email, phone: r.phone,
    cat: r.cat, town: r.town, barangay: r.barangay, tagline: r.tagline,
    status: r.status, reason: r.reason || '', date: r.created_at
  });

  const mapRiderRow = r => ({
    email: r.email, name: r.name, phone: r.phone, town: r.town, vehicle: r.vehicle,
    plate: r.plate, status: r.status, reason: r.reason || '',
    rating: Number(r.rating) || 0, joined: r.joined,
    verified: !!r.verified, verify: publicVerify(r.verify)
  });

  const mapDeliveryRow = d => ({
    id: d.id, storeId: d.store_id, storeName: d.store_name, buyerEmail: d.buyer_email,
    buyerName: d.buyer_name, phone: d.phone, town: d.town, address: d.address,
    note: d.note, fee: d.fee, total: d.total, status: d.status,
    riderEmail: d.rider_email, date: d.created_at,
    orderStatus: d.order_status || (d.status === 'delivered' ? 'completed' : d.status === 'picked' ? 'out_for_delivery' : d.status === 'accepted' ? 'confirmed' : 'placed'),
    fulfillmentMethod: d.fulfillment_method || 'delivery',
    paymentStatus: d.payment_status || 'unpaid',
    instructions: d.instructions || d.note || '', pickupCode: d.pickup_code || '',
    deliveryCode: d.delivery_code || '', cancelReason: d.cancel_reason || '',
    refundStatus: d.refund_status || 'none', completedAt: d.completed_at || '',
    updatedAt: d.updated_at || ''
  });

  const mapRideRow = r => ({
    id: r.id, buyerEmail: r.buyer_email, buyerName: r.buyer_name, phone: r.phone,
    from: r.from_town, to: r.to_town, vehicle: r.vehicle, fare: r.fare,
    status: r.status, driverEmail: r.driver_email, date: r.created_at
  });

  const mapSfReportRow = r => ({
    id: r.id, storeId: r.store_id, reporterEmail: r.reporter_email || '',
    reason: r.reason || '', details: r.details || '', status: r.status || 'open',
    createdAt: r.created_at || '', resolvedBy: r.resolved_by || '', resolvedAt: r.resolved_at || ''
  });

  function attachVerificationDocs(kind, key, rec, docs) {
    rec.verify = rec.verify || { status: 'none' };
    rec.verify.docs = {};
    const matchKey = kind === 'store' ? String(key || '') : normEmail(key);
    (docs || []).filter(d => d.owner_kind === kind && (kind === 'store' ? d.owner_key === matchKey : normEmail(d.owner_key) === matchKey)).forEach(d => {
      rec.verify.docs[d.doc_key] = { name: d.file_name || 'photo.jpg', data: d.data || '', at: d.uploaded_at || '' };
    });
  }

  // One mapping path for both the full refresh and the 12-second admin poll.
  // stores.storefront is read from the storefront_docs view (published, own, or admin only).
  function applyBaseData({ settings, stores, products, reviews, questions, requests, riders, drivers, deliveries, rides, sfReports, docs, sfDocs }) {
    applySettings(settings);
    const sfDocByStore = new Map((sfDocs || []).filter(d => d && d.store_id).map(d => [d.store_id, d]));
    state.stores = stores.map(s => {
      const mapped = mapStore(s, products, reviews, questions);
      const doc = sfDocByStore.get(s.id);
      if (doc) {
        mapped.storefront = doc.storefront && typeof doc.storefront === 'object' ? doc.storefront : {};
        if (doc.slug) mapped.slug = doc.slug;
      } else {
        mapped.storefront = { status: s.hidden ? 'draft' : 'unpublished' };
      }
      return mapped;
    });
    state.storefrontReports = (sfReports || []).map(mapSfReportRow);
    state.requests = requests.map(mapRequestRow);
    state.riders = riders.map(mapRiderRow);
    state.drivers = drivers.map(mapRiderRow);
    state.deliveries = deliveries.map(mapDeliveryRow);
    state.rides = rides.map(mapRideRow);
    state.stores.forEach(s => attachVerificationDocs('store', s.id, s, docs));
    state.riders.forEach(r => attachVerificationDocs('rider', r.email, r, docs));
    state.drivers.forEach(r => attachVerificationDocs('driver', r.email, r, docs));
  }

  // Rebuild the People list from profiles plus the emails we can see in the data.
  // Shared by the full refresh and the live admin poll so new buyers appear
  // without a manual refresh.
  function buildPeopleList(profiles) {
    const people = new Map();
    (profiles || []).forEach(p => {
      const pe = normEmail(p.email);
      if (pe) people.set(pe, { email: pe, name: p.name, pass: '', role: isAdminEmail(pe) ? 'admin' : (p.role || 'buyer') });
    });
    (state.stores || []).forEach(s => {
      const oe = normEmail(s.ownerEmail);
      if (oe && !people.has(oe)) people.set(oe, { email: oe, name: oe.split('@')[0], pass: '', role: 'seller' });
    });
    (state.riders || []).forEach(r => {
      const re = normEmail(r.email);
      if (re && !people.has(re)) people.set(re, { email: re, name: r.name, pass: '', role: 'rider' });
    });
    (state.drivers || []).forEach(r => {
      const de = normEmail(r.email);
      if (de && !people.has(de)) people.set(de, { email: de, name: r.name, pass: '', role: 'driver' });
    });
    return [...people.values()];
  }

  // Shared guard: skip while a save is pending, and recover the admin session
  // before admin reads (RLS hides rows from an anonymous or expired session).
  async function prepareRefresh(opts) {
    if (!online) return false;
    if (!(opts && opts.force) && (syncPending || pushing || pendingPush)) return false;
    if (isAdminEmail(state.session && state.session.email)) {
      const okAdmin = await ensureAdminSession();
      if (!okAdmin) {
        pushWarn('Admin session is not connected to the live database. Refresh skipped.');
        return false;
      }
    }
    return true;
  }

  function makeGet() {
    const get = async (table, columns) => {
      const { data, error } = await client.from(table).select(columns || '*');
      if (error) throw error;
      return data || [];
    };
    return { get };
  }

  async function refresh(opts) {
    if (!(await prepareRefresh(opts))) return false;
    const { get } = makeGet();
    const [settings, stores, products, reviews, requests, riders, drivers, deliveries, rides, favorites, profiles] =
      await Promise.all([
        get('site_settings'), get('stores', STORE_COLS), get('products'), get('reviews'),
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
    let sukiCampaigns = [], sukiAccounts = [], sukiPointsTx = [], sukiStampCards = [], sukiStampTx = [], sukiVouchers = [], sukiVoucherClaims = [], sukiRedemptions = [], sukiAudit = [];
    let productReviews = [], sellerReviews = [], reviewReplies = [], reviewReports = [], customerFeedback = [], reviewModLog = [];
    let promotions = [], promoCodes = [], couponRedemptions = [], campaignEvents = [];
    let analyticsEvents = [], businessAlerts = [], reportRecords = [];
    let orderHistory = [], orderNotes = [], orderIssues = [], orderMessages = [], orderVerifications = [], orderNotifications = [];
    // Phase 3-7 tables load in parallel (one round trip) instead of one by one.
    const one = async (table) => {
      try {
        const r = await client.from(table).select('*');
        return (!r.error && Array.isArray(r.data)) ? r.data : [];
      } catch (e) { return []; }
    };
    [
      sukiCampaigns, sukiAccounts, sukiPointsTx, sukiStampCards, sukiStampTx,
      sukiVouchers, sukiVoucherClaims, sukiRedemptions, sukiAudit,
      productReviews, sellerReviews, reviewReplies, reviewReports, customerFeedback, reviewModLog,
      promotions, promoCodes, couponRedemptions, campaignEvents,
      analyticsEvents, businessAlerts, reportRecords,
      orderHistory, orderNotes, orderIssues, orderMessages, orderVerifications, orderNotifications
    ] = await Promise.all([
      one('suki_campaigns'), one('suki_accounts'), one('suki_points_tx'), one('suki_stamp_cards'), one('suki_stamp_tx'),
      one('suki_vouchers'), one('suki_voucher_claims'), one('suki_redemptions'), one('suki_audit'),
      one('product_reviews'), one('seller_reviews'), one('review_replies'), one('review_reports'), one('customer_feedback'), one('review_moderation_log'),
      one('promotions'), one('promo_codes'), one('coupon_redemptions'), one('campaign_events'),
      one('analytics_events'), one('business_alerts'), one('report_records'),
      one('order_status_history'), one('order_notes'), one('order_issues'), one('order_messages'), one('order_verifications'), one('order_notifications')
    ]);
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
    // Documents: the database sends only the rows this account may read.
    // The admin gets every row. A seller, rider or driver gets only their own.
    let docs = [];
    try {
      const res = await client.from('verification_docs').select('*');
      if (res.error) console.warn('MorionMarket: documents not ready', res.error.message);
      else docs = res.data || [];
    } catch (e) { /* the table is not created yet */ }
    applyBaseData({ settings, stores, products, reviews, questions, requests, riders, drivers, deliveries, rides, sfReports, docs, sfDocs });
    state.qrScans = qrScans.map(r => ({
      id: r.id, storeId: r.store_id, slug: r.slug || '',
      scannedAt: r.scanned_at || '', visitorHash: r.visitor_hash || '',
      device: r.device || '', source: r.source || 'qr'
    }));
    state.sukiCampaigns = sukiCampaigns.map(r => ({
      id: r.id, storeId: r.store_id, name: r.name, description: r.description || '',
      type: r.type, status: r.status, startDate: r.start_date, endDate: r.end_date,
      config: r.config || {}, createdAt: r.created_at, updatedAt: r.updated_at
    }));
    state.sukiAccounts = sukiAccounts.map(r => ({
      id: r.id, customerEmail: r.customer_email, storeId: r.store_id,
      points: Number(r.points) || 0, pendingPoints: Number(r.pending_points) || 0,
      redeemedPoints: Number(r.redeemed_points) || 0, updatedAt: r.updated_at
    }));
    state.sukiPointsTx = sukiPointsTx.map(r => ({
      id: r.id, accountId: r.account_id, storeId: r.store_id, customerEmail: r.customer_email,
      amount: Number(r.amount) || 0, type: r.type, reference: r.reference || '', createdAt: r.created_at
    }));
    state.sukiStampCards = sukiStampCards.map(r => ({
      id: r.id, campaignId: r.campaign_id, customerEmail: r.customer_email, storeId: r.store_id,
      stamps: Number(r.stamps) || 0, target: Number(r.target) || 10, status: r.status,
      createdAt: r.created_at, updatedAt: r.updated_at
    }));
    state.sukiStampTx = sukiStampTx.map(r => ({
      id: r.id, cardId: r.card_id, amount: Number(r.amount) || 1, reference: r.reference || '', createdAt: r.created_at
    }));
    state.sukiVouchers = sukiVouchers.map(r => ({
      id: r.id, storeId: r.store_id, title: r.title, description: r.description || '',
      type: r.type, value: Number(r.value) || 0, minPurchase: Number(r.min_purchase) || 0,
      maxDiscount: Number(r.max_discount) || 0, usageLimit: Number(r.usage_limit) || 0,
      perCustomerLimit: Number(r.per_customer_limit) || 1, validFrom: r.valid_from,
      validTo: r.valid_to, status: r.status, createdAt: r.created_at
    }));
    state.sukiVoucherClaims = sukiVoucherClaims.map(r => ({
      id: r.id, voucherId: r.voucher_id, customerEmail: r.customer_email, status: r.status,
      claimedAt: r.claimed_at, usedAt: r.used_at
    }));
    state.sukiRedemptions = sukiRedemptions.map(r => ({
      id: r.id, customerEmail: r.customer_email, storeId: r.store_id, kind: r.kind,
      reference: r.reference || '', value: Number(r.value) || 0, createdAt: r.created_at
    }));
    state.sukiAudit = sukiAudit.map(r => ({
      id: r.id, actorEmail: r.actor_email, action: r.action, target: r.target || '',
      details: r.details || {}, createdAt: r.created_at
    }));
    // Phase 4 reviews mapping
    state.productReviews = productReviews.map(r => ({
      id: r.id, productId: r.product_id, storeId: r.store_id, customerEmail: r.customer_email,
      customerName: r.customer_name || '', stars: Number(r.stars) || 0, title: r.title || '',
      text: r.text || '', qualityRating: r.quality_rating, serviceRating: r.service_rating,
      deliveryRating: r.delivery_rating, verifiedPurchase: !!r.verified_purchase,
      orderId: r.order_id, photos: Array.isArray(r.photos) ? r.photos : [],
      status: r.status || 'published', createdAt: r.created_at, updatedAt: r.updated_at
    }));
    state.sellerReviews = sellerReviews.map(r => ({
      id: r.id, storeId: r.store_id, customerEmail: r.customer_email,
      customerName: r.customer_name || '', stars: Number(r.stars) || 0, text: r.text || '',
      communicationRating: r.communication_rating, fulfillmentRating: r.fulfillment_rating,
      verifiedPurchase: !!r.verified_purchase, orderId: r.order_id,
      status: r.status || 'published', createdAt: r.created_at, updatedAt: r.updated_at
    }));
    state.reviewReplies = reviewReplies.map(r => ({
      id: r.id, reviewType: r.review_type, reviewId: r.review_id, sellerEmail: r.seller_email,
      storeId: r.store_id, text: r.text || '', createdAt: r.created_at, updatedAt: r.updated_at
    }));
    state.reviewReports = reviewReports.map(r => ({
      id: r.id, reviewType: r.review_type, reviewId: r.review_id, reporterEmail: r.reporter_email,
      reason: r.reason, details: r.details || '', status: r.status || 'pending',
      resolvedBy: r.resolved_by, resolvedAt: r.resolved_at, resolutionNote: r.resolution_note || '',
      createdAt: r.created_at
    }));
    state.customerFeedback = customerFeedback.map(r => ({
      id: r.id, customerEmail: r.customer_email, customerName: r.customer_name || '',
      category: r.category, subject: r.subject || '', text: r.text, status: r.status || 'submitted',
      adminResponse: r.admin_response || '', respondedBy: r.responded_by,
      respondedAt: r.responded_at, createdAt: r.created_at, updatedAt: r.updated_at
    }));
    state.reviewModLog = reviewModLog.map(r => ({
      id: r.id, reviewType: r.review_type, reviewId: r.review_id, moderatorEmail: r.moderator_email,
      action: r.action, reason: r.reason || '', createdAt: r.created_at
    }));
    state.promotions = promotions.map(r => ({
      id: r.id, storeId: r.store_id, sellerEmail: r.seller_email, name: r.name, description: r.description || '',
      type: r.type, status: r.status, discountType: r.discount_type, discountValue: Number(r.discount_value) || 0,
      minPurchase: Number(r.min_purchase) || 0, maxDiscount: r.max_discount != null ? Number(r.max_discount) : null,
      usageLimit: r.usage_limit, perCustomerLimit: Number(r.per_customer_limit) || 1,
      quantityLimit: r.quantity_limit, startAt: r.start_at, endAt: r.end_at, bannerUrl: r.banner_url || '',
      eligibleProducts: Array.isArray(r.eligible_products) ? r.eligible_products : [],
      eligibleCategories: Array.isArray(r.eligible_categories) ? r.eligible_categories : [],
      targetSegments: Array.isArray(r.target_segments) ? r.target_segments : [],
      stackable: !!r.stackable, loyaltyOnly: !!r.loyalty_only,
      createdAt: r.created_at, updatedAt: r.updated_at
    }));
    state.promoCodes = promoCodes.map(r => ({
      id: r.id, promotionId: r.promotion_id, storeId: r.store_id, code: r.code,
      discountType: r.discount_type, discountValue: Number(r.discount_value) || 0,
      minPurchase: Number(r.min_purchase) || 0, maxDiscount: r.max_discount != null ? Number(r.max_discount) : null,
      usageLimit: r.usage_limit, perCustomerLimit: Number(r.per_customer_limit) || 1,
      startAt: r.start_at, endAt: r.end_at, status: r.status || 'active',
      createdAt: r.created_at, updatedAt: r.updated_at
    }));
    state.couponRedemptions = couponRedemptions.map(r => ({
      id: r.id, promoCodeId: r.promo_code_id, promotionId: r.promotion_id, storeId: r.store_id,
      customerEmail: r.customer_email, orderReference: r.order_reference || '',
      discountApplied: Number(r.discount_applied) || 0, redeemedAt: r.redeemed_at
    }));
    state.campaignEvents = campaignEvents.map(r => ({
      id: r.id, promotionId: r.promotion_id, storeId: r.store_id, eventType: r.event_type,
      customerEmail: r.customer_email, productId: r.product_id, metadata: r.metadata || {},
      createdAt: r.created_at
    }));
    state.analyticsEvents = analyticsEvents.map(r => ({
      id: r.id, storeId: r.store_id, eventType: r.event_type, customerEmail: r.customer_email,
      productId: r.product_id, source: r.source, metadata: r.metadata || {}, createdAt: r.created_at
    }));
    state.businessAlerts = businessAlerts.map(r => ({
      id: r.id, storeId: r.store_id, alertType: r.alert_type, severity: r.severity,
      message: r.message, metadata: r.metadata || {}, read: !!r.read, createdAt: r.created_at
    }));
    state.reportRecords = reportRecords.map(r => ({
      id: r.id, storeId: r.store_id, reportType: r.report_type, requestedBy: r.requested_by,
      dateFrom: r.date_from, dateTo: r.date_to, createdAt: r.created_at
    }));
    // Phase 7 orders mapping
    state.orderHistory = orderHistory.map(r => ({
      id: r.id, orderId: r.order_id, fromStatus: r.from_status || '', toStatus: r.to_status,
      actorEmail: r.actor_email || '', actorRole: r.actor_role || '', note: r.note || '', createdAt: r.created_at
    }));
    state.orderNotes = orderNotes.map(r => ({
      id: r.id, orderId: r.order_id, authorEmail: r.author_email || '', note: r.note, createdAt: r.created_at
    }));
    state.orderIssues = orderIssues.map(r => ({
      id: r.id, orderId: r.order_id, reporterEmail: r.reporter_email || '', reporterRole: r.reporter_role || 'customer',
      reason: r.reason, details: r.details || '', status: r.status || 'open', resolution: r.resolution || '',
      createdAt: r.created_at, resolvedAt: r.resolved_at || ''
    }));
    state.orderMessages = orderMessages.map(r => ({
      id: r.id, orderId: r.order_id, senderEmail: r.sender_email || '', senderRole: r.sender_role || '',
      message: r.message, createdAt: r.created_at
    }));
    state.orderVerifications = orderVerifications.map(r => ({
      id: r.id, orderId: r.order_id, kind: r.kind || 'pickup', code: r.code || '',
      verifiedBy: r.verified_by || '', verifiedAt: r.verified_at
    }));
    state.orderNotifications = orderNotifications.map(r => ({
      id: r.id, orderId: r.order_id, recipientEmail: r.recipient_email || '', eventType: r.event_type,
      title: r.title, body: r.body || '', dedupeKey: r.dedupe_key || '', read: !!r.read, createdAt: r.created_at
    }));
    state.favorites = favorites.map(f => ({ email: f.user_email, id: f.store_id }));

    // People list: profiles plus the emails we can see in the data.
    state.users = buildPeopleList(profiles);

    if (state.session && state.session.email) {
      const se = normEmail(state.session.email);
      const me = state.users.find(u => normEmail(u.email) === se);
      state.session.email = se;
      state.session.role = isAdminEmail(se) ? 'admin' : ((me && me.role && me.role !== 'admin') ? me.role : 'buyer');
    }
    saveLocal();
    if (state.session && isAdminEmail(state.session.email)) {
      const adminEm = normEmail(state.session.email);
      const me = state.users.find(u => normEmail(u.email) === adminEm);
      if (!me) state.users.push({ email: adminEm, name: 'Lemuel Benjamin Malate', pass: '', role: 'admin' });
    }
    return true;
  }

  // Light poll for the admin dashboard. It loads only the base marketplace
  // tables the dashboard shows live. The heavy module tables (suki, reviews,
  // promotions, analytics, orders, messages) stay untouched until a manual
  // Refresh or a full page load. Any failed read skips the whole update so the
  // dashboard keeps its current data instead of showing empty lists.
  async function refreshLive() {
    if (!(await prepareRefresh())) return false;
    const { get } = makeGet();
    let rows;
    try {
      rows = await Promise.all([
        get('site_settings'), get('stores', STORE_COLS), get('products'), get('reviews'),
        get('store_questions'), get('store_requests'), get('riders'), get('drivers'),
        get('deliveries'), get('rides'), get('storefront_reports'), get('verification_docs'),
        get('storefront_docs', 'store_id,slug,storefront')
      ]);
    } catch (e) {
      console.warn('MorionMarket: live refresh skipped', e && e.message);
      return false;
    }
    const [settings, stores, products, reviews, questions, requests, riders, drivers, deliveries, rides, sfReports, docs, sfDocs] = rows;
    applyBaseData({ settings, stores, products, reviews, questions, requests, riders, drivers, deliveries, rides, sfReports, docs, sfDocs });
    // Keep the People list (including new buyers) fresh on the live poll.
    let profiles = [];
    try {
      const pRes = await client.from('profiles').select('*');
      if (!pRes.error && Array.isArray(pRes.data)) profiles = pRes.data;
    } catch (e) { /* profiles table may not exist yet */ }
    state.users = buildPeopleList(profiles);
    if (state.session && state.session.email) {
      const se = normEmail(state.session.email);
      const me = state.users.find(u => normEmail(u.email) === se);
      state.session.email = se;
      state.session.role = isAdminEmail(se) ? 'admin' : ((me && me.role && me.role !== 'admin') ? me.role : 'buyer');
    }
    if (state.session && isAdminEmail(state.session.email)) {
      const adminEm = normEmail(state.session.email);
      const me = state.users.find(u => normEmail(u.email) === adminEm);
      if (!me) state.users.push({ email: adminEm, name: 'Lemuel Benjamin Malate', pass: '', role: 'admin' });
    }
    saveLocal();
    return true;
  }

  /* ---------- auth ---------- */
  async function adoptSession(tokens, opts) {
    if (!online || !client) return { ok: false, error: 'Supabase is not ready.' };
    const access_token = tokens && tokens.access_token;
    const refresh_token = tokens && tokens.refresh_token;
    if (!access_token || !refresh_token) return { ok: false, error: 'No Supabase admin session tokens.' };
    const { data, error } = await client.auth.setSession({ access_token, refresh_token });
    if (error) return { ok: false, error: error.message || 'Could not start the Supabase admin session.' };
    const em = normEmail(data && data.user && data.user.email);
    if (em) {
      adminCache = null;
      const admin = await checkIsAdmin(em);
      state.session = { email: em, role: admin ? 'admin' : 'buyer' };
      if (admin) await recordSecurityEvent('login_success', em, 'Admin sign-in');
    }
    if (!(opts && opts.skipRefresh)) await refresh({ force: true });
    return { ok: true };
  }

  // Explicit admin deletes need the same recovered admin session as push().
  async function adminDeleteReady() {
    if (!(await ensureAdminSession())) {
      pushWarn('Admin session is not connected to the live database. Delete skipped.');
      return false;
    }
    return true;
  }

  // Admin writes need a real Supabase session whose JWT passes is_admin().
  // If the browser has none (or a buyer session), recover one from the server
  // owner session before push() sends the changes.
  async function ensureAdminSession() {
    if (!online || !client) return false;
    try {
      const { data } = await client.auth.getSession();
      const cur = data && data.session;
      const curEmail = normEmail(cur && cur.user && cur.user.email);
      if (curEmail && await checkIsAdmin(curEmail)) return true;
      if (typeof fetch !== 'function') return false;
      const r = await fetch('/api/digital/auth/session?supabaseSession=1', {
        credentials: 'same-origin',
        headers: { Accept: 'application/json' }
      });
      if (!r || !r.ok) return false;
      const body = await r.json().catch(() => ({}));
      if (!body || !body.supabaseSession) return false;
      const out = await adoptSession(body.supabaseSession, { skipRefresh: true });
      return !!(out && out.ok);
    } catch (e) { return false; }
  }

  async function signIn(email, pass) {
    if (!online) return { ok: false, error: 'Supabase is not set up yet.' };
    const { data, error } = await client.auth.signInWithPassword({ email, password: pass });
    if (error) {
      await recordLoginFailure(email, error.message || 'Sign-in failed');
      return { ok: false, error: error.message };
    }
    const em = normEmail(data.user.email);
    const admin = await checkIsAdmin(em);
    // Keep a profile row for every signed-in buyer so their name and account
    // show correctly on other devices and in the admin People list. Accounts
    // created while email confirmation is on never reached signUp's upsert.
    if (!admin && data.user && data.user.id) {
      try {
        const metaName = String((data.user.user_metadata && data.user.user_metadata.name) || '').trim();
        const { error: profErr } = await client.from('profiles').upsert({
          id: data.user.id,
          email: em,
          name: metaName || em.split('@')[0],
          role: 'buyer'
        }, { onConflict: 'id' });
        if (profErr) console.warn('MorionMarket: profile not saved', profErr.message);
      } catch (e) { console.warn('MorionMarket: profile not saved', e && e.message); }
    }
    // Admins are tracked in admin_users; make sure they also have a profile
    // row so they appear in the People list on every device.
    if (admin && data.user && data.user.id) {
      try {
        const metaName = String((data.user.user_metadata && data.user.user_metadata.name) || '').trim() || 'Lemuel Benjamin Malate';
        const { error: profErr } = await client.from('profiles').upsert({
          id: data.user.id,
          email: em,
          name: metaName,
          role: 'admin'
        }, { onConflict: 'id' });
        if (profErr) console.warn('MorionMarket: admin profile not saved', profErr.message);
      } catch (e) { console.warn('MorionMarket: admin profile not saved', e && e.message); }
    }
    state.session = { email: em, role: admin ? 'admin' : 'buyer' };
    await recordSecurityEvent('login_success', em, 'Password sign-in');
    await refresh();
    return { ok: true };
  }

  async function signUp(email, pass, name) {
    if (!online) return { ok: false, error: 'Supabase is not set up yet.' };
    // Email confirmation is on in the live project and the built-in mailer
    // rate-limits sign-ups, so the account is never created. Create it already
    // confirmed through the server (service role), then sign in for a session.
    let createdOnServer = false;
    try {
      if (typeof fetch === 'function' && typeof location !== 'undefined' && location.protocol !== 'file:') {
        const r = await fetch('/api/digital/auth/signup', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ email, password: pass, name: name || email.split('@')[0] })
        });
        const body = await r.json().catch(() => ({}));
        if (r.status === 409) return { ok: false, error: body.error || 'Account already exists. Sign in instead.' };
        if (r.ok && body && body.ok) createdOnServer = true;
      }
    } catch (e) { /* fall back to direct Supabase sign-up */ }
    let data, error;
    if (createdOnServer) {
      const out = await client.auth.signInWithPassword({ email, password: pass });
      data = out.data; error = out.error;
    } else {
      const out = await client.auth.signUp({
        email, password: pass, options: { data: { name: name || email } }
      });
      data = out.data; error = out.error;
    }
    if (error) {
      const m = String(error.message || '');
      if (/rate limit/i.test(m)) return { ok: false, error: 'Sign-up is busy right now. Try again in a minute.' };
      return { ok: false, error: m || 'Sign up failed.' };
    }
    if (!data.session) {
      return { ok: false, error: 'Check your email for the confirm link, then sign in.' };
    }
    const em = normEmail(data.user.email);
    // Sign-up is buyer-only; admin accounts are created elsewhere.
    state.session = { email: em, role: 'buyer' };
    // Keep a profile row for the new buyer. A failed write here must not undo
    // a successful sign-up, so it is best-effort.
    try {
      const { error: profErr } = await client.from('profiles').upsert({
        id: data.user.id, email: em, name: name || em, role: 'buyer'
      }, { onConflict: 'id' });
      if (profErr) console.warn('MorionMarket: buyer profile not saved', profErr.message);
    } catch (e) { console.warn('MorionMarket: buyer profile not saved', e && e.message); }
    try { await recordSecurityEvent('login_success', em, 'Account created'); } catch (e) { console.warn('MorionMarket: security event not recorded', e && e.message); }
    try { await refresh(); } catch (e) { console.warn('MorionMarket: refresh after sign-up failed', e && e.message); }
    return { ok: true };
  }

  async function signOut(opts) {
    const keepLocal = !!(opts && opts.keepLocal);
    if (online && client) {
      const leaving = state.session && state.session.email ? normEmail(state.session.email) : '';
      if (leaving) await recordSecurityEvent('logout', leaving, keepLocal ? 'Switched account' : 'Signed out');
      // Flush pending writes before the session ends.
      await flushPush();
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

  /* ---------- password reset (email link) ---------- */
  async function requestPasswordReset(email) {
    if (!online || !client) return { ok: false, error: 'Password reset needs the live database.' };
    const em = normEmail(email);
    if (!em || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) return { ok: false, error: 'Use a valid email address.' };
    try {
      let opts;
      try { if (typeof location !== 'undefined' && location.origin) opts = { redirectTo: location.origin + '/' }; } catch (e) { /* ignore */ }
      const { error } = await client.auth.resetPasswordForEmail(em, opts);
      if (error) {
        const m = String(error.message || '');
        if (/rate limit|too many/i.test(m)) return { ok: false, error: 'Too many reset emails. Wait a few minutes and try again.' };
        return { ok: false, error: m || 'Could not send the reset email.' };
      }
      return { ok: true };
    } catch (e) {
      return { ok: false, error: (e && e.message) || 'Could not send the reset email.' };
    }
  }

  async function updatePassword(pass) {
    if (!online || !client) return { ok: false, error: 'Password reset needs the live database.' };
    const p = String(pass || '');
    if (p.length < 6) return { ok: false, error: 'Use a password of 6 or more characters.' };
    try {
      const { data, error } = await client.auth.updateUser({ password: p });
      if (error) {
        const m = String(error.message || '');
        if (/different from the old/i.test(m)) return { ok: false, error: 'Use a password that is different from your old password.' };
        if (/auth session missing|session.*(not found|expired)|invalid.*session/i.test(m)) return { ok: false, error: 'Open the reset link from your email again. The link is old or already used.' };
        return { ok: false, error: m || 'Could not save the new password.' };
      }
      const em = normEmail((data && data.user && data.user.email) || (state.session && state.session.email));
      if (em) {
        state.session = { email: em, role: (state.session && state.session.email === em && state.session.role) || 'buyer' };
        try { if (await checkIsAdmin(em)) state.session.role = 'admin'; } catch (e) { /* ignore */ }
        saveLocal();
        try { await recordSecurityEvent('password_reset', em, 'Password reset from email link'); } catch (e) { /* ignore */ }
      }
      return { ok: true };
    } catch (e) {
      return { ok: false, error: (e && e.message) || 'Could not save the new password.' };
    }
  }

  /* ---------- store owner sign-in: account with confirmation email ---------- */
  function emailRedirectUrl() {
    try { if (typeof location !== 'undefined' && location.origin) return location.origin + '/'; } catch (e) { /* ignore */ }
    return undefined;
  }

  // An approved store owner with no account yet: create the Supabase account
  // through the normal sign-up so Supabase sends the confirmation email. The
  // account stays inactive until the owner opens the link in that email.
  async function signUpForOwner(email, pass, name) {
    if (!online || !client) return { ok: false, error: 'Supabase is not set up yet.' };
    const em = normEmail(email);
    const opts = { data: { name: name || em.split('@')[0] } };
    const redirect = emailRedirectUrl();
    if (redirect) opts.emailRedirectTo = redirect;
    let data, error;
    try {
      const out = await client.auth.signUp({ email: em, password: pass, options: opts });
      data = out.data; error = out.error;
    } catch (e) {
      return { ok: false, error: (e && e.message) || 'Could not create the account.' };
    }
    if (error) {
      const m = String(error.message || '');
      if (/rate limit|too many/i.test(m)) return { ok: false, error: 'Too many emails sent. Wait a few minutes and try again.' };
      if (/already|registered|exists/i.test(m)) return { ok: false, exists: true, error: 'This email already has an account. Check the password, or use Forgot password.' };
      if (/password/i.test(m) && /(least|characters|weak|length)/i.test(m)) return { ok: false, error: 'Use a password of 6 or more characters.' };
      return { ok: false, error: m || 'Could not create the account.' };
    }
    // Supabase hides existing accounts: an existing email comes back with an
    // empty identities list and no session.
    const identities = data && data.user && Array.isArray(data.user.identities) ? data.user.identities : null;
    if (!data || !data.session) {
      if (identities && identities.length === 0) {
        return { ok: false, exists: true, error: 'This email already has an account. Check the password, or use Forgot password.' };
      }
      return { ok: true, needsConfirm: true };
    }
    // Email confirmation is off on this project: the user is signed in already.
    const emr = normEmail((data.user && data.user.email) || em);
    state.session = { email: emr, role: 'buyer' };
    saveLocal();
    try { await refresh(); } catch (e) { /* ignore */ }
    return { ok: true, needsConfirm: false };
  }

  async function resendConfirmation(email) {
    if (!online || !client) return { ok: false, error: 'Confirmation email needs the live database.' };
    const em = normEmail(email);
    if (!em) return { ok: false, error: 'Enter your email first.' };
    try {
      const opts = {};
      const redirect = emailRedirectUrl();
      if (redirect) opts.emailRedirectTo = redirect;
      const { error } = await client.auth.resend({ type: 'signup', email: em, options: opts });
      if (error) {
        const m = String(error.message || '');
        if (/rate limit|too many/i.test(m)) return { ok: false, error: 'Too many emails sent. Wait a few minutes and try again.' };
        return { ok: false, error: m || 'Could not resend the confirmation email.' };
      }
      return { ok: true };
    } catch (e) {
      return { ok: false, error: (e && e.message) || 'Could not resend the confirmation email.' };
    }
  }

  /* ---------- write back ---------- */
  function queuePush() {
    if (!online) return;
    syncPending = true;
    clearTimeout(pushTimer);
    pushTimer = setTimeout(() => { pushTimer = null; push(state); }, 700);
  }

  async function flushPush() {
    if (!online) return;
    clearTimeout(pushTimer);
    pushTimer = null;
    // Wait for any in-flight or queued push to finish before the page goes away.
    let guard = 0;
    while (syncPending || pushing || pendingPush) {
      if (!pushing && syncPending) {
        await push(state);
      } else {
        await new Promise(resolve => setTimeout(resolve, 50));
      }
      guard += 1;
      if (guard > 200) break;
    }
  }

  if (typeof window !== 'undefined' && typeof document !== 'undefined') {
    const flushOnHide = () => { flushPush().catch(() => {}); };
    window.addEventListener('pagehide', flushOnHide);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') flushOnHide();
    });
  }

  const idList = arr => '(' + arr.map(x => String(x).replace(/[(),]/g, '')).join(',') + ')';

  async function push(s) {
    if (!online) return;
    if (pushing) { pendingPush = true; return; }
    pushing = true;
    try {
      const me = s.session && normEmail(s.session.email);
      const admin = isAdminEmail(me);
      if (admin) {
        const okAdminSession = await ensureAdminSession();
        if (!okAdminSession) pushWarn('Admin session is not connected to the live database. Changes may not be saved.');
        const stRes = await client.from('site_settings').upsert({ id: 1, data: s.site });
        showErr('Site design not saved', stRes);
      }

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
          up = await client.from('stores').upsert(rows);
          msg = (up.error && up.error.message) || '';
        }
        if (msg) pushWarn('Store not saved: ' + msg);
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
      // Deletes are explicit (deleteStore / deleteProduct / deleteRequest /
      // deleteApplication). Never delete rows that are missing from a local
      // list: a stale dashboard would wipe new data from other sessions.
      const products = [];
      writableStores.forEach(x => {
        (x.products || []).forEach((p, j) => {
          const row = {
            store_id: x.id, name: p[0], price: Number(p[1]) || 0, position: j,
            photo: p[2] || '', description: p[3] || '', available: p[4] !== false,
            section: p[5] || ''
          };
          if (p[6]) row.id = p[6];
          products.push(row);
        });
      });
      if (products.length) {
        let pRes = await client.from('products').upsert(products).select();
        let pMsg = (pRes && pRes.error && pRes.error.message) || '';
        if (pMsg && /description|available|section/i.test(pMsg)) {
          pRes = await client.from('products').upsert(products.map(({ description, available, section, ...rest }) => rest)).select();
          pMsg = (pRes && pRes.error && pRes.error.message) || '';
        }
        if (pMsg) pushWarn('Product not saved: ' + pMsg);
        // write back generated ids
        if (pRes && Array.isArray(pRes.data)) {
          const byKey = new Map();
          pRes.data.forEach(r => byKey.set(r.store_id + '|' + r.position, r.id));
          writableStores.forEach(x => {
            (x.products || []).forEach((p, j) => {
              const id = byKey.get(x.id + '|' + j);
              if (id) { if (!Array.isArray(p)) return; p[6] = id; }
            });
          });
        }
      }
      // Insert only reviews that are not in the database yet. Admin saves no
      // longer delete and re-insert every review, so nothing is wiped.
      const reviewStoreIds = writableStores.map(x => x.id);
      const reviewRows = [];
      writableStores.forEach(x => {
        (x.reviews || []).forEach(v => reviewRows.push({
          store_id: x.id, by_name: v.by, stars: Number(v.stars) || 5, text: v.text,
          created_at: v.date || new Date().toISOString().slice(0, 10)
        }));
      });
      if (reviewStoreIds.length && reviewRows.length) {
        try {
          const reviewSig = r => [r.store_id, r.by_name, Number(r.stars), r.text || '', String(r.created_at || '').slice(0, 10)].join('|');
          const { data: existingReviews } = await client.from('reviews')
            .select('store_id,by_name,stars,text,created_at').in('store_id', reviewStoreIds);
          const seen = new Set((existingReviews || []).map(reviewSig));
          const fresh = reviewRows.filter(r => !seen.has(reviewSig(r)));
          if (fresh.length) {
            const revRes = await client.from('reviews').insert(fresh);
            showErr('Review not saved', revRes);
          }
        } catch (e) { console.warn('MorionMarket: reviews sync skipped', e && e.message); }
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

      // A guest can send a store request without an account. Only pending
      // (new) requests are pushed by non-admins; approved/rejected rows are
      // managed by the admin and must not be re-pushed (they would violate
      // the store_requests RLS policy and make the whole save fail).
      const writableRequests = admin ? s.requests : s.requests.filter(r => {
        const re = normEmail(r.email);
        if (!re) return false;
        return r.status === 'pending';
      });
      if (writableRequests.length) {
        const requestRows = writableRequests.map(r => ({
          id: r.id, store: r.store, owner: r.owner, email: r.email, phone: r.phone,
          cat: r.cat, town: r.town, barangay: r.barangay, tagline: r.tagline,
          status: r.status, reason: r.reason || '', created_at: r.date
        }));
        // Only the admin has a SELECT policy on store_requests. ON CONFLICT
        // (upsert / ignoreDuplicates) needs SELECT, so a non-admin upsert fails
        // RLS with 42501. Guests and buyers use a plain insert. A duplicate id
        // means the row is already saved, so it is not an error.
        const rqRes = admin
          ? await client.from('store_requests').upsert(requestRows)
          : await client.from('store_requests').insert(requestRows);
        if (rqRes && rqRes.error) {
          const rqCode = String(rqRes.error.code || '');
          const rqMsg = String(rqRes.error.message || '');
          const alreadySaved = rqCode === '23505' || /duplicate key/i.test(rqMsg);
          if (!alreadySaved) showErr('Store request not saved', rqRes);
        }
      }

      const writableRiders = admin ? s.riders : s.riders.filter(r => normEmail(r.email) === me);
      if (writableRiders.length) {
        const rdRes = await client.from('riders').upsert(writableRiders.map(r => ({
          email: r.email, name: r.name, phone: r.phone, town: r.town, vehicle: r.vehicle,
          plate: r.plate, status: r.status, reason: r.reason || '',
          rating: Number(r.rating) || 0, joined: r.joined,
          verified: !!r.verified, verify: publicVerify(r.verify)
        })));
        showErr('Rider application not saved', rdRes);
      }
      const writableDrivers = admin ? s.drivers : s.drivers.filter(r => normEmail(r.email) === me);
      if (writableDrivers.length) {
        const dvRes = await client.from('drivers').upsert(writableDrivers.map(r => ({
          email: r.email, name: r.name, phone: r.phone, town: r.town, vehicle: r.vehicle,
          plate: r.plate, status: r.status, reason: r.reason || '',
          rating: Number(r.rating) || 0, joined: r.joined,
          verified: !!r.verified, verify: publicVerify(r.verify)
        })));
        showErr('Driver application not saved', dvRes);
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

      const myOrderStoreIds = (s.stores || []).filter(st => normEmail(st.ownerEmail) === me).map(st => st.id);
      const writableDeliveries = admin ? s.deliveries : s.deliveries.filter(d => normEmail(d.buyerEmail) === me || normEmail(d.riderEmail) === me || d.status === 'requested' || myOrderStoreIds.includes(d.storeId));
      if (writableDeliveries.length) {
        const delRes = await client.from('deliveries').upsert(writableDeliveries.map(d => ({
          id: d.id, store_id: d.storeId, store_name: d.storeName, buyer_email: d.buyerEmail || '',
          buyer_name: d.buyerName, phone: d.phone, town: d.town, address: d.address,
          note: d.note || '', fee: Number(d.fee) || 0, total: Number(d.total) || 0,
          status: d.status, rider_email: d.riderEmail || '', created_at: d.date,
          order_status: d.orderStatus || 'placed', fulfillment_method: d.fulfillmentMethod || 'delivery',
          payment_status: d.paymentStatus || 'unpaid', instructions: d.instructions || '',
          pickup_code: d.pickupCode || null, delivery_code: d.deliveryCode || null,
          cancel_reason: d.cancelReason || null, refund_status: d.refundStatus || 'none',
          completed_at: d.completedAt || null, updated_at: d.updatedAt || new Date().toISOString()
        })));
        showErr('Order not saved', delRes);
      }
      // Phase 7 orders push (additive, session-guarded)
      try {
        const oh = (s.orderHistory || []);
        if (oh.length) await client.from('order_status_history').upsert(oh.map(r => ({
          id: r.id, order_id: r.orderId, from_status: r.fromStatus || null, to_status: r.toStatus,
          actor_email: r.actorEmail || '', actor_role: r.actorRole || '', note: r.note || '',
          created_at: r.createdAt
        })), { ignoreDuplicates: true });
        const on = (s.orderNotes || []);
        if (on.length) await client.from('order_notes').upsert(on.map(r => ({
          id: r.id, order_id: r.orderId, author_email: r.authorEmail || '', note: r.note, created_at: r.createdAt
        })), { ignoreDuplicates: true });
        const oi = (s.orderIssues || []);
        if (oi.length) await client.from('order_issues').upsert(oi.map(r => ({
          id: r.id, order_id: r.orderId, reporter_email: r.reporterEmail || '', reporter_role: r.reporterRole || 'customer',
          reason: r.reason, details: r.details || '', status: r.status || 'open', resolution: r.resolution || '',
          created_at: r.createdAt, resolved_at: r.resolvedAt || null
        })));
        const om = (s.orderMessages || []);
        if (om.length) await client.from('order_messages').upsert(om.map(r => ({
          id: r.id, order_id: r.orderId, sender_email: r.senderEmail || '', sender_role: r.senderRole || '',
          message: r.message, created_at: r.createdAt
        })), { ignoreDuplicates: true });
        const ov = (s.orderVerifications || []);
        if (ov.length) await client.from('order_verifications').upsert(ov.map(r => ({
          id: r.id, order_id: r.orderId, kind: r.kind || 'pickup', code: r.code || '',
          verified_by: r.verifiedBy || '', verified_at: r.verifiedAt
        })), { ignoreDuplicates: true });
        const oN = (s.orderNotifications || []);
        if (oN.length) await client.from('order_notifications').upsert(oN.map(r => ({
          id: r.id, order_id: r.orderId, recipient_email: r.recipientEmail || '', event_type: r.eventType,
          title: r.title, body: r.body || '', dedupe_key: r.dedupeKey || '', read: !!r.read, created_at: r.createdAt
        })), { ignoreDuplicates: true });
      } catch (e) { console.warn('MorionMarket: order sync skipped', e && e.message); }
      const writableRides = admin ? s.rides : s.rides.filter(r => r.status === 'requested' || normEmail(r.driverEmail) === me);
      if (writableRides.length) {
        const rideRes = await client.from('rides').upsert(writableRides.map(r => ({
          id: r.id, buyer_email: r.buyerEmail || '', buyer_name: r.buyerName, phone: r.phone,
          from_town: r.from, to_town: r.to, vehicle: r.vehicle, fare: Number(r.fare) || 0,
          status: r.status, driver_email: r.driverEmail || '', created_at: r.date
        })));
        showErr('Ride not saved', rideRes);
      }

      if (me) {
        await client.from('favorites').delete().eq('user_email', me);
        const mine = s.favorites.filter(f => normEmail(f.email) === me);
        if (mine.length) {
          await client.from('favorites').insert(mine.map(f => ({ user_email: normEmail(f.email), store_id: f.id })));
        }
      }

      // Suki Rewards push (best-effort, additive).
      try {
        let sukiSession = null;
        try { const { data: sd } = await client.auth.getSession(); sukiSession = sd && sd.session; } catch (e) { sukiSession = null; }
        if (!sukiSession) { /* demo mode: keep local only */ }
        else {
        const wStores = admin ? s.stores.map(x => x.id) : (s.stores.filter(x => normEmail(x.ownerEmail) === me).map(x => x.id));
        // campaigns
        const camps = (s.sukiCampaigns || []).filter(c => admin || wStores.includes(c.storeId));
        if (camps.length) await client.from('suki_campaigns').upsert(camps.map(c => ({
          id: c.id, store_id: c.storeId, name: c.name, description: c.description || '',
          type: c.type, status: c.status, start_date: c.startDate || null, end_date: c.endDate || null,
          config: c.config || {}, updated_at: new Date().toISOString()
        })));
        // accounts (all for writable stores or own)
        const accts = (s.sukiAccounts || []).filter(a => admin || wStores.includes(a.storeId) || normEmail(a.customerEmail) === me);
        if (accts.length) await client.from('suki_accounts').upsert(accts.map(a => ({
          id: a.id, customer_email: a.customerEmail, store_id: a.storeId,
          points: Number(a.points) || 0, pending_points: Number(a.pendingPoints) || 0,
          redeemed_points: Number(a.redeemedPoints) || 0, updated_at: new Date().toISOString()
        })));
        // points tx
        const pts = (s.sukiPointsTx || []).filter(t => admin || wStores.includes(t.storeId) || normEmail(t.customerEmail) === me);
        if (pts.length) await client.from('suki_points_tx').upsert(pts.map(t => ({
          id: t.id, account_id: t.accountId, store_id: t.storeId, customer_email: t.customerEmail,
          amount: Number(t.amount) || 0, type: t.type, reference: t.reference || '', created_at: t.createdAt || new Date().toISOString()
        })));
        // stamp cards
        const scs = (s.sukiStampCards || []).filter(c => admin || wStores.includes(c.storeId) || normEmail(c.customerEmail) === me);
        if (scs.length) await client.from('suki_stamp_cards').upsert(scs.map(c => ({
          id: c.id, campaign_id: c.campaignId, customer_email: c.customerEmail, store_id: c.storeId,
          stamps: Number(c.stamps) || 0, target: Number(c.target) || 10, status: c.status,
          updated_at: new Date().toISOString()
        })));
        // stamp tx (best effort by card ownership)
        const sts = (s.sukiStampTx || []);
        if (sts.length) await client.from('suki_stamp_tx').upsert(sts.map(t => ({
          id: t.id, card_id: t.cardId, amount: Number(t.amount) || 1, reference: t.reference || '', created_at: t.createdAt || new Date().toISOString()
        }))).then(() => {}).catch(() => {});
        // vouchers
        const vchs = (s.sukiVouchers || []).filter(v => admin || wStores.includes(v.storeId));
        if (vchs.length) await client.from('suki_vouchers').upsert(vchs.map(v => ({
          id: v.id, store_id: v.storeId, title: v.title, description: v.description || '',
          type: v.type, value: Number(v.value) || 0, min_purchase: Number(v.minPurchase) || 0,
          max_discount: Number(v.maxDiscount) || 0, usage_limit: Number(v.usageLimit) || 0,
          per_customer_limit: Number(v.perCustomerLimit) || 1, valid_from: v.validFrom || null,
          valid_to: v.validTo || null, status: v.status, created_at: v.createdAt || new Date().toISOString()
        })));
        // voucher claims
        const vcs = (s.sukiVoucherClaims || []).filter(c => admin || normEmail(c.customerEmail) === me || wStores.some(sid => (s.sukiVouchers||[]).find(v=>v.id===c.voucherId && v.storeId===sid)));
        if (vcs.length) await client.from('suki_voucher_claims').upsert(vcs.map(c => ({
          id: c.id, voucher_id: c.voucherId, customer_email: c.customerEmail, status: c.status,
          claimed_at: c.claimedAt || new Date().toISOString(), used_at: c.usedAt || null
        })));
        // redemptions
        const rds = (s.sukiRedemptions || []).filter(r => admin || normEmail(r.customerEmail) === me || wStores.includes(r.storeId));
        if (rds.length) await client.from('suki_redemptions').upsert(rds.map(r => ({
          id: r.id, customer_email: r.customerEmail, store_id: r.storeId, kind: r.kind,
          reference: r.reference || '', value: Number(r.value) || 0,           created_at: r.createdAt || new Date().toISOString()
        })), { ignoreDuplicates: true });

        // audit (admin only write all)
        if (admin) {
          const aus = (s.sukiAudit || []);
          if (aus.length) await client.from('suki_audit').upsert(aus.map(a => ({
            id: a.id, actor_email: a.actorEmail, action: a.action, target: a.target || '',
            details: a.details || {}, created_at: a.createdAt || new Date().toISOString()
          })));
        }
        } // end sukiSession else
      } catch (e) { console.warn('MorionMarket: suki sync skipped', e && e.message); }
      // Phase 4 reviews sync (best-effort, only when a real Supabase session exists)
      try {
        let realSession = null;
        try { const { data: sd } = await client.auth.getSession(); realSession = sd && sd.session; } catch (e) { realSession = null; }
        const pres = (s.productReviews || []);
        const srev = (s.sellerReviews || []);
        const rrep = (s.reviewReplies || []);
        const rreport = (s.reviewReports || []);
        const cfb = (s.customerFeedback || []);
        const rmod = (s.reviewModLog || []);
        if (!realSession) { /* demo mode: keep local only */ }
        else {
        if (pres.length) await client.from('product_reviews').upsert(pres.map(r => ({
          id: r.id, product_id: r.productId, store_id: r.storeId, customer_email: r.customerEmail,
          customer_name: r.customerName || '', stars: r.stars, title: r.title || '',
          text: r.text || '', quality_rating: r.qualityRating, service_rating: r.serviceRating,
          delivery_rating: r.deliveryRating, verified_purchase: !!r.verifiedPurchase,
          order_id: r.orderId, photos: r.photos || [], status: r.status || 'published'
        })), { ignoreDuplicates: true });
        if (srev.length) await client.from('seller_reviews').upsert(srev.map(r => ({
          id: r.id, store_id: r.storeId, customer_email: r.customerEmail,
          customer_name: r.customerName || '', stars: r.stars, text: r.text || '',
          communication_rating: r.communicationRating, fulfillment_rating: r.fulfillmentRating,
          verified_purchase: !!r.verifiedPurchase, order_id: r.orderId, status: r.status || 'published'
        })), { ignoreDuplicates: true });
        if (rrep.length) await client.from('review_replies').upsert(rrep.map(r => ({
          id: r.id, review_type: r.reviewType, review_id: r.reviewId, seller_email: r.sellerEmail,
          store_id: r.storeId, text: r.text || ''
        })), { ignoreDuplicates: true });
        if (rreport.length) await client.from('review_reports').upsert(rreport.map(r => ({
          id: r.id, review_type: r.reviewType, review_id: r.reviewId, reporter_email: r.reporterEmail,
          reason: r.reason, details: r.details || '', status: r.status || 'pending',
          resolved_by: r.resolvedBy, resolved_at: r.resolvedAt, resolution_note: r.resolutionNote || ''
        })), { ignoreDuplicates: true });
        if (cfb.length) await client.from('customer_feedback').upsert(cfb.map(r => ({
          id: r.id, customer_email: r.customerEmail, customer_name: r.customerName || '',
          category: r.category, subject: r.subject || '', text: r.text, status: r.status || 'submitted',
          admin_response: r.adminResponse || '', responded_by: r.respondedBy,
          responded_at: r.respondedAt
        })), { ignoreDuplicates: true });
        if (rmod.length) await client.from('review_moderation_log').upsert(rmod.map(r => ({
          id: r.id, review_type: r.reviewType, review_id: r.reviewId,
          moderator_email: r.moderatorEmail, action: r.action, reason: r.reason || ''
        })), { ignoreDuplicates: true });
        // Phase 5 promotions sync (best-effort, only when a real Supabase session exists)
        try {
          let realSession5 = null;
          try { const { data: sd5 } = await client.auth.getSession(); realSession5 = sd5 && sd5.session; } catch (e) { realSession5 = null; }
          if (realSession5) {
            const s5 = s;
            const proms = (s5.promotions || []);
            const codes = (s5.promoCodes || []);
            const reds = (s5.couponRedemptions || []);
            const evs = (s5.campaignEvents || []);
            if (proms.length) await client.from('promotions').upsert(proms.map(r => ({
              id: r.id, store_id: r.storeId, seller_email: r.sellerEmail, name: r.name,
              description: r.description || '', type: r.type, status: r.status,
              discount_type: r.discountType, discount_value: r.discountValue,
              min_purchase: r.minPurchase, max_discount: r.maxDiscount,
              usage_limit: r.usageLimit, per_customer_limit: r.perCustomerLimit,
              quantity_limit: r.quantityLimit, start_at: r.startAt, end_at: r.endAt,
              banner_url: r.bannerUrl || '', eligible_products: r.eligibleProducts || [],
              eligible_categories: r.eligibleCategories || [], target_segments: r.targetSegments || [],
              stackable: !!r.stackable, loyalty_only: !!r.loyaltyOnly
            })), { ignoreDuplicates: true });
            if (codes.length) await client.from('promo_codes').upsert(codes.map(r => ({
              id: r.id, promotion_id: r.promotionId, store_id: r.storeId, code: r.code,
              discount_type: r.discountType, discount_value: r.discountValue,
              min_purchase: r.minPurchase, max_discount: r.maxDiscount,
              usage_limit: r.usageLimit, per_customer_limit: r.perCustomerLimit,
              start_at: r.startAt, end_at: r.endAt, status: r.status || 'active'
            })), { ignoreDuplicates: true });
            if (reds.length) await client.from('coupon_redemptions').upsert(reds.map(r => ({
              id: r.id, promo_code_id: r.promoCodeId, promotion_id: r.promotionId,
              store_id: r.storeId, customer_email: r.customerEmail,
              order_reference: r.orderReference || '', discount_applied: r.discountApplied,
              redeemed_at: r.redeemedAt || new Date().toISOString()
            })), { ignoreDuplicates: true });
            if (evs.length) await client.from('campaign_events').upsert(evs.map(r => ({
              id: r.id, promotion_id: r.promotionId, store_id: r.storeId,
              event_type: r.eventType, customer_email: r.customerEmail || null,
              product_id: r.productId || null, metadata: r.metadata || {}
            })), { ignoreDuplicates: true });
            // Phase 6 analytics push
            const aes = (s.analyticsEvents || []);
            const bas = (s.businessAlerts || []);
            const rrs = (s.reportRecords || []);
            if (aes.length) await client.from('analytics_events').upsert(aes.map(r => ({
              id: r.id, store_id: r.storeId, event_type: r.eventType,
              customer_email: r.customerEmail || null, product_id: r.productId || null,
              source: r.source || null, metadata: r.metadata || {}
            })), { ignoreDuplicates: true });
            if (bas.length) await client.from('business_alerts').upsert(bas.map(r => ({
              id: r.id, store_id: r.storeId, alert_type: r.alertType, severity: r.severity,
              message: r.message, metadata: r.metadata || {}, read: !!r.read
            })), { ignoreDuplicates: true });
            if (rrs.length) await client.from('report_records').upsert(rrs.map(r => ({
              id: r.id, store_id: r.storeId || null, report_type: r.reportType,
              requested_by: r.requestedBy, date_from: r.dateFrom || null, date_to: r.dateTo || null
            })), { ignoreDuplicates: true });
          }
        } catch (e) { console.warn('MorionMarket: promotions sync skipped', e && e.message); }
        } // end realSession else
      } catch (e) { console.warn('MorionMarket: reviews sync skipped', e && e.message); }
    } catch (err) {
      console.warn('MorionMarket: sync failed', err);
      pushWarn('Could not save to the live database: ' + ((err && err.message) || err));
    } finally {
      pushing = false;
      if (pendingPush) { pendingPush = false; queuePush(); }
      else syncPending = false;
    }
  }

  return {
    hasKeys, init, refresh, refreshLive, signIn, signUp, signOut, adoptSession, queuePush, flushPush,
    requestPasswordReset, updatePassword, signUpForOwner, resendConfirmation,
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
    },

    // Explicit admin deletes. push() never deletes rows that are only missing
    // from the local list, so every removal goes through one of these.
    async deleteRequest(id) {
      if (!online || !client || !id) return false;
      if (!(await adminDeleteReady())) return false;
      try {
        const { error } = await client.from('store_requests').delete().eq('id', id);
        if (error) { pushWarn('Request not deleted: ' + error.message); return false; }
        return true;
      } catch (e) { pushWarn('Request not deleted: ' + ((e && e.message) || e)); return false; }
    },
    async deleteStore(id) {
      if (!online || !client || !id) return false;
      if (!(await adminDeleteReady())) return false;
      try {
        await client.from('products').delete().eq('store_id', id);
        await client.from('reviews').delete().eq('store_id', id);
        await client.from('store_questions').delete().eq('store_id', id);
        const { error } = await client.from('stores').delete().eq('id', id);
        if (error) { pushWarn('Store not deleted: ' + error.message); return false; }
        return true;
      } catch (e) { pushWarn('Store not deleted: ' + ((e && e.message) || e)); return false; }
    },
    async deleteProduct(id) {
      if (!online || !client || !id) return false;
      if (!(await adminDeleteReady())) return false;
      try {
        const { error } = await client.from('products').delete().eq('id', id);
        if (error) { pushWarn('Product not deleted: ' + error.message); return false; }
        return true;
      } catch (e) { pushWarn('Product not deleted: ' + ((e && e.message) || e)); return false; }
    },
    async deleteStoreReview(storeId, review) {
      if (!online || !client || !storeId || !review) return false;
      if (!(await adminDeleteReady())) return false;
      try {
        let q = client.from('reviews').delete().eq('store_id', storeId).eq('text', String(review.text || ''));
        if (review.by) q = q.eq('by_name', review.by);
        const { error } = await q;
        if (error) { pushWarn('Review not deleted: ' + error.message); return false; }
        return true;
      } catch (e) { pushWarn('Review not deleted: ' + ((e && e.message) || e)); return false; }
    },
    async deleteApplication(kind, email) {
      if (!online || !client || !email) return false;
      if (!(await adminDeleteReady())) return false;
      const table = kind === 'driver' ? 'drivers' : 'riders';
      try {
        const { error } = await client.from(table).delete().eq('email', email);
        if (error) { pushWarn('Application not deleted: ' + error.message); return false; }
        return true;
      } catch (e) { pushWarn('Application not deleted: ' + ((e && e.message) || e)); return false; }
    },
    get syncing() { return syncPending || pushing || pendingPush; }
  };
})();
