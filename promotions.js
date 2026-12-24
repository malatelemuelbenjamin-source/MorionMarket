// MorionMarket — Phase 5 Smart Promotions, Marketing Campaigns & Customer Engagement.
// Additive module. Exposes MMPromotions.

window.MMPromotions = (function () {
  const norm = (e) => (typeof normEmail === 'function' ? normEmail(e) : String(e || '').trim().toLowerCase());
  const uidl = (p) => (typeof newUuid === 'function' ? newUuid() : (typeof uid === 'function' ? uid(p) : p + Math.random().toString(36).slice(2, 8)));

  const PROMO_TYPES = ['percentage', 'fixed', 'bogo', 'free_item', 'min_purchase', 'bundle', 'limited_time', 'storewide', 'product'];
  const STATUSES = ['draft', 'scheduled', 'active', 'paused', 'expired', 'suspended'];

  function now() { return new Date(); }
  function isActive(p) {
    if (!p || p.status !== 'active') return false;
    const s = p.startAt ? new Date(p.startAt) : null;
    const e = p.endAt ? new Date(p.endAt) : null;
    const t = now();
    if (s && t < s) return false;
    if (e && t > e) return false;
    return true;
  }
  function isScheduled(p) {
    if (!p || p.status !== 'scheduled') return false;
    const s = p.startAt ? new Date(p.startAt) : null;
    return s && now() < s;
  }
  function markExpired() {
    (state.promotions || []).forEach(p => {
      if (p.status === 'active' && p.endAt && new Date(p.endAt) < now()) p.status = 'expired';
      if (p.status === 'scheduled' && p.startAt && new Date(p.startAt) <= now()) {
        const e = p.endAt ? new Date(p.endAt) : null;
        if (!e || e >= now()) p.status = 'active';
      }
    });
  }

  function promotions(storeId, status) {
    markExpired();
    return (state.promotions || []).filter(p =>
      (!storeId || p.storeId === storeId) && (!status || p.status === status)
    );
  }
  function activePromotions(storeId) {
    markExpired();
    return (state.promotions || []).filter(p => (!storeId || p.storeId === storeId) && isActive(p));
  }

  function createPromotion(data) {
    const em = norm(data.sellerEmail);
    const storeId = data.storeId;
    if (!em || !storeId || !data.name) return false;
    const store = (state.stores || []).find(s => s.id === storeId);
    if (!store) return false;
    // ownership check
    if (norm(store.ownerEmail || '') !== em && !isAdminEmail(em)) return false;
    const dv = Number(data.discountValue) || 0;
    if (dv < 0) return false;
    if (data.discountType === 'percentage' && (dv < 0 || dv > 100)) return false;
    const p = {
      id: uidl('pm'),
      storeId,
      sellerEmail: em,
      name: String(data.name).trim(),
      description: data.description || '',
      type: PROMO_TYPES.includes(data.type) ? data.type : 'percentage',
      status: data.status || 'draft',
      discountType: ['percentage', 'fixed'].includes(data.discountType) ? data.discountType : 'percentage',
      discountValue: dv,
      minPurchase: Number(data.minPurchase) || 0,
      maxDiscount: data.maxDiscount != null ? Number(data.maxDiscount) : null,
      usageLimit: data.usageLimit != null ? Number(data.usageLimit) : null,
      perCustomerLimit: Number(data.perCustomerLimit) || 1,
      quantityLimit: data.quantityLimit != null ? Number(data.quantityLimit) : null,
      startAt: data.startAt || null,
      endAt: data.endAt || null,
      bannerUrl: data.bannerUrl || '',
      eligibleProducts: Array.isArray(data.eligibleProducts) ? data.eligibleProducts : [],
      eligibleCategories: Array.isArray(data.eligibleCategories) ? data.eligibleCategories : [],
      targetSegments: Array.isArray(data.targetSegments) ? data.targetSegments : [],
      stackable: !!data.stackable,
      loyaltyOnly: !!data.loyaltyOnly,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    if (p.status === 'active' && p.startAt && new Date(p.startAt) > now()) p.status = 'scheduled';
    state.promotions = state.promotions || [];
    state.promotions.unshift(p);
    if (typeof save === 'function') save();
    return p;
  }

  function updatePromotion(id, data, actorEmail) {
    const p = (state.promotions || []).find(x => x.id === id);
    if (!p) return false;
    const em = norm(actorEmail);
    if (norm(p.sellerEmail) !== em && !isAdminEmail(em)) return false;
    if (data.name != null) p.name = String(data.name).trim();
    if (data.description != null) p.description = data.description;
    if (data.type != null && PROMO_TYPES.includes(data.type)) p.type = data.type;
    if (data.discountType != null) p.discountType = data.discountType;
    if (data.discountValue != null) {
      const dv = Number(data.discountValue);
      if (dv < 0) return false;
      if (p.discountType === 'percentage' && dv > 100) return false;
      p.discountValue = dv;
    }
    if (data.minPurchase != null) p.minPurchase = Number(data.minPurchase) || 0;
    if (data.maxDiscount !== undefined) p.maxDiscount = data.maxDiscount != null ? Number(data.maxDiscount) : null;
    if (data.usageLimit !== undefined) p.usageLimit = data.usageLimit != null ? Number(data.usageLimit) : null;
    if (data.perCustomerLimit != null) p.perCustomerLimit = Number(data.perCustomerLimit) || 1;
    if (data.quantityLimit !== undefined) p.quantityLimit = data.quantityLimit != null ? Number(data.quantityLimit) : null;
    if (data.startAt !== undefined) p.startAt = data.startAt;
    if (data.endAt !== undefined) p.endAt = data.endAt;
    if (data.bannerUrl !== undefined) p.bannerUrl = data.bannerUrl || '';
    if (data.eligibleProducts != null) p.eligibleProducts = data.eligibleProducts;
    if (data.eligibleCategories != null) p.eligibleCategories = data.eligibleCategories;
    if (data.targetSegments != null) p.targetSegments = data.targetSegments;
    if (data.stackable != null) p.stackable = !!data.stackable;
    if (data.loyaltyOnly != null) p.loyaltyOnly = !!data.loyaltyOnly;
    if (data.status != null && STATUSES.includes(data.status)) p.status = data.status;
    p.updatedAt = new Date().toISOString();
    if (typeof save === 'function') save();
    return p;
  }

  function pausePromotion(id, actorEmail) {
    return updatePromotion(id, { status: 'paused' }, actorEmail);
  }
  function resumePromotion(id, actorEmail) {
    const p = (state.promotions || []).find(x => x.id === id);
    if (!p) return false;
    const em = norm(actorEmail);
    if (norm(p.sellerEmail) !== em && !isAdminEmail(em)) return false;
    const s = p.startAt ? new Date(p.startAt) : null;
    const e = p.endAt ? new Date(p.endAt) : null;
    const t = now();
    if (s && t < s) p.status = 'scheduled';
    else if (e && t > e) p.status = 'expired';
    else p.status = 'active';
    p.updatedAt = new Date().toISOString();
    if (typeof save === 'function') save();
    return p;
  }
  function suspendPromotion(id, actorEmail) {
    if (!isAdminEmail(norm(actorEmail))) return false;
    return updatePromotion(id, { status: 'suspended' }, actorEmail);
  }

  function promoCodes(promotionId, storeId) {
    return (state.promoCodes || []).filter(c =>
      (!promotionId || c.promotionId === promotionId) && (!storeId || c.storeId === storeId)
    );
  }
  function createPromoCode(data) {
    const em = norm(data.sellerEmail);
    const promo = (state.promotions || []).find(p => p.id === data.promotionId);
    if (!promo) return false;
    if (norm(promo.sellerEmail) !== em && !isAdminEmail(em)) return false;
    const code = String(data.code || '').trim().toUpperCase();
    if (!code) return false;
    if ((state.promoCodes || []).some(c => c.storeId === promo.storeId && c.code === code)) return false;
    const c = {
      id: uidl('pc'),
      promotionId: promo.id,
      storeId: promo.storeId,
      code,
      discountType: ['percentage', 'fixed'].includes(data.discountType) ? data.discountType : promo.discountType,
      discountValue: data.discountValue != null ? Number(data.discountValue) : promo.discountValue,
      minPurchase: data.minPurchase != null ? Number(data.minPurchase) : promo.minPurchase,
      maxDiscount: data.maxDiscount != null ? Number(data.maxDiscount) : promo.maxDiscount,
      usageLimit: data.usageLimit != null ? Number(data.usageLimit) : promo.usageLimit,
      perCustomerLimit: data.perCustomerLimit != null ? Number(data.perCustomerLimit) : promo.perCustomerLimit,
      startAt: data.startAt || promo.startAt,
      endAt: data.endAt || promo.endAt,
      status: 'active',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    state.promoCodes = state.promoCodes || [];
    state.promoCodes.unshift(c);
    if (typeof save === 'function') save();
    return c;
  }

  function redemptionCount(promoCodeId, customerEmail) {
    const all = (state.couponRedemptions || []).filter(r => r.promoCodeId === promoCodeId);
    const mine = customerEmail ? all.filter(r => norm(r.customerEmail) === norm(customerEmail)) : [];
    return { total: all.length, mine: mine.length };
  }

  function validatePromoCode(code, customerEmail, storeId, total, productIds) {
    const em = norm(customerEmail);
    const c = (state.promoCodes || []).find(x => x.code === String(code || '').trim().toUpperCase() && (!storeId || x.storeId === storeId));
    if (!c) return { ok: false, reason: 'Code not found.' };
    const promo = (state.promotions || []).find(p => p.id === c.promotionId);
    if (!promo) return { ok: false, reason: 'Promotion not found.' };
    if (c.status !== 'active' || promo.status === 'suspended') return { ok: false, reason: 'Code is inactive.' };
    if (!isActive(promo)) return { ok: false, reason: 'Promotion is not active.' };
    const t = now();
    if (c.startAt && t < new Date(c.startAt)) return { ok: false, reason: 'Code not yet valid.' };
    if (c.endAt && t > new Date(c.endAt)) return { ok: false, reason: 'Code has expired.' };
    if (c.minPurchase && (Number(total) || 0) < c.minPurchase) return { ok: false, reason: 'Minimum purchase not met.' };
    // usage limits
    const { total: usedTotal, mine: usedMine } = redemptionCount(c.id, em);
    if (c.usageLimit != null && usedTotal >= c.usageLimit) return { ok: false, reason: 'Usage limit reached.' };
    if (c.perCustomerLimit != null && usedMine >= c.perCustomerLimit) return { ok: false, reason: 'You have already used this code.' };
    // product eligibility
    if (Array.isArray(promo.eligibleProducts) && promo.eligibleProducts.length && Array.isArray(productIds) && productIds.length) {
      const eligible = productIds.some(pid => promo.eligibleProducts.includes(pid));
      if (!eligible) return { ok: false, reason: 'Not valid for these products.' };
    }
    // loyalty only
    if (promo.loyaltyOnly) {
      const acct = (state.sukiAccounts || []).find(a => norm(a.customerEmail) === em && a.storeId === promo.storeId);
      if (!acct || (acct.points || 0) <= 0) return { ok: false, reason: 'Loyalty members only.' };
    }
    // compute discount
    const discount = computeDiscount(c, Number(total) || 0);
    return { ok: true, code: c, promotion: promo, discount };
  }

  function computeDiscount(codeOrPromo, total) {
    const o = codeOrPromo || {};
    const type = o.discountType || 'percentage';
    const value = Number(o.discountValue) || 0;
    const maxD = o.maxDiscount != null ? Number(o.maxDiscount) : null;
    let disc = type === 'percentage' ? (Number(total) || 0) * (value / 100) : value;
    if (maxD != null) disc = Math.min(disc, maxD);
    disc = Math.min(disc, Number(total) || 0);
    return Math.round(disc * 100) / 100;
  }

  function redeemPromoCode(code, customerEmail, storeId, orderRef, discountApplied) {
    const c = (state.promoCodes || []).find(x => x.code === String(code || '').trim().toUpperCase() && (!storeId || x.storeId === storeId));
    if (!c) return false;
    const r = {
      id: uidl('cr'),
      promoCodeId: c.id,
      promotionId: c.promotionId,
      storeId: c.storeId,
      customerEmail: norm(customerEmail),
      orderReference: orderRef || '',
      discountApplied: Number(discountApplied) || 0,
      redeemedAt: new Date().toISOString()
    };
    state.couponRedemptions = state.couponRedemptions || [];
    state.couponRedemptions.unshift(r);
    if (typeof save === 'function') save();
    return r;
  }

  function recordEvent(promotionId, eventType, meta) {
    const promo = (state.promotions || []).find(p => p.id === promotionId);
    if (!promo) return false;
    const e = {
      id: uidl('ce'),
      promotionId,
      storeId: promo.storeId,
      eventType: eventType || 'view',
      customerEmail: meta && meta.customerEmail ? norm(meta.customerEmail) : null,
      productId: (meta && meta.productId) || null,
      metadata: meta || {},
      createdAt: new Date().toISOString()
    };
    state.campaignEvents = state.campaignEvents || [];
    state.campaignEvents.unshift(e);
    if (state.campaignEvents.length > 5000) state.campaignEvents.length = 5000;
    if (typeof save === 'function') save();
    return e;
  }

  function flashSales(storeId) {
    markExpired();
    return (state.promotions || []).filter(p =>
      (!storeId || p.storeId === storeId) && isActive(p) && (p.type === 'limited_time' || p.quantityLimit != null)
    );
  }

  function customerPromotions(customerEmail, storeId) {
    markExpired();
    const em = norm(customerEmail);
    return (state.promotions || []).filter(p => {
      if (storeId && p.storeId !== storeId) return false;
      if (!isActive(p)) return false;
      if (p.loyaltyOnly && em) {
        const acct = (state.sukiAccounts || []).find(a => norm(a.customerEmail) === em && a.storeId === p.storeId);
        if (!acct || (acct.points || 0) <= 0) return false;
      }
      return true;
    });
  }

  function availableCoupons(customerEmail, storeId) {
    markExpired();
    return (state.promoCodes || []).filter(c => {
      if (storeId && c.storeId !== storeId) return false;
      if (c.status !== 'active') return false;
      const promo = (state.promotions || []).find(p => p.id === c.promotionId);
      if (!promo || !isActive(promo)) return false;
      const t = now();
      if (c.startAt && t < new Date(c.startAt)) return false;
      if (c.endAt && t > new Date(c.endAt)) return false;
      return true;
    });
  }

  function analytics(promotionId) {
    const promo = (state.promotions || []).find(p => p.id === promotionId);
    if (!promo) return null;
    const evs = (state.campaignEvents || []).filter(e => e.promotionId === promotionId);
    const reds = (state.couponRedemptions || []).filter(r => r.promotionId === promotionId);
    const impressions = evs.filter(e => e.eventType === 'impression').length;
    const clicks = evs.filter(e => e.eventType === 'click' || e.eventType === 'view').length;
    const applies = evs.filter(e => e.eventType === 'apply').length;
    const redemptions = reds.length;
    const orders = reds.filter(r => r.orderReference).length;
    const discountTotal = reds.reduce((s, r) => s + (Number(r.discountApplied) || 0), 0);
    const conversion = clicks > 0 ? (redemptions / clicks) : 0;
    return {
      promotionId, name: promo.name, status: promo.status,
      impressions, clicks, applies, redemptions, orders,
      discountTotal, conversionRate: Math.round(conversion * 1000) / 1000,
      redemptionsList: reds
    };
  }

  function escHtml(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

  function sellerCenter(storeId) {
    const u = (typeof currentUser === 'function') ? currentUser() : null;
    const store = storeId ? (state.stores || []).find(s => s.id === storeId) : null;
    const sid = store ? store.id : (u ? (myStore() ? myStore().id : null) : null);
    const promos = sid ? promotions(sid) : [];
    const rows = promos.map(p => `
      <tr>
        <td>${escHtml(p.name)}</td>
        <td>${escHtml(p.type)}</td>
        <td>${escHtml(p.status)}</td>
        <td>${p.discountType === 'percentage' ? p.discountValue + '%' : '₱' + p.discountValue}</td>
        <td>${p.startAt ? new Date(p.startAt).toLocaleDateString() : '—'} → ${p.endAt ? new Date(p.endAt).toLocaleDateString() : '—'}</td>
        <td>
          <button class="btn sm line" data-promo-action="pause" data-id="${escHtml(p.id)}" ${p.status !== 'active' ? 'disabled' : ''}>Pause</button>
          <button class="btn sm line" data-promo-action="resume" data-id="${escHtml(p.id)}" ${p.status !== 'paused' ? 'disabled' : ''}>Resume</button>
        </td>
      </tr>`).join('');
    return `<section class="block wrap">
      <div class="block-head"><span class="kicker">Seller</span><h2>Promotion Center</h2><p>Create and manage your marketing campaigns.</p></div>
      <div class="panel" style="margin-bottom:12px">
        <h3 style="margin:0 0 8px">Create promotion</h3>
        <form id="promoCreateForm" class="form" style="display:grid;gap:8px">
          <input type="hidden" name="storeId" value="${escHtml(sid || '')}">
          <label class="field"><span>Name</span><input name="name" required placeholder="Summer sale"></label>
          <label class="field"><span>Type</span><select name="type">
            ${PROMO_TYPES.map(t => `<option value="${t}">${t}</option>`).join('')}
          </select></label>
          <label class="field"><span>Discount type</span><select name="discountType"><option value="percentage">Percentage</option><option value="fixed">Fixed amount</option></select></label>
          <label class="field"><span>Discount value</span><input name="discountValue" type="number" min="0" step="0.01" required value="10"></label>
          <label class="field"><span>Min purchase (₱)</span><input name="minPurchase" type="number" min="0" step="0.01" value="0"></label>
          <label class="field"><span>Start</span><input name="startAt" type="datetime-local"></label>
          <label class="field"><span>End</span><input name="endAt" type="datetime-local"></label>
          <label class="field"><span>Status</span><select name="status"><option value="draft">Draft</option><option value="active">Active</option><option value="scheduled">Scheduled</option></select></label>
          <button class="btn" type="submit">Create promotion</button>
        </form>
      </div>
      <div class="panel">
        <h3 style="margin:0 0 8px">Your promotions</h3>
        ${promos.length ? `<table class="table"><thead><tr><th>Name</th><th>Type</th><th>Status</th><th>Discount</th><th>Dates</th><th>Actions</th></tr></thead><tbody>${rows}</tbody></table>` : '<p style="color:var(--muted)">No promotions yet.</p>'}
      </div>
      <div class="panel" style="margin-top:12px">
        <h3 style="margin:0 0 8px">Create promo code</h3>
        <form id="promoCodeForm" class="form" style="display:grid;gap:8px">
          <label class="field"><span>Promotion</span><select name="promotionId">${promos.map(p => `<option value="${escHtml(p.id)}">${escHtml(p.name)}</option>`).join('')}</select></label>
          <label class="field"><span>Code</span><input name="code" required placeholder="SAVE10"></label>
          <button class="btn" type="submit">Create code</button>
        </form>
      </div>
    </section>`;
  }

  function customerCenter(storeId) {
    const promos = storeId ? customerPromotions(null, storeId) : customerPromotions(null, null);
    const all = promos;
    const cards = all.map(p => {
      const store = (state.stores || []).find(s => s.id === p.storeId);
      return `<div class="card" style="padding:10px;margin-bottom:8px">
        <div style="font-weight:600">${escHtml(p.name)}</div>
        <div style="font-size:12px;color:var(--muted)">${escHtml(store ? store.name : p.storeId)} · ${escHtml(p.type)}</div>
        <div style="font-size:13px;margin:4px 0">${escHtml(p.description || '')}</div>
        <div style="font-size:13px">Discount: ${p.discountType === 'percentage' ? p.discountValue + '%' : '₱' + p.discountValue}</div>
        <div style="font-size:11px;color:var(--muted)">Ends: ${p.endAt ? new Date(p.endAt).toLocaleString() : '—'}</div>
        <a class="btn sm" href="#/store/${encodeURIComponent(p.storeId)}">View store</a>
      </div>`;
    }).join('');
    // coupons
    const coupons = storeId ? availableCoupons(null, storeId) : availableCoupons(null, null);
    const couponCards = coupons.map(c => {
      const promo = (state.promotions || []).find(p => p.id === c.promotionId);
      return `<div class="card" style="padding:10px;margin-bottom:8px">
        <div style="font-weight:600">${escHtml(c.code)}</div>
        <div style="font-size:12px;color:var(--muted)">${escHtml(promo ? promo.name : '')}</div>
        <div style="font-size:13px">${c.discountType === 'percentage' ? c.discountValue + '%' : '₱' + c.discountValue} off</div>
        <button class="btn sm line" data-copy-code="${escHtml(c.code)}">Copy code</button>
      </div>`;
    }).join('');
    return `<section class="block wrap">
      <div class="block-head"><span class="kicker">Promotions</span><h2>Customer Promotions Center</h2><p>Discover active discounts and offers.</p></div>
      <div class="panel" style="margin-bottom:12px">
        <h3 style="margin:0 0 8px">Active promotions</h3>
        ${cards || '<p style="color:var(--muted)">No active promotions.</p>'}
      </div>
      <div class="panel">
        <h3 style="margin:0 0 8px">Available coupons</h3>
        ${couponCards || '<p style="color:var(--muted)">No coupons available.</p>'}
      </div>
    </section>`;
  }

  function mount() {
    const createForm = document.getElementById('promoCreateForm');
    if (createForm) {
      createForm.addEventListener('submit', e => {
        e.preventDefault();
        const fd = new FormData(createForm);
        const u = (typeof currentUser === 'function') ? currentUser() : null;
        const storeId = fd.get('storeId');
        const startAt = fd.get('startAt') ? new Date(fd.get('startAt')).toISOString() : null;
        const endAt = fd.get('endAt') ? new Date(fd.get('endAt')).toISOString() : null;
        const p = createPromotion({
          storeId,
          sellerEmail: u ? u.email : '',
          name: fd.get('name'),
          type: fd.get('type'),
          discountType: fd.get('discountType'),
          discountValue: Number(fd.get('discountValue')),
          minPurchase: Number(fd.get('minPurchase')) || 0,
          startAt,
          endAt,
          status: fd.get('status')
        });
        if (p) { if (typeof toast === 'function') toast('Promotion created', 'ok'); if (typeof render === 'function') render(); }
        else { if (typeof toast === 'function') toast('Could not create promotion', 'bad'); }
      });
    }
    const codeForm = document.getElementById('promoCodeForm');
    if (codeForm) {
      codeForm.addEventListener('submit', e => {
        e.preventDefault();
        const fd = new FormData(codeForm);
        const u = (typeof currentUser === 'function') ? currentUser() : null;
        const promoId = fd.get('promotionId');
        const c = createPromoCode({ promotionId: promoId, code: fd.get('code'), sellerEmail: u ? u.email : '' });
        if (c) { if (typeof toast === 'function') toast('Promo code created', 'ok'); if (typeof render === 'function') render(); }
        else { if (typeof toast === 'function') toast('Could not create code', 'bad'); }
      });
    }
    document.querySelectorAll('[data-promo-action]').forEach(btn => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.id;
        const action = btn.dataset.promoAction;
        const u = (typeof currentUser === 'function') ? currentUser() : null;
        if (action === 'pause') pausePromotion(id, u ? u.email : '');
        if (action === 'resume') resumePromotion(id, u ? u.email : '');
        if (typeof render === 'function') render();
      });
    });
    document.querySelectorAll('[data-copy-code]').forEach(btn => {
      btn.addEventListener('click', () => {
        const code = btn.dataset.copyCode;
        if (navigator.clipboard) navigator.clipboard.writeText(code);
        if (typeof toast === 'function') toast('Copied ' + code, 'ok');
      });
    });
  }

  return {
    PROMO_TYPES, STATUSES, isActive, isScheduled, markExpired,
    promotions, activePromotions, createPromotion, updatePromotion,
    pausePromotion, resumePromotion, suspendPromotion,
    promoCodes, createPromoCode, validatePromoCode, computeDiscount,
    redeemPromoCode, redemptionCount, recordEvent,
    flashSales, customerPromotions, availableCoupons, analytics,
    sellerCenter, customerCenter, mount
  };
})();
